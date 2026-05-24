import time
from typing import Dict, Any, Optional

from jobs.manager import (
    get_job,
    update_job,
    complete_job,
    fail_job
)

from core.state import PipelineState
from core.exceptions import PipelineError

# AI PIPELINE MODULES
from ingestion.resolver import resolve_input
from video.audio import extract_audio
from ai.transcribe import transcribe_audio
from ai.scoring import score_segments
from ai.segmentation import generate_segments
from video.clips import create_clips
from video.subtitles import generate_ass_srt
from video.render import render_video
from video.encoder import encode_video


# ---------------------------------------------------------
# WORKER CONFIG
# ---------------------------------------------------------
WORKER_SLEEP_INTERVAL = 1.5


# ---------------------------------------------------------
# MAIN PIPELINE EXECUTION
# ---------------------------------------------------------
def process_job(job_id: str) -> Dict[str, Any]:
    """
    Executes full AI clipping pipeline.
    Flow:
        ingest → audio → transcribe → score → segment → clip → render → encode
    """

    try:
        job = get_job(job_id)
        payload = job.get("payload", {})

        update_job(job_id, stage=PipelineState.INGESTION)

        # -------------------------------------------------
        # 1. INGESTION
        # -------------------------------------------------
        input_path = resolve_input(payload)

        update_job(job_id, stage=PipelineState.AUDIO_EXTRACTION)

        # -------------------------------------------------
        # 2. AUDIO EXTRACTION
        # -------------------------------------------------
        audio = extract_audio(input_path)
        audio_path = audio["audio_path"]

        update_job(job_id, stage=PipelineState.TRANSCRIPTION)

        # -------------------------------------------------
        # 3. TRANSCRIPTION
        # -------------------------------------------------
        transcript = transcribe_audio(audio_path)

        update_job(job_id, stage=PipelineState.SCORING)

        # -------------------------------------------------
        # 4. SCORING
        # -------------------------------------------------
        scored = score_segments(transcript["segments"])

        update_job(job_id, stage=PipelineState.SEGMENTATION)

        # -------------------------------------------------
        # 5. SEGMENTATION
        # -------------------------------------------------
        segments = generate_segments(scored)

        update_job(job_id, stage=PipelineState.CLIPPING)

        # -------------------------------------------------
        # 6. CLIP GENERATION
        # -------------------------------------------------
        clips = create_clips(
            video_path=input_path,
            segments=segments,
            job_id=job_id
        )

        update_job(job_id, stage=PipelineState.RENDERING)

        # -------------------------------------------------
        # 7. SUBTITLE GENERATION
        # -------------------------------------------------
        subtitles = generate_ass_srt(segments)

        update_job(job_id, stage=PipelineState.RENDERING)

        # -------------------------------------------------
        # 8. RENDER FINAL VIDEO
        # -------------------------------------------------
        rendered = render_video(
            video_path=input_path,
            subtitle_path=subtitles,
            job_id=job_id
        )

        update_job(job_id, stage=PipelineState.ENCODING)

        # -------------------------------------------------
        # 9. ENCODING
        # -------------------------------------------------
        encoded = encode_video(rendered["render_path"])

        # -------------------------------------------------
        # FINAL RESULT
        # -------------------------------------------------
        result = {
            "job_id": job_id,
            "clips": clips,
            "render": rendered,
            "encoded": encoded,
            "transcript_length": len(transcript.get("segments", [])),
            "clip_count": len(clips)
        }

        complete_job(job_id, result)

        return result

    except PipelineError as e:
        fail_job(job_id, str(e))
        raise

    except Exception as e:
        fail_job(job_id, f"Unhandled worker error: {str(e)}")
        raise


# ---------------------------------------------------------
# SIMPLE WORKER LOOP (SINGLE NODE MODE)
# ---------------------------------------------------------
def worker_loop(fetch_job_fn):
    """
    Continuous worker loop.
    Designed for:
    - single node deployment
    - container runtime (HF Spaces / Docker)
    """

    while True:
        try:
            job_id = fetch_job_fn()

            if not job_id:
                time.sleep(WORKER_SLEEP_INTERVAL)
                continue

            process_job(job_id)

        except Exception:
            # prevent worker crash loop
            time.sleep(WORKER_SLEEP_INTERVAL)


# ---------------------------------------------------------
# HEALTH CHECK
# ---------------------------------------------------------
def worker_health() -> Dict[str, Any]:
    """
    Returns worker status for orchestration layer.
    """

    return {
        "status": "alive",
        "timestamp": time.time()
    }
