from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from backend.core import exceptions
from backend.core.state import state_manager
from backend.jobs import manager
from backend.jobs.queue import dequeue_job

# AI PIPELINE MODULE COORD INGESTION LAYER
from backend.ingestion.resolver import resolve_input
from backend.video.audio import extract_audio
from backend.ai.transcribe import transcribe_audio
from backend.ai.scoring import score_segments
from backend.ai.segmentation import generate_segments
from backend.video.clips import create_clips
from backend.video.subtitles import generate_ass_srt
from backend.video.render import render_video
from backend.video.encoder import encode_video

logger = logging.getLogger("clipforge.jobs.worker")


# =========================================================
# CORE ASYNC PIPELINE COORDINATOR
# =========================================================

async def process_job(job_id: str) -> Dict[str, Any]:
    """
    Executes the full AI clipping pipeline asynchronously.
    Flow: ingest -> audio -> transcribe -> score -> segment -> clip -> render -> encode
    """
    input_path: Optional[str] = None
    
    try:
        # Fetch the active job state tracking record
        job = await manager.get_job(job_id)
        if not job:
            raise exceptions.JobNotFoundError(job_id=job_id)

        payload: Dict[str, Any] = job.get("payload") or {}

        # -------------------------------------------------
        # 1. INGESTION GATEWAY
        # -------------------------------------------------
        await manager.update_job(job_id, status="processing", progress=5, meta={"stage": "ingestion"})
        
        # CRITICAL FIX: Extract named keyword args to match your updated resolver schema
        url_target = payload.get("url")
        file_target = payload.get("file")
        
        input_path = await resolve_input(file=file_target, url=url_target, job_id=job_id)

        # -------------------------------------------------
        # 2. AUDIO DECOUPLING EXTRACTION
        # -------------------------------------------------
        await manager.update_job(job_id, status="processing", progress=15, meta={"stage": "audio_extraction"})
        
        # Run synchronous or heavy subprocess steps in a non-blocking thread pool executor
        audio = await asyncio.to_thread(extract_audio, input_path)
        audio_path = audio["audio_path"]

        # -------------------------------------------------
        # 3. AI TRANSCRIPTION LAYER
        # -------------------------------------------------
        await manager.update_job(job_id, status="processing", progress=30, meta={"stage": "transcription"})
        transcript = await asyncio.to_thread(transcribe_audio, audio_path)

        # -------------------------------------------------
        # 4. INTENT SCORING HEURISTICS
        # -------------------------------------------------
        await manager.update_job(job_id, status="processing", progress=45, meta={"stage": "scoring"})
        scored = await asyncio.to_thread(score_segments, transcript.get("segments", []))

        # -------------------------------------------------
        # 5. WORKSPACE SEGMENTATION WINDOWS
        # -------------------------------------------------
        await manager.update_job(job_id, status="processing", progress=55, meta={"stage": "segmentation"})
        segments = await asyncio.to_thread(generate_segments, scored)

        # -------------------------------------------------
        # 6. VIDEO CLIPPING & SPLITTING
        # -------------------------------------------------
        await manager.update_job(job_id, status="processing", progress=65, meta={"stage": "clipping"})
        clips = await asyncio.to_thread(create_clips, video_path=input_path, segments=segments, job_id=job_id)

        # -------------------------------------------------
        # 7. SUBTITLE TRANSCRIPTION GENERATION
        # -------------------------------------------------
        await manager.update_job(job_id, status="processing", progress=75, meta={"stage": "subtitle_generation"})
        subtitles = await asyncio.to_thread(generate_ass_srt, segments)

        # -------------------------------------------------
        # 8. SUBTITLE COMPOSITING & RENDERING
        # -------------------------------------------------
        await manager.update_job(job_id, status="processing", progress=85, meta={"stage": "rendering"})
        rendered = await asyncio.to_thread(
            render_video, video_path=input_path, subtitle_path=subtitles, job_id=job_id
        )

        # -------------------------------------------------
        # 9. HARDWARE OPTIMIZED ENCODING PASS
        # -------------------------------------------------
        await manager.update_job(job_id, status="processing", progress=95, meta={"stage": "encoding"})
        encoded = await asyncio.to_thread(encode_video, rendered.get("render_path"))

        # -------------------------------------------------
        # PIPELINE AGGREGATION COMPLETION
        # -------------------------------------------------
        result = {
            "job_id": job_id,
            "clips": clips,
            "render": rendered,
            "encoded": encoded,
            "metrics": {
                "transcript_length": len(transcript.get("segments", [])),
                "clip_count": len(clips),
                "completed_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            }
        }

        await manager.complete_job(job_id, result)
        logger.info("Pipeline executed successfully.", job_id=job_id, status="completed")
        return result

    except exceptions.PipelineError as pipeline_fault:
        logger.error("Core engine pipeline fault encountered.", job_id=job_id, stage=pipeline_fault.stage)
        await manager.fail_job(job_id, error=pipeline_fault.message, details=pipeline_fault.details)
        raise

    except Exception as runtime_fault:
        logger.critical("Fatal crash condition intercepted inside worker thread loop.", job_id=job_id, exc_info=True)
        await manager.fail_job(job_id, error=f"Unhandled runtime fault: {str(runtime_fault)}")
        raise
    finally:
        # Cleanup routine hook to sweep ephemeral files from disk if needed
        _cleanup_job_scratch_workspace(input_path)


# =========================================================
# ASYNC WORKER POLLING ENGINE
# =========================================================

async def worker_loop() -> None:
    """
    Continuous event-driven worker loop using non-blocking Redis pop drivers.
    Safe for long-running orchestration deployments inside container environments.
    """
    logger.info("Asynchronous background worker loop initialized and tracking active pipelines.")
    
    while True:
        try:
            # CRITICAL FIX: Event-driven popping blocks via Redis list triggers without wasting CPU cycles
            queue_transport_packet = await dequeue_job(timeout_seconds=10)

            if not queue_transport_packet:
                # Add a tiny yield point to prevent CPU lockups if Redis drops back into local fallback loops
                await asyncio.sleep(0.5)
                continue

            job_id = queue_transport_packet.get("job_id")
            if not job_id:
                continue

            logger.info("Job match consumed from queue. Dispensing tasks.", job_id=job_id)
            await process_job(job_id)

        except asyncio.CancelledError:
            logger.warning("Worker cancellation signal intercepted. Gracefully shutting down execution channels.")
            break
        except Exception as loop_error:
            logger.error(f"Worker tracking loop caught an exception: {str(loop_error)}. Restarting sequence.")
            await asyncio.sleep(2.0)


# =========================================================
# SYSTEM DIAGNOSTIC HEALTH CONTROLS
# =========================================================

def worker_health() -> Dict[str, Any]:
    """
    Returns worker cluster health diagnostics back to monitoring services or automated n8n queries.
    """
    return {
        "status": "operational",
        "timestamp": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "models_cached": state_manager.models_loaded
    }


def _cleanup_job_scratch_workspace(input_path: Optional[str]) -> None:
    """
    Wipes parent raw video files from local workspace partitions after rendering completes.
    """
    if input_path:
        try:
            from pathlib import Path
            target = Path(input_path)
            if target.exists() and "static" not in target.parts:  # Preserve persistent system storage elements
                target.unlink()
                logger.debug(f"Cleared local pipeline temporary video source: {input_path}")
        except Exception as cleanup_err:
            logger.error(f"Failed to wipe temporary file target: {str(cleanup_err)}")
