import os
import time
import logging
import asyncio
from typing import Optional, Dict, Any, List
import httpx

from backend.core.exceptions import PipelineError

logger = logging.getLogger("clipforge.services.storage_presigned")


# =========================================================
# CONFIGURATION PROVISIONING DRIVERS
# =========================================================
def _get_storage_credentials() -> Dict[str, Any]:
    """
    Dynamically loads Supabase storage credentials from environment blocks.
    Prevents stale config locks caused by fixed import-time evaluations.
    """
    return {
        "supabase_url": os.getenv("SUPABASE_URL"),  # e.g., https://xyz.supabase.co
        "supabase_key": os.getenv("SUPABASE_SERVICE_ROLE_KEY"),  # Required for signing operations
        "bucket_name": os.getenv("SUPABASE_STORAGE_BUCKET", "clips"),
    }


def is_supabase_enabled() -> bool:
    """Evaluates Supabase storage driver readiness states dynamically."""
    creds = _get_storage_credentials()
    return all([creds["supabase_url"], creds["supabase_key"], creds["bucket_name"]])


# =========================================================
# VALIDATION
# =========================================================
def _validate_inputs(key: str) -> None:
    if not key or not isinstance(key, str):
        raise PipelineError(
            message="Invalid storage key for presigned URL generation context",
            stage="presigned"
        )


# =========================================================
# GENERATE PRESIGNED URL (ASYNC GATEWAY)
# =========================================================
async def generate_presigned_url(
    key: str,
    expires_in: int = 3600,
    client: Optional[httpx.AsyncClient] = None
) -> Optional[Dict[str, Any]]:
    """
    Asynchronously generates a secure temporary URL for private asset access via Supabase.
    
    Returns:
        {
            "url": str,
            "expires_in": int,
            "expires_at": float,
            "provider": "supabase",
            "key": str
        }
    """
    try:
        _validate_inputs(key)
        creds = _get_storage_credentials()

        # -------------------------------------------------
        # SUPABASE MODE (PRODUCTION)
        # -------------------------------------------------
        if is_supabase_enabled():
            base_url = creds["supabase_url"].rstrip("/")
            bucket = creds["bucket_name"]
            
            # Target endpoint format: /storage/v1/object/sign/bucket/path/to/file.ext
            signing_url = f"{base_url}/storage/v1/object/sign/{bucket}/{key}"
            
            headers = {
                "Authorization": f"Bearer {creds['supabase_key']}",
                "ApiKey": creds["supabase_key"],
                "Content-Type": "application/json"
            }
            
            payload = {"expiresIn": expires_in}

            # Use shared client context if provided, otherwise manage lifecycle inline
            is_local_client = client is None
            async_client = client if client else httpx.AsyncClient(timeout=15.0)

            try:
                response = await async_client.post(signing_url, headers=headers, json=payload)
                
                if response.status_code != 200:
                    raise PipelineError(
                        message=f"Supabase signature API rejected request with code {response.status_code}: {response.text}",
                        stage="presigned"
                    )
                
                # Extract the partial relative signed path returned from Supabase API
                signed_path_suffix = response.json().get("signedURL")
                if not signed_path_suffix:
                    raise PipelineError("Supabase response payload missing 'signedURL' attribute.", stage="presigned")
                
                complete_url = f"{base_url}{signed_path_suffix}"

                return {
                    "url": complete_url,
                    "expires_in": expires_in,
                    "expires_at": time.time() + expires_in,
                    "provider": "supabase",
                    "key": key
                }

            finally:
                if is_local_client:
                    await async_client.aclose()

        # -------------------------------------------------
        # LOCAL FALLBACK MODE (SANDBOX ENVIRONMENT)
        # -------------------------------------------------
        else:
            logger.warning(f"Supabase configs absent. Emulating access behaviors for key: {key}")
            return {
                "url": f"local://{key}",
                "expires_in": expires_in,
                "expires_at": time.time() + expires_in,
                "provider": "local",
                "key": key
            }

    except PipelineError:
        raise
    except Exception as exc:
        logger.critical(f"Unmanaged error during presigned URL generation: {str(exc)}", exc_info=True)
        raise PipelineError(
            message=f"Failed to generate presigned URL: {str(exc)}",
            stage="presigned"
        )


# =========================================================
# BATCH PRESIGNED URL GENERATION (HIGH CONCURRENCY)
# =========================================================
async def generate_batch_presigned_urls(
    keys: List[str],
    expires_in: int = 3600
) -> List[Dict[str, Any]]:
    """
    Concurrently generates multiple presigned URLs using a shared connection pool.
    """
    if not keys:
        return []

    # Initialize a singular AsyncClient instance to multiplex HTTP connections efficiently
    async with httpx.AsyncClient(timeout=30.0) as shared_client:
        
        async def _worker(target_key: str) -> Optional[Dict[str, Any]]:
            try:
                return await generate_presigned_url(
                    key=target_key,
                    expires_in=expires_in,
                    client=shared_client
                )
            except Exception as worker_exc:
                logger.error(f"Isolated signature creation drop for key '{target_key}': {str(worker_exc)}")
                return None

        # Gather tokens in parallel across background network channels
        tasks = [_worker(k) for k in keys]
        raw_results = await asyncio.gather(*tasks, return_exceptions=False)
        
        # Strip failed task returns cleanly
        return [res for res in raw_results if res is not None]


# =========================================================
# REFRESH PRESIGNED URL (REGENERATION LAYER)
# =========================================================
async def refresh_presigned_url(
    key: str,
    expires_in: int = 3600
) -> Optional[Dict[str, Any]]:
    """
    Forces non-blocking regeneration of public download access metadata.
    """
    return await generate_presigned_url(key=key, expires_in=expires_in)


# =========================================================
# URL VALIDITY CHECK (SOFT VALIDATION)
# =========================================================
def is_url_expired(expires_at: float, buffer_seconds: int = 60) -> bool:
    """
    Checks whether a presigned URL has expired or is nearing expiration.
    Includes an intentional temporal buffer zone.
    """
    return (time.time() + buffer_seconds) > expires_at


# =========================================================
# METADATA WRAPPER (FOR API DELIVERY LAYER)
# =========================================================
async def attach_access_metadata(
    data: Dict[str, Any],
    key: str,
    expires_in: int = 3600
) -> Dict[str, Any]:
    """
    Enriches an active API response payload dictionary with a fresh access matrix.
    """
    presigned = await generate_presigned_url(
        key=key,
        expires_in=expires_in
    )

    return {
        **data,
        "access": presigned
    }
