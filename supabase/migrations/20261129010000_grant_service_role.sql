-- Proyek Supabase baru tidak lagi otomatis memberi hak tabel di schema public
-- ke service_role (Data API). Tanpa ini server (POST /api/daftar) mendapat
-- 42501 "permission denied". Hak anon/authenticated tidak diubah.

grant usage on schema public to service_role;
grant select, insert, update, delete on public.jenjang, public.biaya, public.pendaftaran to service_role;
grant usage, select on all sequences in schema public to service_role;
