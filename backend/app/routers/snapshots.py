from uuid import UUID

from fastapi import APIRouter, Query, status
from fastapi.responses import JSONResponse

from app.schemas.snapshot import (
    ApiErrorDetail,
    ApiErrorResponse,
    SnapshotCreateResponse,
    SnapshotListResponse,
    SnapshotResource,
)

router = APIRouter(prefix="/api/v1/snapshots", tags=["snapshots"])

_CONTRACT_ERROR_RESPONSES = {
    404: {"model": ApiErrorResponse, "description": "Snapshot not found"},
    422: {"model": ApiErrorResponse, "description": "Validation error"},
    501: {"model": ApiErrorResponse, "description": "Storage handler not wired yet"},
}


def _not_implemented_response() -> JSONResponse:
    payload = ApiErrorResponse(
        error=ApiErrorDetail(
            code="snapshot_storage_not_implemented",
            message="Snapshot persistence will be implemented after backend contract setup.",
        )
    )
    return JSONResponse(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        content=payload.model_dump(mode="json"),
    )


@router.post(
    "",
    response_model=SnapshotCreateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload and store a browser canvas snapshot",
    responses={
        400: {"model": ApiErrorResponse, "description": "Invalid snapshot payload"},
        413: {"model": ApiErrorResponse, "description": "Image exceeds max upload size"},
        415: {"model": ApiErrorResponse, "description": "Unsupported media type"},
        501: _CONTRACT_ERROR_RESPONSES[501],
    },
)
def create_snapshot_contract() -> JSONResponse:
    """Contract endpoint for uploading a user-approved canvas snapshot."""
    return _not_implemented_response()


@router.get(
    "",
    response_model=SnapshotListResponse,
    status_code=status.HTTP_200_OK,
    summary="List stored canvas snapshots",
    responses={501: _CONTRACT_ERROR_RESPONSES[501]},
)
def list_snapshots_contract(
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
) -> JSONResponse:
    """Contract endpoint for paginated snapshot listing."""
    _ = (limit, offset)
    return _not_implemented_response()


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
def get_snapshot_by_share_token_contract(share_token: str) -> JSONResponse:
    """Contract endpoint for public share-link lookup."""
    _ = share_token
    return _not_implemented_response()


@router.get(
    "/{snapshot_id}",
    response_model=SnapshotResource,
    status_code=status.HTTP_200_OK,
    summary="Get snapshot metadata by ID",
    responses=_CONTRACT_ERROR_RESPONSES,
)
def get_snapshot_contract(snapshot_id: UUID) -> JSONResponse:
    """Contract endpoint for fetching snapshot metadata."""
    _ = snapshot_id
    return _not_implemented_response()


@router.get(
    "/{snapshot_id}/image",
    status_code=status.HTTP_200_OK,
    summary="Fetch stored snapshot image bytes",
    responses={
        200: {"content": {"image/png": {}, "image/webp": {}}},
        404: _CONTRACT_ERROR_RESPONSES[404],
        501: _CONTRACT_ERROR_RESPONSES[501],
    },
)
def get_snapshot_image_contract(snapshot_id: UUID) -> JSONResponse:
    """Contract endpoint for retrieving raw snapshot image bytes."""
    _ = snapshot_id
    return _not_implemented_response()


@router.delete(
    "/{snapshot_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete stored snapshot and image bytes",
    responses={
        404: _CONTRACT_ERROR_RESPONSES[404],
        501: _CONTRACT_ERROR_RESPONSES[501],
    },
)
def delete_snapshot_contract(snapshot_id: UUID) -> JSONResponse:
    """Contract endpoint for removing a snapshot."""
    _ = snapshot_id
    return _not_implemented_response()
