import os
from enum import Enum
from pathlib import Path
from typing import Set, Dict

# ---------------------------------------------------------
# SYSTEM IDENTITY & ENVIRONMENTS
# ---------------------------------------------------------
APP_NAME = "ClipForge AI"
APP_VERSION = "1.0.0"

SERVICE_ROLE_API = "api"
SERVICE_ROLE_WORKER = "worker"
SERVICE_ROLE_GPU = "gpu_worker"
SERVICE_ROLE_RENDER = "render_worker"


# ---------------------------------------------------------
# JOB STATES (DISTRIBUTED STATE ENGINE TARGETS)
# ---------------------------------------------------------
class JobStatus(str, Enum):
    QUEUED = "queued"
    DOWNLOADING = "downloading"
    TRANSCRIBING = "transcribing"
    SEGMENTING = "segmenting"
    SCORING = "scoring"
    RENDERING = "rendering"
    UPLOADING = "uploading"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


# ---------------------------------------------------------
# PIPELINE STAGES (AI WORKFLOW TRACKERS - SYNCED WITH SCHEMAS)
# ---------------------------------------------------------
class PipelineStage(str, Enum):
    INGESTION = "ingestion"
    AUDIO_EXTRACTION = "audio_extraction"
    TRANSCRIPTION = "transcription"
    SEGMENTATION = "segmentation"
    SCORING = "scoring"                 # CRITICAL FIX: Aligned with backend scoring execution layer
    SPLITTING = "splitting"             # CRITICAL FIX: Aligned with Pydantic schema validation options
    CLIP_RENDERING = "clip_rendering"
    UPLOAD = "upload"


# ---------------------------------------------------------
# ERROR CODES (GLOBAL REJECTION MAPS)
# ---------------------------------------------------------
class ErrorCode(str, Enum):
    VALIDATION_ERROR = "VALIDATION_ERROR"
    AUTH_ERROR = "AUTH_ERROR"
    AUTHORIZATION_ERROR = "AUTHORIZATION_ERROR"

    PIPELINE_ERROR = "PIPELINE_ERROR"
    TRANSCRIPTION_ERROR = "TRANSCRIPTION_ERROR"
    VIDEO_PROCESSING_ERROR = "VIDEO_PROCESSING_ERROR"
    HIGHLIGHT_ERROR = "HIGHLIGHT_ERROR"

    QUEUE_ERROR = "QUEUE_ERROR"
    STORAGE_ERROR = "STORAGE_ERROR"
    EXTERNAL_SERVICE_ERROR = "EXTERNAL_SERVICE_ERROR"

    RATE_LIMIT = "RATE_LIMIT"
    JOB_NOT_FOUND = "JOB_NOT_FOUND"
    JOB_STATE_ERROR = "JOB_STATE_ERROR"

    INTERNAL_ERROR = "INTERNAL_ERROR"


# ---------------------------------------------------------
# MEDIA PIPELINE SPECIFICATIONS & CONSTRAINTS
# ---------------------------------------------------------
MAX_UPLOAD_SIZE_MB = 500
MAX_VIDEO_DURATION_SECONDS = 1800  # 30 Minutes
MAX_CLIPS_PER_JOB = 20

# CRITICAL FIX: Explicit mapping between raw extensions and official MIME specs
SUPPORTED_MIME_TYPES: Dict[str, str] = {
    "video/mp4": "mp4",
    "video/mov": "mov",
    "video/quicktime": "mov",
    "video/mkv": "mkv",
    "video/x-matroska": "mkv",
    "video/webm": "webm"
}

SUPPORTED_VIDEO_FORMATS: Set[str] = set(SUPPORTED_MIME_TYPES.values())
SUPPORTED_AUDIO_SAMPLE_RATE = 16000


# ---------------------------------------------------------
# AI MODEL SELECTION ARCHETYPES
# ---------------------------------------------------------
DEFAULT_WHISPER_MODEL = "small"
DEFAULT_DEVICE = "cpu"
DEFAULT_COMPUTE_TYPE = "int8"

GPU_WHISPER_MODEL = "medium"
GPU_DEVICE = "cuda"
GPU_COMPUTE_TYPE = "float16"


# ---------------------------------------------------------
# CONCURRENCY AND EXECUTION LIMITS
# ---------------------------------------------------------
MAX_CONCURRENT_JOBS_PER_WORKER = 2
WORKER_TIMEOUT_SECONDS = 900  # 15 minutes
RETRY_LIMIT = 3
RETRY_BACKOFF_SECONDS = 5


# ---------------------------------------------------------
# BROKER QUEUE CHANNEL TOPICS
# ---------------------------------------------------------
QUEUE_DOWNLOAD = "queue:download"
QUEUE_TRANSCRIBE = "queue:transcribe"
QUEUE_SEGMENT = "queue:segment"
QUEUE_RENDER = "queue:render"
QUEUE_UPLOAD = "queue:upload"


# ---------------------------------------------------------
# STORAGE KEYS / CLOUD OBJECT CONTAINERS
# ---------------------------------------------------------
STORAGE_BUCKET_RAW = "raw-videos"
STORAGE_BUCKET_AUDIO = "audio-files"
STORAGE_BUCKET_CLIPS = "generated-clips"
STORAGE_BUCKET_THUMBNAILS = "thumbnails"


# ---------------------------------------------------------
# WEBHOOK EVENTS (AUTOMATION ENGINE OUTPUT CONTRACTS)
# ---------------------------------------------------------
class WebhookEventType(str, Enum):
    JOB_CREATED = "job.created"
    JOB_STARTED = "job.started"
    JOB_PROGRESS = "job.progress"
    JOB_COMPLETED = "job.completed"
    JOB_FAILED = "job.failed"

    CLIP_GENERATED = "clip.generated"


# ---------------------------------------------------------
# METRICS LABELS (PROMETHEUS/GRAFANA ENGINE TARGETS)
# ---------------------------------------------------------
METRIC_JOB_DURATION = "job_duration_seconds"
METRIC_JOB_FAILURES = "job_failures_total"
METRIC_QUEUE_DEPTH = "queue_depth"
METRIC_ACTIVE_WORKERS = "active_workers"


# ---------------------------------------------------------
# SECURITY CONTRACT PARAMETERS
# ---------------------------------------------------------
MAX_REQUESTS_PER_MINUTE = 60
API_KEY_LENGTH = 32
JWT_EXPIRY_SECONDS = 3600


# ---------------------------------------------------------
# OS-INDEPENDENT SCRATCHPATH PATH ENGINE DEFINITIONS
# ---------------------------------------------------------
# CRITICAL FIX: Utilize explicit pathlib token instances linked to dynamic environmental entries
BASE_SCRATCH_ROOT = Path(os.getenv("CLIPFORGE_SCRATCH_DIR", "/tmp/clipforge")).resolve()

TEMP_DIR = BASE_SCRATCH_ROOT
TEMP_VIDEO_DIR = BASE_SCRATCH_ROOT / "videos"
TEMP_AUDIO_DIR = BASE_SCRATCH_ROOT / "audio"
TEMP_RENDER_DIR = BASE_SCRATCH_ROOT / "render"


# ---------------------------------------------------------
# GLOBAL OBSERVABILITY TELEMETRY MATRIX CONTEXT KEYS
# ---------------------------------------------------------
LOG_JOB_ID = "job_id"
LOG_USER_ID = "user_id"
LOG_STAGE = "stage"
LOG_REQUEST_ID = "request_id"
