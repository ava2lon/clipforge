-- Durable metadata and artifact pointers for Studio editor versions.
-- Video files are stored privately in generated-clips; rows are scoped to the owning user.

create table if not exists public.studio_clip_edits (
  job_id uuid not null references public.jobs(id) on delete cascade,
  edit_id text not null check (edit_id ~ '^[a-f0-9]{32}$'),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  clip_name text not null check (clip_name ~ '^clip-[0-9]{2}\.mp4$'),
  settings jsonb not null default '{}'::jsonb,
  state text not null check (state in ('SAVED', 'QUEUED', 'RUNNING', 'COMPLETED', 'FAILED')),
  failure_reason text,
  artifact_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (job_id, edit_id)
);

create index if not exists studio_clip_edits_user_updated_idx
  on public.studio_clip_edits (user_id, updated_at desc);

alter table public.studio_clip_edits enable row level security;
grant select, insert, update, delete on public.studio_clip_edits to authenticated;

drop policy if exists "ClipForge owners manage their studio edits" on public.studio_clip_edits;
create policy "ClipForge owners manage their studio edits"
on public.studio_clip_edits
for all
to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.projects p
    where p.id = project_id and p.user_id = (select auth.uid())
  )
);

-- Keep the existing private bucket and its owner-folder policies, but permit MP4 exports.
update storage.buckets
set allowed_mime_types = array['application/zip', 'video/mp4']
where id = 'generated-clips';
