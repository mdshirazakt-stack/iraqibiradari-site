-- ─────────────────────────────────────────────────────────────────────────────
-- Matrimony candidate photos — run once in the Supabase SQL Editor
-- Project: dcslkrgocuxcogvmvfkr  (iraqibiradari.com)
--
-- * Photos live in a PRIVATE storage bucket (not publicly addressable).
--   The site shows them through short-lived signed links, only to signed-in
--   members. The public landing-page preview never includes photos.
-- * Each member can add / replace / remove photos only inside their own
--   folder  <user_id>/...   The site admin can remove any photo.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.matrimony_profiles
  add column if not exists photo_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('matrimony-photos', 'matrimony-photos', false, 3145728,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = 3145728,
      allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- Members: upload into own folder
drop policy if exists "matrimony_photos_insert_own" on storage.objects;
create policy "matrimony_photos_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'matrimony-photos'
              and (storage.foldername(name))[1] = auth.uid()::text);

-- Members: replace / delete own files
drop policy if exists "matrimony_photos_update_own" on storage.objects;
create policy "matrimony_photos_update_own" on storage.objects
  for update to authenticated
  using (bucket_id = 'matrimony-photos'
         and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "matrimony_photos_delete_own" on storage.objects;
create policy "matrimony_photos_delete_own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'matrimony-photos'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or (auth.jwt() ->> 'email') = 'mdshiraz.ib@outlook.com'));

-- Any signed-in user can view (needed to create signed links for browsing)
drop policy if exists "matrimony_photos_read_signed_in" on storage.objects;
create policy "matrimony_photos_read_signed_in" on storage.objects
  for select to authenticated
  using (bucket_id = 'matrimony-photos');
