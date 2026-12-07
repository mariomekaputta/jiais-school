#!/usr/bin/env node
/*
 * Isi proyek Supabase dengan data demo portal: 1 admin, 2 guru, 3 siswa, 2 kelas, jadwal,
 * pengumuman, materi, dan tugas. Hanya untuk proyek dev/staging, JANGAN untuk produksi.
 *
 *   npm run seed:demo                         # password demo acak, dicetak di akhir
 *   DEMO_PASSWORD=... npm run seed:demo
 *
 * Syarat: migrasi supabase/migrations/* sudah dijalankan; .env berisi SUPABASE_URL dan SUPABASE_SECRET_KEY.
 *
 * Aman dijalankan ulang: akun/kelas/pengajaran/jadwal yang sudah ada dipakai ulang, konten demo
 * (pengumuman, materi, tugas) hanya dibuat bila belum ada, dan password SEMUA akun demo
 * di-set ulang ke password yang dicetak di akhir.
 */
"use strict";

const { supabaseConfig, sbFetch } = require("../lib/supabase");
const { emailSiswa, passwordSementara } = require("../lib/portal-admin");

const TA = "2026/2027";

const AKUN = [
  { key: "admin", peran: "admin", nama: "Admin Demo", email: "admin.demo@jiais.sch.id" },
  { key: "guru1", peran: "guru", nama: "Sari Wulandari", email: "sari.demo@jiais.sch.id", nip: "DEMO-001" },
  { key: "guru2", peran: "guru", nama: "Budi Santoso", email: "budi.demo@jiais.sch.id", nip: "DEMO-002" },
  { key: "andi", peran: "siswa", nama: "Andi Pratama", nis: "990001", tanggal_lahir: "2014-03-01", jenis_kelamin: "L", kelas: "7A-Demo" },
  { key: "bunga", peran: "siswa", nama: "Bunga Lestari", nis: "990002", tanggal_lahir: "2014-05-12", jenis_kelamin: "P", kelas: "7A-Demo" },
  { key: "citra", peran: "siswa", nama: "Citra Maharani", nis: "990101", tanggal_lahir: "2011-08-20", jenis_kelamin: "P", kelas: "10A-Demo" },
];

async function main() {
  const cfg = supabaseConfig();
  if (!cfg) throw new Error("SUPABASE_URL / SUPABASE_SECRET_KEY belum diset di .env");
  const password = process.env.DEMO_PASSWORD || passwordSementara();

  const rest = (path, opts = {}) =>
    sbFetch(cfg, `/rest/v1/${path}`, { ...opts, headers: { Prefer: "return=representation", ...(opts.headers || {}) } });
  // PostgREST bulk insert mewajibkan semua baris punya kolom yang sama → kirim per baris.
  const insert = async (table, rows) => {
    const out = [];
    for (const row of rows) out.push(...(await rest(table, { method: "POST", body: row })));
    return out;
  };
  const q = (v) => encodeURIComponent(v);

  const [periode] = await rest("periode?aktif=is.true&select=id,tahun_ajaran");
  if (!periode || periode.tahun_ajaran !== TA) throw new Error(`Periode aktif harus ${TA}`);
  const mapel = Object.fromEntries((await rest("mapel?select=id,kode")).map((m) => [m.kode, m.id]));

  /* ---------- 1. Akun (Auth + profil) ---------- */
  const authUsers = (await sbFetch(cfg, "/auth/v1/admin/users?per_page=1000")).users || [];
  const idByEmail = Object.fromEntries(authUsers.map((u) => [u.email, u.id]));
  const ids = {};
  for (const a of AKUN.filter((x) => x.peran !== "siswa")) ids[a.key] = await pastikanAkun(a);

  /* ---------- 2. Kelas ---------- */
  const kelasRows = [
    { tahun_ajaran: TA, jenjang_kode: "smp", tingkat: 7, nama: "7A-Demo", wali_kelas_id: ids.guru1 },
    { tahun_ajaran: TA, jenjang_kode: "sma", tingkat: 10, nama: "10A-Demo", wali_kelas_id: ids.guru2 },
  ];
  const kelas = {};
  for (const k of kelasRows) {
    const [ada] = await rest(`kelas?tahun_ajaran=eq.${q(TA)}&nama=eq.${q(k.nama)}&select=id`);
    kelas[k.nama] = ada ? ada.id : (await insert("kelas", [k]))[0].id;
  }
  for (const a of AKUN.filter((x) => x.peran === "siswa")) ids[a.key] = await pastikanAkun(a, kelas[a.kelas]);

  /* ---------- 3. Pengajaran & jadwal ---------- */
  const ajar = {};
  for (const [key, kelasNama, kode, guru] of [
    ["matSmp", "7A-Demo", "smp-mat", "guru1"],
    ["ipaSmp", "7A-Demo", "smp-ipa", "guru2"],
    ["infSmp", "7A-Demo", "smp-inf", "guru1"],
    ["matSma", "10A-Demo", "sma-mat", "guru1"],
  ]) {
    const row = { periode_id: periode.id, kelas_id: kelas[kelasNama], mapel_id: mapel[kode], guru_id: ids[guru] };
    const [ada] = await rest(`pengajaran?periode_id=eq.${row.periode_id}&kelas_id=eq.${row.kelas_id}&mapel_id=eq.${row.mapel_id}&select=id`);
    ajar[key] = ada ? ada.id : (await insert("pengajaran", [row]))[0].id;
  }
  const jadwalAda = await rest(`jadwal?pengajaran_id=in.(${Object.values(ajar).join(",")})&select=id`);
  if (!jadwalAda.length) {
    await insert("jadwal", [
      { pengajaran_id: ajar.matSmp, hari: 1, jam_mulai: "07:15", jam_selesai: "08:35", ruang: "R-7A" },
      { pengajaran_id: ajar.ipaSmp, hari: 1, jam_mulai: "08:35", jam_selesai: "09:55", ruang: "Lab IPA" },
      { pengajaran_id: ajar.infSmp, hari: 2, jam_mulai: "07:15", jam_selesai: "08:35", ruang: "Lab Komputer" },
      { pengajaran_id: ajar.matSma, hari: 1, jam_mulai: "10:15", jam_selesai: "11:35", ruang: "R-10A" },
      { pengajaran_id: ajar.ipaSmp, hari: 3, jam_mulai: "07:15", jam_selesai: "08:35", ruang: "Lab IPA" },
    ]);
  }

  /* ---------- 4. Konten ---------- */
  const pengumumanAda = await rest(`pengumuman?penulis_id=in.(${ids.admin},${ids.guru1})&select=id&limit=1`);
  if (!pengumumanAda.length) {
    await insert("pengumuman", [
      { penulis_id: ids.admin, judul: "Libur akhir semester ganjil", isi: "Libur semester dimulai 19 Desember 2026.\nMasuk kembali 4 Januari 2027.", sasaran: "semua", disematkan: true },
      { penulis_id: ids.admin, judul: "Rapat guru Jumat", isi: "Rapat evaluasi semester, Jumat pukul 14.00 di aula.", sasaran: "peran", sasaran_peran: "guru" },
      { penulis_id: ids.admin, judul: "Pameran karya SMP", isi: "Siswa SMP menampilkan proyek AI di pameran karya, 17 Desember 2026.", sasaran: "jenjang", sasaran_jenjang: "smp" },
      { penulis_id: ids.guru1, judul: "Bawa kalkulator besok", isi: "Kelas 7A-Demo: pelajaran Matematika besok memakai kalkulator.", sasaran: "kelas", sasaran_kelas_id: kelas["7A-Demo"] },
    ]);
  }
  const materiAda = await rest(`materi?pengajaran_id=in.(${ajar.matSmp},${ajar.infSmp})&select=id&limit=1`);
  if (!materiAda.length) {
    await insert("materi", [
      { pengajaran_id: ajar.matSmp, judul: "Bilangan bulat dan operasinya", deskripsi: "Penjumlahan, pengurangan, perkalian bilangan bulat.", pertemuan_ke: 1 },
      { pengajaran_id: ajar.infSmp, judul: "Apa itu kecerdasan buatan?", deskripsi: "Pengantar AI: contoh di kehidupan sehari-hari.", pertemuan_ke: 1 },
    ]);
  }
  const tugasAda = await rest(`tugas?pengajaran_id=in.(${ajar.matSmp},${ajar.infSmp})&select=id&limit=1`);
  if (!tugasAda.length) {
    const minggu = new Date(Date.now() + 7 * 86400000).toISOString();
    await insert("tugas", [
      { pengajaran_id: ajar.matSmp, judul: "Latihan bilangan bulat", instruksi: "Kerjakan soal 1–10 halaman 12.", tenggat: minggu, nilai_maks: 100 },
      { pengajaran_id: ajar.infSmp, judul: "Temukan 3 contoh AI di rumahmu", instruksi: "Tulis 3 contoh dan jelaskan singkat.", tenggat: minggu, nilai_maks: 100, terima_terlambat: true },
    ]);
  }

  console.log("\nData demo siap. Password semua akun demo:", password);
  console.table(AKUN.map((a) => ({ peran: a.peran, nama: a.nama, login: a.nis || a.email })));
  console.log(`Siswa login dengan NIS (FE mengubahnya menjadi <nis>@${emailSiswa("x").split("@")[1]}).`);

  // Buat akun bila belum ada; selalu set password ke password run ini.
  async function pastikanAkun(a, kelasId = null) {
    const email = a.peran === "siswa" ? emailSiswa(a.nis) : a.email;
    let id = idByEmail[email];
    if (id) {
      await sbFetch(cfg, `/auth/v1/admin/users/${id}`, { method: "PUT", body: { password } });
    } else {
      const user = await sbFetch(cfg, "/auth/v1/admin/users", {
        method: "POST",
        body: { email, password, email_confirm: true, app_metadata: { peran: a.peran } },
      });
      id = user.id;
    }
    const [profil] = await rest(`pengguna?id=eq.${id}&select=id`);
    if (!profil) {
      await sbFetch(cfg, "/rest/v1/rpc/buat_profil", {
        method: "POST",
        body: {
          p_id: id, p_peran: a.peran, p_nama: a.nama, p_nis: a.nis || null,
          p_tanggal_lahir: a.tanggal_lahir || null, p_jenis_kelamin: a.jenis_kelamin || null,
          p_nip: a.nip || null, p_kelas_id: kelasId,
        },
      });
    }
    return id;
  }
}

main().catch((e) => {
  console.error("Gagal:", e.message, e.detail || "");
  process.exit(1);
});
