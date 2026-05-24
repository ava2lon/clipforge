import os
import time
from typing import Dict, Any, List, Optional

from core.exceptions import PipelineError


# ---------------------------------------------------------
# OPTIONAL FAST-WHISPER BACKEND
# ---------------------------------------------------------
try:
    from faster_whisper import WhisperModel

    MODEL_SIZE = os.getenv("WHISPER_MODEL", "base")

    DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
    COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8")

    model = WhisperModel(
        MODEL_SIZE,
        device=DEVICE,
        compute_type=COMPUTE_TYPE
    )

    WHISPER_AVAILABLE = True

except Exception:
    model = None
    WHISPER_AVAILABLE = False


# ---------------------------------------------------------
# VALIDATION
# ---------------------------------------------------------
def _validate_audio(audio_path: str) -> None:
    if not audio_path or not os.path.exists(audio_path):
        raise PipelineError(
            message="Invalid audio input",
            stage="transcription"
        )


# ---------------------------------------------------------
# SEGMENT NORMALIZATION
# ---------------------------------------------------------
def _normalize_segments(segments) -> List[Dict[str, Any]]:
    """
    Converts Whisper output into stable internal schema.
    """

    normalized = []

    for seg in segments:

        normalized.append({
            "start": float(seg.start),
            "end": float(seg.end),
            "text": seg.text.strip(),
            "avg_logprob": getattr(seg, "avg_logprob", 0.0),
            "no_speech_prob": getattr(seg, "no_speech_prob", 0.0)
        })

    return normalized


# ---------------------------------------------------------
# CORE TRANSCRIPTION ENGINE
# ---------------------------------------------------------
def transcribe_audio(
    audio_path: str,
    language: Optional[str] = None,
    beam_size: int = 5,
    vad_filter: bool = True
) -> Dict[str, Any]:
    """
    Transcribes audio using Fast-Whisper backend.
    Output:
        {
            "text": str,
            "segments": [...],
            "language": str
        }
    """

    try:
        _validate_audio(audio_path)

        if not WHISPER_AVAILABLE:
            raise PipelineError(
                message="Whisper backend not available",
                stage="transcription"
            )

        start_time = time.time()

        segments, info = model.transcribe(
            audio_path,
            language=language,
            beam_size=beam_size,
            vad_filter=vad_filter
        )

        segments = _normalize_segments(segments)

        text = " ".join([s["text"] for s in segments])

        return {
            "text": text,
            "segments": segments,
            "language": getattr(info, "language", language),
            "duration": round(time.time() - start_time, 2)
        }

    except PipelineError:
        raise

    except Exception as e:
        raise PipelineError(
            message=f"Transcription failed: {str(e)}",
            stage="transcription"
        )


# ---------------------------------------------------------
# BATCH TRANSCRIPTION ENGINE
# ---------------------------------------------------------
def transcribe_batch(
    audio_files: List[str],
    language: Optional[str] = None
) -> List[Dict[str, Any]]:
    """
    Batch processes multiple audio files.
    Used in distributed worker pipelines.
    """

    results = []

    for audio_path in audio_files:

        try:
            result = transcribe_audio(
                audio_path=audio_path,
                language=language
            )

            results.append(result)

        except Exception as e:
            results.append({
                "audio_path": audio_path,
                "error": str(e)
            })

    return results


# ---------------------------------------------------------
# CHUNKED TRANSCRIPTION (LONG FORM SUPPORT)
# ---------------------------------------------------------
def transcribe_long_audio(
    audio_path: str,
    chunk_size: int = 600
) -> Dict[str, Any]:
    """
    Handles long audio by chunking (future scaling layer).
    """

    try:
        _validate_audio(audio_path)

        # NOTE:
        # In production, this should integrate ffmpeg-based chunking.
        # Here we rely on Whisper's internal VAD as fallback.

        return transcribe_audio(audio_path)

    except Exception as e:
        raise PipelineError(
            message=f"Long audio transcription failed: {str(e)}",
            stage="transcription"
        )


# ---------------------------------------------------------
# QUALITY SCORING (TRANSCRIPTION HEALTH CHECK)
# ---------------------------------------------------------
def transcription_quality(segments: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Evaluates transcription quality metrics.
    """

    try:
        if not segments:
            return {"quality": "low", "confidence": 0.0}

        avg_prob = sum(
            s.get("avg_logprob", 0) for s in segments
        ) / len(segments)

        noise_ratio = sum(
            1 for s in segments if s.get("no_speech_prob", 0) > 0.6
        ) / len(segments)

        confidence = max(0.0, min(1.0, (avg_prob + 1) / 2))

        if confidence > 0.75 and noise_ratio < 0.2:
            quality = "high"
        elif confidence > 0.5:
            quality = "medium"
        else:
            quality = "low"

        return {
            "quality": quality,
            "confidence": round(confidence, 3),
            "noise_ratio": round(noise_ratio, 3)
        }

    except Exception as e:
        raise PipelineError(
            message=f"Quality scoring failed: {str(e)}",
            stage="transcription"
        )
