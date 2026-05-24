import os
import uuid
import asyncio
import logging
from typing import Dict, Any, List, Optional
from pathlib import Path

from backend.core.exceptions import PipelineError

logger = logging.getLogger("clipforge.services.rendering")

# =========================================================
# CONFIGURATION BOUNDARIES
# =========================================================
RENDER_DIR = os.getenv("RENDER_DIR", "/tmp/clipforge/renders")
os.makedirs(RENDER_DIR, exist_ok=True)


# =========================================================
# INTERNAL INPUT VALIDATION
# =========================================================
def _validate_inputs(video_path: str) -> None:
    if not video_path or not os.path.exists(video_path):
        raise PipelineError(
            message=f"Provided video path does not exist on local disk: {video_path}",
            stage="rendering_service"
        )


# =========================================================
# COMPILED FFmpeg FILTER GRAPH BUILDER
# =========================================================
def _build_ffmpeg_command(
    input_path: str,
    output_path: str,
    subtitle_path: Optional[str] = None,
    vertical: bool = True
) -> List[str]:
    """
    Constructs a valid, single-pass FFmpeg command string.
    Combines scaling, cropping, and subtitles into one unified filter chain.
    """
    cmd = ["ffmpeg", "-y", "-i", input_path]
    video_filters = []

    # 1. Handle Vertical Formats (9:16 aspect ratio shift)
    if vertical:
        video_filters.append("scale=1080:1920:force_original_aspect_ratio=increase")
        video_filters.append("crop=1080:1920")

    # 2. Append Subtitles to the End of the Video Filter Graph
    if subtitle_path:
        # Sanitize file path string for cross-platform FFmpeg filter execution
        safe_sub_path = subtitle_path.replace("\\", "/").replace(":", "\\:")
        video_filters.append(f"subtitles='{safe_sub_path}'")

    # 3. Consolidate Filters into a Single Filter Chain Flag
    if video_filters:
        cmd.extend(["-vf", ",".join(video_filters)])

    # 4. Standard Hardware-Compatible Encoding Presets
    cmd.extend([
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "22",
        "-c:a", "aac",
        "-b:a", "192k",
        "-movflags", "+faststart",
        output_path
    ])

    return cmd


# =========================================================
# ASYNC SINGLE COMPONENT RENDER PIPELINE
# =========================================================
async def render_video(
    video_path: str,
    subtitle_path: Optional[str] = None,
    vertical: bool = True,
    job_id: Optional[str] = None
) -> Dict[str, Any]:
    """
    Renders individual video segments asynchronously.
    """
    try:
        _validate_inputs(video_path)
        job_id = job_id or str(uuid.uuid4())
        output_path = os.path.join(RENDER_DIR, f"{job_id}_render.mp4")

        cmd = _build_ffmpeg_command(
            input_path=video_path,
            output_path=output_path,
            subtitle_path=subtitle_path,
            vertical=vertical
        )

        logger.info(f"Launching async rendering subprocess for job: {job_id}")
        
        # Non-blocking async execution loop prevents event loop stalls
        process = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE
        )
        
        stdout, stderr = await process.communicate()

        if process.returncode != 0:
            err_details = stderr.decode(errors="ignore")[-1500:]
            raise PipelineError(
                message="FFmpeg process exited with an error state.",
                stage="rendering_service",
                details={"stderr": err_details}
            )

        if not os.path.exists(output_path):
            raise PipelineError(
                message="FFmpeg completed execution but output file is missing.",
                stage="rendering_service"
            )

        return {
            "render_path": output_path,
            "job_id": job_id,
            "format": "mp4"
        }

    except PipelineError:
        raise
    except Exception as exc:
        logger.error(f"Uncaught exception encountered during video render pass: {str(exc)}", exc_info=True)
        raise PipelineError(message=str(exc), stage="rendering_service")


# =========================================================
# ASYNC MULTI-SEGMENT SEQUENCE STITCHING ENGINE
# =========================================================
async def render_clip_sequence(
    video_path: str,
    segments: List[Dict[str, Any]],
    subtitle_path: Optional[str] = None,
    job_id: Optional[str] = None
) -> Dict[str, Any]:
    """
    Asynchronously extracts and merges multiple timestamp slices 
    from a single source video into a unified highlight reel.
    """
    try:
        _validate_inputs(video_path)
        if not segments:
            raise PipelineError(message="Segment definition collection cannot be empty.", stage="rendering_service")

        job_id = job_id or str(uuid.uuid4())
        output_path = os.path.join(RENDER_DIR, f"{job_id}_stitch.mp4")

        cmd = ["ffmpeg", "-y", "-i", video_path, "-filter_complex"]
        
        # Build complex filter chains to accurately map out slices
        filter_specs = []
        concat_inputs = ""

        for idx, seg in enumerate(segments):
            start = seg["start"]
            end = seg["end"]
            duration = end - start

            # Extract video and audio segments using accurate hardware seeking timestamps
            filter_specs.append(f"[0:v]trim=start={start}:end={end},setpts=PTS-STARTPTS[v{idx}]")
            filter_specs.append(f"[0:a]atrim=start={start}:end={end},asetpts=PTS-STARTPTS[a{idx}]")
            
            concat_inputs += f"[v{idx}][a{idx}]"

        # Append concatenation map directly to the end of the filter spec chain
        concat_inputs += f"concat=n={len(segments)}:v=1:a=1[outv][outa]"
        filter_specs.append(concat_inputs)
        
        cmd.append(";".join(filter_specs))

        # Handle optional subtitle paths inside the complex filter matrix if needed
        if subtitle_path:
            cmd.extend(["-map", "[outv]", "-vf", f"subtitles='{subtitle_path.replace('\\', '/').replace(':', '\\:')}'", "-map", "[outa]"])
        else:
            cmd.extend(["-map", "[outv]", "-map", "[outa]"])

        # High-performance encoding flags
        cmd.extend([
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-crf", "22",
            "-c:a", "aac",
            "-b:a", "192k",
            "-movflags", "+faststart",
            output_path
        ])

        logger.info(f"Launching async multi-clip stitching subprocess for job: {job_id}")
        
        process = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE
        )
        stdout, stderr = await process.communicate()

        if process.returncode != 0:
            err_details = stderr.decode(errors="ignore")[-1500:]
            raise PipelineError(
                message="FFmpeg compilation process failed.",
                stage="rendering_service",
                details={"stderr": err_details}
            )

        return {
            "render_path": output_path,
            "job_id": job_id,
            "segments_processed": len(segments),
            "format": "mp4"
        }

    except PipelineError:
        raise
    except Exception as exc:
        logger.error(f"Uncaught exception encountered during timeline stitching: {str(exc)}", exc_info=True)
        raise PipelineError(message=str(exc), stage="rendering_service")


# =========================================================
# OPERATIONAL DIAGNOSTIC MONITORING CONTROL
# =========================================================
def rendering_health() -> Dict[str, Any]:
    return {
        "status": "healthy",
        "service": "rendering_video_engine",
        "render_directory": RENDER_DIR
    }
