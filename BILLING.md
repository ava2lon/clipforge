# ClipForge Phase 13 — Billing, Subscriptions and Entitlements

Operator documentation for the monetization layer. This document describes
implemented behaviour only; paid checkout stays disabled until an operator
completes the launch steps below.

## Architecture

- **Plans are data**: `public.billing_plans` (seeded by
  `supabase/migrations/billing_phase13.sql`) holds prices (integer minor
  units, NULL until configured), entitlement JSONB, features, grace/trial
  days, and top-up credit amounts. Changing a plan never requires a deploy.
- **Subscriptions are the ledger**: `public.subscriptions` (one live personal
  and/or one live workspace row), `payment_transactions`, `billing_invoices`,
  `billing_refunds`, `credit_accounts`/`credit_transactions`,
  `usage_events`, `billing_webhook_events`, `billing_audit_log`.
- **Existing quota RPCs are unchanged.** Monthly allowances map onto
  `profiles.usage_quota_minutes` through a per-subscription offset:
  `quota = offset + plan_monthly_minutes + credit_balance`, where `offset`
  is lifetime `used_minutes` at period start. RPC remaining therefore equals
  `plan_monthly - period_used + credits_remaining - reserved`. Unlimited
  monthly minutes sync to quota `0`, which the existing RPC already treats
  as unlimited.
- **Entitlement resolution** (`src/lib/billing/service.ts`): workspace
  subscription for workspace-scoped operations, else personal, else a lazily
  created Free subscription. Period transitions (rollover for Free, expiry
  of paid/manual periods to Free, past-due grace) run lazily on resolution
  and via `/api/cron/billing`. Expiry never deletes projects and never
  terminates active jobs.
- **Usage metering**: settlement points (UI job poll, developer sync, usage
  reconciler cron) call `meterJobSettlement` after
  `settle_clipforge_job_quota` succeeds. Completed jobs record
  `processing_consumed`, failed jobs `processing_released` (billable zero),
  both deduped by `settle:{jobId}`. Credits are consumed FIFO at settlement.
  Storage and bandwidth are **not** metered by the current worker and are
  reported as unavailable, never estimated.
- **Workspace-minute limitation (known)**: processing minutes remain
  attributed to the submitting user (Phases 10–12 behaviour). A workspace
  subscription syncs its owner's profile and governs workspace-scoped caps
  (concurrency, API requests, seats, projects, webhooks); members submitting
  jobs on shared projects still draw their own profile quota. This is
  documented rather than silently re-attributed.

## Money integrity

- All amounts are integer minor units. No float arithmetic is used for
  money anywhere (`src/lib/billing/policy.ts`, mirrored in backend
  `renderer/billing.py`). Formatting uses string math.
- Clients never supply price/amount/entitlements: checkout routes reject
  those keys and read amount + currency from `billing_plans` server-side.
- Activation requires server-side provider verification whose reference,
  amount and currency exactly match our `payment_transactions` row, or a
  signature-verified provider webhook. Browser redirects never activate.

## Providers

Selected server-side by `BILLING_PROVIDER` (`paystack` | `flutterwave`;
unset = disabled, checkout returns 503).

- **Paystack (primary)**: Nigerian merchant + NGN settlement, international
  cards, recurring support, webhook `x-paystack-signature` =
  HMAC-SHA512(secret, raw body). Refunds supported via API.
- **Flutterwave (secondary)**: Nigerian/pan-African support, NGN settlement,
  webhook `verif-hash` = SHA-256(secret). Refunds are **not** implemented in
  the adapter (Flutterwave refunds address numeric transaction ids);
  operators refund in the provider dashboard and record outcomes manually.
- **Stripe: not selected.** Nigeria-based merchants cannot onboard for NGN
  payout without a foreign entity. Revisit only with an eligible entity.

Server-only environment variables (never expose in browser code):

| Variable | Purpose |
|---|---|
| `BILLING_PROVIDER` | `paystack` or `flutterwave` |
| `PAYSTACK_SECRET_KEY` | Paystack secret key (server only) |
| `FLUTTERWAVE_SECRET_KEY` | Flutterwave secret key (server only) |
| `BILLING_ADMIN_EMAILS` | Comma-separated allowlist for `/api/studio/billing/admin` |
| `BILLING_CALLBACK_URL` | Optional checkout callback base for public API |
| `CRON_SECRET` | Shared cron auth (also gates `/api/cron/billing`) |

Provider webhook endpoint: `POST /api/webhooks/billing/{provider}`.
Paystack dashboard webhook URL and Flutterwave webhook URL must target that
path. Delivery is at-least-once; processing is deduped in
`billing_webhook_events` and guarded transaction transitions.

## Lifecycle

States: `trialing`, `active`, `past_due`, `canceled`, `expired`.
Canceled stays entitled until period end. `past_due` stays entitled through
period end + plan grace days. Downgrades schedule via `pending_plan_key`
(applied on Free/manual period rollover; paid downgrades take effect at the
next verified renewal or expiry to Free — see limitations). Upgrades are
immediate only after verified payment or an audited manual grant. Renewal
is by a new verified checkout payment, which extends the period from the
old period end when still current. Top-up credits (`credits_60`,
`credits_600` seeded plans) grant processing minutes with a configured
expiry (default 12 months), consumed FIFO, never negative, deduped by the
`apply_credit_transaction` ledger function.

> Limitation: provider-side recurring subscription mandates are not
> provisioned automatically (prices are operator-configured per plan).
> Renewal therefore requires a fresh verified payment; the cron expires
> unpaid paid periods to Free after grace instead of inventing a renewal.

## API surface

Session (browser) routes under `/api/studio/billing/*`: `overview`, `plans`,
`checkout`, `verify`, `cancel`, `downgrade`, `credits`, `invoices`, `admin`.
Workspace billing requires workspace owner/admin membership checked
server-side. Admin routes additionally require an authenticated session
whose email is in `BILLING_ADMIN_EMAILS`; every admin action is audited.

Public API (`/api/v1`, developer keys): `GET /subscription`,
`GET /entitlements`, `GET /invoices`,
`POST /subscription/checkout` (execute scope). Monthly API-request caps are
enforced per user/workspace scope in developer auth — multiple keys cannot
multiply the allowance. Billing events (`subscription.*`, `payment.*`,
`invoice.created`, `usage.threshold_reached`, `entitlement.updated`) flow
through the Phase 12 signed webhook outbox.

## Launch checklist (operator, production)

1. Apply migrations in order: `workspace_phase10.sql`,
   `developer_platform_phase12.sql`, `billing_phase13.sql` (after backup).
   Run `python3 scripts/validate_migrations.py`.
2. Configure a Paystack or Flutterwave merchant account; set
   `BILLING_PROVIDER` and the matching secret in the server environment.
3. Set plan prices/currency via the admin billing panel (integer minor
   units) — paid plans charge nothing until prices exist.
4. Register the provider webhook URL and test in the provider sandbox.
5. Schedule `GET|POST /api/cron/billing` with the `CRON_SECRET` bearer.
6. Set `BILLING_ADMIN_EMAILS` for revenue/refund administration.
7. Run a sandbox purchase end-to-end (checkout → webhook/verify →
   entitlement + invoice + quota sync) before enabling live keys.

Rollback: unset `BILLING_PROVIDER` (checkout fails closed), stop the
billing cron. Quota RPCs, reservations and profile counters remain valid;
subscriptions simply stop being evaluated.

## Outstanding dependencies (not closed by Phase 13)

- Supabase `workspace_phase10.sql` and `developer_platform_phase12.sql`
  application/verification; `billing_phase13.sql` application.
- Production database backup + successful restore drill.
- Staging load testing.
- Nonce-based CSP hardening (`script-src 'unsafe-inline'` residual risk).
- Dependency vulnerability baseline triage.
- External monitoring/alerting integration.
- Live provider readiness requires operator merchant credentials + prices
  + sandbox verification; none of that is claimed by code/tests here.
