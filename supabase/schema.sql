-- ClipForge database snapshot.
-- This file describes the ClipForge-owned schema and Storage access model.
-- Production migration history must be reconciled with the Supabase CLI before
-- using this snapshot as an automated deployment migration.

create type public.plan as enum ('Free', 'Creator', 'Pro', 'Agency');
create type public.project_status as enum (
  'queued',
  'processing',
  'transcribing',
  'detecting_highlights',
  'rendering',
  'completed',
  'failed'
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  plan public.plan not null default 'Free',
  usage_quota_minutes integer not null default 30,
  used_minutes integer not null default 0,
  created_at timestamptz not null default now()
);


-- Auth user provisioning. The function is private and cannot be invoked by
-- anon/authenticated clients; only the auth service can execute it.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to supabase_auth_admin;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $
begin
  insert into public.profiles (id, email, plan, usage_quota_minutes, used_minutes)
  values (
    new.id,
    coalesce(new.email, new.id::text || '@users.invalid'),
    'Free',
    30,
    0
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$;

alter function private.handle_new_user() owner to postgres;
revoke all on function private.handle_new_user() from public, anon, authenticated;
grant execute on function private.handle_new_user() to supabase_auth_admin;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.handle_new_user();

create trigger on_auth_user_email_updated
after update of email on auth.users
for each row
when (old.email is distinct from new.email)
execute function private.handle_new_user();

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  team_id uuid references public.teams(id) on delete set null,
  title text not null,
  source_url text,
  storage_path text,
  status public.project_status not null default 'queued',
  duration integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.clips (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null,
  start_time numeric not null,
  end_time numeric not null,
  viral_score integer not null default 0,
  hook_score integer not null default 0,
  emotion_score integer not null default 0,
  retention_score integer not null default 0,
  subtitle_density integer not null default 0,
  video_url text,
  subtitle_url text,
  created_at timestamptz not null default now(),
  constraint clips_valid_range check (end_time > start_time)
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  status public.project_status not null default 'queued',
  progress integer not null default 0 check (progress between 0 and 100),
  stage text not null default 'Queued',
  error text,
  eta_seconds integer,
  worker_node_id text,
  artifact_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.studio_clip_edits (
  job_id uuid not null references public.jobs(id) on delete cascade,
  edit_id text not null check (edit_id ~ '^[a-f0-9]{32}$'),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  clip_name text not null check (clip_name ~ '^clip-[0-9]{2}\\.mp4$'),
  settings jsonb not null default '{}'::jsonb,
  state text not null check (state in ('SAVED', 'QUEUED', 'RUNNING', 'COMPLETED', 'FAILED')),
  failure_reason text,
  artifact_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (job_id, edit_id)
);

create index teams_owner_id_idx on public.teams (owner_id);
create index team_members_user_id_idx on public.team_members (user_id);
create index projects_team_id_idx on public.projects (team_id);
create index projects_user_created_idx on public.projects (user_id, created_at desc);
create index clips_project_created_idx on public.clips (project_id, created_at);
create index jobs_project_created_idx on public.jobs (project_id, created_at desc);
create index jobs_worker_node_id_idx on public.jobs (worker_node_id) where worker_node_id is not null;
create index studio_clip_edits_project_id_idx on public.studio_clip_edits (project_id);
create index studio_clip_edits_user_updated_idx on public.studio_clip_edits (user_id, updated_at desc);

alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.projects enable row level security;
alter table public.clips enable row level security;
alter table public.jobs enable row level security;
alter table public.studio_clip_edits enable row level security;

grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.teams to authenticated;
grant select, insert, update, delete on public.team_members to authenticated;
grant select, insert, update, delete on public.projects to authenticated;
grant select, insert, update, delete on public.clips to authenticated;
grant select, insert, update, delete on public.jobs to authenticated;
grant select, insert, update, delete on public.studio_clip_edits to authenticated;

-- Profile plan is deliberately read-only to clients; billing/trusted server
-- operations must manage plan changes outside the user session.
create policy "ClipForge profile owner read" on public.profiles
for select to authenticated
using (id = (select auth.uid()));

create policy "ClipForge team owners manage teams" on public.teams
for all to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

create policy "ClipForge team membership access" on public.team_members
for all to authenticated
using (
  user_id = (select auth.uid())
  or exists (
    select 1 from public.teams t
    where t.id = team_members.team_id
      and t.owner_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.teams t
    where t.id = team_members.team_id
      and t.owner_id = (select auth.uid())
  )
);

create policy "ClipForge project owner access" on public.projects
for all to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

create policy "ClipForge clip owner access" on public.clips
for all to authenticated
using (
  exists (
    select 1 from public.projects p
    where p.id = clips.project_id
      and p.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.projects p
    where p.id = clips.project_id
      and p.user_id = (select auth.uid())
  )
);

create policy "ClipForge job owner access" on public.jobs
for all to authenticated
using (
  exists (
    select 1 from public.projects p
    where p.id = jobs.project_id
      and p.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.projects p
    where p.id = jobs.project_id
      and p.user_id = (select auth.uid())
  )
);

create policy "ClipForge owners manage their studio edits"
on public.studio_clip_edits
for all to authenticated
using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.projects p
    where p.id = studio_clip_edits.project_id
      and p.user_id = (select auth.uid())
  )
  and exists (
    select 1 from public.jobs j
    where j.id = studio_clip_edits.job_id
      and j.project_id = studio_clip_edits.project_id
  )
)
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.projects p
    where p.id = studio_clip_edits.project_id
      and p.user_id = (select auth.uid())
  )
  and exists (
    select 1 from public.jobs j
    where j.id = studio_clip_edits.job_id
      and j.project_id = studio_clip_edits.project_id
  )
);

-- Private source and B-roll media. Object keys are
-- <auth.uid>/<project_id>/<filename> or <auth.uid>/<project_id>/broll/<filename>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'source-ingestion-buffers',
  'source-ingestion-buffers',
  false,
  50000000,
  array['video/mp4', 'video/quicktime', 'video/x-matroska', 'video/webm']
)
on conflict (id) do update
set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Private generated archives and edited MP4 artifacts.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('generated-clips', 'generated-clips', false, 50000000, array['application/zip', 'video/mp4'])
on conflict (id) do update
set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "ClipForge source upload owner" on storage.objects;
create policy "ClipForge source upload owner" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'source-ingestion-buffers'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);

drop policy if exists "ClipForge source read owner" on storage.objects;
create policy "ClipForge source read owner" on storage.objects
for select to authenticated
using (
  bucket_id = 'source-ingestion-buffers'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);

drop policy if exists "ClipForge generated insert owner" on storage.objects;
create policy "ClipForge generated insert owner" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'generated-clips'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);

drop policy if exists "ClipForge generated read owner" on storage.objects;
create policy "ClipForge generated read owner" on storage.objects
for select to authenticated
using (
  bucket_id = 'generated-clips'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);

drop policy if exists "ClipForge generated update owner" on storage.objects;
create policy "ClipForge generated update owner" on storage.objects
for update to authenticated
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
