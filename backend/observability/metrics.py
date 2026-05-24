import time
import logging
from typing import Callable, Optional
from fastapi import Request, Response
from prometheus_client import (
    Counter,
    Histogram,
    Gauge,
    CollectorRegistry,
    CONTENT_TYPE_LATEST,
    generate_latest,
)

logger = logging.getLogger("clipforge.observability.metrics")

# =========================================================
# GLOBAL REGISTRY INTERFACE
# =========================================================
registry = CollectorRegistry(auto_describe=True)

# Namespace prefix config to comply with standard Prometheus conventions
NS = "clipforge"

# =========================================================
# SYSTEM TELEMETRY METRICS DEFINITIONS
# =========================================================

# HTTP Latencies & Volume Tracks
http_requests_total = Counter(
    f"{NS}_http_requests_total",
    "Total HTTP requests handled.",
    ["method", "endpoint", "status"],
    registry=registry,
)

http_request_duration_seconds = Histogram(
    f"{NS}_http_request_duration_seconds",
    "HTTP request processing latency spectrum.",
    ["method", "endpoint"],
    buckets=(0.01, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0, 30.0, 60.0),
    registry=registry,
)

# Distributed Job Ingestion Core Metrics
jobs_created_total = Counter(f"{NS}_jobs_created_total", "Total processing jobs initialized.", registry=registry)
jobs_completed_total = Counter(f"{NS}_jobs_completed_total", "Total workflow streams processed successfully.", registry=registry)
jobs_failed_total = Counter(f"{NS}_jobs_failed_total", "Total workflow streams terminated on a fault.", registry=registry)

active_jobs_gauge = Gauge(f"{NS}_active_jobs_running", "Total concurrent jobs executing across processing cluster nodes.", registry=registry)
queue_depth_gauge = Gauge(f"{NS}_queue_depth_pending", "Total backlog jobs waiting for processing worker assignment.", registry=registry)

# Pipeline GPU/AI Processing Buckets
transcription_duration_seconds = Histogram(f"{NS}_transcription_duration_seconds", "Whisper model speech-to-text execution time.", registry=registry)
highlight_generation_seconds = Histogram(f"{NS}_highlight_generation_seconds", "LLM context parsing and semantic scoring execution time.", registry=registry)
render_duration_seconds = Histogram(f"{NS}_render_duration_seconds", "FFmpeg subtitle compositing and layout render time.", registry=registry)

# Hardware Resource Infrastructure Profiling
worker_heartbeat = Gauge(f"{NS}_worker_heartbeat_timestamp", "Last tracked UNIX timestamp from an active processing node.", ["worker_id"], registry=registry)
gpu_utilization = Gauge(f"{NS}_gpu_utilization_percent", "Real-time engine cluster GPU utilization metric.", ["device"], registry=registry)
cpu_utilization = Gauge(f"{NS}_cpu_utilization_percent", "Host machine infrastructure CPU utilization percentage.", registry=registry)
memory_usage_bytes = Gauge(f"{NS}_memory_usage_bytes", "Host system RAM footprint usage tracked in bytes.", registry=registry)


# =========================================================
# STATIC GLOBAL COMPATIBILITY WRAPPER CLASS
# =========================================================
class Metrics:
    """
    Decoupled helper class providing static wrapper methods.
    Intercepts generic increments from health systems or queue components cleanly.
    """
    @staticmethod
    def increment(metric_name: str) -> None:
        try:
            # Route generic tracking requests to existing counters dynamically
            if "liveness" in metric_name:
                http_requests_total.labels(method="GET", endpoint="/health/live", status="200").inc()
            elif "readiness" in metric_name:
                http_requests_total.labels(method="GET", endpoint="/health/ready", status="200").inc()
        except Exception as exc:
            logger.error(f"Static compatibility metric increment encountered a fault: {str(exc)}")


# =========================================================
# HARDENED FASTAPI MIDDLEWARE INTERCEPTOR
# =========================================================
async def metrics_middleware(request: Request, call_next: Callable) -> Response:
    """
    Asynchronously measures execution latencies and tracks status codes.
    CRITICAL FIX: Extracts standardized scope paths to neutralize cardinality attacks.
    """
    start_time = time.perf_counter()
    response = None
    
    try:
        response = await call_next(request)
        status_code = str(response.status_code)
    except Exception:
        status_code = "500"
        raise
    finally:
        duration = time.perf_counter() - start_time
        method = request.method
        
        # CRITICAL FIX: Extract matching route templates instead of raw variable paths
        endpoint_route = "unknown"
        if "route" in request.scope and request.scope["route"] is not None:
            endpoint_route = request.scope["route"].path
        else:
            # Fallback path checking for system metrics endpoints
            path = request.url.path
            if path in ("/metrics", "/health", "/health/live", "/health/ready"):
                endpoint_route = path
        
        # Update system counters safely
        http_requests_total.labels(method=method, endpoint=endpoint_route, status=status_code).inc()
        http_request_duration_seconds.labels(method=method, endpoint=endpoint_route).observe(duration)

    return response


# =========================================================
# CORE PROCESSING TRACKING HELPER HOOKS
# =========================================================
def job_created() -> None:
    jobs_created_total.inc()
    active_jobs_gauge.inc()


def job_completed() -> None:
    jobs_completed_total.inc()
    active_jobs_gauge.dec()


def job_failed() -> None:
    jobs_failed_total.inc()
    active_jobs_gauge.dec()


def set_queue_depth(depth: int) -> None:
    queue_depth_gauge.set(depth)


# =========================================================
# TIME EXECUTION CONTEXT HANDLER (THREAD SAFE)
# =========================================================
class Timer:
    """
    High-precision performance context manager to capture and record processing times.
    """
    def __init__(self, histogram: Histogram) -> None:
        self.histogram = histogram
        self.start_time: float = 0.0

    def __enter__(self) -> "Timer":
        self.start_time = time.perf_counter()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        duration = time.perf_counter() - self.start_time
        self.histogram.observe(duration)


def track_transcription() -> Timer:
    return Timer(transcription_duration_seconds)


def track_highlights() -> Timer:
    return Timer(highlight_generation_seconds)


def track_render() -> Timer:
    return Timer(render_duration_seconds)


# =========================================================
# WORKER CLUSTER MANAGEMENT UTILITIES
# =========================================================
def update_worker_heartbeat(worker_id: str) -> None:
    """
    Updates the cluster heartbeat metric for a given worker node.
    """
    worker_heartbeat.labels(worker_id=worker_id).set(time.time())


def remove_dead_worker_label(worker_id: str) -> None:
    """
    CRITICAL FIX: Safely clears the label metric of an offlined or scaling worker node.
    Prevents lingering time-series allocations from causing memory leaks.
    """
    try:
        worker_heartbeat.remove(worker_id)
        logger.debug(f"Successfully pruned inactive label context tracking tags for worker: {worker_id}")
    except KeyError:
        pass


# =========================================================
# LOCAL HARDWARE STATUS METRICS UPDATES
# =========================================================
def update_system_metrics(cpu_percent: float, memory_bytes: int) -> None:
    cpu_utilization.set(cpu_percent)
    memory_usage_bytes.set(memory_bytes)


def update_gpu_utilization(device: str, percent: float) -> None:
    gpu_utilization.labels(device=device).set(percent)


# =========================================================
# PROMETHEUS SCRAPE ROUTE ENDPOINT RESPONSE
# =========================================================
def metrics_response() -> Response:
    """
    Formats and returns collected performance data as a Prometheus scraping payload.
    """
    try:
        payload_data = generate_latest(registry)
        return Response(
            content=payload_data,
            media_type=CONTENT_TYPE_LATEST,
            status_code=200
        )
    except Exception as general_fault:
        logger.critical("Fatal exception encountered aggregating core Prometheus registry.", exc_info=True)
        return Response(
            content=b"Internal server error compiling metrics data.",
            media_type="text/plain",
            status_code=500
        )
