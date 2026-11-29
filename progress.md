# Progress — Jakarta International AI School (JIAIS)

## Ringkasan proyek

Landing page satu halaman untuk sekolah fiktif **Jakarta International AI School (JIAIS)**, jenjang **SD, SMP, dan SMA**.

- **Stack:** HTML + CSS murni, JavaScript vanilla untuk widget chat, dan server Node.js tanpa dependensi (`server.js`) sebagai proxy ke Gemini.
- **AI:** model `gemini-3.5-flash-lite`, system prompt per bahasa di `prompts/system-prompt.id.md` dan `prompts/system-prompt.en.md` + data dari `FAQ.md`.
- **Desain:** clean, terang (putih + biru/teal), responsif untuk HP.
- **Database:** Supabase (Postgres), diakses dari server lewat REST API (`fetch`, tanpa SDK) untuk tabel `pendaftaran`.
- **Kontak:** WhatsApp admin `081200002026` → link `https://wa.me/6281200002026` (dengan pesan pembuka otomatis).

## Struktur file

| File | Isi |
|---|---|
| `public/index.html` | Halaman: header + navigasi, Hero (foto + statistik), Tentang, Kampus, Jenjang (SD/SMP/SMA), Keunggulan, CTA WhatsApp, Footer, widget chat |
| `public/style.css` | Token warna terang/gelap, layout grid/flex, breakpoint 900px (tablet) dan 720px (HP) |
| `public/images/` | Foto kampus (WebP, tanpa metadata): `campus-gate.webp` (hero), `campus-field.webp` (section Kampus) |
| `public/i18n.js` | Kamus dan logika bahasa Indonesia/English |
| `public/theme.js` | Tombol mode terang/gelap |
| `public/daftar.js` | Formulir pendaftaran (dialog): field dinamis per jenjang/jenis, validasi ringan, kirim ke `/api/daftar`, tampilan sukses + konfirmasi WA |
| `public/chat.js` | Widget chat Asisten JIAIS: riwayat, indikator mengetik, pertanyaan contoh, kuota harian, tombol WA |
| `lib/daftar-core.js` | Logika pendaftaran: periode gelombang, validasi per field, insert ke Supabase, rate limit 5 req/menit per IP |
| `lib/env.js`, `lib/rate-limit.js`, `lib/vercel-http.js` | Helper bersama: loader `.env`, rate limiter in-memory, wrapper Vercel function POST JSON |
| `api/daftar.js` | Vercel Serverless Function `POST /api/daftar` |
| `supabase/migrations/20261129000000_pendaftaran.sql` | Tabel `jenjang`, `biaya`, `pendaftaran` + trigger validasi + RLS + seed dari FAQ |
| `test/daftar-core.test.js` | Unit test pendaftaran (`npm test`, `node:test`, tanpa dependensi) |
| `lib/chat-core.js` | Logika chat bersama: validasi, prompt per bahasa, rate limit, panggilan Gemini. API key hanya di sini (server) |
| `api/chat.js` | Vercel Serverless Function `POST /api/chat` |
| `server.js` | Server lokal: sajikan `public/` (whitelist) + `POST /api/chat` + `POST /api/daftar` |
| `vercel.json` | Konfigurasi Vercel: `public/` sebagai output, sertakan prompt ke function |
| `.vercelignore` | Cegah `.env` ikut terunggah saat deploy via Vercel CLI |
| `prompts/system-prompt.id.md` | Instruksi Asisten JIAIS bahasa Indonesia |
| `prompts/system-prompt.en.md` | Instruksi Asisten JIAIS bahasa Inggris (menerjemahkan data FAQ berbahasa Indonesia) |
| `FAQ.md` | 20 tanya-jawab fiktif; juga dipakai sebagai data asisten |
| `package.json` | `npm start` → `node server.js` |
| `.env.example` | Contoh `.env` (file `.env` asli di-ignore git) |
| `.claude/launch.json` | Konfigurasi preview: `node server.js` (port 3000) |
| `progress.md` | Dokumen ini |

## Menjalankan lokal

1. Salin `.env.example` menjadi `.env`, isi `GEMINI_API_KEY`, `SUPABASE_URL`, dan `SUPABASE_SECRET_KEY`.
2. Jalankan `npm start`, lalu buka http://localhost:3000.

Server hanya listen di `127.0.0.1` (set `HOST=0.0.0.0` bila perlu diakses dari jaringan).

> Jangan pakai `python3 -m http.server`: server itu menyajikan semua file, termasuk `.env`.

## Database (Supabase)

Jalankan migrasi sekali, berurutan: `supabase db push` (Supabase CLI, proyek sudah di-link), atau salin isi tiap file di `supabase/migrations/` ke SQL Editor di dashboard lalu Run. File kedua (`..._grant_service_role.sql`) wajib untuk proyek Supabase baru, yang tidak lagi otomatis memberi hak tabel ke `service_role`.

`SUPABASE_URL` cukup `https://<project-id>.supabase.co`; akhiran `/rest/v1/` juga diterima.

| Tabel | Isi | Akses publik (anon key) |
|---|---|---|
| `jenjang` | 3 baris: sd, smp, sma (rentang kelas, usia minimal SD) | Baca saja |
| `biaya` | Komponen `uang_pangkal`, `spp` (bulanan), `seragam`, `admin` per jenjang per tahun ajaran, nominal rupiah `bigint` | Baca saja |
| `pendaftaran` | Data calon siswa & wali, gelombang, status (`baru` → `dokumen_lengkap` → `tes_dijadwalkan` → `diterima`/`ditolak` → `daftar_ulang`, atau `batal`) | **Tidak ada** (RLS tanpa policy + hak dicabut) |

- Validasi lintas tabel di trigger `validasi_pendaftaran`: kelas sesuai jenjang, siswa baru hanya kelas awal (1/7/10), pindahan wajib sekolah asal, beasiswa hanya SMP/SMA, usia SD minimal 6 tahun per 1 Juli.
- Unique index mencegah anak yang sama (nama + tanggal lahir) terdaftar dua kali di tahun ajaran yang sama, kecuali yang berstatus `batal`.
- Admin melihat dan mengubah status pendaftaran lewat Supabase Dashboard (Table Editor).

### `POST /api/daftar`

Body JSON: `jenjang` (sd/smp/sma), `jenis` (baru/pindahan), `kelas_tujuan` (opsional untuk siswa baru), `nama_siswa`, `tanggal_lahir` (YYYY-MM-DD), `jenis_kelamin` (L/P), `sekolah_asal`, `nama_wali`, `hubungan_wali` (ayah/ibu/wali), `no_whatsapp` (format bebas, dinormalisasi ke 62…), `email`, `ajukan_beasiswa` (tidak/prestasi/kebutuhan), `catatan`, `website` (honeypot, harus kosong).

`tahun_ajaran`, `gelombang`, dan `status` selalu ditentukan server, bukan dari klien.

| Status | Body |
|---|---|
| 201 | `{id, gelombang, status}` |
| 409 | `{error: "pendaftaran_ditutup"}` (di luar 1 Nov 2026 – 31 Mei 2027, WIB) / `{error: "sudah_terdaftar"}` |
| 422 | `{error: "validasi", fields: {nama_field: kode_error}}` |
| 400 / 405 / 413 / 429 / 503 | `bad_request` / `method_not_allowed` / `bad_request` / `rate_limited` / `unavailable` |

## Deploy ke Vercel

1. Import repo GitHub ke Vercel, Framework Preset: **Other** (tanpa build command).
2. Project Settings → Environment Variables → tambah `GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (Production, Preview).
3. Redeploy. Vercel menyajikan `public/` sebagai website dan `api/chat.js` sebagai function.

Catatan: file yang dibaca function (`FAQ.md`, `prompts/*.md`) harus dibaca dengan path literal di `lib/chat-core.js` agar ikut di-bundle Vercel. Jika prompt/FAQ tidak ditemukan, `/api/chat` membalas 503 (log `prompt_missing_<lang>`) alih-alih menjawab tanpa instruksi.

Catatan: rate limit 20 req/menit per IP disimpan di memori per instance function, jadi di Vercel tidak benar-benar global. Untuk produksi, pakai store bersama (mis. Upstash Redis / Vercel KV) dan pasang budget alert di Google Cloud.

## Yang sudah selesai

- [x] Struktur halaman dan konten bahasa Indonesia
- [x] Tiga kartu jenjang SD, SMP, SMA
- [x] Tombol WhatsApp di hero, navigasi, CTA, dan footer
- [x] Menu hamburger HP berbasis checkbox (tanpa JS)
- [x] Dicek di desktop dan viewport HP 375px (tidak ada scroll horizontal)
- [x] Tombol chat melayang (kanan bawah) membuka jendela "Asisten JIAIS": riwayat percakapan tersimpan di browser, indikator "sedang mengetik", 3 pertanyaan contoh, tombol hapus riwayat, tutup dengan Esc
- [x] Chat terhubung ke Gemini lewat proxy server; riwayat dikirim agar bisa tanya lanjutan
- [x] Keamanan: key tidak ada di kode front-end, Network tab, maupun git; whitelist file statis; batas ukuran request, riwayat 20 pesan, timeout 20 dtk, rate limit 20 req/menit per IP
- [x] Error/timeout/server mati → "Asisten tidak tersedia, silahkan menunggu beberapa saat." tanpa crash (pesan error tidak dikirim ulang ke AI)
- [x] Jawaban terstruktur dari Gemini `{reply, perlu_admin}`; bila `perlu_admin: true` (di luar topik, info tidak ada di data, butuh kepastian sekolah, ingin daftar/tur/bayar) atau asisten error, widget menampilkan tombol "Hubungi Admin via WhatsApp" dengan pesan awal berisi pertanyaan pengguna
- [x] Kuota 5 pertanyaan per pengunjung per hari (dihitung di browser via localStorage, reset saat tanggal lokal berganti). Sisa kuota tampil di bawah kotak ketik; saat habis kotak ketik dinonaktifkan dan muncul "Kuota tanya AI hari ini habis, silakan hubungi admin" + tombol WhatsApp. Kuota dikembalikan bila asisten error; hapus riwayat tidak me-reset kuota
- [x] Localization website Indonesia/English: tombol ID/EN di header, pilihan diingat browser, bisa via `?lang=en`, default dari bahasa browser. Teks UI widget chat ikut diterjemahkan; jawaban AI dan prompt belum (masih bahasa Indonesia)
- [x] Dark mode: mengikuti pengaturan sistem, bisa dipaksa lewat tombol ☾/☀ di header (pilihan diingat, tanpa kedip saat load). Semua warna lewat token CSS; kontras teks utama dicek ≥ 4,5:1 (tombol biru & tombol WhatsApp ikut dipekatkan)
- [x] Polish tampilan: foto kampus di hero dengan strip statistik, section Kampus baru (foto udara + 3 poin fasilitas), ikon di kartu Keunggulan, latar section bergantian, skip link untuk keyboard, favicon, meta Open Graph & theme-color. Semua teks baru tersedia ID/EN dan dicek di terang/gelap serta HP
- [x] Asisten menjawab sesuai bahasa website: widget mengirim `lang`, server memilih prompt ID/EN (bahasa tidak dikenal → ID)
- [x] Tombol perbesar/perkecil chat: mode besar minimal setengah lebar layar dan ~85% tinggi layar (desktop/tablet), pilihan diingat browser; disembunyikan di HP karena panel sudah hampir layar penuh
- [x] Database Supabase: migrasi tabel `jenjang`, `biaya`, `pendaftaran` (constraint, trigger validasi, RLS, seed biaya 2027/2028 dari FAQ) dan endpoint `POST /api/daftar`. Diuji: unit test (`npm test`), migrasi dijalankan di Postgres (PGlite) termasuk skenario RLS anon/authenticated, dan uji end-to-end server lokal → mock PostgREST. Diuji ke proyek Supabase sungguhan pada 29 Nov 2026: pendaftaran tes dari formulir tersimpan (Gelombang 1, status `baru`)
- [x] Formulir pendaftaran: tombol "Daftar"/"Apply" di header membuka dialog formulir (juga bisa lewat `#daftar` di URL). Kelas hanya ditanyakan untuk pindahan, beasiswa disembunyikan untuk SD, sekolah asal wajib untuk pindahan, error per field dari server ditampilkan dan ikut diterjemahkan ID/EN. Sukses → nomor pendaftaran (8 karakter awal ID) + tombol konfirmasi WhatsApp. Di HP dialog layar penuh. Tanpa JS / browser lama tombol tetap membuka WhatsApp

## Catatan / ide berikutnya

- Centang persetujuan data di formulir hanya dicek di browser, belum disimpan di database (mis. kolom `persetujuan_at`).

- Gelombang 1 dimajukan ke 1 November 2026 (sebelumnya 1 Desember) agar pendaftaran bisa diuji sekarang; FAQ ikut diubah. Di luar periode gelombang `/api/daftar` membalas `pendaftaran_ditutup`. Periode gelombang dan tahun ajaran ada di `lib/daftar-core.js` (perlu diubah tiap tahun ajaran baru).
- Aturan jenjang ada di dua tempat: tabel `jenjang` dan konstanta `JENJANG` di `lib/daftar-core.js`. Ubah keduanya bila berubah.
- Angka biaya masih ganda: tabel `biaya` dan `FAQ.md` (dipakai asisten). Pertimbangkan prompt asisten dibangun dari tabel `biaya` agar tidak berbeda.
- Belum ada notifikasi ke admin saat ada pendaftar baru (mis. webhook Supabase → WhatsApp/email).
- Potongan Gelombang 1 dan kakak-adik, cicilan uang pangkal belum dimodelkan di database.

- Menu HP tidak otomatis menutup setelah link diklik (keterbatasan pendekatan tanpa JS).
- Belum ada foto/gambar sekolah, form pendaftaran, peta lokasi, atau favicon.
- System prompt: asisten hanya menjawab topik JIAIS; topik lain dibalas kalimat penolakan baku. Masih terbuka untuk review. Data sekolah diambil dari `FAQ.md`, jadi mengubah FAQ otomatis mengubah jawaban asisten (setelah server di-restart).
- Gemini cukup sering membalas 503 (server sibuk) saat uji; pertimbangkan retry otomatis 1x di server.
- FAQ.md masih hanya bahasa Indonesia; prompt EN menerjemahkan faktanya. Untuk akurasi istilah, pertimbangkan FAQ.en.md terpisah.
- Kuota harian hanya di browser, mudah dilewati (hapus data situs / mode incognito / panggil API langsung). Batas yang benar-benar melindungi biaya tetap harus di server.
- Rate limit masih in-memory; untuk deploy multi-instance perlu store bersama (mis. Redis) dan logging/monitoring biaya token.
- Angka statistik (rasio guru 1:15, dll.) adalah contoh fiktif.

## Riwayat commit

- `Initial landing page JIAIS` — index.html, style.css, preview config, progress.md
- `Add FAQ.md` — 20 tanya-jawab fiktif yang konsisten dengan landing page
- `Add floating chat widget` — widget Asisten JIAIS dengan balasan dummy
- `Use relative path in preview config` — hapus path lokal sebelum repo publik
- `Connect Asisten JIAIS to Gemini via server proxy` — server.js, system prompt, chat.js memanggil /api/chat
- `Add expand toggle to chat widget` — mode besar minimal setengah layar
- `Restrict assistant to JIAIS topics only` — tolak topik lain (politik, olahraga umum, dll.)
- `Add perlu_admin flag and WhatsApp handoff button` — structured output Gemini + tombol WA di widget
- `Add daily 5-question quota per visitor` — kuota harian di browser + tampilan sisa kuota
- `Add Indonesian/English localization for the website` — i18n.js + tombol ID/EN
- `Add dark mode and per-language assistant prompts` — theme.js, token warna, prompt ID/EN
- `Make project deployable on Vercel` — public/, api/chat.js, lib/chat-core.js, vercel.json
- `Bundle prompts and FAQ into Vercel function` — path literal agar ikut di-trace, fail-safe bila prompt hilang, .vercelignore
- `Polish landing page and add campus photos` — hero foto, section Kampus, ikon keunggulan, aksesibilitas & meta (branch `feat/polish-campus-photos`)
