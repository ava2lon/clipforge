---
title: ClipForge Media API
emoji: 🎬
colorFrom: purple
colorTo: blue
sdk: docker
app_port: 7860
pinned: false
---

# ClipForge Media API

FastAPI service for ClipForge. Requires `CLIPFORGE_API_KEY` in Space secrets and a persistent external asset store for production.

## Endpoints
- `GET /health`
- `POST /api/clip` — enqueue processing for a publicly fetchable source URL
- `GET /api/job/{id}` — poll job state
- `GET /api/export/{clip_id}` — download rendered MP4

## Current MVP limitations
- Jobs and generated media live in process memory / ephemeral Space disk. A restart or scale-to-zero can lose them.
- WhisperX is optional and is not installed in the base image. Add a compatible Torch + WhisperX build and configure HF model access before enabling transcription.
- PySceneDetect is installed; FFmpeg renders scene-based vertical candidates.
- Auto-Editor and Remotion are integration points for the next rendering iteration, not yet wired into this worker.
- Production deployment must move job state and assets to durable storage (e.g. Supabase/Postgres + object storage) and use a durable queue/worker model.

Never expose `CLIPFORGE_API_KEY` to browser code. Call this API through Vercel server routes.
