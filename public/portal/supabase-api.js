/*
 * Lapisan data portal → Supabase (supabase-js di browser + publishable key).
 * Semua hak akses ditegakkan RLS di database; fungsi di sini hanya membentuk query.
 * Antarmuka yang sama diimplementasikan demo-api.js (mode demo tanpa backend).
 */
const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";
const DOMAIN_SISWA = "siswa.jiais.sch.id";
const BUCKET = "berkas";

let sb = null;

// Lempar error Supabase apa adanya (punya .code dan .message) agar ui.pesanError bisa menerjemahkan.
function cek({ data, error }) {
  if (error) throw error;
  return data;
}

export const mode = "supabase";

export async function init() {
  const r = await fetch("/api/config", { headers: { Accept: "application/json" } });
  if (!r.ok) {
    const e = new Error("config_missing");
    e.code = "config_missing";
    throw e;
  }
  const cfg = await r.json();
  const { createClient } = await import(SUPABASE_JS);
  sb = createClient(cfg.supabaseUrl, cfg.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: "jiais-portal-auth" },
  });
}

/* ---------- Auth ---------- */
export function loginKeEmail(login) {
  const v = String(login || "").trim();
  return /^[0-9]{4,12}$/.test(v) ? `${v}@${DOMAIN_SISWA}` : v.toLowerCase();
}

export async function masuk(login, password) {
  cek(await sb.auth.signInWithPassword({ email: loginKeEmail(login), password }));
}

export async function keluar() {
  await sb.auth.signOut();
}

export async function adaSesi() {
  const { data } = await sb.auth.getSession();
  return Boolean(data.session);
}

export function onAuthChange(cb) {
  sb.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") cb(false);
  });
}

export async function gantiPassword(passwordBaru) {
  cek(await sb.auth.updateUser({ password: passwordBaru }));
}

// → { id, nama, peran, nis, kelas_id, kelas_nama, jenjang_kode, periode_id, tahun_ajaran, semester } | null
export async function profil() {
  return cek(await sb.rpc("profil_saya").maybeSingle());
}

/* ---------- Pengumuman ---------- */
export async function daftarPengumuman() {
  return cek(await sb.from("pengumuman_feed").select("*").limit(200));
}

export async function tandaiDibaca(id) {
  const { error } = await sb.from("pengumuman_dibaca").insert({ pengumuman_id: id });
  if (error && error.code !== "23505") throw error;
}

export async function buatPengumuman(row) {
  return cek(await sb.from("pengumuman").insert(row).select().single());
}

export async function hapusPengumuman(id) {
  cek(await sb.from("pengumuman").delete().eq("id", id));
}

/* ---------- Jadwal & pengajaran ---------- */
// filter: { kelas_id } | { guru_id } | {} (admin: semua)
export async function jadwal(filter, periodeId) {
  let q = sb.from("jadwal_lengkap").select("*");
  if (periodeId) q = q.eq("periode_id", periodeId);
  for (const [k, v] of Object.entries(filter)) q = q.eq(k, v);
  return cek(await q);
}

export async function daftarPengajaran(filter, periodeId) {
  let q = sb.from("pengajaran_lengkap").select("*").order("kelas_nama").order("mapel_nama");
  if (periodeId) q = q.eq("periode_id", periodeId);
  for (const [k, v] of Object.entries(filter)) q = q.eq(k, v);
  return cek(await q);
}

export async function pengajaran(id) {
  return cek(await sb.from("pengajaran_lengkap").select("*").eq("id", id).maybeSingle());
}

/* ---------- Materi ---------- */
export async function daftarMateri(pengajaranId) {
  return cek(
    await sb
      .from("materi")
      .select("*, berkas(*)")
      .eq("pengajaran_id", pengajaranId)
      .order("pertemuan_ke", { ascending: true, nullsFirst: false })
      .order("terbit_at", { ascending: false })
  );
}

export async function buatMateri(row) {
  return cek(await sb.from("materi").insert(row).select().single());
}

export async function hapusMateri(m) {
  for (const b of m.berkas || []) await hapusBerkas(b);
  cek(await sb.from("materi").delete().eq("id", m.id));
}

/* ---------- Berkas (Storage private) ---------- */
// pemilik: { materi_id } | { tugas_id } | { pengumpulan_id }
export async function unggahBerkas(pemilik, file) {
  const row = cek(
    await sb
      .from("berkas")
      .insert({ ...pemilik, nama_asli: file.name, mime: file.type || "application/octet-stream", ukuran: file.size })
      .select()
      .single()
  );
  const { error } = await sb.storage.from(BUCKET).upload(row.storage_path, file, { contentType: row.mime, upsert: false });
  if (error) {
    // Jangan tinggalkan baris berkas tanpa file.
    await sb.from("berkas").delete().eq("id", row.id);
    throw error;
  }
  return row;
}

export async function urlUnduh(b) {
  const data = cek(await sb.storage.from(BUCKET).createSignedUrl(b.storage_path, 300, { download: b.nama_asli }));
  return data.signedUrl;
}

export async function hapusBerkas(b) {
  const { error } = await sb.storage.from(BUCKET).remove([b.storage_path]);
  if (error) throw error;
  cek(await sb.from("berkas").delete().eq("id", b.id));
}

/* ---------- Tugas ---------- */
export async function daftarTugas(pengajaranId) {
  return cek(await sb.from("tugas").select("*, berkas(*)").eq("pengajaran_id", pengajaranId).order("tenggat", { ascending: false }));
}

// Siswa: semua tugas di kelasnya + status pengumpulan.
export async function tugasSiswa(pengajaranId) {
  let q = sb.from("tugas_siswa").select("*").order("tenggat", { ascending: true });
  if (pengajaranId) q = q.eq("pengajaran_id", pengajaranId);
  return cek(await q);
}

export async function tugas(id) {
  return cek(await sb.from("tugas").select("*, berkas(*)").eq("id", id).maybeSingle());
}

export async function buatTugas(row) {
  return cek(await sb.from("tugas").insert(row).select().single());
}

export async function hapusTugas(t) {
  for (const b of t.berkas || []) await hapusBerkas(b);
  cek(await sb.from("tugas").delete().eq("id", t.id));
}

export async function pengumpulanSaya(tugasId) {
  return cek(await sb.from("pengumpulan").select("*, berkas(*)").eq("tugas_id", tugasId).maybeSingle());
}

export async function kumpulkan(tugasId, teks, pengumpulanId) {
  if (pengumpulanId) {
    return cek(await sb.from("pengumpulan").update({ teks }).eq("id", pengumpulanId).select().single());
  }
  return cek(await sb.from("pengumpulan").insert({ tugas_id: tugasId, teks }).select().single());
}

export async function daftarPengumpulan(tugasId) {
  const rows = cek(await sb.from("pengumpulan_lengkap").select("*").eq("tugas_id", tugasId).order("siswa_nama"));
  if (!rows.length) return rows;
  const berkas = cek(await sb.from("berkas").select("*").in("pengumpulan_id", rows.map((r) => r.id)));
  return rows.map((r) => ({ ...r, berkas: berkas.filter((b) => b.pengumpulan_id === r.id) }));
}

export async function beriNilai(pengumpulanId, nilai, komentar) {
  return cek(await sb.from("pengumpulan").update({ nilai, komentar }).eq("id", pengumpulanId).select().single());
}

export async function anggotaKelas(kelasId) {
  const rows = cek(await sb.from("anggota_kelas").select("siswa_id, siswa(nis, pengguna(nama))").eq("kelas_id", kelasId));
  return rows
    .map((r) => ({ id: r.siswa_id, nis: r.siswa?.nis ?? null, nama: r.siswa?.pengguna?.nama ?? "(tersembunyi)" }))
    .sort((a, b) => a.nama.localeCompare(b.nama));
}

/* ---------- Admin: data master ---------- */
export async function daftarPengguna() {
  return cek(await sb.from("pengguna").select("*, siswa(nis), guru(nip)").order("peran").order("nama"));
}

export async function setAktif(id, aktif) {
  cek(await sb.from("pengguna").update({ aktif }).eq("id", id));
}

export async function daftarPeriode() {
  return cek(await sb.from("periode").select("*").order("tahun_ajaran", { ascending: false }).order("semester", { ascending: false }));
}

export async function daftarKelas(tahunAjaran) {
  let q = sb.from("kelas").select("*, wali:guru(pengguna(nama)), anggota_kelas(count)").order("tingkat").order("nama");
  if (tahunAjaran) q = q.eq("tahun_ajaran", tahunAjaran);
  const rows = cek(await q);
  return rows.map((k) => ({
    ...k,
    wali_nama: k.wali?.pengguna?.nama ?? null,
    jumlah_siswa: k.anggota_kelas?.[0]?.count ?? 0,
  }));
}

export async function buatKelas(row) {
  return cek(await sb.from("kelas").insert(row).select().single());
}

export async function tambahAnggota(kelasId, siswaId) {
  cek(await sb.from("anggota_kelas").insert({ kelas_id: kelasId, siswa_id: siswaId }));
}

export async function hapusAnggota(kelasId, siswaId) {
  cek(await sb.from("anggota_kelas").delete().eq("kelas_id", kelasId).eq("siswa_id", siswaId));
}

// Siswa aktif yang belum punya kelas di tahun ajaran ini.
export async function siswaTanpaKelas(tahunAjaran) {
  const semua = cek(await sb.from("siswa").select("pengguna_id, nis, pengguna!inner(nama, aktif)").eq("pengguna.aktif", true));
  const terisi = cek(await sb.from("anggota_kelas").select("siswa_id").eq("tahun_ajaran", tahunAjaran));
  const ada = new Set(terisi.map((r) => r.siswa_id));
  return semua
    .filter((s) => !ada.has(s.pengguna_id))
    .map((s) => ({ id: s.pengguna_id, nis: s.nis, nama: s.pengguna.nama }))
    .sort((a, b) => a.nama.localeCompare(b.nama));
}

export async function daftarMapel(jenjang) {
  let q = sb.from("mapel").select("*").order("nama");
  if (jenjang) q = q.eq("jenjang_kode", jenjang);
  return cek(await q);
}

export async function daftarGuru() {
  return cek(await sb.from("pengguna").select("id, nama").eq("peran", "guru").eq("aktif", true).order("nama"));
}

export async function buatPengajaran(row) {
  return cek(await sb.from("pengajaran").insert(row).select().single());
}

export async function buatJadwal(row) {
  return cek(await sb.from("jadwal").insert(row).select().single());
}

export async function hapusJadwal(id) {
  cek(await sb.from("jadwal").delete().eq("id", id));
}

export async function daftarPendaftar() {
  const rows = cek(
    await sb
      .from("pendaftaran")
      .select("id, nama_siswa, jenjang_kode, kelas_tujuan, tanggal_lahir, status, tahun_ajaran, created_at")
      .in("status", ["diterima", "daftar_ulang"])
      .order("created_at")
  );
  const punyaAkun = cek(await sb.from("siswa").select("pendaftaran_id").not("pendaftaran_id", "is", null));
  const set = new Set(punyaAkun.map((r) => r.pendaftaran_id));
  return rows.map((r) => ({ ...r, sudah_akun: set.has(r.id) }));
}

/* ---------- Endpoint admin di server (butuh secret key) ---------- */
async function adminPost(path, body) {
  const { data } = await sb.auth.getSession();
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token || ""}` },
    body: JSON.stringify(body),
  });
  const payload = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(payload.error || `http_${r.status}`);
    e.code = payload.error || `http_${r.status}`;
    e.fields = payload.fields;
    throw e;
  }
  return payload;
}

export const buatPengguna = (body) => adminPost("/api/admin/pengguna", body);
export const resetPassword = (penggunaId) => adminPost("/api/admin/reset-password", { pengguna_id: penggunaId });
export const terimaSiswa = (body) => adminPost("/api/admin/terima-siswa", body);
