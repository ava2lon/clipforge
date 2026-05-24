import os
import time
import shutil
import subprocess
from typing import Dict, Any, Callable, Awaitable, List

from fastapi import APIRouter, status
from fastapi.responses import JSONResponse

from core.state import AppState
from core.constants import APP_NAME
from observability.metrics import Metrics
from observability.tracing import TraceSpan


router = APIRouter(tags=["health"])


# =========================================================
# HEALTH CHECK REGISTRY
# =========================================================

HealthCheck = Callable[[], Awaitable[Dict[str, Any]]]

READINESS_CHECKS: List[HealthCheck] = []
LIVENESS_CHECKS: List[HealthCheck] = []


def register_readiness(check: HealthCheck):
    READINESS_CHECKS.append(check)


def register_liveness(check: HealthCheck):
    LIVENESS_CHECKS.append(check)


# =========================================================
# SYSTEM CHECKS
# =========================================================

async def check_ffmpeg() -> Dict[str, Any]:
    with TraceSpan("health.ffmpeg"):
        try:
            result = subprocess.run(
                ["ffmpeg", "-version"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=5,
            )
            return {
                "name": "ffmpeg",
                "status": "ok" if result.returncode == 0 else "fail",
            }
        except Exception as e:
            return {"name": "ffmpeg", "status": "fail", "error": str(e)}


async def check_disk() -> Dict[str, Any]:
    with TraceSpan("health.disk"):
        usage = shutil.disk_usage("/")
        percent = usage.used / usage.total * 100

        status_flag = "ok" if percent < 90 else "warning"

        return {
            "name": "disk",
            "status": status_flag,
            "usage_percent": round(percent, 2),
        }


async def check_models() -> Dict[str, Any]:
    with TraceSpan("health.models"):
        try:
            loaded = AppState.models_loaded()
            return {
                "name": "models",
                "status": "ok" if loaded else "loading",
            }
        except Exception as e:
            return {"name": "models", "status": "fail", "error": str(e)}


async def check_queue() -> Dict[str, Any]:
    with TraceSpan("health.queue"):
        try:
            queue = AppState.get_queue()
            size = queue.size()

            return {
                "name": "queue",
                "status": "ok",
                "pending_jobs": size,
            }
        except Exception as e:
            return {"name": "queue", "status": "fail", "error": str(e)}


async def check_storage() -> Dict[str, Any]:
    with TraceSpan("health.storage"):
        try:
            path = AppState.storage_path()

            writable = os.access(path, os.W_OK)

            return {
                "name": "storage",
                "status": "ok" if writable else "fail",
                "path": path,
            }
        except Exception as e:
            return {"name": "storage", "status": "fail", "error": str(e)}


# =========================================================
# DEFAULT REGISTRATION
# =========================================================

register_liveness(check_disk)
register_liveness(check_ffmpeg)

register_readiness(check_disk)
register_readiness(check_ffmpeg)
register_readiness(check_models)
register_readiness(check_queue)
register_readiness(check_storage)


# =========================================================
# EXECUTOR
# =========================================================

async def run_checks(checks: List[HealthCheck]) -> Dict[str, Any]:
    results = []
    overall = "ok"

    for check in checks:
        result = await check()
        results.append(result)

        if result["status"] == "fail":
            overall = "fail"
        elif result["status"] == "warning" and overall != "fail":
            overall = "warning"

    return {
        "status": overall,
        "checks": results,
        "timestamp": int(time.time()),
    }


# =========================================================
# ROUTES
# =========================================================

@router.get(
    "/health/live",
    summary="Liveness Probe",
)
async def liveness():
    """
    Container is alive.
    Used by:
    - Kubernetes
    - HF Spaces
    - Load balancers
    """

    with TraceSpan("health.liveness"):
        result = await run_checks(LIVENESS_CHECKS)

        Metrics.increment("health_liveness_checks")

        http_code = (
            status.HTTP_200_OK
            if result["status"] != "fail"
            else status.HTTP_503_SERVICE_UNAVAILABLE
        )

        return JSONResponse(result, status_code=http_code)


@router.get(
    "/health/ready",
    summary="Readiness Probe",
)
async def readiness():
    """
    Service ready to accept traffic.
    """

    with TraceSpan("health.readiness"):
        result = await run_checks(READINESS_CHECKS)

        Metrics.increment("health_readiness_checks")

        http_code = (
            status.HTTP_200_OK
            if result["status"] == "ok"
            else status.HTTP_503_SERVICE_UNAVAILABLE
        )

        return JSONResponse(result, status_code=http_code)


@router.get(
    "/health",
    summary="Full Health Status",
)
async def full_health():
    """
    Human-readable combined health endpoint.
    """

    with TraceSpan("health.full"):
        live = await run_checks(LIVENESS_CHECKS)
        ready = await run_checks(READINESS_CHECKS)

        return {
            "service": APP_NAME,
            "liveness": live,
            "readiness": ready,
        }
