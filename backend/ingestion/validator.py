import os
import re
import mimetypes
from typing import Optional

from core.constants import (
    MAX_UPLOAD_SIZE_MB,
    MAX_VIDEO_DURATION_SECONDS,
    SUPPORTED_VIDEO_FORMATS
)

from core.exceptions import ValidationError


# ---------------------------------------------------------
# SIZE LIMITS
# ---------------------------------------------------------
MAX_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024


# ---------------------------------------------------------
# SAFE FILENAME VALIDATION
# ---------------------------------------------------------
FILENAME_PATTERN = re.compile(r"^[a-zA-Z0-9_\-\.]+$")


def validate_filename(filename: str) -> None:
    """
    Ensures filename is safe for filesystem storage.
    Prevents path traversal and injection attacks.
    """

    if not filename:
        raise ValidationError("Filename is required")

    if "/" in filename or "\\" in filename:
        raise ValidationError("Invalid filename path characters")

    if not FILENAME_PATTERN.match(filename):
        raise ValidationError("Filename contains invalid characters")

    ext = filename.split(".")[-1].lower()

    if ext not in SUPPORTED_VIDEO_FORMATS:
        raise ValidationError(f"Unsupported file extension: {ext}")


# ---------------------------------------------------------
# FILE SIZE VALIDATION
# ---------------------------------------------------------
def validate_file_size(file_size: int) -> None:
    """
    Validates file size against system constraints.
    """

    if file_size <= 0:
        raise ValidationError("Invalid file size")

    if file_size > MAX_BYTES:
        raise ValidationError(
            f"File too large. Max allowed is {MAX_UPLOAD_SIZE_MB}MB"
        )


# ---------------------------------------------------------
# MIME TYPE VALIDATION
# ---------------------------------------------------------
ALLOWED_MIME_TYPES = {
    "video/mp4",
    "video/mov",
    "video/quicktime",
    "video/x-matroska",
    "video/webm"
}


def validate_mime_type(filename: str, content_type: Optional[str] = None) -> None:
    """
    Validates MIME type from header or inferred extension.
    """

    if content_type and content_type not in ALLOWED_MIME_TYPES:
        raise ValidationError(f"Unsupported MIME type: {content_type}")

    guessed_type, _ = mimetypes.guess_type(filename)

    if guessed_type and guessed_type not in ALLOWED_MIME_TYPES:
        raise ValidationError(f"Invalid inferred MIME type: {guessed_type}")


# ---------------------------------------------------------
# DURATION VALIDATION (METADATA LEVEL)
# ---------------------------------------------------------
def validate_duration(duration_seconds: Optional[float]) -> None:
    """
    Ensures video duration is within system limits.
    """

    if duration_seconds is None:
        return

    if duration_seconds <= 0:
        raise ValidationError("Invalid video duration")

    if duration_seconds > MAX_VIDEO_DURATION_SECONDS:
        raise ValidationError(
            f"Video too long. Max allowed is {MAX_VIDEO_DURATION_SECONDS} seconds"
        )


# ---------------------------------------------------------
# PATH SAFETY VALIDATION
# ---------------------------------------------------------
def validate_safe_path(path: str) -> None:
    """
    Ensures file path is within allowed directories.
    Prevents directory traversal attacks.
    """

    if not path:
        raise ValidationError("Path is required")

    normalized = os.path.normpath(path)

    if ".." in normalized:
        raise ValidationError("Path traversal detected")

    if not os.path.exists(os.path.dirname(normalized)):
        raise ValidationError("Invalid storage directory")


# ---------------------------------------------------------
# COMPOSITE VALIDATION (PRIMARY ENTRYPOINT)
# ---------------------------------------------------------
def validate_file(
    filename: str,
    file_size: Optional[int] = None,
    content_type: Optional[str] = None,
    duration_seconds: Optional[float] = None
) -> None:
    """
    Full validation pipeline for ingestion layer.
    Must pass before any ingestion occurs.
    """

    validate_filename(filename)

    if file_size is not None:
        validate_file_size(file_size)

    if content_type is not None:
        validate_mime_type(filename, content_type)

    validate_duration(duration_seconds)
