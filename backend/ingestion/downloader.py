import os
import uuid
import aiohttp
import aiofiles
import asyncio
from typing import Optional

from core.constants import TEMP_VIDEO_DIR, MAX_UPLOAD_SIZE_MB
from core.exceptions import ValidationError, PipelineError, ExternalServiceError


# ---------------------------------------------------------
# CONFIGURATION
# ---------------------------------------------------------
MAX_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024

DEFAULT_TIMEOUT = aiohttp.ClientTimeout(
    total=300,     # 5 minutes total
    connect=20,
    sock_read=60
)

RETRY_LIMIT = 3
RETRY_BACKOFF_SECONDS = 2


# ---------------------------------------------------------
# ENSURE STORAGE DIR EXISTS
# ---------------------------------------------------------
os.makedirs(TEMP_VIDEO_DIR, exist_ok=True)


# ---------------------------------------------------------
# CONTENT TYPE VALIDATION
# ---------------------------------------------------------
ALLOWED_CONTENT_TYPES = {
    "video/mp4",
    "video/mov",
    "video/quicktime",
    "video/x-matroska",
    "video/webm"
}


# ---------------------------------------------------------
# CORE DOWNLOADER
# ---------------------------------------------------------
async def download_video(
    url: str,
    job_id: str,
    expected_content_type: Optional[str] = None
) -> str:
    """
    Streams video from remote URL into local ephemeral storage.
    Designed for:
    - SaaS ingestion layer
    - worker pipeline consumption
    - HF Spaces ephemeral filesystem
    """

    if not url or not url.startswith(("http://", "https://")):
        raise ValidationError("Invalid URL provided")

    file_path = os.path.join(
        TEMP_VIDEO_DIR,
        f"{job_id}_{uuid.uuid4()}.mp4"
    )

    last_error = None

    for attempt in range(1, RETRY_LIMIT + 1):

        try:
            async with aiohttp.ClientSession(timeout=DEFAULT_TIMEOUT) as session:

                async with session.get(url) as response:

                    # -----------------------------------------
                    # HTTP VALIDATION
                    # -----------------------------------------
                    if response.status != 200:
                        raise ExternalServiceError(
                            message="Failed to fetch remote media",
                            service="http_downloader"
                        )

                    content_type = response.headers.get("Content-Type", "")

                    if expected_content_type and content_type:
                        if expected_content_type not in content_type:
                            raise ValidationError(
                                f"Unexpected content type: {content_type}"
                            )

                    if content_type and content_type not in ALLOWED_CONTENT_TYPES:
                        raise ValidationError(
                            f"Unsupported media type: {content_type}"
                        )

                    # -----------------------------------------
                    # STREAM DOWNLOAD
                    # -----------------------------------------
                    size = 0

                    async with aiofiles.open(file_path, "wb") as f:

                        async for chunk in response.content.iter_chunked(1024 * 1024):

                            if not chunk:
                                continue

                            size += len(chunk)

                            # SIZE SAFETY CHECK
                            if size > MAX_BYTES:
                                raise ValidationError(
                                    "File exceeds maximum allowed size"
                                )

                            await f.write(chunk)

            return file_path

        except (ValidationError, ExternalServiceError):
            raise

        except Exception as e:
            last_error = e

            if attempt < RETRY_LIMIT:
                await asyncio.sleep(RETRY_BACKOFF_SECONDS * attempt)
                continue

            raise PipelineError(
                message="Download failed after retries",
                stage="ingestion",
                details={
                    "url": url,
                    "attempts": RETRY_LIMIT,
                    "error": str(last_error)
                }
            )


# ---------------------------------------------------------
# HEAD CHECK (FAST PRE-FLIGHT VALIDATION)
# ---------------------------------------------------------
async def validate_remote_video(url: str) -> dict:
    """
    Performs lightweight HEAD request before full download.
    Used for early rejection of invalid sources.
    """

    try:
        async with aiohttp.ClientSession(timeout=DEFAULT_TIMEOUT) as session:

            async with session.head(url, allow_redirects=True) as response:

                return {
                    "status": response.status,
                    "content_type": response.headers.get("Content-Type"),
                    "content_length": response.headers.get("Content-Length")
                }

    except Exception as e:
        raise ExternalServiceError(
            message="Failed to validate remote video",
            service="http_downloader",
            details={"error": str(e)}
        )
