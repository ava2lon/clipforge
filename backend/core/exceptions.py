from typing import Optional, Dict, Any


# ---------------------------------------------------------
# BASE EXCEPTION (ALL SYSTEM ERRORS DERIVE FROM THIS)
# ---------------------------------------------------------
class ClipBaseException(Exception):
    """
    Root exception for the entire ClipForge AI system.
    Provides complete structured context serialization for logging and API layers.
    """

    def __init__(
        self,
        message: str,
        code: str = "CLIP_ERROR",
        status_code: int = 500,
        details: Optional[Dict[str, Any]] = None,
        retryable: bool = False
    ):
        # Initialize standard Exception class with a clean string representation
        super().__init__(message)

        self.message = message
        self.code = code
        self.status_code = status_code
        self.details = details if details is not None else {}
        self.retryable = retryable

    def __str__(self) -> str:
        """
        CRITICAL FIX: Overridden to ensure all structured metadata is retained 
        when exceptions are serialized by logs or message queues.
        """
        return (
            f"[{self.code}] status_code={self.status_code} | "
            f"message='{self.message}' | retryable={self.retryable} | details={self.details}"
        )

    def to_dict(self) -> Dict[str, Any]:
        """
        Transforms exception tracking metrics into a clean dictionary payload
        compatible with your API schemas and outbound webhook events.
        """
        return {
            "status": "error",
            "code": self.code,
            "message": self.message,
            "details": self.details,
            "retryable": self.retryable
        }


# ---------------------------------------------------------
# VALIDATION ERRORS (USER INPUT / API LAYER)
# ---------------------------------------------------------
class ValidationError(ClipBaseException):
    """
    Raised when input payload validation checks fail.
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
    Raised on invalid or missing credentials, tokens, or sessions.
    Maps to HTTP 401.
    """

    def __init__(self, message: str = "Authentication failed", details: Optional[Dict[str, Any]] = None):
        super().__init__(
            message=message,
            code="AUTH_ERROR",
            status_code=401,
            details=details,
            retryable=False
        )


class AuthorizationError(ClipBaseException):
    """
    Raised when an authenticated user lacks permissions for a target resource.
    Maps to HTTP 403.
    """

    def __init__(self, message: str = "Access denied", details: Optional[Dict[str, Any]] = None):
        super().__init__(
            message=message,
            code="AUTHORIZATION_ERROR",
            status_code=403,
            details=details,
            retryable=False
        )


# ---------------------------------------------------------
# PIPELINE ERRORS (AI / VIDEO PROCESSING)
# ---------------------------------------------------------
class PipelineError(ClipBaseException):
    """
    Generic failure in the AI or video generation pipelines.
    Designed for safe contextual metadata mergers across distributed tasks.
    """

    def __init__(
        self,
        message: str,
        stage: str = "unknown",
        retryable: bool = True,
        details: Optional[Dict[str, Any]] = None
    ):
        # CRITICAL FIX: Safe, non-destructive isolation dictionary initialization
        merged_details = {"stage": stage}
        if details:
            merged_details.update(details)

        super().__init__(
            message=message,
            code="PIPELINE_ERROR",
            status_code=500,
            details=merged_details,
            retryable=retryable
        )


class TranscriptionError(PipelineError):
    """
    Raised on underlying Faster-Whisper or ASR system execution failures.
    """

    def __init__(
        self, 
        message: str = "Transcription failed", 
        retryable: bool = True, 
        details: Optional[Dict[str, Any]] = None
    ):
        # CRITICAL FIX: Allow the retryable flag to be turned off for permanent failures
        super().__init__(
            message=message,
            stage="transcription",
            retryable=retryable,
            details=details
        )


class VideoProcessingError(PipelineError):
    """
    Raised when video slicing operations fail inside FFmpeg or backend layout utilities.
    """

    def __init__(
        self, 
        message: str = "Video processing failed", 
        retryable: bool = True, 
        details: Optional[Dict[str, Any]] = None
    ):
        super().__init__(
            message=message,
            stage="video_processing",
            retryable=retryable,
            details=details
        )


class HighlightDetectionError(PipelineError):
    """
    Raised when virality scoring or timeline segmentation workflows crash.
    """

    def __init__(
        self, 
        message: str = "Highlight detection failed", 
        retryable: bool = True, 
        details: Optional[Dict[str, Any]] = None
    ):
        super().__init__(
            message=message,
            stage="highlight_detection",
            retryable=retryable,
            details=details
        )


# ---------------------------------------------------------
# INFRASTRUCTURE ERRORS (REDIS / STORAGE / QUEUE)
# ---------------------------------------------------------
class QueueError(ClipBaseException):
    """
    Raised on failures within the Redis broker connection or messaging layers.
    """

    def __init__(self, message: str = "Queue system error", details: Optional[Dict[str, Any]] = None):
        super().__init__(
            message=message,
            code="QUEUE_ERROR",
            status_code=503,
            details=details,
            retryable=True
        )


class StorageError(ClipBaseException):
    """
    Raised when operations fail inside object storage buckets (S3/R2/GCS).
    """

    def __init__(self, message: str = "Storage operation failed", details: Optional[Dict[str, Any]] = None):
        super().__init__(
            message=message,
            code="STORAGE_ERROR",
            status_code=502,
            details=details,
            retryable=True
        )


# ---------------------------------------------------------
# EXTERNAL SERVICE ERRORS (LLM / GPU ENDPOINTS)
# ---------------------------------------------------------
class ExternalServiceError(ClipBaseException):
    """
    Raised on connection drops or error payloads from third-party APIs.
    """

    def __init__(
        self,
        message: str,
        service: str = "unknown",
        retryable: bool = True,
        details: Optional[Dict[str, Any]] = None
    ):
        merged_details = {"service": service}
        if details:
            merged_details.update(details)

        super().__init__(
            message=message,
            code="EXTERNAL_SERVICE_ERROR",
            status_code=502,
            details=merged_details,
            retryable=retryable
        )


# ---------------------------------------------------------
# RATE LIMITING
# ---------------------------------------------------------
class RateLimitError(ClipBaseException):
    """
    Raised when request throughput limits are exceeded.
    Maps to HTTP 429.
    """

    def __init__(self, message: str = "Rate limit exceeded", details: Optional[Dict[str, Any]] = None):
        super().__init__(
            message=message,
            code="RATE_LIMIT",
            status_code=429,
            details=details,
            retryable=True
        )


# ---------------------------------------------------------
# JOB STATE ERRORS (DISTRIBUTED SYSTEM CONTROL)
# ---------------------------------------------------------
class JobNotFoundError(ClipBaseException):
    """
    Raised when a requested Job ID cannot be found within your Redis state store.
    """

    def __init__(self, job_id: str):
        super().__init__(
            message=f"Job mapping coordinates match no records: '{job_id}'",
            code="JOB_NOT_FOUND",
            status_code=404,
            retryable=False,
            details={"job_id": job_id}
        )


class JobStateError(ClipBaseException):
    """
    Raised when a task triggers an invalid or out-of-order state transition.
    """

    def __init__(self, message: str, details: Optional[Dict[str, Any]] = None):
        super().__init__(
            message=message,
            code="JOB_STATE_ERROR",
            status_code=409,
            details=details,
            retryable=False
        )


# ---------------------------------------------------------
# INTERNAL SYSTEM FAILURE (CATCH-ALL)
# ---------------------------------------------------------
class InternalSystemError(ClipBaseException):
    """
    Fallback catch-all exception for unhandled application errors or system crashes.
    """

    def __init__(self, message: str = "Internal system error", details: Optional[Dict[str, Any]] = None):
        super().__init__(
            message=message,
            code="INTERNAL_ERROR",
            status_code=500,
            details=details,
            retryable=False
        )
