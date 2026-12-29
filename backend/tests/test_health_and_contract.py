from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.main import create_app
from app.schemas.snapshot import SnapshotCreateMetadata


def make_test_client() -> TestClient:
    app = create_app(Settings(environment="test"))
    return TestClient(app)


def test_health_live_returns_200_with_typed_metadata() -> None:
    client = make_test_client()
    response = client.get("/health/live")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "alive"
    assert payload["service"] == "Air-Canvas AR API"
    assert payload["environment"] == "test"
    # Confirm ISO timestamp parses cleanly
    parsed = datetime.fromisoformat(payload["timestamp_utc"])
    assert parsed.tzinfo is not None


def test_openapi_schema_exposes_health_and_snapshot_contract_routes() -> None:
    client = make_test_client()
    response = client.get("/openapi.json")

    assert response.status_code == 200
    spec = response.json()
    paths = spec["paths"]

    assert "/health/live" in paths
    assert "get" in paths["/health/live"]

    assert "/api/v1/snapshots" in paths
    assert "post" in paths["/api/v1/snapshots"]
    assert "get" in paths["/api/v1/snapshots"]
    assert "/api/v1/snapshots/{snapshot_id}" in paths
    assert "/api/v1/snapshots/{snapshot_id}/image" in paths
    assert "/api/v1/snapshots/share/{share_token}" in paths

    schemas = spec["components"]["schemas"]
    assert "HealthLiveResponse" in schemas
    assert "SnapshotCreateResponse" in schemas
    assert "SnapshotResource" in schemas
    assert "SnapshotListResponse" in schemas
    assert "ApiErrorResponse" in schemas


def test_snapshot_metadata_validation_and_contract_placeholders() -> None:
    valid = SnapshotCreateMetadata(
        capture_mode="artwork-only",
        title="  Sunset Loop  ",
        width=960,
        height=540,
        stroke_count=4,
        physics_body_count=2,
    )
    assert valid.title == "Sunset Loop"
    assert valid.capture_mode == "artwork-only"

    blank_title = SnapshotCreateMetadata(width=800, height=600, title="   ")
    assert blank_title.title is None

    with pytest.raises(ValidationError):
        SnapshotCreateMetadata(width=0, height=540)

    with pytest.raises(ValidationError):
        SnapshotCreateMetadata(width=960, height=5000)

    client = make_test_client()
    list_res = client.get("/api/v1/snapshots")
    assert list_res.status_code == 501
    assert list_res.json()["error"]["code"] == "snapshot_storage_not_implemented"
