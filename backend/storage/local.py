import os
import shutil
import uuid
from typing import Optional, Dict, Any, List

from core.exceptions import PipelineError


# ---------------------------------------------------------
# BASE STORAGE PATHS
# ---------------------------------------------------------
BASE_DIR = os.getenv("LOCAL_STORAGE_DIR", "/tmp/clipforge")

AUDIO_DIR = os.path.join(BASE_DIR, "audio")
VIDEO_DIR = os.path.join(BASE_DIR, "video")
CLIP_DIR = os.path.join(BASE_DIR, "clips")
RENDER_DIR = os.path.join(BASE_DIR, "renders")

# Ensure directories exist
for path in [AUDIO_DIR, VIDEO_DIR, CLIP_DIR, RENDER_DIR]:
    os.makedirs(path, exist_ok=True)


# ---------------------------------------------------------
# PATH RESOLUTION
# ---------------------------------------------------------
def _get_dir(file_type: str) -> str:
    mapping = {
        "audio": AUDIO_DIR,
        "video": VIDEO_DIR,
        "clip": CLIP_DIR,
        "render": RENDER_DIR
    }

    if file_type not in mapping:
        raise PipelineError(
            message=f"Invalid storage type: {file_type}",
            stage="storage"
        )

    return mapping[file_type]


# ---------------------------------------------------------
# SAFE FILE WRITE (ATOMIC)
# ---------------------------------------------------------
def save_file(
    file_type: str,
    source_path: str,
    filename: Optional[str] = None
) -> Dict[str, Any]:
    """
    Moves file into structured local storage.
    Ensures atomic write safety for worker environments.
    """

    try:
        if not os.path.exists(source_path):
            raise PipelineError(
                message="Source file does not exist",
                stage="storage"
            )

        target_dir = _get_dir(file_type)

        filename = filename or f"{uuid.uuid4()}{os.path.splitext(source_path)[1]}"

        target_path = os.path.join(target_dir, filename)

        # Atomic move (prevents partial writes)
        shutil.move(source_path, target_path)

        return {
            "path": target_path,
            "filename": filename,
            "type": file_type
        }

    except Exception as e:
        raise PipelineError(
            message=f"File save failed: {str(e)}",
            stage="storage"
        )


# ---------------------------------------------------------
# SAFE FILE COPY (NON-DESTRUCTIVE)
# ---------------------------------------------------------
def copy_file(
    source_path: str,
    file_type: str,
    filename: Optional[str] = None
) -> Dict[str, Any]:
    """
    Copies file into storage without deleting source.
    """

    try:
        if not os.path.exists(source_path):
            raise PipelineError(
                message="Source file not found",
                stage="storage"
            )

        target_dir = _get_dir(file_type)

        filename = filename or f"{uuid.uuid4()}{os.path.splitext(source_path)[1]}"

        target_path = os.path.join(target_dir, filename)

        shutil.copy2(source_path, target_path)

        return {
            "path": target_path,
            "filename": filename,
            "type": file_type
        }

    except Exception as e:
        raise PipelineError(
            message=f"File copy failed: {str(e)}",
            stage="storage"
        )


# ---------------------------------------------------------
# READ FILE METADATA
# ---------------------------------------------------------
def get_file_info(path: str) -> Dict[str, Any]:
    """
    Returns metadata for stored file.
    """

    try:
        if not os.path.exists(path):
            raise PipelineError(
                message="File not found",
                stage="storage"
            )

        stat = os.stat(path)

        return {
            "path": path,
            "size_bytes": stat.st_size,
            "created_at": stat.st_ctime,
            "modified_at": stat.st_mtime
        }

    except Exception as e:
        raise PipelineError(
            message=f"Failed to get file info: {str(e)}",
            stage="storage"
        )


# ---------------------------------------------------------
# DELETE FILE SAFELY
# ---------------------------------------------------------
def delete_file(path: str) -> bool:
    """
    Safely deletes a file.
    """

    try:
        if os.path.exists(path):
            os.remove(path)
            return True

        return False

    except Exception:
        return False


# ---------------------------------------------------------
# BATCH CLEANUP (PIPELINE HOUSEKEEPING)
# ---------------------------------------------------------
def cleanup_directory(directory: str) -> Dict[str, Any]:
    """
    Deletes all files in a directory safely.
    """

    try:
        if not os.path.exists(directory):
            return {"deleted": 0}

        count = 0

        for file in os.listdir(directory):
            file_path = os.path.join(directory, file)

            if os.path.isfile(file_path):
                os.remove(file_path)
                count += 1

        return {
            "deleted": count,
            "directory": directory
        }

    except Exception as e:
        raise PipelineError(
            message=f"Cleanup failed: {str(e)}",
            stage="storage"
        )


# ---------------------------------------------------------
# LIST FILES
# ---------------------------------------------------------
def list_files(file_type: str) -> List[Dict[str, Any]]:
    """
    Lists all stored files of a given type.
    """

    try:
        directory = _get_dir(file_type)

        files = []

        for f in os.listdir(directory):
            path = os.path.join(directory, f)

            if os.path.isfile(path):
                files.append({
                    "filename": f,
                    "path": path,
                    "size": os.path.getsize(path)
                })

        return files

    except Exception as e:
        raise PipelineError(
            message=f"List files failed: {str(e)}",
            stage="storage"
        )
