import subprocess
import shlex
import os
import re
import tempfile
from pathlib import Path
from typing import List, Optional, Dict, Any


# =========================================================
# EXCEPTIONS
# =========================================================

class FFmpegError(Exception):
    pass


class FFmpegTimeout(Exception):
    pass


# =========================================================
# CONFIGURATION
# =========================================================

FFMPEG_BIN = os.getenv("FFMPEG_BIN", "ffmpeg")
FFPROBE_BIN = os.getenv("FFPROBE_BIN", "ffprobe")

DEFAULT_TIMEOUT = 60 * 60  # 1 hour safety limit


# =========================================================
# INTERNAL PROCESS RUNNER
# =========================================================

def _run_process(
    command: List[str],
    timeout: int = DEFAULT_TIMEOUT,
) -> Dict[str, Any]:
    """
    Secure subprocess execution.
    """

    process = subprocess.Popen(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )

    try:
        stdout, stderr = process.communicate(timeout=timeout)

    except subprocess.TimeoutExpired:
        process.kill()
        raise FFmpegTimeout("FFmpeg process timed out")

    if process.returncode != 0:
        raise FFmpegError(stderr.strip())

    return {
        "stdout": stdout,
        "stderr": stderr,
        "returncode": process.returncode,
    }


# =========================================================
# VALIDATION
# =========================================================

def ensure_exists(path: Path):
    if not Path(path).exists():
        raise FileNotFoundError(f"Missing file: {path}")


# =========================================================
# PROBE MEDIA METADATA
# =========================================================

def probe_media(path: str) -> Dict[str, Any]:
    """
    Extract metadata using ffprobe.
    """

    ensure_exists(path)

    cmd = [
        FFPROBE_BIN,
        "-v", "error",
        "-print_format", "json",
        "-show_format",
        "-show_streams",
        path,
    ]

    result = _run_process(cmd)

    import json
    return json.loads(result["stdout"])


def get_duration(path: str) -> float:
    meta = probe_media(path)
    return float(meta["format"]["duration"])


# =========================================================
# AUDIO EXTRACTION
# =========================================================

def extract_audio(
    input_video: str,
    output_audio: str,
    sample_rate: int = 16000,
) -> str:
    """
    Extract mono WAV audio optimized for Whisper.
    """

    ensure_exists(input_video)

    cmd = [
        FFMPEG_BIN,
        "-y",
        "-i", input_video,
        "-vn",
        "-ac", "1",
        "-ar", str(sample_rate),
        "-acodec", "pcm_s16le",
        output_audio,
    ]

    _run_process(cmd)

    return output_audio


# =========================================================
# VIDEO CLIPPING
# =========================================================

def clip_video(
    input_video: str,
    output_video: str,
    start: float,
    end: float,
) -> str:
    """
    Lossless accurate video trimming.
    """

    ensure_exists(input_video)

    duration = max(0.01, end - start)

    cmd = [
        FFMPEG_BIN,
        "-y",
        "-ss", str(start),
        "-i", input_video,
        "-t", str(duration),
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-c:a", "aac",
        "-movflags", "+faststart",
        output_video,
    ]

    _run_process(cmd)

    return output_video


# =========================================================
# CONCAT VIDEOS
# =========================================================

def concat_videos(inputs: List[str], output: str) -> str:
    """
    Concatenate clips safely.
    """

    for f in inputs:
        ensure_exists(f)

    with tempfile.NamedTemporaryFile(
        delete=False,
        mode="w",
        suffix=".txt"
    ) as f:
        for video in inputs:
            f.write(f"file '{Path(video).absolute()}'\n")
        concat_file = f.name

    cmd = [
        FFMPEG_BIN,
        "-y",
        "-f", "concat",
        "-safe", "0",
        "-i", concat_file,
        "-c", "copy",
        output,
    ]

    _run_process(cmd)

    os.unlink(concat_file)

    return output


# =========================================================
# ADD SUBTITLES
# =========================================================

def burn_subtitles(
    input_video: str,
    subtitle_file: str,
    output_video: str,
    font_path: Optional[str] = None,
) -> str:
    """
    Hard-burn subtitles.
    """

    ensure_exists(input_video)
    ensure_exists(subtitle_file)

    style = ""

    if font_path:
        style = f":force_style='FontName={Path(font_path).stem}'"

    vf = f"subtitles={subtitle_file}{style}"

    cmd = [
        FFMPEG_BIN,
        "-y",
        "-i", input_video,
        "-vf", vf,
        "-c:v", "libx264",
        "-preset", "fast",
        "-c:a", "aac",
        output_video,
    ]

    _run_process(cmd)

    return output_video


# =========================================================
# SOCIAL MEDIA ENCODING (TIKTOK / REELS / SHORTS)
# =========================================================

def encode_social(
    input_video: str,
    output_video: str,
    width: int = 1080,
    height: int = 1920,
    fps: int = 30,
) -> str:
    """
    Encode vertical short-form optimized video.
    """

    ensure_exists(input_video)

    vf = (
        f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
        f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2"
    )

    cmd = [
        FFMPEG_BIN,
        "-y",
        "-i", input_video,
        "-vf", vf,
        "-r", str(fps),
        "-c:v", "libx264",
        "-profile:v", "high",
        "-pix_fmt", "yuv420p",
        "-preset", "fast",
        "-crf", "20",
        "-c:a", "aac",
        "-b:a", "128k",
        "-movflags", "+faststart",
        output_video,
    ]

    _run_process(cmd)

    return output_video


# =========================================================
# THUMBNAIL GENERATION
# =========================================================

def generate_thumbnail(
    input_video: str,
    output_image: str,
    timestamp: float = 1.0,
) -> str:
    ensure_exists(input_video)

    cmd = [
        FFMPEG_BIN,
        "-y",
        "-ss", str(timestamp),
        "-i", input_video,
        "-frames:v", "1",
        output_image,
    ]

    _run_process(cmd)

    return output_image


# =========================================================
# VALIDATE FFMPEG INSTALLATION
# =========================================================

def check_ffmpeg() -> bool:
    try:
        subprocess.run(
            [FFMPEG_BIN, "-version"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=True,
        )
        return True
    except Exception:
        return False
