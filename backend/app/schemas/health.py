from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class HealthLiveResponse(BaseModel):
    """Liveness response payload returned by GET /health/live."""

    status: Literal["alive"] = "alive"
    service: str
    version: str
    environment: str
    timestamp_utc: datetime
