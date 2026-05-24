from __future__ import annotations

import json
import logging
import sys
import time
from typing import Any, Dict


# =========================================================
# JSON FORMATTER
# =========================================================

class JsonFormatter(logging.Formatter):
    """
    Structured JSON logging formatter.
    """

    def format(self, record: logging.LogRecord) -> str:

        payload: Dict[str, Any] = {
            "timestamp": time.time(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }

        # Optional extra fields
        if hasattr(record, "__dict__"):
            for key, value in record.__dict__.items():

                if key.startswith("_"):
                    continue

                if key in {
                    "name",
                    "msg",
                    "args",
                    "levelname",
                    "levelno",
                    "pathname",
                    "filename",
                    "module",
                    "exc_info",
                    "exc_text",
                    "stack_info",
                    "lineno",
                    "funcName",
                    "created",
                    "msecs",
                    "relativeCreated",
                    "thread",
                    "threadName",
                    "processName",
                    "process",
                }:
                    continue

                payload[key] = value

        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)

        return json.dumps(payload)


# =========================================================
# LOGGER FACTORY
# =========================================================

def get_logger(name: str = "clipforge") -> logging.Logger:
    """
    Returns enterprise-grade structured logger.
    """

    logger = logging.getLogger(name)

    if logger.handlers:
        return logger

    logger.setLevel(logging.INFO)

    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())

    logger.addHandler(handler)

    logger.propagate = False

    return logger


# =========================================================
# DEFAULT LOGGER
# =========================================================

logger = get_logger("clipforge")
