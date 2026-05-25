import os
import time
import logging
import shutil
import asyncio
from typing import List, Dict, Any, Optional
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

from backend.core.exceptions import PipelineError

logger = logging.getLogger("clipforge.utils.cleanup")

# Use a shared, dedicated background thread pool for safe, non-blocking file-system unlinking
_fs_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="cleanup_io")

# =========================================================
# SYSTEM STORAGE PARTITION SPECIFICATION
# =========================================================
BASE_DIR = os.getenv("LOCAL_STORAGE_DIR", "/tmp/clipforge")

CLEANUP_TARGETS = [
    os.path.join(BASE_DIR, "audio"),
    os.path.join(BASE_DIR, "video"),
    os.path.join(BASE_DIR, "clips"),
    os.path.join(BASE_DIR, "renders"),
    os.path.join(BASE_DIR, "temp"),
    os.path.join(BASE_DIR, "cache")
]

# =========================================================
# ATOMIC THREAD-SAFE FILE UNLINK INTERFACE
# =========================================================
def _sync_atomic_unlink(file_path: Path) -> bool:
    """
    Executes atomic file deletion. Prevents check-then-act race conditions
    by wrapping execution hooks directly inside catch boundaries.
    """
    try:
        # Atomic deletion: skips path checking to avoid multi-worker race states
        file_path.unlink(missing_ok=True)
        return True
    except Exception as exc:
        logger.warning(f"Failed to un-link file target cleanly: {file_path}. Reason: {str(exc)}")
        return False


# =========================================================
# ASYNC ATOMIC FILE UNLINK GATEWAY
# =========================================================
async def safe_delete(path: str) -> bool:
    """
    Asynchronously purges a single file across an isolated background thread pool.
    """
    if not path:
        return False
    
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(_fs_executor, _sync_atomic_unlink, Path(path))


# =========================================================
# RECURSIVE PACKED DIRECTORY PURGE UTIL
# =========================================================
def _sync_clean_directory(directory_path: Path) -> int:
    """
    Synchronous workspace cleaner. Iterates through paths and safely unlinks components.
    """
    deleted_count = 0
    if not directory_path.exists() or not directory_path.is_dir():
        return deleted_count

    # Scan the directory topology
    for entry in os.scandir(directory_path):
        try:
            entry_path = Path(entry.path)
            if entry.is_file() or entry.is_symlink():
                if _sync_atomic_unlink(entry_path):
                    deleted_count += 1
            elif entry.is_dir():
                # Recursively clear sub-folders, then purge the empty directory wrapper
                shutil.rmtree(entry_path, ignore_errors=True)
                deleted_count += 1
        except Exception as exc:
            logger.error(f"Error purging structure inside directory scanner pass: {entry.path} -> {str(exc)}")
            continue
            
    return deleted_count


# =========================================================
# ASYNC DIRECTORY CLEANUP CONTROLLER
# =========================================================
async def safe_cleanup_directory(directory: str) -> Dict[str, Any]:
    """
    Asynchronously targets and purges content nodes inside a specific folder layer.
    """
    try:
        target_path = Path(directory)
        loop = asyncio.get_running_loop()
        
        # Offload file system iteration to the thread pool to prevent blocking the async event loop
        deleted_files = await loop.run_in_executor(_fs_executor, _sync_clean_directory, target_path)
        
        return {
            "deleted": deleted_files,
            "directory": directory,
            "status": "success"
        }
    except Exception as exc:
        logger.critical(f"Directory cleanup process encountered a fatal structural fault: {str(exc)}")
        raise PipelineError(message=f"Directory cleanup failure: {str(exc)}", stage="cleanup")


# =========================================================
# COMPLETE PIPELINE GC AUTOMATION
# =========================================================
async def cleanup_all() -> Dict[str, Any]:
    """
    Triggers concurrent async garbage collection passes across all operational storage tracks.
    """
    logger.info("Initializing global storage collection pass across backend partitions.")
    
    # Schedule parallel execution tracks simultaneously across all cleanup targets
    tasks = [safe_cleanup_directory(target) for target in CLEANUP_TARGETS]
    results = await asyncio.gather(*tasks, return_exceptions=True)
    
    formatted_results = []
    for idx, res in enumerate(results):
        if isinstance(res, Exception):
            formatted_results.append({"directory": CLEANUP_TARGETS[idx], "status": "failed", "error": str(res)})
        else:
            formatted_results.append(res)

    return {
        "status": "completed",
        "results": formatted_results,
        "timestamp": time.time()
    }


# =========================================================
# SCOPED JOB ARTIFACT CLEANER
# =========================================================
def _sync_clean_job_artifacts(targets: List[str], job_id: str) -> int:
    deleted_count = 0
    for dir_str in targets:
        dir_path = Path(dir_str)
        if not dir_path.exists():
            continue
            
        for entry in os.scandir(dir_path):
            # Target files containing the specific tracking token in their filename
            if job_id in entry.name and entry.is_file():
                if _sync_atomic_unlink(Path(entry.path)):
                    deleted_count += 1
    return deleted_count

async def cleanup_job_artifacts(job_id: str) -> Dict[str, Any]:
    """
    Asynchronously identifies and purges all media file segments tied to a specific job UUID.
    """
    if not job_id:
        return {"job_id": job_id, "deleted_files": 0}

    try:
        loop = asyncio.get_running_loop()
        deleted = await loop.run_in_executor(
            _fs_executor, _sync_clean_job_artifacts, CLEANUP_TARGETS, job_id
        )
        return {"job_id": job_id, "deleted_files": deleted, "status": "success"}
    except Exception as exc:
        raise PipelineError(message=f"Job-scoped cleanup pipeline failure: {str(exc)}", stage="cleanup")


# =========================================================
# HISTORICAL TTL RETENTION ENFORCER
# =========================================================
def _sync_clean_expired_files(targets: List[str], max_age_seconds: int) -> int:
    deleted_count = 0
    cutoff_threshold = time.time() - max_age_seconds
    
    for dir_str in targets:
        dir_path = Path(dir_str)
        if not dir_path.exists():
            continue
            
        for entry in os.scandir(dir_path):
            try:
                if entry.is_file():
                    stat = entry.stat()
                    # Check the file modification time against the retention window threshold
                    if stat.st_mtime < cutoff_threshold:
                        if _sync_atomic_unlink(Path(entry.path)):
                            deleted_count += 1
            except Exception:
                continue
    return deleted_count

async def cleanup_expired_files(max_age_seconds: int = 3600) -> Dict[str, Any]:
    """
    Asynchronously purges cached assets that have exceeded retention lifetime limits.
    """
    try:
        loop = asyncio.get_running_loop()
        deleted = await loop.run_in_executor(
            _fs_executor, _sync_clean_expired_files, CLEANUP_TARGETS, max_age_seconds
        )
        return {"deleted": deleted, "ttl_seconds": max_age_seconds, "status": "success"}
    except Exception as exc:
        raise PipelineError(message=f"TTL file cleanup pass failure: {str(exc)}", stage="cleanup")


# =========================================================
# METADATA AGGREGATION METRICS CONTEXT
# =========================================================
def _sync_get_disk_usage(targets: List[str]) -> tuple:
    total_size = 0
    file_count = 0
    
    for dir_str in targets:
        dir_path = Path(dir_str)
        if not dir_path.exists():
            continue
            
        for root, _, files in os.walk(dir_path):
            for f in files:
                try:
                    f_path = os.path.join(root, f)
                    total_size += os.path.getsize(f_path)
                    file_count += 1
                except Exception:
                    continue
    return total_size, file_count

async def get_disk_usage() -> Dict[str, Any]:
    """
    Asynchronously checks disk allocation states across the background thread pool.
    """
    try:
        loop = asyncio.get_running_loop()
        total_bytes, file_count = await loop.run_in_executor(_fs_executor, _sync_get_disk_usage, CLEANUP_TARGETS)
        
        return {
            "total_bytes": total_bytes,
            "file_count": file_count,
            "total_mb": round(total_bytes / (1024 * 1024), 2)
        }
    except Exception as exc:
        raise PipelineError(message=f"Disk verification runtime matrix check failure: {str(exc)}", stage="cleanup")


# =========================================================
# DISK PRESSURE IMMUNIZATION PROTECTION
# =========================================================
async def emergency_cleanup() -> Dict[str, Any]:
    """
    Aggressively purges all file systems simultaneously to protect the host against disk saturation.
    """
    logger.critical("High storage pressure alert triggered! Running emergency storage purge.")
    # Re-route straight to global cleanup architecture using the non-blocking execution pool
    return await cleanup_all()
