#!/usr/bin/env node
/*
 * Isi proyek Supabase dengan data demo portal: 1 admin, 2 guru, 3 siswa, 2 kelas, jadwal,
 * pengumuman, materi, dan tugas. Hanya untuk proyek dev/staging, JANGAN untuk produksi.
 *
 *   node scripts/seed-demo.js            # password demo acak, dicetak di akhir
 *   DEMO_PASSWORD=... node scripts/seed-demo.js
 *
 * Syarat: migrasi supabase/migrations/* sudah dijalankan; .env berisi SUPABASE_URL dan SUPABASE_SECRET_KEY.
 * Skrip berhenti bila kelas demo sudah ada (tidak menimpa data).
 */
"use strict";

const { supabaseConfig, sbFetch } = require("../lib/supabase");
const { emailSiswa, passwordSementara } = require("../lib/portal-admin");

const TA = "2026/2027";

async function main() {
  const cfg = supabaseConfig();
  if (!cfg) throw new Error("SUPABASE_URL / SUPABASE_SECRET_KEY belum diset di .env");
  const password = process.env.DEMO_PASSWORD || passwordSementara();

  const rest = (path, opts = {}) =>
    sbFetch(cfg, `/rest/v1/${path}`, { ...opts, headers: { Prefer: "return=representation", ...(opts.headers || {}) } });
  const insert = async (table, rows) => rest(table, { method: "POST", body: rows });

  const ada = await rest(`kelas?tahun_ajaran=eq.${encodeURIComponent(TA)}&nama=in.(7A-Demo,10A-Demo)&select=id`);
  if (ada.length) {
    console.log("Data demo sudah ada (kelas 7A-Demo / 10A-Demo). Tidak ada yang diubah.");
    return;
  }

  const [periode] = await rest("periode?aktif=is.true&select=id,tahun_ajaran");
  if (!periode || periode.tahun_ajaran !== TA) throw new Error(`Periode aktif harus ${TA}`);
  const mapel = Object.fromEntries((await rest("mapel?select=id,kode")).map((m) => [m.kode, m.id]));

  const akun = [];
  async function buat(p) {
    const email = p.peran === "siswa" ? emailSiswa(p.nis) : p.email;
    const user = await sbFetch(cfg, "/auth/v1/admin/users", {
      method: "POST",
      body: { email, password, email_confirm: true, app_metadata: { peran: p.peran } },
    });
    await sbFetch(cfg, "/rest/v1/rpc/buat_profil", {
      method: "POST",
      body: {
        p_id: user.id, p_peran: p.peran, p_nama: p.nama, p_nis: p.nis || null,
        p_tanggal_lahir: p.tanggal_lahir || null, p_jenis_kelamin: p.jenis_kelamin || null,
        p_nip: p.nip || null, p_kelas_id: p.kelas_id || null,
      },
    });
    akun.push({ peran: p.peran, nama: p.nama, login: p.nis || email });
    return user.id;
  }

  const admin = await buat({ peran: "admin", nama: "Admin Demo", email: "admin.demo@jiais.sch.id" });
  const guru1 = await buat({ peran: "guru", nama: "Sari Wulandari", email: "sari.demo@jiais.sch.id", nip: "DEMO-001" });
  const guru2 = await buat({ peran: "guru", nama: "Budi Santoso", email: "budi.demo@jiais.sch.id", nip: "DEMO-002" });

  const [k7, k10] = await insert("kelas", [
    { tahun_ajaran: TA, jenjang_kode: "smp", tingkat: 7, nama: "7A-Demo", wali_kelas_id: guru1 },
    { tahun_ajaran: TA, jenjang_kode: "sma", tingkat: 10, nama: "10A-Demo", wali_kelas_id: guru2 },
  ]);

  await buat({ peran: "siswa", nama: "Andi Pratama", nis: "990001", tanggal_lahir: "2014-03-01", jenis_kelamin: "L", kelas_id: k7.id });
  await buat({ peran: "siswa", nama: "Bunga Lestari", nis: "990002", tanggal_lahir: "2014-05-12", jenis_kelamin: "P", kelas_id: k7.id });
  await buat({ peran: "siswa", nama: "Citra Maharani", nis: "990101", tanggal_lahir: "2011-08-20", jenis_kelamin: "P", kelas_id: k10.id });

  const [matSmp, ipaSmp, infSmp, matSma] = await insert("pengajaran", [
    { periode_id: periode.id, kelas_id: k7.id, mapel_id: mapel["smp-mat"], guru_id: guru1 },
    { periode_id: periode.id, kelas_id: k7.id, mapel_id: mapel["smp-ipa"], guru_id: guru2 },
    { periode_id: periode.id, kelas_id: k7.id, mapel_id: mapel["smp-inf"], guru_id: guru1 },
    { periode_id: periode.id, kelas_id: k10.id, mapel_id: mapel["sma-mat"], guru_id: guru1 },
  ]);

  await insert("jadwal", [
    { pengajaran_id: matSmp.id, hari: 1, jam_mulai: "07:15", jam_selesai: "08:35", ruang: "R-7A" },
    { pengajaran_id: ipaSmp.id, hari: 1, jam_mulai: "08:35", jam_selesai: "09:55", ruang: "Lab IPA" },
    { pengajaran_id: infSmp.id, hari: 2, jam_mulai: "07:15", jam_selesai: "08:35", ruang: "Lab Komputer" },
    { pengajaran_id: matSma.id, hari: 1, jam_mulai: "10:15", jam_selesai: "11:35", ruang: "R-10A" },
    { pengajaran_id: ipaSmp.id, hari: 3, jam_mulai: "07:15", jam_selesai: "08:35", ruang: "Lab IPA" },
  ]);

  await insert("pengumuman", [
    { penulis_id: admin, judul: "Libur akhir semester ganjil", isi: "Libur semester dimulai 19 Desember 2026. Masuk kembali 4 Januari 2027.", sasaran: "semua", disematkan: true },
    { penulis_id: admin, judul: "Rapat guru Jumat", isi: "Rapat evaluasi semester, Jumat pukul 14.00 di aula.", sasaran: "peran", sasaran_peran: "guru" },
    { penulis_id: admin, judul: "Pameran karya SMP", isi: "Siswa SMP menampilkan proyek AI di pameran karya, 17 Desember 2026.", sasaran: "jenjang", sasaran_jenjang: "smp" },
    { penulis_id: guru1, judul: "Bawa kalkulator besok", isi: "Kelas 7A-Demo: pelajaran Matematika besok memakai kalkulator.", sasaran: "kelas", sasaran_kelas_id: k7.id },
  ]);

  await insert("materi", [
    { pengajaran_id: matSmp.id, judul: "Bilangan bulat dan operasinya", deskripsi: "Penjumlahan, pengurangan, perkalian bilangan bulat.", pertemuan_ke: 1 },
    { pengajaran_id: infSmp.id, judul: "Apa itu kecerdasan buatan?", deskripsi: "Pengantar AI: contoh di kehidupan sehari-hari.", pertemuan_ke: 1 },
  ]);

  const minggu = new Date(Date.now() + 7 * 86400000).toISOString();
  await insert("tugas", [
    { pengajaran_id: matSmp.id, judul: "Latihan bilangan bulat", instruksi: "Kerjakan soal 1–10 halaman 12.", tenggat: minggu, nilai_maks: 100 },
    { pengajaran_id: infSmp.id, judul: "Temukan 3 contoh AI di rumahmu", instruksi: "Tulis 3 contoh dan jelaskan singkat.", tenggat: minggu, nilai_maks: 100, terima_terlambat: true },
  ]);

  console.log("\nData demo dibuat. Password semua akun:", password);
  console.table(akun);
  console.log("Siswa login dengan NIS (FE mengubahnya menjadi <nis>@" + emailSiswa("x").split("@")[1] + ").");
}

main().catch((e) => {
  console.error("Gagal:", e.message, e.detail || "");
  process.exit(1);
});
