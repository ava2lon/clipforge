# ClipForge Developer API

Versioned public API (`/api/v1`, api version `2026-12-14`) for submitting
videos, running AI clipping, rendering, publishing preparation, analytics
reads, and receiving signed webhook events. All long-running operations are
asynchronous. Interactive reference: `GET /api/v1/openapi.json`.

This document describes only implemented behaviour. There is no ClipForge
marketplace listing on n8n/Make/Zapier; the integration examples below use
plain HTTP/webhook modules against this API.

## Authentication

Create keys in **Dashboard → Developers** (session-authenticated; keys can
never be minted with an API key). Present the key as:

```
Authorization: Bearer cf_live_...
```

or `X-API-Key: cf_live_...`. Keys are stored as SHA-256 hashes only; the
secret is shown once. Scopes: `read` (GET only) and `execute` (GET +
actions). Keys may be bound to one workspace (membership re-checked per
request) or personal scope. Revocation and expiry take effect immediately.
Browser applications must use Supabase session auth, not developer keys.

Processing quota is your account's existing ClipForge allocation, shared
across all your keys and enforced at job submission (`402 quota_exceeded`).

## Quickstart

```bash
export BASE="https://clipforge-ai-ava2lon.vercel.app/api/v1"
export KEY="cf_live_..."   # from Dashboard → Developers

# 1. Create a project
curl -s -X POST "$BASE/projects" -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -d '{"title":"Launch clips"}'

# 2. (Optional) register a public source URL, or upload bytes via
#    POST /sources/upload-url {project_id, filename} -> PUT to upload_url.

# 3. Submit a clipping job (idempotent: same key returns the same job)
curl -s -X POST "$BASE/jobs" -H "Authorization: Bearer $KEY" \
  -H "Idempotency-Key: launch-001" -H "Content-Type: application/json" \
  -d '{"project_id":"<uuid>","media_url":"https://example.com/video.mp4","clip_prompt":"best business advice","aspect_ratio":"9:16"}'
# -> 202 { data: { job: { id, project_id, status, worker_job_id } } }

# 4a. Poll status, then fetch clips
curl -s "$BASE/jobs/<job-uuid>"        -H "Authorization: Bearer $KEY"
curl -s "$BASE/jobs/<job-uuid>/clips"  -H "Authorization: Bearer $KEY"

# 4b. ...or subscribe a webhook (POST /webhooks) for job.completed /
#     clips.generated instead of polling. Also pollable: GET /events.

# 5. Render a clip with Studio edit settings
curl -s -X POST "$BASE/renders" -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -d '{"job_id":"<uuid>","clip_filename":"clip-01.mp4","settings":{ ...editor settings... }}'
curl -s "$BASE/renders/<job-uuid>/<edit-id>" -H "Authorization: Bearer $KEY"
curl -OJ "$BASE/renders/<job-uuid>/<edit-id>/download" -H "Authorization: Bearer $KEY"
```

Python (stdlib example client; verify webhooks with the function below):

```python
import json, urllib.request

def call(method, path, body=None, key="cf_live_..."):
    req = urllib.request.Request(BASE + path, method=method,
        data=json.dumps(body).encode() if body else None,
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req) as r:
        return json.load(r)

job = call("POST", "/jobs", {"project_id": PID, "media_url": URL})["data"]["job"]
```

TypeScript: use `ClipForgeClient` from `src/lib/developer/client.ts`
(typed, dependency-free, Node >= 18 server-side) — covered by
`e2e/developer-platform-phase12.spec.ts`.

## Errors and rate limits

Envelope: `{ "error": { "code", "message", "correlation_id", "retryable"? } }`.
Codes: `unauthorized`, `insufficient_scope`, `forbidden`, `not_found`,
`validation_error`, `conflict`, `rate_limited`, `quota_exceeded`,
`migration_pending`, `upstream_unavailable`, `internal_error`.
Every response carries `X-Correlation-ID`; include it in support reports.
Rate limit: per-key window (`CLIPFORGE_API_RATE_PER_MINUTE`, default 120)
with `X-RateLimit-Limit`/`X-RateLimit-Remaining`; `429` includes
`Retry-After: 60`. Lists accept `limit` (max 200) and `offset`.

## Webhooks

Events: `source.received`, `job.created`, `job.started` (reserved; emitted
where wired), `job.completed`, `job.failed`, `clips.generated`,
`render.started`, `render.completed`, `render.failed`, `export.completed`,
`publishing.completed`, `publishing.failed`, `analytics.updated`,
`approval.required`, `approval.completed`, `test.ping` (dashboard/API test
only). Envelope:
`{ id, type, api_version, timestamp, workspace_id, project_id,
resource_type, resource_id, status, correlation_id, data }`.

Delivery is **at-least-once** and asynchronous — dedupe on `id`. Each POST
carries `ClipForge-Signature: t=<unix>,v1=<hex>` where
`v1 = HMAC-SHA256(secret, "{t}.{rawBody}")`, plus `ClipForge-Event-Id` and
`ClipForge-Event-Type`. Verify with a 5-minute tolerance; allow the
previous secret for 24 h after rotation.

```python
import hashlib, hmac, time

def verify(secret: str, raw_body: bytes, header: str) -> bool:
    parts = dict(p.split("=", 1) for p in header.split(",") if "=" in p)
    t = int(parts["t"])
    if abs(time.time() - t) > 300: return False
    expected = hmac.new(secret.encode(), f"{t}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, parts["v1"])
```

Retries: 6 attempts, exponential backoff (60s → 4h + jitter), then `dead`;
redeliver manually via `POST /webhook-deliveries/{id}/redeliver` or the
dashboard. Endpoints must be public HTTPS (port 443, no IP literals or
metadata hosts); redirects are never followed. An empty events list means
all events.

## Automation platforms (n8n / Make / Zapier-compatible)

No native nodes are published; these patterns use only this API:

- **Trigger (n8n Webhook/Make webhook module):** point a ClipForge webhook
  endpoint at your automation's webhook URL; verify the signature with the
  snippet above; dedupe on event `id`.
- **Polling trigger:** schedule `GET /api/v1/events?type=job.completed`
  with `Authorization: Bearer <key>`.
- **Actions:** HTTP Request nodes calling `POST /projects`, `POST /jobs`
  (always send a stable `Idempotency-Key`), `GET /jobs/{id}/clips`,
  `POST /renders`, `GET /exports?job_id=...`. Retry only on `429`/5xx with
  backoff; never retry a job submission without the same idempotency key.

## Versioning

`api_version` is the `YYYY-MM-DD` date of the contract. Additive fields and
new endpoints may appear within a version; breaking changes ship under a
new version value and are announced in this file's changelog.

### Changelog
- `2026-12-14` — Phase 12 initial public API (`/api/v1`), developer keys,
  signed webhooks with outbox delivery.

## Operational notes

- Until an operator applies `supabase/migrations/workspace_phase10.sql`
  then `supabase/migrations/developer_platform_phase12.sql`, developer
  endpoints return `503 migration_pending`. The rest of ClipForge is
  unaffected.
- Webhook delivery requires the server env
  `CLIPFORGE_WEBHOOK_ENCRYPTION_KEY` (32-byte hex/base64) and a scheduler
  ticking `GET|POST /api/cron/webhooks` with `Authorization: Bearer
  $CRON_SECRET` (same pattern as the publishing cron).
- Optional: `CLIPFORGE_API_KEY_PEPPER` (extra key-hash pepper; set before
  creating keys, changing it invalidates existing keys),
  `CLIPFORGE_API_RATE_PER_MINUTE` (default 120).
