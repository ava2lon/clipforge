-- ClipForge Phase 13: monetization, subscriptions, billing and entitlements.
--
-- ADDITIVE migration. Apply in order after workspace_phase10.sql and
-- developer_platform_phase12.sql, after taking a backup. The existing quota
-- RPCs (reserve/settle_clipforge_job_quota) are NOT modified; monthly plan
-- allowances are mapped onto profiles.usage_quota_minutes by the server-side
-- entitlement service using a per-subscription quota offset (see
-- docs/phase13-audit.md in the backend repo for the equivalence argument and
-- rollback procedure: simply stop the billing cron/sync, data stays intact).
--
-- Money is integer minor units everywhere (amount_minor). Prices ship NULL:
-- an admin must configure price_monthly_minor/price_annual_minor + currency
-- before any paid checkout can be initiated (fail-closed).

begin;

-- ---------------------------------------------------------------------------
-- Plans (configurable; entitlements are data, not code)
-- ---------------------------------------------------------------------------
create table if not exists public.billing_plans (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name text not null check (char_length(name) between 1 and 80),
  kind text not null default 'subscription' check (kind in ('subscription', 'topup')),
  interval text check (interval is null or interval in ('monthly', 'annual')),
  price_monthly_minor integer check (price_monthly_minor is null or price_monthly_minor >= 0),
  price_annual_minor integer check (price_annual_minor is null or price_annual_minor >= 0),
  currency text not null default 'NGN' check (char_length(currency) = 3),
  entitlements jsonb not null default '{}'::jsonb,
  features text[] not null default array[]::text[],
  grace_days integer not null default 3 check (grace_days between 0 and 30),
  trial_days integer not null default 0 check (trial_days between 0 and 90),
  credits_minutes integer check (credits_minutes is null or credits_minutes > 0),
  credit_expiry_months integer not null default 12 check (credit_expiry_months between 1 and 60),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Initial configurable defaults. Limits below are operational defaults an
-- admin may edit without code changes; prices are deliberately NULL.
insert into public.billing_plans (key, name, kind, interval, entitlements, features, sort_order, grace_days) values
  ('free', 'Free', 'subscription', 'monthly',
   '{"monthly_processing_minutes":30,"max_upload_mb":500,"concurrent_jobs":1,"renders_per_month":20,"storage_mb":1024,"max_projects":3,"max_team_members":1,"api_requests_per_month":300,"webhook_endpoints":1,"features":[]}'::jsonb,
   array['Monthly processing allocation','Standard exports','Basic project management'], 0, 0),
  ('creator', 'Creator', 'subscription', 'monthly',
   '{"monthly_processing_minutes":600,"max_upload_mb":500,"concurrent_jobs":2,"renders_per_month":200,"storage_mb":5120,"max_projects":25,"max_team_members":1,"api_requests_per_month":5000,"webhook_endpoints":5,"features":["advanced_captions","branding"]}'::jsonb,
   array['Increased processing capacity','Advanced captions and branding','Higher export limits'], 1, 3),
  ('professional', 'Professional', 'subscription', 'monthly',
   '{"monthly_processing_minutes":3000,"max_upload_mb":500,"concurrent_jobs":4,"renders_per_month":1000,"storage_mb":20480,"max_projects":100,"max_team_members":5,"api_requests_per_month":50000,"webhook_endpoints":20,"features":["advanced_ai","advanced_analytics","automation","api_access","advanced_captions","branding"]}'::jsonb,
   array['Advanced AI intelligence','Advanced analytics','Automation and API access','High rendering capacity'], 2, 3),
  ('agency', 'Agency', 'subscription', 'monthly',
   '{"monthly_processing_minutes":12000,"max_upload_mb":1000,"concurrent_jobs":8,"renders_per_month":5000,"storage_mb":102400,"max_projects":500,"max_team_members":25,"api_requests_per_month":250000,"webhook_endpoints":50,"features":["advanced_ai","advanced_analytics","automation","api_access","collaboration","client_management","shared_brand_kits","advanced_captions","branding"]}'::jsonb,
   array['Team workspaces and seats','Client management','Shared Brand Kits','Collaboration and approvals'], 3, 3),
  ('enterprise', 'Enterprise', 'subscription', 'monthly',
   '{"monthly_processing_minutes":null,"max_upload_mb":2000,"concurrent_jobs":16,"renders_per_month":null,"storage_mb":null,"max_projects":null,"max_team_members":100,"api_requests_per_month":null,"webhook_endpoints":200,"features":["advanced_ai","advanced_analytics","automation","api_access","collaboration","client_management","shared_brand_kits","advanced_captions","branding","custom_limits"]}'::jsonb,
   array['Custom limits set by agreement','Advanced administration','Custom API capacity'], 4, 7),
  ('credits_60', '60 processing minutes', 'topup', null,
   '{"credits_minutes":60}'::jsonb,
   array['One-off processing minutes credit (12 month expiry)'], 10, 0),
  ('credits_600', '600 processing minutes', 'topup', null,
   '{"credits_minutes":600}'::jsonb,
   array['One-off processing minutes credit (12 month expiry)'], 11, 0)
on conflict (key) do nothing;

update public.billing_plans
set credits_minutes = 60 where key = 'credits_60' and credits_minutes is null;
update public.billing_plans
set credits_minutes = 600 where key = 'credits_600' and credits_minutes is null;

-- ---------------------------------------------------------------------------
-- Customers, subscriptions, payments, invoices, refunds
-- ---------------------------------------------------------------------------
create table if not exists public.billing_customers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  workspace_id uuid,
  provider text not null check (provider in ('paystack', 'flutterwave', 'manual')),
  provider_customer_code text not null,
  created_at timestamptz not null default now(),
  unique (provider, provider_customer_code),
  check (user_id is not null or workspace_id is not null)
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  workspace_id uuid,
  plan_key text not null references public.billing_plans(key) on delete restrict,
  status text not null default 'active'
    check (status in ('trialing', 'active', 'past_due', 'canceled', 'expired')),
  interval text not null default 'monthly' check (interval in ('monthly', 'annual')),
  provider text not null default 'manual' check (provider in ('paystack', 'flutterwave', 'manual')),
  provider_customer_code text,
  provider_subscription_code text,
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz not null default (now() + interval '1 month'),
  cancel_at_period_end boolean not null default false,
  pending_plan_key text references public.billing_plans(key) on delete restrict,
  quota_offset_minutes integer not null default 0 check (quota_offset_minutes >= 0),
  grace_days integer not null default 3 check (grace_days between 0 and 30),
  source text not null default 'manual' check (source in ('checkout', 'manual_grant', 'free_lazy')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (user_id is not null or workspace_id is not null),
  check (current_period_end > current_period_start)
);
create unique index if not exists subscriptions_one_personal_idx
  on public.subscriptions (user_id) where workspace_id is null;
create unique index if not exists subscriptions_one_workspace_idx
  on public.subscriptions (workspace_id) where workspace_id is not null;

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  workspace_id uuid,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  plan_key text references public.billing_plans(key) on delete restrict,
  kind text not null check (kind in ('subscription', 'topup')),
  provider text not null check (provider in ('paystack', 'flutterwave')),
  provider_reference text not null,
  amount_minor integer not null check (amount_minor >= 0),
  currency text not null check (char_length(currency) = 3),
  status text not null default 'pending'
    check (status in ('pending', 'succeeded', 'failed', 'refunded', 'partially_refunded')),
  provider_status text,
  period_start timestamptz,
  period_end timestamptz,
  credits_minutes_granted integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_reference)
);
create index if not exists payment_transactions_user_idx
  on public.payment_transactions (user_id, created_at desc);

create table if not exists public.billing_invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  user_id uuid references auth.users(id) on delete set null,
  workspace_id uuid,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  transaction_id uuid references public.payment_transactions(id) on delete set null,
  amount_minor integer not null check (amount_minor >= 0),
  currency text not null check (char_length(currency) = 3),
  status text not null default 'open' check (status in ('draft', 'open', 'paid', 'failed', 'void')),
  period_start timestamptz,
  period_end timestamptz,
  issued_at timestamptz not null default now(),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.billing_refunds (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.payment_transactions(id) on delete cascade,
  provider text not null check (provider in ('paystack', 'flutterwave')),
  provider_refund_id text not null,
  amount_minor integer not null check (amount_minor >= 0),
  currency text not null check (char_length(currency) = 3),
  status text not null default 'pending' check (status in ('pending', 'succeeded', 'failed')),
  reason text check (reason is null or char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_refund_id)
);

create table if not exists public.billing_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('paystack', 'flutterwave')),
  provider_event_id text not null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);

-- ---------------------------------------------------------------------------
-- Credits (top-ups) and usage metering
-- ---------------------------------------------------------------------------
create table if not exists public.credit_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  workspace_id uuid,
  created_at timestamptz not null default now(),
  check (user_id is not null or workspace_id is not null)
);
create unique index if not exists credit_accounts_one_personal_idx
  on public.credit_accounts (user_id) where workspace_id is null;
create unique index if not exists credit_accounts_one_workspace_idx
  on public.credit_accounts (workspace_id) where workspace_id is not null;

create table if not exists public.credit_transactions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.credit_accounts(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  workspace_id uuid,
  kind text not null check (kind in ('grant', 'consume', 'expire', 'refund_reversal', 'adjustment')),
  delta_minutes integer not null,
  job_id uuid,
  expires_at timestamptz,
  dedupe_key text not null unique,
  balance_after integer,
  created_at timestamptz not null default now(),
  check (delta_minutes <> 0)
);
create index if not exists credit_transactions_account_idx
  on public.credit_transactions (account_id, created_at);

create table if not exists public.usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  job_id uuid,
  kind text not null check (kind in (
    'processing_reserved', 'processing_consumed', 'processing_released',
    'render_started', 'render_completed', 'render_failed'
  )),
  minutes integer not null default 0 check (minutes >= 0),
  seconds integer check (seconds is null or seconds >= 0),
  dedupe_key text not null unique,
  period_start timestamptz,
  period_end timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists usage_events_user_time_idx
  on public.usage_events (user_id, created_at desc);

create table if not exists public.billing_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  actor_kind text not null default 'system' check (actor_kind in ('system', 'user', 'provider', 'admin')),
  user_id uuid references auth.users(id) on delete set null,
  workspace_id uuid,
  action text not null check (char_length(action) between 1 and 80),
  target_type text,
  target_id text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists billing_audit_log_user_idx
  on public.billing_audit_log (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Credit ledger function: locked, deduped, never-negative balance.
-- Balance = sum(delta_minutes) over the account (expiry adjustments are
-- explicit negative rows inserted by the server-side lazy expiry pass).
-- ---------------------------------------------------------------------------
create or replace function public.apply_credit_transaction(
  p_account_id uuid,
  p_user_id uuid,
  p_workspace_id uuid,
  p_kind text,
  p_delta integer,
  p_dedupe_key text,
  p_job_id uuid default null,
  p_expires_at timestamptz default null
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance integer;
  v_existing integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('credit:' || p_account_id::text, 0));
  select balance_after into v_existing from public.credit_transactions where dedupe_key = p_dedupe_key;
  if found then
    return coalesce(v_existing, 0);
  end if;
  select coalesce(sum(delta_minutes), 0)::integer into v_balance
    from public.credit_transactions where account_id = p_account_id;
  if v_balance + p_delta < 0 then
    raise exception 'INSUFFICIENT_CREDITS';
  end if;
  insert into public.credit_transactions (account_id, user_id, workspace_id, kind, delta_minutes, job_id, expires_at, dedupe_key, balance_after)
  values (p_account_id, p_user_id, p_workspace_id, p_kind, p_delta, p_job_id, p_expires_at, p_dedupe_key, v_balance + p_delta);
  return v_balance + p_delta;
end;
$$;
revoke all on function public.apply_credit_transaction(uuid, uuid, uuid, text, integer, text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_credit_transaction(uuid, uuid, uuid, text, integer, text, uuid, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Row level security. Plans are public-readable (active rows); financial
-- records are owner-readable; webhook/audit tables are service-role only.
-- ---------------------------------------------------------------------------
alter table public.billing_plans enable row level security;
alter table public.billing_customers enable row level security;
alter table public.subscriptions enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.billing_invoices enable row level security;
alter table public.billing_refunds enable row level security;
alter table public.billing_webhook_events enable row level security;
alter table public.credit_accounts enable row level security;
alter table public.credit_transactions enable row level security;
alter table public.usage_events enable row level security;
alter table public.billing_audit_log enable row level security;

revoke all on public.billing_webhook_events, public.billing_audit_log from anon, authenticated;
revoke all on public.billing_plans, public.billing_customers, public.subscriptions,
  public.payment_transactions, public.billing_invoices, public.billing_refunds,
  public.credit_accounts, public.credit_transactions, public.usage_events from anon;

grant select on public.billing_plans to anon, authenticated;
grant select, insert, update, delete on public.billing_customers, public.subscriptions,
  public.payment_transactions, public.billing_invoices, public.billing_refunds,
  public.credit_accounts, public.credit_transactions, public.usage_events to authenticated;

create policy billing_plans_public_read on public.billing_plans
  for select to anon, authenticated using (is_active);
create policy billing_customers_owner on public.billing_customers
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy subscriptions_owner on public.subscriptions
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy payment_transactions_owner on public.payment_transactions
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy billing_invoices_owner on public.billing_invoices
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy billing_refunds_owner on public.billing_refunds
  for all to authenticated
  using (exists (select 1 from public.payment_transactions t where t.id = billing_refunds.transaction_id and t.user_id = auth.uid()))
  with check (exists (select 1 from public.payment_transactions t where t.id = billing_refunds.transaction_id and t.user_id = auth.uid()));
create policy credit_accounts_owner on public.credit_accounts
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy credit_transactions_owner on public.credit_transactions
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy usage_events_owner on public.usage_events
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

commit;
