from pydantic import BaseModel, Field, HttpUrl
from typing import List, Optional, Dict, Any
from datetime import datetime


# ---------------------------------------------------------
# USER CONTEXT (MULTI-TENANT CORE)
# ---------------------------------------------------------
class UserContext(BaseModel):
    user_id: str = Field(..., description="Unique user identifier")
    plan: str = Field(default="free", description="Subscription tier")
    email: Optional[str] = None


# ---------------------------------------------------------
# FILE METADATA
# ---------------------------------------------------------
class FileMeta(BaseModel):
    filename: str
    content_type: str
    size_bytes: Optional[int] = None
    duration_seconds: Optional[float] = None


# ---------------------------------------------------------
# CLIP REQUEST (API INPUT CONTRACT)
# ---------------------------------------------------------
class ClipCreateRequest(BaseModel):
    source_url: Optional[HttpUrl] = Field(
        None,
        description="Optional remote video URL"
    )

    webhook_url: Optional[HttpUrl] = Field(
        None,
        description="Callback URL when job completes"
    )

    language: Optional[str] = Field(
        default="en",
        description="Transcription language"
    )

    max_clips: Optional[int] = Field(
        default=5,
        ge=1,
        le=20,
        description="Maximum number of clips to generate"
    )

    highlight_strategy: Optional[str] = Field(
        default="auto",
        description="auto | engagement | sentiment | keyword"
    )


# ---------------------------------------------------------
# JOB CREATION RESPONSE
# ---------------------------------------------------------
class JobCreateResponse(BaseModel):
    job_id: str
    status: str = "queued"
    created_at: datetime
    estimated_completion_seconds: Optional[int] = None


# ---------------------------------------------------------
# JOB STATUS MODEL
# ---------------------------------------------------------
class JobStatus(BaseModel):
    job_id: str
    user_id: str

    status: str  # queued | processing | rendering | completed | failed

    progress: float = Field(
        default=0.0,
        ge=0.0,
        le=1.0,
        description="Progress from 0 to 1"
    )

    current_stage: Optional[str] = None

    created_at: datetime
    updated_at: datetime

    error: Optional[str] = None


# ---------------------------------------------------------
# TRANSCRIPT SEGMENT (AI OUTPUT)
# ---------------------------------------------------------
class TranscriptSegment(BaseModel):
    start: float
    end: float
    text: str
    confidence: Optional[float] = None


# ---------------------------------------------------------
# CLIP SEGMENT (HIGHLIGHT ENGINE OUTPUT)
# ---------------------------------------------------------
class ClipSegment(BaseModel):
    start: float
    end: float
    score: float
    reason: Optional[str] = None


# ---------------------------------------------------------
# CLIP OUTPUT
# ---------------------------------------------------------
class ClipOutput(BaseModel):
    clip_id: str
    video_url: str
    thumbnail_url: Optional[str] = None

    start: float
    end: float

    duration: float

    transcript: Optional[str] = None


# ---------------------------------------------------------
# JOB RESULT PAYLOAD
# ---------------------------------------------------------
class JobResult(BaseModel):
    job_id: str
    clips: List[ClipOutput]

    total_clips: int
    processing_time_seconds: float


# ---------------------------------------------------------
# WEBHOOK EVENT PAYLOAD (FOR n8n / SaaS AUTOMATION)
# ---------------------------------------------------------
class WebhookEvent(BaseModel):
    event_type: str  # job.completed | job.failed | clip.created

    job_id: str
    user_id: str

    timestamp: datetime

    data: Dict[str, Any]


# ---------------------------------------------------------
# AI PIPELINE STATE (INTERNAL WORKER COMMUNICATION)
# ---------------------------------------------------------
class PipelineState(BaseModel):
    job_id: str
    stage: str

    video_path: Optional[str] = None
    audio_path: Optional[str] = None

    transcript: Optional[List[TranscriptSegment]] = None
    segments: Optional[List[ClipSegment]] = None

    metadata: Dict[str, Any] = Field(default_factory=dict)


# ---------------------------------------------------------
# ERROR RESPONSE MODEL
# ---------------------------------------------------------
class ErrorResponse(BaseModel):
    status: str = "error"
    message: str
    code: Optional[str] = None
    details: Optional[Dict[str, Any]] = None
