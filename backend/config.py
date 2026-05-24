import os
from dataclasses import dataclass


# =========================================================
# CORE APPLICATION CONFIG
# =========================================================

APP_NAME = os.getenv("APP_NAME", "clipforge-ai")
APP_ENV = os.getenv("APP_ENV", "production")

DEBUG = os.getenv("DEBUG", "false").lower() == "true"


# =========================================================
# API CONFIG
# =========================================================

API_HOST = os.getenv("API_HOST", "0.0.0.0")
API_PORT = int(os.getenv("API_PORT", "7860"))

REQUEST_TIMEOUT = int(os.getenv("REQUEST_TIMEOUT", "300"))


# =========================================================
# AI MODEL CONFIG (WHISPER)
# =========================================================

WHISPER_MODEL = os.getenv("WHISPER_MODEL", "base")
WHISPER_DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
WHISPER_COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8")

MAX_AUDIO_LENGTH_SECONDS = int(
    os.getenv("MAX_AUDIO_LENGTH_SECONDS", "7200")
)


# =========================================================
# FFmpeg CONFIG
# =========================================================

FFMPEG_BIN = os.getenv("FFMPEG_BIN", "ffmpeg")
FFPROBE_BIN = os.getenv("FFPROBE_BIN", "ffprobe")

VIDEO_WIDTH = int(os.getenv("VIDEO_WIDTH", "1080"))
VIDEO_HEIGHT = int(os.getenv("VIDEO_HEIGHT", "1920"))
FPS = int(os.getenv("FPS", "30"))


# =========================================================
# STORAGE CONFIG (HF / LOCAL / S3 READY)
# =========================================================

LOCAL_STORAGE_DIR = os.getenv(
    "LOCAL_STORAGE_DIR",
    "/tmp/clipforge"
)

UPLOAD_PROVIDER = os.getenv("UPLOAD_PROVIDER", "local")

S3_BUCKET = os.getenv("S3_BUCKET", "")
S3_REGION = os.getenv("S3_REGION", "")


# =========================================================
# QUEUE CONFIG
# =========================================================

QUEUE_BACKEND = os.getenv("QUEUE_BACKEND", "memory")  # redis / memory

REDIS_URL = os.getenv("REDIS_URL", "")

MAX_QUEUE_SIZE = int(os.getenv("MAX_QUEUE_SIZE", "1000"))


# =========================================================
# RENDERING CONFIG
# =========================================================

MAX_CLIP_LENGTH = int(os.getenv("MAX_CLIP_LENGTH", "60"))
MIN_CLIP_LENGTH = int(os.getenv("MIN_CLIP_LENGTH", "5"))

RENDER_PRESET = os.getenv("RENDER_PRESET", "veryfast")
RENDER_CRF = int(os.getenv("RENDER_CRF", "23"))


# =========================================================
# SECURITY CONFIG
# =========================================================

SECRET_KEY = os.getenv("SECRET_KEY", "CHANGE_ME_SECURELY")

SIGNATURE_TTL_SECONDS = int(
    os.getenv("SIGNATURE_TTL_SECONDS", "3600")
)


# =========================================================
# OBSERVABILITY CONFIG
# =========================================================

ENABLE_METRICS = os.getenv("ENABLE_METRICS", "true").lower() == "true"
ENABLE_TRACING = os.getenv("ENABLE_TRACING", "true").lower() == "true"

OTLP_ENDPOINT = os.getenv("OTLP_ENDPOINT", "")


# =========================================================
# WORKER CONFIG
# =========================================================

MAX_WORKERS = int(os.getenv("MAX_WORKERS", "2"))
WORKER_TIMEOUT = int(os.getenv("WORKER_TIMEOUT", "3600"))


# =========================================================
# CLEANUP CONFIG
# =========================================================

AUTO_CLEANUP_ENABLED = os.getenv("AUTO_CLEANUP", "true").lower() == "true"

CLEANUP_INTERVAL_SECONDS = int(
    os.getenv("CLEANUP_INTERVAL_SECONDS", "1800")
)


# =========================================================
# RATE LIMIT CONFIG
# =========================================================

RATE_LIMIT_PER_MINUTE = int(
    os.getenv("RATE_LIMIT_PER_MINUTE", "60")
)


# =========================================================
# DERIVED CONFIG VALIDATION
# =========================================================

def validate_config():
    """
    Ensures critical configuration is safe for production.
    """

    if APP_ENV == "production" and SECRET_KEY == "CHANGE_ME_SECURELY":
        raise RuntimeError("SECRET_KEY must be set in production")

    if UPLOAD_PROVIDER == "s3":
        if not S3_BUCKET or not S3_REGION:
            raise RuntimeError("S3 config missing")

    if QUEUE_BACKEND == "redis" and not REDIS_URL:
        raise RuntimeError("REDIS_URL required for Redis backend")


# Run validation on import
validate_config()
