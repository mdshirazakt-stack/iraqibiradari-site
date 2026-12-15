-- Image uploads from the admin page (cover images, portrait photos, org logos,
-- images inside stories). Run once in the Supabase SQL editor.
-- Anyone can view the images; only active admins can add, replace or delete them.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-images', 'site-images', true, 10485760,
        array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update
  set public = true, file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif'];

drop policy if exists "site_images_admin_insert" on storage.objects;
create policy "site_images_admin_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'site-images' and public.is_platform_admin());

drop policy if exists "site_images_admin_update" on storage.objects;
create policy "site_images_admin_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'site-images' and public.is_platform_admin());

drop policy if exists "site_images_admin_delete" on storage.objects;
create policy "site_images_admin_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'site-images' and public.is_platform_admin());
