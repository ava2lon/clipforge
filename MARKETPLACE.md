# ClipForge Phase 14 — Marketplace

Marketplace resources are **validated JSON data payloads** (never executable
code) distributed through ClipForge: editing presets, caption styles, brand
kits, export configs, agent workflow templates, AI clipping profiles, and
library-only media/template packages. Applying a resource writes fields into
the existing canonical Studio draft through the existing adapters; agent
workflows flow through the existing validated agent config + approval policies.

## Operator setup
1. Apply migrations in order (after backup): `workspace_phase10.sql`,
   `developer_platform_phase12.sql`, `billing_phase13.sql`,
   `marketplace_phase14.sql`. Run `python3 scripts/validate_migrations.py`.
2. Server-only env (never `NEXT_PUBLIC_*`):
   - `MARKETPLACE_COMMISSION_BPS` — platform commission in basis points
     (unset ⇒ 0; configure before charging creators' buyers).
   - `MARKETPLACE_ADMIN_EMAILS` — moderation allowlist (falls back to
     `BILLING_ADMIN_EMAILS` when unset).
   - `MARKETPLACE_MAX_PRICE_MINOR` — optional platform price ceiling
     (default 10000000 minor units).
   - Phase 13 provider env (`BILLING_PROVIDER`, Paystack/Flutterwave keys)
     powers paid purchases; without it, paid checkout fails closed (503)
     while free installs/subscription-included resources keep working.
3. Provider webhook URL stays `/api/webhooks/billing/{provider}`;
   references starting `mp_` route to marketplace purchase processing,
   everything else keeps Phase 13 behaviour. Delivery is at-least-once;
   purchases are deduped and guarded server-side.

## Model
- Free / one-time purchase / subscription-included (requires an entitled
  non-Free subscription). Prices are read from the resource row server-side;
  clients never supply amounts. Revenue split (creator/platform) is recorded
  per purchase in integer minor units; no creator payouts are implemented.
- Installations pin a version. Updates and rollbacks are explicit user
  actions with compatibility + integrity (SHA-256 of canonical payload)
  checks; applying to Studio never happens silently.
- Ratings display an average only at ≥3 reviews; verified-purchase badges
  come from completed purchase rows. Popularity/trending are computed from
  real installation rows only.
- Categories without a Studio adapter (motion graphics, intro/outro,
  Remotion templates, automation integrations, B-roll packages) are
  library resources: install/manage/preview works, applying does not claim
  support it does not have.

## Outstanding dependencies (unchanged, not closed by Phase 14)
Workspace/Phase 12/Phase 13 migration application, production backup +
restore drill, staging load testing, nonce CSP hardening, dependency
vulnerability triage, external monitoring/alerting, and live payment-provider
verification (Phase 13) all remain operator-owned. Marketplace publication
of paid resources additionally requires applied migrations + configured
provider + prices.
