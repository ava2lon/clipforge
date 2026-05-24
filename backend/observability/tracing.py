import logging
from typing import Optional, Dict, Any, Callable
from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware

from opentelemetry import trace
from opentelemetry.trace import SpanKind, Status, StatusCode, Span
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace.export import BatchSpanProcessor, ConsoleSpanExporter

logger = logging.getLogger("clipforge.observability.tracing")

# Global initialization flag
_IS_INITIALIZED = False

# =========================================================
# TRACER INITIALIZATION ENGINE
# =========================================================

def init_tracing(service_name: str = "clipforge-api", otlp_endpoint: Optional[str] = None) -> None:
    """
    Initializes the global OpenTelemetry Tracer Provider with standard W3C propagators.
    Ensures safe fallbacks if the OTLP exporter module is unavailable.
    """
    global _IS_INITIALIZED
    if _IS_INITIALIZED:
        logger.info("OpenTelemetry tracing provider already initialized.")
        return

    resource = Resource.create({
        "service.name": service_name,
        "service.version": "1.0.0",
        "deployment.environment": "production"
    })

    provider = TracerProvider(resource=resource)

    # Fallback debug exporter for development logs
    provider.add_span_processor(BatchSpanProcessor(ConsoleSpanExporter()))

    # Setup the production OTLP collector endpoint if provided
    if otlp_endpoint:
        try:
            from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
            exporter = OTLPSpanExporter(endpoint=otlp_endpoint)
            provider.add_span_processor(BatchSpanProcessor(exporter))
            logger.info(f"OTLP Span Exporter bound to target collector: {otlp_endpoint}")
        except Exception as exc:
            logger.error(f"Failed to bind OTLP Span Exporter backend: {str(exc)}")

    trace.set_tracer_provider(provider)
    _IS_INITIALIZED = True


def get_tracer(name: str = "clipforge") -> trace.Tracer:
    return trace.get_tracer(name)


# =========================================================
# HARDENED CONTEXT-AWARE SPAN MANAGER
# =========================================================

class TraceSpan:
    """
    Context manager for accurate, nested OpenTelemetry span lifecycle management.
    Automatically hooks into the active execution context without manual tracking tokens.
    """
    def __init__(
        self,
        name: str,
        kind: SpanKind = SpanKind.INTERNAL,
        attributes: Optional[Dict[str, Any]] = None,
    ) -> None:
        self.name = name
        self.kind = kind
        self.attributes = attributes or {}
        self.tracer = get_tracer()
        self._context_manager = None
        self.span: Optional[Span] = None

    def __enter__(self) -> Span:
        # CRITICAL FIX: Use start_as_current_span to accurately manage parent/child trace scoping
        self._context_manager = self.tracer.start_as_current_span(
            self.name,
            kind=self.kind,
            attributes=self.attributes
        )
        self.span = self._context_manager.__enter__()
        return self.span

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        if self._context_manager:
            if exc_val and self.span:
                # Log exceptions automatically with compliant OpenTelemetry statuses
                self.span.record_exception(exc_val)
                self.span.set_status(Status(StatusCode.ERROR, description=str(exc_val)))
            self._context_manager.__exit__(exc_type, exc_val, exc_tb)


# =========================================================
# W3C-COMPLIANT ASYNC MIDDLEWARE INTERCEPTOR
# =========================================================

async def tracing_middleware(request: Request, call_next: Callable) -> Response:
    """
    Asynchronous tracing middleware function.
    CRITICAL FIX: Replaces BaseHTTPMiddleware to prevent event loop stalls 
    and handles trace propagation via standard W3C text maps.
    """
    tracer = get_tracer()
    
    # Extract upstream context headers using the standard W3C text map format
    # This automatically processes standard 'traceparent' headers from ingress gateways or webhooks
    extracted_context = TraceContextTextMapPropagator().extract(carrier=request.headers)

    # Sanitize high-cardinality endpoint names for trace aggregation
    endpoint_route = "unknown"
    if "route" in request.scope and request.scope["route"] is not None:
        endpoint_route = request.scope["route"].path
    else:
        endpoint_route = request.url.path

    span_name = f"HTTP {request.method} {endpoint_route}"

    # Execute request within the active tracing context
    with tracer.start_as_current_span(
        span_name,
        context=extracted_context,
        kind=SpanKind.SERVER
    ) as span:
        
        # Apply standard semantic conventions for HTTP tracking
        span.set_attribute("http.method", request.method)
        span.set_attribute("http.target", request.url.path)
        span.set_attribute("http.route", endpoint_route)
        if request.client:
            span.set_attribute("http.client_ip", request.client.host)

        try:
            response: Response = await call_next(request)
            span.set_attribute("http.status_code", response.status_code)
            
            if response.status_code >= 400:
                span.set_status(Status(StatusCode.ERROR))
                
            # Inject the current trace back into the response headers for clients and debug logs
            current_context = trace.set_span_in_context(span)
            TraceContextTextMapPropagator().inject(carrier=response.headers, context=current_context)
            
            return response
            
        except Exception as exc:
            span.record_exception(exc)
            span.set_status(Status(StatusCode.ERROR, description=str(exc)))
            raise


# =========================================================
# ASYNC WORKER TRANSIT PROPAGATORS (W3C COMPLIANT)
# =========================================================

def inject_trace_headers(carrier: Dict[str, str]) -> Dict[str, str]:
    """
    Injects the active span context into an outgoing payload carrier (such as a dictionary 
    destined for a Redis queue or an external n8n webhook notification).
    """
    # CRITICAL FIX: Inject compliant W3C metadata into the carrier map
    TraceContextTextMapPropagator().inject(carrier=carrier)
    return carrier


def extract_trace_context_to_carrier(carrier: Dict[str, str]) -> Any:
    """
    Extracts W3C context headers from an incoming payload carrier (such as a dequeued task), 
    enabling continuous distributed trace tracking within background workers.
    """
    # CRITICAL FIX: Extract using standard W3C context maps instead of custom header parsers
    return TraceContextTextMapPropagator().extract(carrier=carrier)


# =========================================================
# AUTOMATED JOB PIPELINE AGGREGATORS
# =========================================================

def trace_job_event(job_id: str, event_name: str, status_code: StatusCode = StatusCode.UNSET, error: Optional[Exception] = None) -> None:
    """
    Unified telemetry logger for background job tracking events.
    """
    tracer = get_tracer()
    with tracer.start_as_current_span(f"job.{event_name}", kind=SpanKind.CONSUMER) as span:
        span.set_attribute("job.id", job_id)
        if error:
            span.record_exception(error)
            span.set_status(Status(status_code, description=str(error)))
        elif status_code != StatusCode.UNSET:
            span.set_status(Status(status_code))


def trace_job_start(job_id: str) -> None:
    trace_job_event(job_id, "start")


def trace_job_complete(job_id: str) -> None:
    trace_job_event(job_id, "complete")


def trace_job_failure(job_id: str, error: Exception) -> None:
    trace_job_event(job_id, "failed", status_code=StatusCode.ERROR, error=error)
