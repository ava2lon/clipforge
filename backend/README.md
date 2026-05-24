# FastAPI worker service blueprint

This repository focuses on the Vercel-hosted Next.js frontend. The backend should run as a separate Dockerized FastAPI service, deployable to a CPU Hugging Face Space or another container runtime.

## Services

- FastAPI gateway: validates requests, authenticates JWTs, creates Supabase rows, and queues jobs.
- Redis queue: holds `queued`, `processing`, `transcribing`, `detecting_highlights`, `rendering`, `completed`, and `failed` states.
- Stateless workers: download source media, run FFmpeg normalization, Faster-Whisper transcription, highlight scoring, subtitle burn-in, smart crop, and export upload.
- WebSocket server: emits job progress events consumed by `src/hooks/use-job-socket.ts`.

## Core endpoints

- `POST /api/upload`
- `POST /api/clip`
- `GET /api/job/{id}`
- `GET /api/export/{id}`

Workers should persist source files and exports in Supabase Storage or another signed URL capable object store. Keep FFmpeg processing sandboxed with strict file size, duration, codec, and timeout validation.
