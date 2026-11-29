"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

process.env.SUPABASE_URL = "https://contoh.supabase.co";
process.env.SUPABASE_SECRET_KEY = "sb_secret_test";

const { handleDaftarPayload, validasi, gelombangAktif, normalisasiWa } = require("../lib/daftar-core");

const BUKA = new Date("2026-12-10T03:00:00Z"); // Gelombang 1
const VALID = {
  jenjang: "sd",
  jenis: "baru",
  nama_siswa: "  Budi   Santoso ",
  tanggal_lahir: "2021-03-15",
  jenis_kelamin: "L",
  nama_wali: "Siti Aminah",
  hubungan_wali: "ibu",
  no_whatsapp: "0812-0000-2026",
};

let ipCounter = 0;
const ip = () => `10.0.0.${++ipCounter}`;

function stubFetch(response) {
  const calls = [];
  global.fetch = async (url, opts) => {
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    return { ok: response.status < 300, status: response.status, json: async () => response.body };
  };
  return calls;
}

test("gelombang mengikuti tanggal Jakarta", () => {
  assert.equal(gelombangAktif(new Date("2026-11-30T16:59:00Z")), null); // 30 Nov 23.59 WIB
  assert.equal(gelombangAktif(new Date("2026-11-30T17:00:00Z")), 1); // 1 Des 00.00 WIB
  assert.equal(gelombangAktif(new Date("2027-02-01T00:00:00Z")), 2);
  assert.equal(gelombangAktif(new Date("2027-05-31T10:00:00Z")), 3);
  assert.equal(gelombangAktif(new Date("2027-06-01T00:00:00Z")), null);
});

test("normalisasi nomor WhatsApp", () => {
  for (const v of ["0812-0000-2026", "+62 812 0000 2026", "6281200002026", "812 0000 2026"]) {
    assert.equal(normalisasiWa(v), "6281200002026");
  }
  assert.equal(normalisasiWa("abc"), "");
});

test("data valid dinormalisasi; siswa baru otomatis kelas awal", () => {
  const { data, errors } = validasi(VALID, BUKA);
  assert.equal(errors, undefined);
  assert.equal(data.nama_siswa, "Budi Santoso");
  assert.equal(data.kelas_tujuan, 1);
  assert.equal(data.no_whatsapp, "6281200002026");
  assert.equal(data.ajukan_beasiswa, "tidak");
});

test("aturan lintas field", () => {
  const cases = [
    [{ jenjang: "smp", kelas_tujuan: 3 }, "kelas_tujuan", "tidak_sesuai_jenjang"],
    [{ jenjang: "smp", kelas_tujuan: 8 }, "kelas_tujuan", "siswa_baru_harus_kelas_awal"],
    [{ jenis: "pindahan", kelas_tujuan: 3 }, "sekolah_asal", "wajib_untuk_pindahan"],
    [{ ajukan_beasiswa: "prestasi" }, "ajukan_beasiswa", "tidak_tersedia_untuk_sd"],
    [{ tanggal_lahir: "2021-07-02" }, "tanggal_lahir", "usia_belum_cukup"], // 5 tahun per 1 Juli 2027
    [{ tanggal_lahir: "2021-02-30" }, "tanggal_lahir", "tidak_valid"],
    [{ no_whatsapp: "12345" }, "no_whatsapp", "tidak_valid"],
    [{ email: "bukan-email" }, "email", "tidak_valid"],
    [{ nama_siswa: "x".repeat(101) }, "nama_siswa", "terlalu_panjang"],
  ];
  for (const [patch, field, code] of cases) {
    const { errors } = validasi({ ...VALID, ...patch }, BUKA);
    assert.equal(errors?.[field], code, JSON.stringify(patch));
  }
  // Tepat 6 tahun per 1 Juli 2027 → boleh
  assert.equal(validasi({ ...VALID, tanggal_lahir: "2021-07-01" }, BUKA).errors, undefined);
  // Pindahan SD kelas 3 tidak terkena syarat usia kelas 1
  assert.equal(validasi({ ...VALID, jenis: "pindahan", kelas_tujuan: 3, sekolah_asal: "SD X" }, BUKA).errors, undefined);
  // Beasiswa SMP boleh
  assert.equal(validasi({ ...VALID, jenjang: "smp", tanggal_lahir: "2014-05-01", ajukan_beasiswa: "kebutuhan" }, BUKA).errors, undefined);
});

test("201: menyimpan ke Supabase dengan tahun ajaran dan gelombang dari server", async () => {
  const calls = stubFetch({ status: 201, body: [{ id: "uuid-1", gelombang: 1, status: "baru" }] });
  const res = await handleDaftarPayload({ body: { ...VALID, gelombang: 3, status: "diterima" }, ip: ip(), now: BUKA });
  assert.deepEqual(res, { status: 201, data: { id: "uuid-1", gelombang: 1, status: "baru" } });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/rest\/v1\/pendaftaran\?select=id,gelombang,status$/);
  assert.equal(calls[0].opts.headers.apikey, "sb_secret_test");
  assert.equal(calls[0].opts.headers.Authorization, undefined); // secret key baru bukan JWT
  assert.equal(calls[0].body.tahun_ajaran, "2027/2028");
  assert.equal(calls[0].body.gelombang, 1);
  assert.equal(calls[0].body.status, undefined); // klien tidak bisa menyetel status
});

test("error mapping", async () => {
  stubFetch({ status: 409, body: { code: "23505" } });
  assert.deepEqual((await handleDaftarPayload({ body: VALID, ip: ip(), now: BUKA })).data, { error: "sudah_terdaftar" });

  stubFetch({ status: 400, body: { code: "23514" } });
  assert.equal((await handleDaftarPayload({ body: VALID, ip: ip(), now: BUKA })).status, 422);

  stubFetch({ status: 500, body: { code: "XX000" } });
  assert.equal((await handleDaftarPayload({ body: VALID, ip: ip(), now: BUKA })).status, 503);
});

test("ditutup, honeypot, validasi, rate limit — tanpa memanggil Supabase", async () => {
  const calls = stubFetch({ status: 201, body: [{ id: "x" }] });
  assert.deepEqual((await handleDaftarPayload({ body: VALID, ip: ip(), now: new Date("2026-11-29T00:00:00Z") })).data, {
    error: "pendaftaran_ditutup",
  });
  assert.equal((await handleDaftarPayload({ body: { ...VALID, website: "spam" }, ip: ip(), now: BUKA })).status, 400);
  assert.equal((await handleDaftarPayload({ body: [], ip: ip(), now: BUKA })).status, 400);
  const v = await handleDaftarPayload({ body: { ...VALID, jenjang: "tk" }, ip: ip(), now: BUKA });
  assert.equal(v.status, 422);
  assert.equal(v.data.fields.jenjang, "tidak_valid");

  const sama = ip();
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await handleDaftarPayload({ body: {}, ip: sama, now: BUKA })).status);
  assert.deepEqual(statuses, [422, 422, 422, 422, 422, 429]);
  assert.equal(calls.length, 0);
});
