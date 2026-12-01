-- Private, account-scoped Brand Kit logo assets.
-- Only raster formats are accepted; SVG and arbitrary remote URLs are excluded.
-- Object path: <auth.uid()>/brand-kit/<uuid>.<png|jpg|webp>

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'brand-assets',
  'brand-assets',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "ClipForge brand assets owner read" on storage.objects;
drop policy if exists "ClipForge brand assets owner insert" on storage.objects;
drop policy if exists "ClipForge brand assets owner update" on storage.objects;
drop policy if exists "ClipForge brand assets owner delete" on storage.objects;

create policy "ClipForge brand assets owner read"
on storage.objects for select to authenticated
using (
  bucket_id = 'brand-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] = 'brand-kit'
);

create policy "ClipForge brand assets owner insert"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'brand-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] = 'brand-kit'
  and name ~ '^[0-9a-f-]{36}/brand-kit/[0-9a-f-]{36}[.](png|jpg|webp)$'
);

create policy "ClipForge brand assets owner update"
on storage.objects for update to authenticated
using (
  bucket_id = 'brand-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] = 'brand-kit'
)
with check (
  bucket_id = 'brand-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] = 'brand-kit'
  and name ~ '^[0-9a-f-]{36}/brand-kit/[0-9a-f-]{36}[.](png|jpg|webp)$'
);

create policy "ClipForge brand assets owner delete"
on storage.objects for delete to authenticated
using (
  bucket_id = 'brand-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] = 'brand-kit'
);
