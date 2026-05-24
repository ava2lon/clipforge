from __future__ import annotations

import time
import logging
from typing import Dict, Any, List, Optional

# Standardize absolute imports matching the FastAPI deployment structure
from app.ai.loader import get_whisper_model
from core.exceptions import PipelineError

logger = logging.getLogger("clipforge.ai.transcribe")


def transcribe_audio(
    audio_path: str,
    language: str = "auto",
    beam_size: int = 5,
    word_timestamps: bool = True
) -> Dict[str, Any]:
    """
    Transcribes target audio streams utilizing Faster-Whisper.
    Enforces immediate processing to secure telemetry benchmarks.
    """
    execution_start = time.time()

    logger.info(
        "Initiating audio transcription processing sequence",
        extra={
            "audio_path": audio_path,
            "language": language,
            "beam_size": beam_size,
        },
    )

    try:
        model = get_whisper_model()

        # Execute transcription generation loop
        raw_generator, info = model.transcribe(
            audio=audio_path,
            language=None if language == "auto" else language,
            beam_size=beam_size,
            vad_filter=True,
            word_timestamps=word_timestamps, # Enable granular token slicing
        )

        normalized_segments: List[Dict[str, Any]] = []

        # CRITICAL FIX: Exhaust the lazy generator inside the monitoring block 
        # to ensure the processing time is tracked accurately.
        for segment in raw_generator:
            segment_payload = {
                "start": round(float(segment.start), 2),
                "end": round(float(segment.end), 2),
                "text": segment.text.strip(),
                "words": []
            }

            # Extract word-level timestamps to feed dynamic subtitle systems
            if word_timestamps and segment.words:
                for w in segment.words:
                    segment_payload["words"].append({
                        "word": w.word.strip(),
                        "start": round(float(w.start), 2),
                        "end": round(float(w.end), 2),
                        "probability": round(float(w.probability), 4)
                    })

            normalized_segments.append(segment_payload)

        # Calculate exact time taken to run the computation pass
        total_duration_seconds = time.time() - execution_start

        logger.info(
            "Audio transcription pipeline finalized successfully.",
            extra={
                "extracted_segments": len(normalized_segments),
                "processing_latency_seconds": round(total_duration_seconds, 2),
                "detected_language": info.language,
                "language_probability": round(info.language_probability, 4),
            },
        )

        return {
            "language": info.language,
            "language_probability": round(info.language_probability, 4),
            "processing_duration_seconds": round(total_duration_seconds, 2),
            "segments": normalized_segments,
        }

    except Exception as err:
        raise PipelineError(
            message=f"Transcription engine cluster drop: {str(err)}",
            stage="transcribing"
        )
