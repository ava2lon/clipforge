from __future__ import annotations

import time
from typing import Any, Dict, Optional, List

from core.state import AppState
from core.logger import get_logger


logger = get_logger("clipforge.jobs.manager")


# =========================================================
# JOB CREATION
# =========================================================

def create_job(job_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    """
    Creates a new pipeline job and registers it in AppState.
    """

    job = {
        "job_id": job_id,
        "status": "created",
        "payload": payload,
        "created_at": time.time(),
        "updated_at": time.time(),
        "progress": 0,
    }

    AppState.create_job(job_id, job)

    logger.info(
        "Job created",
        extra={"job_id": job_id},
    )

    return job


# =========================================================
# JOB UPDATE
# =========================================================

def update_job(
    job_id: str,
    status: str,
    *,
    progress: Optional[int] = None,
    meta: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Updates job state safely.
    """

    update_data: Dict[str, Any] = {
        "status": status,
        "updated_at": time.time(),
    }

    if progress is not None:
        update_data["progress"] = max(0, min(100, progress))

    if meta:
        update_data.update(meta)

    AppState.update_job(job_id, update_data)

    logger.info(
        "Job updated",
        extra={
            "job_id": job_id,
            "status": status,
            "progress": update_data.get("progress"),
        },
    )

    return AppState.get_job(job_id)


# =========================================================
# GET JOB
# =========================================================

def get_job(job_id: str) -> Optional[Dict[str, Any]]:
    """
    Retrieve job by ID.
    """

    return AppState.get_job(job_id)


# =========================================================
# LIST JOBS
# =========================================================

def list_jobs() -> List[Dict[str, Any]]:
    """
    Returns all active jobs.
    """

    jobs = AppState.list_jobs()

    if isinstance(jobs, dict):
        return list(jobs.values())

    return list(jobs)


# =========================================================
# FAIL JOB
# =========================================================

def fail_job(job_id: str, error: str) -> Dict[str, Any]:
    """
    Marks job as failed.
    """

    return update_job(
        job_id,
        status="failed",
        meta={"error": error},
        progress=100,
    )


# =========================================================
# COMPLETE JOB
# =========================================================

def complete_job(job_id: str, result: Dict[str, Any]) -> Dict[str, Any]:
    """
    Marks job as completed with result payload.
    """

    return update_job(
        job_id,
        status="completed",
        meta={"result": result},
        progress=100,
    )
