-- JIAIS: jenjang, biaya, pendaftaran
--
-- Akses:
--   - jenjang & biaya : publik boleh membaca (anon/authenticated), tidak boleh menulis.
--   - pendaftaran     : berisi data pribadi anak & orang tua. Tidak ada akses untuk
--                       anon/authenticated sama sekali. Insert hanya lewat server
--                       (POST /api/daftar) memakai service_role / secret key.
--                       Admin membaca lewat Supabase Dashboard.

begin;

/* ------------------------------------------------------------------ */
/* Domain: tahun ajaran "2027/2028" (tahun kedua = tahun pertama + 1)  */
/* ------------------------------------------------------------------ */
create domain public.tahun_ajaran as text
  check (
    case
      when value ~ '^[0-9]{4}/[0-9]{4}$'
        then right(value, 4)::int = left(value, 4)::int + 1
      else false
    end
  );

/* ------------------------------------------------------------------ */
/* 1. jenjang — tabel referensi, tepat 3 baris                         */
/* ------------------------------------------------------------------ */
create table public.jenjang (
  kode       text primary key check (kode in ('sd', 'smp', 'sma')),
  nama       text not null,
  kelas_min  smallint not null,
  kelas_max  smallint not null,
  usia_min   smallint check (usia_min between 3 and 20), -- usia minimal per 1 Juli tahun ajaran
  urutan     smallint not null unique,
  check (kelas_min between 1 and 12 and kelas_max between kelas_min and 12)
);

comment on table public.jenjang is 'Jenjang sekolah JIAIS (SD, SMP, SMA).';
comment on column public.jenjang.usia_min is 'Usia minimal calon siswa kelas awal per 1 Juli tahun ajaran; null = tidak ada syarat usia.';

/* ------------------------------------------------------------------ */
/* 2. biaya — komponen biaya per jenjang per tahun ajaran              */
/* ------------------------------------------------------------------ */
create table public.biaya (
  id            bigint generated always as identity primary key,
  jenjang_kode  text not null references public.jenjang (kode) on update cascade on delete restrict,
  tahun_ajaran  public.tahun_ajaran not null,
  komponen      text not null check (komponen in ('uang_pangkal', 'spp', 'seragam', 'admin')),
  nominal       bigint not null check (nominal >= 0), -- rupiah, tanpa desimal
  frekuensi     text not null check (frekuensi in ('sekali', 'bulanan')),
  keterangan    text,
  unique (jenjang_kode, komponen, tahun_ajaran),
  -- SPP selalu bulanan; komponen lain selalu sekali bayar.
  check ((komponen = 'spp') = (frekuensi = 'bulanan'))
);

comment on table public.biaya is 'Komponen biaya per jenjang per tahun ajaran. Nominal dalam rupiah.';
comment on column public.biaya.komponen is 'admin = biaya pendaftaran (termasuk tes masuk, tidak dapat dikembalikan).';

/* ------------------------------------------------------------------ */
/* 3. pendaftaran                                                      */
/* ------------------------------------------------------------------ */
create table public.pendaftaran (
  id               uuid primary key default gen_random_uuid(),
  tahun_ajaran     public.tahun_ajaran not null,
  gelombang        smallint not null check (gelombang between 1 and 3),
  jenjang_kode     text not null references public.jenjang (kode) on update cascade on delete restrict,
  kelas_tujuan     smallint not null,
  jenis            text not null check (jenis in ('baru', 'pindahan')),

  nama_siswa       text not null check (char_length(btrim(nama_siswa)) between 2 and 100),
  tanggal_lahir    date not null,
  jenis_kelamin    text not null check (jenis_kelamin in ('L', 'P')),
  sekolah_asal     text check (char_length(sekolah_asal) <= 150),

  nama_wali        text not null check (char_length(btrim(nama_wali)) between 2 and 100),
  hubungan_wali    text not null check (hubungan_wali in ('ayah', 'ibu', 'wali')),
  no_whatsapp      text not null check (no_whatsapp ~ '^62[0-9]{8,13}$'),
  email            text check (char_length(email) <= 254 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),

  ajukan_beasiswa  text not null default 'tidak' check (ajukan_beasiswa in ('tidak', 'prestasi', 'kebutuhan')),
  catatan          text check (char_length(catatan) <= 1000),

  status           text not null default 'baru' check (
                     status in ('baru', 'dokumen_lengkap', 'tes_dijadwalkan', 'diterima', 'ditolak', 'daftar_ulang', 'batal')
                   ),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

comment on table public.pendaftaran is 'Pendaftaran calon siswa. Data pribadi: hanya server (service_role) dan admin.';

-- Daftar kerja admin: pendaftar terbaru per status / per jenjang.
create index pendaftaran_status_created_idx on public.pendaftaran (status, created_at desc);
create index pendaftaran_jenjang_tahun_idx on public.pendaftaran (jenjang_kode, tahun_ajaran);

-- Cegah pendaftaran ganda (klik dua kali, kirim ulang) untuk anak yang sama di tahun yang sama.
-- Pendaftaran yang dibatalkan tidak dihitung, sehingga bisa mendaftar ulang.
create unique index pendaftaran_unik_siswa_idx
  on public.pendaftaran (tahun_ajaran, lower(btrim(nama_siswa)), tanggal_lahir)
  where status <> 'batal';

/* ------------------------------------------------------------------ */
/* Validasi lintas tabel (tidak bisa ditulis sebagai CHECK biasa)      */
/* ------------------------------------------------------------------ */
create function public.validasi_pendaftaran()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  j public.jenjang;
  batas_usia date;
begin
  select * into j from public.jenjang where kode = new.jenjang_kode;
  if not found then
    raise exception 'jenjang_tidak_dikenal' using errcode = '23503';
  end if;

  if new.kelas_tujuan not between j.kelas_min and j.kelas_max then
    raise exception 'kelas_tidak_sesuai_jenjang' using errcode = '23514';
  end if;

  -- Siswa baru masuk kelas awal (1, 7, 10); kelas lain hanya untuk pindahan.
  if new.jenis = 'baru' and new.kelas_tujuan <> j.kelas_min then
    raise exception 'siswa_baru_harus_kelas_awal' using errcode = '23514';
  end if;

  if new.jenis = 'pindahan' and coalesce(btrim(new.sekolah_asal), '') = '' then
    raise exception 'sekolah_asal_wajib_untuk_pindahan' using errcode = '23514';
  end if;

  -- Beasiswa hanya untuk SMP dan SMA.
  if new.ajukan_beasiswa <> 'tidak' and new.jenjang_kode = 'sd' then
    raise exception 'beasiswa_tidak_tersedia_untuk_sd' using errcode = '23514';
  end if;

  if new.tanggal_lahir >= current_date or new.tanggal_lahir < date '1990-01-01' then
    raise exception 'tanggal_lahir_tidak_valid' using errcode = '23514';
  end if;

  -- Usia minimal dihitung per 1 Juli tahun pertama tahun ajaran (FAQ no. 3).
  if j.usia_min is not null and new.jenis = 'baru' then
    batas_usia := make_date(left(new.tahun_ajaran::text, 4)::int, 7, 1);
    if new.tanggal_lahir + make_interval(years => j.usia_min) > batas_usia then
      raise exception 'usia_belum_cukup' using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

create trigger pendaftaran_validasi
  before insert or update of jenjang_kode, kelas_tujuan, jenis, sekolah_asal, ajukan_beasiswa, tanggal_lahir, tahun_ajaran
  on public.pendaftaran
  for each row execute function public.validasi_pendaftaran();

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger pendaftaran_updated_at
  before update on public.pendaftaran
  for each row execute function public.set_updated_at();

/* ------------------------------------------------------------------ */
/* Hak akses + Row Level Security                                     */
/* ------------------------------------------------------------------ */
alter table public.jenjang enable row level security;
alter table public.biaya enable row level security;
alter table public.pendaftaran enable row level security;

-- Supabase memberi anon/authenticated hak penuh pada tabel baru di schema public.
-- Cabut dulu, lalu berikan hanya yang diperlukan (lapis kedua selain RLS).
revoke all on public.jenjang, public.biaya, public.pendaftaran from anon, authenticated;
grant select on public.jenjang, public.biaya to anon, authenticated;

create policy "jenjang dapat dibaca publik" on public.jenjang
  for select to anon, authenticated using (true);

create policy "biaya dapat dibaca publik" on public.biaya
  for select to anon, authenticated using (true);

-- pendaftaran: sengaja TANPA policy → anon/authenticated tidak bisa apa-apa.
-- service_role (server) melewati RLS.

revoke execute on function public.validasi_pendaftaran(), public.set_updated_at() from public, anon, authenticated;

/* ------------------------------------------------------------------ */
/* Seed (sumber: FAQ.md)                                               */
/* ------------------------------------------------------------------ */
insert into public.jenjang (kode, nama, kelas_min, kelas_max, usia_min, urutan) values
  ('sd',  'Sekolah Dasar',            1,  6,  6,    1),
  ('smp', 'Sekolah Menengah Pertama', 7,  9,  null, 2),
  ('sma', 'Sekolah Menengah Atas',    10, 12, null, 3);

insert into public.biaya (jenjang_kode, tahun_ajaran, komponen, nominal, frekuensi, keterangan)
select j.kode, '2027/2028', k.komponen,
       case k.komponen
         when 'uang_pangkal' then case j.kode when 'sd' then 25000000 when 'smp' then 30000000 else 35000000 end
         when 'spp'          then case j.kode when 'sd' then 3500000  when 'smp' then 4250000  else 5000000  end
         when 'seragam'      then 1800000
         when 'admin'        then 750000
       end,
       case k.komponen when 'spp' then 'bulanan' else 'sekali' end,
       k.keterangan
from public.jenjang j
cross join (values
  ('uang_pangkal', 'Bisa dicicil hingga 3 kali tanpa biaya tambahan. Potongan 10% untuk Gelombang 1.'),
  ('spp',          'Termasuk modul digital, platform belajar, dan satu ekstrakurikuler.'),
  ('seragam',      '2 set seragam utama, 2 polo, 1 set olahraga.'),
  ('admin',        'Biaya pendaftaran, termasuk tes masuk. Tidak dapat dikembalikan.')
) as k (komponen, keterangan);

commit;
