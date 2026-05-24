from fastapi.responses import JSONResponse
from typing import Any, Optional


def ok(
    data: Any = None,
    message: str = "success",
    status_code: int = 200,
) -> JSONResponse:
    """
    Standard success response.
    """

    return JSONResponse(
        status_code=status_code,
        content={
            "success": True,
            "message": message,
            "data": data,
        },
    )


def fail(
    message: str = "error",
    status_code: int = 400,
    data: Optional[Any] = None,
) -> JSONResponse:
    """
    Standard error response.
    """

    return JSONResponse(
        status_code=status_code,
        content={
            "success": False,
            "message": message,
            "data": data,
        },
    )
