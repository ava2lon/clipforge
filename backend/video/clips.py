import os
import uuid
import subprocess
from typing import List, Dict, Any, Optional

from core.constants import TEMP_RENDER_DIR, MAX_CLIPS_PER_JOB
from core.exceptions import PipelineError


# ---------------------------------------------------------
# ENSURE OUTPUT DIRECTORY EXISTS
# ---------------------------------------------------------
os.makedirs(TEMP_RENDER_DIR, exist_ok=True)


# ---------------------------------------------------------
# FFmpeg CLIP COMMAND BUILDER
# ---------------------------------------------------------
def _build_ffmpeg_clip_command(
    input_path: str,
    start: float,
    end: float,
    output_path: str
) -> list:
    """
    Builds a precise ffmpeg trimming command.
    Uses:
    - -ss AFTER input for accuracy
    - -to for strict boundary control
    """

    return [
        "ffmpeg",
        "-y",
        "-i", input_path,
        "-ss", str(start),
        "-to", str(end),
        "-c:v", "libx264",
        "-preset", "fast",
        "-crf", "23",
        "-c:a", "aac",
        "-movflags", "+faststart",
        output_path
    ]


# ---------------------------------------------------------
# INPUT VALIDATION
# ---------------------------------------------------------
def _validate_inputs(video_path: str, start: float, end: float) -> None:
    if not video_path or not os.path.exists(video_path):
        raise PipelineError(
            message="Invalid video path",
            stage="clip_generation"
        )

    if start < 0 or end <= 0:
        raise PipelineError(
            message="Invalid clip timestamps",
            stage="clip_generation"
        )

    if end <= start:
        raise PipelineError(
            message="Clip end must be greater than start",
            stage="clip_generation"
        )


# ---------------------------------------------------------
# SINGLE CLIP GENERATION
# ---------------------------------------------------------
def create_clip(
    video_path: str,
    start: float,
    end: float,
    job_id: Optional[str] = None
) -> Dict[str, Any]:
    """
    Extracts a single video clip using ffmpeg.
    """

    try:
        _validate_inputs(video_path, start, end)

        job_id = job_id or str(uuid.uuid4())

        output_path = os.path.join(
            TEMP_RENDER_DIR,
            f"{job_id}_{uuid.uuid4()}.mp4"
        )

        cmd = _build_ffmpeg_clip_command(
            input_path=video_path,
            start=start,
            end=end,
            output_path=output_path
        )

        process = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True
        )

        if process.returncode != 0:
            raise PipelineError(
                message="FFmpeg clip generation failed",
                stage="clip_generation",
                details={
                    "stderr": process.stderr[-1000:]
                }
            )

        if not os.path.exists(output_path):
            raise PipelineError(
                message="Clip was not generated",
                stage="clip_generation"
            )

        return {
            "clip_path": output_path,
            "start": start,
            "end": end,
            "duration": round(end - start, 2)
        }

    except PipelineError:
        raise

    except Exception as e:
        raise PipelineError(
            message=f"Clip generation failed: {str(e)}",
            stage="clip_generation"
        )


# ---------------------------------------------------------
# BATCH CLIP GENERATION (WORKER OPTIMIZED)
# ---------------------------------------------------------
def create_clips(
    video_path: str,
    segments: List[Dict[str, Any]],
    job_id: Optional[str] = None,
    max_clips: Optional[int] = None
) -> List[Dict[str, Any]]:
    """
    Generates multiple clips from AI-detected segments.
    Input:
        segments = [
            {
                "start": float,
                "end": float,
                "score": float
            }
        ]
    """

    try:
        if not segments:
            return []

        limit = max_clips or MAX_CLIPS_PER_JOB
        segments = segments[:limit]

        clips = []

        for seg in segments:

            start = float(seg["start"])
            end = float(seg["end"])

            clip = create_clip(
                video_path=video_path,
                start=start,
                end=end,
                job_id=job_id
            )

            clips.append({
                **clip,
                "score": seg.get("score", 0),
                "text": seg.get("text", "")
            })

        return clips

    except PipelineError:
        raise

    except Exception as e:
        raise PipelineError(
            message=f"Batch clip generation failed: {str(e)}",
            stage="clip_generation"
        )


# ---------------------------------------------------------
# SAFE CLIP CLEANUP (OPTIONAL PIPELINE STEP)
# ---------------------------------------------------------
def cleanup_clips(clips: List[Dict[str, Any]]) -> None:
    """
    Deletes generated clips after upload (optional).
    """

    try:
        for clip in clips:
            path = clip.get("clip_path")

            if path and os.path.exists(path):
                os.remove(path)

    except Exception:
        # never crash pipeline due to cleanup
        pass
