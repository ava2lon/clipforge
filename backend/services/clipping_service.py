from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from backend.core import exceptions
from backend.jobs import manager
from backend.jobs.queue import enqueue_job

# AI PIPELINE LAYER CORES
from backend.ingestion.resolver import resolve_input
from backend.video.audio import extract_audio
from backend.ai.transcribe import transcribe_audio
from backend.ai.scoring import score_segments
from backend.ai.segmentation import generate_segments
from backend.video.clips import create_clips
from backend.video.subtitles import generate_ass_srt
from backend.video.render import render_video
from backend.video.encoder import encode_video
from backend.storage.uploader import upload_file
from backend.storage.presigned import attach_access_metadata

logger = logging.getLogger("clipforge.services.clipping")


# =========================================================
# CENTRAL ORCHESTRATION SERVICE ENGINE
# =========================================================

class ClippingService:
    """
    Unified orchestration gateway for the AI clipping pipeline.
    Handles job ingest routing and async background task execution.
    """

    async def submit_job(self, job_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        """
        Registers a new task in the system and pushes it to the broker queue.
        Safe for direct API endpoint ingestion.
        """
        try:
            # Register tracking parameters within our database layer
            await manager.create_job(job_id=job_id, payload=payload)
            
            # Dispatch to the active distributed queue cluster
            await enqueue_job(job_id=job_id, payload=payload)

            return {
                "job_id": job_id,
                "status": "queued",
                "submitted_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            }

        except Exception as exc:
            logger.critical("Failed to append job parameters to system stream registries.", exc_info=True)
            raise exceptions.PipelineError(
                message=f"Job stream processing submission failure: {str(exc)}",
                stage="ingestion_queue"
            )

    async def execute(self, job_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        """
        Executes the full AI pipeline sequentially using non-blocking thread workers.
        Called by background processing workers.
        """
        input_path: Optional[str] = None
        
        try:
            # Switch state tracker to active processing
            await manager.update_job(job_id, status="processing", progress=0, meta={"stage": "started"})

            # -------------------------------------------------
            # 1. INGESTION INTERCEPT
            # -------------------------------------------------
            await manager.update_job(job_id, status="processing", progress=5, meta={"stage": "ingestion"})
            url_target = payload.get("url")
            file_target = payload.get("file")
            
            # Route keyword parameters precisely to match ingestion contracts
            input_path = await resolve_input(file=file_target, url=url_target, job_id=job_id)

            # -------------------------------------------------
            # 2. AUDIO EXTRACTION (THREAD ISOLATED)
            # -------------------------------------------------
            await manager.update_job(job_id, status="processing", progress=15, meta={"stage": "audio_extraction"})
            audio = await manager.run_in_executor(extract_audio, input_path)
            audio_path = audio["audio_path"]

            # -------------------------------------------------
            # 3. AI TRANSCRIPTION PASS
            # -------------------------------------------------
            await manager.update_job(job_id, status="processing", progress=30, meta={"stage": "transcription"})
            transcript = await manager.run_in_executor(transcribe_audio, audio_path)

            # -------------------------------------------------
            # 4. VIRALITY SCORING HEURISTICS
            # -------------------------------------------------
            await manager.update_job(job_id, status="processing", progress=45, meta={"stage": "scoring"})
            scored = await manager.run_in_executor(score_segments, transcript.get("segments", []))

            # -------------------------------------------------
            # 5. SEGMENTATION WINDOWS
            # -------------------------------------------------
            await manager.update_job(job_id, status="processing", progress=55, meta={"stage": "segmentation"})
            segments = await manager.run_in_executor(generate_segments, scored)

            # -------------------------------------------------
            # 6. CLIP RENDERING & SPLITTING
            # -------------------------------------------------
            await manager.update_job(job_id, status="processing", progress=65, meta={"stage": "clipping"})
            clips = await manager.run_in_executor(
                create_clips, video_path=input_path, segments=segments, job_id=job_id
            )

            # -------------------------------------------------
            # 7. SUBTITLE LAYER COMPOSTING
            # -------------------------------------------------
            await manager.update_job(job_id, status="processing", progress=75, meta={"stage": "subtitle_generation"})
            subtitles = await manager.run_in_executor(generate_ass_srt, segments)

            # -------------------------------------------------
            # 8. VIDEO FILTER RENDERING
            # -------------------------------------------------
            await manager.update_job(job_id, status="processing", progress=80, meta={"stage": "rendering"})
            rendered = await manager.run_in_executor(
                render_video, video_path=input_path, subtitle_path=subtitles, job_id=job_id
            )

            # -------------------------------------------------
            # 9. HARDWARE ENCODING COMPRESSION
            # -------------------------------------------------
            await manager.update_job(job_id, status="processing", progress=90, meta={"stage": "encoding"})
            encoded = await manager.run_in_executor(encode_video, rendered.get("render_path"))

            # -------------------------------------------------
            # 10. OBJECT STORAGE PERSISTENCE (S3 / BLOB)
            # -------------------------------------------------
            await manager.update_job(job_id, status="processing", progress=95, meta={"stage": "uploading"})
            upload_result = await manager.run_in_executor(
                upload_file, file_path=encoded.get("encoded_path"), prefix="final"
            )

            # -------------------------------------------------
            # 11. PRESIGNED TOKEN ATTACHMENTS
            # -------------------------------------------------
            access = await manager.run_in_executor(
                attach_access_metadata, data=upload_result, key=upload_result.get("key"), expires_in=3600
            )

            # -------------------------------------------------
            # METRIC AGGREGATION & SUCCESS REPORTING
            # -------------------------------------------------
            result = {
                "job_id": job_id,
                "input": input_path,
                "audio": audio_path,
                "clips": clips,
                "render": rendered,
                "encoded": encoded,
                "upload": upload_result,
                "access": access,
                "metrics": {
                    "clip_count": len(clips),
                    "completed_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
                }
            }

            await manager.complete_job(job_id, result)
            return result

        except exceptions.PipelineError as pipeline_fault:
            logger.error(f"Pipeline processing failed at step: {pipeline_fault.stage}", job_id=job_id)
            await manager.fail_job(job_id, error=pipeline_fault.message, details=pipeline_fault.details)
            raise

        except Exception as system_fault:
            logger.critical("Fatal exception caught inside service processing core.", job_id=job_id, exc_info=True)
            await manager.fail_job(job_id, error=f"Unhandled pipeline runtime failure: {str(system_fault)}")
            raise
        finally:
            # Workspace cleanup hook to purge temporary source videos from local partitions
            _purge_scratch_disk(input_path)


# =========================================================
# ASYNC WORKER TRANSIT GATEWAY ROUTER
# =========================================================

async def process_queued_job(job_packet: Dict[str, Any], service: ClippingService) -> Dict[str, Any]:
    """
    Decouples raw task items from the background worker loops and forwards them to the service.
    """
    job_id = job_packet["job_id"]
    payload = job_packet["payload"]
    return await service.execute(job_id, payload)


# =========================================================
# DIAGNOSTIC HEALTH CONTROL INFRASTRUCTURE
# =========================================================

def service_health() -> Dict[str, Any]:
    """
    Returns deployment status back to observability monitoring frames.
    """
    return {
        "status": "operational",
        "timestamp": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "service": "clipping_service_engine"
    }


def _purge_scratch_disk(input_path: Optional[str]) -> None:
    """
    Wipes temporary video workspace blocks to prevent host storage leaks.
    """
    if input_path:
        try:
            from pathlib import Path
            target = Path(input_path)
            if target.exists() and "static" not in target.parts:
                target.unlink()
                logger.debug(f"Successfully cleaned ephemeral workspace file path: {input_path}")
        except Exception as cleanup_err:
            logger.error(f"Workspace scratch disk purge encountered an error: {str(cleanup_err)}")
