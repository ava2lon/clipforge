from typing import Optional, Dict, Any


# ---------------------------------------------------------
# BASE EXCEPTION (ALL SYSTEM ERRORS DERIVE FROM THIS)
# ---------------------------------------------------------
class ClipBaseException(Exception):
    """
    Root exception for entire ClipForge AI system.
    All internal errors MUST inherit from this.
    """

    def __init__(
        self,
        message: str,
        code: str = "CLIP_ERROR",
        status_code: int = 500,
        details: Optional[Dict[str, Any]] = None,
        retryable: bool = False
    ):
        super().__init__(message)

        self.message = message
        self.code = code
        self.status_code = status_code
        self.details = details or {}
        self.retryable = retryable


# ---------------------------------------------------------
# VALIDATION ERRORS (USER INPUT / API LAYER)
# ---------------------------------------------------------
class ValidationError(ClipBaseException):
    """
    Raised when input payload is invalid.
    Maps to HTTP 400.
    """

    def __init__(self, message: str, details: Optional[Dict[str, Any]] = None):
        super().__init__(
            message=message,
            code="VALIDATION_ERROR",
            status_code=400,
            details=details,
            retryable=False
        )


# ---------------------------------------------------------
# AUTHENTICATION / AUTHORIZATION ERRORS
# ---------------------------------------------------------
class AuthenticationError(ClipBaseException):
    """
    Invalid API key / token / session.
    """

    def __init__(self, message: str = "Authentication failed"):
        super().__init__(
            message=message,
            code="AUTH_ERROR",
            status_code=401,
            retryable=False
        )


class AuthorizationError(ClipBaseException):
    """
    User does not have access to resource.
    """

    def __init__(self, message: str = "Access denied"):
        super().__init__(
            message=message,
            code="AUTHORIZATION_ERROR",
            status_code=403,
            retryable=False
        )


# ---------------------------------------------------------
# PIPELINE ERRORS (AI / VIDEO PROCESSING)
# ---------------------------------------------------------
class PipelineError(ClipBaseException):
    """
    Generic failure in AI/video pipeline.
    Used across workers (CPU/GPU/render).
    """

    def __init__(
        self,
        message: str,
        stage: str = "unknown",
        retryable: bool = True,
        details: Optional[Dict[str, Any]] = None
    ):
        super().__init__(
            message=message,
            code="PIPELINE_ERROR",
            status_code=500,
            details={
                "stage": stage,
                **(details or {})
            },
            retryable=retryable
        )


class TranscriptionError(PipelineError):
    """
    Whisper / ASR failures.
    """

    def __init__(self, message: str = "Transcription failed"):
        super().__init__(
            message=message,
            stage="transcription",
            retryable=True
        )


class VideoProcessingError(PipelineError):
    """
    FFmpeg / MoviePy failures.
    """

    def __init__(self, message: str = "Video processing failed"):
        super().__init__(
            message=message,
            stage="video_processing",
            retryable=True
        )


class HighlightDetectionError(PipelineError):
    """
    AI scoring / segmentation failure.
    """

    def __init__(self, message: str = "Highlight detection failed"):
        super().__init__(
            message=message,
            stage="highlight_detection",
            retryable=True
        )


# ---------------------------------------------------------
# INFRASTRUCTURE ERRORS (REDIS / STORAGE / QUEUE)
# ---------------------------------------------------------
class QueueError(ClipBaseException):
    """
    Redis / broker failure.
    """

    def __init__(self, message: str = "Queue system error"):
        super().__init__(
            message=message,
            code="QUEUE_ERROR",
            status_code=503,
            retryable=True
        )


class StorageError(ClipBaseException):
    """
    Object storage (S3 / R2 / GCS) failure.
    """

    def __init__(self, message: str = "Storage operation failed"):
        super().__init__(
            message=message,
            code="STORAGE_ERROR",
            status_code=502,
            retryable=True
        )


# ---------------------------------------------------------
# EXTERNAL SERVICE ERRORS (LLM / GPU ENDPOINTS)
# ---------------------------------------------------------
class ExternalServiceError(ClipBaseException):
    """
    Third-party API failure (LLM, GPU server, etc.)
    """

    def __init__(
        self,
        message: str,
        service: str = "unknown"
    ):
        super().__init__(
            message=message,
            code="EXTERNAL_SERVICE_ERROR",
            status_code=502,
            details={"service": service},
            retryable=True
        )


# ---------------------------------------------------------
# RATE LIMITING
# ---------------------------------------------------------
class RateLimitError(ClipBaseException):
    """
    Too many requests per user/API key.
    """

    def __init__(self, message: str = "Rate limit exceeded"):
        super().__init__(
            message=message,
            code="RATE_LIMIT",
            status_code=429,
            retryable=True
        )


# ---------------------------------------------------------
# JOB STATE ERRORS (DISTRIBUTED SYSTEM CONTROL)
# ---------------------------------------------------------
class JobNotFoundError(ClipBaseException):
    """
    Job ID does not exist in distributed store.
    """

    def __init__(self, job_id: str):
        super().__init__(
            message=f"Job not found: {job_id}",
            code="JOB_NOT_FOUND",
            status_code=404,
            retryable=False,
            details={"job_id": job_id}
        )


class JobStateError(ClipBaseException):
    """
    Invalid job state transition.
    """

    def __init__(self, message: str):
        super().__init__(
            message=message,
            code="JOB_STATE_ERROR",
            status_code=409,
            retryable=False
        )


# ---------------------------------------------------------
# INTERNAL SYSTEM FAILURE (CATCH-ALL)
# ---------------------------------------------------------
class InternalSystemError(ClipBaseException):
    """
    Unexpected system crash or unknown failure.
    """

    def __init__(self, message: str = "Internal system error"):
        super().__init__(
            message=message,
            code="INTERNAL_ERROR",
            status_code=500,
            retryable=False
        )
