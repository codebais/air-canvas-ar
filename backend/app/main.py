from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import Settings, get_settings


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the typed FastAPI application without any ML inference dependencies."""
    active_settings = settings or get_settings()

    fastapi_app = FastAPI(
        title=active_settings.app_name,
        version=active_settings.app_version,
        description=(
            "Backend REST service for Air-Canvas AR snapshot metadata, image storage, "
            "and health checks. Camera tracking runs locally in the browser."
        ),
    )

    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=list(active_settings.allowed_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Content-Type", "X-Request-ID"],
    )
    fastapi_app.state.settings = active_settings

    return fastapi_app


app = create_app()
