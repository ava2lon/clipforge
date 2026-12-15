-- Phase 17: worker job persistence on Postgres.
--
-- The backend worker (clipforge-studio-backend) historically kept its job
-- lifecycle store in a local SQLite file (CLIPFORGE_DB_PATH). This table is
-- the Postgres equivalent, written by the backend's PostgresJobStore via a
-- direct server-side Postgres connection (service credentials only).
--
-- It is deliberately separate from public.jobs (the application's
-- project-scoped job rows): worker job IDs are 32-char hex, unrelated to the
-- app's UUIDs, and the two schemas have different owners and lifecycles.
--
-- RLS is enabled with no policies: the table is only accessible to
-- server-side roles (direct Postgres connection / service role). Browser
-- anon/authenticated roles get no access.
--
-- Additive only. Apply order: after workspace_phase10, developer_platform_
-- phase12, billing_phase13, marketplace_phase14 (independent, but keep the
-- phase order). Rollback: the backend keeps CLIPFORGE_JOB_STORE=sqlite
-- until cutover is verified; revert is an env flip, this table can be left
-- in place harmlessly.

create table if not exists public.worker_jobs (
  job_id text primary key,
  state text not null check (state in ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED')),
  metrics_json text not null,
  failure_reason text,
  failure_category text,
  download_url text not null,
  artifact_path text,
  attempt_count integer not null default 1 check (attempt_count >= 1),
  claimed_by text,
  lease_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create index if not exists worker_jobs_state_idx on public.worker_jobs (state);
create index if not exists worker_jobs_updated_at_idx on public.worker_jobs (updated_at);
create index if not exists worker_jobs_lease_expires_at_idx on public.worker_jobs (lease_expires_at);

alter table public.worker_jobs enable row level security;

comment on table public.worker_jobs is
  'Backend worker job lifecycle store (Phase 17). Server-side only; no RLS policies for browser roles.';
