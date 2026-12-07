# ERD — Portal Internal JIAIS (Fase 1)

Status: **diimplementasikan** di `supabase/migrations/20261207000000_portal.sql`. Tabel `jenjang`, `biaya`, `pendaftaran` sudah ada
(`supabase/migrations/20261129000000_pendaftaran.sql`); sisanya baru.

```mermaid
erDiagram
    %% ---------- Sudah ada ----------
    jenjang {
        text kode PK "sd | smp | sma"
        text nama
        smallint kelas_min
        smallint kelas_max
        smallint usia_min
    }
    biaya {
        bigint id PK
        text jenjang_kode FK
        tahun_ajaran tahun_ajaran
        text komponen
        bigint nominal
    }
    pendaftaran {
        uuid id PK
        text jenjang_kode FK
        tahun_ajaran tahun_ajaran
        text nama_siswa
        date tanggal_lahir
        text status "diterima -> jadi siswa"
    }

    %% ---------- Identitas ----------
    auth_users {
        uuid id PK "Supabase Auth"
        text email "siswa: nis@siswa.jiais.sch.id"
    }
    pengguna {
        uuid id PK,FK "= auth.users.id"
        text peran "siswa | guru | admin"
        text nama
        boolean aktif
        timestamptz created_at
    }
    siswa {
        uuid pengguna_id PK,FK
        text nis UK
        date tanggal_lahir
        text jenis_kelamin "L | P"
        uuid pendaftaran_id FK,UK "null untuk siswa lama"
    }
    guru {
        uuid pengguna_id PK,FK
        text nip UK
        text no_whatsapp
    }

    %% ---------- Struktur akademik ----------
    periode {
        bigint id PK
        tahun_ajaran tahun_ajaran "UK bersama semester"
        smallint semester "1 | 2"
        date mulai
        date selesai
        boolean aktif "maks. satu true"
    }
    kelas {
        bigint id PK
        tahun_ajaran tahun_ajaran
        text jenjang_kode FK
        smallint tingkat "cocok dgn jenjang"
        text nama "7A; UK per tahun ajaran"
        uuid wali_kelas_id FK
    }
    anggota_kelas {
        bigint kelas_id PK,FK
        uuid siswa_id PK,FK
        text tahun_ajaran "salinan kelas; UK bersama siswa_id"
    }
    mapel {
        bigint id PK
        text kode UK
        text nama
        text jenjang_kode FK
    }
    pengajaran {
        bigint id PK
        bigint periode_id FK
        bigint kelas_id FK
        bigint mapel_id FK
        uuid guru_id FK
    }
    jadwal {
        bigint id PK
        bigint pengajaran_id FK
        bigint periode_id "salinan pengajaran"
        bigint kelas_id "salinan pengajaran"
        uuid guru_id "salinan pengajaran"
        smallint hari "1=Senin .. 6=Sabtu"
        time jam_mulai
        time jam_selesai
        text ruang
    }

    %% ---------- Konten ----------
    pengumuman {
        bigint id PK
        uuid penulis_id FK
        text judul
        text isi
        text sasaran "semua | peran | jenjang | kelas"
        text sasaran_peran "isi jika sasaran=peran"
        text sasaran_jenjang FK "isi jika sasaran=jenjang"
        bigint sasaran_kelas_id FK "isi jika sasaran=kelas"
        boolean disematkan
        timestamptz terbit_at
        timestamptz kedaluwarsa_at
    }
    pengumuman_dibaca {
        bigint pengumuman_id PK,FK
        uuid pengguna_id PK,FK
        timestamptz dibaca_at
    }
    materi {
        bigint id PK
        bigint pengajaran_id FK
        text judul
        text deskripsi
        smallint pertemuan_ke
        timestamptz terbit_at
    }
    tugas {
        bigint id PK
        bigint pengajaran_id FK
        text judul
        text instruksi
        timestamptz tenggat
        numeric nilai_maks
        boolean terima_terlambat
    }
    pengumpulan {
        bigint id PK
        bigint tugas_id FK "UK bersama siswa_id"
        uuid siswa_id FK
        text teks
        timestamptz dikumpulkan_at
        boolean terlambat "generated"
        numeric nilai
        text komentar
        uuid dinilai_oleh FK
    }
    berkas {
        uuid id PK
        bigint materi_id FK "tepat satu"
        bigint tugas_id FK "dari tiga"
        bigint pengumpulan_id FK "pemilik ini"
        text storage_path UK "bucket private"
        text nama_asli
        text mime
        bigint ukuran
        uuid diunggah_oleh FK
    }
    log_audit {
        bigint id PK
        uuid pengguna_id FK
        text aksi
        text tabel
        text baris_id
        jsonb data
        timestamptz at
    }

    %% ---------- Relasi ----------
    jenjang ||--o{ biaya : ""
    jenjang ||--o{ pendaftaran : ""
    jenjang ||--o{ kelas : ""
    jenjang ||--o{ mapel : ""
    jenjang |o--o{ pengumuman : "sasaran"

    auth_users ||--|| pengguna : ""
    pengguna ||--o| siswa : "peran=siswa"
    pengguna ||--o| guru : "peran=guru"
    pendaftaran |o--o| siswa : "diterima"

    guru |o--o{ kelas : "wali kelas"
    kelas ||--o{ anggota_kelas : ""
    siswa ||--o{ anggota_kelas : ""

    periode ||--o{ pengajaran : ""
    kelas ||--o{ pengajaran : ""
    mapel ||--o{ pengajaran : ""
    guru ||--o{ pengajaran : "mengajar"
    pengajaran ||--o{ jadwal : ""

    pengguna ||--o{ pengumuman : "menulis"
    kelas |o--o{ pengumuman : "sasaran"
    pengumuman ||--o{ pengumuman_dibaca : ""
    pengguna ||--o{ pengumuman_dibaca : ""

    pengajaran ||--o{ materi : ""
    pengajaran ||--o{ tugas : ""
    tugas ||--o{ pengumpulan : ""
    siswa ||--o{ pengumpulan : ""
    guru |o--o{ pengumpulan : "menilai"

    materi |o--o{ berkas : ""
    tugas |o--o{ berkas : ""
    pengumpulan |o--o{ berkas : ""
    pengguna ||--o{ berkas : "mengunggah"
    pengguna |o--o{ log_audit : ""
```

## Catatan desain

- **`pengajaran` adalah poros otorisasi.** Guru boleh menulis materi, tugas, dan nilai hanya
  untuk `pengajaran` miliknya; siswa melihat konten `pengajaran` dari kelas tempat ia menjadi
  `anggota_kelas`. Helper RLS: `app.peran()`, `app.mengajar(pengajaran_id)`, `app.di_kelas(kelas_id)`.
- **Semua terikat tahun ajaran / periode.** Kenaikan kelas = baris `kelas` dan `anggota_kelas`
  baru; riwayat tahun lalu (materi, nilai) tetap utuh.
- **FK eksplisit, bukan polimorfik.** `berkas` dan sasaran `pengumuman` memakai kolom FK
  nullable + `check` "tepat satu terisi", alih-alih pasangan `tabel`/`id` bebas. Postgres bisa
  menegakkan integritas, `on delete cascade` berjalan, dan policy RLS bisa join langsung.
- **Constraint penting:**
  - `kelas.tingkat` di antara `jenjang.kelas_min..kelas_max` (trigger, seperti `validasi_pendaftaran`).
  - `jadwal`: exclusion constraint (`btree_gist`) agar satu kelas atau satu guru tidak bentrok di hari dan jam yang sama.
  - `periode`: partial unique index `where aktif` → hanya satu periode aktif.
  - `pengumpulan.terlambat` = `dikumpulkan_at > tugas.tenggat` (diisi trigger, karena lintas tabel).
  - `pengguna.peran` hanya bisa diubah admin / server; perubahan dicatat di `log_audit`.
- **Data pribadi anak (UU PDP).** Kolom yang bisa dibaca siswa lain dibatasi ke nama; `tanggal_lahir`,
  `nis` siswa lain, dan data wali tidak terekspos. File di bucket private, diakses lewat signed URL.
- **Fase 2 (belum di diagram):** `presensi`, `nilai_rapor`, `kalender_akademik`, `orang_tua` +
  `orang_tua_siswa` (relasi N:M, satu anak bisa punya dua wali dan sebaliknya).
