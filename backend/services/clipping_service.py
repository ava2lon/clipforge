from typing import Dict, Any, List, Optional

from jobs.manager import (
    create_job,
    start_job,
    complete_job,
    fail_job
)

from jobs.queue import enqueue_job

from ingestion.resolver import resolve_input
from video.audio import extract_audio
from ai.transcribe import transcribe_audio
from ai.scoring import score_segments
from ai.segmentation import generate_segments

from video.clips import create_clips
from video.subtitles import generate_srt
from video.render import render_video
from video.encoder import encode_video

from storage.uploader import upload_file
from storage.presigned import attach_access_metadata

from core.exceptions import PipelineError
from core.state import PipelineState


# ---------------------------------------------------------
# SERVICE ENTRY POINT
# ---------------------------------------------------------
class ClippingService:
    """
    Central orchestration engine for AI clipping SaaS.
    This is the ONLY interface the API layer should call.
    """

    # -----------------------------------------------------
    # CREATE JOB
    # -----------------------------------------------------
    def submit_job(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """
        Creates + queues a new clipping job.
        """

        try:
            job_id = create_job(payload)

            enqueue_job(job_id, payload)

            return {
                "job_id": job_id,
                "status": "queued"
            }

        except Exception as e:
            raise PipelineError(
                message=f"Job submission failed: {str(e)}",
                stage="service"
            )

    # -----------------------------------------------------
    # EXECUTE FULL PIPELINE
    # -----------------------------------------------------
    def execute(self, job_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        """
        Runs full AI clipping pipeline synchronously.
        Used by workers.
        """

        try:
            start_job(job_id)

            # -------------------------------------------------
            # 1. INGESTION
            # -------------------------------------------------
            input_path = resolve_input(payload)

            # -------------------------------------------------
            # 2. AUDIO EXTRACTION
            # -------------------------------------------------
            audio = extract_audio(input_path)
            audio_path = audio["audio_path"]

            # -------------------------------------------------
            # 3. TRANSCRIPTION
            # -------------------------------------------------
            transcript = transcribe_audio(audio_path)

            # -------------------------------------------------
            # 4. SCORING (VIRALITY MODEL)
            # -------------------------------------------------
            scored = score_segments(transcript["segments"])

            # -------------------------------------------------
            # 5. SEGMENTATION
            # -------------------------------------------------
            segments = generate_segments(scored)

            # -------------------------------------------------
            # 6. CLIP GENERATION
            # -------------------------------------------------
            clips = create_clips(
                video_path=input_path,
                segments=segments,
                job_id=job_id
            )

            # -------------------------------------------------
            # 7. SUBTITLES
            # -------------------------------------------------
            subtitles = generate_srt(segments)

            # -------------------------------------------------
            # 8. RENDER
            # -------------------------------------------------
            rendered = render_video(
                video_path=input_path,
                subtitle_path=None,  # ASS can be injected later if needed
                job_id=job_id
            )

            # -------------------------------------------------
            # 9. ENCODING
            # -------------------------------------------------
            encoded = encode_video(rendered["render_path"])

            # -------------------------------------------------
            # 10. UPLOAD
            # -------------------------------------------------
            upload_result = upload_file(
                file_path=encoded["encoded_path"],
                prefix="final"
            )

            # -------------------------------------------------
            # 11. PRESIGNED ACCESS
            # -------------------------------------------------
            access = attach_access_metadata(
                data=upload_result,
                key=upload_result["key"],
                expires_in=3600
            )

            # -------------------------------------------------
            # FINAL RESULT
            # -------------------------------------------------
            result = {
                "job_id": job_id,
                "input": input_path,
                "audio": audio_path,
                "clips": clips,
                "render": rendered,
                "encoded": encoded,
                "upload": upload_result,
                "access": access,
                "clip_count": len(clips)
            }

            complete_job(job_id, result)

            return result

        except PipelineError as e:
            fail_job(job_id, str(e))
            raise

        except Exception as e:
            fail_job(job_id, f"Unhandled service error: {str(e)}")
            raise


# ---------------------------------------------------------
# ASYNC QUEUE TRIGGER (WORKER ENTRYPOINT)
# ---------------------------------------------------------
def process_queued_job(job_packet: Dict[str, Any], service: ClippingService) -> Dict[str, Any]:
    """
    Worker-level execution wrapper.
    """

    job_id = job_packet["job_id"]
    payload = job_packet["payload"]

    return service.execute(job_id, payload)


# ---------------------------------------------------------
# HEALTH CHECK
# ---------------------------------------------------------
def service_health() -> Dict[str, Any]:
    """
    Service-level health endpoint.
    """

    return {
        "status": "healthy",
        "service": "clipping_service"
    }
