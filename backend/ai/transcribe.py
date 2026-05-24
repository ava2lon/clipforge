from __future__ import annotations

import time
from typing import Dict, Any, List

from faster_whisper.transcribe import Segment

from ai.loader import get_whisper_model
from core.logger import get_logger


logger = get_logger("clipforge.transcribe")


# =========================================================
# TRANSCRIPTION ENGINE
# =========================================================

def transcribe_audio(
    audio_path: str,
    language: str = "auto",
    beam_size: int = 5,
) -> Dict[str, Any]:
    """
    Transcribes audio using Faster-Whisper.
    Returns normalized enterprise transcription payload.
    """

    start_time = time.time()

    logger.info(
        "Starting transcription",
        extra={
            "audio_path": audio_path,
            "language": language,
        },
    )

    model = get_whisper_model()

    segments, info = model.transcribe(
        audio=audio_path,
        language=None if language == "auto" else language,
        beam_size=beam_size,
        vad_filter=True,
    )

    normalized_segments: List[Dict[str, Any]] = []

    for segment in segments:

        normalized_segments.append({
            "start": float(segment.start),
            "end": float(segment.end),
            "text": segment.text.strip(),
        })

    duration = time.time() - start_time

    logger.info(
        "Transcription completed",
        extra={
            "segments": len(normalized_segments),
            "duration": duration,
            "language": info.language,
        },
    )

    return {
        "language": info.language,
        "duration": duration,
        "segments": normalized_segments,
    }
