import logging
from pathlib import Path
from typing import Optional
import uuid

from fastapi import UploadFile

from backend.core.constants import TEMP_VIDEO_DIR, MAX_UPLOAD_SIZE_MB, SUPPORTED_VIDEO_FORMATS
from backend.core.exceptions import ValidationError, PipelineError
from backend.ingestion.downloader import download_video

logger = logging.getLogger("clipforge.ingestion.resolver")

# ---------------------------------------------------------
# GLOBAL INGESTION SPECS
# ---------------------------------------------------------
MAX_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024

# Ensure the ephemeral scratch directory structure is valid using Path engines
Path(TEMP_VIDEO_DIR).mkdir(parents=True, exist_ok=True)


# ---------------------------------------------------------
# LOCAL UPLOAD HANDLER (FASTAPI UploadFile Engine)
# ---------------------------------------------------------
async def save_upload(file: UploadFile, job_id: str) -> str:
    """
    Saves an uploaded file binary stream to ephemeral disk safely.
    Guarantees absolute scratch cleanup boundaries if a transaction fails mid-stream.
    """
    if not file or not file.filename:
        raise ValidationError("No valid file payload structure received.")

    # Extract extension safely via pathlib to avoid index splitting errors
    ext = Path(file.filename).suffix.lstrip(".").lower()
    if ext not in SUPPORTED_VIDEO_FORMATS:
        raise ValidationError(f"Target file extension format is not supported: '{ext}'")

    destination_path = Path(TEMP_VIDEO_DIR) / f"{job_id}_{uuid.uuid4()}.{ext}"
    bytes_written = 0

    try:
        logger.info(f"[{job_id}] Initializing streaming write for upload: {file.filename}")
        
        # Open file descriptor with explicit write-binary controls
        with open(destination_path, "wb") as out_file:
            # Read streaming chunks from the FastAPI spooled memory layer
            while chunk := await file.read(1024 * 1024):  # 1MB Chunks
                bytes_written += len(chunk)

                if bytes_written > MAX_BYTES:
                    raise ValidationError(
                        f"Uploaded payload metric breaches allocation limits of {MAX_UPLOAD_SIZE_MB}MB."
                    )

                out_file.write(chunk)

        logger.info(f"[{job_id}] Local ingestion complete. File persisted to: {destination_path}")
        return str(destination_path.resolve())

    except ValidationError as validation_fault:
        _purge_failed_fragment(destination_path)
        raise validation_fault

    except Exception as runtime_error:
        _purge_failed_fragment(destination_path)
        raise PipelineError(
            message="Internal system failure streaming multipart payload to scratch space.",
            stage="ingestion",
            details={"error": str(runtime_error)}
        )
    finally:
        # CRITICAL FIX: Guarantee file descriptors are closed to free internal memory
        await file.close()


# ---------------------------------------------------------
# UNIFIED INPUT RESOLVER ENTRYPOINT
# ---------------------------------------------------------
async def resolve_input(
    *,
    file: Optional[UploadFile] = None,
    url: Optional[str] = None,
    job_id: str
) -> str:
    """
    Unified ingestion gateway routing coordinates seamlessly:
    - FastAPI UploadFile Stream -> Saved locally with disk protections.
    - Remote URL String Context  -> Routed straight to the downloader module.
    """
    try:
        if file is not None:
            return await save_upload(file, job_id)

        if url is not None:
            if not url.startswith(("http://", "https://")):
                raise ValidationError("Provided remote coordinates must use explicit HTTP or HTTPS tracks.")
            
            # CRITICAL FIX: Reuse your existing downloader module to handle retries and validation uniformly
            logger.info(f"[{job_id}] Routing remote URL context target to core ingestion engine.")
            return await download_video(url=url, job_id=job_id)

        raise ValidationError("No valid input source parameter mapping provided.")

    except (ValidationError, PipelineError):
        # Allow structured system exceptions to pass through to global monitoring layers
        raise

    except Exception as general_exc:
        raise PipelineError(
            message="Unified routing sequence failed to process entry coordinates.",
            stage="ingestion",
            details={"error": str(general_exc)}
        )


# ---------------------------------------------------------
# INTERNALS / CLEANUP HELPERS
# ---------------------------------------------------------
def _purge_failed_fragment(target_path: Path) -> None:
    """
    Safely unlinks incomplete data payloads from ephemeral environments.
    """
    try:
        if target_path.exists():
            target_path.unlink()
            logger.debug(f"Cleaned up partial upload file fragment: {target_path}")
    except Exception as cleanup_err:
        logger.error(f"Failed to clear disk path '{target_path}': {str(cleanup_err)}")
