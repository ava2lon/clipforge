import os
import time
import uuid
from typing import Dict, Any, Optional

from core.exceptions import PipelineError


# ---------------------------------------------------------
# OPTIONAL S3 COMPATIBILITY LAYER
# ---------------------------------------------------------
try:
    import boto3
    from botocore.config import Config

    AWS_ACCESS_KEY = os.getenv("AWS_ACCESS_KEY_ID")
    AWS_SECRET_KEY = os.getenv("AWS_SECRET_ACCESS_KEY")
    AWS_REGION = os.getenv("AWS_REGION", "us-east-1")
    S3_BUCKET = os.getenv("S3_BUCKET")

    s3_client = boto3.client(
        "s3",
        aws_access_key_id=AWS_ACCESS_KEY,
        aws_secret_access_key=AWS_SECRET_KEY,
        region_name=AWS_REGION,
        config=Config(
            retries={"max_attempts": 3, "mode": "standard"}
        )
    )

    S3_AVAILABLE = all([AWS_ACCESS_KEY, AWS_SECRET_KEY, S3_BUCKET])

except Exception:
    s3_client = None
    S3_AVAILABLE = False


# ---------------------------------------------------------
# MIME TYPE MAPPING
# ---------------------------------------------------------
MIME_MAP = {
    ".mp4": "video/mp4",
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".srt": "text/plain",
    ".json": "application/json"
}


# ---------------------------------------------------------
# GENERATE OBJECT KEY
# ---------------------------------------------------------
def _generate_key(file_path: str, prefix: str = "clips") -> str:
    """
    Creates deterministic cloud storage key.
    """

    ext = os.path.splitext(file_path)[1]
    filename = f"{uuid.uuid4()}{ext}"

    return f"{prefix}/{filename}"


# ---------------------------------------------------------
# GET MIME TYPE
# ---------------------------------------------------------
def _get_mime_type(file_path: str) -> str:
    ext = os.path.splitext(file_path)[1].lower()
    return MIME_MAP.get(ext, "application/octet-stream")


# ---------------------------------------------------------
# VALIDATION
# ---------------------------------------------------------
def _validate_file(file_path: str) -> None:
    if not file_path or not os.path.exists(file_path):
        raise PipelineError(
            message="File does not exist for upload",
            stage="upload"
        )


# ---------------------------------------------------------
# CORE UPLOAD FUNCTION
# ---------------------------------------------------------
def upload_file(
    file_path: str,
    prefix: str = "clips",
    retries: int = 3
) -> Dict[str, Any]:
    """
    Uploads file to S3 (or fallback local mode).
    Returns:
        {
            "url": str,
            "key": str,
            "provider": "s3|local"
        }
    """

    try:
        _validate_file(file_path)

        file_size = os.path.getsize(file_path)
        mime_type = _get_mime_type(file_path)

        key = _generate_key(file_path, prefix)

        # -------------------------------------------------
        # S3 MODE (PRODUCTION)
        # -------------------------------------------------
        if S3_AVAILABLE:

            for attempt in range(retries):

                try:
                    with open(file_path, "rb") as f:

                        s3_client.upload_fileobj(
                            f,
                            S3_BUCKET,
                            key,
                            ExtraArgs={
                                "ContentType": mime_type,
                                "ACL": "public-read"
                            }
                        )

                    url = f"https://{S3_BUCKET}.s3.amazonaws.com/{key}"

                    return {
                        "url": url,
                        "key": key,
                        "provider": "s3",
                        "size_bytes": file_size
                    }

                except Exception:
                    time.sleep(2 ** attempt)

            raise PipelineError(
                message="S3 upload failed after retries",
                stage="upload"
            )

        # -------------------------------------------------
        # LOCAL FALLBACK MODE (HF SPACES)
        # -------------------------------------------------
        else:
            return {
                "url": f"local://{file_path}",
                "key": key,
                "provider": "local",
                "size_bytes": file_size
            }

    except PipelineError:
        raise

    except Exception as e:
        raise PipelineError(
            message=f"Upload failed: {str(e)}",
            stage="upload"
        )


# ---------------------------------------------------------
# BATCH UPLOAD ENGINE
# ---------------------------------------------------------
def upload_batch(
    files: list,
    prefix: str = "clips"
) -> list:
    """
    Uploads multiple files concurrently (logical batching).
    """

    results = []

    for f in files:

        file_path = f.get("path") or f.get("encoded_path") or f.get("render_path")

        result = upload_file(
            file_path=file_path,
            prefix=prefix
        )

        results.append({
            **result,
            "original": file_path,
            "meta": f
        })

    return results


# ---------------------------------------------------------
# DELETE FROM S3 (OPTIONAL CLEANUP)
# ---------------------------------------------------------
def delete_remote(key: str) -> bool:
    """
    Deletes file from S3 bucket.
    """

    try:
        if not S3_AVAILABLE:
            return False

        s3_client.delete_object(
            Bucket=S3_BUCKET,
            Key=key
        )

        return True

    except Exception:
        return False


# ---------------------------------------------------------
# GENERATE SIGNED URL (FUTURE PRO FEATURE)
# ---------------------------------------------------------
def generate_signed_url(
    key: str,
    expires_in: int = 3600
) -> Optional[str]:
    """
    Generates temporary access URL for private files.
    """

    try:
        if not S3_AVAILABLE:
            return None

        return s3_client.generate_presigned_url(
            "get_object",
            Params={
                "Bucket": S3_BUCKET,
                "Key": key
            },
            ExpiresIn=expires_in
        )

    except Exception:
        return None
