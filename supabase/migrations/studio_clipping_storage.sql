-- ClipForge <-> Ava2lon Studio source upload integration.
-- Safe to run more than once. The 50 MiB cap matches Supabase Free's
-- global upload ceiling; raise this bucket limit only after raising the
-- project's global limit on a plan that supports larger files.

alter table public.projects
  add column if not exists storage_path text;

alter table public.jobs
  add column if not exists worker_node_id text;

create index if not exists jobs_worker_node_id_idx
  on public.jobs (worker_node_id)
  where worker_node_id is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'source-ingestion-buffers',
  'source-ingestion-buffers',
  false,
  52428800,
  array['video/mp4', 'video/quicktime', 'video/x-matroska', 'video/webm']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "ClipForge owners can upload source videos" on storage.objects;
create policy "ClipForge owners can upload source videos"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'source-ingestion-buffers'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "ClipForge owners can read source videos" on storage.objects;
create policy "ClipForge owners can read source videos"
on storage.objects for select to authenticated
using (
  bucket_id = 'source-ingestion-buffers'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "ClipForge owners can delete source videos" on storage.objects;
create policy "ClipForge owners can delete source videos"
on storage.objects for delete to authenticated
using (
  bucket_id = 'source-ingestion-buffers'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
