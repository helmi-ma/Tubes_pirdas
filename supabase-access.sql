-- Run this in the Supabase SQL Editor.
-- Enable email sign-ups and turn OFF Confirm email in Supabase Auth settings.

alter table public.tong_sampah enable row level security;
alter table public.tong_sampah
  add column if not exists petugas text not null default 'Belum ditentukan';
alter table public.tong_sampah
  add column if not exists jarak_cm numeric,
  add column if not exists tinggi_tong_cm numeric;

revoke all privileges on table public.tong_sampah from anon, authenticated, public;
grant usage on schema public to authenticated;
grant select on table public.tong_sampah to authenticated;
grant insert, delete on table public.tong_sampah to authenticated;
grant update (persentase, status_penuh, last_update, jarak_cm, tinggi_tong_cm)
  on table public.tong_sampah
  to authenticated;
grant update (petugas)
  on table public.tong_sampah
  to authenticated;

drop policy if exists "smarttrash_authenticated_select" on public.tong_sampah;
drop policy if exists "smarttrash_authenticated_update" on public.tong_sampah;
drop policy if exists "smarttrash_gmail_authenticated_select" on public.tong_sampah;
drop policy if exists "smarttrash_gmail_authenticated_update" on public.tong_sampah;
drop policy if exists "smarttrash_gmail_authenticated_insert" on public.tong_sampah;
drop policy if exists "smarttrash_gmail_authenticated_delete" on public.tong_sampah;

create policy "smarttrash_gmail_authenticated_select"
  on public.tong_sampah
  for select
  to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) like '%@gmail.com');

create policy "smarttrash_gmail_authenticated_update"
  on public.tong_sampah
  for update
  to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) like '%@gmail.com')
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) like '%@gmail.com');

create policy "smarttrash_gmail_authenticated_insert"
  on public.tong_sampah
  for insert
  to authenticated
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) like '%@gmail.com');

create policy "smarttrash_gmail_authenticated_delete"
  on public.tong_sampah
  for delete
  to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) like '%@gmail.com');

alter table public.petugas enable row level security;
alter table public.petugas
  add column if not exists foto_url text;

grant select on table public.petugas to authenticated;
grant insert on table public.petugas to authenticated;
grant update (on_duty, nama, no_hp, shift, foto_url)
  on table public.petugas
  to authenticated;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
) values (
  'petugas-avatars',
  'petugas-avatars',
  true,
  5242880,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "smarttrash_petugas_avatars_public_read"
  on storage.objects;
drop policy if exists "smarttrash_petugas_avatars_insert"
  on storage.objects;
drop policy if exists "smarttrash_petugas_avatars_update"
  on storage.objects;

create policy "smarttrash_petugas_avatars_public_read"
  on storage.objects
  for select
  to public
  using (bucket_id = 'petugas-avatars');

create policy "smarttrash_petugas_avatars_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'petugas-avatars'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and lower(coalesce(auth.jwt() ->> 'email', '')) like '%@gmail.com'
  );

create policy "smarttrash_petugas_avatars_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'petugas-avatars'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and lower(coalesce(auth.jwt() ->> 'email', '')) like '%@gmail.com'
  )
  with check (
    bucket_id = 'petugas-avatars'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and lower(coalesce(auth.jwt() ->> 'email', '')) like '%@gmail.com'
  );

drop policy if exists "smarttrash_petugas_gmail_select" on public.petugas;
drop policy if exists "smarttrash_petugas_gmail_insert" on public.petugas;
drop policy if exists "smarttrash_petugas_gmail_update" on public.petugas;

create policy "smarttrash_petugas_gmail_select"
  on public.petugas
  for select
  to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) like '%@gmail.com');

create policy "smarttrash_petugas_gmail_insert"
  on public.petugas
  for insert
  to authenticated
  with check (
    lower(coalesce(auth.jwt() ->> 'email', '')) like '%@gmail.com'
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

create policy "smarttrash_petugas_gmail_update"
  on public.petugas
  for update
  to authenticated
  using (
    lower(coalesce(auth.jwt() ->> 'email', '')) like '%@gmail.com'
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
  with check (
    lower(coalesce(auth.jwt() ->> 'email', '')) like '%@gmail.com'
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

create or replace function public.create_petugas_for_new_gmail()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  user_email text := lower(trim(new.email));
  profile_name text;
  profile_phone text;
  profile_shift text;
  default_shift text := 'Shift 1 - Pagi (07.00 - 15.00)';
  profile_id text;
begin
  if user_email !~ '@gmail[.]com$' then
    return new;
  end if;

  if exists (
    select 1
    from public.petugas
    where lower(email) = user_email
  ) then
    return new;
  end if;

  profile_name := nullif(trim(new.raw_user_meta_data ->> 'full_name'), '');
  if profile_name is null then
    profile_name := split_part(user_email, '@', 1);
  end if;
  profile_phone := nullif(trim(new.raw_user_meta_data ->> 'no_hp'), '');
  if profile_phone is null then
    profile_phone := '-';
  end if;
  profile_shift := nullif(trim(new.raw_user_meta_data ->> 'shift'), '');
  if profile_shift is null then
    profile_shift := default_shift;
  end if;
  profile_id := 'CS-' || floor(100 + random() * 900)::int::text;

  while exists (
    select 1
    from public.petugas
    where id = profile_id
  ) loop
    profile_id := 'CS-' || floor(100 + random() * 900)::int::text;
  end loop;

  insert into public.petugas (
    id,
    email,
    nama,
    jabatan,
    no_hp,
    shift,
    on_duty
  ) values (
    profile_id,
    user_email,
    profile_name,
    'Petugas Lapangan',
    profile_phone,
    profile_shift,
    true
  );

  return new;
end;
$$;

drop trigger if exists create_petugas_for_new_gmail on auth.users;
create trigger create_petugas_for_new_gmail
  after insert on auth.users
  for each row
  execute function public.create_petugas_for_new_gmail();

do $$
begin
  if not exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    raise exception 'Publication supabase_realtime tidak ditemukan.';
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'petugas'
  ) then
    execute 'alter publication supabase_realtime add table public.petugas';
  end if;
end
$$;

notify pgrst, 'reload schema';
