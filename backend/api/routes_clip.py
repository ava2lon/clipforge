from fastapi import APIRouter, UploadFile, File, Depends, HTTPException, BackgroundTasks
from fastapi.responses import JSONResponse

from typing import Dict, Any

from dependencies import get_models, get_current_user
from jobs.manager import create_job
from jobs.queue import enqueue_job
from ingestion.validator import validate_file
from ingestion.resolver import save_upload
from core.responses import ok, fail
from core.exceptions import PipelineError
from observability.metrics import timer


router = APIRouter(prefix="/clip", tags=["Clip Engine"])


# -----------------------------
# HEALTHY INPUT SCHEMA GUARD
# -----------------------------
ALLOWED_MIME = {
    "video/mp4",
    "video/mov",
    "video/quicktime",
    "video/x-matroska"
}


# -----------------------------
# MAIN CLIP ENDPOINT (ASYNC)
# -----------------------------
@router.post("/create")
async def create_clip_job(
    file: UploadFile = File(...),
    background_tasks: BackgroundTasks = BackgroundTasks(),
    models: Dict[str, Any] = Depends(get_models),
    user: Dict[str, Any] = Depends(get_current_user)
):
    """
    Creates an async AI clipping job.
    Does NOT process video in-request.
    """

    try:
        # -----------------------------
        # INPUT VALIDATION
        # -----------------------------
        if file.content_type not in ALLOWED_MIME:
            raise HTTPException(
                status_code=415,
                detail=f"Unsupported media type: {file.content_type}"
            )

        validate_file(file.filename)

        # -----------------------------
        # JOB CREATION
        # -----------------------------
        job_id = create_job(
            user_id=user["user_id"],
            filename=file.filename,
            metadata={
                "content_type": file.content_type,
                "size_hint": file.size if hasattr(file, "size") else None
            }
        )

        # -----------------------------
        # FILE PERSISTENCE (TEMP STAGE)
        # -----------------------------
        video_path = await save_upload(file, job_id)

        # -----------------------------
        # QUEUE JOB (CRITICAL)
        # -----------------------------
        enqueue_job(
            job_id=job_id,
            user_id=user["user_id"],
            video_path=video_path,
            model_config={
                "whisper": "fast-whisper",
                "device": models["device"] if "device" in models else "cpu"
            }
        )

        # -----------------------------
        # METRICS TIMER
        # -----------------------------
        background_tasks.add_task(timer())

        # -----------------------------
        # RESPONSE (NO PROCESSING HERE)
        # -----------------------------
        return JSONResponse(
            status_code=202,
            content=ok({
                "job_id": job_id,
                "status": "queued",
                "message": "Video received and queued for processing"
            })
        )

    except HTTPException as he:
        return JSONResponse(
            status_code=he.status_code,
            content=fail(str(he.detail))
        )

    except PipelineError as pe:
        return JSONResponse(
            status_code=500,
            content=fail(f"Pipeline error: {str(pe)}")
        )

    except Exception as e:
        return JSONResponse(
            status_code=500,
            content=fail(f"Unexpected error: {str(e)}")
        )


# -----------------------------
# JOB STATUS ENDPOINT
# -----------------------------
@router.get("/status/{job_id}")
async def get_job_status(
    job_id: str,
    user: Dict[str, Any] = Depends(get_current_user)
):
    """
    Fetch job status from Redis-backed job store.
    """

    from core.state import JOB_STORE

    job = JOB_STORE.get(job_id)

    if not job:
        raise HTTPException(
            status_code=404,
            detail="Job not found"
        )

    # Multi-tenant enforcement
    if job.get("user_id") != user["user_id"]:
        raise HTTPException(
            status_code=403,
            detail="Unauthorized access to job"
        )

    return ok(job)


# -----------------------------
# JOB RESULT ENDPOINT
# -----------------------------
@router.get("/result/{job_id}")
async def get_job_result(
    job_id: str,
    user: Dict[str, Any] = Depends(get_current_user)
):
    """
    Returns final processed clips.
    """

    from core.state import JOB_STORE

    job = JOB_STORE.get(job_id)

    if not job:
        raise HTTPException(
            status_code=404,
            detail="Job not found"
        )

    if job.get("user_id") != user["user_id"]:
        raise HTTPException(
            status_code=403,
            detail="Unauthorized access"
        )

    if job.get("status") != "completed":
        return ok({
            "job_id": job_id,
            "status": job.get("status"),
            "message": "Job not completed yet"
        })

    return ok({
        "job_id": job_id,
        "clips": job.get("result", [])
    })
