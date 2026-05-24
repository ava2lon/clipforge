import os
import time
from typing import Optional, Dict, Any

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
# VALIDATION
# ---------------------------------------------------------
def _validate_inputs(key: str) -> None:
    if not key or not isinstance(key, str):
        raise PipelineError(
            message="Invalid storage key for presigned URL",
            stage="presigned"
        )


# ---------------------------------------------------------
# GENERATE PRESIGNED URL
# ---------------------------------------------------------
def generate_presigned_url(
    key: str,
    expires_in: int = 3600,
    method: str = "get_object"
) -> Optional[Dict[str, Any]]:
    """
    Generates a secure temporary URL for private media access.
    Args:
        key (str): S3 object key
        expires_in (int): Time-to-live in seconds
        method (str): S3 method (default: get_object)
    Returns:
        {
            "url": str,
            "expires_in": int,
            "expires_at": float,
            "provider": "s3"
        }
    """

    try:
        _validate_inputs(key)

        # -------------------------------------------------
        # S3 MODE (PRODUCTION)
        # -------------------------------------------------
        if S3_AVAILABLE:

            url = s3_client.generate_presigned_url(
                ClientMethod=method,
                Params={
                    "Bucket": S3_BUCKET,
                    "Key": key
                },
                ExpiresIn=expires_in
            )

            return {
                "url": url,
                "expires_in": expires_in,
                "expires_at": time.time() + expires_in,
                "provider": "s3",
                "key": key
            }

        # -------------------------------------------------
        # LOCAL FALLBACK MODE (HF SPACES)
        # -------------------------------------------------
        else:

            # Local mode cannot enforce real security,
            # so we simulate controlled access behavior.
            return {
                "url": f"local://{key}",
                "expires_in": expires_in,
                "expires_at": time.time() + expires_in,
                "provider": "local",
                "key": key
            }

    except PipelineError:
        raise

    except Exception as e:
        raise PipelineError(
            message=f"Failed to generate presigned URL: {str(e)}",
            stage="presigned"
        )


# ---------------------------------------------------------
# BATCH PRESIGNED URL GENERATION
# ---------------------------------------------------------
def generate_batch_presigned_urls(
    keys: list,
    expires_in: int = 3600
) -> list:
    """
    Generates multiple presigned URLs for SaaS delivery layer.
    """

    results = []

    for key in keys:

        try:
            result = generate_presigned_url(
                key=key,
                expires_in=expires_in
            )

            if result:
                results.append(result)

        except Exception:
            # isolate failures per asset
            continue

    return results


# ---------------------------------------------------------
# REFRESH PRESIGNED URL (REGENERATION LAYER)
# ---------------------------------------------------------
def refresh_presigned_url(
    key: str,
    expires_in: int = 3600
) -> Dict[str, Any]:
    """
    Forces regeneration of presigned URL.
    """

    return generate_presigned_url(
        key=key,
        expires_in=expires_in
    )


# ---------------------------------------------------------
# URL VALIDITY CHECK (SOFT VALIDATION)
# ---------------------------------------------------------
def is_url_expired(expires_at: float) -> bool:
    """
    Checks whether a presigned URL has expired.
    """

    return time.time() > expires_at


# ---------------------------------------------------------
# METADATA WRAPPER (FOR API LAYER)
# ---------------------------------------------------------
def attach_access_metadata(
    data: Dict[str, Any],
    key: str,
    expires_in: int = 3600
) -> Dict[str, Any]:
    """
    Enriches API response with secure access link.
    """

    presigned = generate_presigned_url(
        key=key,
        expires_in=expires_in
    )

    return {
        **data,
        "access": presigned
    }
