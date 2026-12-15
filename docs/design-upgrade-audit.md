# Enterprise design upgrade — audit and staged plan (pre-implementation)

## Page inventory (routes → implementation)

| Route | Implementation | Header state before |
|---|---|---|
| `/` + `(marketing)/*` | Landing redesign (PR #43) + marketing components | Premium; reused as-is |
| `(auth)/login|register|forgot-password`, `/api/auth/update-password` | PR #43 auth redesign + Supabase | Premium; reused as-is |
| `(app)/dashboard` | `features/dashboard/dashboard-overview` | Uppercase mono `Workspace Console`, skeleton inline |
| `(app)/dashboard/projects` | page-level client component | Sentence case h2 inside card header |
| `(app)/dashboard/upload` | `features/upload/upload-workflow` | Uppercase mono h2; "Mercā Video Engine" metadata |
| `(app)/dashboard/clips` | `features/clips/clip-grid` | Sentence-case h1 (mobile icon chip) |
| `(app)/dashboard/studio/[id]/editor`, `editor/[id]` | `features/editor/studio-editor` (large) | Internal panels; structural changes out of scope |
| `(app)/dashboard/brand-kit` | `features/brand-kit` | Uppercase mono h1 |
| `(app)/dashboard/marketplace(+[id])` | `features/marketplace` (own headers) | Feature-owned |
| `(app)/dashboard/agent` | `features/agent/agent-workspace` (own header) | Feature-owned |
| `(app)/dashboard/analytics`, `(app)/analytics` | `features/analytics` | Uppercase mono h1/h2 (duplicated routes) |
| `(app)/dashboard/publishing` | `features/publishing` | Uppercase mono h1 |
| `(app)/billing` | `features/billing` | Uppercase mono h2 |
| `(app)/dashboard/workspace(+clients,accept)` | `features/workspaces`, invitations | Feature-owned |
| `(app)/dashboard/reviews` | collaboration reviews | Feature-owned |
| `(app)/dashboard/developers` | `features/developer` | Feature-owned |
| `(app)/dashboard/settings` | page-level | Uppercase mono h2 |
| `(app)/projects/[id]` | project detail | Feature/page-owned |

## Findings

1. Tailwind v4 `@theme` tokens exist (emerald/teal primary, OKLCH surfaces) but
   components overwhelmingly hardcode `neutral-800/900/950` and `emerald-*`,
   so token changes don't propagate and surfaces drift per page.
2. Page headings are ad-hoc: most use `font-black uppercase font-mono` (the
   legacy "engine" look); clips/projects use sentence case. No shared
   PageHeader, EmptyState, or Skeleton components (each page hand-rolls them).
3. `CardDescription` renders in mono; button focus ring is 1px; inputs use
   neutral ring. Motion is minimal (good); reduced-motion already honored.
4. App header contains non-functional controls: a "Search Workspace…" ⌘K
   button that does nothing and a bell button with a fake activity dot.
   These must become real links or be removed.
5. `(app)/layout` route-title map falls back to "Workspace Console" for most
   routes (brand-kit, marketplace, agent, publishing, billing, workspace,
   developers, analytics, reviews).
6. Brand leakage: page metadata still says "Mercā Video Engine" on dashboard
   and upload.
7. Dark-only architecture (`color-scheme: dark`, hardcoded dark surfaces):
   a light mode is not a token flip; it is deferred (dark-first decision).

## Staged plan (this PR)

1. Design tokens: soften body background mesh, add scrollbar/focus base
   styles, surface utility aliases. No token renames (existing classes keep working).
2. UI primitives: token-aligned button/card/input/badge/tabs (focus rings,
   hover/active states); `CardDescription` sentence case.
3. New shared components: `PageHeader`, `EmptyState`, `SkeletonBlock`.
4. App shell: grouped sidebar (Create / Produce / Manage) with sentence-case
   labels and active indicator; header with functional links
   (Find a project → projects, Review queue → reviews); complete route titles.
5. Page headers standardized via `PageHeader` on dashboard, upload, brand-kit,
   analytics (both routes), publishing, billing, settings, clips, projects;
   "Mercā" metadata replaced with ClipForge.
6. Landing/auth/editor internals: audited, reused as-is (token/global improvements
   apply automatically); no structural rewrite.
7. Verify: typecheck, production build, existing e2e specs (CI), pure-policy
   checks. No browser is available on the verification host, so screenshots
   are not captured; layout risk is contained by CSS-class-only changes.

## Implementation outcome (this branch)

- Implemented as staged above: token-aligned primitives, grouped sidebar with
  `mobile` prop (fixes the pre-existing empty mobile drawer — the desktop
  aside was `hidden lg:flex` inside the mobile sheet), functional header
  links (Find a project → `/dashboard/projects`; Review queue →
  `/dashboard/reviews`; fake activity dot removed), complete route-title map,
  `PageHeader`/`EmptyState`/`SkeletonBlock`/`LoadingPanel`/`ErrorNotice`
  shared components, and `PageHeader` standardization on dashboard, upload,
  brand-kit, analytics (both routes), publishing, billing (unauthenticated
  branch), settings, clips, projects, workspace clients, and the editor
  mobile header. "Mercā Video Engine" metadata/comments removed.
- Marketing subpages (blog/docs/features/pricing) received a heading-token
  pass only (mono/black/uppercase headings → semibold sentence case); the
  PR #43 landing page and auth screens are reused unchanged apart from the
  global token/focus improvements.
- Deliberately unchanged: Studio/feature internals (marketplace, agent,
  workspace, developers, reviews own their headers), feature components'
  internal empty/error states (adopting the new shared components there is a
  follow-up), light mode (deferred — see Finding 7), and all API/auth/data
  behavior. No new dependencies.
