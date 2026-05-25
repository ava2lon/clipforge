import os
import mimetypes
import logging
import asyncio
import uuid
from pathlib import Path
from typing import Dict, Any, List, Optional
import httpx

from backend.core.exceptions import PipelineError

logger = logging.getLogger("clipforge.services.supabase_uploader")


# =========================================================
# CONFIGURATION PROVISIONING DRIVERS
# =========================================================
def _get_storage_credentials() -> Dict[str, Any]:
    """
    Dynamically loads Supabase storage credentials from environment blocks.
    """
    return {
        "supabase_url": os.getenv("SUPABASE_URL"),  # e.g., https://xyz.supabase.co
        "supabase_key": os.getenv("SUPABASE_SERVICE_ROLE_KEY"),  # Use Service Role for backend bypass
        "bucket_name": os.getenv("SUPABASE_STORAGE_BUCKET", "clips"),
    }


def is_supabase_enabled() -> bool:
    """Evaluates Supabase storage driver readiness states dynamically."""
    creds = _get_storage_credentials()
    return all([creds["supabase_url"], creds["supabase_key"], creds["bucket_name"]])


# =========================================================
# UTILITY FILTERS & METADATA BUILDERS
# =========================================================
def _generate_key(file_path: str, prefix: str = "") -> str:
    """Generates unique, clean destination object paths for Supabase storage."""
    ext = Path(file_path).suffix.lower() or ".mp4"
    filename = f"{uuid.uuid4()}{ext}"
    clean_prefix = str(prefix).strip().strip("/")
    return f"{clean_prefix}/{filename}" if clean_prefix else filename


def _get_mime_type(file_path: str) -> str:
    """Resolves reliable mime types using OS definitions with a fallback default."""
    mime, _ = mimetypes.guess_type(file_path)
    return mime or "application/octet-stream"


def _validate_file(file_path: str) -> Path:
    if not file_path:
        raise PipelineError("Target upload path reference source string cannot be null.", stage="upload")
    target = Path(file_path)
    if not target.exists() or not target.is_file():
        raise PipelineError(f"Target asset missing from disk partition: {file_path}", stage="upload")
    return target


# =========================================================
# ASYNC SINGLE FILE STORAGE DISPATCHER
# =========================================================
async def upload_file(
    file_path: str,
    prefix: str = "clips",
    retries: int = 3
) -> Dict[str, Any]:
    """
    Asynchronously uploads an asset to Supabase Storage using non-blocking HTTP requests.
    Safely drops into local storage bypass modes if credentials are not configured.
    """
    try:
        source_path = _validate_file(file_path)
        file_size = source_path.stat().st_size
        mime_type = _get_mime_type(file_path)
        key = _generate_key(file_path, prefix)
        
        creds = _get_storage_credentials()

        if is_supabase_enabled():
            logger.info(f"Initializing asynchronous Supabase upload stream: {source_path.name}")
            
            # Base URLs for Supabase Storage API
            base_url = creds["supabase_url"].rstrip("/")
            bucket = creds["bucket_name"]
            
            # Target endpoint format: /storage/v1/object/bucket/v1/path/to/file.ext
            upload_url = f"{base_url}/storage/v1/object/{bucket}/{key}"
            
            headers = {
                "Authorization": f"Bearer {creds['supabase_key']}",
                "ApiKey": creds["supabase_key"],
                "Content-Type": mime_type
            }

            # HTTPX Client with explicit timeout limits
            timeout = httpx.Timeout(60.0, connect=10.0)
            
            async with httpx.AsyncClient(timeout=timeout) as client:
                attempt = 0
                while attempt < retries:
                    try:
                        with open(source_path, "rb") as file_stream:
                            response = await client.post(
                                upload_url,
                                headers=headers,
                                content=file_stream
                            )
                        
                        # Handle collision or replacement rules if needed (Supabase returns 200 on success)
                        if response.status_code == 200:
                            break
                        else:
                            raise httpx.HTTPStatusError(
                                f"Supabase server responded with status {response.status_code}: {response.text}",
                                request=response.request,
                                response=response
                            )
                    except (httpx.HTTPError, httpx.TimeoutException) as err:
                        attempt += 1
                        if attempt >= retries:
                            raise err
                        await asyncio.sleep(2 ** attempt)

            # Construct the public URL (assumes public bucket permissions layout)
            public_url = f"{base_url}/storage/v1/object/public/{bucket}/{key}"
            
            return {
                "url": public_url,
                "key": key,
                "provider": "supabase",
                "size_bytes": file_size,
                "mime_type": mime_type
            }

        else:
            logger.warning(f"Supabase credentials absent. Storing asset locally: {file_path}")
            return {
                "url": f"local://{source_path.resolve().as_posix()}",
                "key": key,
                "provider": "local",
                "size_bytes": file_size,
                "mime_type": mime_type
            }

    except httpx.HTTPStatusError as status_err:
        logger.error(f"Supabase API status fault: {str(status_err)}")
        raise PipelineError(f"Supabase storage target failure: {str(status_err)}", stage="upload")
    except PipelineError:
        raise
    except Exception as exc:
        logger.critical(f"Unmanaged error within upload processing task: {str(exc)}", exc_info=True)
        raise PipelineError(f"Upload driver processing failure: {str(exc)}", stage="upload")


# =========================================================
# HIGH-CONCURRENCY BATCH STORAGE ENGINE
# =========================================================
async def upload_batch(
    files: List[Dict[str, Any]],
    prefix: str = "clips"
) -> List[Dict[str, Any]]:
    """
    Concurrently runs multiple asset uploads using bounded async task groups.
    """
    if not files:
        return []

    async def _worker_wrapper(file_item: Dict[str, Any]) -> Dict[str, Any]:
        path_key = file_item.get("path") or file_item.get("encoded_path") or file_item.get("render_path")
        
        result = await upload_file(
            file_path=path_key,
            prefix=prefix
        )
        return {
            **result,
            "original": path_key,
            "meta": file_item
        }

    logger.info(f"Orchestrating concurrent upload execution queues for {len(files)} files.")
    
    tasks = [_worker_wrapper(f) for f in files]
    results = await asyncio.gather(*tasks, return_exceptions=False)
    
    return list(results)


# =========================================================
# REMOTE STORAGE CLEANUP HOOKS
# =========================================================
async def delete_remote(key: str) -> bool:
    """Asynchronously deletes an asset from the remote Supabase bucket."""
    if not key or not is_supabase_enabled():
        return False

    creds = _get_storage_credentials()
    base_url = creds["supabase_url"].rstrip("/")
    bucket = creds["bucket_name"]
    delete_url = f"{base_url}/storage/v1/object/{bucket}"
    
    headers = {
        "Authorization": f"Bearer {creds['supabase_key']}",
        "ApiKey": creds["supabase_key"],
        "Content-Type": "application/json"
    }

    try:
        async with httpx.AsyncClient() as client:
            # Supabase delete API takes a payload containing an array of prefixes/prefixes
            response = await client.request(
                "DELETE",
                delete_url,
                headers=headers,
                json={"prefixes": [key]}
            )
            return response.status_code == 200
    except Exception as exc:
        logger.warning(f"Soft warning: failed to delete cloud asset '{key}': {str(exc)}")
        return False


# =========================================================
# ASYNC PRESIGNED URL GENERATION
# =========================================================
async def generate_signed_url(
    key: str,
    expires_in: int = 3600
) -> Optional[str]:
    """Generates a temporary presigned read URL for private Supabase assets."""
    if not key or not is_supabase_enabled():
        return None

    creds = _get_storage_credentials()
    base_url = creds["supabase_url"].rstrip("/")
    bucket = creds["bucket_name"]
    sign_url = f"{base_url}/storage/v1/object/sign/{bucket}/{key}"
    
    headers = {
        "Authorization": f"Bearer {creds['supabase_key']}",
        "ApiKey": creds["supabase_key"],
        "Content-Type": "application/json"
    }

    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                sign_url,
                headers=headers,
                json={"expiresIn": expires_in}
            )
            if response.status_code == 200:
                # Return path suffix resolved by Supabase API
                signed_path = response.json().get("signedURL")
                return f"{base_url}{signed_path}"
            return None
    except Exception as exc:
        logger.error(f"Failed to compile temporary presigned access path for key '{key}': {str(exc)}")
        return None
