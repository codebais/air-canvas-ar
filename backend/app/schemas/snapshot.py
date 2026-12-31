from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

SnapshotCaptureMode = Literal["composite", "artwork-only"]
SnapshotMimeType = Literal["image/png", "image/jpeg"]


class SnapshotCreateMetadata(BaseModel):
    """Validated metadata accompanying a browser snapshot upload."""

    capture_mode: SnapshotCaptureMode = "composite"
    title: str | None = Field(default=None, max_length=120)
    width: int | None = Field(default=None, gt=0, le=4096)
    height: int | None = Field(default=None, gt=0, le=4096)
    stroke_count: int = Field(default=0, ge=0, le=5000)
    physics_body_count: int = Field(default=0, ge=0, le=500)

    @field_validator("title")
    @classmethod
    def normalize_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        trimmed = value.strip()
        return trimmed or None


class SnapshotResource(BaseModel):
    """Public metadata representing a stored canvas snapshot."""

    id: UUID
    share_url: str
    image_url: str
    mime_type: SnapshotMimeType
    byte_size: int = Field(gt=0)
    width: int = Field(gt=0, le=4096)
    height: int = Field(gt=0, le=4096)
    capture_mode: SnapshotCaptureMode
    title: str | None = None
    stroke_count: int = Field(ge=0)
    physics_body_count: int = Field(ge=0)
    created_at: datetime


class SnapshotCreateResponse(BaseModel):
    """Response returned upon successful snapshot creation (201 Created)."""

    snapshot: SnapshotResource
    share_token: str = Field(min_length=16)


class SnapshotListResponse(BaseModel):
    """Paginated snapshot collection response."""

    items: list[SnapshotResource]
    total: int = Field(ge=0)
    limit: int = Field(ge=1, le=50)
    offset: int = Field(ge=0)


class ApiErrorDetail(BaseModel):
    """Safe client-facing error structure."""

    code: str
    message: str
    request_id: str | None = None


class ApiErrorResponse(BaseModel):
    """Standard error response envelope."""

    error: ApiErrorDetail
