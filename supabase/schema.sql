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
  reserved_minutes integer not null default 0 check (reserved_minutes >= 0),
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
  reserved_minutes integer not null default 0,
  billed_minutes integer not null default 0,
  source_duration_seconds numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint jobs_usage_minutes_nonnegative check (reserved_minutes >= 0 and billed_minutes >= 0)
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

create table public.studio_usage_reservations (
  id uuid primary key default gen_random_uuid(),
  job_id uuid unique references public.jobs(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  reserved_minutes integer not null default 0 check (reserved_minutes >= 0),
  billed_minutes integer not null default 0 check (billed_minutes >= 0),
  state text not null default 'RESERVED'
    check (state in ('RESERVED', 'SETTLED', 'RELEASED')),
  worker_node_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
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
create index studio_usage_reservations_user_state_idx on public.studio_usage_reservations (user_id, state, created_at desc);
create index studio_usage_reservations_worker_node_idx on public.studio_usage_reservations (worker_node_id) where worker_node_id is not null;

alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.projects enable row level security;
alter table public.clips enable row level security;
alter table public.jobs enable row level security;
alter table public.studio_clip_edits enable row level security;
alter table public.studio_usage_reservations enable row level security;
revoke all on public.studio_usage_reservations from anon, authenticated;
grant select on public.studio_usage_reservations to authenticated;
grant all on public.studio_usage_reservations to service_role;
create policy "ClipForge usage reservations owner read"
on public.studio_usage_reservations
for select to authenticated
using (user_id = (select auth.uid()));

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

create policy "ClipForge project owner select" on public.projects
for select to authenticated
using (user_id = (select auth.uid()));

create policy "ClipForge project owner insert" on public.projects
for insert to authenticated
with check (user_id = (select auth.uid()));

create policy "ClipForge project owner update" on public.projects
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

create policy "ClipForge project owner delete without active quota reservation" on public.projects
for delete to authenticated
using (
  user_id = (select auth.uid())
  and not exists (
    select 1
    from public.jobs j
    join public.studio_usage_reservations r on r.job_id = j.id
    where j.project_id = projects.id
      and r.user_id = (select auth.uid())
      and r.state = 'RESERVED'
  )
);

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

create policy "ClipForge job owner select" on public.jobs
for select to authenticated
using (
  exists (
    select 1 from public.projects p
    where p.id = jobs.project_id
      and p.user_id = (select auth.uid())
  )
);

create policy "ClipForge job owner insert" on public.jobs
for insert to authenticated
with check (
  exists (
    select 1 from public.projects p
    where p.id = jobs.project_id
      and p.user_id = (select auth.uid())
  )
);

create policy "ClipForge job owner update" on public.jobs
for update to authenticated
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

create policy "ClipForge job owner delete without active quota reservation" on public.jobs
for delete to authenticated
using (
  exists (
    select 1 from public.projects p
    where p.id = jobs.project_id
      and p.user_id = (select auth.uid())
  )
  and not exists (
    select 1 from public.studio_usage_reservations r
    where r.job_id = jobs.id
      and r.user_id = (select auth.uid())
      and r.state = 'RESERVED'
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

-- Server-only, atomic quota reservation and settlement.
-- The functions are exposed through public RPC but executable only by service_role.
create or replace function public.reserve_clipforge_job_quota(p_user_id uuid, p_job_id uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_quota integer;
  v_used integer;
  v_reserved integer;
  v_amount integer;
  v_existing public.studio_usage_reservations%rowtype;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_job_id::text, 0)
  );

  select * into v_existing
  from public.studio_usage_reservations
  where job_id = p_job_id
  for update;

  if found then
    if v_existing.user_id <> p_user_id or v_existing.state <> 'RESERVED' then
      raise exception 'Job quota reservation is not active';
    end if;
    return v_existing.reserved_minutes;
  end if;

  if not exists (
    select 1 from public.jobs j
    join public.projects p on p.id = j.project_id
    where j.id = p_job_id and p.user_id = p_user_id
  ) then
    raise exception 'Job does not belong to this user';
  end if;

  select usage_quota_minutes, used_minutes, reserved_minutes
    into v_quota, v_used, v_reserved
  from public.profiles where id = p_user_id for update;

  if not found then raise exception 'Usage profile not found'; end if;

  if v_quota > 0 then
    v_amount := greatest(0, v_quota - v_used - v_reserved);
    if v_amount <= 0 then raise exception 'USAGE_QUOTA_EXCEEDED'; end if;
  else
    v_amount := 0;
  end if;

  insert into public.studio_usage_reservations(job_id, user_id, reserved_minutes, state)
  values (p_job_id, p_user_id, v_amount, 'RESERVED');

  update public.profiles set reserved_minutes = reserved_minutes + v_amount where id = p_user_id;
  update public.jobs set reserved_minutes = v_amount where id = p_job_id;
  return v_amount;
end;
$$;

create or replace function public.settle_clipforge_job_quota(
  p_user_id uuid, p_job_id uuid, p_source_duration_seconds numeric, p_completed boolean
)
returns table (billed_minutes integer, released_minutes integer, reservation_state text)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_reservation public.studio_usage_reservations%rowtype;
  v_actual integer := 0;
begin
  if p_completed is null then
    raise exception 'Completion state is required';
  end if;

  if p_source_duration_seconds is not null and (
    p_source_duration_seconds::text in ('NaN', 'Infinity', '-Infinity')
    or p_source_duration_seconds < 0
  ) then
    raise exception 'Source duration must be finite and non-negative';
  end if;

  select * into v_reservation
  from public.studio_usage_reservations
  where job_id = p_job_id and user_id = p_user_id
  for update;

  if not found then raise exception 'Job quota reservation not found'; end if;

  if v_reservation.state <> 'RESERVED' then
    return query select v_reservation.billed_minutes,
      greatest(0, v_reservation.reserved_minutes - v_reservation.billed_minutes),
      v_reservation.state;
    return;
  end if;

  if p_completed then
    if p_source_duration_seconds is null then
      raise exception 'Completed job is missing verified source duration';
    end if;
    v_actual := ceil(p_source_duration_seconds / 60.0)::integer;
    if v_reservation.reserved_minutes > 0 and v_actual > v_reservation.reserved_minutes then
      raise exception 'Verified source duration exceeds reserved quota';
    end if;
  end if;

  update public.profiles
  set reserved_minutes = greatest(0, reserved_minutes - v_reservation.reserved_minutes),
      used_minutes = used_minutes + v_actual
  where id = p_user_id;

  update public.jobs
  set reserved_minutes = 0, billed_minutes = v_actual,
      source_duration_seconds = p_source_duration_seconds
  where id = p_job_id;

  update public.studio_usage_reservations
  set billed_minutes = v_actual,
      state = case when p_completed then 'SETTLED' else 'RELEASED' end,
      updated_at = now()
  where job_id = p_job_id;

  return query select v_actual, greatest(0, v_reservation.reserved_minutes - v_actual),
    case when p_completed then 'SETTLED'::text else 'RELEASED'::text end;
end;
$$;

alter function public.reserve_clipforge_job_quota(uuid, uuid) owner to postgres;
alter function public.settle_clipforge_job_quota(uuid, uuid, numeric, boolean) owner to postgres;
revoke all on function public.reserve_clipforge_job_quota(uuid, uuid) from public, anon, authenticated;
revoke all on function public.settle_clipforge_job_quota(uuid, uuid, numeric, boolean) from public, anon, authenticated;
grant execute on function public.reserve_clipforge_job_quota(uuid, uuid) to service_role;
grant execute on function public.settle_clipforge_job_quota(uuid, uuid, numeric, boolean) to service_role;


-- Private Brand Kit logo assets. This mirrors brand_kit_private_assets.sql.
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
create policy "ClipForge brand assets owner read"
on storage.objects for select to authenticated
using (
  bucket_id = 'brand-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] = 'brand-kit'
);

drop policy if exists "ClipForge brand assets owner insert" on storage.objects;
create policy "ClipForge brand assets owner insert"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'brand-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] = 'brand-kit'
  and name ~ '^[0-9a-f-]{36}/brand-kit/[0-9a-f-]{36}[.](png|jpg|webp)$'
);

drop policy if exists "ClipForge brand assets owner update" on storage.objects;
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

drop policy if exists "ClipForge brand assets owner delete" on storage.objects;
create policy "ClipForge brand assets owner delete"
on storage.objects for delete to authenticated
using (
  bucket_id = 'brand-assets'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] = 'brand-kit'
);
