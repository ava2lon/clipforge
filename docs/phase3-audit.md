# Phase 3 audit — Studio editor

## Canonical editor decision

`StudioEditor` (`src/features/editor/studio-editor.tsx`, route
`/dashboard/studio/[id]/editor`) is canonical. It is the only editor wired to
the real backend contract: worker manifest, saved edit versions, Remotion
render + polling, and authenticated download proxy. The legacy `ClipEditor`
(route `/dashboard/editor/[id]`) reads Supabase `clips` rows and posts exports
to an unrelated gateway URL; nothing links to it. It is left in place to
preserve the route, but no new work goes there.

## Reused as-is

- `adapters/clip-edit-adapter.ts` manifest parser and payload mapping (extended, not replaced)
- `hooks/use-edit-render-status.ts` bounded polling (backoff, Retry-After, abort on unmount, 45-min cap)
- Render submission reconciliation (uncertain-outcome recheck, duplicate-render guard)
- Unsaved-change protection (`beforeunload` + internal-navigation guard)
- `/api/studio` proxy routes: per-request signed-URL resolution for downloads and
  Brand Kit logos, ownership checks, edit persistence to `studio_clip_edits`

## Gaps closed in Phase 3

- Phase 2 render settings were typed in the payload but unreachable in the UI
  and dropped by the draft adapter (`ClipEditDraft` had no such fields)
- No transcript search; word rows were not timestamp-labelled
- Preview showed only the crop: no caption approximation, safe-area guides, or
  manual-focus indication; native + custom play controls both rendered
- Timeline trim required sliders; no draggable in/out handles or playhead slider
- No client-side validation surface before save (backend errors only)
- Clip switching discarded unsaved edits without asking (button, not anchor)
- No B-roll visibility in the editor (manifest placements were not parsed)

## Deliberately not built

- New B-roll placement creation: assets and keywords are chosen at job
  creation; the editor lacks an asset catalogue API, so placements are shown
  and can be disabled (`broll_placements: []`), but not authored here
- Stale-write versioning beyond one-version-per-save: the backend creates a
  new edit version per save and has no compare-and-swap field; the editor
  prevents concurrent saves and always renders the latest saved version
