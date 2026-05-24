import uuid
import time
import contextvars
from typing import Optional, Dict, Any

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware

from opentelemetry import trace
from opentelemetry.trace import SpanKind, Status, StatusCode
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace.export import (
    BatchSpanProcessor,
    ConsoleSpanExporter,
)

# OTLP exporter optional (safe fallback)
try:
    from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
    OTLP_AVAILABLE = True
except Exception:
    OTLP_AVAILABLE = False


# =========================================================
# TRACE CONTEXT STORAGE
# =========================================================

trace_id_ctx: contextvars.ContextVar[str] = contextvars.ContextVar(
    "trace_id",
    default=None,
)

span_ctx: contextvars.ContextVar = contextvars.ContextVar(
    "active_span",
    default=None,
)


# =========================================================
# TRACER INITIALIZATION
# =========================================================

def init_tracing(
    service_name: str = "clipforge-api",
    otlp_endpoint: Optional[str] = None,
):
    """
    Initialize OpenTelemetry tracing provider.
    """

    resource = Resource.create(
        {
            "service.name": service_name,
            "service.version": "1.0.0",
        }
    )

    provider = TracerProvider(resource=resource)

    # Always include console exporter (debug safe)
    provider.add_span_processor(
        BatchSpanProcessor(ConsoleSpanExporter())
    )

    # Optional OTLP exporter
    if otlp_endpoint and OTLP_AVAILABLE:
        exporter = OTLPSpanExporter(endpoint=otlp_endpoint)
        provider.add_span_processor(BatchSpanProcessor(exporter))

    trace.set_tracer_provider(provider)


def get_tracer(name: str = "clipforge"):
    return trace.get_tracer(name)


# =========================================================
# TRACE UTILITIES
# =========================================================

def new_trace_id() -> str:
    return uuid.uuid4().hex


def set_trace_id(trace_id: str):
    trace_id_ctx.set(trace_id)


def get_trace_id() -> Optional[str]:
    return trace_id_ctx.get()


# =========================================================
# SPAN MANAGEMENT
# =========================================================

class TraceSpan:
    """
    Context manager for spans.
    """

    def __init__(
        self,
        name: str,
        kind: SpanKind = SpanKind.INTERNAL,
        attributes: Optional[Dict[str, Any]] = None,
    ):
        self.name = name
        self.kind = kind
        self.attributes = attributes or {}
        self.tracer = get_tracer()

    def __enter__(self):
        self.span = self.tracer.start_span(
            self.name,
            kind=self.kind,
        )

        for k, v in self.attributes.items():
            self.span.set_attribute(k, v)

        self.token = span_ctx.set(self.span)
        self.start = time.time()

        return self.span

    def __exit__(self, exc_type, exc_val, exc_tb):

        duration_ms = (time.time() - self.start) * 1000
        self.span.set_attribute("duration_ms", duration_ms)

        if exc_val:
            self.span.record_exception(exc_val)
            self.span.set_status(Status(StatusCode.ERROR))

        self.span.end()
        span_ctx.reset(self.token)


# =========================================================
# FASTAPI TRACE MIDDLEWARE
# =========================================================

class TracingMiddleware(BaseHTTPMiddleware):
    """
    Injects distributed tracing into FastAPI.
    """

    async def dispatch(self, request: Request, call_next):

        incoming_trace = request.headers.get("x-trace-id")

        if not incoming_trace:
            incoming_trace = new_trace_id()

        set_trace_id(incoming_trace)

        tracer = get_tracer()

        with tracer.start_as_current_span(
            f"HTTP {request.method} {request.url.path}",
            kind=SpanKind.SERVER,
        ) as span:

            span.set_attribute("trace_id", incoming_trace)
            span.set_attribute("http.method", request.method)
            span.set_attribute("http.path", request.url.path)
            span.set_attribute("http.client_ip", request.client.host)

            response = await call_next(request)

            span.set_attribute("http.status_code", response.status_code)

            response.headers["x-trace-id"] = incoming_trace

            return response


# =========================================================
# JOB TRACING HELPERS
# =========================================================

def trace_job_start(job_id: str):
    span = get_tracer().start_span(
        "job.start",
        kind=SpanKind.CONSUMER,
    )
    span.set_attribute("job.id", job_id)
    span.end()


def trace_job_complete(job_id: str):
    span = get_tracer().start_span(
        "job.complete",
        kind=SpanKind.CONSUMER,
    )
    span.set_attribute("job.id", job_id)
    span.end()


def trace_job_failure(job_id: str, error: Exception):
    span = get_tracer().start_span(
        "job.failed",
        kind=SpanKind.CONSUMER,
    )
    span.set_attribute("job.id", job_id)
    span.record_exception(error)
    span.set_status(Status(StatusCode.ERROR))
    span.end()


# =========================================================
# WORKER TRACE PROPAGATION
# =========================================================

def inject_trace_headers(headers: Dict[str, str]) -> Dict[str, str]:
    """
    Inject trace ID into outgoing calls.
    """

    trace_id = get_trace_id()

    if trace_id:
        headers["x-trace-id"] = trace_id

    return headers


def extract_trace_headers(headers: Dict[str, str]):
    """
    Restore trace context from queue/webhook.
    """

    trace_id = headers.get("x-trace-id")

    if trace_id:
        set_trace_id(trace_id)
