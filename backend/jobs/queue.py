from __future__ import annotations

import time
import threading

from queue import Queue, Empty
from typing import Any, Dict, Optional, List

from core.state import AppState
from core.logger import get_logger


logger = get_logger("clipforge.queue")


# =========================================================
# MEMORY QUEUE BACKEND
# =========================================================

class MemoryQueue:
    """
    Enterprise-safe in-memory queue backend.
    Suitable for:
    - HuggingFace Spaces
    - Single-node deployments
    - Development environments
    Upgrade path:
    - Redis
    - RabbitMQ
    - Kafka
    """

    def __init__(self):

        self._queue: Queue = Queue()

        self._lock = threading.Lock()

        self._size: int = 0

    # =====================================================
    # PUSH JOB
    # =====================================================

    def push(self, job: Dict[str, Any]) -> None:

        with self._lock:

            self._queue.put(job)

            self._size += 1

    # =====================================================
    # POP JOB
    # =====================================================

    def pop(
        self,
        timeout: int = 5,
    ) -> Optional[Dict[str, Any]]:

        try:

            job = self._queue.get(timeout=timeout)

            with self._lock:
                self._size -= 1

            return job

        except Empty:
            return None

    # =====================================================
    # SIZE
    # =====================================================

    def size(self) -> int:

        return self._size

    # =====================================================
    # EMPTY CHECK
    # =====================================================

    def is_empty(self) -> bool:

        return self._size == 0


# =========================================================
# GLOBAL QUEUE INSTANCE
# =========================================================

_queue_instance: Optional[MemoryQueue] = None


# =========================================================
# INITIALIZATION
# =========================================================

def init_queue() -> MemoryQueue:
    """
    Initializes queue backend.
    Called during application startup.
    """

    global _queue_instance

    if _queue_instance is not None:

        logger.info("Queue already initialized")

        return _queue_instance

    logger.info("Initializing MemoryQueue backend")

    _queue_instance = MemoryQueue()

    AppState.set_queue(_queue_instance)

    logger.info("Queue initialized successfully")

    return _queue_instance


# =========================================================
# ACCESSOR
# =========================================================

def get_queue() -> MemoryQueue:
    """
    Returns active queue backend.
    """

    if _queue_instance is None:
        raise RuntimeError(
            "Queue not initialized. Call init_queue() first."
        )

    return _queue_instance


# =========================================================
# ENQUEUE
# =========================================================

def enqueue_job(
    job_id: str,
    payload: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Pushes job into queue.
    """

    queue = get_queue()

    job = {
        "job_id": job_id,
        "payload": payload,
        "status": "queued",
        "created_at": time.time(),
    }

    queue.push(job)

    logger.info(
        "Job enqueued",
        extra={
            "job_id": job_id,
        },
    )

    return job


# =========================================================
# DEQUEUE
# =========================================================

def dequeue_job(
    timeout: int = 5,
) -> Optional[Dict[str, Any]]:
    """
    Fetches next job from queue.
    """

    queue = get_queue()

    job = queue.pop(timeout=timeout)

    if job:

        logger.info(
            "Job dequeued",
            extra={
                "job_id": job["job_id"],
            },
        )

    return job


# =========================================================
# QUEUE METRICS
# =========================================================

def queue_size() -> int:
    """
    Returns queue depth.
    """

    return get_queue().size()


def queue_empty() -> bool:
    """
    Returns queue empty state.
    """

    return get_queue().is_empty()


# =========================================================
# JOB REGISTRY HELPERS
# =========================================================

def register_job(
    job_id: str,
    payload: Dict[str, Any],
) -> None:
    """
    Registers job into AppState.
    """

    AppState.create_job(
        job_id,
        {
            "job_id": job_id,
            "status": "queued",
            "payload": payload,
            "created_at": time.time(),
        },
    )


def update_job_status(
    job_id: str,
    status: str,
    updates: Optional[Dict[str, Any]] = None,
) -> None:
    """
    Updates job state safely.
    """

    data = {
        "status": status,
        "updated_at": time.time(),
    }

    if updates:
        data.update(updates)

    AppState.update_job(job_id, data)


def get_job(
    job_id: str,
) -> Optional[Dict[str, Any]]:
    """
    Returns job metadata.
    """

    return AppState.get_job(job_id)


def list_jobs() -> List[Dict[str, Any]]:
    """
    Returns all active jobs.
    """

    return list(AppState.list_jobs().values())
