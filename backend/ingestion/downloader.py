import os
import uuid
import mimetypes
import logging
import asyncio
import aiohttp
import aiofiles
from pathlib import Path
from typing import Optional, Dict, Any

from backend.core.constants import TEMP_VIDEO_DIR, MAX_UPLOAD_SIZE_MB, SUPPORTED_MIME_TYPES
from backend.core.exceptions import ValidationError, PipelineError, ExternalServiceError

logger = logging.getLogger("clipforge.ingestion.downloader")

# ---------------------------------------------------------
# GLOBAL INGESTION SPECS
# ---------------------------------------------------------
MAX_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024
DEFAULT_TIMEOUT = aiohttp.ClientTimeout(total=300, connect=20, sock_read=60)

# Ensure the scratch directories use robust Path structures
Path(TEMP_VIDEO_DIR).mkdir(parents=True, exist_ok=True)


# ---------------------------------------------------------
# MEMORY-SAFE REMOTE INGESTION ENGINE
# ---------------------------------------------------------
async def download_video(
    url: str,
    job_id: str,
    session: Optional[aiohttp.ClientSession] = None,
    expected_content_type: Optional[str] = None
) -> str:
    """
    Streams a remote video file atomically into local ephemeral scratch space.
    Guarantees clean workspace state boundaries if a download fails mid-stream.
    """
    if not url or not url.startswith(("http://", "https://")):
        raise ValidationError("Provided remote coordinates must use explicit HTTP or HTTPS tracks.")

    # Utilize standard Path parsing logic to match global OS changes
    destination_file = Path(TEMP_VIDEO_DIR) / f"{job_id}_{uuid.uuid4()}.mp4"
    
    # Track execution loops securely
    retry_limit = 3
    backoff_base = 2
    last_exception: Optional[Exception] = None

    # CRITICAL FIX: Reuse or initialize a resilient local connection session pool
    local_session = session if session else aiohttp.ClientSession(timeout=DEFAULT_TIMEOUT)

    try:
        for attempt in range(1, retry_limit + 1):
            try:
                logger.info(f"[{job_id}] Ingestion trial initiated ({attempt}/{retry_limit}) -> Target: {url}")
                
                async with local_session.get(url, allow_redirects=True) as response:
                    
                    if response.status != 200:
                        raise ExternalServiceError(
                            message=f"Remote resource returned an invalid tracking status: {response.status}",
                            service="http_downloader"
                        )

                    # CRITICAL FIX: Clean out secondary attributes (e.g., charset configs) prior to header verification
                    raw_content_type = response.headers.get("Content-Type", "").split(";")[0].strip().lower()

                    if expected_content_type and expected_content_type.lower() not in raw_content_type:
                        raise ValidationError(f"MIME verification clash. Target demands: {expected_content_type}. Found: {raw_content_type}")

                    if raw_content_type and raw_content_type not in SUPPORTED_MIME_TYPES:
                        raise ValidationError(f"Target streaming format type is not supported: '{raw_content_type}'")

                    # Check Content-Length upfront if exposed by the host header matrix
                    content_length = response.headers.get("Content-Length")
                    if content_length and int(content_length) > MAX_BYTES:
                        raise ValidationError(f"Target file metrics exceed system parameters. Target: {content_length} bytes.")

                    # Stream download block
                    bytes_written = 0
                    async with aiofiles.open(destination_file, "wb") as f:
                        async for chunk in response.content.iter_chunked(512 * 1024):  # Optimal 512KB chunk slices
                            if not chunk:
                                continue

                            bytes_written += len(chunk)
                            if bytes_written > MAX_BYTES:
                                raise ValidationError("File footprint exceeded strict allocation boundaries.")

                            await f.write(chunk)

                    logger.info(f"[{job_id}] Video asset ingestion completed successfully. Saved to: {destination_file}")
                    return str(destination_file.resolve())

            except (ValidationError, ExternalServiceError) as generic_fault:
                # Instantly drop structural or payload contract exceptions without retry delays
                _purge_orphaned_file(destination_file)
                raise generic_fault

            except Exception as loop_error:
                last_exception = loop_error
                logger.warning(f"[{job_id}] Ingestion interrupted during stream pass ({attempt}): {str(loop_error)}")
                _purge_orphaned_file(destination_file)

                if attempt < retry_limit:
                    await asyncio.sleep(backoff_base * attempt)
                    continue

        # If execution falls through the loop, raise a standardized pipeline error
        raise PipelineError(
            message="Asset ingestion failed entirely after exhausting allocated connection retry loops.",
            stage="ingestion",
            details={"url": url, "error": str(last_exception)}
        )

    finally:
        # Avoid closing the session if it was passed in externally by a parent worker pool
        if session is None and local_session:
            await local_session.close()


# ---------------------------------------------------------
# PRE-FLIGHT BOUNDARY VALIDATION
# ---------------------------------------------------------
async def validate_remote_video(url: str, session: Optional[aiohttp.ClientSession] = None) -> Dict[str, Any]:
    """
    Executes an early pre-flight validation check against target remote endpoints.
    Allows n8n or the ingestion gateways to reject invalid assets immediately.
    """
    local_session = session if session else aiohttp.ClientSession(timeout=DEFAULT_TIMEOUT)
    try:
        async with local_session.head(url, allow_redirects=True, timeout=15) as response:
            raw_type = response.headers.get("Content-Type", "").split(";")[0].strip().lower()
            return {
                "status": response.status,
                "content_type": raw_type,
                "content_length": int(response.headers.get("Content-Length", 0)) or None,
                "is_supported": raw_type in SUPPORTED_MIME_TYPES and response.status == 200
            }
    except Exception as exc:
        raise ExternalServiceError(
            message="Target pre-flight checks failed to resolve accurately.",
            service="http_downloader",
            details={"error": str(exc)}
        )
    finally:
        if session is None:
            await local_session.close()


# ---------------------------------------------------------
# HELPER ATOMIC PURGE UTILS
# ---------------------------------------------------------
def _purge_orphaned_file(target_path: Path) -> None:
    """
    Guarantees clean disk sweeps by safely removing temporary file fragments.
    """
    try:
        if target_path.exists():
            target_path.unlink()
            logger.debug(f"Cleaned up partial download fragment: {target_path}")
    except Exception as cleanup_err:
        logger.error(f"Failed to clear disk path '{target_path}': {str(cleanup_err)}")
