from datetime import UTC, datetime

from fastapi import APIRouter, Request, status

from app.config import Settings, get_settings
from app.schemas.health import HealthLiveResponse

router = APIRouter(prefix="/health", tags=["health"])


@router.get(
    "/live",
    response_model=HealthLiveResponse,
    status_code=status.HTTP_200_OK,
    summary="Service liveness check",
)
def get_liveness(request: Request) -> HealthLiveResponse:
    """Confirm the FastAPI process is alive and responsive."""
    settings: Settings = getattr(request.app.state, "settings", None) or get_settings()
    return HealthLiveResponse(
        status="alive",
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.environment,
        timestamp_utc=datetime.now(UTC),
    )
