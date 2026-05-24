import os
import uuid
import asyncio
import logging
from typing import List, Dict, Any, Optional
from pathlib import Path

from backend.core.constants import TEMP_RENDER_DIR, MAX_CLIPS_PER_JOB
from backend.core.exceptions import PipelineError

logger = logging.getLogger("clipforge.services.clips")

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
            stage="clip_generation"
        )


# =========================================================
# FAST-SEEKING DETACHED FFMPEG COMMAND BUILDER
# =========================================================
def _build_ffmpeg_clip_command(
    input_path: str,
    start: float,
    end: float,
    output_path: str
) -> List[str]:
    """
    Builds an optimized, high-performance input fast-seeking FFmpeg command string.
    Places -ss before the input to read raw container demuxer indexing indices.
    """
    duration = max(0.1, end - start)
    
    return [
        "ffmpeg",
        "-y",
        "-ss", f"{start:.3f}",       # Fast-seek ahead before decoding input bitstreams
        "-i", input_path,
        "-t", f"{duration:.3f}",     # Explicit relative duration clip constraint
        "-map_metadata", "-1",       # Strip junk structural container tags to lower weight
        "-c:v", "libx264",
        "-preset", "veryfast",       # Scale profile performance optimization
        "-crf", "22",                # High visual clarity standard output
        "-c:a", "aac",
        "-b:a", "128k",
        "-movflags", "+faststart",   # Optimize atoms for web-streaming playback
        output_path
    ]


# =========================================================
# INTERNAL CONTEXT PARAMETER SPECIFICATION VALIDATION
# =========================================================
def _validate_inputs(video_path: str, start: float, end: float) -> None:
    if not video_path or not os.path.exists(video_path):
        raise PipelineError(
            message=f"Source media asset path target missing from partitions: {video_path}",
            stage="clip_generation"
        )

    if start < 0.0 or end <= 0.0:
        raise PipelineError(
            message=f"Invalid timestamp interval boundaries detected: [{start} -> {end}]",
            stage="clip_generation"
        )

    if end <= start:
        raise PipelineError(
            message=f"Segment truncation error: end boundary ({end}s) must exceed start reference ({start}s)",
            stage="clip_generation"
        )


# =========================================================
# SINGLE CLIP GENERATION CORE INTERACTION PIPELINE
# =========================================================
async def create_clip(
    video_path: str,
    start: float,
    end: float,
    job_id: Optional[str] = None
) -> Dict[str, Any]:
    """
    Asynchronously extracts a precise video clip slice via detached background processes.
    """
    _ensure_render_partition()
    
    try:
        _validate_inputs(video_path, start, end)
        
        safe_job_id = job_id or f"standalone_{os.getpid()}"
        unique_token = str(uuid.uuid4())[:8]
        output_path = os.path.join(TEMP_RENDER_DIR, f"{safe_job_id}_clip_{unique_token}.mp4")

        cmd = _build_ffmpeg_clip_command(
            input_path=video_path,
            start=start,
            end=end,
            output_path=output_path
        )

        logger.debug(f"Spawning detached processing thread for sub-clip slice: {start}s - {end}s")
        
        # CRITICAL FIX: Non-blocking async process creation protects system loops
        process = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE
        )
        stdout, stderr = await process.communicate()

        if process.returncode != 0:
            err_log = stderr.decode(errors="ignore")[-1200:]
            raise PipelineError(
                message="Subprocess compilation engine failed during media asset splicing.",
                stage="clip_generation",
                details={"stderr": err_log}
            )

        if not os.path.exists(output_path):
            raise PipelineError(
                message="FFmpeg completed segment compilation but failed to output asset to partition target.",
                stage="clip_generation"
            )

        return {
            "clip_path": output_path,
            "start": round(start, 3),
            "end": round(end, 3),
            "duration": round(end - start, 2)
        }

    except PipelineError:
        raise
    except Exception as exc:
        logger.error(f"Execution boundary tracking error caught during clip segment slice: {str(exc)}")
        raise PipelineError(message=f"Sub-clip isolation failure: {str(exc)}", stage="clip_generation")


# =========================================================
# CONCURRENT ASYNC MULTI-SEGMENT CLIPPING ENGINE
# =========================================================
async def create_clips(
    video_path: str,
    segments: List[Dict[str, Any]],
    job_id: Optional[str] = None,
    max_clips: Optional[int] = None
) -> List[Dict[str, Any]]:
    """
    Concurrently extracts multiple sub-clips out of AI-detected timestamps 
    by utilizing bounded async task sets.
    """
    try:
        if not segments:
            return []

        limit = max_clips or MAX_CLIPS_PER_JOB
        active_segments = segments[:limit]

        # Define internal worker mapping loops for concurrent scheduling
        async def _worker_wrapper(seg: Dict[str, Any]) -> Dict[str, Any]:
            start = float(seg["start"])
            end = float(seg["end"])
            
            clip_res = await create_clip(
                video_path=video_path,
                start=start,
                end=end,
                job_id=job_id
            )
            
            return {
                **clip_res,
                "score": float(seg.get("score", 0.0)),
                "text": str(seg.get("text", "")).strip()
            }

        logger.info(f"Scheduling orchestration for {len(active_segments)} concurrent sub-clip extractions.")
        
        # Dispatch parallel tasks simultaneously through standard async gathering primitives
        tasks = [_worker_wrapper(seg) for seg in active_segments]
        results = await asyncio.gather(*tasks, return_exceptions=False)

        return list(results)

    except PipelineError:
        raise
    except Exception as exc:
        logger.critical(f"Parallel sub-clip mapping pipeline encountered a fatal structural event: {str(exc)}")
        raise PipelineError(message=f"Batch tracking orchestration failure: {str(exc)}", stage="clip_generation")


# =========================================================
# ATOMIC WORKSPACE PURGE METRICS CLEANER
# =========================================================
def cleanup_clips(clips: List[Dict[str, Any]]) -> None:
    """
    Safely purges temporary sub-clips from disk storage blocks.
    Guaranteed to block execution errors from bubbling into active system lines.
    """
    if not clips:
        return

    for clip in clips:
        try:
            path_str = clip.get("clip_path")
            if path_str:
                target = Path(path_str)
                target.unlink(missing_ok=True)
                logger.debug(f"Successfully purged temporary sub-clip layout: {path_str}")
        except Exception as cleanup_err:
            logger.warning(f"Storage clearance block caught a soft file-system warning: {str(cleanup_err)}")
