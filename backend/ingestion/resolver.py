import os
import uuid
import aiohttp
import aiofiles
from typing import Optional, Union

from core.constants import TEMP_VIDEO_DIR, MAX_UPLOAD_SIZE_MB
from core.exceptions import ValidationError, PipelineError


# ---------------------------------------------------------
# FILE SIZE GUARD
# ---------------------------------------------------------
MAX_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024


# ---------------------------------------------------------
# ENSURE DIRECTORIES EXIST
# ---------------------------------------------------------
def _ensure_dirs():
    os.makedirs(TEMP_VIDEO_DIR, exist_ok=True)


_ensure_dirs()


# ---------------------------------------------------------
# LOCAL UPLOAD HANDLER (FASTAPI UploadFile)
# ---------------------------------------------------------
async def save_upload(file, job_id: str) -> str:
    """
    Saves uploaded file to ephemeral storage safely.
    """

    try:
        if not file:
            raise ValidationError("No file provided")

        ext = file.filename.split(".")[-1].lower()
        if ext not in {"mp4", "mov", "mkv", "webm"}:
            raise ValidationError(f"Unsupported format: {ext}")

        file_path = os.path.join(TEMP_VIDEO_DIR, f"{job_id}_{uuid.uuid4()}.{ext}")

        size = 0

        async with aiofiles.open(file_path, "wb") as out_file:
            while chunk := await file.read(1024 * 1024):  # 1MB chunks
                size += len(chunk)

                if size > MAX_BYTES:
                    raise ValidationError("File exceeds maximum allowed size")

                await out_file.write(chunk)

        return file_path

    except ValidationError:
        raise

    except Exception as e:
        raise PipelineError(
            message="Failed to save uploaded file",
            stage="ingestion",
            details={"error": str(e)}
        )


# ---------------------------------------------------------
# REMOTE URL DOWNLOADER (STREAM SAFE)
# ---------------------------------------------------------
async def download_from_url(url: str, job_id: str) -> str:
    """
    Downloads video from external URL using streaming (no memory overload).
    """

    try:
        if not url.startswith(("http://", "https://")):
            raise ValidationError("Invalid URL format")

        file_path = os.path.join(
            TEMP_VIDEO_DIR,
            f"{job_id}_{uuid.uuid4()}.mp4"
        )

        size = 0

        async with aiohttp.ClientSession() as session:
            async with session.get(url) as response:

                if response.status != 200:
                    raise PipelineError(
                        message="Failed to download video",
                        stage="ingestion",
                        details={"status": response.status}
                    )

                async with aiofiles.open(file_path, "wb") as f:

                    async for chunk in response.content.iter_chunked(1024 * 1024):

                        size += len(chunk)

                        if size > MAX_BYTES:
                            raise ValidationError("Remote file too large")

                        await f.write(chunk)

        return file_path

    except (ValidationError, PipelineError):
        raise

    except Exception as e:
        raise PipelineError(
            message="Unexpected download failure",
            stage="ingestion",
            details={"error": str(e)}
        )


# ---------------------------------------------------------
# INPUT RESOLVER (UNIFIED ENTRYPOINT)
# ---------------------------------------------------------
async def resolve_input(
    *,
    file=None,
    url: Optional[str] = None,
    job_id: str
) -> str:
    """
    Unified resolver:
    - UploadFile → local storage
    - URL → downloader
    """

    try:
        if file:
            return await save_upload(file, job_id)

        if url:
            return await download_from_url(url, job_id)

        raise ValidationError("No valid input source provided")

    except ValidationError:
        raise

    except Exception as e:
        raise PipelineError(
            message="Input resolution failed",
            stage="ingestion",
            details={"error": str(e)}
        )
