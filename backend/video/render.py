import os
import uuid
import subprocess
from typing import List, Dict, Any, Optional

from core.constants import TEMP_RENDER_DIR
from core.exceptions import PipelineError


# ---------------------------------------------------------
# ENSURE OUTPUT DIRECTORY
# ---------------------------------------------------------
os.makedirs(TEMP_RENDER_DIR, exist_ok=True)


# ---------------------------------------------------------
# FFMPEG RENDER COMMAND BUILDER
# ---------------------------------------------------------
def _build_render_command(
    video_path: str,
    subtitle_path: Optional[str],
    output_path: str,
    vertical: bool = True
) -> list:
    """
    Builds deterministic FFmpeg rendering command.
    Optimized for:
    - TikTok / Reels / Shorts (9:16)
    - H.264 compatibility
    - faststart streaming playback
    """

    cmd = [
        "ffmpeg",
        "-y",
        "-i", video_path,
    ]

    # -----------------------------------------------------
    # SUBTITLES (ASS FORMAT PREFERRED FOR STYLING)
    # -----------------------------------------------------
    if subtitle_path:
        cmd.extend([
            "-vf", f"subtitles={subtitle_path}"
        ])

    # -----------------------------------------------------
    # VERTICAL FORMAT ENFORCEMENT
    # -----------------------------------------------------
    if vertical:
        cmd.extend([
            "-vf",
            "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920"
        ])

    # -----------------------------------------------------
    # ENCODING SETTINGS (SAA-S OPTIMIZED)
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
# INPUT VALIDATION
# ---------------------------------------------------------
def _validate_inputs(video_path: str, output_path: str) -> None:
    if not video_path or not os.path.exists(video_path):
        raise PipelineError(
            message="Invalid video input",
            stage="rendering"
        )

    if not output_path:
        raise PipelineError(
            message="Missing output path",
            stage="rendering"
        )


# ---------------------------------------------------------
# SINGLE RENDER ENGINE
# ---------------------------------------------------------
def render_video(
    video_path: str,
    subtitle_path: Optional[str] = None,
    job_id: Optional[str] = None,
    vertical: bool = True
) -> Dict[str, Any]:
    """
    Renders final clip with optional subtitles.
    Output:
        {
            "render_path": str,
            "format": "mp4"
        }
    """

    try:
        _validate_inputs(video_path, TEMP_RENDER_DIR)

        job_id = job_id or str(uuid.uuid4())

        output_path = os.path.join(
            TEMP_RENDER_DIR,
            f"{job_id}_render.mp4"
        )

        cmd = _build_render_command(
            video_path=video_path,
            subtitle_path=subtitle_path,
            output_path=output_path,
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
                message="Video rendering failed",
                stage="rendering",
                details={
                    "stderr": process.stderr[-1500:]
                }
            )

        if not os.path.exists(output_path):
            raise PipelineError(
                message="Rendered file not created",
                stage="rendering"
            )

        return {
            "render_path": output_path,
            "format": "mp4",
            "job_id": job_id
        }

    except PipelineError:
        raise

    except Exception as e:
        raise PipelineError(
            message=f"Rendering failed: {str(e)}",
            stage="rendering"
        )


# ---------------------------------------------------------
# BATCH RENDER ENGINE (WORKER MODE)
# ---------------------------------------------------------
def render_batch(
    video_path: str,
    clips: List[Dict[str, Any]],
    subtitle_paths: Optional[List[str]] = None,
    vertical: bool = True
) -> List[Dict[str, Any]]:
    """
    Renders multiple clips in batch mode.
    Used by distributed workers.
    """

    try:
        results = []

        for i, clip in enumerate(clips):

            subtitle_path = None

            if subtitle_paths and i < len(subtitle_paths):
                subtitle_path = subtitle_paths[i]

            result = render_video(
                video_path=video_path,
                subtitle_path=subtitle_path,
                vertical=vertical
            )

            results.append({
                **result,
                "start": clip.get("start"),
                "end": clip.get("end"),
                "score": clip.get("score", 0)
            })

        return results

    except Exception as e:
        raise PipelineError(
            message=f"Batch rendering failed: {str(e)}",
            stage="rendering"
        )


# ---------------------------------------------------------
# SAFE CLEANUP
# ---------------------------------------------------------
def cleanup_renders(rendered_files: List[Dict[str, Any]]) -> None:
    """
    Deletes rendered files after upload (optional).
    """

    try:
        for item in rendered_files:

            path = item.get("render_path")

            if path and os.path.exists(path):
                os.remove(path)

    except Exception:
        # Never crash pipeline due to cleanup failure
        pass
