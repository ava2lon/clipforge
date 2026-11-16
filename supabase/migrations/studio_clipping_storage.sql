-- ClipForge <-> Ava2lon Studio source and generated artifact storage.
-- Both buckets are private. Upload paths are user/project scoped:
-- <auth.uid>/<project_id>/<file> and <auth.uid>/<project_id>/broll/<file>.
-- 50 MB is the configured per-object limit and must not exceed the project's
-- global Supabase upload limit.

alter table public.projects
  add column if not exists storage_path text;

alter table public.jobs
  add column if not exists worker_node_id text,
  add column if not exists artifact_path text;

create index if not exists jobs_worker_node_id_idx
  on public.jobs (worker_node_id)
  where worker_node_id is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'source-ingestion-buffers',
  'source-ingestion-buffers',
  false,
  50000000,
  array['video/mp4', 'video/quicktime', 'video/x-matroska', 'video/webm']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'generated-clips',
  'generated-clips',
  false,
  50000000,
  array['application/zip', 'video/mp4']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "ClipForge owners can upload source videos" on storage.objects;
drop policy if exists "ClipForge owners can read source videos" on storage.objects;
drop policy if exists "ClipForge owners can delete source videos" on storage.objects;
drop policy if exists "ClipForge source upload owner" on storage.objects;
drop policy if exists "ClipForge source read owner" on storage.objects;
drop policy if exists "ClipForge source delete owner" on storage.objects;

create policy "ClipForge source upload owner"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'source-ingestion-buffers'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);

create policy "ClipForge source read owner"
on storage.objects for select to authenticated
using (
  bucket_id = 'source-ingestion-buffers'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);

create policy "ClipForge source delete owner"
on storage.objects for delete to authenticated
using (
  bucket_id = 'source-ingestion-buffers'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);

drop policy if exists "ClipForge owners can read generated clips" on storage.objects;
drop policy if exists "ClipForge owners can upload generated clips" on storage.objects;
drop policy if exists "ClipForge owners can update generated clips" on storage.objects;
drop policy if exists "ClipForge generated insert owner" on storage.objects;
drop policy if exists "ClipForge generated read owner" on storage.objects;
drop policy if exists "ClipForge generated update owner" on storage.objects;

create policy "ClipForge generated insert owner"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'generated-clips'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);

create policy "ClipForge generated read owner"
on storage.objects for select to authenticated
using (
  bucket_id = 'generated-clips'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);

create policy "ClipForge generated update owner"
on storage.objects for update to authenticated
using (
  bucket_id = 'generated-clips'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
)
with check (
  bucket_id = 'generated-clips'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);
