import os
import shutil
import logging
import asyncio
from pathlib import Path
from typing import Optional, Dict, Any, List

from backend.core.exceptions import PipelineError

logger = logging.getLogger("clipforge.storage.local")

# =========================================================
# SYSTEM ENVIRONMENT DEFINITIONS
# =========================================================
BASE_DIR = Path(os.getenv("LOCAL_STORAGE_DIR", "/tmp/clipforge")).resolve()

AUDIO_DIR = BASE_DIR / "audio"
VIDEO_DIR = BASE_DIR / "video"
CLIP_DIR = BASE_DIR / "clips"
RENDER_DIR = BASE_DIR / "renders"


def initialize_local_storage() -> None:
    """
    Explicit storage layer initializer. Ensures system mounts exist 
    and validates write capabilities safely at startup.
    """
    try:
        for directory in [AUDIO_DIR, VIDEO_DIR, CLIP_DIR, RENDER_DIR]:
            directory.mkdir(parents=True, exist_ok=True)
    except Exception as exc:
        logger.critical(f"Storage Initialization Blocked: Cannot mount file paths: {str(exc)}")
        raise PipelineError(f"Local disk storage paths inaccessible: {str(exc)}", stage="storage")


# =========================================================
# PATH RESOLUTION DRIVERS
# =========================================================
def _get_dir(file_type: str) -> Path:
    mapping = {
        "audio": AUDIO_DIR,
        "video": VIDEO_DIR,
        "clip": CLIP_DIR,
        "render": RENDER_DIR
    }

    if file_type not in mapping:
        raise PipelineError(f"Invalid local storage partition type specified: {file_type}", stage="storage")

    return mapping[file_type]


# =========================================================
# GUARANTEED ATOMIC FILE WRITES (CROSS-PARTITION SAFE)
# =========================================================
async def save_file(
    file_type: str,
    source_path: str,
    filename: Optional[str] = None
) -> Dict[str, Any]:
    """
    Asynchronously coordinates cross-partition safe, strictly atomic file writes.
    Uses target-localized staging files to guarantee data integrity.
    """
    loop = asyncio.get_running_loop()
    src = Path(source_path).resolve()
    
    if not src.exists() or not src.is_file():
        raise PipelineError(f"Source asset missing or unreadable: {source_path}", stage="storage")

    try:
        target_dir = _get_dir(file_type)
        out_name = filename or f"{os.urandom(16).hex()}{src.suffix.lower()}"
        
        # Enforce strict path resolution to block path-traversal exploits
        dest_path = (target_dir / out_name).resolve()
        if not dest_path.is_relative_to(target_dir):
            raise PipelineError("Security Boundary Violation: Destination path path-traversal detected.", stage="storage")

        # FIX: Create a temporary file directly inside the target directory.
        # This guarantees both files reside on the exact same disk partition,
        # ensuring os.replace() remains an atomic operation.
        tmp_staging = Path(target_dir) / f".tmp_{os.urandom(8).hex()}_{out_name}"

        # Offload blocking disk I/O operations to the system thread pool
        def _io_atomic_transfer():
            # Copy source bits to local staging partition
            shutil.copy2(src, tmp_staging)
            # Execute standard atomic rename swap instruction
            os.replace(tmp_staging, dest_path)
            # Purge parent source tracking node safely
            if src.exists():
                src.unlink()

        await loop.run_in_executor(None, _io_atomic_transfer)

        return {
            "path": dest_path.as_posix(),
            "filename": out_name,
            "type": file_type,
            "size_bytes": dest_path.stat().st_size
        }

    except Exception as exc:
        # Prevent temporary file leaks if the operation fails
        if 'tmp_staging' in locals() and tmp_staging.exists():
            try:
                tmp_staging.unlink()
            except Exception:
                pass
        logger.error(f"Atomic file system mutation trace dropped: {str(exc)}", exc_info=True)
        raise PipelineError(f"File transaction layer failed: {str(exc)}", stage="storage")


# =========================================================
# SAFE ASYNC FILE COPY (NON-DESTRUCTIVE)
# =========================================================
async def copy_file(
    source_path: str,
    file_type: str,
    filename: Optional[str] = None
) -> Dict[str, Any]:
    """
    Copies a file to storage asynchronously without modifying or deleting the source.
    """
    loop = asyncio.get_running_loop()
    src = Path(source_path).resolve()

    if not src.exists() or not src.is_file():
        raise PipelineError(f"Source trace node invalid: {source_path}", stage="storage")

    try:
        target_dir = _get_dir(file_type)
        out_name = filename or f"{os.urandom(16).hex()}{src.suffix.lower()}"
        dest_path = (target_dir / out_name).resolve()

        if not dest_path.is_relative_to(target_dir):
            raise PipelineError("Security Boundary Violation: Target destination path validation failed.", stage="storage")

        tmp_staging = Path(target_dir) / f".tmp_copy_{os.urandom(8).hex()}_{out_name}"

        def _io_non_destructive_transfer():
            shutil.copy2(src, tmp_staging)
            os.replace(tmp_staging, dest_path)

        await loop.run_in_executor(None, _io_non_destructive_transfer)

        return {
            "path": dest_path.as_posix(),
            "filename": out_name,
            "type": file_type,
            "size_bytes": dest_path.stat().st_size
        }

    except Exception as exc:
        if 'tmp_staging' in locals() and tmp_staging.exists():
            try:
                tmp_staging.unlink()
            except Exception:
                pass
        raise PipelineError(f"File system duplicate layer failed: {str(exc)}", stage="storage")


# =========================================================
# ASYNC METADATA COMPILER
# =========================================================
async def get_file_info(path: str) -> Dict[str, Any]:
    """
    Returns verified system metadata for a targeted storage path.
    """
    loop = asyncio.get_running_loop()
    target_path = Path(path).resolve()

    def _io_stat():
        if not target_path.exists() or not target_path.is_file():
            raise FileNotFoundError(f"Target file does not exist: {target_path}")
        return target_path.stat()

    try:
        stat = await loop.run_in_executor(None, _io_stat)
        return {
            "path": target_path.as_posix(),
            "size_bytes": stat.st_size,
            "created_at": stat.st_ctime,
            "modified_at": stat.st_mtime
        }
    except Exception as exc:
        raise PipelineError(f"Failed to extract file properties: {str(exc)}", stage="storage")


# =========================================================
# SAFE SINGLE PATH FILE UNLINK HOOKS
# =========================================================
async def delete_file(path: str) -> bool:
    """
    Asynchronously purges an isolated file path safely from storage.
    """
    loop = asyncio.get_running_loop()
    target_path = Path(path).resolve()

    def _io_delete():
        if target_path.exists() and target_path.is_file():
            target_path.unlink()
            return True
        return False

    try:
        return await loop.run_in_executor(None, _io_delete)
    except Exception as exc:
        logger.warning(f"Soft warning: File deletion skipped for path '{path}': {str(exc)}")
        return False


# =========================================================
# ASYNC BATCH SANITIZATION AND CLEANUP
# =========================================================
async def cleanup_directory(directory: str) -> Dict[str, Any]:
    """
    Safely purges all files inside a directory without locking the main thread.
    """
    loop = asyncio.get_running_loop()
    target_dir = Path(directory).resolve()

    def _io_cleanup():
        if not target_dir.exists() or not target_dir.is_dir():
            return 0

        count = 0
        for item in target_dir.iterdir():
            # Skip hidden internal staging cache files
            if item.name.startswith(".tmp_"):
                continue
            try:
                if item.is_file() or item.is_symlink():
                    item.unlink()
                    count += 1
            except Exception as item_exc:
                logger.warning(f"Failed to purge file item: {item.as_posix()} Error: {str(item_exc)}")
                continue
        return count

    try:
        deleted_count = await loop.run_in_executor(None, _io_cleanup)
        return {
            "deleted": deleted_count,
            "directory": target_dir.as_posix()
        }
    except Exception as exc:
        raise PipelineError(f"Directory batch cleanup failed: {str(exc)}", stage="storage")


# =========================================================
# ASYNC DIRECTORY DISCOVERY
# =========================================================
async def list_files(file_type: str) -> List[Dict[str, Any]]:
    """
    Lists all files within a specific storage category asynchronously.
    """
    loop = asyncio.get_running_loop()
    target_dir = _get_dir(file_type)

    def _io_list():
        file_list = []
        if not target_dir.exists():
            return file_list

        for item in target_dir.iterdir():
            if item.is_file() and not item.name.startswith(".tmp_"):
                file_list.append({
                    "filename": item.name,
                    "path": item.as_posix(),
                    "size": item.stat().st_size
                })
        return file_list

    try:
        return await loop.run_in_executor(None, _io_list)
    except Exception as exc:
        raise PipelineError(f"Directory enumeration tracing failed: {str(exc)}", stage="storage")
