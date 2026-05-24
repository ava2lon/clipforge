from __future__ import annotations

import threading
from typing import Any, Dict, Optional

from faster_whisper import WhisperModel

from config import (
    WHISPER_MODEL,
    WHISPER_DEVICE,
    WHISPER_COMPUTE_TYPE,
)

from core.state import AppState
from logging import getLogger


logger = getLogger("clipforge.ai.loader")


# =========================================================
# INTERNAL STATE
# =========================================================

_model_lock = threading.Lock()
_models_loaded = False


# =========================================================
# MODEL LOADER
# =========================================================


def _load_whisper_model() -> WhisperModel:
    """
    Loads Faster-Whisper model.
    Production-safe initialization.
    """

    logger.info(
        "Loading Faster-Whisper model",
        extra={
            "model": WHISPER_MODEL,
            "device": WHISPER_DEVICE,
            "compute_type": WHISPER_COMPUTE_TYPE,
        },
    )

    model = WhisperModel(
        model_size_or_path=WHISPER_MODEL,
        device=WHISPER_DEVICE,
        compute_type=WHISPER_COMPUTE_TYPE,
    )

    logger.info("Faster-Whisper model loaded successfully")

    return model


# =========================================================
# PUBLIC API
# =========================================================


def load_models() -> Dict[str, Any]:
    """
    Loads and registers all AI models.
    Called during application startup.
    """

    global _models_loaded

    with _model_lock:

        # Prevent duplicate loading
        if _models_loaded:
            existing = AppState.get_models()
            if existing:
                return existing

        whisper_model = _load_whisper_model()

        models = {
            "whisper": whisper_model,
        }

        AppState.set_models(models)

        _models_loaded = True

        logger.info("All AI models registered into AppState")

        return models



def get_model(name: str) -> Any:
    """
    Retrieve a loaded model by name.
    """

    models = AppState.get_models()

    if not models:
        raise RuntimeError("AI models are not initialized")

    model = models.get(name)

    if not model:
        raise RuntimeError(f"Requested model not found: {name}")

    return model



def get_whisper_model() -> WhisperModel:
    """
    Convenience accessor.
    """

    return get_model("whisper")



def models_loaded() -> bool:
    """
    Returns model readiness state.
    """

    return _models_loaded


# =========================================================
# WARMUP
# =========================================================


def warmup_models() -> None:
    """
    Executes lightweight inference warmup.
    Prevents first-request latency spikes.
    """

    try:
        model = get_whisper_model()

        # Tiny silent buffer inference warmup
        segments, _ = model.transcribe(
            audio=[],
            language="en",
            beam_size=1,
        )

        list(segments)

        logger.info("AI warmup completed")

    except Exception as exc:
        logger.warning(
            "Warmup skipped or failed",
            extra={"error": str(exc)},
        )
