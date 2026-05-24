from pydantic import BaseModel, Field, AnyHttpUrl, field_serializer, ConfigDict
from typing import List, Optional, Dict, Any
from datetime import datetime, timezone


# ---------------------------------------------------------
# GLOBAL PYDANTIC V2 BASE CONFIGURATION
# ---------------------------------------------------------
class BaseConfigModel(BaseModel):
    """
    Shared config archetype ensuring consistent cross-service serialization.
    Enforces string parsing conversions for complex URL and timestamp fields.
    """
    model_config = ConfigDict(
        populate_by_name=True,
        arbitrary_types_allowed=False,
        from_attributes=True,
    )


# ---------------------------------------------------------
# USER CONTEXT (MULTI-TENANT CORE)
# ---------------------------------------------------------
class UserContext(BaseConfigModel):
    user_id: str = Field(..., min_length=1, description="Unique multi-tenant user identifier string")
    plan: str = Field(default="free", description="Subscription access tier limit profile")
    email: Optional[str] = Field(default=None, pattern=r"^[\w\.-]+@[\w\.-]+\.\w+$")


# ---------------------------------------------------------
# FILE METADATA
# ---------------------------------------------------------
class FileMeta(BaseConfigModel):
    filename: str = Field(..., min_length=1)
    content_type: str = Field(..., min_length=3)
    size_bytes: Optional[int] = Field(default=None, ge=0)
    duration_seconds: Optional[float] = Field(default=None, ge=0.0)


# ---------------------------------------------------------
# CLIP REQUEST (API INPUT CONTRACT)
# ---------------------------------------------------------
class ClipCreateRequest(BaseConfigModel):
    source_url: Optional[AnyHttpUrl] = Field(
        default=None,
        description="Optional source link tracking remote video coordinates"
    )

    webhook_url: Optional[AnyHttpUrl] = Field(
        default=None,
        description="Callback endpoint executed when processing finalized successfully"
    )

    language: str = Field(
        default="auto",
        description="Target whisper language translation track override shorthand"
    )

    max_clips: int = Field(
        default=5,
        ge=1,
        le=20,
        description="Maximum clipped slices allowed out of single asset processing"
    )

    highlight_strategy: str = Field(
        default="auto",
        description="Target filtering mechanism parameters: auto | engagement | sentiment | keyword"
    )

    # CRITICAL FIX: Cast complex URL entities safely into standard string strings for Redis compatibility
    @field_serializer("source_url", "webhook_url")
    def _serialize_url_primitives(self, url: Optional[AnyHttpUrl]) -> Optional[str]:
        return str(url) if url else None


# ---------------------------------------------------------
# JOB CREATION RESPONSE
# ---------------------------------------------------------
class JobCreateResponse(BaseConfigModel):
    job_id: str = Field(..., min_length=1)
    status: str = Field(default="queued")
    created_at: datetime
    estimated_completion_seconds: Optional[int] = Field(default=None, ge=0)

    @field_serializer("created_at")
    def _serialize_iso_z_timestamps(self, dt: datetime) -> str:
        return dt.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


# ---------------------------------------------------------
# JOB STATUS MODEL
# ---------------------------------------------------------
class JobStatus(BaseConfigModel):
    job_id: str
    user_id: str
    status: str  # queued | processing | rendering | completed | failed

    # CRITICAL FIX: Expand validation thresholds to capture percentage increments safely
    progress: float = Field(
        default=0.0,
        ge=0.0,
        le=100.0,
        description="Operational processing completion percentage tracker"
    )

    current_stage: Optional[str] = Field(default=None, description="Active step: transcribing | scoring | splitting")
    created_at: datetime
    updated_at: datetime
    error: Optional[str] = Field(default=None)

    @field_serializer("created_at", "updated_at")
    def _serialize_iso_z_timestamps(self, dt: datetime) -> str:
        return dt.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


# ---------------------------------------------------------
# TRANSCRIPT SEGMENT (AI OUTPUT WITH TOKEN DATA)
# ---------------------------------------------------------
class WordToken(BaseConfigModel):
    word: str
    start: float = Field(..., ge=0.0)
    end: float = Field(..., ge=0.0)
    probability: float = Field(..., ge=0.0, le=1.0)


class TranscriptSegment(BaseConfigModel):
    start: float = Field(..., ge=0.0)
    end: float = Field(..., ge=0.0)
    text: str
    words: List[WordToken] = Field(default_factory=list, description="Granular word-level timestamp array")


# ---------------------------------------------------------
# CLIP SEGMENT (HIGHLIGHT ENGINE OUTPUT)
# ---------------------------------------------------------
class ClipSegment(BaseConfigModel):
    start: float = Field(..., ge=0.0)
    end: float = Field(..., ge=0.0)
    score: float = Field(..., ge=0.0, le=100.0, description="Normalized virality metrics rank match")
    reason: Optional[str] = Field(default=None)


# ---------------------------------------------------------
# CLIP OUTPUT
# ---------------------------------------------------------
class ClipOutput(BaseConfigModel):
    clip_id: str
    video_url: str
    thumbnail_url: Optional[str] = Field(default=None)
    start: float = Field(..., ge=0.0)
    end: float = Field(..., ge=0.0)
    duration: float = Field(..., ge=0.0)
    text: str = Field(..., description="Cleaned snippet transcript matching audio bounds")


# ---------------------------------------------------------
# JOB RESULT PAYLOAD
# ---------------------------------------------------------
class JobResult(BaseConfigModel):
    job_id: str
    clips: List[ClipOutput] = Field(default_factory=list)
    total_clips: int = Field(..., ge=0)
    processing_time_seconds: float = Field(..., ge=0.0)


# ---------------------------------------------------------
# WEBHOOK EVENT PAYLOAD (FOR n8n / SaaS AUTOMATION)
# ---------------------------------------------------------
class WebhookEvent(BaseConfigModel):
    event_type: str  # job.completed | job.failed | clip.created
    job_id: str
    user_id: str
    timestamp: datetime
    data: Dict[str, Any] = Field(default_factory=dict)

    @field_serializer("timestamp")
    def _serialize_iso_z_timestamps(self, dt: datetime) -> str:
        return dt.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


# ---------------------------------------------------------
# AI PIPELINE STATE (INTERNAL WORKER COMMUNICATION)
# ---------------------------------------------------------
class PipelineState(BaseConfigModel):
    job_id: str
    stage: str
    video_path: Optional[str] = Field(default=None)
    audio_path: Optional[str] = Field(default=None)
    transcript: Optional[List[TranscriptSegment]] = Field(default=None)
    segments: Optional[List[ClipSegment]] = Field(default=None)
    metadata: Dict[str, Any] = Field(default_factory=dict)


# ---------------------------------------------------------
# ERROR RESPONSE MODEL
# ---------------------------------------------------------
class ErrorResponse(BaseConfigModel):
    status: str = Field(default="error")
    message: str
    code: Optional[str] = Field(default=None)
    details: Optional[Dict[str, Any]] = Field(default=None)
