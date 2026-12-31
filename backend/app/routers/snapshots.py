import logging
import secrets
from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, File, Form, Query, Request, UploadFile, status
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from app.config import Settings, get_settings
from app.schemas.snapshot import (
    ApiErrorDetail,
    ApiErrorResponse,
    SnapshotCaptureMode,
    SnapshotCreateMetadata,
    SnapshotCreateResponse,
    SnapshotListResponse,
    SnapshotResource,
)
from app.services.snapshot_upload import (
    SnapshotUploadServiceError,
    read_upload_bounded,
    validate_and_reencode_snapshot,
    write_snapshot_bytes_safely,
)

router = APIRouter(prefix="/api/v1/snapshots", tags=["snapshots"])
legacy_alias_router = APIRouter(prefix="/api/snapshots", tags=["snapshots"])

_logger = logging.getLogger("air_canvas.snapshot")

_CONTRACT_ERROR_RESPONSES = {
    404: {"model": ApiErrorResponse, "description": "Snapshot not found"},
    422: {"model": ApiErrorResponse, "description": "Validation error"},
    501: {"model": ApiErrorResponse, "description": "Storage handler not wired yet"},
}


def _error_response(
    status_code: int,
    code: str,
    message: str,
    request_id: str | None = None,
) -> JSONResponse:
    payload = ApiErrorResponse(
        error=ApiErrorDetail(
            code=code,
            message=message,
            request_id=request_id,
        )
    )
    return JSONResponse(
        status_code=status_code,
        content=payload.model_dump(mode="json"),
    )


def _not_implemented_response(request_id: str | None = None) -> JSONResponse:
    return _error_response(
        status.HTTP_501_NOT_IMPLEMENTED,
        "snapshot_storage_not_implemented",
        "Snapshot persistence will be implemented after backend contract setup.",
        request_id=request_id,
    )


async def _handle_create_snapshot(
    request: Request,
    file: UploadFile,
    capture_mode: SnapshotCaptureMode,
    title: str | None,
    width: int | None,
    height: int | None,
    stroke_count: int,
    physics_body_count: int,
) -> SnapshotCreateResponse | JSONResponse:
    request_id: str | None = getattr(request.state, "request_id", None)
    settings: Settings = getattr(request.app.state, "settings", None) or get_settings()

    try:
        metadata = SnapshotCreateMetadata(
            capture_mode=capture_mode,
            title=title,
            width=width,
            height=height,
            stroke_count=stroke_count,
            physics_body_count=physics_body_count,
        )
    except ValidationError:
        return _error_response(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "validation_error",
            "Snapshot metadata fields failed validation.",
            request_id=request_id,
        )

    try:
        raw_bytes = await read_upload_bounded(file, settings.max_snapshot_bytes)
        decoded = validate_and_reencode_snapshot(
            raw_bytes,
            file.content_type,
            max_bytes=settings.max_snapshot_bytes,
            max_width=settings.max_snapshot_width,
            max_height=settings.max_snapshot_height,
            max_pixels=settings.max_snapshot_pixels,
        )
    except SnapshotUploadServiceError as exc:
        return _error_response(
            exc.status_code,
            exc.code,
            exc.message,
            request_id=request_id,
        )
    finally:
        await file.close()

    snapshot_id = uuid4()
    share_token = secrets.token_urlsafe(24)
    storage_key = f"{snapshot_id}.{decoded.file_extension}"
    write_snapshot_bytes_safely(settings.storage_dir, storage_key, decoded.image_bytes)

    resource = SnapshotResource(
        id=snapshot_id,
        share_url=f"/api/v1/snapshots/share/{share_token}",
        image_url=f"/api/v1/snapshots/{snapshot_id}/image",
        mime_type=decoded.mime_type,
        byte_size=len(decoded.image_bytes),
        width=decoded.width,
        height=decoded.height,
        capture_mode=metadata.capture_mode,
        title=metadata.title,
        stroke_count=metadata.stroke_count,
        physics_body_count=metadata.physics_body_count,
        created_at=datetime.now(UTC),
    )

    _logger.info(
        "Snapshot validated and stored",
        extra={
            "event": "snapshot.upload.stored",
            "request_id": request_id,
            "fields": {
                "snapshot_id": str(snapshot_id),
                "mime_type": decoded.mime_type,
                "byte_size": len(decoded.image_bytes),
                "width": decoded.width,
                "height": decoded.height,
                "capture_mode": metadata.capture_mode,
            },
        },
    )

    return SnapshotCreateResponse(snapshot=resource, share_token=share_token)


@router.post(
    "",
    response_model=SnapshotCreateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload and store a browser canvas snapshot",
    responses={
        400: {"model": ApiErrorResponse, "description": "Invalid or malformed snapshot"},
        413: {"model": ApiErrorResponse, "description": "Image exceeds max upload size"},
        415: {"model": ApiErrorResponse, "description": "Unsupported media type"},
        422: {"model": ApiErrorResponse, "description": "Invalid image dimensions or metadata"},
    },
)
async def create_snapshot(
    request: Request,
    file: Annotated[UploadFile, File(...)],
    capture_mode: Annotated[SnapshotCaptureMode, Form()] = "composite",
    title: Annotated[str | None, Form()] = None,
    width: Annotated[int | None, Form()] = None,
    height: Annotated[int | None, Form()] = None,
    stroke_count: Annotated[int, Form()] = 0,
    physics_body_count: Annotated[int, Form()] = 0,
) -> SnapshotCreateResponse | JSONResponse:
    """Validate, re-encode, and store a user-approved PNG/JPEG snapshot."""
    return await _handle_create_snapshot(
        request=request,
        file=file,
        capture_mode=capture_mode,
        title=title,
        width=width,
        height=height,
        stroke_count=stroke_count,
        physics_body_count=physics_body_count,
    )


@legacy_alias_router.post(
    "",
    response_model=SnapshotCreateResponse,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
async def create_snapshot_alias(
    request: Request,
    file: Annotated[UploadFile, File(...)],
    capture_mode: Annotated[SnapshotCaptureMode, Form()] = "composite",
    title: Annotated[str | None, Form()] = None,
    width: Annotated[int | None, Form()] = None,
    height: Annotated[int | None, Form()] = None,
    stroke_count: Annotated[int, Form()] = 0,
    physics_body_count: Annotated[int, Form()] = 0,
) -> SnapshotCreateResponse | JSONResponse:
    """Compatibility alias matching /api/snapshots."""
    return await _handle_create_snapshot(
        request=request,
        file=file,
        capture_mode=capture_mode,
        title=title,
        width=width,
        height=height,
        stroke_count=stroke_count,
        physics_body_count=physics_body_count,
    )


@router.get(
    "",
    response_model=SnapshotListResponse,
    status_code=status.HTTP_200_OK,
    summary="List stored canvas snapshots",
    responses={501: _CONTRACT_ERROR_RESPONSES[501]},
)
def list_snapshots_contract(
    request: Request,
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
) -> JSONResponse:
    """Contract endpoint for paginated snapshot listing."""
    _ = (limit, offset)
    return _not_implemented_response(getattr(request.state, "request_id", None))


@router.get(
    "/share/{share_token}",
    response_model=SnapshotResource,
    status_code=status.HTTP_200_OK,
    summary="Resolve snapshot metadata by share token",
    responses={
        404: _CONTRACT_ERROR_RESPONSES[404],
        501: _CONTRACT_ERROR_RESPONSES[501],
    },
)
def get_snapshot_by_share_token_contract(
    request: Request,
    share_token: str,
) -> JSONResponse:
    """Contract endpoint for public share-link lookup."""
    _ = share_token
    return _not_implemented_response(getattr(request.state, "request_id", None))


@router.get(
    "/{snapshot_id}",
    response_model=SnapshotResource,
    status_code=status.HTTP_200_OK,
    summary="Get snapshot metadata by ID",
    responses=_CONTRACT_ERROR_RESPONSES,
)
def get_snapshot_contract(request: Request, snapshot_id: UUID) -> JSONResponse:
    """Contract endpoint for fetching snapshot metadata."""
    _ = snapshot_id
    return _not_implemented_response(getattr(request.state, "request_id", None))


@router.get(
    "/{snapshot_id}/image",
    status_code=status.HTTP_200_OK,
    summary="Fetch stored snapshot image bytes",
    responses={
        200: {"content": {"image/png": {}, "image/jpeg": {}}},
        404: _CONTRACT_ERROR_RESPONSES[404],
        501: _CONTRACT_ERROR_RESPONSES[501],
    },
)
def get_snapshot_image_contract(request: Request, snapshot_id: UUID) -> JSONResponse:
    """Contract endpoint for retrieving raw snapshot image bytes."""
    _ = snapshot_id
    return _not_implemented_response(getattr(request.state, "request_id", None))


@router.delete(
    "/{snapshot_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete stored snapshot and image bytes",
    responses={
        404: _CONTRACT_ERROR_RESPONSES[404],
        501: _CONTRACT_ERROR_RESPONSES[501],
    },
)
def delete_snapshot_contract(request: Request, snapshot_id: UUID) -> JSONResponse:
    """Contract endpoint for removing a snapshot."""
    _ = snapshot_id
    return _not_implemented_response(getattr(request.state, "request_id", None))
