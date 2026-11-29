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

## Authenticated Studio end-to-end test

The manual GitHub Actions workflow `.github/workflows/authenticated-studio-e2e.yml` exercises the real authenticated lifecycle against a selected ClipForge deployment:

1. Sign in through the production login flow.
2. Upload a real MP4 to the private `source-ingestion-buffers` bucket using a signed upload URL.
3. Attach the uploaded object to a project and submit a clipping job.
4. Poll until processing is terminal and verify the generated ZIP is persisted in `generated-clips`.
5. Read the clip manifest, save an editor version, render it, and verify the edited MP4 can be downloaded from durable Storage.

Configure these **GitHub Actions repository secrets** before dispatching the workflow:

- `E2E_TEST_EMAIL`: email of a dedicated, confirmed Supabase test account.
- `E2E_TEST_PASSWORD`: that test account's password.

Use a dedicated test account with at least one dedicated project. The test automatically selects the first project available to that account, so no project UUID secret is required. Each run overwrites that project's source attachment and creates a processing job and editor artifact; do not point it at a real customer's project. The workflow defaults to the production deployment but supports an alternate `base_url` input. Its `source_url` input must resolve to an HTTPS video no larger than 50 MB and accepted by the backend. The default fixture is distributed under CC BY 4.0; attribution: `Biscuit by The Studio (thestudio.io), CC BY 4.0`.

Run it from GitHub Actions → **Authenticated Studio E2E** → **Run workflow**. The workflow is manual by design because it consumes media-processing quota and creates durable test artifacts. Playwright traces, screenshots, and HTML reports are retained as a seven-day workflow artifact on completion or failure.

