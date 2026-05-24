import os
import asyncio
import logging
from typing import Optional, Dict, Any
from pathlib import Path

from backend.core.constants import TEMP_AUDIO_DIR
from backend.core.exceptions import PipelineError

logger = logging.getLogger("clipforge.services.audio")


# =========================================================
# RUNTIME INITIALIZATION LAYER
# =========================================================
def ensure_temp_partition() -> None:
    """
    Validates and establishes local scratch storage targets at runtime.
    """
    try:
        os.makedirs(TEMP_AUDIO_DIR, exist_ok=True)
    except Exception as exc:
        logger.critical(f"Failed to allocate temporary storage partition bounds: {str(exc)}")
        raise PipelineError(
            message=f"Storage mount initialization fault: {str(exc)}",
            stage="audio_extraction"
        )


# =========================================================
# STREAM-MAPPED FFMPEG COMMAND BUILDER
# =========================================================
def _build_ffmpeg_command(
    input_path: str,
    output_path: str,
    sample_rate: int = 16000
) -> list:
    """
    Builds a deterministic, optimized FFmpeg command mapping the first available 
    audio stream into a single-channel, 16kHz linear PCM WAV file for Whisper.
    """
    return [
        "ffmpeg",
        "-y",
        "-i", input_path,
        "-map", "0:a:0?",            # Safe-fallback stream mapping: pulls first audio channel only
        "-ac", "1",                  # Downmix to single mono channel
        "-ar", str(sample_rate),     # Force targeted audio sample rate frequency
        "-vn",                       # Explicitly drop all video streams
        "-c:a", "pcm_s16le",         # Enforce uncompressed 16-bit Little-Endian PCM encoding
        "-f", "wav",                 # Strict format validation
        output_path
    ]


# =========================================================
# INPUT SPECIFICATION CHECKER
# =========================================================
def _validate_input(video_path: str) -> None:
    if not video_path:
        raise PipelineError(
            message="Required video configuration field 'video_path' cannot be null or empty.",
            stage="audio_extraction"
        )

    if not os.path.exists(video_path):
        raise PipelineError(
            message="Source media asset missing from local storage partitions.",
            stage="audio_extraction",
            details={"video_path": video_path}
        )


# =========================================================
# ASYNC AUDIO EXTRACTION GATEWAY
# =========================================================
async def extract_audio(
    video_path: str,
    job_id: Optional[str] = None,
    sample_rate: int = 16000
) -> Dict[str, Any]:
    """
    Asynchronously extracts a Whisper-compatible audio file via non-blocking sub-processes.
    Output:
        {
            "audio_path": str,
            "format": "wav",
            "sample_rate": 16000
        }
    """
    ensure_temp_partition()
    
    try:
        _validate_input(video_path)
        
        # Fall back cleanly to a localized runtime tracker token if job_id isn't provided
        safe_job_id = job_id or f"raw_extraction_{os.getpid()}"
        output_path = os.path.join(TEMP_AUDIO_DIR, f"{safe_job_id}.wav")

        cmd = _build_ffmpeg_command(
            input_path=video_path,
            output_path=output_path,
            sample_rate=sample_rate
        )

        logger.info(f"Spawning async audio extraction subprocess for execution track: {safe_job_id}")

        # CRITICAL FIX: Run non-blocking subprocesses to protect primary worker thread loops
        process = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE
        )
        
        stdout, stderr = await process.communicate()

        if process.returncode != 0:
            err_log = stderr.decode(errors="ignore")[-1200:]
            raise PipelineError(
                message="FFmpeg subprocess reported an error state during stream encoding.",
                stage="audio_extraction",
                details={"stderr": err_log, "command": " ".join(cmd)}
            )

        if not os.path.exists(output_path):
            raise PipelineError(
                message="FFmpeg completed processing but the output file is missing from target partitions.",
                stage="audio_extraction"
            )

        return {
            "audio_path": output_path,
            "format": "wav",
            "sample_rate": sample_rate
        }

    except PipelineError:
        raise
    except Exception as exc:
        logger.error(f"Fatal execution fault encountered during audio extraction pass: {str(exc)}", exc_info=True)
        raise PipelineError(
            message=f"Audio extraction processing failure: {str(exc)}",
            stage="audio_extraction"
        )


# =========================================================
# METADATA ENVELOPE STRUCT VALIDATOR
# =========================================================
def validate_audio_file(audio_path: str) -> Dict[str, Any]:
    """
    Runs basic checks on the generated WAV file to confirm it is valid and uncorrupted.
    """
    try:
        if not audio_path or not os.path.exists(audio_path):
            raise PipelineError(
                message="Target validation track path is missing or inaccessible.",
                stage="audio_validation"
            )

        file_size = os.path.getsize(audio_path)

        # A valid RIFF/WAV header with data payload must exceed 44 bytes minimum
        if file_size <= 44:
            raise PipelineError(
                message="Generated audio file is empty or contains an unreadable RIFF descriptor header.",
                stage="audio_validation",
                details={"size_bytes": file_size}
            )

        return {
            "valid": True,
            "size_bytes": file_size,
            "path": audio_path
        }

    except PipelineError:
        raise
    except Exception as exc:
        logger.error(f"Validation intercept caught a structural file fault: {str(exc)}")
        raise PipelineError(
            message=f"Audio structural confirmation failure: {str(exc)}",
            stage="audio_validation"
        )


# =========================================================
# ATOMIC WORKSPACE PURGE UTIL
# =========================================================
def cleanup_audio(audio_path: str) -> None:
    """
    Safely purges ephemeral audio assets from local scratch partitions.
    Guaranteed to block execution faults from bubbling up into active pipelines.
    """
    if not audio_path:
        return

    try:
        target = Path(audio_path)
        if target.is_file():
            target.unlink(missing_ok=True)
            logger.debug(f"Successfully purged temporary workspace asset: {audio_path}")
    except Exception as cleanup_err:
        # Never let workspace cleanup errors disrupt active pipeline states
        logger.warning(f"Workspace cleanup encountered a soft filesystem error: {str(cleanup_err)}")
