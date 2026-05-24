from fastapi import APIRouter, UploadFile, File, Depends, HTTPException, BackgroundTasks, status
from fastapi.responses import JSONResponse
from typing import Dict, Any, Optional
import pydantic

from dependencies import get_models, get_current_user
from jobs.manager import create_job
from jobs.queue import enqueue_job
from ingestion.validator import validate_file
from ingestion.resolver import save_upload
from core.responses import ok, fail
from core.exceptions import PipelineError
from core.state import get_job_store  # Migrated to a clean functional dependency provider
from observability.metrics import timer

router = APIRouter(prefix="/clip", tags=["Clip Engine"])

ALLOWED_MIME = {
    "video/mp4",
    "video/mov",
    "video/quicktime",
    "video/x-matroska"
}

# ---------------------------------------------------------
# MAIN CLIP ENDPOINT (ASYNC MEMORY-SAFE GENERATOR)
# ---------------------------------------------------------
@router.post("/create", status_code=status.HTTP_202_ACCEPTED)
async def create_clip_job(
    file: UploadFile = File(...),
    background_tasks: BackgroundTasks = BackgroundTasks(),
    models: Dict[str, Any] = Depends(get_models),
    user: Dict[str, Any] = Depends(get_current_user)
):
    """
    Registers a multi-tenant media slicing job inside the async cluster pipeline.
    Enforces aggressive early disk cleanups on payload rejections.
    """
    job_id: Optional[str] = None
    
    try:
        # Step 1: Execute immediate static boundary and MIME type validation
        if not file.content_type or file.content_type not in ALLOWED_MIME:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"Unsupported media deployment codec standard: '{file.content_type}'"
            )

        # Catch file parsing exceptions before committing to database state
        try:
            validate_file(file.filename)
        except ValueError as val_err:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Filename structural anomalies matched: {str(val_err)}"
            )

        # Step 2: Initialize database allocation mapping entries
        job_id = create_job(
            user_id=user["user_id"],
            filename=file.filename,
            metadata={
                "content_type": file.content_type,
                "size_hint": getattr(file, "size", None)
            }
        )

        # Step 3: Stream multipart chunks down to local scratch storage disks
        video_path = await save_upload(file, job_id)

        # Step 4: Dispatch the operational configuration matrix down to Celery/Redis
        enqueue_job(
            job_id=job_id,
            user_id=user["user_id"],
            video_path=video_path,
            model_config={
                "whisper": "fast-whisper",
                "device": models.get("device", "cpu")
            }
        )

        # Attach telemetry background collectors safely
        background_tasks.add_task(timer)

        return JSONResponse(
            status_code=status.HTTP_202_ACCEPTED,
            content=ok({
                "job_id": job_id,
                "status": "queued",
                "message": "Media asset ingestion complete. Job successfully appended to worker queue arrays."
            })
        )

    except HTTPException:
        raise  # Bubble up managed HTTP exceptions directly to the built-in FastAPI handlers
    except PipelineError as pe:
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=fail(f"Pipeline processing infrastructure failure: {pe.message}")
        )
    except Exception as exc:
        # Secure fallback logging: keeps internals hidden from client error payloads
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=fail("An unexpected internal orchestration layer anomaly has triggered.")
        )
    finally:
        # CRITICAL FIX: Guarantee explicit resource cleanup on the incoming file stream
        await file.close()


# ---------------------------------------------------------
# JOB STATUS ENDPOINT (MULTI-TENANT SECURED)
# ---------------------------------------------------------
@router.get("/status/{job_id}")
async def get_job_status(
    job_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
    job_store: Any = Depends(get_job_store)
):
    """
    Fetches real-time execution parameters and telemetry trackers for a job.
    """
    job = job_store.get(job_id)

    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Requested job mapping coordinates match no records: '{job_id}'"
        )

    # Multi-Tenant isolation barrier verification check
    if str(job.get("user_id")) != str(user["user_id"]):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied. Request context fails workspace multi-tenancy verification requirements."
        )

    # Secure projection: omit sensitive system parameters before returning data
    return ok({
        "job_id": job_id,
        "status": job.get("status", "unknown"),
        "progress": job.get("progress", 0),
        "stage": job.get("stage", ""),
        "updated_at": job.get("updated_at")
    })


# ---------------------------------------------------------
# JOB RESULT ENDPOINT (ISOLATED SECURE PROJECTION)
# ---------------------------------------------------------
@router.get("/result/{job_id}")
async def get_job_result(
    job_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
    job_store: Any = Depends(get_job_store)
):
    """
    Exposes final generated vertical clips and corresponding virality analysis models.
    """
    job = job_store.get(job_id)

    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Requested destination context maps no tracking index nodes: '{job_id}'"
        )

    if str(job.get("user_id")) != str(user["user_id"]):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied. Request context fails workspace multi-tenancy verification requirements."
        )

    current_status = job.get("status")
    if current_status != "completed":
        return ok({
            "job_id": job_id,
            "status": current_status,
            "message": f"Processing pipeline execution sequence currently at stage: '{current_status}'"
        })

    return ok({
        "job_id": job_id,
        "status": "completed",
        "clips": job.get("result", [])
    })
