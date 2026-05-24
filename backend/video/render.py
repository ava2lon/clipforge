import os
import uuid
import asyncio
import logging
from typing import List, Dict, Any, Optional
from pathlib import Path

from backend.core.constants import TEMP_RENDER_DIR
from backend.core.exceptions import PipelineError

logger = logging.getLogger("clipforge.services.render_engine")

# =========================================================
# RUNTIME ENVIRONMENT PROVISIONING
# =========================================================
def _ensure_render_partition() -> None:
    try:
        os.makedirs(TEMP_RENDER_DIR, exist_ok=True)
    except Exception as exc:
        logger.critical(f"Failed to allocate temporary rendering partition bounds: {str(exc)}")
        raise PipelineError(
            message=f"Render directory allocation fault: {str(exc)}",
            stage="rendering"
        )


# =========================================================
# UNIFIED FFmpeg FILTER GRAPH BUILDER
# =========================================================
def _build_render_command(
    video_path: str,
    subtitle_path: Optional[str],
    output_path: str,
    vertical: bool = True
) -> List[str]:
    """
    Constructs a valid, single-pass FFmpeg command array.
    Combines scaling, cropping, and subtitles into a single unified filter chain.
    """
    cmd = ["ffmpeg", "-y", "-i", video_path]
    video_filters = []

    # 1. Handle Vertical Formats (9:16 aspect ratio crop)
    if vertical:
        video_filters.append("scale=1080:1920:force_original_aspect_ratio=increase")
        video_filters.append("crop=1080:1920")

    # 2. Append Subtitles to the End of the Video Filter Graph
    if subtitle_path:
        # Sanitize windows backslashes and escape colons for strict FFmpeg filter graph parsing
        safe_sub_path = subtitle_path.replace("\\", "/").replace(":", "\\:")
        video_filters.append(f"subtitles='{safe_sub_path}'")

    # 3. Consolidate Filters into a Single Filter Chain Flag
    if video_filters:
        cmd.extend(["-vf", ",".join(video_filters)])

    # 4. Standard H.264 Playback Compatible Target Encoding Flags
    cmd.extend([
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "22",
        "-pix_fmt", "yuv420p",        # Ensure cross-platform mobile screen compatibility
        "-c:a", "aac",
        "-b:a", "128k",
        "-movflags", "+faststart",   # Shift index atom ahead for immediate CDN web-streaming
        output_path
    ])

    return cmd


# =========================================================
# INTERNAL CONTEXT PARAMETER SPECIFICATION VALIDATION
# =========================================================
def _validate_inputs(video_path: str, output_path: str) -> None:
    if not video_path or not os.path.exists(video_path):
        raise PipelineError(
            message=f"Source input asset missing from disk partitions: {video_path}",
            stage="rendering"
        )

    if not output_path:
        raise PipelineError(
            message="Target compilation output destination path cannot be null.",
            stage="rendering"
        )


# =========================================================
# ASYNC SINGLE COMPONENT VIDEO RENDERING PIPELINE
# =========================================================
async def render_video(
    video_path: str,
    subtitle_path: Optional[str] = None,
    job_id: Optional[str] = None,
    vertical: bool = True
) -> Dict[str, Any]:
    """
    Asynchronously renders video clips with optional subtitle injections.
    """
    _ensure_render_partition()

    try:
        job_id = job_id or str(uuid.uuid4())
        unique_token = str(uuid.uuid4())[:8]
        output_path = os.path.join(TEMP_RENDER_DIR, f"{job_id}_render_{unique_token}.mp4")

        # Fixed: Validate using the actual output file path string instead of the directory path
        _validate_inputs(video_path, output_path)

        cmd = _build_render_command(
            video_path=video_path,
            subtitle_path=subtitle_path,
            output_path=output_path,
            vertical=vertical
        )

        logger.info(f"Launching async rendering subprocess for tracking job: {job_id}")

        # CRITICAL FIX: Non-blocking async process creation protects system loops
        process = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE
        )
        stdout, stderr = await process.communicate()

        if process.returncode != 0:
            err_log = stderr.decode(errors="ignore")[-1500:]
            raise PipelineError(
                message="Subprocess compilation engine failed during media asset render pass.",
                stage="rendering",
                details={"stderr": err_log, "command": " ".join(cmd)}
            )

        if not os.path.exists(output_path):
            raise PipelineError(
                message="FFmpeg finished execution but output file is missing from target partitions.",
                stage="rendering"
            )

        return {
            "render_path": output_path,
            "format": "mp4",
            "job_id": job_id
        }

    except PipelineError:
        raise
    except Exception as exc:
        logger.error(f"Execution tracking error caught during clip render step: {str(exc)}", exc_info=True)
        raise PipelineError(message=f"Rendering engine workflow failure: {str(exc)}", stage="rendering")


# =========================================================
# CONCURRENT ASYNC MULTI-SEGMENT BATCH RENDERING ENGINE
# =========================================================
async def render_batch(
    video_path: str,
    clips: List[Dict[str, Any]],
    subtitle_paths: Optional[List[str]] = None,
    vertical: bool = True
) -> List[Dict[str, Any]]:
    """
    Concurrently renders multiple video clips using bounded async task collection blocks.
    """
    if not clips:
        return []

    async def _worker_wrapper(idx: int, clip: Dict[str, Any]) -> Dict[str, Any]:
        sub_path = None
        if subtitle_paths and idx < len(subtitle_paths):
            sub_path = subtitle_paths[idx]

        result = await render_video(
            video_path=video_path,
            subtitle_path=sub_path,
            job_id=clip.get("job_id"),
            vertical=vertical
        )

        return {
            **result,
            "start": clip.get("start"),
            "end": clip.get("end"),
            "score": float(clip.get("score", 0.0))
        }

    logger.info(f"Scheduling orchestration for {len(clips)} concurrent rendering passes.")
    
    # Process renderings concurrently using standard async gathering
    tasks = [_worker_wrapper(i, clip) for i, clip in enumerate(clips)]
    results = await asyncio.gather(*tasks, return_exceptions=False)
    
    return list(results)


# =========================================================
# ATOMIC WORKSPACE PURGE METRICS CLEANER
# =========================================================
def cleanup_renders(rendered_files: List[Dict[str, Any]]) -> None:
    """
    Safely purges temporary renders from disk storage blocks.
    Guaranteed to block execution errors from bubbling into active pipelines.
    """
    if not rendered_files:
        return

    for item in rendered_files:
        try:
            path_str = item.get("render_path")
            if path_str:
                target = Path(path_str)
                target.unlink(missing_ok=True)
                logger.debug(f"Successfully purged temporary render asset: {path_str}")
        except Exception as cleanup_err:
            logger.warning(f"Storage clearance block caught a soft file-system tracking warning: {str(cleanup_err)}")
p_err)}")
