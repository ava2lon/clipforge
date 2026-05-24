import os
import time
import asyncio
import logging
from typing import Dict, Any, List, Optional, Tuple

from backend.core.exceptions import PipelineError

logger = logging.getLogger("clipforge.services.transcription")

# =========================================================
# FASTER-WHISPER MODEL ENGINE INITIALIZATION
# =========================================================
WHISPER_AVAILABLE = False
model: Optional[Any] = None

try:
    from faster_whisper import WhisperModel

    MODEL_SIZE = os.getenv("WHISPER_MODEL", "base")
    DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
    COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8")

    # Initialize the model instance globally
    model = WhisperModel(
        MODEL_SIZE,
        device=DEVICE,
        compute_type=COMPUTE_TYPE
    )
    WHISPER_AVAILABLE = True
    logger.info(f"Whisper engine loaded successfully. Size: {MODEL_SIZE} | Device: {DEVICE}")

except Exception as init_exc:
    logger.critical(f"Failed to bind Faster-Whisper backend: {str(init_exc)}", exc_info=True)
    model = None
    WHISPER_AVAILABLE = False


# =========================================================
# INTERNAL FILE VALIDATION
# =========================================================
def _validate_audio(audio_path: str) -> None:
    if not audio_path or not os.path.exists(audio_path):
        raise PipelineError(
            message=f"Target file path invalid or missing from filesystem partitions: {audio_path}",
            stage="transcription"
        )


# =========================================================
# COMPLIANT SCHEMATIC NORMALIZE PASS
# =========================================================
def _normalize_segments(segments_list: List[Any]) -> List[Dict[str, Any]]:
    """
    Normalizes exhausted segment structures alongside nested word-level arrays.
    """
    normalized = []

    for seg in segments_list:
        # Extract word timestamps for high-accuracy subtitle rendering
        words_data = []
        if getattr(seg, "words", None):
            for word in seg.words:
                words_data.append({
                    "start": float(word.start),
                    "end": float(word.end),
                    "word": word.word.strip(),
                    "probability": float(word.probability)
                })

        normalized.append({
            "start": float(seg.start),
            "end": float(seg.end),
            "text": seg.text.strip(),
            "avg_logprob": float(getattr(seg, "avg_logprob", 0.0)),
            "no_speech_prob": float(getattr(seg, "no_speech_prob", 0.0)),
            "words": words_data
        })

    return normalized


# =========================================================
# CORE ASYNC TRANSCRIPTION PIPELINE
# =========================================================
async def transcribe_audio(
    audio_path: str,
    language: Optional[str] = None,
    beam_size: int = 5,
    vad_filter: bool = True
) -> Dict[str, Any]:
    """
    Asynchronously transcribes an audio file via an isolated executor thread pool.
    """
    try:
        _validate_audio(audio_path)

        if not WHISPER_AVAILABLE or model is None:
            raise PipelineError(
                message="Transcription engine initialization failure or hardware unavailable.",
                stage="transcription"
            )

        start_time = time.perf_counter()

        # CRITICAL FIX: Offload the heavy ML inference payload to a separate worker thread
        # to protect the primary FastAPI event loop from stalling.
        def _inference_wrapper() -> Tuple[List[Any], Any]:
            # Generate and immediately consume the generator inside the execution context
            generator, info = model.transcribe(
                audio_path,
                language=language,
                beam_size=beam_size,
                vad_filter=vad_filter,
                word_timestamps=True  # CRITICAL FIX: Required for dynamic vertical caption tracking
            )
            return list(generator), info

        loop = asyncio.get_running_loop()
        raw_segments, pipeline_info = await loop.run_in_executor(None, _inference_wrapper)

        # Normalize the structural properties safely
        segments = _normalize_segments(raw_segments)
        full_text = " ".join([s["text"] for s in segments]).strip()

        return {
            "text": full_text,
            "segments": segments,
            "language": getattr(pipeline_info, "language", language),
            "language_probability": float(getattr(pipeline_info, "language_probability", 0.0)),
            "duration": round(time.perf_counter() - start_time, 2)
        }

    except PipelineError:
        raise
    except Exception as exc:
        logger.error(f"Execution error encountered inside transcription thread block: {str(exc)}", exc_info=True)
        raise PipelineError(message=f"Transcription processing failure: {str(exc)}", stage="transcription")


# =========================================================
# ASYNC BATCH AGGREGATION PIPELINE
# =========================================================
async def transcribe_batch(
    audio_files: List[str],
    language: Optional[str] = None
) -> List[Dict[str, Any]]:
    """
    Concurrently processes collections of files across your worker nodes.
    """
    tasks = [
        transcribe_audio(audio_path=file, language=language)
        for file in audio_files
    ]
    return await asyncio.gather(*tasks, return_exceptions=True)


# =========================================================
# LONG FORM COMPONENT CHUNKER (FUTURE-PROOFED)
# =========================================================
async def transcribe_long_audio(audio_path: str, chunk_size: int = 600) -> Dict[str, Any]:
    """
    Asynchronously bridges long-form video files over to standard execution scopes.
    """
    # Silently handle larger media boundaries via Whisper's internal sliding VAD windows
    return await transcribe_audio(audio_path=audio_path)


# =========================================================
# TELEMETRY ANALYSIS ENGINE (HEALTH RATING)
# =========================================================
def transcription_quality(segments: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Parses segment logs and metrics to calculate an overall processing confidence score.
    """
    try:
        if not segments:
            return {"quality": "low", "confidence": 0.0, "noise_ratio": 1.0}

        total_segments = len(segments)
        avg_prob = sum(s.get("avg_logprob", 0.0) for s in segments) / total_segments
        noise_ratio = sum(1 for s in segments if s.get("no_speech_prob", 0.0) > 0.6) / total_segments

        # Map logprob distributions down onto a clean 0.0 - 1.0 linear curve
        confidence = max(0.0, min(1.0, (avg_prob + 2.5) / 2.5)) if avg_prob < 0 else 1.0

        if confidence > 0.75 and noise_ratio < 0.25:
            quality = "high"
        elif confidence > 0.45:
            quality = "medium"
        else:
            quality = "low"

        return {
            "quality": quality,
            "confidence": round(confidence, 3),
            "noise_ratio": round(noise_ratio, 3)
        }

    except Exception as exc:
        logger.error(f"Failed to generate pipeline telemetry profiles: {str(exc)}")
        raise PipelineError(message=f"Quality analytics extraction crash: {str(exc)}", stage="transcription")
