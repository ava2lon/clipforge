# Frontend Restructuring — Stage 1 Repository Audit

**Repository:** `ava2lon/clipforge`  
**Branch audited:** `main`  
**Audited head:** `beb43b689dd1fdf35c05f7dcf754a4164da93f13`  
**Audit branch:** `frontend/restructure-stage-1-audit`  
**Date:** 2026-11-29  
**Scope:** Routes, frontend composition, API integration, state ownership, dependencies, tests, and migration risks.

## 1. Executive summary

The repository is an existing Next.js App Router application, not a blank frontend. It already contains an authenticated dashboard shell, upload and URL-ingestion workflow, Supabase-backed clip grid, and a dedicated Studio editor route. The restructuring must preserve these working flows and evolve them incrementally.

The highest-priority gaps are:

1. The sidebar links to Projects, Analytics, and Billing paths for which the expected page files were not found in the audited route group.
2. Project creation is embedded in the upload workflow; there is no standalone Projects list page at the expected route.
3. Dashboard cards include derived or hard-coded operational values that are not live infrastructure measurements.
4. Settings currently simulates saving and OAuth connection actions; connection state is hard-coded in the UI.
5. Upload workflow owns project loading/creation, source selection, upload, B-roll upload, job submission, polling, and status UI in one large component.
6. Studio editor already supports manifest loading, clip selection, preview, trim controls, editable word-level captions, settings, edit save, render polling, and download. It is a valuable foundation and should be refactored in place.

No production behavior was changed during this audit.

## 2. Repository and framework baseline

### Confirmed dependencies

From `package.json`:

- Next.js `16.2.6`
- React / React DOM `19.x`
- TypeScript `5.9.x`, strict mode enabled
- Tailwind CSS `4.x`
- Supabase JS `2.x` and `@supabase/ssr`
- TanStack Query `5.x`
- Zustand `5.x`
- Radix UI primitives
- Framer Motion
- Lucide React
- Playwright `1.56.x`

### Available scripts

- `npm run dev`
- `npm run build`
- `npm run start`
- `npm run typecheck`
- `npm run test:e2e`

There is no unit-test or component-test script in the audited package manifest. A package lockfile was not established by the files inspected in this audit; dependency installation currently uses `npm install` in the authenticated E2E workflow.

### Global application setup

- `src/app/layout.tsx`: root metadata, Geist fonts, viewport, global CSS, and Providers.
- `src/app/globals.css`: Tailwind v4 theme tokens and dark visual system.
- `src/providers/providers.tsx`: ThemeProvider and TanStack Query provider. Query defaults use 60-second stale time, five-minute garbage collection, one query retry, no automatic mutation retry, and reconnect refetch.
- `tsconfig.json`: strict TypeScript and `@/* -> ./src/*` alias.
- `next.config.ts`: React strict mode and one Unsplash remote image pattern.

## 3. Route inventory

The route group inspected is `src/app/(app)/dashboard`.

| Route | File | Observed feature | Audit status |
|---|---|---|---|
| `/dashboard` | `src/app/(app)/dashboard/page.tsx` | DashboardOverview | Present |
| `/dashboard/upload` | `src/app/(app)/dashboard/upload/page.tsx` | UploadWorkflow | Present |
| `/dashboard/clips` | `src/app/(app)/dashboard/clips/page.tsx` | ClipGrid | Present |
| `/dashboard/studio/[id]/editor` | `src/app/(app)/dashboard/studio/[id]/editor/page.tsx` | StudioEditor | Present |
| `/dashboard/settings` | `src/app/(app)/dashboard/settings/page.tsx` | Settings and integration cards | Present |
| `/dashboard/projects` | Expected page path not found | Project management | Missing at audited path |
| `/dashboard/projects/[id]` | Expected page path not found | Project detail | Missing at audited path |
| `/dashboard/analytics` | Expected page path not found | Analytics | Missing at audited path |
| `/dashboard/billing` | Expected page path not found | Billing | Missing at audited path |
| `/dashboard/editor/[id]` | Expected page path not found | Legacy/editor destination | Missing at audited path |

A GitHub 404 for the expected path is evidence that the file is not present at that path, not proof that no alternate route or rewrite exists. Verify route behavior against the deployed application before changing links.

## 4. Application shell and navigation

### Files inspected

- `src/app/(app)/layout.tsx`
- `src/components/app/app-sidebar.tsx`
- `src/components/app/app-header.tsx`

### Current implementation

- The authenticated app layout is a client component.
- It owns mobile sidebar open state and derives the page title from pathname prefixes.
- It renders a desktop sidebar, mobile Sheet drawer, sticky header, and constrained main content.
- Sidebar entries currently include Dashboard Overview, Video Ingestion, Project Clusters, AI Generated Clips, Pipeline Analytics, Billing & Subscriptions, and Engine Settings.
- Header contains a command-search button and notification button without functional handlers, plus an ingestion shortcut.
- Sidebar's lower panel displays a fixed “Compute Node Ready” state and descriptive infrastructure claims.

### Migration actions

- Retain the existing shell and responsive Sheet implementation.
- Move navigation metadata into a single typed configuration.
- Align labels with product language: Overview, Projects, Create clips, My clips, Editor, Settings, Billing & usage.
- Hide or mark unavailable destinations until their routes and actual functionality exist.
- Replace fixed infrastructure claims with neutral application help/status, or real telemetry only after a source is wired.
- Add breadcrumbs and consistent page-header composition without duplicating page titles.
- Wire command search and notifications only when real functionality exists; otherwise remove the inert affordances.

## 5. Feature and component inventory

| Feature | File | Current responsibility | Restructuring direction |
|---|---|---|---|
| Dashboard | `src/features/dashboard/dashboard-overview.tsx` | Supabase profile, projects/jobs, clips, counts, quota, realtime updates | Split data access from presentation; remove fabricated metrics and static logs |
| Upload | `src/features/upload/upload-workflow.tsx` | Project list/create, source mode, file/URL validation, upload, B-roll, job submit, polling, status | Split into project selector, source picker, configuration, submit controller, and job status |
| Clips | `src/features/clips/clip-grid.tsx` | Query user-owned clips, grid, download action | Extract clip card/list, add supported filters, use authorized artifact routes |
| Editor | `src/features/editor/studio-editor.tsx` | Manifest, preview, trim, caption timeline/editor, settings, save/render/poll/download | Preserve behavior; split state/adapters/components and improve desktop workspace |
| Settings | `src/app/(app)/dashboard/settings/page.tsx` | Local workspace name state and integration cards | Remove simulated persistence and fake provider state; implement only backed settings |

### Confirmed Studio editor behavior

The existing editor is more capable than a static mockup. It currently:

- Loads a job clip manifest.
- Selects among generated clips.
- Plays an authenticated clip endpoint.
- Provides trim in/out sliders.
- Provides a clickable caption timeline.
- Allows word-level caption text and timestamp editing.
- Adds/removes caption words.
- Configures aspect ratio, caption style/position, transition, transition duration, and one of four backend template values.
- Saves edit settings and submits render.
- Polls queued/running render state.
- Displays persistence warnings and downloads completed MP4 output.
- Shows returned score factors and score reasons.

The current editor is not yet the complete multi-track, multi-panel editor in the restructuring target. B-roll placement, active-speaker controls, and audio controls must not be added unless the backend contract supports them.

## 6. Backend API integration inventory

The following frontend route handlers were inspected:

| API route | Method(s) observed | Responsibility |
|---|---|---|
| `/api/studio/jobs` | POST | Authenticated job creation, project ownership, quota reservation, worker submission |
| `/api/studio/jobs/[id]` | GET | Authenticated job status and artifact handling |
| `/api/studio/jobs/[id]/manifest` | GET | Authenticated manifest retrieval after project ownership check |
| `/api/studio/jobs/[id]/clips/[filename]/edits` | POST | Validate and save clip edit; persist metadata |
| `/api/studio/jobs/[id]/edits` | GET | List durable edit records with temporary backend fallback |
| `/api/studio/jobs/[id]/edits/[editId]` | GET, POST | Read edit/render state and submit render |
| `/api/studio/jobs/[id]/edits/[editId]/download` | GET | Authorized durable signed download or temporary backend download |
| `/api/upload` | POST | Signed upload initialization (referenced by UploadWorkflow) |
| `/api/upload/complete` | POST | Finalize uploaded source (referenced by UploadWorkflow) |

### Security and persistence behavior observed

- Protected routes use the server Supabase client and `auth.getUser()`.
- Job and edit routes verify ownership through the associated project.
- The job submission route validates aspect ratio, caption style/position, transition, prompt length, project ownership, and source URL constraints.
- The job route reserves quota using a server/admin client and links the deterministic worker ID.
- Manifest and edit endpoints return no-store/private response headers.
- Edited artifacts are stored in the private `generated-clips` bucket when within the current 50 MB limit.
- Temporary backend download remains a fallback when durable storage is unavailable.
- Signed download URLs are short-lived.
- Supabase job UUID and backend worker ID must remain distinct.

### Contract constraints for frontend refactor

- Keep API payload names such as `trim_start`, `trim_end`, `aspect_ratio`, `caption_style`, `caption_position`, `transition_duration`, and `brand_template` inside the adapter boundary.
- Do not invent endpoints for project details, publishing, analytics, or brand-kit persistence.
- Keep job submission idempotency and quota reconciliation intact.
- Treat browser network timeouts as ambiguous outcomes, not proof of failure.
- Do not move privileged service credentials to client code.
- Use fresh authorized download endpoints; do not persist signed URLs as permanent clip URLs.

## 7. Data and state ownership

### Observed state

- Root theme/query state: `src/providers/providers.tsx`.
- App shell mobile drawer: `src/app/(app)/layout.tsx`.
- Upload/project/job workflow: local React state in `UploadWorkflow`.
- Dashboard data: local React state plus direct browser Supabase queries and realtime subscription.
- Clip library: local React state plus direct browser Supabase query.
- Editor: local React state in `StudioEditor`, with API fetch calls embedded in the component.
- Settings: local React state only; save/connect handlers are simulated.

### Recommended target

- Keep ephemeral UI state local to the feature.
- Use TanStack Query for server state where it simplifies cache, invalidation, and request lifecycle.
- Do not introduce Zustand globally merely because it is installed; use it only if editor state sharing across independently mounted panels requires it.
- Put runtime schemas and API payload conversion in feature adapters.
- Keep a single serializable editor draft as the canonical source for transcript/timeline/property controls.
- Do not duplicate Supabase authorization rules in client-side filtering; rely on server checks and RLS.

## 8. Test inventory and gaps

### Existing

- `playwright.config.ts`: one worker, no retries, trace/screenshot/video retained on failure, long timeout for full media lifecycle.
- `e2e/authenticated-lifecycle.spec.ts`: sign-in, project auto-provisioning, file upload, job submission, status polling, artifact persistence, manifest, edit save, render, persisted download, MP4 signature validation.
- `.github/workflows/authenticated-studio-e2e.yml`: manually triggered authenticated lifecycle workflow; dedicated credentials are required; source video capped at 50 MB; diagnostics retained for seven days.
- Package scripts expose `typecheck`, `build`, and `test:e2e`.

### Gaps

- No unit/component test runner or scripts were found in the inspected package manifest.
- No route-level component test inventory was established.
- Full E2E is quota-consuming and intentionally manual.
- The last known E2E lifecycle had not yet achieved a verified end-to-end pass in the project history.
- CI/build status for the latest main head must be checked before code changes are merged.

## 9. Risk register

| Priority | Risk | Evidence | Control |
|---|---|---|---|
| P0 | Existing authenticated media lifecycle regresses | Upload and editor components own multi-step workflows | Preserve API routes; use dedicated lifecycle E2E |
| P0 | Quota reservation or duplicate jobs regress | Job API contains reservation and deterministic worker ID logic | No job submission rewrite in UI restructuring; test ambiguous responses |
| P0 | Cross-user access or storage leaks | Private storage and owner checks are part of existing routes | Keep server checks/RLS and authorized signed downloads |
| P1 | Broken navigation destinations | Sidebar links to route files not found at expected paths | Route inventory and navigation tests |
| P1 | Fake operational state is presented as real | Static dashboard logs, derived “nodes” and storage meter; static sidebar readiness claim | Remove unsupported metrics or connect real data source |
| P1 | Project workflow remains fragmented | Project creation exists only in upload workflow | Add Projects page and reusable project feature |
| P1 | Upload component becomes difficult to maintain | One component handles multiple workflows and many local states | Split by responsibility without changing API semantics |
| P1 | Editor changes lose saved settings | Editor has distinct save/render/persistence behavior | Canonical edit model, adapter, tests |
| P2 | UI advertises incomplete integrations | Settings uses simulated handlers and hard-coded connection state | Hide or label unavailable until real integration exists |
| P2 | Duplicate server-state caches | Direct fetch/Supabase and TanStack Query coexist | Introduce query hooks incrementally where beneficial |

## 10. File-by-file migration backlog

### Stage 2 — shell and project management

1. `src/components/app/app-sidebar.tsx`
   - Replace hard-coded labels with typed route metadata.
   - Hide missing/unimplemented routes.
   - Add accessible active state and current product language.
2. `src/components/app/app-header.tsx`
   - Remove or wire inert command and notification controls.
   - Keep the existing upload shortcut.
   - Add consistent breadcrumb/page context if supported by shell.
3. `src/app/(app)/layout.tsx`
   - Keep the current responsive shell and mobile drawer.
   - Extract route title/breadcrumb configuration.
4. Create `src/app/(app)/dashboard/projects/page.tsx`.
5. Create `src/features/projects/project-list.tsx` (or equivalent repository convention).
   - List only the authenticated user's projects.
   - Add project creation with name validation.
   - Link to upload with selected project context only after query-param selection is wired.
   - Do not add destructive deletion.

### Stage 3 — ingestion and processing

1. `src/features/upload/upload-workflow.tsx`
   - Extract project selector/creation into a shared Projects feature.
   - Extract source selection and validation.
   - Extract processing configuration.
   - Extract job status/polling.
   - Preserve upload, URL, B-roll, quota, and idempotency semantics.
2. Add schemas/adapters for the existing API contract.
3. Add tests for URL/file validation and ambiguous job submission.

### Stage 4 — clip library

1. `src/features/clips/clip-grid.tsx`
   - Extract reusable clip card.
   - Replace direct unguarded URL download with authenticated artifact route behavior where available.
   - Add only supported filters and sorting.
2. Connect clip actions to the existing Studio route.

### Stage 5 — Studio editor

1. `src/features/editor/studio-editor.tsx`
   - Extract manifest/edit API adapter.
   - Define canonical edit draft matching actual API settings.
   - Extract preview, transcript/caption editor, timeline, property panel, render status.
   - Keep trim and caption behavior.
   - Add unsaved-change protection and stale-write protection only when API supports it.
2. Keep API routes unchanged unless a separate contract change is justified and tested.

### Stage 6 — settings, brand kit, publishing, analytics

1. `src/app/(app)/dashboard/settings/page.tsx`
   - Remove simulated save and fake OAuth behavior.
   - Show only backed settings and real connection state.
2. Add brand kit, publishing, analytics only with actual data models, storage policy, and provider APIs.
3. Do not expose nonfunctional routes in navigation.

### Stage 7 — hardening

- Add unit/component test runner and tests.
- Retain the manually triggered real-video E2E.
- Add accessibility and responsive regression checks.
- Verify deployment readiness and production smoke tests.

## 11. Recommended first implementation increment

After this audit, the first code increment should be the **Projects foundation**:

- Add a standalone `/dashboard/projects` page and project list/create feature.
- Extract project loading and project creation from `UploadWorkflow` into a reusable project hook/component.
- Keep upload's project selector working and allow a project to be preselected from a safe project route.
- Add navigation to Projects.
- Do not add project deletion or alter the jobs, quota, or media ingestion APIs.

This is the smallest coherent increment that advances the target information architecture while reducing duplication and preserving the current upload flow.

## 12. Verification checklist

Before merging any implementation increment:

- [ ] `npm run typecheck`
- [ ] `npm run build`
- [ ] Project creation and ownership test
- [ ] Upload page loads with existing projects
- [ ] Upload page no-project state creates a project
- [ ] File upload path remains intact
- [ ] Public URL ingestion path remains intact
- [ ] Job submission and quota behavior remain intact
- [ ] Existing Studio editor route still loads manifest and saves/renders edits
- [ ] Responsive navigation and keyboard accessibility reviewed
- [ ] CI deployment/build status verified
