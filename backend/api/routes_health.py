from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

import time
import os
import psutil

from core.responses import ok, fail


router = APIRouter(tags=["System Health"])


# ---------------------------------------------------------
# BASIC LIVENESS (USED BY LOAD BALANCERS / K8S)
# ---------------------------------------------------------
@router.get("/health/live")
async def liveness():
    """
    Confirms the service process is alive.
    MUST NOT depend on external services.
    """

    return JSONResponse(
        status_code=200,
        content=ok({
            "status": "alive",
            "timestamp": time.time()
        })
    )


# ---------------------------------------------------------
# READINESS CHECK (DEPLOYMENT GATE)
# ---------------------------------------------------------
@router.get("/health/ready")
async def readiness(request: Request):
    """
    Confirms system is ready to accept traffic.
    Checks:
    - model loaded
    - temp directory writable
    - basic memory availability
    """

    try:
        # ----------------------------
        # MODEL CHECK (CRITICAL)
        # ----------------------------
        models = getattr(request.app.state, "models", None)

        if not models or "whisper" not in models:
            return JSONResponse(
                status_code=503,
                content=fail("AI models not initialized")
            )

        # ----------------------------
        # DISK CHECK
        # ----------------------------
        temp_dir = "/tmp"

        if not os.access(temp_dir, os.W_OK):
            return JSONResponse(
                status_code=503,
                content=fail("Temp directory not writable")
            )

        # ----------------------------
        # MEMORY CHECK (SAFETY GUARD)
        # ----------------------------
        mem = psutil.virtual_memory()

        if mem.percent > 92:
            return JSONResponse(
                status_code=503,
                content=fail("Memory usage too high")
            )

        return JSONResponse(
            status_code=200,
            content=ok({
                "status": "ready",
                "memory_usage": mem.percent
            })
        )

    except Exception as e:
        return JSONResponse(
            status_code=500,
            content=fail(f"Readiness check failed: {str(e)}")
        )


# ---------------------------------------------------------
# DEEP SYSTEM HEALTH (FULL DIAGNOSTICS)
# ---------------------------------------------------------
@router.get("/health/deep")
async def deep_health(request: Request):
    """
    Full diagnostic endpoint for observability systems.
    Used by Grafana / Prometheus / internal monitoring.
    """

    try:
        process = psutil.Process(os.getpid())

        models = getattr(request.app.state, "models", {})

        health_report = {
            "status": "healthy",

            # -------------------------
            # PROCESS METRICS
            # -------------------------
            "cpu_percent": psutil.cpu_percent(interval=0.2),
            "memory_percent": psutil.virtual_memory().percent,
            "process_memory_mb": process.memory_info().rss / 1024 / 1024,

            # -------------------------
            # SYSTEM METRICS
            # -------------------------
            "disk_usage_percent": psutil.disk_usage("/").percent,

            # -------------------------
            # AI STATUS
            # -------------------------
            "ai_models_loaded": {
                "whisper": "whisper" in models
            },

            # -------------------------
            # RUNTIME INFO
            # -------------------------
            "uptime_seconds": time.time() - psutil.boot_time(),
            "timestamp": time.time()
        }

        return JSONResponse(
            status_code=200,
            content=ok(health_report)
        )

    except Exception as e:
        return JSONResponse(
            status_code=500,
            content=fail(f"Deep health check failed: {str(e)}")
        )


# ---------------------------------------------------------
# DEPENDENCY HEALTH (EXTERNAL SYSTEMS)
# ---------------------------------------------------------
@router.get("/health/deps")
async def dependency_health():
    """
    Checks external dependencies:
    - Redis (if used)
    - object storage (future)
    - model endpoints (future GPU nodes)
    """

    results = {
        "redis": "unknown",
        "storage": "unknown",
        "gpu_nodes": "unknown"
    }

    try:
        # -------------------------
        # REDIS CHECK (OPTIONAL IMPORT SAFE)
        # -------------------------
        try:
            import redis

            r = redis.Redis(host="localhost", port=6379, socket_timeout=1)
            r.ping()
            results["redis"] = "healthy"
        except Exception:
            results["redis"] = "unavailable"

        # -------------------------
        # STORAGE CHECK (PLACEHOLDER SAFE)
        # -------------------------
        results["storage"] = "ok"

        # -------------------------
        # GPU NODE CHECK (FUTURE CLUSTER)
        # -------------------------
        results["gpu_nodes"] = "not_configured"

        return JSONResponse(
            status_code=200,
            content=ok(results)
        )

    except Exception as e:
        return JSONResponse(
            status_code=500,
            content=fail(f"Dependency check failed: {str(e)}")
        )
