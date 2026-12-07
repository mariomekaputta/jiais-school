/*
 * Endpoint admin portal internal — dipakai server.js dan api/admin/*.js (Vercel).
 *
 * Hanya aksi yang butuh secret key ada di sini (membuat akun Supabase Auth, reset password,
 * menerima pendaftar menjadi siswa). Semua fitur lain dibaca/ditulis FE langsung ke Supabase
 * dengan RLS (lihat supabase/migrations/20261207000000_portal.sql).
 *
 * Setiap handler: ({ body, ip, token }) → { status, data }, tidak pernah throw.
 * token = access token sesi Supabase pemanggil (header Authorization: Bearer ...).
 */
"use strict";

const crypto = require("node:crypto");
const { createRateLimiter } = require("./rate-limit");
const { supabaseConfig, publicConfig, SupabaseError, sbFetch } = require("./supabase");
const { normalisasiWa } = require("./daftar-core");

const LIMITS = { bodyBytes: 4 * 1024, requestsPerMinute: 30 };
const DOMAIN_SISWA = "siswa.jiais.sch.id";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const rateLimited = createRateLimiter({ limit: LIMITS.requestsPerMinute });

/* ---------- Util ---------- */
const ok = (status, data) => ({ status, data });
const err = (status, error, extra) => ({ status, data: { error, ...extra } });

function emailSiswa(nis) {
  return `${nis}@${DOMAIN_SISWA}`;
}

// 12 karakter tanpa huruf/angka yang mirip (0/O, 1/l/I) agar mudah didiktekan ke siswa.
function passwordSementara() {
  const alfabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(12);
  let out = "";
  for (const b of bytes) out += alfabet[b % alfabet.length];
  return out;
}

function teks(v, max) {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max + 1) : "";
}

function tanggalValid(v) {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && v > "1990-01-01";
}

function kelasId(v) {
  if (v === undefined || v === null || v === "") return { value: null };
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? { value: n } : { error: "tidak_valid" };
}

function nisValid(v) {
  return typeof v === "string" && /^[0-9]{4,12}$/.test(v.trim());
}

/* ---------- Validasi body ---------- */
function validasiPengguna(body) {
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const errors = {};
  const peran = ["siswa", "guru", "admin"].includes(b.peran) ? b.peran : null;
  if (!peran) errors.peran = "tidak_valid";

  const nama = teks(b.nama, 100);
  if (nama.length < 2) errors.nama = "wajib";
  else if (nama.length > 100) errors.nama = "terlalu_panjang";

  const data = { peran, nama };
  if (peran === "siswa") {
    if (!nisValid(b.nis)) errors.nis = "tidak_valid";
    else data.nis = b.nis.trim();
    if (!tanggalValid(b.tanggal_lahir)) errors.tanggal_lahir = "tidak_valid";
    else data.tanggal_lahir = b.tanggal_lahir;
    if (!["L", "P"].includes(b.jenis_kelamin)) errors.jenis_kelamin = "tidak_valid";
    else data.jenis_kelamin = b.jenis_kelamin;
    const k = kelasId(b.kelas_id);
    if (k.error) errors.kelas_id = k.error;
    else data.kelas_id = k.value;
    data.email = data.nis ? emailSiswa(data.nis) : null;
  } else if (peran) {
    const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
    if (!email || email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.email = "tidak_valid";
    else if (email.endsWith("@" + DOMAIN_SISWA)) errors.email = "domain_khusus_siswa";
    data.email = email;
    if (peran === "guru") {
      const nip = teks(b.nip, 30);
      if (nip.length > 30) errors.nip = "terlalu_panjang";
      data.nip = nip || null;
      if (b.no_whatsapp) {
        const wa = normalisasiWa(b.no_whatsapp);
        if (!/^62[0-9]{8,13}$/.test(wa)) errors.no_whatsapp = "tidak_valid";
        data.no_whatsapp = wa;
      } else data.no_whatsapp = null;
    }
  }
  return Object.keys(errors).length ? { errors } : { data };
}

/* ---------- Supabase ---------- */
// Pastikan token milik admin aktif. → { uid } | { status, data }
async function cekAdmin(cfg, token) {
  if (!token) return err(401, "unauthorized");
  let user;
  try {
    // apikey boleh secret/publishable; Authorization = token pengguna.
    user = await sbFetch(cfg, "/auth/v1/user", { headers: { Authorization: `Bearer ${token}` } });
  } catch (e) {
    if (e instanceof SupabaseError && (e.status === 401 || e.status === 403)) return err(401, "unauthorized");
    throw e;
  }
  if (!user || !UUID_RE.test(user.id || "")) return err(401, "unauthorized");
  const rows = await sbFetch(cfg, `/rest/v1/pengguna?id=eq.${user.id}&select=peran,aktif`);
  const p = Array.isArray(rows) ? rows[0] : null;
  if (!p || !p.aktif || p.peran !== "admin") return err(403, "forbidden");
  return { uid: user.id };
}

async function buatAuthUser(cfg, email, password, peran) {
  const user = await sbFetch(cfg, "/auth/v1/admin/users", {
    method: "POST",
    body: { email, password, email_confirm: true, app_metadata: { peran } },
  });
  if (!user || !user.id) throw new SupabaseError(500, "auth_no_id");
  return user.id;
}

async function hapusAuthUser(cfg, id) {
  try {
    await sbFetch(cfg, `/auth/v1/admin/users/${id}`, { method: "DELETE" });
  } catch (e) {
    console.error(`[admin] gagal membatalkan akun ${id}: ${e.message}`);
  }
}

// Buat akun Auth lalu profil (satu RPC = satu transaksi). Bila profil gagal, akun Auth dihapus lagi.
async function buatAkun(cfg, data, pendaftaranId = null) {
  // Cek kelas lebih dulu agar tidak perlu membuat lalu menghapus akun Auth.
  if (data.kelas_id) {
    const kelas = await sbFetch(cfg, `/rest/v1/kelas?id=eq.${data.kelas_id}&select=id`);
    if (!Array.isArray(kelas) || !kelas.length) return err(422, "validasi", { fields: { kelas_id: "tidak_ditemukan" } });
  }
  const password = passwordSementara();
  let id;
  try {
    id = await buatAuthUser(cfg, data.email, password, data.peran);
  } catch (e) {
    if (e instanceof SupabaseError && (e.code === "email_exists" || e.code === "user_already_exists" || (e.status === 422 && /already/i.test(e.detail || "")))) {
      return err(409, "sudah_ada", { field: data.peran === "siswa" ? "nis" : "email" });
    }
    throw e;
  }
  try {
    await sbFetch(cfg, "/rest/v1/rpc/buat_profil", {
      method: "POST",
      body: {
        p_id: id,
        p_peran: data.peran,
        p_nama: data.nama,
        p_nis: data.nis || null,
        p_tanggal_lahir: data.tanggal_lahir || null,
        p_jenis_kelamin: data.jenis_kelamin || null,
        p_nip: data.nip || null,
        p_no_whatsapp: data.no_whatsapp || null,
        p_kelas_id: data.kelas_id || null,
        p_pendaftaran_id: pendaftaranId,
      },
    });
  } catch (e) {
    await hapusAuthUser(cfg, id);
    if (e instanceof SupabaseError) {
      if (e.code === "23505") return err(409, "sudah_ada");
      // 23502: trigger anggota_kelas tidak menemukan kelas (tahun_ajaran NULL) — mis. kelas terhapus di tengah jalan.
      if (e.code === "23503" || e.code === "23502") return err(422, "validasi", { fields: { kelas_id: "tidak_ditemukan" } });
      if (e.code === "23514" || e.code === "22P02") return err(422, "validasi", { fields: {}, kode: e.detail || null });
    }
    throw e;
  }
  return ok(201, { id, login: data.peran === "siswa" ? data.nis : data.email, password_sementara: password });
}

/* ---------- Pembungkus umum ---------- */
function adminHandler(name, fn) {
  return async function handle({ body, ip, token }) {
    try {
      if (rateLimited(ip || "unknown")) return err(429, "rate_limited");
      const cfg = supabaseConfig();
      if (!cfg) {
        console.error(`[${name}] gagal: SUPABASE_URL / SUPABASE_SECRET_KEY belum diset`);
        return err(503, "unavailable");
      }
      const admin = await cekAdmin(cfg, token);
      if (admin.status) return admin;
      if (!body || typeof body !== "object" || Array.isArray(body)) return err(400, "bad_request");
      return await fn(cfg, body, admin.uid);
    } catch (e) {
      // Log jenis error saja, tanpa data pribadi.
      console.error(`[${name}] gagal: ${e && e.name === "AbortError" ? "timeout" : e && e.message}`);
      return err(503, "unavailable");
    }
  };
}

/* ---------- Handler ---------- */
// POST /api/admin/pengguna
const handleBuatPengguna = adminHandler("admin/pengguna", async (cfg, body) => {
  const { data, errors } = validasiPengguna(body);
  if (errors) return err(422, "validasi", { fields: errors });
  return buatAkun(cfg, data);
});

// POST /api/admin/reset-password
const handleResetPassword = adminHandler("admin/reset-password", async (cfg, body) => {
  if (typeof body.pengguna_id !== "string" || !UUID_RE.test(body.pengguna_id)) {
    return err(422, "validasi", { fields: { pengguna_id: "tidak_valid" } });
  }
  const rows = await sbFetch(cfg, `/rest/v1/pengguna?id=eq.${body.pengguna_id}&select=id`);
  if (!Array.isArray(rows) || !rows.length) return err(404, "tidak_ditemukan");
  const password = passwordSementara();
  await sbFetch(cfg, `/auth/v1/admin/users/${body.pengguna_id}`, { method: "PUT", body: { password } });
  return ok(200, { password_sementara: password });
});

// POST /api/admin/terima-siswa
const handleTerimaSiswa = adminHandler("admin/terima-siswa", async (cfg, body) => {
  const errors = {};
  if (typeof body.pendaftaran_id !== "string" || !UUID_RE.test(body.pendaftaran_id)) errors.pendaftaran_id = "tidak_valid";
  if (!nisValid(body.nis)) errors.nis = "tidak_valid";
  const k = kelasId(body.kelas_id);
  if (k.error) errors.kelas_id = k.error;
  if (Object.keys(errors).length) return err(422, "validasi", { fields: errors });

  const rows = await sbFetch(
    cfg,
    `/rest/v1/pendaftaran?id=eq.${body.pendaftaran_id}&select=id,nama_siswa,tanggal_lahir,jenis_kelamin,status`
  );
  const p = Array.isArray(rows) ? rows[0] : null;
  if (!p) return err(404, "tidak_ditemukan");
  if (!["diterima", "daftar_ulang"].includes(p.status)) return err(409, "status_tidak_sesuai", { status: p.status });

  const nis = body.nis.trim();
  return buatAkun(
    cfg,
    {
      peran: "siswa",
      nama: p.nama_siswa,
      nis,
      email: emailSiswa(nis),
      tanggal_lahir: p.tanggal_lahir,
      jenis_kelamin: p.jenis_kelamin,
      kelas_id: k.value,
    },
    p.id
  );
});

// GET /api/config — konfigurasi publik untuk supabase-js di browser.
function handleConfig() {
  const cfg = publicConfig();
  if (!cfg) return err(503, "unavailable");
  return ok(200, cfg);
}

module.exports = {
  handleBuatPengguna,
  handleResetPassword,
  handleTerimaSiswa,
  handleConfig,
  validasiPengguna,
  passwordSementara,
  emailSiswa,
  LIMITS,
  DOMAIN_SISWA,
};
