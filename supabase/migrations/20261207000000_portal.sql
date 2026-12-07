-- JIAIS Portal internal (Fase 1): identitas, struktur akademik, pengumuman, materi, tugas, berkas.
-- ERD: docs/ERD.md. Kontrak FE: progress.md → "Portal internal".
--
-- Model akses:
--   - FE memakai supabase-js dengan publishable key + sesi login → role `authenticated`.
--     Semua hak akses ditegakkan RLS di bawah ini.
--   - Akun dibuat server (POST /api/admin/*) dengan secret key → role `service_role`
--     lewat RPC public.buat_profil (hanya service_role yang boleh memanggil).
--   - anon tidak punya akses ke tabel portal sama sekali.
--   - Pengguna `aktif = false` diperlakukan seperti tidak login (app.peran() = null).

begin;

create extension if not exists btree_gist with schema extensions;

-- Helper RLS. Schema ini tidak diekspos PostgREST, jadi tidak bisa dipanggil langsung lewat API.
create schema if not exists app;

/* ================================================================== */
/* 1. Identitas                                                       */
/* ================================================================== */
create table public.pengguna (
  id          uuid primary key references auth.users (id) on delete cascade,
  peran       text not null check (peran in ('siswa', 'guru', 'admin')),
  nama        text not null check (char_length(btrim(nama)) between 2 and 100),
  aktif       boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.pengguna is 'Profil 1:1 dengan auth.users. Peran tidak bisa diubah setelah dibuat; nonaktifkan, jangan hapus.';

create table public.siswa (
  pengguna_id     uuid primary key references public.pengguna (id) on delete cascade,
  nis             text not null unique check (nis ~ '^[0-9]{4,12}$'),
  tanggal_lahir   date not null check (tanggal_lahir > date '1990-01-01'),
  jenis_kelamin   text not null check (jenis_kelamin in ('L', 'P')),
  pendaftaran_id  uuid unique references public.pendaftaran (id) on delete set null
);
comment on column public.siswa.nis is 'Dipakai untuk login: <nis>@siswa.jiais.sch.id.';

create table public.guru (
  pengguna_id  uuid primary key references public.pengguna (id) on delete cascade,
  nip          text unique check (char_length(nip) <= 30),
  no_whatsapp  text check (no_whatsapp ~ '^62[0-9]{8,13}$')
);

/* ================================================================== */
/* 2. Struktur akademik                                               */
/* ================================================================== */
create table public.periode (
  id            bigint generated always as identity primary key,
  tahun_ajaran  public.tahun_ajaran not null,
  semester      smallint not null check (semester in (1, 2)),
  mulai         date not null,
  selesai       date not null check (selesai > mulai),
  aktif         boolean not null default false,
  unique (tahun_ajaran, semester)
);
create unique index periode_satu_aktif_idx on public.periode (aktif) where aktif;

create table public.kelas (
  id             bigint generated always as identity primary key,
  tahun_ajaran   public.tahun_ajaran not null,
  jenjang_kode   text not null references public.jenjang (kode) on update cascade on delete restrict,
  tingkat        smallint not null,
  nama           text not null check (char_length(btrim(nama)) between 1 and 20),
  wali_kelas_id  uuid references public.guru (pengguna_id) on delete set null,
  unique (tahun_ajaran, nama)
);

create table public.anggota_kelas (
  kelas_id      bigint not null references public.kelas (id) on delete cascade,
  siswa_id      uuid not null references public.siswa (pengguna_id) on delete cascade,
  -- Disalin dari kelas oleh trigger. Sengaja text, bukan domain tahun_ajaran: domain itu menolak NULL
  -- saat baris dibentuk, sebelum trigger sempat mengisi.
  tahun_ajaran  text not null,
  primary key (kelas_id, siswa_id),
  unique (siswa_id, tahun_ajaran)
);
create index anggota_kelas_siswa_idx on public.anggota_kelas (siswa_id);

create table public.mapel (
  id            bigint generated always as identity primary key,
  kode          text not null unique check (kode ~ '^[a-z0-9-]{2,30}$'),
  nama          text not null check (char_length(btrim(nama)) between 2 and 80),
  jenjang_kode  text not null references public.jenjang (kode) on update cascade on delete restrict,
  unique (jenjang_kode, nama)
);

create table public.pengajaran (
  id          bigint generated always as identity primary key,
  periode_id  bigint not null references public.periode (id) on delete restrict,
  kelas_id    bigint not null references public.kelas (id) on delete restrict,
  mapel_id    bigint not null references public.mapel (id) on delete restrict,
  guru_id     uuid not null references public.guru (pengguna_id) on delete restrict,
  unique (periode_id, kelas_id, mapel_id)
);
create index pengajaran_guru_idx on public.pengajaran (guru_id, periode_id);
create index pengajaran_kelas_idx on public.pengajaran (kelas_id);
comment on table public.pengajaran is 'Guru × mapel × kelas × periode. Poros otorisasi konten.';

create type public.rentang_jam as range (subtype = time);

create table public.jadwal (
  id             bigint generated always as identity primary key,
  pengajaran_id  bigint not null references public.pengajaran (id) on delete cascade,
  -- Disalin dari pengajaran oleh trigger, agar bentrok bisa dicegah dengan exclusion constraint.
  periode_id     bigint not null,
  kelas_id       bigint not null,
  guru_id        uuid not null,
  hari           smallint not null check (hari between 1 and 6), -- 1 = Senin … 6 = Sabtu
  jam_mulai      time not null,
  jam_selesai    time not null check (jam_selesai > jam_mulai),
  ruang          text check (char_length(ruang) <= 50),
  rentang        public.rentang_jam generated always as (public.rentang_jam(jam_mulai, jam_selesai)) stored,
  constraint jadwal_kelas_bentrok exclude using gist (periode_id with =, kelas_id with =, hari with =, rentang with &&),
  constraint jadwal_guru_bentrok  exclude using gist (periode_id with =, guru_id with =, hari with =, rentang with &&)
);
create index jadwal_pengajaran_idx on public.jadwal (pengajaran_id);

/* ================================================================== */
/* 3. Konten                                                          */
/* ================================================================== */
create table public.pengumuman (
  id                bigint generated always as identity primary key,
  penulis_id        uuid not null default auth.uid() references public.pengguna (id) on delete restrict,
  judul             text not null check (char_length(btrim(judul)) between 3 and 150),
  isi               text not null check (char_length(isi) between 1 and 10000),
  sasaran           text not null check (sasaran in ('semua', 'peran', 'jenjang', 'kelas')),
  sasaran_peran     text check (sasaran_peran in ('siswa', 'guru', 'admin')),
  sasaran_jenjang   text references public.jenjang (kode) on update cascade on delete restrict,
  sasaran_kelas_id  bigint references public.kelas (id) on delete cascade,
  disematkan        boolean not null default false,
  terbit_at         timestamptz not null default now(),
  kedaluwarsa_at    timestamptz check (kedaluwarsa_at > terbit_at),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  -- Tepat satu kolom sasaran terisi sesuai jenis sasaran (FK eksplisit, bukan polimorfik).
  check (
    case sasaran
      when 'semua'   then num_nonnulls(sasaran_peran, sasaran_jenjang, sasaran_kelas_id) = 0
      when 'peran'   then sasaran_peran is not null and num_nonnulls(sasaran_jenjang, sasaran_kelas_id) = 0
      when 'jenjang' then sasaran_jenjang is not null and num_nonnulls(sasaran_peran, sasaran_kelas_id) = 0
      when 'kelas'   then sasaran_kelas_id is not null and num_nonnulls(sasaran_peran, sasaran_jenjang) = 0
    end
  )
);
create index pengumuman_terbit_idx on public.pengumuman (terbit_at desc);
create index pengumuman_kelas_idx on public.pengumuman (sasaran_kelas_id) where sasaran_kelas_id is not null;

create table public.pengumuman_dibaca (
  pengumuman_id  bigint not null references public.pengumuman (id) on delete cascade,
  pengguna_id    uuid not null default auth.uid() references public.pengguna (id) on delete cascade,
  dibaca_at      timestamptz not null default now(),
  primary key (pengumuman_id, pengguna_id)
);
create index pengumuman_dibaca_pengguna_idx on public.pengumuman_dibaca (pengguna_id);

create table public.materi (
  id             bigint generated always as identity primary key,
  pengajaran_id  bigint not null references public.pengajaran (id) on delete restrict,
  judul          text not null check (char_length(btrim(judul)) between 3 and 150),
  deskripsi      text check (char_length(deskripsi) <= 5000),
  pertemuan_ke   smallint check (pertemuan_ke between 1 and 60),
  terbit_at      timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index materi_pengajaran_idx on public.materi (pengajaran_id, pertemuan_ke);

create table public.tugas (
  id                bigint generated always as identity primary key,
  pengajaran_id     bigint not null references public.pengajaran (id) on delete restrict,
  judul             text not null check (char_length(btrim(judul)) between 3 and 150),
  instruksi         text check (char_length(instruksi) <= 10000),
  terbit_at         timestamptz not null default now(),
  tenggat           timestamptz not null check (tenggat > terbit_at),
  nilai_maks        numeric(6, 2) not null default 100 check (nilai_maks > 0 and nilai_maks <= 1000),
  terima_terlambat  boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index tugas_pengajaran_idx on public.tugas (pengajaran_id, tenggat);

create table public.pengumpulan (
  id              bigint generated always as identity primary key,
  tugas_id        bigint not null references public.tugas (id) on delete restrict,
  siswa_id        uuid not null default auth.uid() references public.siswa (pengguna_id) on delete restrict,
  teks            text check (char_length(teks) <= 20000),
  dikumpulkan_at  timestamptz not null default now(),
  terlambat       boolean not null default false, -- diisi trigger dari tugas.tenggat
  nilai           numeric(6, 2) check (nilai >= 0),
  komentar        text check (char_length(komentar) <= 5000),
  dinilai_oleh    uuid references public.guru (pengguna_id) on delete set null,
  dinilai_at      timestamptz,
  unique (tugas_id, siswa_id),
  check ((nilai is null) = (dinilai_at is null))
);
create index pengumpulan_siswa_idx on public.pengumpulan (siswa_id);

create table public.berkas (
  id              uuid primary key default gen_random_uuid(),
  -- Tepat satu pemilik. ON DELETE RESTRICT: hapus file di Storage + baris berkas dulu,
  -- baru pemiliknya, supaya tidak ada objek Storage yatim.
  materi_id       bigint references public.materi (id) on delete restrict,
  tugas_id        bigint references public.tugas (id) on delete restrict,
  pengumpulan_id  bigint references public.pengumpulan (id) on delete restrict,
  storage_path    text not null unique, -- diisi trigger: <pemilik>/<id pemilik>/<id berkas>
  nama_asli       text not null check (char_length(nama_asli) between 1 and 255),
  mime            text not null check (mime ~ '^[a-z]+/[a-z0-9.+-]+$'),
  ukuran          bigint not null check (ukuran between 1 and 26214400), -- maks. 25 MB
  diunggah_oleh   uuid not null default auth.uid() references public.pengguna (id) on delete restrict,
  created_at      timestamptz not null default now(),
  check (num_nonnulls(materi_id, tugas_id, pengumpulan_id) = 1)
);
create index berkas_materi_idx on public.berkas (materi_id) where materi_id is not null;
create index berkas_tugas_idx on public.berkas (tugas_id) where tugas_id is not null;
create index berkas_pengumpulan_idx on public.berkas (pengumpulan_id) where pengumpulan_id is not null;

create table public.log_audit (
  id           bigint generated always as identity primary key,
  pengguna_id  uuid, -- sengaja tanpa FK: log tetap utuh walau akun dihapus
  aksi         text not null,
  tabel        text not null,
  baris_id     text,
  data         jsonb,
  at           timestamptz not null default now()
);
create index log_audit_at_idx on public.log_audit (at desc);

/* ================================================================== */
/* 4. Helper RLS (security definer: membaca tanpa terkena RLS)         */
/* ================================================================== */
create function app.peran()
returns text language sql stable security definer set search_path = ''
as $$ select peran from public.pengguna where id = auth.uid() and aktif $$;

create function app.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(app.peran() = 'admin', false) $$;

create function app.tahun_ajaran_aktif()
returns text language sql stable security definer set search_path = ''
as $$ select tahun_ajaran::text from public.periode where aktif $$;

-- Guru yang login mengajar pengajaran ini.
create function app.mengajar(p_pengajaran bigint)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.peran() = 'guru'
     and exists (select 1 from public.pengajaran where id = p_pengajaran and guru_id = auth.uid())
$$;

-- Siswa yang login anggota kelas ini (termasuk kelas tahun lalu → riwayat tetap bisa dibuka).
create function app.di_kelas(p_kelas bigint)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.peran() = 'siswa'
     and exists (select 1 from public.anggota_kelas where kelas_id = p_kelas and siswa_id = auth.uid())
$$;

-- Guru yang login mengajar di kelas ini atau menjadi wali kelasnya.
create function app.guru_di_kelas(p_kelas bigint)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.peran() = 'guru'
     and (exists (select 1 from public.pengajaran where kelas_id = p_kelas and guru_id = auth.uid())
          or exists (select 1 from public.kelas where id = p_kelas and wali_kelas_id = auth.uid()))
$$;

create function app.lihat_kelas(p_kelas bigint)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.is_admin() or app.di_kelas(p_kelas) or app.guru_di_kelas(p_kelas) $$;

create function app.lihat_pengajaran(p_pengajaran bigint)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.pengajaran p where p.id = p_pengajaran and app.lihat_kelas(p.kelas_id))
$$;

create function app.mengajar_tugas(p_tugas bigint)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.tugas t where t.id = p_tugas and app.mengajar(t.pengajaran_id)) $$;

-- Pengguna yang login berada di jenjang ini pada tahun ajaran aktif (siswa: kelasnya; guru: kelas yang diajar/diwalikan).
create function app.di_jenjang(p_jenjang text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.kelas k
    where k.jenjang_kode = p_jenjang
      and k.tahun_ajaran::text = coalesce(app.tahun_ajaran_aktif(), k.tahun_ajaran::text)
      and (app.di_kelas(k.id) or app.guru_di_kelas(k.id))
  )
$$;

-- Nama pengguna lain boleh dilihat bila: diri sendiri, admin, guru/admin (semua orang boleh tahu
-- nama gurunya), atau siswa di kelas yang juga bisa dilihat pengguna yang login.
create function app.lihat_pengguna(p_pengguna uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.peran() is not null and (
    p_pengguna = auth.uid()
    or app.is_admin()
    or exists (select 1 from public.pengguna where id = p_pengguna and peran in ('guru', 'admin'))
    or exists (select 1 from public.anggota_kelas a where a.siswa_id = p_pengguna and app.lihat_kelas(a.kelas_id))
  )
$$;

/* ================================================================== */
/* 5. Trigger                                                         */
/* ================================================================== */
create trigger pengguna_updated_at before update on public.pengguna
  for each row execute function public.set_updated_at();
create trigger pengumuman_updated_at before update on public.pengumuman
  for each row execute function public.set_updated_at();
create trigger materi_updated_at before update on public.materi
  for each row execute function public.set_updated_at();
create trigger tugas_updated_at before update on public.tugas
  for each row execute function public.set_updated_at();

-- Peran permanen: berganti peran = akun baru.
create function app.pengguna_kunci_peran()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.peran <> old.peran then
    raise exception 'peran_tidak_bisa_diubah' using errcode = '23514';
  end if;
  if new.id <> old.id then
    raise exception 'id_tidak_bisa_diubah' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger pengguna_kunci_peran before update on public.pengguna
  for each row execute function app.pengguna_kunci_peran();

-- Baris siswa/guru hanya untuk pengguna dengan peran yang cocok.
create function app.cek_peran_detail()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  p text;
begin
  select peran into p from public.pengguna where id = new.pengguna_id;
  if p is distinct from tg_argv[0] then
    raise exception 'peran_tidak_sesuai' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger siswa_cek_peran before insert or update of pengguna_id on public.siswa
  for each row execute function app.cek_peran_detail('siswa');
create trigger guru_cek_peran before insert or update of pengguna_id on public.guru
  for each row execute function app.cek_peran_detail('guru');

create function app.validasi_kelas()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  j public.jenjang;
begin
  select * into j from public.jenjang where kode = new.jenjang_kode;
  if new.tingkat not between j.kelas_min and j.kelas_max then
    raise exception 'tingkat_tidak_sesuai_jenjang' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and new.tahun_ajaran <> old.tahun_ajaran
     and exists (select 1 from public.anggota_kelas where kelas_id = new.id) then
    raise exception 'tahun_ajaran_kelas_terkunci' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger kelas_validasi before insert or update on public.kelas
  for each row execute function app.validasi_kelas();

create function app.anggota_kelas_isi()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  select tahun_ajaran into new.tahun_ajaran from public.kelas where id = new.kelas_id;
  return new;
end;
$$;
create trigger anggota_kelas_isi before insert or update on public.anggota_kelas
  for each row execute function app.anggota_kelas_isi();

create function app.validasi_pengajaran()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  k public.kelas;
  pr public.periode;
  m public.mapel;
begin
  if tg_op = 'UPDATE' and (new.periode_id <> old.periode_id or new.kelas_id <> old.kelas_id) then
    raise exception 'pengajaran_tidak_bisa_dipindah' using errcode = '23514';
  end if;
  select * into k from public.kelas where id = new.kelas_id;
  select * into pr from public.periode where id = new.periode_id;
  select * into m from public.mapel where id = new.mapel_id;
  if m.jenjang_kode <> k.jenjang_kode then
    raise exception 'mapel_tidak_sesuai_jenjang' using errcode = '23514';
  end if;
  if pr.tahun_ajaran <> k.tahun_ajaran then
    raise exception 'periode_tidak_sesuai_kelas' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger pengajaran_validasi before insert or update on public.pengajaran
  for each row execute function app.validasi_pengajaran();

-- Ganti guru → salinan guru_id di jadwal ikut berubah (bentrok jadwal guru baru tetap dicek).
create function app.pengajaran_sinkron_jadwal()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.jadwal set guru_id = new.guru_id where pengajaran_id = new.id;
  return null;
end;
$$;
create trigger pengajaran_sinkron_jadwal after update of guru_id on public.pengajaran
  for each row when (new.guru_id <> old.guru_id) execute function app.pengajaran_sinkron_jadwal();

create function app.jadwal_isi()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  select periode_id, kelas_id, guru_id into new.periode_id, new.kelas_id, new.guru_id
  from public.pengajaran where id = new.pengajaran_id;
  return new;
end;
$$;
create trigger jadwal_isi before insert or update of pengajaran_id on public.jadwal
  for each row execute function app.jadwal_isi();

-- Aturan pengumpulan:
--   siswa : hanya teks; tidak boleh setelah dinilai; tenggat ditegakkan; waktu & status terlambat diisi server.
--   guru  : hanya nilai & komentar (≤ nilai_maks); dinilai_oleh/at diisi otomatis.
--   tanpa sesi (service_role): hanya status terlambat yang dihitung.
create function app.aturan_pengumpulan()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  t public.tugas;
  uid uuid := auth.uid();
begin
  if tg_op = 'UPDATE' and (new.tugas_id <> old.tugas_id or new.siswa_id <> old.siswa_id) then
    raise exception 'pengumpulan_tidak_bisa_dipindah' using errcode = '23514';
  end if;
  select * into t from public.tugas where id = new.tugas_id;

  if uid is null then
    new.terlambat := new.dikumpulkan_at > t.tenggat;
    return new;
  end if;

  if uid = new.siswa_id then
    if tg_op = 'UPDATE' then
      if old.nilai is not null then
        raise exception 'sudah_dinilai' using errcode = '23514';
      end if;
      if new.nilai is distinct from old.nilai or new.komentar is distinct from old.komentar
         or new.dinilai_oleh is distinct from old.dinilai_oleh or new.dinilai_at is distinct from old.dinilai_at then
        raise exception 'bukan_pengajar' using errcode = '42501';
      end if;
    else
      new.nilai := null;
      new.komentar := null;
      new.dinilai_oleh := null;
      new.dinilai_at := null;
    end if;
    if now() > t.tenggat and not t.terima_terlambat then
      raise exception 'tenggat_lewat' using errcode = '23514';
    end if;
    new.dikumpulkan_at := now();
    new.terlambat := now() > t.tenggat;
    return new;
  end if;

  if tg_op = 'UPDATE' and app.mengajar(t.pengajaran_id) then
    if new.teks is distinct from old.teks or new.dikumpulkan_at <> old.dikumpulkan_at then
      raise exception 'guru_hanya_menilai' using errcode = '42501';
    end if;
    new.terlambat := old.terlambat;
    if new.nilai > t.nilai_maks then
      raise exception 'nilai_melebihi_maks' using errcode = '23514';
    end if;
    if new.nilai is null then
      new.dinilai_oleh := null;
      new.dinilai_at := null;
    elsif new.nilai is distinct from old.nilai or new.komentar is distinct from old.komentar then
      new.dinilai_oleh := uid;
      new.dinilai_at := now();
    else
      new.dinilai_oleh := old.dinilai_oleh;
      new.dinilai_at := old.dinilai_at;
    end if;
    return new;
  end if;

  -- Admin (atau pengguna lain yang lolos RLS) tidak mengubah pengumpulan.
  raise exception 'bukan_pengajar' using errcode = '42501';
end;
$$;
create trigger pengumpulan_aturan before insert or update on public.pengumpulan
  for each row execute function app.aturan_pengumpulan();

create function app.berkas_isi_path()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.mime := lower(new.mime);
  new.storage_path := case
    when new.materi_id is not null then 'materi/' || new.materi_id
    when new.tugas_id is not null then 'tugas/' || new.tugas_id
    else 'pengumpulan/' || new.pengumpulan_id
  end || '/' || new.id;
  return new;
end;
$$;
create trigger berkas_isi_path before insert on public.berkas
  for each row execute function app.berkas_isi_path();

create function app.berkas_kunci()
returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception 'berkas_tidak_bisa_diubah' using errcode = '23514';
end;
$$;
create trigger berkas_kunci before update on public.berkas
  for each row execute function app.berkas_kunci();

-- Audit: catat kolom yang berubah (tanpa teks jawaban siswa).
create function app.audit()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  diff jsonb;
begin
  select jsonb_object_agg(n.key, jsonb_build_object('lama', o.value, 'baru', n.value))
    into diff
  from jsonb_each(to_jsonb(new)) n
  join jsonb_each(to_jsonb(old)) o using (key)
  where n.value is distinct from o.value and n.key not in ('updated_at', 'teks');

  if diff is not null then
    insert into public.log_audit (pengguna_id, aksi, tabel, baris_id, data)
    values (auth.uid(), lower(tg_op), tg_table_name, to_jsonb(new) ->> 'id', diff);
  end if;
  return null;
end;
$$;
create trigger pengguna_audit after update on public.pengguna
  for each row execute function app.audit();
create trigger pengumpulan_audit after update of nilai, komentar on public.pengumpulan
  for each row execute function app.audit();
create trigger pendaftaran_audit after update of status on public.pendaftaran
  for each row execute function app.audit();

/* ================================================================== */
/* 6. View untuk FE (security_invoker: RLS tabel asal tetap berlaku)    */
/* ================================================================== */
create view public.pengumuman_feed with (security_invoker = true) as
select
  p.*,
  u.nama as penulis_nama,
  case
    when p.terbit_at > now() then 'terjadwal'
    when p.kedaluwarsa_at <= now() then 'kedaluwarsa'
    else 'aktif'
  end as status,
  exists (
    select 1 from public.pengumuman_dibaca d
    where d.pengumuman_id = p.id and d.pengguna_id = auth.uid()
  ) as sudah_dibaca
from public.pengumuman p
left join public.pengguna u on u.id = p.penulis_id
order by p.disematkan desc, p.terbit_at desc;

create view public.pengajaran_lengkap with (security_invoker = true) as
select
  p.id, p.periode_id, p.kelas_id, k.nama as kelas_nama, k.jenjang_kode,
  p.mapel_id, m.nama as mapel_nama, p.guru_id, g.nama as guru_nama
from public.pengajaran p
join public.kelas k on k.id = p.kelas_id
join public.mapel m on m.id = p.mapel_id
left join public.pengguna g on g.id = p.guru_id;

create view public.jadwal_lengkap with (security_invoker = true) as
select
  j.id, j.pengajaran_id, j.periode_id, j.kelas_id, k.nama as kelas_nama,
  m.nama as mapel_nama, j.guru_id, g.nama as guru_nama,
  j.hari, j.jam_mulai, j.jam_selesai, j.ruang
from public.jadwal j
join public.pengajaran p on p.id = j.pengajaran_id
join public.kelas k on k.id = j.kelas_id
join public.mapel m on m.id = p.mapel_id
left join public.pengguna g on g.id = j.guru_id
order by j.hari, j.jam_mulai;

create view public.tugas_siswa with (security_invoker = true) as
select
  t.*,
  p.kelas_id, m.nama as mapel_nama,
  s.id as pengumpulan_id, s.dikumpulkan_at, s.nilai, s.komentar,
  case
    when s.nilai is not null then 'dinilai'
    when s.id is not null and s.terlambat then 'terlambat'
    when s.id is not null then 'dikumpulkan'
    else 'belum'
  end as status
from public.tugas t
join public.pengajaran p on p.id = t.pengajaran_id
join public.mapel m on m.id = p.mapel_id
join public.anggota_kelas a on a.kelas_id = p.kelas_id and a.siswa_id = auth.uid()
left join public.pengumpulan s on s.tugas_id = t.id and s.siswa_id = auth.uid();

create view public.pengumpulan_lengkap with (security_invoker = true) as
select
  s.*, u.nama as siswa_nama, sw.nis, t.judul as tugas_judul, t.tenggat, t.nilai_maks
from public.pengumpulan s
join public.tugas t on t.id = s.tugas_id
left join public.pengguna u on u.id = s.siswa_id
left join public.siswa sw on sw.pengguna_id = s.siswa_id;

/* ================================================================== */
/* 7. RPC                                                              */
/* ================================================================== */
-- Profil pengguna yang login + kelas & periode aktif. FE: sb.rpc('profil_saya').single()
create function public.profil_saya()
returns table (
  id uuid, nama text, peran text, nis text,
  kelas_id bigint, kelas_nama text, jenjang_kode text,
  periode_id bigint, tahun_ajaran text, semester smallint
)
language sql stable security invoker set search_path = ''
as $$
  select u.id, u.nama, u.peran, s.nis,
         k.id, k.nama, k.jenjang_kode,
         pr.id, pr.tahun_ajaran::text, pr.semester
  from public.pengguna u
  left join public.periode pr on pr.aktif
  left join public.siswa s on s.pengguna_id = u.id
  left join public.anggota_kelas a on a.siswa_id = u.id and a.tahun_ajaran = pr.tahun_ajaran
  left join public.kelas k on k.id = a.kelas_id
  where u.id = auth.uid() and u.aktif
$$;

-- Dipanggil server setelah membuat auth.users. Satu transaksi: pengguna + siswa/guru (+ kelas, + pendaftaran).
create function public.buat_profil(
  p_id uuid,
  p_peran text,
  p_nama text,
  p_nis text default null,
  p_tanggal_lahir date default null,
  p_jenis_kelamin text default null,
  p_nip text default null,
  p_no_whatsapp text default null,
  p_kelas_id bigint default null,
  p_pendaftaran_id uuid default null
)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.pengguna (id, peran, nama) values (p_id, p_peran, btrim(p_nama));

  if p_peran = 'siswa' then
    insert into public.siswa (pengguna_id, nis, tanggal_lahir, jenis_kelamin, pendaftaran_id)
    values (p_id, p_nis, p_tanggal_lahir, p_jenis_kelamin, p_pendaftaran_id);
    if p_kelas_id is not null then
      insert into public.anggota_kelas (kelas_id, siswa_id) values (p_kelas_id, p_id);
    end if;
    if p_pendaftaran_id is not null then
      update public.pendaftaran set status = 'daftar_ulang' where id = p_pendaftaran_id;
    end if;
  elsif p_peran = 'guru' then
    insert into public.guru (pengguna_id, nip, no_whatsapp) values (p_id, p_nip, p_no_whatsapp);
  end if;
end;
$$;

/* ================================================================== */
/* 8. Hak akses + RLS                                                  */
/* ================================================================== */
alter table public.pengguna          enable row level security;
alter table public.siswa             enable row level security;
alter table public.guru              enable row level security;
alter table public.periode           enable row level security;
alter table public.kelas             enable row level security;
alter table public.anggota_kelas     enable row level security;
alter table public.mapel             enable row level security;
alter table public.pengajaran        enable row level security;
alter table public.jadwal            enable row level security;
alter table public.pengumuman        enable row level security;
alter table public.pengumuman_dibaca enable row level security;
alter table public.materi            enable row level security;
alter table public.tugas             enable row level security;
alter table public.pengumpulan       enable row level security;
alter table public.berkas            enable row level security;
alter table public.log_audit         enable row level security;

revoke all on
  public.pengguna, public.siswa, public.guru, public.periode, public.kelas, public.anggota_kelas,
  public.mapel, public.pengajaran, public.jadwal, public.pengumuman, public.pengumuman_dibaca,
  public.materi, public.tugas, public.pengumpulan, public.berkas, public.log_audit,
  public.pengumuman_feed, public.pengajaran_lengkap, public.jadwal_lengkap,
  public.tugas_siswa, public.pengumpulan_lengkap
from anon, authenticated;

-- Lapis pertama: hak tabel/kolom. Lapis kedua: policy di bawah.
grant select, update (nama, aktif)                     on public.pengguna to authenticated;
grant select, update (nis, tanggal_lahir, jenis_kelamin) on public.siswa to authenticated;
grant select, update (nip, no_whatsapp)                on public.guru to authenticated;
grant select, insert, update, delete on
  public.periode, public.kelas, public.anggota_kelas, public.mapel, public.pengajaran, public.jadwal,
  public.pengumuman, public.materi, public.tugas
to authenticated;
grant select, insert, delete                           on public.pengumuman_dibaca to authenticated;
grant select, insert, update (teks, nilai, komentar)   on public.pengumpulan to authenticated;
grant select, insert (materi_id, tugas_id, pengumpulan_id, nama_asli, mime, ukuran, diunggah_oleh), delete
                                                       on public.berkas to authenticated;
grant select                                           on public.log_audit to authenticated;
grant select on
  public.pengumuman_feed, public.pengajaran_lengkap, public.jadwal_lengkap,
  public.tugas_siswa, public.pengumpulan_lengkap
to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Admin portal mengelola pendaftar (sebelumnya hanya lewat Dashboard).
grant select, update (status) on public.pendaftaran to authenticated;

grant usage on schema app to authenticated, service_role;
revoke execute on all functions in schema app from public, anon;
grant execute on function
  app.peran(), app.is_admin(), app.tahun_ajaran_aktif(), app.mengajar(bigint), app.di_kelas(bigint),
  app.guru_di_kelas(bigint), app.lihat_kelas(bigint), app.lihat_pengajaran(bigint),
  app.mengajar_tugas(bigint), app.di_jenjang(text), app.lihat_pengguna(uuid)
to authenticated, service_role;

revoke execute on function public.profil_saya() from public, anon;
grant execute on function public.profil_saya() to authenticated;
revoke execute on function public.buat_profil(uuid, text, text, text, date, text, text, text, bigint, uuid) from public, anon, authenticated;
grant execute on function public.buat_profil(uuid, text, text, text, date, text, text, text, bigint, uuid) to service_role;

-- service_role (server) — proyek Supabase baru tidak memberi hak ini otomatis.
grant select, insert, update, delete on
  public.pengguna, public.siswa, public.guru, public.periode, public.kelas, public.anggota_kelas,
  public.mapel, public.pengajaran, public.jadwal, public.pengumuman, public.pengumuman_dibaca,
  public.materi, public.tugas, public.pengumpulan, public.berkas, public.log_audit
to service_role;
grant select on
  public.pengumuman_feed, public.pengajaran_lengkap, public.jadwal_lengkap,
  public.tugas_siswa, public.pengumpulan_lengkap
to service_role;
grant usage, select on all sequences in schema public to service_role;

/* ---------- Identitas ---------- */
create policy "pengguna: lihat yang relevan" on public.pengguna
  for select to authenticated using (app.lihat_pengguna(id));
create policy "pengguna: admin ubah" on public.pengguna
  for update to authenticated using (app.is_admin()) with check (app.is_admin());

create policy "siswa: diri, pengajar, admin" on public.siswa
  for select to authenticated using (
    pengguna_id = (select auth.uid()) and app.peran() is not null
    or app.is_admin()
    or exists (select 1 from public.anggota_kelas a where a.siswa_id = siswa.pengguna_id and app.guru_di_kelas(a.kelas_id))
  );
create policy "siswa: admin ubah" on public.siswa
  for update to authenticated using (app.is_admin()) with check (app.is_admin());

create policy "guru: diri dan admin" on public.guru
  for select to authenticated using (pengguna_id = (select auth.uid()) and app.peran() is not null or app.is_admin());
create policy "guru: admin ubah" on public.guru
  for update to authenticated using (app.is_admin()) with check (app.is_admin());

/* ---------- Data master: semua pengguna aktif membaca, admin menulis ---------- */
create policy "periode: baca" on public.periode for select to authenticated using (app.peran() is not null);
create policy "periode: admin" on public.periode for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy "kelas: baca" on public.kelas for select to authenticated using (app.peran() is not null);
create policy "kelas: admin" on public.kelas for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy "mapel: baca" on public.mapel for select to authenticated using (app.peran() is not null);
create policy "mapel: admin" on public.mapel for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy "pengajaran: baca" on public.pengajaran for select to authenticated using (app.peran() is not null);
create policy "pengajaran: admin" on public.pengajaran for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy "jadwal: baca" on public.jadwal for select to authenticated using (app.peran() is not null);
create policy "jadwal: admin" on public.jadwal for all to authenticated using (app.is_admin()) with check (app.is_admin());

create policy "anggota_kelas: baca" on public.anggota_kelas
  for select to authenticated using (app.lihat_kelas(kelas_id));
create policy "anggota_kelas: admin" on public.anggota_kelas
  for all to authenticated using (app.is_admin()) with check (app.is_admin());

/* ---------- Pengumuman ---------- */
create policy "pengumuman: baca sesuai sasaran" on public.pengumuman
  for select to authenticated using (
    app.is_admin()
    or (penulis_id = (select auth.uid()) and app.peran() is not null)
    or (
      app.peran() is not null
      and terbit_at <= now()
      and (kedaluwarsa_at is null or kedaluwarsa_at > now())
      and (
        sasaran = 'semua'
        or (sasaran = 'peran' and sasaran_peran = app.peran())
        or (sasaran = 'jenjang' and app.di_jenjang(sasaran_jenjang))
        or (sasaran = 'kelas' and app.lihat_kelas(sasaran_kelas_id))
      )
    )
  );
-- Admin: semua sasaran. Guru: hanya ke kelas yang diajar/diwalikan.
create policy "pengumuman: tulis" on public.pengumuman
  for insert to authenticated with check (
    penulis_id = (select auth.uid())
    and (app.is_admin() or (sasaran = 'kelas' and app.guru_di_kelas(sasaran_kelas_id)))
  );
create policy "pengumuman: ubah milik sendiri" on public.pengumuman
  for update to authenticated
  using (app.is_admin() or (penulis_id = (select auth.uid()) and app.peran() = 'guru'))
  with check (
    penulis_id = (select auth.uid()) or app.is_admin()
  ) ;
create policy "pengumuman: hapus milik sendiri" on public.pengumuman
  for delete to authenticated
  using (app.is_admin() or (penulis_id = (select auth.uid()) and app.peran() = 'guru'));

-- Kunci sasaran guru saat update (policy WITH CHECK tidak bisa membandingkan nilai lama).
create function app.pengumuman_cek_guru()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is not null and not app.is_admin()
     and not (new.sasaran = 'kelas' and app.guru_di_kelas(new.sasaran_kelas_id)) then
    raise exception 'sasaran_tidak_diizinkan' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.penulis_id <> old.penulis_id then
    raise exception 'penulis_tidak_bisa_diubah' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger pengumuman_cek_guru before update on public.pengumuman
  for each row execute function app.pengumuman_cek_guru();

create policy "pengumuman_dibaca: milik sendiri" on public.pengumuman_dibaca
  for select to authenticated using (pengguna_id = (select auth.uid()) or app.is_admin());
create policy "pengumuman_dibaca: tandai" on public.pengumuman_dibaca
  for insert to authenticated with check (
    pengguna_id = (select auth.uid())
    and exists (select 1 from public.pengumuman p where p.id = pengumuman_id) -- RLS pengumuman ikut berlaku
  );
create policy "pengumuman_dibaca: hapus tanda" on public.pengumuman_dibaca
  for delete to authenticated using (pengguna_id = (select auth.uid()));

/* ---------- Materi & tugas ---------- */
create policy "materi: baca" on public.materi
  for select to authenticated using (
    app.is_admin() or app.mengajar(pengajaran_id)
    or (terbit_at <= now() and app.lihat_pengajaran(pengajaran_id))
  );
create policy "materi: pengajar" on public.materi
  for all to authenticated
  using (app.is_admin() or app.mengajar(pengajaran_id))
  with check (app.is_admin() or app.mengajar(pengajaran_id));

create policy "tugas: baca" on public.tugas
  for select to authenticated using (
    app.is_admin() or app.mengajar(pengajaran_id)
    or (terbit_at <= now() and app.lihat_pengajaran(pengajaran_id))
  );
create policy "tugas: pengajar" on public.tugas
  for all to authenticated
  using (app.is_admin() or app.mengajar(pengajaran_id))
  with check (app.is_admin() or app.mengajar(pengajaran_id));

/* ---------- Pengumpulan ---------- */
create policy "pengumpulan: baca" on public.pengumpulan
  for select to authenticated using (
    (siswa_id = (select auth.uid()) and app.peran() = 'siswa')
    or app.mengajar_tugas(tugas_id)
    or app.is_admin()
  );
create policy "pengumpulan: siswa kumpulkan" on public.pengumpulan
  for insert to authenticated with check (
    siswa_id = (select auth.uid())
    and app.peran() = 'siswa'
    and exists (select 1 from public.tugas t where t.id = tugas_id) -- RLS tugas: terbit & kelasnya sendiri
  );
create policy "pengumpulan: siswa ubah / guru menilai" on public.pengumpulan
  for update to authenticated
  using ((siswa_id = (select auth.uid()) and app.peran() = 'siswa') or app.mengajar_tugas(tugas_id))
  with check ((siswa_id = (select auth.uid()) and app.peran() = 'siswa') or app.mengajar_tugas(tugas_id));

/* ---------- Berkas: hak mengikuti pemiliknya ---------- */
create policy "berkas: baca bila pemilik terlihat" on public.berkas
  for select to authenticated using (
    (materi_id is not null and exists (select 1 from public.materi m where m.id = materi_id))
    or (tugas_id is not null and exists (select 1 from public.tugas t where t.id = tugas_id))
    or (pengumpulan_id is not null and exists (select 1 from public.pengumpulan p where p.id = pengumpulan_id))
  );
create policy "berkas: unggah" on public.berkas
  for insert to authenticated with check (
    diunggah_oleh = (select auth.uid())
    and (
      (materi_id is not null and exists (
        select 1 from public.materi m where m.id = materi_id and (app.mengajar(m.pengajaran_id) or app.is_admin())))
      or (tugas_id is not null and exists (
        select 1 from public.tugas t where t.id = tugas_id and (app.mengajar(t.pengajaran_id) or app.is_admin())))
      or (pengumpulan_id is not null and exists (
        select 1 from public.pengumpulan p where p.id = pengumpulan_id and p.siswa_id = (select auth.uid()) and p.nilai is null))
    )
  );
create policy "berkas: hapus" on public.berkas
  for delete to authenticated using (
    app.is_admin()
    or (diunggah_oleh = (select auth.uid()) and app.peran() is not null and (
      pengumpulan_id is null
      or exists (select 1 from public.pengumpulan p where p.id = pengumpulan_id and p.nilai is null)
    ))
  );

/* ---------- Audit & pendaftaran ---------- */
create policy "log_audit: admin" on public.log_audit
  for select to authenticated using (app.is_admin());

create policy "pendaftaran: admin baca" on public.pendaftaran
  for select to authenticated using (app.is_admin());
create policy "pendaftaran: admin ubah status" on public.pendaftaran
  for update to authenticated using (app.is_admin()) with check (app.is_admin());

/* ================================================================== */
/* 9. Storage: bucket private `berkas`                                 */
/* ================================================================== */
-- Objek boleh diunggah hanya ke path yang sudah didaftarkan di public.berkas oleh pengunggah yang sama,
-- dan dibaca/dihapus mengikuti hak baris berkas-nya. Tanpa policy UPDATE → tidak bisa menimpa (upsert).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'berkas', 'berkas', false, 26214400,
  array[
    'application/pdf', 'text/plain', 'image/png', 'image/jpeg', 'image/webp', 'image/gif',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/zip', 'video/mp4', 'audio/mpeg'
  ]
)
on conflict (id) do nothing;

create policy "berkas portal: baca" on storage.objects
  for select to authenticated using (
    bucket_id = 'berkas'
    and exists (select 1 from public.berkas b where b.storage_path = name)
  );
create policy "berkas portal: unggah" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'berkas'
    and exists (select 1 from public.berkas b where b.storage_path = name and b.diunggah_oleh = (select auth.uid()))
  );
create policy "berkas portal: hapus" on storage.objects
  for delete to authenticated using (
    bucket_id = 'berkas'
    and exists (
      select 1 from public.berkas b
      where b.storage_path = name and (b.diunggah_oleh = (select auth.uid()) or app.is_admin())
    )
  );

/* ================================================================== */
/* 10. Seed: periode & mapel                                           */
/* ================================================================== */
insert into public.periode (tahun_ajaran, semester, mulai, selesai, aktif) values
  ('2026/2027', 1, '2026-07-13', '2026-12-18', true),
  ('2026/2027', 2, '2027-01-04', '2027-06-18', false);

insert into public.mapel (kode, nama, jenjang_kode) values
  ('sd-bind', 'Bahasa Indonesia', 'sd'),
  ('sd-bing', 'Bahasa Inggris', 'sd'),
  ('sd-mat', 'Matematika', 'sd'),
  ('sd-ipas', 'IPAS', 'sd'),
  ('sd-ai', 'Literasi AI', 'sd'),
  ('sd-pjok', 'PJOK', 'sd'),
  ('sd-seni', 'Seni Budaya', 'sd'),
  ('smp-bind', 'Bahasa Indonesia', 'smp'),
  ('smp-bing', 'Bahasa Inggris', 'smp'),
  ('smp-mat', 'Matematika', 'smp'),
  ('smp-ipa', 'IPA', 'smp'),
  ('smp-ips', 'IPS', 'smp'),
  ('smp-inf', 'Informatika & AI', 'smp'),
  ('smp-pjok', 'PJOK', 'smp'),
  ('sma-bind', 'Bahasa Indonesia', 'sma'),
  ('sma-bing', 'Bahasa Inggris', 'sma'),
  ('sma-mat', 'Matematika', 'sma'),
  ('sma-fis', 'Fisika', 'sma'),
  ('sma-kim', 'Kimia', 'sma'),
  ('sma-bio', 'Biologi', 'sma'),
  ('sma-eko', 'Ekonomi', 'sma'),
  ('sma-ai', 'AI & Data Science', 'sma'),
  ('sma-pjok', 'PJOK', 'sma');

commit;
