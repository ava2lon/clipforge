import os
import sys
import json
import asyncio
import logging
import tempfile
from pathlib import Path
from typing import List, Optional, Dict, Any

# =========================================================
# SYSTEM EXCEPTIONS & OPERATIONAL DEFINITIONS
# =========================================================

class FFmpegError(Exception):
    """Raised when the underlying FFmpeg subprocess encounters an operational fault."""
    pass


class FFmpegTimeout(Exception):
    """Raised when an operation surpasses its defined maximum execution lifetime."""
    pass


logger = logging.getLogger("clipforge.utils.ffmpeg")

FFMPEG_BIN = os.getenv("FFMPEG_BIN", "ffmpeg")
FFPROBE_BIN = os.getenv("FFPROBE_BIN", "ffprobe")

DEFAULT_TIMEOUT = 60 * 30  # Hard 30-minute processing threshold


# =========================================================
# NON-BLOCKING ASYNC PROCESS RUNNER WITH STREAM DRAINING
# =========================================================

async def _run_process_async(
    command: List[str],
    timeout: int = DEFAULT_TIMEOUT,
) -> Dict[str, Any]:
    """
    Executes a detached binary subprocess asynchronously. 
    Continuously drains output buffers to prevent memory deadlocks.
    """
    cmd_str = " ".join(command)
    logger.debug(f"Spawning async system process command: {cmd_str}")

    try:
        # CRITICAL FIX: Non-blocking process initialization
        process = await asyncio.create_subprocess_exec(
            *command,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE
        )
    except Exception as exc:
        raise FFmpegError(f"Failed to initialize subprocess execution trace: {str(exc)}")

    try:
        # Drain pipes concurrently to ensure thread execution safety under structural pressure
        stdout_bytes, stderr_bytes = await asyncio.wait_for(
            process.communicate(), 
            timeout=timeout
        )
    except asyncio.TimeoutError:
        try:
            process.kill()
            await process.wait()
        except Exception:
            pass
        logger.error(f"Execution boundary timed out during processing pass for: {cmd_str}")
        raise FFmpegTimeout(f"FFmpeg tracking engine timed out after {timeout} seconds.")

    stdout = stdout_bytes.decode(errors="ignore")
    stderr = stderr_bytes.decode(errors="ignore")

    if process.returncode != 0:
        # Capture the terminal tail logs to clean up exception diagnostic traces
        err_tail = stderr.strip().split("\n")[-10:]
        raise FFmpegError("\n".join(err_tail))

    return {
        "stdout": stdout,
        "stderr": stderr,
        "returncode": process.returncode,
    }


# =========================================================
# INPUT PATH COMPONENT VALIDATION
# =========================================================

def ensure_exists(path: str) -> None:
    if not path or not Path(path).exists():
        raise FileNotFoundError(f"Target media asset missing or inaccessible: {path}")


def _escape_filter_path(path_str: str) -> str:
    """
    Sanitizes file path strings to protect FFmpeg filter graphs against 
    special character or backslash path injection bugs.
    """
    # Force forward slashes and escape colon drivers
    safe_path = path_str.replace("\\", "/").replace(":", "\\:")
    return f"'{safe_path}'"


# =========================================================
# PROBE MEDIA METADATA ENGINE
# =========================================================

async def probe_media(path: str) -> Dict[str, Any]:
    """Extracts complete structural metadata streams from a target file via ffprobe."""
    ensure_exists(path)

    cmd = [
        FFPROBE_BIN,
        "-v", "error",
        "-print_format", "json",
        "-show_format",
        "-show_streams",
        path,
    ]

    result = await _run_process_async(cmd)
    try:
        return json.loads(result["stdout"])
    except json.JSONDecodeError as exc:
        raise FFmpegError(f"Failed to parse ffprobe JSON output metadata blocks: {str(exc)}")


async def get_duration(path: str) -> float:
    """Retrieves precision floating point runtime tracking bounds for an asset."""
    meta = await probe_media(path)
    try:
        return float(meta["format"]["duration"])
    except (KeyError, ValueError, TypeError):
        # Fall back to stream data lookup arrays if the parent wrapper container lacks global duration entries
        for stream in meta.get("streams", []):
            if "duration" in stream:
                return float(stream["duration"])
        raise FFmpegError(f"Target file does not contain readable duration telemetry metrics: {path}")


# =========================================================
# ASYNC WHISPER OPTIMIZED AUDIO EXTRACTION
# =========================================================

async def extract_audio(
    input_video: str,
    output_audio: str,
    sample_rate: int = 16000,
) -> str:
    """Extracts a mono WAV audio track optimized for Whisper transcription."""
    ensure_exists(input_video)

    cmd = [
        FFMPEG_BIN,
        "-y",
        "-i", input_video,
        "-map", "0:a:0?",            # Safely pulls the first audio channel only
        "-vn",                       # Drop video streams explicitly
        "-ac", "1",                  # Mix down to a single mono track
        "-ar", str(sample_rate),
        "-c:a", "pcm_s16le",         # Enforce uncompressed 16-bit linear PCM WAV output
        "-f", "wav",
        output_audio,
    ]

    await _run_process_async(cmd)
    return output_audio


# =========================================================
# ASYNC PRECISION INPUT FAST-SEEKING CLIPPING
# =========================================================

async def clip_video(
    input_video: str,
    output_video: str,
    start: float,
    end: float,
) -> str:
    """Slices a highly precise sub-clip using fast input-level seeking indexes."""
    ensure_exists(input_video)

    duration = max(0.05, end - start)

    cmd = [
        FFMPEG_BIN,
        "-y",
        "-ss", f"{start:.3f}",       # Seek ahead before decoding input bitstreams
        "-i", input_video,
        "-t", f"{duration:.3f}",     # Apply relative duration constraints
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "22",
        "-pix_fmt", "yuv420p",        # Standard mobile playback compatibility
        "-c:a", "aac",
        "-b:a", "128k",
        "-movflags", "+faststart",
        output_video,
    ]

    await _run_process_async(cmd)
    return output_video


# =========================================================
# ASYNC SAFE ATOMIC VIDEO CONCATENATION
# =========================================================

async def concat_videos(inputs: List[str], output: str) -> str:
    """Concatenates multiple video segments together via an atomic demuxer map list."""
    if not inputs:
        raise FFmpegError("Concatenation processing list cannot be empty.")
        
    for f in inputs:
        ensure_exists(f)

    # Use a secure, context-managed temporary file descriptor to store the asset tracking indexes
    with tempfile.NamedTemporaryFile(delete=False, mode="w", suffix=".txt", encoding="utf-8") as f:
        for video in inputs:
            # Format absolute file paths to protect the system against execution syntax drift
            abs_path = Path(video).resolve().as_posix()
            f.write(f"file '{abs_path}'\n")
        concat_file = f.name

    cmd = [
        FFMPEG_BIN,
        "-y",
        "-f", "concat",
        "-safe", "0",
        "-i", concat_file,
        "-c", "copy",                # Fast stream copy without re-encoding overhead
        "-movflags", "+faststart",
        output,
    ]

    try:
        await _run_process_async(cmd)
    finally:
        # Always guarantee workspace asset removal drops from execution sectors
        try:
            os.unlink(concat_file)
        except Exception:
            pass

    return output


# =========================================================
# ASYNC DYNAMIC FILTER GRAPH SUBTITLE INJECTION
# =========================================================

async def burn_subtitles(
    input_video: str,
    subtitle_file: str,
    output_video: str,
    font_path: Optional[str] = None,
) -> str:
    """Hard-burns subtitle data overlays into video frames."""
    ensure_exists(input_video)
    ensure_exists(subtitle_file)

    escaped_sub_path = _escape_filter_path(subtitle_file)
    vf_chain = f"subtitles={escaped_sub_path}"

    if font_path:
        ensure_exists(font_path)
        escaped_font_path = _escape_filter_path(font_path)
        # Apply standard ASS/SRT style overrides within the primary filter instruction set
        vf_chain += f":fontsdir={os.path.dirname(escaped_font_path)}:force_style='FontName={Path(font_path).stem}'"

    cmd = [
        FFMPEG_BIN,
        "-y",
        "-i", input_video,
        "-vf", vf_chain,
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "22",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "128k",
        "-movflags", "+faststart",
        output_video,
    ]

    await _run_process_async(cmd)
    return output_video


# =========================================================
# ASYNC VERTICAL RENDERING REGION NORMALIZER
# =========================================================

async def encode_social(
    input_video: str,
    output_video: str,
    width: int = 1080,
    height: int = 1920,
    fps: int = 30,
) -> str:
    """Transforms standard horizontal videos into vertical configurations (Shorts/TikToks/Reels)."""
    ensure_exists(input_video)

    # Combines resizing and asset padding into a single, unified filter chain process
    vf_chain = (
        f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
        f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black"
    )

    cmd = [
        FFMPEG_BIN,
        "-y",
        "-i", input_video,
        "-vf", vf_chain,
        "-r", str(fps),
        "-c:v", "libx264",
        "-profile:v", "high",
        "-level", "4.1",
        "-pix_fmt", "yuv420p",
        "-preset", "veryfast",
        "-crf", "22",
        "-c:a", "aac",
        "-b:a", "128k",
        "-movflags", "+faststart",
        output_video,
    ]

    await _run_process_async(cmd)
    return output_video


# =========================================================
# ATOMIC THUMBNAIL EXTRACTION
# =========================================================

async def generate_thumbnail(
    input_video: str,
    output_image: str,
    timestamp: float = 1.0,
) -> str:
    """Extracts a single clear image frame at a specific timestamp location."""
    ensure_exists(input_video)

    cmd = [
        FFMPEG_BIN,
        "-y",
        "-ss", f"{timestamp:.3f}",
        "-i", input_video,
        "-vframes", "1",             # High-performance single frame extraction flag
        "-f", "image2",
        output_image,
    ]

    await _run_process_async(cmd)
    return output_image


# =========================================================
# RUNTIME INTEGRITY HEALTH CHECKS
# =========================================================

async def check_ffmpeg() -> bool:
    """Verifies that system environment paths contain valid FFmpeg configuration binaries."""
    try:
        proc = await asyncio.create_subprocess_exec(
            FFMPEG_BIN, "-version",
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE
        )
        await proc.communicate()
        return proc.returncode == 0
    except Exception:
        logger.critical("FFmpeg core operational binary dependencies missing from server runtime variables.")
        return False
