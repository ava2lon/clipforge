from __future__ import annotations

from threading import Lock
from typing import Any, Dict, Optional


class AppState:
    """
    Global application runtime registry.
    Stores:
    - AI models
    - queues
    - storage backends
    - active jobs
    - rate limiters
    """

    _lock = Lock()

    _models: Optional[Dict[str, Any]] = None
    _queue: Optional[Any] = None
    _storage: Optional[Any] = None
    _rate_limiter: Optional[Any] = None

    _jobs: Dict[str, Dict[str, Any]] = {}

    _storage_path: str = "/tmp/clipforge"

    # =====================================================
    # MODELS
    # =====================================================

    @classmethod
    def set_models(cls, models: Dict[str, Any]):
        with cls._lock:
            cls._models = models

    @classmethod
    def get_models(cls) -> Optional[Dict[str, Any]]:
        return cls._models

    @classmethod
    def models_loaded(cls) -> bool:
        return cls._models is not None

    # =====================================================
    # QUEUE
    # =====================================================

    @classmethod
    def set_queue(cls, queue: Any):
        with cls._lock:
            cls._queue = queue

    @classmethod
    def get_queue(cls):
        return cls._queue

    # =====================================================
    # STORAGE
    # =====================================================

    @classmethod
    def set_storage(cls, storage: Any):
        with cls._lock:
            cls._storage = storage

    @classmethod
    def get_storage(cls):
        return cls._storage

    @classmethod
    def storage_path(cls) -> str:
        return cls._storage_path

    @classmethod
    def set_storage_path(cls, path: str):
        cls._storage_path = path

    # =====================================================
    # JOBS
    # =====================================================

    @classmethod
    def create_job(cls, job_id: str, payload: Dict[str, Any]):
        with cls._lock:
            cls._jobs[job_id] = payload

    @classmethod
    def update_job(cls, job_id: str, updates: Dict[str, Any]):
        with cls._lock:

            if job_id not in cls._jobs:
                return

            cls._jobs[job_id].update(updates)

    @classmethod
    def get_job(cls, job_id: str) -> Optional[Dict[str, Any]]:
        return cls._jobs.get(job_id)

    @classmethod
    def delete_job(cls, job_id: str):
        with cls._lock:
            cls._jobs.pop(job_id, None)

    @classmethod
    def list_jobs(cls):
        return cls._jobs

    # =====================================================
    # RATE LIMITER
    # =====================================================

    @classmethod
    def set_rate_limiter(cls, limiter: Any):
        cls._rate_limiter = limiter

    @classmethod
    def get_rate_limiter(cls):
        return cls._rate_limiter

    # =====================================================
    # RESET (TESTING / RECOVERY)
    # =====================================================

    @classmethod
    def reset(cls):
        with cls._lock:
            cls._models = None
            cls._queue = None
            cls._storage = None
            cls._rate_limiter = None
            cls._jobs = {}
