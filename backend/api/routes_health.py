import time
import os
import psutil
import logging
import anyio
from typing import Dict, Any
from fastapi import APIRouter, Request, status, Depends
from fastapi.responses import JSONResponse

from app.config import settings
from core.responses import ok, fail
from core.state import get_redis_pool  # Functional Redis resource injection dependency

logger = logging.getLogger("clipforge.ai.health")
router = APIRouter(prefix="/health", tags=["System Health"])

# Track the application start timestamp at module load time to compute accurate server up-time
APP_START_TIME = time.time()


# ---------------------------------------------------------
# BASIC LIVENESS (USED BY LOAD BALANCERS / K8S)
# ---------------------------------------------------------
@router.get("/live", status_code=status.HTTP_200_OK)
async def liveness():
    """
    Confirms the application process is running.
    Strictly isolated from external infrastructure or database health.
    """
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=ok({
            "status": "alive",
            "timestamp": time.time()
        })
    )


# ---------------------------------------------------------
# READINESS CHECK (DEPLOYMENT GATE)
# ---------------------------------------------------------
@router.get("/ready", status_code=status.HTTP_200_OK)
async def readiness(request: Request):
    """
    Verifies node capability to handle raw video chunk workloads.
    """
    try:
        # 1. Verify target model availability state
        models = getattr(request.app.state, "models", None)
        if not models or "whisper" not in models:
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content=fail("AI models not initialized into context state.")
            )

        # 2. Extract and check disk write capability using configured storage parameters
        scratch_dir = getattr(settings, "MEDIA_SCRATCH_DIR", "/tmp")
        
        def _check_disk_access():
            return os.access(scratch_dir, os.W_OK)
            
        is_writable = await anyio.to_thread.run_sync(_check_disk_access)
        if not is_writable:
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content=fail(f"Target scratch persistence storage path is not writable: '{scratch_dir}'")
            )

        # 3. Offload memory calculations to a background thread to prevent event loop delay
        def _get_memory_metrics():
            return psutil.virtual_memory()

        mem = await anyio.to_thread.run_sync(_get_memory_metrics)
        if mem.percent > 92.0:
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content=fail(f"Host memory ceiling saturation risk: {mem.percent}%")
            )

        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content=ok({
                "status": "ready",
                "memory_usage_percent": round(mem.percent, 1)
            })
        )

    except Exception as exc:
        logger.error(f"Readiness evaluations dropped out: {str(exc)}")
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=fail("Readiness context tracking failure checking internal status.")
        )


# ---------------------------------------------------------
# DEEP SYSTEM HEALTH (FULL DIAGNOSTICS)
# ---------------------------------------------------------
@router.get("/deep", status_code=status.HTTP_200_OK)
async def deep_health(request: Request):
    """
    Asynchronously aggregates system diagnostics for monitoring layers like Prometheus or Grafana.
    """
    try:
        models = getattr(request.app.state, "models", {})

        # Compute resource consumption safely inside worker threads
        def _collect_hardware_stats():
            process = psutil.Process(os.getpid())
            return {
                "cpu_percent": psutil.cpu_percent(interval=None),  # Non-blocking check mode (interval=None)
                "memory_percent": psutil.virtual_memory().percent,
                "process_memory_mb": process.memory_info().rss / 1024.0 / 1024.0,
                "disk_usage_percent": psutil.disk_usage(getattr(settings, "MEDIA_SCRATCH_DIR", "/")).percent,
            }

        stats = await anyio.to_thread.run_sync(_collect_hardware_stats)

        health_report = {
            "status": "healthy",
            "cpu_percent": round(stats["cpu_percent"], 1),
            "memory_percent": round(stats["memory_percent"], 1),
            "process_memory_mb": round(stats["process_memory_mb"], 2),
            "disk_usage_percent": round(stats["disk_usage_percent"], 1),
            "ai_models_loaded": {
                "whisper": "whisper" in models
            },
            "server_uptime_seconds": round(time.time() - APP_START_TIME, 1),
            "timestamp": time.time()
        }

        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content=ok(health_report)
        )

    except Exception as exc:
        logger.error(f"Deep system engine validation failure: {str(exc)}")
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=fail("Deep diagnostic tracking generation drops.")
        )


# ---------------------------------------------------------
# DEPENDENCY HEALTH (EXTERNAL SYSTEMS)
# ---------------------------------------------------------
@router.get("/deps", status_code=status.HTTP_200_OK)
async def dependency_health(
    redis_pool: Any = Depends(get_redis_pool)
):
    """
    Evaluates connection runtimes with downstream network resources.
    """
    results = {
        "redis": "unknown",
        "storage": "ok",
        "gpu_nodes": "not_configured"
    }

    try:
        # Check Redis connection status via the injected dependency pool
        try:
            # Use an async connection wrapper matching the client pool setup
            await redis_pool.ping()
            results["redis"] = "healthy"
        except Exception as redis_exc:
            logger.warning(f"Health dependency evaluation isolated Redis dropping: {str(redis_exc)}")
            results["redis"] = "unreachable"

        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content=ok(results)
        )

    except Exception as exc:
        logger.error(f"Dependency metric loop drop: {str(exc)}")
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=fail("External matrix asset checks aborted.")
        )
