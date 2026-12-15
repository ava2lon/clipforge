# ClipForge Animation System

Premium, centralized motion system for the ClipForge frontend (Next.js 16 / React 19 / TypeScript). No new dependencies were added; animations are additive wrappers and utilities only — no business logic, API contracts, auth, or Studio internals were changed.

## Audit findings (before this change)

- `framer-motion@^12.23.26` was already declared in `package.json` (compatible with React 19) but had **zero imports** anywhere in `src/` — installed but unused.
- `tailwindcss-animate` is not installed, so the `animate-in` / `fade-in-0` / `slide-in-from-*` classes used by `src/components/ui/sheet.tsx` (mobile drawer) were **dead classes** with no working animation.
- `src/app/globals.css` already had a global `prefers-reduced-motion` kill-switch.
- No Dialog/Popover/Tooltip/DropdownMenu primitives exist (only badge, button, card, input, label, progress, separator, sheet, slider, tabs). No toast system exists; none was built (out of scope).
- `ui/progress.tsx` already transitions width (`transition-all duration-300`); `ui/button.tsx` already has hover/active-scale transitions.
- The sidebar has no collapse feature, so none was invented (no mock controls).

## Infrastructure

### CSS tokens and keyframes (`src/app/globals.css`)

- Duration tokens: `--duration-fast: 120ms`, `--duration-normal: 220ms`, `--duration-slow: 380ms`.
- Easing tokens: `--ease-emphasis: cubic-bezier(0.22, 1, 0.36, 1)`, `--ease-standard: cubic-bezier(0.4, 0, 0.2, 1)`.
- A `tailwindcss-animate`-compatible subset implemented in plain CSS: `.animate-in` / `.animate-out`, `.fade-in-0`, `.fade-out-0`, `.zoom-in-95`, `.zoom-out-95`, `.slide-in-from-{top,bottom,left,right}`, `.slide-out-to-{top,bottom,left,right}`, composed via `--cf-enter-*` / `--cf-exit-*` custom properties and the `cf-enter` / `cf-exit` keyframes. This makes the existing Sheet (mobile drawer) classes functional.
- `.skeleton-shimmer`: background-position shimmer sweep (`cf-shimmer`, 1.6s linear) used by the shared `SkeletonBlock`.

### JS tokens (`src/lib/motion.ts`)

Framer Motion mirrors of the CSS tokens (durations in seconds): `MOTION_DURATIONS {fast: 0.12, normal: 0.22, slow: 0.38}`, `EASE_EMPHASIS`, `EASE_STANDARD`, plus reusable variants `fadeUpVariant`, `staggerContainerVariant` (60ms stagger), `staggerItemVariant`.

### Primitives (`src/components/motion/motion-primitives.tsx`)

- `MotionProvider` — mounts Framer Motion `MotionConfig reducedMotion="user"` so transform/layout animations automatically respect the OS setting. Mounted in the root layout inside the existing `Providers`.
- `Reveal` — scroll-triggered fade/rise entrance, runs once (`whileInView`, 80px viewport margin), slow duration.
- `Stagger` / `StaggerItem` — coordinated list/card entrances.
- `AnimatedCounter` — count-up on first view via rAF-driven `animate()`; renders the final value instantly under reduced motion.
- All animations use transform/opacity only.

## Pages and components updated

- **App shell** (`src/app/(app)/layout.tsx`): page content now enters with a Framer Motion fade/rise keyed by pathname (replaces the previous static `animate-in fade-in` classes, which had no CSS backing).
- **Sidebar** (`src/components/app/app-sidebar.tsx`): active-item indicator is now a shared-layout `motion.span` (`layoutId`, separate IDs for desktop/mobile instances that can both be mounted) that slides between nav items.
- **Loading states** (`src/components/app/states.tsx`): `SkeletonBlock` now uses `.skeleton-shimmer` instead of `animate-pulse`.
- **Authentication** (`src/features/auth/auth-card.tsx`): shared sign-in / sign-up / password-recovery card enters with a fade/rise on mount.
- **Landing page** (`src/components/marketing/landing-page.tsx`): hero copy reveal; section-header reveals for capabilities, workflow, and use cases; staggered capabilities and use-case card grids; workflow steps reveal; technology/reliability and final-CTA reveals.
- **Projects** (`src/app/(app)/dashboard/projects/page.tsx`): staggered project-card entrances and an animated empty state.

## Deliberately untouched

- **Studio editor internals** (timeline, preview, panels, playback): no decorative animation was added where it could interfere with playback, timeline precision, or editing performance, per the task constraints.
- Feature-owned internals (clip library grid, marketplace, dashboard overview) were not restructured; only page shells and page-level applications were animated.
- No new dependencies: the frontend repo has no committed lockfile (known Phase 16 blocker), so adding pins could not be verified from the build host. The system reuses the already-declared `framer-motion`.
- No toast system (none exists) and no sidebar collapse (feature does not exist).

## Accessibility and performance

- `prefers-reduced-motion` is respected three ways: the pre-existing global CSS kill-switch in `globals.css`, Framer Motion `reducedMotion="user"` via `MotionProvider`, and an explicit check in `AnimatedCounter`.
- Animations are transform/opacity based; skeletons animate `background-position` only.
- Entrances run once (`once: true`) to avoid repeat work during scrolling; layout animations are limited to the small sidebar indicator.
- Keyboard navigation and focus styles are unchanged.

## Known limitations

- Tailwind v4 `duration-*` utilities set transition-duration only, so the Sheet's `data-[state=open]:duration-500` does not lengthen the CSS enter animation (it runs at `--duration-normal`, 220ms). Acceptable and already the common case for drawers.
- No browser is available on the development host, so no screenshots or Playwright run were produced locally; CI runs Playwright discovery on PRs.
- `AnimatedCounter` is available as a primitive but was not retrofitted into every metric widget in existing feature components, to avoid restructuring feature internals in this pass.

## Verification

- `npm run typecheck` (TypeScript, whole project).
- Production build with placeholder Supabase env vars: `npx next build --webpack`.
- Exact results are recorded in the PR/completion report for this change.
