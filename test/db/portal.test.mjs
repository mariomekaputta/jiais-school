/*
 * Uji migrasi + RLS portal di Postgres lokal (PGlite, tanpa Docker/Supabase).
 * Jalankan: npm run test:db
 *
 * Skenario: 1 admin, 2 guru, 3 siswa aktif + 1 nonaktif, kelas 7A & 7B (SMP).
 *   G1 = wali 7A, mengajar Matematika 7A.
 *   G2 = mengajar IPA 7A dan IPA 7B.
 *   S1, S2 di 7A; S3 di 7B; S4 nonaktif di 7B.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "supabase", "migrations");

const U = {
  admin: "00000000-0000-4000-8000-00000000000a",
  g1: "00000000-0000-4000-8000-000000000001",
  g2: "00000000-0000-4000-8000-000000000002",
  s1: "00000000-0000-4000-8000-000000000011",
  s2: "00000000-0000-4000-8000-000000000012",
  s3: "00000000-0000-4000-8000-000000000013",
  s4: "00000000-0000-4000-8000-000000000014",
};

let db;
const ids = {};

/** Jalankan SQL sebagai: "super" (pemilik), "service", "anon", atau uuid pengguna (authenticated). */
async function as(who, sql, params = []) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    who === "super" || who === "service" || who === "anon" ? "" : JSON.stringify({ sub: who, role: "authenticated" }),
  ]);
  if (who === "anon") await db.exec("set role anon");
  else if (who === "service") await db.exec("set role service_role");
  else if (who !== "super") await db.exec("set role authenticated");
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec("reset role");
  }
}

async function gagal(promise, pola) {
  await assert.rejects(promise, (e) => {
    assert.match(`${e.code} ${e.message}`, pola);
    return true;
  });
}

// Setup sekali dengan top-level await (hook `before` di level file dijalankan ulang per test di Node 22.0).
{
  db = new PGlite({ extensions: { btree_gist } });
  await db.exec(readFileSync(join(ROOT, "test", "db", "supabase-stub.sql"), "utf8"));
  for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
  }

  for (const [k, id] of Object.entries(U)) {
    await as("super", "insert into auth.users (id, email) values ($1, $2)", [id, `${k}@test.local`]);
  }
  // Akun dibuat lewat RPC buat_profil sebagai service_role (sama seperti server).
  const buat = (args) =>
    as(
      "service",
      `select public.buat_profil(p_id => $1, p_peran => $2, p_nama => $3, p_nis => $4,
         p_tanggal_lahir => $5, p_jenis_kelamin => $6, p_nip => $7, p_kelas_id => $8)`,
      args
    );
  await buat([U.admin, "admin", "Admin TU", null, null, null, null, null]);
  await buat([U.g1, "guru", "Bu Sari", null, null, null, "G-001", null]);
  await buat([U.g2, "guru", "Pak Budi", null, null, null, "G-002", null]);

  const kelas = async (nama, wali) =>
    (
      await as(
        U.admin,
        "insert into kelas (tahun_ajaran, jenjang_kode, tingkat, nama, wali_kelas_id) values ('2026/2027','smp',7,$1,$2) returning id",
        [nama, wali]
      )
    )[0].id;
  ids.k7a = await kelas("7A", U.g1);
  ids.k7b = await kelas("7B", null);

  await buat([U.s1, "siswa", "Andi", "26001", "2014-03-01", "L", null, ids.k7a]);
  await buat([U.s2, "siswa", "Bunga", "26002", "2014-05-01", "P", null, ids.k7a]);
  await buat([U.s3, "siswa", "Citra", "26003", "2014-06-01", "P", null, ids.k7b]);
  await buat([U.s4, "siswa", "Dodi", "26004", "2014-07-01", "L", null, ids.k7b]);
  await as(U.admin, "update pengguna set aktif = false where id = $1", [U.s4]);

  const periode = (await as(U.admin, "select id from periode where aktif"))[0].id;
  ids.periode = periode;
  const mapel = async (kode) => (await as(U.admin, "select id from mapel where kode = $1", [kode]))[0].id;
  const ajar = async (kelasId, kode, guru) =>
    (
      await as(
        U.admin,
        "insert into pengajaran (periode_id, kelas_id, mapel_id, guru_id) values ($1,$2,$3,$4) returning id",
        [periode, kelasId, await mapel(kode), guru]
      )
    )[0].id;
  ids.mat7a = await ajar(ids.k7a, "smp-mat", U.g1);
  ids.ipa7a = await ajar(ids.k7a, "smp-ipa", U.g2);
  ids.ipa7b = await ajar(ids.k7b, "smp-ipa", U.g2);
}

/* ---------------- Hak dasar ---------------- */
test("anon tidak bisa membaca tabel portal", async () => {
  await gagal(as("anon", "select * from pengguna"), /42501/);
  await gagal(as("anon", "select * from pengumuman_feed"), /42501/);
});

test("hanya service_role yang bisa memanggil buat_profil", async () => {
  await gagal(as(U.admin, "select public.buat_profil($1, 'admin', 'Penyusup')", [U.s1]), /42501/);
});

test("profil_saya mengembalikan peran dan kelas aktif", async () => {
  const [p] = await as(U.s1, "select * from profil_saya()");
  assert.equal(p.peran, "siswa");
  assert.equal(p.nis, "26001");
  assert.equal(p.kelas_nama, "7A");
  assert.equal(p.tahun_ajaran, "2026/2027");
  const [g] = await as(U.g1, "select * from profil_saya()");
  assert.equal(g.peran, "guru");
  assert.equal(g.kelas_id, null);
  assert.equal((await as(U.s4, "select * from profil_saya()")).length, 0, "akun nonaktif");
});

test("peran tidak bisa diubah", async () => {
  await gagal(as(U.admin, "update pengguna set peran = 'admin' where id = $1", [U.s1]), /42501/);
  await gagal(as("super", "update pengguna set peran = 'admin' where id = $1", [U.s1]), /peran_tidak_bisa_diubah/);
});

/* ---------------- Privasi data siswa ---------------- */
test("siswa hanya melihat nama teman sekelas dan guru", async () => {
  const nama = (await as(U.s1, "select nama from pengguna order by nama")).map((r) => r.nama);
  assert.deepEqual(nama, ["Admin TU", "Andi", "Bu Sari", "Bunga", "Pak Budi"]);
  const siswa = await as(U.s1, "select nis from siswa");
  assert.deepEqual(siswa.map((r) => r.nis), ["26001"], "data siswa lain (NIS, tgl lahir) tertutup");
});

test("guru melihat data siswa di kelas yang diajar saja", async () => {
  const g1 = (await as(U.g1, "select nis from siswa order by nis")).map((r) => r.nis);
  assert.deepEqual(g1, ["26001", "26002"]);
  const g2 = (await as(U.g2, "select nis from siswa order by nis")).map((r) => r.nis);
  assert.deepEqual(g2, ["26001", "26002", "26003", "26004"]);
});

test("pendaftaran hanya untuk admin", async () => {
  assert.ok(Array.isArray(await as(U.admin, "select id from pendaftaran")));
  assert.equal((await as(U.g1, "select id from pendaftaran")).length, 0);
  await gagal(as("anon", "select id from pendaftaran"), /42501/);
});

/* ---------------- Validasi struktur ---------------- */
test("tingkat kelas harus sesuai jenjang", async () => {
  await gagal(
    as(U.admin, "insert into kelas (tahun_ajaran, jenjang_kode, tingkat, nama) values ('2026/2027','smp',10,'10X')"),
    /tingkat_tidak_sesuai_jenjang/
  );
});

test("mapel pengajaran harus sesuai jenjang kelas", async () => {
  const [m] = await as(U.admin, "select id from mapel where kode = 'sma-fis'");
  await gagal(
    as(U.admin, "insert into pengajaran (periode_id, kelas_id, mapel_id, guru_id) values ($1,$2,$3,$4)", [
      ids.periode, ids.k7a, m.id, U.g1,
    ]),
    /mapel_tidak_sesuai_jenjang/
  );
});

test("guru tidak bisa mengubah data master", async () => {
  await gagal(as(U.g1, "insert into mapel (kode, nama, jenjang_kode) values ('x-1','X','smp')"), /42501|row-level/);
});

/* ---------------- Jadwal ---------------- */
test("jadwal: bentrok kelas dan guru ditolak, bersebelahan boleh", async () => {
  const j = (p, mulai, selesai) =>
    as(U.admin, "insert into jadwal (pengajaran_id, hari, jam_mulai, jam_selesai, ruang) values ($1, 1, $2, $3, 'R1')", [
      p, mulai, selesai,
    ]);
  await j(ids.mat7a, "07:15", "08:35");
  await j(ids.ipa7a, "08:35", "09:55"); // bersebelahan, kelas sama
  await gagal(j(ids.ipa7a, "08:00", "08:40"), /23P01|jadwal_kelas_bentrok/);
  await gagal(j(ids.ipa7b, "09:00", "10:00"), /23P01|jadwal_guru_bentrok/); // G2 sedang di 7A
  await j(ids.ipa7b, "10:00", "11:00");

  const s1 = await as(U.s1, "select mapel_nama, guru_nama from jadwal_lengkap where kelas_id = $1", [ids.k7a]);
  assert.deepEqual(s1.map((r) => r.mapel_nama), ["Matematika", "IPA"]);
  assert.equal(s1[1].guru_nama, "Pak Budi");
});

/* ---------------- Pengumuman ---------------- */
test("pengumuman: sasaran dan izin menulis", async () => {
  const tulis = (who, judul, sasaran, kolom = {}, terbit = "now()") =>
    as(
      who,
      `insert into pengumuman (judul, isi, sasaran, sasaran_peran, sasaran_jenjang, sasaran_kelas_id, terbit_at)
       values ($1, 'isi', $2, $3, $4, $5, ${terbit}) returning id`,
      [judul, sasaran, kolom.peran ?? null, kolom.jenjang ?? null, kolom.kelas ?? null]
    );
  await tulis(U.admin, "Libur semester", "semua");
  await tulis(U.admin, "Rapat guru", "peran", { peran: "guru" });
  await tulis(U.admin, "Info SMP", "jenjang", { jenjang: "smp" });
  await tulis(U.admin, "Info SMA", "jenjang", { jenjang: "sma" });
  await tulis(U.admin, "Untuk 7B", "kelas", { kelas: ids.k7b });
  await tulis(U.admin, "Besok saja", "semua", {}, "now() + interval '1 day'");
  await tulis(U.g1, "PR Matematika 7A", "kelas", { kelas: ids.k7a });

  await gagal(tulis(U.g1, "Guru ke semua", "semua"), /42501|row-level/);
  await gagal(tulis(U.g1, "Guru ke 7B", "kelas", { kelas: ids.k7b }), /42501|row-level/);
  await gagal(tulis(U.s1, "Siswa menulis", "kelas", { kelas: ids.k7a }), /42501|row-level/);
  await gagal(tulis(U.admin, "Sasaran salah", "kelas"), /23514/);

  const judul = async (who) => (await as(who, "select judul from pengumuman_feed order by judul")).map((r) => r.judul);
  assert.deepEqual(await judul(U.s1), ["Info SMP", "Libur semester", "PR Matematika 7A"]);
  assert.deepEqual(await judul(U.s3), ["Info SMP", "Libur semester", "Untuk 7B"]);
  assert.deepEqual(await judul(U.g1), ["Info SMP", "Libur semester", "PR Matematika 7A", "Rapat guru"]);
  assert.deepEqual(await judul(U.s4), [], "akun nonaktif tidak melihat apa pun");
  assert.equal((await judul(U.admin)).length, 7, "admin melihat semua termasuk terjadwal");

  // Guru tidak bisa memindahkan pengumumannya ke sasaran yang tidak diizinkan.
  await gagal(as(U.g1, "update pengumuman set sasaran = 'semua', sasaran_kelas_id = null where judul = 'PR Matematika 7A'"), /sasaran_tidak_diizinkan/);
  // Guru tidak bisa mengubah pengumuman admin.
  assert.equal((await as(U.g1, "update pengumuman set judul = 'xx' where judul = 'Info SMP' returning id")).length, 0);
});

test("pengumuman: tandai dibaca", async () => {
  const [p] = await as(U.s1, "select id from pengumuman_feed where judul = 'Libur semester'");
  await as(U.s1, "insert into pengumuman_dibaca (pengumuman_id) values ($1)", [p.id]);
  await gagal(as(U.s1, "insert into pengumuman_dibaca (pengumuman_id) values ($1)", [p.id]), /23505/);
  const [f] = await as(U.s1, "select sudah_dibaca from pengumuman_feed where id = $1", [p.id]);
  assert.equal(f.sudah_dibaca, true);
  const [f2] = await as(U.s2, "select sudah_dibaca from pengumuman_feed where id = $1", [p.id]);
  assert.equal(f2.sudah_dibaca, false);
  // Tidak bisa menandai pengumuman yang tidak terlihat.
  const [b] = await as(U.admin, "select id from pengumuman where judul = 'Untuk 7B'");
  await gagal(as(U.s1, "insert into pengumuman_dibaca (pengumuman_id) values ($1)", [b.id]), /42501|row-level/);
});

/* ---------------- Materi + berkas + storage ---------------- */
test("materi: hanya pengajar menulis, siswa kelas itu membaca yang sudah terbit", async () => {
  const [m] = await as(U.g1, "insert into materi (pengajaran_id, judul, pertemuan_ke) values ($1, 'Bilangan bulat', 1) returning id", [ids.mat7a]);
  ids.materi = m.id;
  await as(U.g1, "insert into materi (pengajaran_id, judul, terbit_at) values ($1, 'Belum terbit', now() + interval '2 day')", [ids.mat7a]);
  await gagal(as(U.g1, "insert into materi (pengajaran_id, judul) values ($1, 'Bukan kelas saya')", [ids.ipa7b]), /42501|row-level/);
  await gagal(as(U.s1, "insert into materi (pengajaran_id, judul) values ($1, 'Siswa')", [ids.mat7a]), /42501|row-level/);

  assert.deepEqual((await as(U.s1, "select judul from materi")).map((r) => r.judul), ["Bilangan bulat"]);
  assert.equal((await as(U.s3, "select judul from materi")).length, 0);
  assert.equal((await as(U.g1, "select judul from materi")).length, 2, "guru melihat draf sendiri");
  // G2 juga mengajar di 7A: boleh melihat materi kelas itu yang sudah terbit, tapi bukan draf G1.
  assert.deepEqual((await as(U.g2, "select judul from materi")).map((r) => r.judul), ["Bilangan bulat"]);
});

test("berkas: path dibuat server, storage mengikuti hak baris berkas", async () => {
  const [b] = await as(
    U.g1,
    "insert into berkas (materi_id, nama_asli, mime, ukuran) values ($1, 'modul.pdf', 'Application/PDF', 1024) returning storage_path, mime",
    [ids.materi]
  );
  assert.match(b.storage_path, new RegExp(`^materi/${ids.materi}/[0-9a-f-]{36}$`));
  assert.equal(b.mime, "application/pdf");

  await gagal(as(U.g2, "insert into berkas (materi_id, nama_asli, mime, ukuran) values ($1, 'x.pdf', 'application/pdf', 1)", [ids.materi]), /42501|row-level/);
  await gagal(as(U.g1, "insert into berkas (materi_id, nama_asli, mime, ukuran) values ($1, 'besar.zip', 'application/zip', 30000000)", [ids.materi]), /23514/);

  // Upload: hanya pengunggah, hanya ke path terdaftar.
  await gagal(as(U.g2, "insert into storage.objects (bucket_id, name) values ('berkas', $1)", [b.storage_path]), /42501|row-level/);
  await gagal(as(U.g1, "insert into storage.objects (bucket_id, name) values ('berkas', 'materi/1/ngasal')"), /42501|row-level/);
  await as(U.g1, "insert into storage.objects (bucket_id, name) values ('berkas', $1)", [b.storage_path]);

  // Download (signed URL butuh SELECT): siswa 7A boleh, siswa 7B tidak.
  assert.equal((await as(U.s1, "select name from storage.objects")).length, 1);
  assert.equal((await as(U.s3, "select name from storage.objects")).length, 0);

  // Materi tidak bisa dihapus selama masih ada berkas (cegah objek Storage yatim).
  await gagal(as(U.g1, "delete from materi where id = $1", [ids.materi]), /23503/);
  await gagal(as(U.g1, "update berkas set nama_asli = 'ganti.pdf'"), /42501|berkas_tidak_bisa_diubah/);
});

/* ---------------- Tugas + pengumpulan ---------------- */
test("tugas & pengumpulan: alur siswa → guru menilai", async () => {
  const [t] = await as(
    U.g1,
    "insert into tugas (pengajaran_id, judul, tenggat, nilai_maks) values ($1, 'Latihan 1', now() + interval '3 day', 100) returning id",
    [ids.mat7a]
  );
  ids.tugas = t.id;

  // Siswa mencoba mengisi nilai sendiri → diabaikan.
  const [s] = await as(U.s1, "insert into pengumpulan (tugas_id, teks, nilai) values ($1, 'jawaban', 100) returning id, nilai, terlambat", [t.id]);
  assert.equal(s.nilai, null);
  assert.equal(s.terlambat, false);
  await gagal(as(U.s3, "insert into pengumpulan (tugas_id, teks) values ($1, 'bukan kelas saya')", [t.id]), /42501|row-level/);
  await gagal(as(U.s1, "insert into pengumpulan (tugas_id, siswa_id, teks) values ($1, $2, 'atas nama teman')", [t.id, U.s2]), /42501|row-level/);

  // Siswa masih boleh mengubah jawaban sebelum dinilai, tapi tidak nilainya.
  await as(U.s1, "update pengumpulan set teks = 'jawaban revisi' where id = $1", [s.id]);
  await gagal(as(U.s1, "update pengumpulan set nilai = 100 where id = $1", [s.id]), /bukan_pengajar/);

  // Guru lain tidak melihat / tidak bisa menilai.
  assert.equal((await as(U.g2, "select id from pengumpulan")).length, 0);
  assert.equal((await as(U.s2, "select id from pengumpulan")).length, 0, "teman sekelas tidak melihat jawaban");

  await gagal(as(U.g1, "update pengumpulan set nilai = 150 where id = $1", [s.id]), /nilai_melebihi_maks/);
  await gagal(as(U.g1, "update pengumpulan set teks = 'diubah guru' where id = $1", [s.id]), /guru_hanya_menilai/);
  const [n] = await as(U.g1, "update pengumpulan set nilai = 88.5, komentar = 'Bagus' where id = $1 returning nilai, dinilai_oleh, dinilai_at", [s.id]);
  assert.equal(Number(n.nilai), 88.5);
  assert.equal(n.dinilai_oleh, U.g1);
  assert.ok(n.dinilai_at);

  await gagal(as(U.s1, "update pengumpulan set teks = 'telat revisi' where id = $1", [s.id]), /sudah_dinilai/);

  const [v] = await as(U.s1, "select status, nilai, komentar from tugas_siswa where id = $1", [t.id]);
  assert.equal(v.status, "dinilai");
  assert.equal(v.komentar, "Bagus");
  const [v2] = await as(U.s2, "select status from tugas_siswa where id = $1", [t.id]);
  assert.equal(v2.status, "belum");

  const rekap = await as(U.g1, "select siswa_nama, nis, nilai from pengumpulan_lengkap where tugas_id = $1", [t.id]);
  assert.deepEqual(rekap.map((r) => r.nis), ["26001"]);

  // Audit nilai: admin bisa membaca, guru tidak.
  const log = await as(U.admin, "select pengguna_id, data from log_audit where tabel = 'pengumpulan'");
  assert.equal(log.length, 1);
  assert.equal(log[0].pengguna_id, U.g1);
  assert.equal(log[0].data.nilai.baru, 88.5);
  assert.equal(log[0].data.teks, undefined, "teks jawaban tidak masuk log");
  assert.equal((await as(U.g1, "select id from log_audit")).length, 0);
});

test("tenggat: ditolak bila lewat, kecuali tugas menerima terlambat", async () => {
  const buat = async (terima) =>
    (
      await as(
        U.g1,
        `insert into tugas (pengajaran_id, judul, terbit_at, tenggat, terima_terlambat)
         values ($1, $2, now() - interval '3 day', now() - interval '1 day', $3) returning id`,
        [ids.mat7a, `Lewat ${terima}`, terima]
      )
    )[0].id;
  const ketat = await buat(false);
  const longgar = await buat(true);
  await gagal(as(U.s2, "insert into pengumpulan (tugas_id, teks) values ($1, 'telat')", [ketat]), /tenggat_lewat/);
  const [p] = await as(U.s2, "insert into pengumpulan (tugas_id, teks) values ($1, 'telat') returning terlambat", [longgar]);
  const [v] = await as(U.s2, "select status from tugas_siswa where id = $1", [longgar]);
  assert.equal(v.status, "terlambat");
  assert.equal(p.terlambat, true);
});

test("siswa tidak bisa mengunggah berkas ke pengumpulan yang sudah dinilai", async () => {
  const [s] = await as(U.s1, "select id from pengumpulan where tugas_id = $1", [ids.tugas]);
  await gagal(
    as(U.s1, "insert into berkas (pengumpulan_id, nama_asli, mime, ukuran) values ($1, 'a.pdf', 'application/pdf', 10)", [s.id]),
    /42501|row-level/
  );
});
