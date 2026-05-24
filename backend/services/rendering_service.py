import os
import uuid
import subprocess
from typing import Dict, Any, List, Optional

from core.exceptions import PipelineError


# ---------------------------------------------------------
# OUTPUT DIRECTORY
# ---------------------------------------------------------
RENDER_DIR = os.getenv("RENDER_DIR", "/tmp/clipforge/renders")
os.makedirs(RENDER_DIR, exist_ok=True)


# ---------------------------------------------------------
# VALIDATION
# ---------------------------------------------------------
def _validate_inputs(video_path: str) -> None:
    if not video_path or not os.path.exists(video_path):
        raise PipelineError(
            message="Invalid video input for rendering",
            stage="rendering_service"
        )


# ---------------------------------------------------------
# FFmpeg COMMAND BUILDER (CORE ENGINE)
# ---------------------------------------------------------
def _build_ffmpeg_command(
    input_path: str,
    output_path: str,
    subtitle_path: Optional[str] = None,
    vertical: bool = True
) -> list:
    """
    Constructs FFmpeg rendering pipeline.
    """

    cmd = [
        "ffmpeg",
        "-y",
        "-i", input_path
    ]

    # -----------------------------------------------------
    # SUBTITLE INJECTION
    # -----------------------------------------------------
    if subtitle_path:
        cmd.extend([
            "-vf", f"subtitles={subtitle_path}"
        ])

    # -----------------------------------------------------
    # FORCE VERTICAL FORMAT (9:16)
    # -----------------------------------------------------
    if vertical:
        cmd.extend([
            "-vf",
            "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920"
        ])

    # -----------------------------------------------------
    # ENCODING SETTINGS
    # -----------------------------------------------------
    cmd.extend([
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "23",
        "-c:a", "aac",
        "-b:a", "128k",
        "-movflags", "+faststart",
        output_path
    ])

    return cmd


# ---------------------------------------------------------
# SINGLE RENDER PIPELINE
# ---------------------------------------------------------
def render_video(
    video_path: str,
    subtitle_path: Optional[str] = None,
    vertical: bool = True,
    job_id: Optional[str] = None
) -> Dict[str, Any]:
    """
    Renders final video output with subtitles + formatting.
    Output:
        {
            "render_path": str,
            "job_id": str,
            "format": "mp4"
        }
    """

    try:
        _validate_inputs(video_path)

        job_id = job_id or str(uuid.uuid4())

        output_path = os.path.join(
            RENDER_DIR,
            f"{job_id}_render.mp4"
        )

        cmd = _build_ffmpeg_command(
            input_path=video_path,
            output_path=output_path,
            subtitle_path=subtitle_path,
            vertical=vertical
        )

        process = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True
        )

        if process.returncode != 0:
            raise PipelineError(
                message="Rendering failed",
                stage="rendering_service",
                details={
                    "stderr": process.stderr[-1500:]
                }
            )

        if not os.path.exists(output_path):
            raise PipelineError(
                message="Rendered file not created",
                stage="rendering_service"
            )

        return {
            "render_path": output_path,
            "job_id": job_id,
            "format": "mp4"
        }

    except PipelineError:
        raise

    except Exception as e:
        raise PipelineError(
            message=f"Rendering service failed: {str(e)}",
            stage="rendering_service"
        )


# ---------------------------------------------------------
# CLIP STITCHING ENGINE (MULTI-SEGMENT MERGE)
# ---------------------------------------------------------
def render_clip_sequence(
    video_path: str,
    segments: List[Dict[str, Any]],
    subtitle_path: Optional[str] = None,
    job_id: Optional[str] = None
) -> Dict[str, Any]:
    """
    Renders multiple AI-selected segments into one final video.
    Used for:
    - highlight reels
    - viral compilations
    """

    try:
        if not segments:
            raise PipelineError(
                message="No segments provided",
                stage="rendering_service"
            )

        # -------------------------------------------------
        # BUILD CONCAT FILTER INPUT
        # -------------------------------------------------
        inputs = []
        filter_complex = []

        for i, seg in enumerate(segments):
            start = seg["start"]
            end = seg["end"]

            inputs.extend([
                "-ss", str(start),
                "-to", str(end),
                "-i", video_path
            ])

            filter_complex.append(f"[{i}:v][{i}:a]")

        job_id = job_id or str(uuid.uuid4())

        output_path = os.path.join(
            RENDER_DIR,
            f"{job_id}_stitch.mp4"
        )

        concat_filter = "".join(filter_complex) + f"concat=n={len(segments)}:v=1:a=1[outv][outa]"

        cmd = [
            "ffmpeg",
            "-y",
            *inputs,
            "-filter_complex", concat_filter,
            "-map", "[outv]",
            "-map", "[outa]",
            "-c:v", "libx264",
            "-c:a", "aac",
            "-movflags", "+faststart",
            output_path
        ]

        process = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True
        )

        if process.returncode != 0:
            raise PipelineError(
                message="Clip stitching failed",
                stage="rendering_service",
                details={"stderr": process.stderr[-1500:]}
            )

        return {
            "render_path": output_path,
            "job_id": job_id,
            "segments": len(segments),
            "format": "mp4"
        }

    except Exception as e:
        raise PipelineError(
            message=f"Clip sequence render failed: {str(e)}",
            stage="rendering_service"
        )


# ---------------------------------------------------------
# HEALTH CHECK
# ---------------------------------------------------------
def rendering_health() -> Dict[str, Any]:
    """
    Service health status.
    """

    return {
        "status": "healthy",
        "service": "rendering_service"
    }
