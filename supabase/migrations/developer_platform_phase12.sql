-- ClipForge Phase 12: developer platform, public API and webhook outbox.
--
-- ADDITIVE migration. Apply AFTER supabase/migrations/workspace_phase10.sql
-- (workspace-scoped keys reference workspace ids as plain uuids, so Personal
-- scope also works before Phase 10 is applied). Take a backup first. Until
-- applied, developer-platform APIs report 503 DEVELOPER_MIGRATION_PENDING and
-- the rest of the app is unaffected. RLS is owner-only; privileged access is
-- always decided server-side with the service role.

begin;

create table if not exists public.developer_api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid,
  name text not null check (char_length(name) between 1 and 80),
  key_prefix text not null check (char_length(key_prefix) between 4 and 32),
  key_hash text not null unique,
  scopes text[] not null default array['read']::text[]
    check (scopes <@ array['read','execute']::text[] and cardinality(scopes) >= 1),
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists developer_api_keys_user_idx
  on public.developer_api_keys (user_id, created_at desc);
create index if not exists developer_api_keys_hash_idx
  on public.developer_api_keys (key_hash);

create table if not exists public.developer_api_usage (
  id uuid primary key default gen_random_uuid(),
  api_key_id uuid references public.developer_api_keys(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid,
  method text not null check (char_length(method) between 1 and 10),
  route text not null check (char_length(route) between 1 and 160),
  status integer not null,
  correlation_id text,
  created_at timestamptz not null default now()
);
create index if not exists developer_api_usage_key_time_idx
  on public.developer_api_usage (api_key_id, created_at desc);
create index if not exists developer_api_usage_user_idx
  on public.developer_api_usage (user_id, created_at desc);

create table if not exists public.developer_idempotency_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid,
  idempotency_key_hash text not null,
  endpoint text not null check (char_length(endpoint) between 1 and 80),
  resource_type text not null check (char_length(resource_type) between 1 and 40),
  resource_id uuid not null,
  created_at timestamptz not null default now(),
  unique (user_id, endpoint, idempotency_key_hash)
);

-- Durable outbox. dedupe_key makes re-emission a no-op (at-least-once fan-out,
-- exactly-once *recording* per logical event).
create table if not exists public.developer_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid,
  type text not null check (char_length(type) between 1 and 60),
  api_version text not null default '2026-12-14',
  project_id uuid,
  resource_type text,
  resource_id text,
  status text,
  correlation_id text,
  dedupe_key text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (dedupe_key)
);
create index if not exists developer_events_user_time_idx
  on public.developer_events (user_id, created_at desc);

create table if not exists public.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid,
  url text not null check (char_length(url) between 8 and 2048),
  description text check (description is null or char_length(description) <= 200),
  events text[] not null default array[]::text[],
  disabled_at timestamptz,
  -- AES-256-GCM encrypted signing secret (never plaintext at rest).
  secret_ciphertext text not null,
  previous_secret_hash text,
  previous_secret_rotated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists webhook_endpoints_user_idx
  on public.webhook_endpoints (user_id, created_at desc);

create table if not exists public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid,
  endpoint_id uuid not null references public.webhook_endpoints(id) on delete cascade,
  event_id uuid references public.developer_events(id) on delete set null,
  event_type text not null check (char_length(event_type) between 1 and 60),
  status text not null default 'pending'
    check (status in ('pending','delivering','succeeded','failed','dead')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  claimed_at timestamptz,
  last_status_code integer,
  last_error text check (last_error is null or char_length(last_error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (endpoint_id, event_id)
);
create index if not exists webhook_deliveries_due_idx
  on public.webhook_deliveries (status, next_attempt_at);
create index if not exists webhook_deliveries_user_idx
  on public.webhook_deliveries (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Row level security: owner-only. The Next.js server (service role) performs
-- workspace membership re-checks; no browser client reads secrets through RLS.
-- ---------------------------------------------------------------------------
alter table public.developer_api_keys enable row level security;
alter table public.developer_api_usage enable row level security;
alter table public.developer_idempotency_keys enable row level security;
alter table public.developer_events enable row level security;
alter table public.webhook_endpoints enable row level security;
alter table public.webhook_deliveries enable row level security;

revoke all on public.developer_api_keys, public.developer_api_usage,
  public.developer_idempotency_keys, public.developer_events,
  public.webhook_endpoints, public.webhook_deliveries from anon;

grant select, insert, update, delete on public.developer_api_keys,
  public.developer_api_usage, public.developer_idempotency_keys,
  public.developer_events, public.webhook_endpoints, public.webhook_deliveries
  to authenticated;

create policy developer_api_keys_owner on public.developer_api_keys
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy developer_api_usage_owner on public.developer_api_usage
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy developer_idempotency_keys_owner on public.developer_idempotency_keys
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy developer_events_owner on public.developer_events
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy webhook_endpoints_owner on public.webhook_endpoints
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy webhook_deliveries_owner on public.webhook_deliveries
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

commit;
