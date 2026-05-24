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
