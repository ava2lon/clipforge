import time
import logging
from typing import Dict, Any, Optional, List, Callable
from collections import deque
from contextlib import contextmanager
from functools import wraps

from backend.core.exceptions import PipelineError

logger = logging.getLogger("clipforge.utils.timers")

# =========================================================
# MONOTONIC HIGH-RESOLUTION STOPWATCH
# =========================================================
class Timer:
    """
    Thread-safe high-resolution execution stopwatch.
    Uses monotonic tracking references to insulate metrics against clock drifts.
    """
    def __init__(self) -> None:
        self._start_time: Optional[float] = None
        self._end_time: Optional[float] = None
        self.elapsed: Optional[float] = None

    def start(self) -> None:
        self._start_time = time.perf_counter()
        self._end_time = None
        self.elapsed = None

    def stop(self) -> float:
        if self._start_time is None:
            raise PipelineError("Timer stop called before initialization.", stage="profiling")
        self._end_time = time.perf_counter()
        self.elapsed = self._end_time - self._start_time
        return self.elapsed


# =========================================================
# SCOPED ENVIRONMENT PERFORMANCE MEASUREMENT
# =========================================================
@contextmanager
def time_block(label: str):
    """
    Context manager tracking metrics for granular blocks of code.
    Insulated against exceptions to guarantee log captures.
    """
    # Grab low-overhead monotonic reference anchors
    start_anchor = time.perf_counter()
    meta = {
        "label": str(label),
        "start": start_anchor,
        "end": None,
        "elapsed": None
    }
    try:
        yield meta
    finally:
        end_anchor = time.perf_counter()
        meta["end"] = end_anchor
        meta["elapsed"] = end_anchor - start_anchor
        logger.debug(f"Profile Block [{label}]: {meta['elapsed']:.4f}s elapsed.")


# =========================================================
# METADATA-SAFE DECORATOR ENGINE
# =========================================================
def timed(fn: Callable[..., Any]) -> Callable[..., Any]:
    """
    Decorator for tracking function runtimes.
    Preserves original function signatures and logs metrics to a dedicated channel.
    """
    @wraps(fn)
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        start_anchor = time.perf_counter()
        try:
            return fn(*args, **kwargs)
        finally:
            elapsed = time.perf_counter() - start_anchor
            # Logs performance metrics out-of-band to keep return channels clean
            logger.info(f"Execution Profile [Function: {fn.__module__}.{fn.__name__}]: {elapsed:.4f}s")
    return wrapper


# =========================================================
# MULTI-STAGE CONCURRENT PIPELINE INSTRUMENTATION
# =========================================================
class PipelineTimer:
    """
    Tracks state machine benchmarks across multi-stage video pipelines.
    Designed for: ingestion -> audio -> extraction -> render -> encoding
    """
    def __init__(self) -> None:
        self._timeline: Dict[str, float] = {}
        self._start_marker = time.perf_counter()

    def start_stage(self, stage: str) -> None:
        self._timeline[f"{stage}_start"] = time.perf_counter()

    def end_stage(self, stage: str) -> float:
        start_key = f"{stage}_start"
        if start_key not in self._timeline:
            raise PipelineError(f"Pipeline mapping validation mismatch: stage '{stage}' was not initialized.", stage="profiling")
        
        duration = time.perf_counter() - self._timeline[start_key]
        self._timeline[stage] = duration
        self._timeline[f"{stage}_end"] = time.perf_counter()
        return duration

    def total_time(self) -> float:
        return time.perf_counter() - self._start_marker

    def summary(self) -> Dict[str, Any]:
        """
        Returns a clean tracking summary of current processing layers.
        """
        return {
            "total_time": round(self.total_time(), 4),
            "stages": {
                k: round(v, 4) for k, v in self._timeline.items()
                if not k.endswith("_start") and not k.endswith("_end")
            }
        }


# =========================================================
# MEMORY-BOUNDED LOGGING LATENCY TRACKER
# =========================================================
class LatencyTracker:
    """
    Memory-bounded performance monitor tracking cluster execution times.
    Uses a double-ended queue (deque) to prevent memory leaks during long runs.
    """
    def __init__(self, max_records: int = 10_000) -> None:
        # Fixed-size queue automatically drops old records when new ones are appended
        self.records: deque = deque(maxlen=max_records)

    def record(self, job_id: str, stage: str, duration: float) -> None:
        self.records.append({
            "job_id": str(job_id),
            "stage": str(stage),
            "duration": float(duration),
            "timestamp": time.time()  # Wall-clock is acceptable for long-term audit logs
        })

    def average_latency(self, stage: Optional[str] = None) -> float:
        # Read thread-safe snapshots from the internal tracker
        current_snapshots = list(self.records)
        
        if stage:
            current_snapshots = [r for r in current_snapshots if r["stage"] == stage]

        if not current_snapshots:
            return 0.0

        return sum(r["duration"] for r in current_snapshots) / len(current_snapshots)

    def summary(self) -> Dict[str, Any]:
        current_snapshots = list(self.records)
        total = len(current_snapshots)
        
        avg = sum(r["duration"] for r in current_snapshots) / total if total > 0 else 0.0
        
        return {
            "total_records": total,
            "max_capacity": self.records.maxlen,
            "average_latency_seconds": round(avg, 4)
        }


# =========================================================
# INLINE EXECUTION PROFILER UTILITY
# =========================================================
def measure_execution(func: Callable[..., Any], *args: Any, **kwargs: Any) -> Dict[str, Any]:
    """
    Runs a target function inline and returns execution timing metadata alongside the output.
    """
    start_anchor = time.perf_counter()
    result = func(*args, **kwargs)
    elapsed = time.perf_counter() - start_anchor
    
    return {
        "result": result,
        "execution_time_seconds": round(elapsed, 4)
    }
