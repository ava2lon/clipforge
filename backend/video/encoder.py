import os
import uuid
import subprocess
from typing import Dict, Any, Optional

from core.exceptions import PipelineError
from core.constants import TEMP_RENDER_DIR


# ---------------------------------------------------------
# ENSURE DIRECTORY EXISTS
# ---------------------------------------------------------
os.makedirs(TEMP_RENDER_DIR, exist_ok=True)


# ---------------------------------------------------------
# ENCODING PROFILES
# ---------------------------------------------------------
ENCODING_PROFILES = {
    "fast": {
        "preset": "veryfast",
        "crf": "26",
        "video_bitrate": "1200k",
        "audio_bitrate": "96k"
    },
    "balanced": {
        "preset": "fast",
        "crf": "23",
        "video_bitrate": "1800k",
        "audio_bitrate": "128k"
    },
    "high": {
        "preset": "slow",
        "crf": "20",
        "video_bitrate": "2500k",
        "audio_bitrate": "160k"
    }
}


# ---------------------------------------------------------
# INPUT VALIDATION
# ---------------------------------------------------------
def _validate_input(input_path: str) -> None:
    if not input_path or not os.path.exists(input_path):
        raise PipelineError(
            message="Invalid input video for encoding",
            stage="encoding"
        )


# ---------------------------------------------------------
# FFmpeg COMMAND BUILDER
# ---------------------------------------------------------
def _build_encode_command(
    input_path: str,
    output_path: str,
    profile: Dict[str, str]
) -> list:
    """
    Builds optimized ffmpeg encoding command.
    """

    return [
        "ffmpeg",
        "-y",
        "-i", input_path,

        # -------------------------------------------------
        # VIDEO SETTINGS
        # -------------------------------------------------
        "-c:v", "libx264",
        "-preset", profile["preset"],
        "-crf", profile["crf"],
        "-b:v", profile["video_bitrate"],

        # -------------------------------------------------
        # AUDIO SETTINGS
        # -------------------------------------------------
        "-c:a", "aac",
        "-b:a", profile["audio_bitrate"],

        # -------------------------------------------------
        # STREAM OPTIMIZATION
        # -------------------------------------------------
        "-movflags", "+faststart",

        output_path
    ]


# ---------------------------------------------------------
# SINGLE VIDEO ENCODING
# ---------------------------------------------------------
def encode_video(
    input_path: str,
    profile: str = "balanced",
    job_id: Optional[str] = None
) -> Dict[str, Any]:
    """
    Encodes rendered video into platform-optimized output.
    Output:
        {
            "encoded_path": str,
            "profile": str,
            "size_mb": float
        }
    """

    try:
        _validate_input(input_path)

        if profile not in ENCODING_PROFILES:
            raise PipelineError(
                message="Invalid encoding profile",
                stage="encoding",
                details={"profile": profile}
            )

        job_id = job_id or str(uuid.uuid4())

        output_path = os.path.join(
            TEMP_RENDER_DIR,
            f"{job_id}_encoded.mp4"
        )

        config = ENCODING_PROFILES[profile]

        cmd = _build_encode_command(
            input_path=input_path,
            output_path=output_path,
            profile=config
        )

        process = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True
        )

        if process.returncode != 0:
            raise PipelineError(
                message="Video encoding failed",
                stage="encoding",
                details={
                    "stderr": process.stderr[-1500:]
                }
            )

        if not os.path.exists(output_path):
            raise PipelineError(
                message="Encoded file not created",
                stage="encoding"
            )

        size_mb = round(os.path.getsize(output_path) / (1024 * 1024), 2)

        return {
            "encoded_path": output_path,
            "profile": profile,
            "size_mb": size_mb,
            "job_id": job_id
        }

    except PipelineError:
        raise

    except Exception as e:
        raise PipelineError(
            message=f"Encoding failed: {str(e)}",
            stage="encoding"
        )


# ---------------------------------------------------------
# BATCH ENCODING ENGINE (WORKER MODE)
# ---------------------------------------------------------
def encode_batch(
    inputs: list,
    profile: str = "balanced"
) -> list:
    """
    Batch encodes multiple rendered videos.
    Used in distributed worker pipelines.
    """

    try:
        results = []

        for item in inputs:

            input_path = item.get("render_path") or item.get("path")

            result = encode_video(
                input_path=input_path,
                profile=profile
            )

            results.append({
                **result,
                "start": item.get("start"),
                "end": item.get("end"),
                "score": item.get("score", 0)
            })

        return results

    except Exception as e:
        raise PipelineError(
            message=f"Batch encoding failed: {str(e)}",
            stage="encoding"
        )


# ---------------------------------------------------------
# SAFE CLEANUP
# ---------------------------------------------------------
def cleanup_encoded(files: list) -> None:
    """
    Removes encoded files after upload.
    """

    try:
        for f in files:
            path = f.get("encoded_path")

            if path and os.path.exists(path):
                os.remove(path)

    except Exception:
        # Never crash pipeline due to cleanup issues
        pass
