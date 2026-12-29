import logging
import time

from fastapi import Request, Response, status
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint

from app.logging_config import (
    REQUEST_ID_CTX,
    REQUEST_ID_HEADER,
    sanitize_logged_path,
    sanitize_request_id,
)
from app.schemas.snapshot import ApiErrorDetail, ApiErrorResponse

_logger = logging.getLogger("air_canvas.http")


def _status_log_level(status_code: int) -> int:
    if status_code >= 500:
        return logging.ERROR
    if status_code >= 400:
        return logging.WARNING
    return logging.INFO


class RequestLoggingMiddleware(BaseHTTPMiddleware):
    """Assigns sanitized request IDs, times requests, and emits safe structured logs."""

    async def dispatch(
        self,
        request: Request,
        call_next: RequestResponseEndpoint,
    ) -> Response:
        request_id, was_generated = sanitize_request_id(request.headers.get(REQUEST_ID_HEADER))
        request.state.request_id = request_id
        token = REQUEST_ID_CTX.set(request_id)
        start = time.perf_counter()
        safe_path = sanitize_logged_path(request.url.path)

        try:
            response = await call_next(request)
        except Exception as exc:
            duration_ms = round((time.perf_counter() - start) * 1000, 3)
            route = request.scope.get("route")
            route_path = sanitize_logged_path(getattr(route, "path", safe_path))
            _logger.error(
                "HTTP request failed",
                extra={
                    "event": "http.request.failed",
                    "request_id": request_id,
                    "request_id_generated": was_generated,
                    "method": request.method,
                    "path": safe_path,
                    "route": route_path,
                    "status_code": status.HTTP_500_INTERNAL_SERVER_ERROR,
                    "duration_ms": duration_ms,
                    "error_type": type(exc).__name__,
                },
            )
            error_payload = ApiErrorResponse(
                error=ApiErrorDetail(
                    code="internal_server_error",
                    message="An unexpected error occurred.",
                    request_id=request_id,
                )
            )
            response = JSONResponse(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                content=error_payload.model_dump(mode="json"),
            )
            response.headers[REQUEST_ID_HEADER] = request_id
            REQUEST_ID_CTX.reset(token)
            return response

        duration_ms = round((time.perf_counter() - start) * 1000, 3)
        route = request.scope.get("route")
        route_path = sanitize_logged_path(getattr(route, "path", safe_path))

        response.headers[REQUEST_ID_HEADER] = request_id
        _logger.log(
            _status_log_level(response.status_code),
            "HTTP request completed",
            extra={
                "event": "http.request.completed",
                "request_id": request_id,
                "request_id_generated": was_generated,
                "method": request.method,
                "path": safe_path,
                "route": route_path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            },
        )
        REQUEST_ID_CTX.reset(token)
        return response
