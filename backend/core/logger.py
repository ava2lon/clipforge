from __future__ import annotations

import json
import logging
import sys
import time
from datetime import datetime, timezone
from typing import Any, Dict, Optional


# =========================================================
# ENHANCED ENTERPRISE JSON FORMATTER
# =========================================================

class JsonFormatter(logging.Formatter):
    """
    Structured JSON log formatter designed for high-concurrency stream ingestion.
    Gracefully handles un-serializable execution types and structural boundaries.
    """

    def format(self, record: logging.LogRecord) -> str:
        # Construct standard enterprise trace context payload
        payload: Dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "context": {
                "file": record.filename,
                "line": record.lineno,
                "function": record.funcName,
                "process_id": record.process,
                "thread_name": record.threadName
            }
        }

        # Safe extraction loop filtering internal Python tracking metrics
        if hasattr(record, "__dict__"):
            internal_fields = {
                "name", "msg", "args", "levelname", "levelno", "pathname", "filename",
                "module", "exc_info", "exc_text", "stack_info", "lineno", "funcName",
                "created", "msecs", "relativeCreated", "thread", "threadName",
                "processName", "process"
            }
            
            for key, value in record.__dict__.items():
                if key.startswith("_") or key in internal_fields:
                    continue
                # Append user-defined contextual data to the root payload
                payload[key] = value

        # Format stack traces cleanly if an unhandled runtime error occurs
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        elif record.exc_text:
            payload["exception"] = record.exc_text

        # CRITICAL FIX: Safe string injection layer to intercept non-serializable objects
        return json.dumps(payload, default=self._json_serialization_fallback)

    @staticmethod
    def _json_serialization_fallback(obj: Any) -> str:
        """
        Prevents runtime logging failures by coercing non-primitive types 
        (e.g., Path, UUID, Exception) into standard strings.
        """
        if isinstance(obj, datetime):
            return obj.isoformat()
        try:
            return str(obj)
        except Exception:
            return f"<Unserializable Type: {type(obj).__name__}>"


# =========================================================
# IDEMPOTENT LOGGER FACTORY
# =========================================================

def get_logger(name: str = "clipforge") -> logging.Logger:
    """
    Returns an idempotent, thread-safe structured logger context.
    Prevents duplicate stream writes when sub-modules initialize logging layers.
    """
    target_logger = logging.getLogger(name)

    # Set strict global operational filter level matching production targets
    target_logger.setLevel(logging.INFO)

    # CRITICAL FIX: Traverse tree hierarchy to prevent handler duplication loops
    current_logger = target_logger
    has_json_handler = False
    
    while current_logger:
        if any(isinstance(h.formatter, JsonFormatter) for h in current_logger.handlers):
            has_json_handler = True
            break
        if not current_logger.propagate:
            break
        current_logger = current_logger.parent

    # Instantiate handler only if no parent node features an active JSON formatter
    if not has_json_handler:
        stdout_handler = logging.StreamHandler(sys.stdout)
        stdout_handler.setFormatter(JsonFormatter())
        target_logger.addHandler(stdout_handler)

    # Disable generic standard fallback root propagation loops
    target_logger.propagate = False

    return target_logger


# =========================================================
# BASELINE INSTANTIATION PROVIDER
# =========================================================

logger = get_logger("clipforge")
