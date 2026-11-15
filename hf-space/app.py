import os
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from starlette.responses import FileResponse

APP_DIR = Path(os.getenv("CLIPFORGE_DATA_DIR", "/tmp/clipforge"))
APP_DIR.mkdir(parents=True, exist_ok=True)
API_KEY = os.getenv("CLIPFORGE_API_KEY", "")
MAX_SOURCE_BYTES = int(os.getenv("MAX_SOURCE_BYTES", str(2 * 1024 * 1024 * 1024)))
JOBS: dict[str, dict[str, Any]] = {}
LOCK = threading.RLock()
app = FastAPI(title="ClipForge Media API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "").split(",") if os.getenv("CORS_ORIGINS") else [],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


class ClipRequest(BaseModel):
    projectId: str
    workspaceId: str
    userId: str
    sourceUrl: str = Field(min_length=8)
    platform: str = "tiktok"
    captionStyle: str = "minimal"
    enableAiCropping: bool = True


def authorize(authorization: str | None):
    if not API_KEY:
        raise HTTPException(503, "CLIPFORGE_API_KEY is not configured")
    if authorization != f"Bearer {API_KEY}":
        raise HTTPException(401, "Invalid API credentials")


def update_job(job_id: str, **fields):
    with LOCK:
        if job_id in JOBS:
            JOBS[job_id].update(fields, updatedAt=int(time.time()))


def download_source(url: str, destination: Path):
    total = 0
    with httpx.stream("GET", url, follow_redirects=True, timeout=httpx.Timeout(60, read=180)) as response:
        response.raise_for_status()
        length = int(response.headers.get("content-length", "0"))
        if length and length > MAX_SOURCE_BYTES:
            raise ValueError("Source exceeds configured MAX_SOURCE_BYTES")
        with destination.open("wb") as output:
            for chunk in response.iter_bytes(1024 * 1024):
                total += len(chunk)
                if total > MAX_SOURCE_BYTES:
                    raise ValueError("Source exceeds configured MAX_SOURCE_BYTES")
                output.write(chunk)
    if total == 0:
        raise ValueError("Downloaded source is empty")


def run_pipeline(job_id: str, payload: ClipRequest):
    workdir = APP_DIR / job_id
    workdir.mkdir(parents=True, exist_ok=True)
    source = workdir / "source.mp4"
    try:
        update_job(job_id, status="downloading", progress=5)
        download_source(payload.sourceUrl, source)
        if shutil.which("ffmpeg") is None or shutil.which("ffprobe") is None:
            raise RuntimeError("FFmpeg and ffprobe must be installed in the Space image")

        update_job(job_id, status="analyzing", progress=15)
        probe = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(source)],
            capture_output=True, text=True, check=True, timeout=60
        )
        duration = float(probe.stdout.strip() or 0)
        if duration <= 0:
            raise ValueError("Could not determine source video duration")

        scenes = []
        try:
            from scenedetect import open_video, SceneManager
            from scenedetect.detectors import ContentDetector
            video = open_video(str(source))
            manager = SceneManager()
            manager.add_detector(ContentDetector())
            manager.detect_scenes(video)
            scenes = [
                {"start": start.get_seconds(), "end": end.get_seconds()}
                for start, end in manager.get_scene_list()
            ]
        except ImportError:
            scenes = [{"start": 0.0, "end": duration}]
        except Exception:
            scenes = [{"start": 0.0, "end": duration}]

        update_job(job_id, status="transcribing", progress=35, sceneCount=len(scenes))
        transcript = []
        try:
            import whisperx
            import torch
            device = "cuda" if torch.cuda.is_available() else "cpu"
            compute_type = "float16" if device == "cuda" else "int8"
            model = whisperx.load_model(os.getenv("WHISPER_MODEL", "small"), device, compute_type=compute_type)
            result = model.transcribe(str(source), batch_size=int(os.getenv("WHISPER_BATCH_SIZE", "4")))
            transcript = result.get("segments", [])
        except ImportError:
            update_job(job_id, warning="WhisperX is not installed; transcription was skipped.")
        except Exception as exc:
            update_job(job_id, warning=f"Transcription unavailable: {str(exc)[:240]}")

        update_job(job_id, status="rendering", progress=60)
        # Initial MVP emits scene-based candidate clips. Rendering is delegated to FFmpeg.
        candidates = []
        target_seconds = int(os.getenv("TARGET_CLIP_SECONDS", "45"))
        for index, scene in enumerate(scenes):
            start = float(scene["start"])
            end = min(float(scene["end"]), start + target_seconds)
            if end - start < 8:
                continue
            clip_id = f"{job_id}-{index + 1}"
            output = workdir / f"{clip_id}.mp4"
            vf = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920"
            subprocess.run(
                ["ffmpeg", "-y", "-ss", str(start), "-i", str(source), "-t", str(end-start),
                 "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
                 "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(output)],
                capture_output=True, text=True, check=True, timeout=max(300, int((end-start)*30))
            )
            candidates.append({
                "id": clip_id, "start": start, "end": end,
                "duration": round(end-start, 2), "file": output.name,
                "downloadUrl": f"/api/export/{clip_id}"
            })
        if not candidates:
            raise RuntimeError("No scenes long enough to create clips. Try a longer source video.")
        update_job(job_id, status="completed", progress=100, clips=candidates,
                   transcript=transcript, sceneCount=len(scenes), duration=duration)
    except Exception as exc:
        update_job(job_id, status="failed", progress=100, error=str(exc)[:500])


@app.get("/health")
def health():
    return {"status": "ok", "service": "clipforge-api", "ffmpeg": bool(shutil.which("ffmpeg"))}


@app.post("/api/clip")
def create_clip(payload: ClipRequest, authorization: str | None = Header(default=None)):
    authorize(authorization)
    job_id = str(uuid.uuid4())
    with LOCK:
        JOBS[job_id] = {
            "id": job_id, "projectId": payload.projectId, "workspaceId": payload.workspaceId,
            "userId": payload.userId, "status": "queued", "progress": 0,
            "createdAt": int(time.time()), "updatedAt": int(time.time()), "clips": []
        }
    thread = threading.Thread(target=run_pipeline, args=(job_id, payload), daemon=True)
    thread.start()
    return JOBS[job_id]


@app.get("/api/job/{job_id}")
def get_job(job_id: str, authorization: str | None = Header(default=None)):
    authorize(authorization)
    with LOCK:
        job = JOBS.get(job_id)
        if not job:
            raise HTTPException(404, "Job not found. Jobs are stored in process memory in this MVP.")
        return job


@app.get("/api/export/{clip_id}")
def export_clip(clip_id: str, authorization: str | None = Header(default=None)):
    authorize(authorization)
    path = APP_DIR / clip_id.split("-")[0]
    # UUIDs contain hyphens, so resolve by exact clip filename across job folders.
    matches = list(APP_DIR.glob(f"*/{clip_id}.mp4"))
    if not matches:
        raise HTTPException(404, "Clip not found or Space storage was recycled")
    return FileResponse(matches[0], media_type="video/mp4", filename=f"{clip_id}.mp4")
