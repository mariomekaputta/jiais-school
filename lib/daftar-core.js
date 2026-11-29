/*
 * Logika pendaftaran siswa — dipakai bersama oleh:
 *   - server.js      (server lokal: npm start)
 *   - api/daftar.js  (Vercel Serverless Function)
 *
 * Menyimpan ke tabel Supabase `pendaftaran` lewat REST API (PostgREST) dengan
 * SUPABASE_SECRET_KEY (service_role). Key ini HANYA ada di server; tabel
 * pendaftaran tidak bisa diakses dengan anon key sama sekali (lihat migrasi).
 *
 * Validasi di sini memberi pesan per field ke pengguna. Database tetap
 * memvalidasi ulang (CHECK + trigger) sebagai pengaman terakhir.
 */
"use strict";

require("./env"); // .env lokal
const { createRateLimiter } = require("./rate-limit");

const LIMITS = {
  bodyBytes: 8 * 1024,
  timeoutMs: 10000, // batas waktu menunggu Supabase
  requestsPerMinute: 5, // per IP (per instance server); formulir tidak perlu lebih
};

/* ---------- Periode pendaftaran (FAQ no. 1), tanggal lokal Asia/Jakarta ---------- */
const TAHUN_AJARAN = "2027/2028";
const GELOMBANG = [
  { no: 1, mulai: "2026-11-01", selesai: "2027-01-31" },
  { no: 2, mulai: "2027-02-01", selesai: "2027-03-31" },
  { no: 3, mulai: "2027-04-01", selesai: "2027-05-31" },
];

// Cermin tabel `jenjang` untuk validasi cepat tanpa query tambahan.
// Jika data jenjang di database berubah, sesuaikan juga di sini.
const JENJANG = {
  sd: { kelasMin: 1, kelasMax: 6, usiaMin: 6 },
  smp: { kelasMin: 7, kelasMax: 9, usiaMin: null },
  sma: { kelasMin: 10, kelasMax: 12, usiaMin: null },
};

const ENUMS = {
  jenis: ["baru", "pindahan"],
  jenis_kelamin: ["L", "P"],
  hubungan_wali: ["ayah", "ibu", "wali"],
  ajukan_beasiswa: ["tidak", "prestasi", "kebutuhan"],
};

function tanggalJakarta(now) {
  // en-CA → format YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(now);
}

function gelombangAktif(now = new Date()) {
  const today = tanggalJakarta(now);
  const g = GELOMBANG.find((x) => x.mulai <= today && today <= x.selesai);
  return g ? g.no : null;
}

/* ---------- Normalisasi input ---------- */
function teks(value, max) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max + 1); // +1 agar kelebihan tetap terdeteksi
}

// 0812-0000-2026 / +62 812 0000 2026 / 62812... / 812... → 6281200002026
function normalisasiWa(value) {
  if (typeof value !== "string" && typeof value !== "number") return "";
  let d = String(value).replace(/[\s\-().]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  if (!/^[0-9]+$/.test(d)) return "";
  if (d.startsWith("0")) d = "62" + d.slice(1);
  else if (d.startsWith("8")) d = "62" + d;
  return d;
}

function tanggalValid(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// Usia minimal per 1 Juli tahun pertama tahun ajaran.
function usiaCukup(tanggalLahir, usiaMin, tahunAjaran) {
  const tahun = Number(tahunAjaran.slice(0, 4));
  const [y, m, d] = tanggalLahir.split("-").map(Number);
  let usia = tahun - y;
  if (m > 7 || (m === 7 && d > 1)) usia -= 1;
  return usia >= usiaMin;
}

/*
 * Validasi body → { data } atau { errors: { field: kode } }.
 * Kode error sengaja pendek dan stabil agar mudah diterjemahkan di front-end.
 */
function validasi(body, now = new Date()) {
  const errors = {};
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : {};

  const jenjang_kode = typeof b.jenjang === "string" ? b.jenjang.toLowerCase() : "";
  const j = JENJANG[jenjang_kode];
  if (!j) errors.jenjang = "tidak_valid";

  const jenis = ENUMS.jenis.includes(b.jenis) ? b.jenis : null;
  if (!jenis) errors.jenis = "tidak_valid";

  // Siswa baru otomatis ke kelas awal; pindahan wajib memilih kelas.
  let kelas_tujuan = Number(b.kelas_tujuan);
  if (j && jenis === "baru" && (b.kelas_tujuan === undefined || b.kelas_tujuan === null || b.kelas_tujuan === "")) {
    kelas_tujuan = j.kelasMin;
  }
  if (j && jenis) {
    if (!Number.isInteger(kelas_tujuan) || kelas_tujuan < j.kelasMin || kelas_tujuan > j.kelasMax) {
      errors.kelas_tujuan = "tidak_sesuai_jenjang";
    } else if (jenis === "baru" && kelas_tujuan !== j.kelasMin) {
      errors.kelas_tujuan = "siswa_baru_harus_kelas_awal";
    }
  }

  const nama_siswa = teks(b.nama_siswa, 100);
  if (nama_siswa.length < 2) errors.nama_siswa = "wajib";
  else if (nama_siswa.length > 100) errors.nama_siswa = "terlalu_panjang";

  const tanggal_lahir = typeof b.tanggal_lahir === "string" ? b.tanggal_lahir.trim() : "";
  if (!tanggalValid(tanggal_lahir) || tanggal_lahir < "1990-01-01" || tanggal_lahir >= tanggalJakarta(now)) {
    errors.tanggal_lahir = "tidak_valid";
  } else if (j && j.usiaMin && jenis === "baru" && !usiaCukup(tanggal_lahir, j.usiaMin, TAHUN_AJARAN)) {
    errors.tanggal_lahir = "usia_belum_cukup";
  }

  const jenis_kelamin = ENUMS.jenis_kelamin.includes(b.jenis_kelamin) ? b.jenis_kelamin : null;
  if (!jenis_kelamin) errors.jenis_kelamin = "tidak_valid";

  const sekolah_asal = teks(b.sekolah_asal, 150) || null;
  if (sekolah_asal && sekolah_asal.length > 150) errors.sekolah_asal = "terlalu_panjang";
  else if (jenis === "pindahan" && !sekolah_asal) errors.sekolah_asal = "wajib_untuk_pindahan";

  const nama_wali = teks(b.nama_wali, 100);
  if (nama_wali.length < 2) errors.nama_wali = "wajib";
  else if (nama_wali.length > 100) errors.nama_wali = "terlalu_panjang";

  const hubungan_wali = ENUMS.hubungan_wali.includes(b.hubungan_wali) ? b.hubungan_wali : null;
  if (!hubungan_wali) errors.hubungan_wali = "tidak_valid";

  const no_whatsapp = normalisasiWa(b.no_whatsapp);
  if (!/^62[0-9]{8,13}$/.test(no_whatsapp)) errors.no_whatsapp = "tidak_valid";

  const emailRaw = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  const email = emailRaw || null;
  if (email && (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) errors.email = "tidak_valid";

  const ajukan_beasiswa = b.ajukan_beasiswa === undefined || b.ajukan_beasiswa === "" ? "tidak" : b.ajukan_beasiswa;
  if (!ENUMS.ajukan_beasiswa.includes(ajukan_beasiswa)) errors.ajukan_beasiswa = "tidak_valid";
  else if (ajukan_beasiswa !== "tidak" && jenjang_kode === "sd") errors.ajukan_beasiswa = "tidak_tersedia_untuk_sd";

  const catatanRaw = typeof b.catatan === "string" ? b.catatan.trim() : "";
  const catatan = catatanRaw ? catatanRaw.slice(0, 1001) : null;
  if (catatan && catatan.length > 1000) errors.catatan = "terlalu_panjang";

  if (Object.keys(errors).length) return { errors };
  return {
    data: {
      jenjang_kode,
      kelas_tujuan,
      jenis,
      nama_siswa,
      tanggal_lahir,
      jenis_kelamin,
      sekolah_asal,
      nama_wali,
      hubungan_wali,
      no_whatsapp,
      email,
      ajukan_beasiswa,
      catatan,
    },
  };
}

/* ---------- Supabase REST ---------- */
function supabaseConfig() {
  // Terima juga URL yang ikut disalin dengan akhiran /rest/v1/.
  const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const key = process.env.SUPABASE_SECRET_KEY || "";
  return url && key ? { url, key } : null;
}
if (!supabaseConfig()) {
  console.warn("[peringatan] SUPABASE_URL / SUPABASE_SECRET_KEY belum diset. /api/daftar akan membalas 503.");
}

function supabaseHeaders(key) {
  const headers = { apikey: key, "Content-Type": "application/json" };
  // Key lama (service_role) berupa JWT dan juga dikirim sebagai Bearer.
  // Secret key baru (sb_secret_...) cukup lewat header apikey.
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  return headers;
}

class SupabaseError extends Error {
  constructor(status, code) {
    super(`supabase_${status}_${code || "unknown"}`);
    this.status = status;
    this.code = code;
  }
}

async function insertPendaftaran(row, cfg) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIMITS.timeoutMs);
  try {
    const r = await fetch(`${cfg.url}/rest/v1/pendaftaran?select=id,gelombang,status`, {
      method: "POST",
      signal: controller.signal,
      headers: { ...supabaseHeaders(cfg.key), Prefer: "return=representation" },
      body: JSON.stringify(row),
    });
    const payload = await r.json().catch(() => null);
    if (!r.ok) throw new SupabaseError(r.status, payload && payload.code);
    const saved = Array.isArray(payload) ? payload[0] : payload;
    if (!saved || !saved.id) throw new SupabaseError(r.status, "empty");
    return saved;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- Handler ---------- */
const rateLimited = createRateLimiter({ limit: LIMITS.requestsPerMinute });

/*
 * Proses satu request pendaftaran yang sudah di-parse.
 * Input : { body, ip, now? }
 * Output: { status, data } — tidak pernah throw.
 *
 *   201 { id, gelombang, status }        tersimpan
 *   400 { error: "bad_request" }         body bukan objek / honeypot terisi
 *   409 { error: "pendaftaran_ditutup" } di luar periode gelombang
 *   409 { error: "sudah_terdaftar" }     anak yang sama sudah terdaftar tahun ini
 *   422 { error: "validasi", fields }    field tidak valid
 *   429 { error: "rate_limited" }
 *   503 { error: "unavailable" }         Supabase belum diset / gagal
 */
async function handleDaftarPayload({ body, ip, now = new Date() }) {
  try {
    if (rateLimited(ip || "unknown")) return { status: 429, data: { error: "rate_limited" } };
    if (!body || typeof body !== "object" || Array.isArray(body)) return { status: 400, data: { error: "bad_request" } };

    // Honeypot: field tersembunyi di formulir yang hanya diisi bot.
    if (typeof body.website === "string" && body.website.trim()) return { status: 400, data: { error: "bad_request" } };

    const gelombang = gelombangAktif(now);
    if (!gelombang) return { status: 409, data: { error: "pendaftaran_ditutup" } };

    const { data, errors } = validasi(body, now);
    if (errors) return { status: 422, data: { error: "validasi", fields: errors } };

    const cfg = supabaseConfig();
    if (!cfg) {
      console.error("[daftar] gagal: SUPABASE_URL / SUPABASE_SECRET_KEY belum diset");
      return { status: 503, data: { error: "unavailable" } };
    }

    const saved = await insertPendaftaran({ ...data, tahun_ajaran: TAHUN_AJARAN, gelombang }, cfg);
    return { status: 201, data: { id: saved.id, gelombang: saved.gelombang, status: saved.status } };
  } catch (e) {
    if (e instanceof SupabaseError) {
      if (e.code === "23505") return { status: 409, data: { error: "sudah_terdaftar" } };
      // Lolos validasi di sini tapi ditolak database (CHECK/trigger) → data memang tidak valid.
      if (e.code === "23514" || e.code === "23503" || e.code === "22P02") {
        console.error(`[daftar] ditolak database: ${e.message}`);
        return { status: 422, data: { error: "validasi", fields: {} } };
      }
    }
    // Log hanya jenis error, tanpa data pribadi pendaftar.
    console.error(`[daftar] gagal: ${e && e.name === "AbortError" ? "timeout" : e && e.message}`);
    return { status: 503, data: { error: "unavailable" } };
  }
}

module.exports = { handleDaftarPayload, validasi, gelombangAktif, normalisasiWa, LIMITS, TAHUN_AJARAN };
