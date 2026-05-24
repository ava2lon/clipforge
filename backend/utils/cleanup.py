import os
import time
import shutil
from typing import List, Dict, Any, Optional

from core.exceptions import PipelineError


# ---------------------------------------------------------
# BASE TEMP DIRECTORIES
# ---------------------------------------------------------
BASE_DIR = os.getenv("LOCAL_STORAGE_DIR", "/tmp/clipforge")

CLEANUP_TARGETS = [
    os.path.join(BASE_DIR, "audio"),
    os.path.join(BASE_DIR, "video"),
    os.path.join(BASE_DIR, "clips"),
    os.path.join(BASE_DIR, "renders")
]


# ---------------------------------------------------------
# SAFE FILE DELETE
# ---------------------------------------------------------
def safe_delete(path: str) -> bool:
    """
    Deletes a file safely without crashing worker.
    """

    try:
        if os.path.exists(path) and os.path.isfile(path):
            os.remove(path)
            return True

        return False

    except Exception:
        return False


# ---------------------------------------------------------
# SAFE DIRECTORY CLEANUP
# ---------------------------------------------------------
def safe_cleanup_directory(directory: str) -> Dict[str, Any]:
    """
    Recursively cleans a directory.
    """

    try:
        if not os.path.exists(directory):
            return {"deleted": 0, "directory": directory}

        deleted = 0

        for root, dirs, files in os.walk(directory):

            for file in files:
                file_path = os.path.join(root, file)

                try:
                    os.remove(file_path)
                    deleted += 1
                except Exception:
                    continue

        return {
            "deleted": deleted,
            "directory": directory
        }

    except Exception as e:
        raise PipelineError(
            message=f"Directory cleanup failed: {str(e)}",
            stage="cleanup"
        )


# ---------------------------------------------------------
# FULL SYSTEM CLEANUP (PIPELINE GC)
# ---------------------------------------------------------
def cleanup_all() -> Dict[str, Any]:
    """
    Cleans all known storage directories.
    """

    results = []

    for target in CLEANUP_TARGETS:

        result = safe_cleanup_directory(target)
        results.append(result)

    return {
        "status": "completed",
        "results": results,
        "timestamp": time.time()
    }


# ---------------------------------------------------------
# JOB-SCOPED CLEANUP
# ---------------------------------------------------------
def cleanup_job_artifacts(job_id: str) -> Dict[str, Any]:
    """
    Removes all artifacts related to a specific job.
    """

    try:
        deleted = 0

        for directory in CLEANUP_TARGETS:

            if not os.path.exists(directory):
                continue

            for file in os.listdir(directory):

                if job_id in file:
                    file_path = os.path.join(directory, file)

                    try:
                        os.remove(file_path)
                        deleted += 1
                    except Exception:
                        continue

        return {
            "job_id": job_id,
            "deleted_files": deleted
        }

    except Exception as e:
        raise PipelineError(
            message=f"Job cleanup failed: {str(e)}",
            stage="cleanup"
        )


# ---------------------------------------------------------
# TTL-BASED CLEANUP (EXPIRED ARTIFACTS)
# ---------------------------------------------------------
def cleanup_expired_files(
    max_age_seconds: int = 3600
) -> Dict[str, Any]:
    """
    Deletes files older than TTL threshold.
    """

    try:
        now = time.time()
        deleted = 0

        for directory in CLEANUP_TARGETS:

            if not os.path.exists(directory):
                continue

            for file in os.listdir(directory):

                file_path = os.path.join(directory, file)

                try:
                    if os.path.isfile(file_path):

                        file_age = now - os.path.getmtime(file_path)

                        if file_age > max_age_seconds:
                            os.remove(file_path)
                            deleted += 1

                except Exception:
                    continue

        return {
            "deleted": deleted,
            "ttl_seconds": max_age_seconds
        }

    except Exception as e:
        raise PipelineError(
            message=f"TTL cleanup failed: {str(e)}",
            stage="cleanup"
        )


# ---------------------------------------------------------
# DISK USAGE MONITOR
# ---------------------------------------------------------
def get_disk_usage() -> Dict[str, Any]:
    """
    Returns storage usage metrics.
    """

    try:
        total_size = 0
        file_count = 0

        for directory in CLEANUP_TARGETS:

            if not os.path.exists(directory):
                continue

            for root, _, files in os.walk(directory):

                for file in files:
                    path = os.path.join(root, file)

                    try:
                        total_size += os.path.getsize(path)
                        file_count += 1
                    except Exception:
                        continue

        return {
            "total_bytes": total_size,
            "file_count": file_count,
            "total_mb": round(total_size / (1024 * 1024), 2)
        }

    except Exception as e:
        raise PipelineError(
            message=f"Disk usage check failed: {str(e)}",
            stage="cleanup"
        )


# ---------------------------------------------------------
# EMERGENCY CLEANUP (DISK PRESSURE PROTECTION)
# ---------------------------------------------------------
def emergency_cleanup() -> Dict[str, Any]:
    """
    Aggressively frees disk space.
    """

    try:
        results = []

        for directory in CLEANUP_TARGETS:

            if not os.path.exists(directory):
                continue

            deleted = 0

            for file in os.listdir(directory):

                file_path = os.path.join(directory, file)

                try:
                    os.remove(file_path)
                    deleted += 1
                except Exception:
                    continue

            results.append({
                "directory": directory,
                "deleted": deleted
            })

        return {
            "status": "emergency_completed",
            "results": results
        }

    except Exception as e:
        raise PipelineError(
            message=f"Emergency cleanup failed: {str(e)}",
            stage="cleanup"
        )
