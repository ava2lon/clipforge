import logging
import re
import mimetypes
from pathlib import Path
from typing import Optional

from backend.core.constants import (
    MAX_UPLOAD_SIZE_MB,
    MAX_VIDEO_DURATION_SECONDS,
    SUPPORTED_VIDEO_FORMATS,
    SUPPORTED_MIME_TYPES,
    BASE_SCRATCH_ROOT
)
from backend.core.exceptions import ValidationError

logger = logging.getLogger("clipforge.ingestion.validator")

# ---------------------------------------------------------
# GLOBAL BUFFER LIMITS
# ---------------------------------------------------------
MAX_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024

# Enforce a strict alphanumeric file pattern to block shell manipulation injection attacks
FILENAME_PATTERN = re.compile(r"^[a-zA-Z0-9_\-\.]+$")


# ---------------------------------------------------------
# FILENAME & EXTENSION SANITIZATION
# ---------------------------------------------------------
def validate_filename(filename: str) -> None:
    """
    Ensures file naming conventions are structurally safe for disk operations.
    Blocks arbitrary shell manipulation characters and extension hijacking strategies.
    """
    if not filename:
        raise ValidationError("Target filename context is required.")

    # Block path indicators from escaping into pure naming parameters
    if "/" in filename or "\\" in filename:
        raise ValidationError("File naming strings must not include directory separators.")

    if not FILENAME_PATTERN.match(filename):
        raise ValidationError("Filename contains unsafe characters or shell command symbols.")

    # CRITICAL FIX: Use explicit pathlib suffix resolution instead of fragile text slicing
    ext = Path(filename).suffix.lstrip(".").lower()
    if not ext:
        raise ValidationError("File context lacks a valid structural extension type.")

    if ext not in SUPPORTED_VIDEO_FORMATS:
        raise ValidationError(f"Target file extension format is not supported: '.{ext}'")


# ---------------------------------------------------------
# TRACK METRIC CONTROLS
# ---------------------------------------------------------
def validate_file_size(file_size: int) -> None:
    """
    Validates payload weight limits prior to disk buffer allocations.
    """
    if file_size <= 0:
        raise ValidationError("Target asset footprint data matches an invalid byte length.")

    if file_size > MAX_BYTES:
        raise ValidationError(
            f"Payload weight limit breached. Allocated max is {MAX_UPLOAD_SIZE_MB}MB."
        )


def validate_duration(duration_seconds: Optional[float]) -> None:
    """
    Validates metadata duration profiles to optimize processing times across GPU queues.
    """
    if duration_seconds is None:
        return

    if duration_seconds <= 0:
        raise ValidationError("Parsed asset timeline metrics match an invalid duration length.")

    if duration_seconds > MAX_VIDEO_DURATION_SECONDS:
        raise ValidationError(
            f"Asset timeline exceeds system parameters. Allocated max is {MAX_VIDEO_DURATION_SECONDS}s."
        )


# ---------------------------------------------------------
# ROBUST MIME TYPE SANITIZATION
# ---------------------------------------------------------
def validate_mime_type(filename: str, content_type: Optional[str] = None) -> None:
    """
    Validates MIME type assignments by stripping out extra header parameters 
    and matching them against system-approved values.
    """
    # CRITICAL FIX: Extract the core MIME type, discarding parameters like charsets or boundaries
    if content_type:
        clean_content_type = content_type.split(";")[0].strip().lower()
        if clean_content_type not in SUPPORTED_MIME_TYPES:
            raise ValidationError(f"Target streaming format type is not supported: '{clean_content_type}'")

    # Inferred extension matching check
    guessed_type, _ = mimetypes.guess_type(filename)
    if guessed_type:
        clean_guessed_type = guessed_type.split(";")[0].strip().lower()
        if clean_guessed_type not in SUPPORTED_MIME_TYPES:
            raise ValidationError(f"Inferred media structure maps to an unapproved format: '{clean_guessed_type}'")


# ---------------------------------------------------------
# SECURITY-HARDENED PATH TRAVERSAL GUARD
# ---------------------------------------------------------
def validate_safe_path(target_path: str, base_root: str = BASE_SCRATCH_ROOT) -> None:
    """
    Enforces strict path containment rules using absolute resolution.
    Blocks directory traversal, symbol escapes, and local file access exploits.
    """
    if not target_path:
        raise ValidationError("Target disk destination tracking sequence is empty.")

    try:
        # CRITICAL FIX: Resolve paths completely to remove symlinks and relative markers
        resolved_root = Path(base_root).resolve(strict=False)
        resolved_target = Path(target_path).resolve(strict=False)

        # Enforce boundary containment: the target directory must sit inside the root scratch space
        if resolved_root not in resolved_target.parents and resolved_root != resolved_target:
            raise ValidationError("Security violation: path traversal escape vector intercepted.")

    except Exception as exc:
        if isinstance(exc, ValidationError):
            raise
        raise ValidationError(f"Failed to verify file security permissions: {str(exc)}")


# ---------------------------------------------------------
# PRIMARY ENTRYPOINT PIPELINE HANDLER
# ---------------------------------------------------------
def validate_file(
    filename: str,
    file_size: Optional[int] = None,
    content_type: Optional[str] = None,
    duration_seconds: Optional[float] = None
) -> None:
    """
    Primary composite verification entrypoint for your ingestion gateway handlers.
    Must pass successfully before worker nodes are dispatched to run any tasks.
    """
    validate_filename(filename)

    if file_size is not None:
        validate_file_size(file_size)

    if content_type is not None or filename is not None:
        validate_mime_type(filename, content_type)

    validate_duration(duration_seconds)
