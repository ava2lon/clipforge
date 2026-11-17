# ClipForge AI

Production-oriented Next.js SaaS shell for an AI-powered viral clip generation platform. It is designed for Vercel frontend deployment with Supabase auth/database/storage and a FastAPI + Redis + FFmpeg + Faster-Whisper media pipeline.

## Local setup

```bash
npm install
npm run dev
```

Copy `.env.example` to `.env.local` and add your Supabase project values.

## Architecture

- `src/app` contains App Router pages and API route handlers.
- `src/features` contains product modules for dashboard, upload, clips, analytics, billing, auth, and editor.
- `src/services` wraps Supabase and the AI gateway API.
- `src/store` holds optimistic upload/job UI state with Zustand.
- `src/types` defines database and job contracts shared across the UI.

The included API routes proxy the expected product endpoints:

- `POST /api/upload`
- `POST /api/clip`
- `GET /api/job/[id]`
- `GET /api/export/[id]`

The heavy media work belongs in the stateless FastAPI workers described in `src/services/ai-gateway.ts`.

## Processing usage and quota

ClipForge uses the authenticated `profiles` row as the account-level usage ledger:

- `usage_quota_minutes` is the configured allocation; a value of `0` or less means unlimited.
- `used_minutes` records successfully processed source-video minutes.
- `reserved_minutes` prevents concurrent submissions from oversubscribing a finite allocation.
- Each finite-quota job reserves the account's remaining allocation before it is submitted to Ava2lon Studio. The backend probes the downloaded source and rejects it before analysis if its duration exceeds that reservation.
- The Supabase job UUID is normalized to a 32-character client ID and reused as the backend job ID. Backend submission is idempotent for that ID, allowing ambiguous HTTP submissions to be recovered without creating a second worker.
- Successful jobs are charged using the verified source duration rounded up to the next whole minute. Failed jobs release their reservation without a usage charge.
- The quota RPCs are `SECURITY INVOKER` functions executable only by `service_role`; authenticated users can read their own reservation records but cannot create or modify them.
- Job status polling settles terminal jobs. A Vercel Cron route at `/api/cron/reconcile-usage` performs a daily recovery pass using the production-only `CRON_SECRET`.

The current meter does not implement subscription payments, monthly quota resets, or automatic plan upgrades. Plan allocations are provisioned through trusted server-side administration.
