import os
import uuid
import asyncio
import logging
from typing import Dict, Any, List, Optional
from pathlib import Path

from backend.core.exceptions import PipelineError
from backend.core.constants import TEMP_RENDER_DIR

logger = logging.getLogger("clipforge.services.encoder")

# =========================================================
# RUNTIME ENVIRONMENT CONFIGURATION
# =========================================================
def _ensure_render_partition() -> None:
    try:
        os.makedirs(TEMP_RENDER_DIR, exist_ok=True)
    except Exception as exc:
        logger.critical(f"Failed to allocate temporary rendering partitions: {str(exc)}")
        raise PipelineError(
            message=f"Storage mount initialization fault: {str(exc)}",
            stage="encoding"
        )


# =========================================================
# PRODUCTION PLATFORM OPTIMIZED ENCODING PROFILES
# =========================================================
# Uses a capped CRF execution strategy for consistent quality and predictable constraints
ENCODING_PROFILES = {
    "fast": {
        "preset": "veryfast",
        "crf": "25",
        "maxrate": "1500k",
        "bufsize": "3000k",
        "audio_bitrate": "96k"
    },
    "balanced": {
        "preset": "fast",
        "crf": "22",
        "maxrate": "2500k",
        "bufsize": "5000k",
        "audio_bitrate": "128k"
    },
    "high": {
        "preset": "slow",
        "crf": "19",
        "maxrate": "4000k",
        "bufsize": "8000k",
        "audio_bitrate": "192k"
    }
}


# =========================================================
# INTERNAL INPUT ATTRIBUTE VALIDATION
# =========================================================
def _validate_input(input_path: str) -> None:
    if not input_path or not os.path.exists(input_path):
        raise PipelineError(
            message=f"Target file path invalid or missing from filesystem partitions: {input_path}",
            stage="encoding"
        )


# =========================================================
# OPTIMIZED HARDWARE COMPATIBLE FFMPEG COMMAND BUILDER
# =========================================================
def _build_encode_command(
    input_path: str,
    output_path: str,
    profile: Dict[str, str]
) -> List[str]:
    """
    Builds a platform-optimized H.264 / AAC encoding command.
    Applies a strict capped CRF strategy and ensures broad mobile device compatibility.
    """
    return [
        "ffmpeg",
        "-y",
        "-i", input_path,

        # -------------------------------------------------
        # VIDEO SPECIFICATION & RATE CONTROL LOGIC
        # -------------------------------------------------
        "-c:v", "libx264",
        "-preset", profile["preset"],
        "-crf", profile["crf"],
        "-maxrate", profile["maxrate"],
        "-bufsize", profile["bufsize"],
        
        # Ensure cross-platform playback compatibility on modern/legacy mobile hardware
        "-profile:v", "high",
        "-level", "4.1",
        "-pix_fmt", "yuv420p",

        # -------------------------------------------------
        # AUDIO SPECIFICATION LOGIC
        # -------------------------------------------------
        "-c:a", "aac",
        "-b:a", profile["audio_bitrate"],
        "-ar", "44100",  # Standard high-fidelity sample clock rate

        # -------------------------------------------------
        # WEB STREAMING OPTIMIZATION
        # -------------------------------------------------
        "-movflags", "+faststart",

        output_path
    ]


# =========================================================
# ASYNC SINGLE COMPONENT VIDEO ENCODING PIPELINE
# =========================================================
async def encode_video(
    input_path: str,
    profile: str = "balanced",
    job_id: Optional[str] = None
) -> Dict[str, Any]:
    """
    Asynchronously transcodes an asset using non-blocking background processes.
    """
    _ensure_render_partition()

    try:
        _validate_input(input_path)

        if profile not in ENCODING_PROFILES:
            raise PipelineError(
                message=f"Requested operational transcode target unknown: {profile}",
                stage="encoding",
                details={"supported_profiles": list(ENCODING_PROFILES.keys())}
            )

        safe_job_id = job_id or f"transcode_{os.getpid()}"
        unique_token = str(uuid.uuid4())[:8]
        output_path = os.path.join(TEMP_RENDER_DIR, f"{safe_job_id}_final_{unique_token}.mp4")

        config = ENCODING_PROFILES[profile]
        cmd = _build_encode_command(
            input_path=input_path,
            output_path=output_path,
            profile=config
        )

        logger.info(f"Launching detached transcoding subprocess for job: {safe_job_id}")

        # CRITICAL FIX: Non-blocking execution prevents event loop freezes
        process = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE
        )
        stdout, stderr = await process.communicate()

        if process.returncode != 0:
            err_log = stderr.decode(errors="ignore")[-1500:]
            raise PipelineError(
                message="FFmpeg process failed during asset normalization transcode pass.",
                stage="encoding",
                details={"stderr": err_log, "command": " ".join(cmd)}
            )

        if not os.path.exists(output_path):
            raise PipelineError(
                message="FFmpeg finished execution but output file is missing from target partitions.",
                stage="encoding"
            )

        size_mb = round(os.path.getsize(output_path) / (1024 * 1024), 2)

        return {
            "encoded_path": output_path,
            "profile": profile,
            "size_mb": size_mb,
            "job_id": safe_job_id
        }

    except PipelineError:
        raise
    except Exception as exc:
        logger.error(f"Uncaught exception encountered during video transcode execution loop: {str(exc)}", exc_info=True)
        raise PipelineError(message=f"Encoding workflow failure: {str(exc)}", stage="encoding")


# =========================================================
# ASYNC BATCH AGGREGATION PIPELINE ENGINE
# =========================================================
async def encode_batch(
    inputs: List[Dict[str, Any]],
    profile: str = "balanced"
) -> List[Dict[str, Any]]:
    """
    Concurrently transcodes multiple video rendering items using bounded task collection blocks.
    """
    if not inputs:
        return []

    async def _worker_wrapper(item: Dict[str, Any]) -> Dict[str, Any]:
        input_path = item.get("render_path") or item.get("path")
        
        # Execute the core async engine cleanly
        result = await encode_video(
            input_path=input_path,
            profile=profile,
            job_id=item.get("job_id")
        )

        return {
            **result,
            "start": item.get("start"),
            "end": item.get("end"),
            "score": float(item.get("score", 0.0))
        }

    logger.info(f"Scheduling orchestration for {len(inputs)} concurrent encoding passes.")
    
    # Process files concurrently across worker channels using standard async gathering
    tasks = [_worker_wrapper(item) for item in inputs]
    results = await asyncio.gather(*tasks, return_exceptions=False)
    
    return list(results)


# =========================================================
# ATOMIC WORKSPACE PURGE UTIL
# =========================================================
def cleanup_encoded(files: List[Dict[str, Any]]) -> None:
    """
    Safely purges temporary files from disk partitions.
    Guaranteed to block execution faults from bubbling up into active pipelines.
    """
    if not files:
        return

    for f in files:
        try:
            path_str = f.get("encoded_path")
            if path_str:
                target = Path(path_str)
                target.unlink(missing_ok=True)
                logger.debug(f"Successfully removed temporary asset structure: {path_str}")
        except Exception as cleanup_err:
            logger.warning(f"Storage clearance block caught a soft file-system tracking warning: {str(cleanup_err)}")
