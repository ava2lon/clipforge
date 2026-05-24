import time
from typing import Dict, Any, Optional
from contextlib import contextmanager


# ---------------------------------------------------------
# BASIC TIMER UTILITY
# ---------------------------------------------------------
class Timer:
    """
    Lightweight execution timer for function-level profiling.
    """

    def __init__(self):
        self.start_time = None
        self.end_time = None
        self.elapsed = None

    def start(self) -> None:
        self.start_time = time.time()

    def stop(self) -> float:
        self.end_time = time.time()
        self.elapsed = self.end_time - self.start_time
        return self.elapsed


# ---------------------------------------------------------
# CONTEXT MANAGER TIMER (RECOMMENDED)
# ---------------------------------------------------------
@contextmanager
def time_block(label: str):
    """
    Measures execution time of a code block.
    Usage:
        with time_block("transcription"):
            ...
    """

    start = time.time()
    meta = {
        "label": label,
        "start": start
    }

    try:
        yield meta

    finally:
        meta["end"] = time.time()
        meta["elapsed"] = meta["end"] - start


# ---------------------------------------------------------
# FUNCTION DECORATOR TIMER
# ---------------------------------------------------------
def timed(fn):
    """
    Decorator for automatic function execution timing.
    """

    def wrapper(*args, **kwargs):
        start = time.time()

        result = fn(*args, **kwargs)

        end = time.time()

        return {
            "result": result,
            "execution_time": end - start
        }

    return wrapper


# ---------------------------------------------------------
# PIPELINE STAGE TIMER (SaaS CORE INSTRUMENTATION)
# ---------------------------------------------------------
class PipelineTimer:
    """
    Tracks multi-stage AI pipeline execution timing.
    Used for:
        ingestion → audio → AI → render → encode
    """

    def __init__(self):
        self.stages: Dict[str, float] = {}
        self.start_time = time.time()

    def start_stage(self, stage: str) -> None:
        self.stages[f"{stage}_start"] = time.time()

    def end_stage(self, stage: str) -> float:
        start_key = f"{stage}_start"

        if start_key not in self.stages:
            raise ValueError(f"Stage {stage} was not started")

        duration = time.time() - self.stages[start_key]

        self.stages[stage] = duration
        self.stages[f"{stage}_end"] = time.time()

        return duration

    def total_time(self) -> float:
        return time.time() - self.start_time

    def summary(self) -> Dict[str, Any]:
        """
        Returns structured timing breakdown.
        """

        return {
            "total_time": self.total_time(),
            "stages": {
                k: v for k, v in self.stages.items()
                if not k.endswith("_start") and not k.endswith("_end")
            }
        }


# ---------------------------------------------------------
# LATENCY TRACKER (WORKER PERFORMANCE MONITOR)
# ---------------------------------------------------------
class LatencyTracker:
    """
    Tracks worker execution latency across jobs.
    """

    def __init__(self):
        self.records = []

    def record(self, job_id: str, stage: str, duration: float) -> None:
        self.records.append({
            "job_id": job_id,
            "stage": stage,
            "duration": duration,
            "timestamp": time.time()
        })

    def average_latency(self, stage: Optional[str] = None) -> float:
        filtered = self.records

        if stage:
            filtered = [r for r in filtered if r["stage"] == stage]

        if not filtered:
            return 0.0

        return sum(r["duration"] for r in filtered) / len(filtered)

    def summary(self) -> Dict[str, Any]:
        return {
            "total_records": len(self.records),
            "average_latency": self.average_latency()
        }


# ---------------------------------------------------------
# SIMPLE EXECUTION TIMER (INLINE UTILITY)
# ---------------------------------------------------------
def measure_execution(func, *args, **kwargs) -> Dict[str, Any]:
    """
    Executes function and returns timing metadata.
    """

    start = time.time()

    result = func(*args, **kwargs)

    end = time.time()

    return {
        "result": result,
        "execution_time": end - start
    }
