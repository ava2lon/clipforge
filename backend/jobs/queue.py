from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from backend.core.exceptions import QueueError
from backend.core.state import state_manager
from backend.jobs.manager import create_job, update_job

logger = logging.getLogger("clipforge.queue")

# Centralized namespace keys for Redis data structures
REDIS_QUEUE_KEY = "clipforge:pipeline:queue"


# =========================================================
# DISTRIBUTED REDIS QUEUE CORE Engine
# =========================================================

class RedisWorkflowQueue:
    """
    High-throughput asynchronous distributed queue worker layer.
    Utilizes atomic Redis primitives to coordinate jobs across cluster nodes.
    """

    def __init__(self) -> None:
        # Fallback local container if Redis cluster engines are uninitialized
        import asyncio
        self._local_fallback: asyncio.Queue[str] = asyncio.Queue()

    @property
    def is_distributed(self) -> bool:
        return state_manager._redis_client is not None

    async def push(self, job_payload: Dict[str, Any]) -> None:
        """
        Pushes a serialized job descriptor block onto the tail of the queue.
        """
        serialized_job = json.dumps(job_payload)
        
        if self.is_distributed:
            try:
                assert state_manager._redis_client is not None
                # LPUSH guarantees atomic push operations across multiple API workers
                await state_manager._redis_client.lpush(REDIS_QUEUE_KEY, serialized_job)
            except Exception as exc:
                raise QueueError(message="Failed to append job payload to distributed cache.", details={"error": str(exc)})
        else:
            await self._local_fallback.put(serialized_job)

    async def pop(self, timeout_seconds: int = 5) -> Optional[Dict[str, Any]]:
        """
        Pops the next available job execution block using non-blocking async loops.
        """
        if self.is_distributed:
            try:
                assert state_manager._redis_client is not None
                # BRPOP blocks atomically without consuming CPU cycles or locking the event loop
                result = await state_manager._redis_client.brpop(REDIS_QUEUE_KEY, timeout=timeout_seconds)
                if not result:
                    return None
                
                # Redis BRPOP returns a tuple: (list_key, element_value)
                _, raw_payload = result
                return json.loads(raw_payload)
            except Exception as exc:
                logger.error(f"Distributed dequeue pop operations failed: {str(exc)}")
                return None
        else:
            import asyncio
            try:
                # Local fallback using async wait timers
                if self._local_fallback.empty():
                    await asyncio.sleep(0.1)
                    return None
                raw_payload = await asyncio.wait_for(self._local_fallback.get(), timeout=float(timeout_seconds))
                return json.loads(raw_payload)
            except (asyncio.TimeoutError, asyncio.QueueEmpty):
                return None

    async def get_depth(self) -> int:
        if self.is_distributed:
            try:
                assert state_manager._redis_client is not None
                return await state_manager._redis_client.llen(REDIS_QUEUE_KEY)
            except Exception:
                return 0
        return self._local_fallback.qsize()


# Global Singleton instance provider
_queue_manager = RedisWorkflowQueue()


# =========================================================
# SYSTEM INTERFACE GATEWAYS (FULLY ASYNC)
# =========================================================

async def enqueue_job(job_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    """
    Primary interface to queue tasks. Automatically synchronizes state tracking registries
    and pushes tasks to workers. Safe for direct ingestion endpoint consumption.
    """
    timestamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    
    # Check if a state entry already exists; if not, initialize it through our manager
    try:
        await update_job(job_id, status="pending")
    except Exception:
        # Fall back to instantiation if the upstream handler skipped registration
        await create_job(job_id, payload)
        await update_job(job_id, status="pending")

    queue_transport_packet = {
        "job_id": job_id,
        "payload": payload,
        "status": "queued",
        "enqueued_at": timestamp
    }

    # Asynchronously dispatch to active workers
    await _queue_manager.push(queue_transport_packet)
    
    logger.info("Job successfully injected into broker pipeline stream.", job_id=job_id, engine="redis_list")
    return queue_transport_packet


async def dequeue_job(timeout_seconds: int = 5) -> Optional[Dict[str, Any]]:
    """
    Polls the active broker queues for the next runnable task context.
    Called by background loop workers.
    """
    return await _queue_manager.pop(timeout=timeout_seconds)


async def get_queue_depth() -> int:
    """
    Returns total pending queue length. Useful for load metrics or scaling decisions.
    """
    return await _queue_manager.get_depth()


# =========================================================
# LEGACY WRAPPER LAYER (DECOUPLING/MAPPING PATTERNS)
# =========================================================

async def register_job(job_id: str, payload: Dict[str, Any]) -> None:
    """
    Asynchronous compatibility shim for backend creation paths.
    """
    await create_job(job_id=job_id, payload=payload)


async def update_job_status(job_id: str, status: str, updates: Optional[Dict[str, Any]] = None) -> None:
    """
    Asynchronous compatibility wrapper for downstream automation notifications.
    """
    progress = None
    meta = None
    
    if updates:
        progress = updates.pop("progress", None)
        meta = updates
        
    await update_job(job_id=job_id, status=status, progress=progress, meta=meta)
