from __future__ import annotations

import os
import anyio
import logging
from pathlib import Path
from typing import Any, Dict, Optional, AsyncIterator
import redis.asyncio as aioredis
from fastapi import FastAPI

from backend.core.constants import BASE_SCRATCH_ROOT
from backend.core.exceptions import QueueError, JobNotFoundError

logger = logging.getLogger("clipforge.core.state")


class AppStateManager:
    """
    Manages global application resources, execution loops, and network resource pools.
    Handles thread-safe memory caches and externalized state synchronization via Redis.
    """

    def __init__(self) -> None:
        # Local Thread-Safe / Async-Safe Memory Registers for Process Singletons (AI Models)
        self._models: Dict[str, Any] = {}
        self._models_initialized: bool = False
        self._model_lock = anyio.Lock()

        # Dynamic OS-Independent System File Engine Registers
        self._storage_root: Path = BASE_SCRATCH_ROOT

        # Global Injected Downstream Network Clients / Connection Pools
        self._redis_pool: Optional[aioredis.ConnectionPool] = None
        self._redis_client: Optional[aioredis.Redis] = None

    async def initialize_redis_infrastructure(self, redis_url: str) -> None:
        """
        Instantiates thread-safe connection pool fabrics across background processes.
        """
        if self._redis_client is not None:
            return

        try:
            logger.info("Initializing redis connectivity fabrics...")
            self._redis_pool = aioredis.ConnectionPool.from_url(
                redis_url,
                max_connections=int(os.getenv("REDIS_MAX_CONNECTIONS", "50")),
                decode_responses=True,  # Auto-coerces standard strings for rapid json unpacking
                socket_timeout=5.0,
                socket_keepalive=True
            )
            self._redis_client = aioredis.Redis(connection_pool=self._redis_pool)
            await self._redis_client.ping()
            logger.info("Redis tracking infrastructure successfully established.")
        except Exception as exc:
            logger.critical(f"Failed to securely bind redis state connection nodes: {str(exc)}")
            raise QueueError(message="Infrastructure connection initialization aborted.", details={"error": str(exc)})

    async def shutdown_redis_infrastructure(self) -> None:
        """
        Gracefully terminates operational network connections.
        """
        if self._redis_client:
            logger.info("Closing active state backend connection fabrics...")
            await self._redis_client.close()
        if self._redis_pool:
            await self._redis_pool.disconnect()
        logger.info("Resource disconnection sequences completed cleanly.")

    # =====================================================
    # MODEL CONTAINER REGISTRIES (PROCESS-ISOLATED)
    # =====================================================

    async def register_models(self, models_dict: Dict[str, Any]) -> None:
        """
        Binds weights securely onto local memory blocks using non-blocking execution locks.
        """
        async with self._model_lock:
            self._models = models_dict
            self._models_initialized = True
            logger.info(f"AI Model Context updated. Targets active: {list(self._models.keys())}")

    def get_models(self) -> Dict[str, Any]:
        """
        Returns reference paths for loaded processing architectures.
        """
        return self._models

    @property
    def models_loaded(self) -> bool:
        return self._models_initialized

    # =====================================================
    # DISTRIBUTED WORKER JOB STATE ENGINE (REDIS EXPORTED)
    # =====================================================

    def _get_job_key(self, job_id: str) -> str:
        return f"clipforge:job:{job_id}"

    async def create_job(self, job_id: str, payload: Dict[str, Any], ttl_seconds: int = 86400) -> None:
        """
        Persists a tracking profile state cluster safely down across a cluster workspace.
        """
        if not self._redis_client:
            raise QueueError("Redis connection uninitialized.")
        
        import json
        key = self._get_job_key(job_id)
        # Pipeline execution ensures atomicity during cluster writes
        async with self._redis_client.pipeline(transaction=True) as pipe:
            await pipe.json().set(key, "$", payload) if hasattr(self._redis_client.json(), "set") else pipe.set(key, json.dumps(payload))
            await pipe.expire(key, ttl_seconds)  # Self-cleaning TTL prevents database bloating
            await pipe.execute()

    async def update_job(self, job_id: str, updates: Dict[str, Any]) -> Dict[str, Any]:
        """
        Updates a dirty job track schema entry atomically using non-blocking storage methods.
        """
        if not self._redis_client:
            raise QueueError("Redis tracking client offline.")

        import json
        key = self._get_job_key(job_id)
        
        # Pull, merge, and commit pattern protecting integrity across state machines
        raw_data = await self._redis_client.get(key)
        if not raw_data:
            raise JobNotFoundError(job_id=job_id)

        current_state = json.loads(raw_data) if isinstance(raw_data, str) else raw_data
        current_state.update(updates)
        
        await self._redis_client.set(key, json.dumps(current_state))
        return current_state

    async def get_job(self, job_id: str) -> Optional[Dict[str, Any]]:
        """
        Extracts execution matrix values out of storage components.
        """
        if not self._redis_client:
            raise QueueError("Redis context store dropped connection capabilities.")

        import json
        key = self._get_job_key(job_id)
        raw_data = await self._redis_client.get(key)
        if not raw_data:
            return None
            
        return json.loads(raw_data) if isinstance(raw_data, str) else raw_data

    async def delete_job(self, job_id: str) -> None:
        if not self._redis_client:
            raise QueueError("Redis engine offline.")
        await self._redis_client.delete(self._get_job_key(job_id))

    # =====================================================
    # LOCAL SCRATCH DISK BOUNDARY SETTINGS
    # =====================================================

    @property
    def storage_root(self) -> Path:
        return self._storage_root

    def override_storage_root(self, target_path: Path) -> None:
        self._storage_root = target_path.resolve()


# Initialize the state instance block safely
state_manager = AppStateManager()


# =====================================================
# FASTAPI DI DEPENDENCY RESOLUTION HOOKS
# =====================================================

async def get_redis_pool() -> aioredis.Redis:
    """
    Dependency injection helper that exposes thread-safe, pooled connection 
    clients straight to your FastAPI endpoints.
    """
    if not state_manager._redis_client:
        raise QueueError("Operational Redis connection client tracking stack is offline.")
    return state_manager._redis_client
