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

-- Atomic ClipForge usage reservations. These are server-managed; clients can
-- inspect their own reservation rows but cannot create or mutate them.
alter table public.profiles
  add column if not exists reserved_minutes integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_reserved_minutes_nonnegative'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_reserved_minutes_nonnegative
      check (reserved_minutes >= 0);
  end if;
end;
$$;

alter table public.jobs
  add column if not exists reserved_minutes integer not null default 0,
  add column if not exists billed_minutes integer not null default 0,
  add column if not exists source_duration_seconds numeric;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'jobs_usage_minutes_nonnegative'
      and conrelid = 'public.jobs'::regclass
  ) then
    alter table public.jobs
      add constraint jobs_usage_minutes_nonnegative
      check (reserved_minutes >= 0 and billed_minutes >= 0);
  end if;
end;
$$;

create table if not exists public.studio_usage_reservations (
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

create index if not exists studio_usage_reservations_user_state_idx
  on public.studio_usage_reservations (user_id, state, created_at desc);
create index if not exists studio_usage_reservations_worker_node_idx
  on public.studio_usage_reservations (worker_node_id)
  where worker_node_id is not null;

alter table public.studio_usage_reservations enable row level security;
revoke all on public.studio_usage_reservations from public, anon, authenticated;
grant select on public.studio_usage_reservations to authenticated;
grant all on public.studio_usage_reservations to service_role;

drop policy if exists "ClipForge usage reservations owner read" on public.studio_usage_reservations;
create policy "ClipForge usage reservations owner read"
on public.studio_usage_reservations
for select to authenticated
using (user_id = (select auth.uid()));

create or replace function public.reserve_clipforge_job_quota(
  p_user_id uuid,
  p_job_id uuid
)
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

  update public.profiles
  set reserved_minutes = reserved_minutes + v_amount
  where id = p_user_id;

  update public.jobs set reserved_minutes = v_amount where id = p_job_id;
  return v_amount;
end;
$$;

create or replace function public.settle_clipforge_job_quota(
  p_user_id uuid,
  p_job_id uuid,
  p_source_duration_seconds numeric,
  p_completed boolean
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
    if p_source_duration_seconds is null or p_source_duration_seconds <= 0 then
      raise exception 'Completed job is missing a verified positive source duration';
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
  set reserved_minutes = 0,
      billed_minutes = v_actual,
      source_duration_seconds = p_source_duration_seconds
  where id = p_job_id;

  update public.studio_usage_reservations
  set billed_minutes = v_actual,
      state = case when p_completed then 'SETTLED' else 'RELEASED' end,
      updated_at = now()
  where job_id = p_job_id;

  return query select v_actual,
    greatest(0, v_reservation.reserved_minutes - v_actual),
    case when p_completed then 'SETTLED'::text else 'RELEASED'::text end;
end;
$$;

alter function public.reserve_clipforge_job_quota(uuid, uuid) owner to postgres;
alter function public.settle_clipforge_job_quota(uuid, uuid, numeric, boolean) owner to postgres;
revoke all on function public.reserve_clipforge_job_quota(uuid, uuid) from public, anon, authenticated;
revoke all on function public.settle_clipforge_job_quota(uuid, uuid, numeric, boolean) from public, anon, authenticated;
grant execute on function public.reserve_clipforge_job_quota(uuid, uuid) to service_role;
grant execute on function public.settle_clipforge_job_quota(uuid, uuid, numeric, boolean) to service_role;
