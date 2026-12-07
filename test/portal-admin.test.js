/*
 * Unit test endpoint admin portal (lib/portal-admin.js) dengan fetch tiruan — tanpa Supabase sungguhan.
 */
"use strict";

process.env.SUPABASE_URL = "https://contoh.supabase.co";
process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";

const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const admin = require("../lib/portal-admin");

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const BARU_ID = "22222222-2222-4222-8222-222222222222";
const PENDAFTAR_ID = "33333333-3333-4333-8333-333333333333";

let calls;
let routes;
let ipCounter = 0;

function json(status, body) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

global.fetch = async (url, opts = {}) => {
  const u = new URL(url);
  const key = `${opts.method || "GET"} ${u.pathname}`;
  calls.push({ key, url: u, opts, body: opts.body ? JSON.parse(opts.body) : undefined });
  const handler = routes[key];
  if (!handler) throw new Error(`fetch tak terduga: ${key}`);
  return handler(u, opts);
};

// Setiap test memakai IP berbeda agar rate limit tidak saling memengaruhi.
const req = (body, token = "token-admin") => ({ body, token, ip: `10.0.0.${++ipCounter}` });

beforeEach(() => {
  calls = [];
  routes = {
    "GET /auth/v1/user": (u, o) =>
      o.headers.Authorization === "Bearer token-admin" ? json(200, { id: ADMIN_ID }) : json(401, { code: 401, msg: "invalid JWT" }),
    "GET /rest/v1/pengguna": () => json(200, [{ peran: "admin", aktif: true }]),
    "POST /auth/v1/admin/users": () => json(200, { id: BARU_ID }),
    "POST /rest/v1/rpc/buat_profil": () => json(204),
    "GET /rest/v1/kelas": (u) => json(200, u.searchParams.get("id") === "eq.999" ? [] : [{ id: 1 }]),
    [`DELETE /auth/v1/admin/users/${BARU_ID}`]: () => json(200, {}),
  };
});

/* ---------- Validasi ---------- */
test("validasi siswa: login memakai email sintetis dari NIS", () => {
  const { data } = admin.validasiPengguna({
    peran: "siswa", nama: "  Andi  Pratama ", nis: "26001", tanggal_lahir: "2014-03-01", jenis_kelamin: "L", kelas_id: "5",
  });
  assert.equal(data.email, "26001@siswa.jiais.sch.id");
  assert.equal(data.nama, "Andi Pratama");
  assert.equal(data.kelas_id, 5);
});

test("validasi: field wajib dan domain siswa tidak boleh untuk guru", () => {
  const { errors } = admin.validasiPengguna({ peran: "guru", nama: "B", email: "x@siswa.jiais.sch.id", no_whatsapp: "123" });
  assert.deepEqual(errors, { nama: "wajib", email: "domain_khusus_siswa", no_whatsapp: "tidak_valid" });
  const s = admin.validasiPengguna({ peran: "siswa", nama: "Andi", nis: "12", tanggal_lahir: "2014-02-30", jenis_kelamin: "X", kelas_id: "a" });
  assert.deepEqual(Object.keys(s.errors).sort(), ["jenis_kelamin", "kelas_id", "nis", "tanggal_lahir"]);
  assert.deepEqual(admin.validasiPengguna({ peran: "kepsek", nama: "Andi" }).errors, { peran: "tidak_valid" });
});

test("password sementara 12 karakter tanpa karakter ambigu", () => {
  for (let i = 0; i < 50; i++) assert.match(admin.passwordSementara(), /^[a-km-np-zA-HJ-NP-Z2-9]{12}$/);
});

/* ---------- Otorisasi ---------- */
test("tanpa token → 401, token tidak valid → 401", async () => {
  assert.equal((await admin.handleBuatPengguna(req({}, null))).status, 401);
  assert.equal((await admin.handleBuatPengguna(req({}, "palsu"))).status, 401);
});

test("bukan admin atau admin nonaktif → 403", async () => {
  routes["GET /rest/v1/pengguna"] = () => json(200, [{ peran: "guru", aktif: true }]);
  assert.deepEqual((await admin.handleBuatPengguna(req({}))).data, { error: "forbidden" });
  routes["GET /rest/v1/pengguna"] = () => json(200, [{ peran: "admin", aktif: false }]);
  assert.equal((await admin.handleResetPassword(req({}))).status, 403);
});

test("pemeriksaan admin memakai secret key + id dari token", async () => {
  await admin.handleBuatPengguna(req({ peran: "guru", nama: "Bu Sari", email: "sari@jiais.sch.id" }));
  const cek = calls.find((c) => c.key === "GET /rest/v1/pengguna");
  assert.equal(cek.url.searchParams.get("id"), `eq.${ADMIN_ID}`);
  assert.equal(cek.opts.headers.apikey, "sb_secret_test");
});

/* ---------- Buat pengguna ---------- */
test("buat guru: akun Auth + RPC buat_profil → 201 dengan password sementara", async () => {
  const r = await admin.handleBuatPengguna(
    req({ peran: "guru", nama: "Bu Sari", email: "Sari@JIAIS.sch.id", nip: "G-001", no_whatsapp: "0812-1111-2222" })
  );
  assert.equal(r.status, 201);
  assert.equal(r.data.id, BARU_ID);
  assert.equal(r.data.login, "sari@jiais.sch.id");
  assert.match(r.data.password_sementara, /^.{12}$/);

  const auth = calls.find((c) => c.key === "POST /auth/v1/admin/users").body;
  assert.equal(auth.email, "sari@jiais.sch.id");
  assert.equal(auth.email_confirm, true);
  assert.equal(auth.password, r.data.password_sementara);
  const rpc = calls.find((c) => c.key === "POST /rest/v1/rpc/buat_profil").body;
  assert.equal(rpc.p_id, BARU_ID);
  assert.equal(rpc.p_peran, "guru");
  assert.equal(rpc.p_no_whatsapp, "6281211112222");
});

test("buat siswa: login = NIS", async () => {
  const r = await admin.handleBuatPengguna(
    req({ peran: "siswa", nama: "Andi", nis: "26001", tanggal_lahir: "2014-03-01", jenis_kelamin: "L", kelas_id: 3 })
  );
  assert.equal(r.status, 201);
  assert.equal(r.data.login, "26001");
  assert.equal(calls.find((c) => c.key === "POST /auth/v1/admin/users").body.email, "26001@siswa.jiais.sch.id");
  assert.equal(calls.find((c) => c.key === "POST /rest/v1/rpc/buat_profil").body.p_kelas_id, 3);
});

test("email/NIS sudah terdaftar di Auth → 409", async () => {
  routes["POST /auth/v1/admin/users"] = () => json(422, { error_code: "email_exists", msg: "already registered" });
  const r = await admin.handleBuatPengguna(req({ peran: "siswa", nama: "Andi", nis: "26001", tanggal_lahir: "2014-03-01", jenis_kelamin: "L" }));
  assert.deepEqual(r, { status: 409, data: { error: "sudah_ada", field: "nis" } });
});

test("profil gagal dibuat → akun Auth dibatalkan (dihapus)", async () => {
  routes["POST /rest/v1/rpc/buat_profil"] = () => json(409, { code: "23505", message: "duplicate key" });
  const r = await admin.handleBuatPengguna(req({ peran: "guru", nama: "Bu Sari", email: "sari@jiais.sch.id" }));
  assert.equal(r.status, 409);
  assert.ok(calls.some((c) => c.key === `DELETE /auth/v1/admin/users/${BARU_ID}`));

  // Kelas terhapus di antara pengecekan dan RPC → trigger melempar 23502 → tetap 422 + akun dibatalkan.
  calls = [];
  routes["POST /rest/v1/rpc/buat_profil"] = () => json(400, { code: "23502", message: "null value" });
  const r2 = await admin.handleBuatPengguna(req({ peran: "siswa", nama: "Andi", nis: "26009", tanggal_lahir: "2014-03-01", jenis_kelamin: "L", kelas_id: 5 }));
  assert.deepEqual(r2.data, { error: "validasi", fields: { kelas_id: "tidak_ditemukan" } });
  assert.ok(calls.some((c) => c.key === `DELETE /auth/v1/admin/users/${BARU_ID}`));
});

test("kelas tidak ada → 422 tanpa membuat akun Auth", async () => {
  const r = await admin.handleBuatPengguna(req({ peran: "siswa", nama: "Andi", nis: "26010", tanggal_lahir: "2014-03-01", jenis_kelamin: "L", kelas_id: 999 }));
  assert.deepEqual(r, { status: 422, data: { error: "validasi", fields: { kelas_id: "tidak_ditemukan" } } });
  assert.ok(!calls.some((c) => c.key === "POST /auth/v1/admin/users"));
});

test("Supabase mati → 503 tanpa membocorkan detail", async () => {
  routes["POST /auth/v1/admin/users"] = () => json(500, { msg: "boom" });
  assert.deepEqual(
    await admin.handleBuatPengguna(req({ peran: "guru", nama: "Bu Sari", email: "sari@jiais.sch.id" })),
    { status: 503, data: { error: "unavailable" } }
  );
});

/* ---------- Reset password ---------- */
test("reset password", async () => {
  routes["GET /rest/v1/pengguna"] = (u) =>
    u.searchParams.get("select") === "peran,aktif" ? json(200, [{ peran: "admin", aktif: true }]) : json(200, [{ id: BARU_ID }]);
  routes[`PUT /auth/v1/admin/users/${BARU_ID}`] = () => json(200, { id: BARU_ID });
  const r = await admin.handleResetPassword(req({ pengguna_id: BARU_ID }));
  assert.equal(r.status, 200);
  assert.equal(calls.find((c) => c.key.startsWith("PUT")).body.password, r.data.password_sementara);
  assert.equal((await admin.handleResetPassword(req({ pengguna_id: "bukan-uuid" }))).status, 422);
});

/* ---------- Terima siswa dari pendaftaran ---------- */
test("terima siswa: data diambil dari pendaftaran, status harus diterima", async () => {
  let status = "baru";
  routes["GET /rest/v1/pendaftaran"] = () =>
    json(200, [{ id: PENDAFTAR_ID, nama_siswa: "Citra", tanggal_lahir: "2014-06-01", jenis_kelamin: "P", status }]);

  const ditolak = await admin.handleTerimaSiswa(req({ pendaftaran_id: PENDAFTAR_ID, nis: "26003" }));
  assert.deepEqual(ditolak, { status: 409, data: { error: "status_tidak_sesuai", status: "baru" } });

  status = "diterima";
  const r = await admin.handleTerimaSiswa(req({ pendaftaran_id: PENDAFTAR_ID, nis: "26003", kelas_id: 2 }));
  assert.equal(r.status, 201);
  const rpc = calls.find((c) => c.key === "POST /rest/v1/rpc/buat_profil").body;
  assert.equal(rpc.p_nama, "Citra");
  assert.equal(rpc.p_pendaftaran_id, PENDAFTAR_ID);
  assert.equal(rpc.p_kelas_id, 2);

  routes["GET /rest/v1/pendaftaran"] = () => json(200, []);
  assert.equal((await admin.handleTerimaSiswa(req({ pendaftaran_id: PENDAFTAR_ID, nis: "26003" }))).status, 404);
});

/* ---------- Config publik ---------- */
test("config hanya berisi URL dan publishable key", () => {
  const r = admin.handleConfig();
  assert.deepEqual(r, { status: 200, data: { supabaseUrl: "https://contoh.supabase.co", supabaseKey: "sb_publishable_test" } });
  assert.ok(!JSON.stringify(r).includes("secret"));
});
