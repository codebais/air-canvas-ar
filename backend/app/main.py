from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import Settings, get_settings
from app.logging_config import REQUEST_ID_HEADER, configure_logging
from app.middleware.request_logging import RequestLoggingMiddleware
from app.routers.health import router as health_router
from app.routers.snapshots import legacy_alias_router as snapshots_alias_router
from app.routers.snapshots import router as snapshots_router
from app.schemas.snapshot import ApiErrorDetail, ApiErrorResponse


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the typed FastAPI application without any ML inference dependencies."""
    active_settings = settings or get_settings()
    configure_logging(level=active_settings.log_level)

    fastapi_app = FastAPI(
        title=active_settings.app_name,
        version=active_settings.app_version,
        description=(
            "Backend REST service for Air-Canvas AR snapshot metadata, image storage, "
            "and health checks. Camera tracking runs locally in the browser."
        ),
    )

    fastapi_app.add_middleware(RequestLoggingMiddleware)
    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=list(active_settings.allowed_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Content-Type", REQUEST_ID_HEADER],
        expose_headers=[REQUEST_ID_HEADER],
    )
    fastapi_app.state.settings = active_settings

    @fastapi_app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request,
        _exc: RequestValidationError,
    ) -> JSONResponse:
        request_id = getattr(request.state, "request_id", None)
        payload = ApiErrorResponse(
            error=ApiErrorDetail(
                code="validation_error",
                message="Request parameters failed validation.",
                request_id=request_id,
            )
        )
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content=payload.model_dump(mode="json"),
        )

    @fastapi_app.exception_handler(StarletteHTTPException)
    async def handle_http_error(
        request: Request,
        exc: StarletteHTTPException,
    ) -> JSONResponse:
        request_id = getattr(request.state, "request_id", None)
        detail = exc.detail if isinstance(exc.detail, str) else "Request failed."
        payload = ApiErrorResponse(
            error=ApiErrorDetail(
                code=f"http_{exc.status_code}",
                message=detail,
                request_id=request_id,
            )
        )
        return JSONResponse(
            status_code=exc.status_code,
            content=payload.model_dump(mode="json"),
        )

    fastapi_app.include_router(health_router)
    fastapi_app.include_router(snapshots_router)
    fastapi_app.include_router(snapshots_alias_router)

    return fastapi_app


app = create_app()
