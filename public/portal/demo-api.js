/*
 * Mode demo portal: data tiruan di memori browser, antarmuka sama dengan supabase-api.js.
 * Dipakai untuk mencoba UI tanpa Supabase (buka /portal/?demo). Aturan akses di sini hanya
 * meniru garis besar RLS untuk keperluan tampilan — keamanan sesungguhnya ada di database.
 * Data hilang saat tab ditutup.
 */
export const mode = "demo";

const STORE_KEY = "jiais-portal-demo";
const now = () => new Date();
const iso = (d) => new Date(d).toISOString();
const hari = (n) => iso(Date.now() + n * 86400000);
let seq = 1000;
const id = () => ++seq;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "u" + id());

function seed() {
  return {
    uid: null,
    pengguna: [
      { id: "a1", peran: "admin", nama: "Admin Demo", aktif: true, email: "admin.demo@jiais.sch.id" },
      { id: "g1", peran: "guru", nama: "Sari Wulandari", aktif: true, email: "sari.demo@jiais.sch.id", nip: "DEMO-001" },
      { id: "g2", peran: "guru", nama: "Budi Santoso", aktif: true, email: "budi.demo@jiais.sch.id", nip: "DEMO-002" },
      { id: "s1", peran: "siswa", nama: "Andi Pratama", aktif: true, nis: "990001" },
      { id: "s2", peran: "siswa", nama: "Bunga Lestari", aktif: true, nis: "990002" },
      { id: "s3", peran: "siswa", nama: "Citra Maharani", aktif: true, nis: "990101" },
      { id: "s4", peran: "siswa", nama: "Dimas Saputra", aktif: true, nis: "990003" },
    ],
    periode: [{ id: 1, tahun_ajaran: "2026/2027", semester: 1, mulai: "2026-07-13", selesai: "2026-12-18", aktif: true }],
    kelas: [
      { id: 1, tahun_ajaran: "2026/2027", jenjang_kode: "smp", tingkat: 7, nama: "7A-Demo", wali_kelas_id: "g1" },
      { id: 2, tahun_ajaran: "2026/2027", jenjang_kode: "sma", tingkat: 10, nama: "10A-Demo", wali_kelas_id: "g2" },
    ],
    anggota: [
      { kelas_id: 1, siswa_id: "s1" },
      { kelas_id: 1, siswa_id: "s2" },
      { kelas_id: 2, siswa_id: "s3" },
    ],
    mapel: [
      { id: 1, kode: "smp-mat", nama: "Matematika", jenjang_kode: "smp" },
      { id: 2, kode: "smp-ipa", nama: "IPA", jenjang_kode: "smp" },
      { id: 3, kode: "smp-inf", nama: "Informatika & AI", jenjang_kode: "smp" },
      { id: 4, kode: "smp-bing", nama: "Bahasa Inggris", jenjang_kode: "smp" },
      { id: 5, kode: "sma-mat", nama: "Matematika", jenjang_kode: "sma" },
      { id: 6, kode: "sma-fis", nama: "Fisika", jenjang_kode: "sma" },
      { id: 7, kode: "sma-ai", nama: "AI & Data Science", jenjang_kode: "sma" },
    ],
    pengajaran: [
      { id: 1, periode_id: 1, kelas_id: 1, mapel_id: 1, guru_id: "g1" },
      { id: 2, periode_id: 1, kelas_id: 1, mapel_id: 2, guru_id: "g2" },
      { id: 3, periode_id: 1, kelas_id: 1, mapel_id: 3, guru_id: "g1" },
      { id: 4, periode_id: 1, kelas_id: 2, mapel_id: 5, guru_id: "g1" },
      { id: 5, periode_id: 1, kelas_id: 2, mapel_id: 7, guru_id: "g2" },
    ],
    jadwal: [
      { id: 1, pengajaran_id: 1, hari: 1, jam_mulai: "07:15:00", jam_selesai: "08:35:00", ruang: "R-7A" },
      { id: 2, pengajaran_id: 2, hari: 1, jam_mulai: "08:35:00", jam_selesai: "09:55:00", ruang: "Lab IPA" },
      { id: 3, pengajaran_id: 3, hari: 2, jam_mulai: "07:15:00", jam_selesai: "08:35:00", ruang: "Lab Komputer" },
      { id: 4, pengajaran_id: 4, hari: 1, jam_mulai: "10:15:00", jam_selesai: "11:35:00", ruang: "R-10A" },
      { id: 5, pengajaran_id: 2, hari: 3, jam_mulai: "07:15:00", jam_selesai: "08:35:00", ruang: "Lab IPA" },
      { id: 6, pengajaran_id: 5, hari: 4, jam_mulai: "08:35:00", jam_selesai: "09:55:00", ruang: "Lab Komputer" },
      { id: 7, pengajaran_id: 1, hari: 4, jam_mulai: "07:15:00", jam_selesai: "08:35:00", ruang: "R-7A" },
    ],
    pengumuman: [
      { id: 1, penulis_id: "a1", judul: "Libur akhir semester ganjil", isi: "Libur semester dimulai 19 Desember 2026.\nMasuk kembali 4 Januari 2027.", sasaran: "semua", disematkan: true, terbit_at: hari(-2) },
      { id: 2, penulis_id: "a1", judul: "Rapat guru Jumat", isi: "Rapat evaluasi semester, Jumat pukul 14.00 di aula.", sasaran: "peran", sasaran_peran: "guru", disematkan: false, terbit_at: hari(-1) },
      { id: 3, penulis_id: "a1", judul: "Pameran karya SMP", isi: "Siswa SMP menampilkan proyek AI di pameran karya, 17 Desember 2026.", sasaran: "jenjang", sasaran_jenjang: "smp", disematkan: false, terbit_at: hari(-3) },
      { id: 4, penulis_id: "g1", judul: "Bawa kalkulator besok", isi: "Pelajaran Matematika besok memakai kalkulator.", sasaran: "kelas", sasaran_kelas_id: 1, disematkan: false, terbit_at: hari(-0.2) },
    ],
    dibaca: [],
    materi: [
      { id: 1, pengajaran_id: 1, judul: "Bilangan bulat dan operasinya", deskripsi: "Penjumlahan, pengurangan, dan perkalian bilangan bulat.", pertemuan_ke: 1, terbit_at: hari(-10) },
      { id: 2, pengajaran_id: 3, judul: "Apa itu kecerdasan buatan?", deskripsi: "Pengantar AI: contoh di kehidupan sehari-hari.", pertemuan_ke: 1, terbit_at: hari(-8) },
      { id: 3, pengajaran_id: 1, judul: "Pecahan (draf)", deskripsi: "Belum diterbitkan.", pertemuan_ke: 2, terbit_at: hari(3) },
    ],
    tugas: [
      { id: 1, pengajaran_id: 1, judul: "Latihan bilangan bulat", instruksi: "Kerjakan soal 1–10 halaman 12.", terbit_at: hari(-5), tenggat: hari(5), nilai_maks: 100, terima_terlambat: false },
      { id: 2, pengajaran_id: 3, judul: "Temukan 3 contoh AI di rumahmu", instruksi: "Tulis 3 contoh dan jelaskan singkat.", terbit_at: hari(-6), tenggat: hari(-1), nilai_maks: 100, terima_terlambat: true },
      { id: 3, pengajaran_id: 1, judul: "Kuis bilangan bulat", instruksi: "Kuis singkat 5 soal.", terbit_at: hari(-9), tenggat: hari(-4), nilai_maks: 50, terima_terlambat: false },
    ],
    pengumpulan: [
      { id: 1, tugas_id: 3, siswa_id: "s1", teks: "Jawaban kuis: 1) -3 2) 12 3) -20 4) 0 5) 7", dikumpulkan_at: hari(-5), terlambat: false, nilai: 45, komentar: "Bagus, teliti lagi nomor 3.", dinilai_oleh: "g1", dinilai_at: hari(-3) },
      { id: 2, tugas_id: 1, siswa_id: "s2", teks: "Sudah saya kerjakan, terlampir.", dikumpulkan_at: hari(-1), terlambat: false, nilai: null, komentar: null },
    ],
    berkas: [
      { id: "b1", materi_id: 1, storage_path: "materi/1/b1", nama_asli: "modul-bilangan-bulat.pdf", mime: "application/pdf", ukuran: 248000, diunggah_oleh: "g1" },
      { id: "b2", pengumpulan_id: 2, storage_path: "pengumpulan/2/b2", nama_asli: "jawaban-bunga.jpg", mime: "image/jpeg", ukuran: 512000, diunggah_oleh: "s2" },
    ],
    pendaftaran: [
      { id: "d1", nama_siswa: "Eka Putri", jenjang_kode: "smp", kelas_tujuan: 7, tanggal_lahir: "2014-09-09", status: "diterima", tahun_ajaran: "2027/2028", created_at: hari(-20) },
      { id: "d2", nama_siswa: "Fajar Nugroho", jenjang_kode: "sma", kelas_tujuan: 10, tanggal_lahir: "2011-02-14", status: "diterima", tahun_ajaran: "2027/2028", created_at: hari(-18) },
    ],
  };
}

let db = seed();
function simpan() {
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify({ db, seq }));
  } catch {
    /* mode demo tetap jalan tanpa penyimpanan */
  }
}
function muat() {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    if (raw) ({ db, seq } = JSON.parse(raw));
  } catch {
    db = seed();
  }
}

function gagal(code, message = code) {
  const e = new Error(message);
  e.code = code;
  throw e;
}
const tunda = () => new Promise((r) => setTimeout(r, 120)); // terasa seperti jaringan

/* ---------- Aturan akses (tiruan RLS) ---------- */
const saya = () => db.pengguna.find((u) => u.id === db.uid && u.aktif) || null;
const peran = () => saya()?.peran ?? null;
const isAdmin = () => peran() === "admin";
const pengajaranById = (pid) => db.pengajaran.find((p) => p.id === pid);
const mengajar = (pid) => peran() === "guru" && pengajaranById(pid)?.guru_id === db.uid;
const diKelas = (kid) => peran() === "siswa" && db.anggota.some((a) => a.kelas_id === kid && a.siswa_id === db.uid);
const guruDiKelas = (kid) =>
  peran() === "guru" &&
  (db.pengajaran.some((p) => p.kelas_id === kid && p.guru_id === db.uid) || db.kelas.find((k) => k.id === kid)?.wali_kelas_id === db.uid);
const lihatKelas = (kid) => isAdmin() || diKelas(kid) || guruDiKelas(kid);
const lihatPengajaran = (pid) => lihatKelas(pengajaranById(pid)?.kelas_id);
const terbit = (r) => new Date(r.terbit_at) <= now();
const nama = (uid) => db.pengguna.find((u) => u.id === uid)?.nama ?? null;
const butuhLogin = () => saya() || gagal("42501", "permission denied");
const butuhAdmin = () => isAdmin() || gagal("forbidden");

function lihatPengumuman(p) {
  if (!saya()) return false;
  if (isAdmin() || p.penulis_id === db.uid) return true;
  if (!terbit(p) || (p.kedaluwarsa_at && new Date(p.kedaluwarsa_at) <= now())) return false;
  switch (p.sasaran) {
    case "semua": return true;
    case "peran": return p.sasaran_peran === peran();
    case "jenjang": return db.kelas.some((k) => k.jenjang_kode === p.sasaran_jenjang && (diKelas(k.id) || guruDiKelas(k.id)));
    case "kelas": return lihatKelas(p.sasaran_kelas_id);
    default: return false;
  }
}
const lihatMateri = (m) => isAdmin() || mengajar(m.pengajaran_id) || (terbit(m) && lihatPengajaran(m.pengajaran_id));
const berkasDari = (key, val) => db.berkas.filter((b) => b[key] === val);

/* ---------- Auth ---------- */
export async function init() {
  muat();
}

export function loginKeEmail(login) {
  return login;
}

export async function masuk(login, _password) {
  await tunda();
  const v = String(login || "").trim().toLowerCase();
  const u = db.pengguna.find((x) => x.nis === v || x.email === v || x.id === v);
  if (!u) gagal("invalid_credentials", "Invalid login credentials");
  db.uid = u.id;
  simpan();
}

export async function keluar() {
  db.uid = null;
  simpan();
}

export async function adaSesi() {
  return Boolean(db.uid);
}

export function onAuthChange() {}

export async function gantiPassword() {
  await tunda();
}

export async function profil() {
  await tunda();
  const u = saya();
  if (!u) return null;
  const pr = db.periode.find((p) => p.aktif);
  const a = db.anggota.find((x) => x.siswa_id === u.id);
  const k = a && db.kelas.find((x) => x.id === a.kelas_id);
  return {
    id: u.id, nama: u.nama, peran: u.peran, nis: u.nis ?? null,
    kelas_id: k?.id ?? null, kelas_nama: k?.nama ?? null, jenjang_kode: k?.jenjang_kode ?? null,
    periode_id: pr?.id ?? null, tahun_ajaran: pr?.tahun_ajaran ?? null, semester: pr?.semester ?? null,
  };
}

/* ---------- Pengumuman ---------- */
export async function daftarPengumuman() {
  await tunda();
  butuhLogin();
  return db.pengumuman
    .filter(lihatPengumuman)
    .map((p) => ({
      ...p,
      penulis_nama: nama(p.penulis_id),
      status: !terbit(p) ? "terjadwal" : p.kedaluwarsa_at && new Date(p.kedaluwarsa_at) <= now() ? "kedaluwarsa" : "aktif",
      sudah_dibaca: db.dibaca.some((d) => d.pengumuman_id === p.id && d.pengguna_id === db.uid),
    }))
    .sort((a, b) => b.disematkan - a.disematkan || new Date(b.terbit_at) - new Date(a.terbit_at));
}

export async function tandaiDibaca(pid) {
  if (!db.dibaca.some((d) => d.pengumuman_id === pid && d.pengguna_id === db.uid)) {
    db.dibaca.push({ pengumuman_id: pid, pengguna_id: db.uid });
    simpan();
  }
}

export async function buatPengumuman(row) {
  await tunda();
  butuhLogin();
  if (!isAdmin() && !(row.sasaran === "kelas" && guruDiKelas(row.sasaran_kelas_id))) gagal("42501", "row-level security");
  const p = { id: id(), penulis_id: db.uid, disematkan: false, terbit_at: iso(now()), ...row };
  db.pengumuman.push(p);
  simpan();
  return p;
}

export async function hapusPengumuman(pid) {
  db.pengumuman = db.pengumuman.filter((p) => !(p.id === pid && (isAdmin() || p.penulis_id === db.uid)));
  simpan();
}

/* ---------- Jadwal & pengajaran ---------- */
function pengajaranLengkap(p) {
  const k = db.kelas.find((x) => x.id === p.kelas_id);
  const m = db.mapel.find((x) => x.id === p.mapel_id);
  return { ...p, kelas_nama: k.nama, jenjang_kode: k.jenjang_kode, mapel_nama: m.nama, guru_nama: nama(p.guru_id) };
}

export async function jadwal(filter, periodeId) {
  await tunda();
  butuhLogin();
  return db.jadwal
    .map((j) => {
      const p = pengajaranLengkap(pengajaranById(j.pengajaran_id));
      return { ...j, periode_id: p.periode_id, kelas_id: p.kelas_id, kelas_nama: p.kelas_nama, mapel_nama: p.mapel_nama, guru_id: p.guru_id, guru_nama: p.guru_nama };
    })
    .filter((j) => (!periodeId || j.periode_id === periodeId) && Object.entries(filter).every(([k, v]) => j[k] === v))
    .sort((a, b) => a.hari - b.hari || a.jam_mulai.localeCompare(b.jam_mulai));
}

export async function daftarPengajaran(filter, periodeId) {
  await tunda();
  butuhLogin();
  return db.pengajaran
    .map(pengajaranLengkap)
    .filter((p) => (!periodeId || p.periode_id === periodeId) && Object.entries(filter).every(([k, v]) => p[k] === v))
    .sort((a, b) => a.kelas_nama.localeCompare(b.kelas_nama) || a.mapel_nama.localeCompare(b.mapel_nama));
}

export async function pengajaran(pid) {
  await tunda();
  const p = pengajaranById(pid);
  return p && saya() ? pengajaranLengkap(p) : null;
}

/* ---------- Materi & berkas ---------- */
export async function daftarMateri(pid) {
  await tunda();
  return db.materi
    .filter((m) => m.pengajaran_id === pid && lihatMateri(m))
    .map((m) => ({ ...m, berkas: berkasDari("materi_id", m.id) }))
    .sort((a, b) => (a.pertemuan_ke ?? 99) - (b.pertemuan_ke ?? 99));
}

export async function buatMateri(row) {
  await tunda();
  if (!isAdmin() && !mengajar(row.pengajaran_id)) gagal("42501", "row-level security");
  const m = { id: id(), terbit_at: iso(now()), ...row };
  db.materi.push(m);
  simpan();
  return m;
}

export async function hapusMateri(m) {
  db.berkas = db.berkas.filter((b) => b.materi_id !== m.id);
  db.materi = db.materi.filter((x) => x.id !== m.id);
  simpan();
}

export async function unggahBerkas(pemilik, file) {
  await tunda();
  if (file.size > 26214400) gagal("413", "Payload too large");
  if (pemilik.pengumpulan_id) {
    const p = db.pengumpulan.find((x) => x.id === pemilik.pengumpulan_id);
    if (!p || p.siswa_id !== db.uid || p.nilai != null) gagal("42501", "row-level security");
  }
  const bid = uuid();
  const [k, v] = Object.entries(pemilik)[0];
  const b = { id: bid, ...pemilik, storage_path: `${k.replace("_id", "")}/${v}/${bid}`, nama_asli: file.name, mime: file.type || "application/octet-stream", ukuran: file.size, diunggah_oleh: db.uid };
  db.berkas.push(b);
  simpan();
  return b;
}

export async function urlUnduh(b) {
  const isi = `Mode demo: ini pengganti file "${b.nama_asli}". Di portal sungguhan file asli diunduh dari Supabase Storage.`;
  return URL.createObjectURL(new Blob([isi], { type: "text/plain" }));
}

export async function hapusBerkas(b) {
  db.berkas = db.berkas.filter((x) => x.id !== b.id);
  simpan();
}

/* ---------- Tugas ---------- */
const lihatTugas = (t) => isAdmin() || mengajar(t.pengajaran_id) || (terbit(t) && lihatPengajaran(t.pengajaran_id));

export async function daftarTugas(pid) {
  await tunda();
  return db.tugas
    .filter((t) => t.pengajaran_id === pid && lihatTugas(t))
    .map((t) => ({ ...t, berkas: berkasDari("tugas_id", t.id) }))
    .sort((a, b) => new Date(b.tenggat) - new Date(a.tenggat));
}

export async function tugasSiswa(pid) {
  await tunda();
  return db.tugas
    .filter((t) => (!pid || t.pengajaran_id === pid) && lihatTugas(t) && diKelas(pengajaranById(t.pengajaran_id).kelas_id))
    .map((t) => {
      const p = pengajaranLengkap(pengajaranById(t.pengajaran_id));
      const s = db.pengumpulan.find((x) => x.tugas_id === t.id && x.siswa_id === db.uid);
      return {
        ...t, kelas_id: p.kelas_id, mapel_nama: p.mapel_nama,
        pengumpulan_id: s?.id ?? null, dikumpulkan_at: s?.dikumpulkan_at ?? null, nilai: s?.nilai ?? null, komentar: s?.komentar ?? null,
        status: s?.nilai != null ? "dinilai" : s?.terlambat ? "terlambat" : s ? "dikumpulkan" : "belum",
      };
    })
    .sort((a, b) => new Date(a.tenggat) - new Date(b.tenggat));
}

export async function tugas(tid) {
  await tunda();
  const t = db.tugas.find((x) => x.id === tid);
  return t && lihatTugas(t) ? { ...t, berkas: berkasDari("tugas_id", t.id) } : null;
}

export async function buatTugas(row) {
  await tunda();
  if (!isAdmin() && !mengajar(row.pengajaran_id)) gagal("42501", "row-level security");
  if (new Date(row.tenggat) <= new Date(row.terbit_at || now())) gagal("23514", "tugas_tenggat_check");
  const t = { id: id(), terbit_at: iso(now()), nilai_maks: 100, terima_terlambat: false, ...row };
  db.tugas.push(t);
  simpan();
  return t;
}

export async function hapusTugas(t) {
  if (db.pengumpulan.some((p) => p.tugas_id === t.id)) gagal("23503", "masih dipakai");
  db.berkas = db.berkas.filter((b) => b.tugas_id !== t.id);
  db.tugas = db.tugas.filter((x) => x.id !== t.id);
  simpan();
}

export async function pengumpulanSaya(tid) {
  await tunda();
  const s = db.pengumpulan.find((x) => x.tugas_id === tid && x.siswa_id === db.uid);
  return s ? { ...s, berkas: berkasDari("pengumpulan_id", s.id) } : null;
}

export async function kumpulkan(tid, teks, pid) {
  await tunda();
  const t = db.tugas.find((x) => x.id === tid);
  const lewat = now() > new Date(t.tenggat);
  if (lewat && !t.terima_terlambat) gagal("23514", "tenggat_lewat");
  if (pid) {
    const s = db.pengumpulan.find((x) => x.id === pid);
    if (s.nilai != null) gagal("23514", "sudah_dinilai");
    Object.assign(s, { teks, dikumpulkan_at: iso(now()), terlambat: lewat });
    simpan();
    return s;
  }
  const s = { id: id(), tugas_id: tid, siswa_id: db.uid, teks, dikumpulkan_at: iso(now()), terlambat: lewat, nilai: null, komentar: null };
  db.pengumpulan.push(s);
  simpan();
  return s;
}

export async function daftarPengumpulan(tid) {
  await tunda();
  const t = db.tugas.find((x) => x.id === tid);
  if (!isAdmin() && !mengajar(t.pengajaran_id)) return [];
  return db.pengumpulan
    .filter((s) => s.tugas_id === tid)
    .map((s) => {
      const u = db.pengguna.find((x) => x.id === s.siswa_id);
      return { ...s, siswa_nama: u.nama, nis: u.nis, tugas_judul: t.judul, tenggat: t.tenggat, nilai_maks: t.nilai_maks, berkas: berkasDari("pengumpulan_id", s.id) };
    })
    .sort((a, b) => a.siswa_nama.localeCompare(b.siswa_nama));
}

export async function beriNilai(pid, nilai, komentar) {
  await tunda();
  const s = db.pengumpulan.find((x) => x.id === pid);
  const t = db.tugas.find((x) => x.id === s.tugas_id);
  if (!mengajar(t.pengajaran_id)) gagal("42501", "bukan_pengajar");
  if (nilai != null && nilai > t.nilai_maks) gagal("23514", "nilai_melebihi_maks");
  Object.assign(s, { nilai, komentar, dinilai_oleh: nilai == null ? null : db.uid, dinilai_at: nilai == null ? null : iso(now()) });
  simpan();
  return s;
}

export async function anggotaKelas(kid) {
  await tunda();
  if (!lihatKelas(kid)) return [];
  return db.anggota
    .filter((a) => a.kelas_id === kid)
    .map((a) => db.pengguna.find((u) => u.id === a.siswa_id))
    .map((u) => ({ id: u.id, nis: isAdmin() || peran() === "guru" ? u.nis : null, nama: u.nama }))
    .sort((a, b) => a.nama.localeCompare(b.nama));
}

/* ---------- Admin ---------- */
export async function daftarPengguna() {
  await tunda();
  butuhAdmin();
  return db.pengguna.map((u) => ({ ...u, siswa: u.nis ? { nis: u.nis } : null, guru: u.peran === "guru" ? { nip: u.nip } : null }));
}

export async function setAktif(uid, aktif) {
  butuhAdmin();
  db.pengguna.find((u) => u.id === uid).aktif = aktif;
  simpan();
}

export async function daftarPeriode() {
  return db.periode;
}

export async function daftarKelas(ta) {
  await tunda();
  return db.kelas
    .filter((k) => !ta || k.tahun_ajaran === ta)
    .map((k) => ({ ...k, wali_nama: nama(k.wali_kelas_id), jumlah_siswa: db.anggota.filter((a) => a.kelas_id === k.id).length }))
    .sort((a, b) => a.tingkat - b.tingkat || a.nama.localeCompare(b.nama));
}

const BATAS = { sd: [1, 6], smp: [7, 9], sma: [10, 12] };
export async function buatKelas(row) {
  await tunda();
  butuhAdmin();
  const [min, max] = BATAS[row.jenjang_kode];
  if (row.tingkat < min || row.tingkat > max) gagal("23514", "tingkat_tidak_sesuai_jenjang");
  if (db.kelas.some((k) => k.tahun_ajaran === row.tahun_ajaran && k.nama === row.nama)) gagal("23505", "duplicate");
  const k = { id: id(), ...row };
  db.kelas.push(k);
  simpan();
  return k;
}

export async function tambahAnggota(kid, sid) {
  butuhAdmin();
  db.anggota.push({ kelas_id: kid, siswa_id: sid });
  simpan();
}

export async function hapusAnggota(kid, sid) {
  butuhAdmin();
  db.anggota = db.anggota.filter((a) => !(a.kelas_id === kid && a.siswa_id === sid));
  simpan();
}

export async function siswaTanpaKelas() {
  await tunda();
  const ada = new Set(db.anggota.map((a) => a.siswa_id));
  return db.pengguna
    .filter((u) => u.peran === "siswa" && u.aktif && !ada.has(u.id))
    .map((u) => ({ id: u.id, nis: u.nis, nama: u.nama }));
}

export async function daftarMapel(jenjang) {
  return db.mapel.filter((m) => !jenjang || m.jenjang_kode === jenjang);
}

export async function daftarGuru() {
  return db.pengguna.filter((u) => u.peran === "guru" && u.aktif).map((u) => ({ id: u.id, nama: u.nama }));
}

export async function buatPengajaran(row) {
  await tunda();
  butuhAdmin();
  if (db.pengajaran.some((p) => p.periode_id === row.periode_id && p.kelas_id === row.kelas_id && p.mapel_id === row.mapel_id)) gagal("23505", "duplicate");
  const p = { id: id(), ...row };
  db.pengajaran.push(p);
  simpan();
  return p;
}

const tumpang = (a, b) => a.jam_mulai < b.jam_selesai && b.jam_mulai < a.jam_selesai;
export async function buatJadwal(row) {
  await tunda();
  butuhAdmin();
  const p = pengajaranById(row.pengajaran_id);
  const norm = (t) => (t.length === 5 ? t + ":00" : t);
  const baru = { ...row, jam_mulai: norm(row.jam_mulai), jam_selesai: norm(row.jam_selesai) };
  for (const j of db.jadwal) {
    const q = pengajaranById(j.pengajaran_id);
    if (j.hari !== baru.hari || !tumpang(j, baru)) continue;
    if (q.kelas_id === p.kelas_id) gagal("23P01", 'conflicting key value violates exclusion constraint "jadwal_kelas_bentrok"');
    if (q.guru_id === p.guru_id) gagal("23P01", 'conflicting key value violates exclusion constraint "jadwal_guru_bentrok"');
  }
  const j = { id: id(), ...baru };
  db.jadwal.push(j);
  simpan();
  return j;
}

export async function hapusJadwal(jid) {
  butuhAdmin();
  db.jadwal = db.jadwal.filter((j) => j.id !== jid);
  simpan();
}

export async function daftarPendaftar() {
  await tunda();
  butuhAdmin();
  const akun = new Set(db.pengguna.map((u) => u.pendaftaran_id).filter(Boolean));
  return db.pendaftaran.map((d) => ({ ...d, sudah_akun: akun.has(d.id) }));
}

function passwordDemo() {
  return "demo" + Math.random().toString(36).slice(2, 10);
}

export async function buatPengguna(body) {
  await tunda();
  butuhAdmin();
  if (body.peran === "siswa" && db.pengguna.some((u) => u.nis === body.nis)) gagal("sudah_ada");
  if (body.peran !== "siswa" && db.pengguna.some((u) => u.email === body.email)) gagal("sudah_ada");
  const u = { id: uuid(), peran: body.peran, nama: body.nama, aktif: true, email: body.email, nis: body.nis, nip: body.nip };
  db.pengguna.push(u);
  if (body.kelas_id) db.anggota.push({ kelas_id: Number(body.kelas_id), siswa_id: u.id });
  simpan();
  return { id: u.id, login: body.peran === "siswa" ? body.nis : body.email, password_sementara: passwordDemo() };
}

export async function resetPassword() {
  await tunda();
  butuhAdmin();
  return { password_sementara: passwordDemo() };
}

export async function terimaSiswa({ pendaftaran_id, nis, kelas_id }) {
  await tunda();
  butuhAdmin();
  const d = db.pendaftaran.find((x) => x.id === pendaftaran_id);
  if (db.pengguna.some((u) => u.nis === nis || u.pendaftaran_id === pendaftaran_id)) gagal("sudah_ada");
  const u = { id: uuid(), peran: "siswa", nama: d.nama_siswa, aktif: true, nis, pendaftaran_id };
  db.pengguna.push(u);
  d.status = "daftar_ulang";
  if (kelas_id) db.anggota.push({ kelas_id: Number(kelas_id), siswa_id: u.id });
  simpan();
  return { id: u.id, login: nis, password_sementara: passwordDemo() };
}

// Khusus demo: reset data ke awal.
export function resetDemo() {
  db = seed();
  simpan();
}
