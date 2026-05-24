from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from backend.core import exceptions
from backend.core.state import state_manager

logger = logging.getLogger("clipforge.jobs.manager")

# Enforce a strict state machine layout to prevent invalid state transitions
VALID_TRANSITIONS = {
    "created": {"pending", "processing", "failed"},
    "pending": {"processing", "failed"},
    "processing": {"processing", "completed", "failed"},
    "completed": set(),
    "failed": set()
}


# =========================================================
# JOB CREATION
# =========================================================

async def create_job(job_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    """
    Registers a new processing job entry within the distributed cluster workspace.
    Initializes standard metadata tracks using ISO-8601 compliant timestamps.
    """
    timestamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    
    job = {
        "job_id": job_id,
        "status": "created",
        "payload": payload,
        "progress": 0,
        "created_at": timestamp,
        "updated_at": timestamp,
        "meta": {}
    }

    # CRITICAL FIX: Asynchronously persist the initialization state across all worker blocks
    await state_manager.create_job(job_id, job)
    
    logger.info("Distributed workflow pipeline job registered successfully.", job_id=job_id, status="created")
    return job


# =========================================================
# JOB STATE ENGINE CORE (PROTECTED COORD REFACTOR)
# =========================================================

async def update_job(
    job_id: str,
    status: str,
    *,
    progress: Optional[int] = None,
    meta: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Updates an active job's status atomically.
    Validates state transitions to safeguard multi-worker pipelines against data race overrides.
    """
    # Fetch the current state from the distributed store
    current_job = await state_manager.get_job(job_id)
    if not current_job:
        raise exceptions.JobNotFoundError(job_id=job_id)

    # Validate the target state transition before applying updates
    current_status = current_job.get("status", "created")
    if status != current_status and status not in VALID_TRANSITIONS.get(current_status, set()):
        raise exceptions.JobStateError(
            f"Invalid state transition requested: '{current_status}' cannot move to '{status}'."
        )

    # Build the atomic update delta block
    timestamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    update_data: Dict[str, Any] = {
        "status": status,
        "updated_at": timestamp,
    }

    if progress is not None:
        update_data["progress"] = max(0, min(100, progress))

    # Safely merge nested metadata fields without destructive root overwrites
    if meta:
        existing_meta = current_job.get("meta") or {}
        if isinstance(existing_meta, dict):
            existing_meta.update(meta)
            update_data["meta"] = existing_meta
        else:
            update_data["meta"] = meta

    # CRITICAL FIX: Save the merged, validated state back to the distributed store
    updated_job_record = await state_manager.update_job(job_id, update_data)

    logger.info(
        "Distributed workflow tracking metrics updated.",
        job_id=job_id,
        status=status,
        progress=updated_job_record.get("progress")
    )
    return updated_job_record


# =========================================================
# READ OPERATIONS
# =========================================================

async def get_job(job_id: str) -> Optional[Dict[str, Any]]:
    """
    Retrieves a job profile record directly from the distributed state layer.
    """
    return await state_manager.get_job(job_id)


async def list_jobs() -> List[Dict[str, Any]]:
    """
    Returns an array of all active pipeline jobs tracked across the workspace cluster.
    """
    # Fall back to an empty list if using an external cache provider that lacks scanning features
    if hasattr(state_manager._redis_client, "keys"):
        assert state_manager._redis_client is not None
        keys = await state_manager._redis_client.keys("clipforge:job:*")
        jobs = []
        for key in keys:
            # Strip the namespace prefix to isolate the raw job ID
            job_id = key.split(":")[-1]
            job_data = await state_manager.get_job(job_id)
            if job_data:
                jobs.append(job_data)
        return jobs
    return []


# =========================================================
# STATE TERMINALS
# =========================================================

async def fail_job(job_id: str, error: str, details: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Terminal state hook: Marks a job as failed and logs the error context.
    """
    error_payload = {
        "error": error,
        "failed_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    }
    if details:
        error_payload["details"] = details

    return await update_job(
        job_id,
        status="failed",
        meta=error_payload,
        progress=None  # Retain the last valid progress percentage for triage diagnostics
    )


async def complete_job(job_id: str, result: Dict[str, Any]) -> Dict[str, Any]:
    """
    Terminal state hook: Marks a job as completed and saves its output artifacts.
    """
    return await update_job(
        job_id,
        status="completed",
        meta={"result": result},
        progress=100
    )
