from typing import Any, Dict, Optional
from pydantic import RootModel


def ok(
    data: Any = None, 
    message: str = "Operation executed successfully."
) -> Dict[str, Any]:
    """
    Generates a standardized success payload dictionary structure.
    Safe for direct usage within FastAPI return statements and Webhook streams.
    """
    # CRITICAL FIX: Asynchronously serialize complex data models down to primitive types
    serialized_data = None
    if data is not None:
        try:
            # RootModel handles Pydantic instances, dataclasses, and standard dictionaries uniformly
            serialized_data = RootModel[Any](data).model_dump(mode="json")
        except Exception:
            # Fall back to safe string parsing if serialization drops
            serialized_data = str(data)

    return {
        "status": "success",
        "success": True,
        "message": message,
        "data": serialized_data
    }


def fail(
    message: str = "An unexpected error occurred processing the request.", 
    code: str = "INTERNAL_ERROR",
    details: Optional[Any] = None
) -> Dict[str, Any]:
    """
    Generates a structured error payload tracking matrix dictionary.
    Exposes explicit issue categorization tags while protecting system internals.
    """
    serialized_details = None
    if details is not None:
        try:
            serialized_details = RootModel[Any](details).model_dump(mode="json")
        except Exception:
            serialized_details = str(details)

    return {
        "status": "error",
        "success": False,
        "code": code,
        "message": message,
        "details": serialized_details
    }
