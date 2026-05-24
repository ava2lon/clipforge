import os
import asyncio
import shutil
import logging
from datetime import datetime, timezone
from typing import Dict, Any, Callable, Awaitable, List

from fastapi import APIRouter, status
from fastapi.responses import JSONResponse

from backend.core.constants import APP_NAME, TEMP_VIDEO_DIR
from backend.core.state import state_manager
from backend.jobs.queue import get_queue_depth
from backend.observability.metrics import Metrics
from backend.observability.tracing import TraceSpan

logger = logging.getLogger("clipforge.observability.health")

router = APIRouter(tags=["health"])

# Define explicit typing boundaries for clean check structures
HealthCheck = Callable[[], Awaitable[Dict[str, Any]]]

READINESS_CHECKS: List[HealthCheck] = []
LIVENESS_CHECKS: List[HealthCheck] = []


def register_readiness(check: HealthCheck) -> None:
    READINESS_CHECKS.append(check)


def register_liveness(check: HealthCheck) -> None:
    LIVENESS_CHECKS.append(check)


# =========================================================
# ASYNC SYSTEM ENGINE DIAGNOSTICS
# =========================================================

async def check_ffmpeg() -> Dict[str, Any]:
    """
    Verifies operational accessibility of local FFmpeg system binaries.
    CRITICAL FIX: Executes via non-blocking async subprocess track pools.
    """
    async with TraceSpan("health.ffmpeg"):
        try:
            # Use async execution hooks to prevent event loop thread blockages
            proc = await asyncio.create_subprocess_exec(
                "ffmpeg", "-version",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE
            )
            # Apply an absolute processing timeout boundary guard
            await asyncio.wait_for(proc.communicate(), timeout=3.0)
            
            return {
                "name": "ffmpeg",
                "status": "ok" if proc.returncode == 0 else "fail",
                "exit_code": proc.returncode
            }
        except Exception as exc:
            logger.error("FFmpeg system diagnostic failed to execute accurately.", exc_info=True)
            return {"name": "ffmpeg", "status": "fail", "error": str(exc)}


async def check_disk() -> Dict[str, Any]:
    """
    Evaluates storage partition allocations.
    """
    async with TraceSpan("health.disk"):
        try:
            # Run heavy local filesystem math checks in an isolated thread
            usage = await asyncio.to_thread(shutil.disk_usage, "/")
            percent = (usage.used / usage.total) * 100
            status_flag = "ok" if percent < 85 else ("warning" if percent < 95 else "fail")

            return {
                "name": "disk",
                "status": status_flag,
                "usage_percent": round(percent, 2),
                "free_gb": round(usage.free / (1024**3), 2)
            }
        except Exception as exc:
            return {"name": "disk", "status": "fail", "error": str(exc)}


async def check_models() -> Dict[str, Any]:
    """
    Verifies model presence via the modern async state manager.
    """
    async with TraceSpan("health.models"):
        try:
            # CRITICAL FIX: Reference updated async state caching modules safely
            loaded = state_manager.models_loaded
            return {
                "name": "models",
                "status": "ok" if loaded else "loading"
            }
        except Exception as exc:
            return {"name": "models", "status": "fail", "error": str(exc)}


async def check_queue() -> Dict[str, Any]:
    """
    Evaluates distributed broker queues to monitor processing depths.
    """
    async with TraceSpan("health.queue"):
        try:
            # CRITICAL FIX: Intercept real-time metrics using the async queue engine
            depth = await get_queue_depth()
            return {
                "name": "queue",
                "status": "ok",
                "pending_jobs": depth
            }
        except Exception as exc:
            return {"name": "queue", "status": "fail", "error": str(exc)}


async def check_storage() -> Dict[str, Any]:
    """
    Ensures internal scratch directories are writable.
    """
    async with TraceSpan("health.storage"):
        try:
            path = TEMP_VIDEO_DIR
            # Offload disk verification checks to an isolated thread pool
            writable = await asyncio.to_thread(os.access, path, os.W_OK)

            return {
                "name": "storage",
                "status": "ok" if writable else "fail",
                "path": str(path)
            }
        except Exception as exc:
            return {"name": "storage", "status": "fail", "error": str(exc)}


# =========================================================
# REGISTRATION LAYER
# =========================================================

register_liveness(check_disk)
register_liveness(check_ffmpeg)

register_readiness(check_disk)
register_readiness(check_ffmpeg)
register_readiness(check_models)
register_readiness(check_queue)
register_readiness(check_storage)


# =========================================================
# ASYNC BATCH PARALLEL EXECUTOR
# =========================================================

async def run_checks(checks: List[HealthCheck]) -> Dict[str, Any]:
    """
    Executes all registered diagnostics concurrently using parallel execution maps.
    Guarantees fast response times to prevent routing timeouts.
    """
    # CRITICAL FIX: Run checks concurrently via gather instead of blocking sequentially
    tasks = [check() for check in checks]
    results = await asyncio.gather(*tasks, return_exceptions=False)
    
    overall = "ok"
    for result in results:
        if result["status"] == "fail":
            overall = "fail"
        elif result["status"] == "warning" and overall != "fail":
            overall = "warning"

    return {
        "status": overall,
        "checks": results,
        "timestamp": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    }


# =========================================================
# ROUTE ENDPOINTS
# =========================================================

@router.get("/health/live", summary="Liveness Probe")
async def liveness() -> JSONResponse:
    """
    Validates that the service container is up and running.
    """
    async with TraceSpan("health.liveness"):
        result = await run_checks(LIVENESS_CHECKS)
        Metrics.increment("health_liveness_checks")

        http_code = (
            status.HTTP_200_OK 
            if result["status"] != "fail" 
            else status.HTTP_503_SERVICE_UNAVAILABLE
        )
        return JSONResponse(content=result, status_code=http_code)


@router.get("/health/ready", summary="Readiness Probe")
async def readiness() -> JSONResponse:
    """
    Validates that the application is fully prepared to accept traffic.
    """
    async with TraceSpan("health.readiness"):
        result = await run_checks(READINESS_CHECKS)
        Metrics.increment("health_readiness_checks")

        # Warnings are allowed to pass through to prevent false cascade failures
        http_code = (
            status.HTTP_200_OK 
            if result["status"] in ("ok", "warning") 
            else status.HTTP_503_SERVICE_UNAVAILABLE
        )
        return JSONResponse(content=result, status_code=http_code)


@router.get("/health", summary="Full System Health Metric Summary")
async def full_health() -> Dict[str, Any]:
    """
    Returns a unified, human-readable summary of all live and ready status metrics.
    """
    async with TraceSpan("health.full"):
        # Run live and ready checks in parallel for maximum performance
        live_task = run_checks(LIVENESS_CHECKS)
        ready_task = run_checks(READINESS_CHECKS)
        
        live_res, ready_res = await asyncio.gather(live_task, ready_task)

        return {
            "service": APP_NAME,
            "liveness": live_res,
            "readiness": ready_res
        }
