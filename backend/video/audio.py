import os
import subprocess
import uuid
from typing import Optional, Dict, Any

from core.constants import TEMP_AUDIO_DIR
from core.exceptions import PipelineError


# ---------------------------------------------------------
# ENSURE DIRECTORY EXISTS
# ---------------------------------------------------------
os.makedirs(TEMP_AUDIO_DIR, exist_ok=True)


# ---------------------------------------------------------
# FFmpeg COMMAND BUILDER
# ---------------------------------------------------------
def _build_ffmpeg_command(
    input_path: str,
    output_path: str,
    sample_rate: int = 16000
) -> list:
    """
    Builds deterministic ffmpeg command for Whisper-compatible audio.
    """

    return [
        "ffmpeg",
        "-y",
        "-i", input_path,
        "-ac", "1",                 # mono channel
        "-ar", str(sample_rate),    # sample rate
        "-vn",                      # no video
        "-f", "wav",
        output_path
    ]


# ---------------------------------------------------------
# INPUT VALIDATION
# ---------------------------------------------------------
def _validate_input(video_path: str) -> None:
    if not video_path:
        raise PipelineError(
            message="Missing video input path",
            stage="audio_extraction"
        )

    if not os.path.exists(video_path):
        raise PipelineError(
            message="Video file does not exist",
            stage="audio_extraction",
            details={"path": video_path}
        )


# ---------------------------------------------------------
# AUDIO EXTRACTION ENGINE
# ---------------------------------------------------------
def extract_audio(
    video_path: str,
    job_id: Optional[str] = None,
    sample_rate: int = 16000
) -> Dict[str, Any]:
    """
    Extracts Whisper-ready audio from video file.
    Output format:
        {
            "audio_path": str,
            "format": "wav",
            "sample_rate": 16000
        }
    """

    try:
        _validate_input(video_path)

        job_id = job_id or str(uuid.uuid4())

        output_path = os.path.join(
            TEMP_AUDIO_DIR,
            f"{job_id}.wav"
        )

        cmd = _build_ffmpeg_command(
            input_path=video_path,
            output_path=output_path,
            sample_rate=sample_rate
        )

        # -------------------------------------------------
        # EXECUTE FFMPEG SAFELY
        # -------------------------------------------------
        process = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True
        )

        if process.returncode != 0:
            raise PipelineError(
                message="FFmpeg audio extraction failed",
                stage="audio_extraction",
                details={
                    "stderr": process.stderr[-1000:]  # trimmed log
                }
            )

        # -------------------------------------------------
        # OUTPUT VALIDATION
        # -------------------------------------------------
        if not os.path.exists(output_path):
            raise PipelineError(
                message="Audio file was not generated",
                stage="audio_extraction"
            )

        return {
            "audio_path": output_path,
            "format": "wav",
            "sample_rate": sample_rate
        }

    except PipelineError:
        raise

    except Exception as e:
        raise PipelineError(
            message=f"Audio extraction failed: {str(e)}",
            stage="audio_extraction"
        )


# ---------------------------------------------------------
# AUDIO VALIDATION (POST PROCESS CHECK)
# ---------------------------------------------------------
def validate_audio_file(audio_path: str) -> Dict[str, Any]:
    """
    Ensures extracted audio is valid and usable by Whisper.
    """

    try:
        if not os.path.exists(audio_path):
            raise PipelineError(
                message="Audio file missing",
                stage="audio_validation"
            )

        size = os.path.getsize(audio_path)

        if size < 1024:  # < 1KB is invalid
            raise PipelineError(
                message="Audio file too small or corrupted",
                stage="audio_validation"
            )

        return {
            "valid": True,
            "size_bytes": size,
            "path": audio_path
        }

    except PipelineError:
        raise

    except Exception as e:
        raise PipelineError(
            message=f"Audio validation failed: {str(e)}",
            stage="audio_validation"
        )


# ---------------------------------------------------------
# SAFE CLEANUP (OPTIONAL PIPELINE STEP)
# ---------------------------------------------------------
def cleanup_audio(audio_path: str) -> None:
    """
    Removes temporary audio files after processing.
    """

    try:
        if audio_path and os.path.exists(audio_path):
            os.remove(audio_path)

    except Exception:
        # Never crash pipeline for cleanup failures
        pass
