import time
from typing import Callable

from fastapi import Request, Response
from prometheus_client import (
    Counter,
    Histogram,
    Gauge,
    CollectorRegistry,
    CONTENT_TYPE_LATEST,
    generate_latest,
)

# =========================================================
# GLOBAL REGISTRY
# =========================================================

registry = CollectorRegistry(auto_describe=True)

# =========================================================
# HTTP METRICS
# =========================================================

http_requests_total = Counter(
    "http_requests_total",
    "Total HTTP requests",
    ["method", "endpoint", "status"],
    registry=registry,
)

http_request_duration_seconds = Histogram(
    "http_request_duration_seconds",
    "HTTP request latency",
    ["method", "endpoint"],
    registry=registry,
)

# =========================================================
# JOB METRICS
# =========================================================

jobs_created_total = Counter(
    "jobs_created_total",
    "Total clipping jobs created",
    registry=registry,
)

jobs_completed_total = Counter(
    "jobs_completed_total",
    "Total completed jobs",
    registry=registry,
)

jobs_failed_total = Counter(
    "jobs_failed_total",
    "Total failed jobs",
    registry=registry,
)

active_jobs_gauge = Gauge(
    "active_jobs",
    "Currently running jobs",
    registry=registry,
)

queue_depth_gauge = Gauge(
    "queue_depth",
    "Number of jobs waiting in queue",
    registry=registry,
)

# =========================================================
# AI METRICS
# =========================================================

transcription_duration_seconds = Histogram(
    "transcription_duration_seconds",
    "Whisper transcription runtime",
    registry=registry,
)

highlight_generation_seconds = Histogram(
    "highlight_generation_seconds",
    "Highlight detection runtime",
    registry=registry,
)

render_duration_seconds = Histogram(
    "render_duration_seconds",
    "Video rendering runtime",
    registry=registry,
)

# =========================================================
# SYSTEM METRICS
# =========================================================

worker_heartbeat = Gauge(
    "worker_heartbeat_timestamp",
    "Last worker heartbeat timestamp",
    ["worker_id"],
    registry=registry,
)

gpu_utilization = Gauge(
    "gpu_utilization_percent",
    "GPU utilization percentage",
    ["device"],
    registry=registry,
)

cpu_utilization = Gauge(
    "cpu_utilization_percent",
    "CPU utilization percentage",
    registry=registry,
)

memory_usage_bytes = Gauge(
    "memory_usage_bytes",
    "Memory usage in bytes",
    registry=registry,
)

# =========================================================
# FASTAPI MIDDLEWARE
# =========================================================

async def metrics_middleware(request: Request, call_next: Callable):
    """
    Measures request latency + counts.
    """

    start = time.time()

    response: Response = await call_next(request)

    duration = time.time() - start

    path = request.url.path
    method = request.method
    status = str(response.status_code)

    http_requests_total.labels(method, path, status).inc()
    http_request_duration_seconds.labels(method, path).observe(duration)

    return response


# =========================================================
# JOB TRACKING HELPERS
# =========================================================

def job_created():
    jobs_created_total.inc()
    active_jobs_gauge.inc()


def job_completed():
    jobs_completed_total.inc()
    active_jobs_gauge.dec()


def job_failed():
    jobs_failed_total.inc()
    active_jobs_gauge.dec()


def set_queue_depth(depth: int):
    queue_depth_gauge.set(depth)


# =========================================================
# AI TIMERS
# =========================================================

class Timer:
    """
    Context manager for duration tracking.
    """

    def __init__(self, histogram):
        self.histogram = histogram

    def __enter__(self):
        self.start = time.time()

    def __exit__(self, exc_type, exc, tb):
        duration = time.time() - self.start
        self.histogram.observe(duration)


def track_transcription():
    return Timer(transcription_duration_seconds)


def track_highlights():
    return Timer(highlight_generation_seconds)


def track_render():
    return Timer(render_duration_seconds)


# =========================================================
# WORKER HEARTBEAT
# =========================================================

def update_worker_heartbeat(worker_id: str):
    worker_heartbeat.labels(worker_id).set(time.time())


# =========================================================
# SYSTEM RESOURCE REPORTING
# =========================================================

def update_system_metrics(cpu_percent: float, memory_bytes: int):
    cpu_utilization.set(cpu_percent)
    memory_usage_bytes.set(memory_bytes)


def update_gpu_utilization(device: str, percent: float):
    gpu_utilization.labels(device).set(percent)


# =========================================================
# METRICS ENDPOINT
# =========================================================

def metrics_response() -> Response:
    """
    FastAPI endpoint response for /metrics
    """
    data = generate_latest(registry)
    return Response(
        content=data,
        media_type=CONTENT_TYPE_LATEST,
    )
