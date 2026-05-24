from __future__ import annotations

import logging
import threading
import numpy as np
from typing import Any, Dict, Optional

from faster_whisper import WhisperModel

# Enforce clean package lookups using verified architecture constants
from app.config import settings
from core.state import AppState
from core.exceptions import PipelineError

logger = logging.getLogger("clipforge.ai.loader")

# ---------------------------------------------------------
# MUTEX STATE MATRIX
# ---------------------------------------------------------
_model_lock = threading.RLock()  # Re-entrant lock to prevent nested thread deadlock conditions
_models_loaded = False


# ---------------------------------------------------------
# MODEL INITIALIZATION CORE
# ---------------------------------------------------------
def _load_whisper_model() -> WhisperModel:
    """
    Instantiates the Faster-Whisper weights safely into memory space.
    """
    logger.info(
        "Initializing Faster-Whisper layer metrics on target compute node",
        extra={
            "model": settings.WHISPER_MODEL,
            "device": settings.WHISPER_DEVICE,
            "compute_type": settings.WHISPER_COMPUTE_TYPE,
        },
    )

    try:
        # Instantiate model weights into thread memory
        model = WhisperModel(
            model_size_or_path=settings.WHISPER_MODEL,
            device=settings.WHISPER_DEVICE,
            compute_type=settings.WHISPER_COMPUTE_TYPE,
        )
        logger.info("Faster-Whisper neural layers loaded successfully.")
        return model
    except Exception as err:
        raise PipelineError(
            message=f"Model weight memory allocation mapping error: {str(err)}",
            stage="ingestion"
        )


# ---------------------------------------------------------
# PUBLIC EXECUTION FACTORY
# ---------------------------------------------------------
def load_models() -> Dict[str, Any]:
    """
    Loads and registers all AI weights within the global Application State container.
    Guarantees idempotency via re-entrant mutual exclusion bounds.
    """
    global _models_loaded

    with _model_lock:
        if _models_loaded:
            existing = AppState.get_models()
            if existing and "whisper" in existing:
                return existing

        whisper_instance = _load_whisper_model()
        models = {
            "whisper": whisper_instance,
        }

        AppState.set_models(models)
        _models_loaded = True
        
        logger.info("All AI models registered into system state successfully.")
        return models


def get_model(name: str) -> Any:
    """
    Thread-safe model instance lookups. Prevents dirty reads during multi-worker execution cycles.
    """
    with _model_lock:
        models = AppState.get_models()
        if not models:
            raise RuntimeError("[AI Loader Exception]: Infrastructure systems are not yet initialized.")

        model = models.get(name)
        if not model:
            raise RuntimeError(f"[AI Loader Exception]: Target model parameters map matches no records: '{name}'")

        return model


def get_whisper_model() -> WhisperModel:
    """
    Dedicated convenience interface wrapper tracking transcript operations.
    """
    return get_model("whisper")


def models_loaded() -> bool:
    """
    Atomic verification lookup checking operational state readiness.
    """
    with _model_lock:
        return _models_loaded


# ---------------------------------------------------------
# COMPUTATIONAL ENGINE WARMUP UTILITY
# ---------------------------------------------------------
def warmup_models() -> None:
    """
    Executes a lightweight, realistic 16kHz silent waveform inference run.
    Ensures execution caches are hot, preventing first-request latency spikes.
    """
    try:
        model = get_whisper_model()

        # CRITICAL FIX: Generate 1-second of authentic 16kHz audio data to prevent VRAM allocation page errors
        sample_rate = 16000
        duration = 1.0
        synthetic_silent_waveform = np.zeros(int(sample_rate * duration), dtype=np.float32)

        # Trigger inference execution sequence to populate engine caches safely
        segments, _ = model.transcribe(
            audio=synthetic_silent_waveform,
            language="en",
            beam_size=1,
        )

        # Exhaust iterator frames to ensure complete model execution path processing
        list(segments)
        logger.info("AI execution warmups completed successfully. System hot.")

    except Exception as exc:
        logger.warning(
            "AI hardware pipeline warmups skipped or dropped",
            extra={"error": str(exc)},
        )
