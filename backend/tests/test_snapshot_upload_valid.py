from io import BytesIO
from pathlib import Path
from uuid import UUID

from fastapi.testclient import TestClient
from PIL import Image, PngImagePlugin

from app.config import Settings
from app.main import create_app


def _make_png_bytes(width: int = 64, height: int = 48, extra_text: str | None = None) -> bytes:
    image = Image.new("RGBA", (width, height), (20, 184, 166, 255))
    buffer = BytesIO()
    if extra_text:
        info = PngImagePlugin.PngInfo()
        info.add_text("SecretNote", extra_text)
        image.save(buffer, format="PNG", pnginfo=info)
    else:
        image.save(buffer, format="PNG")
    return buffer.getvalue()


def _make_jpeg_bytes(width: int = 80, height: int = 60) -> bytes:
    image = Image.new("RGB", (width, height), (249, 115, 22))
    buffer = BytesIO()
    image.save(buffer, format="JPEG", quality=90)
    return buffer.getvalue()


def test_valid_png_upload_reencodes_safely_and_uses_server_uuid_key(tmp_path: Path) -> None:
    app = create_app(Settings(environment="test", storage_dir=tmp_path))
    client = TestClient(app)

    png_bytes = _make_png_bytes(120, 90, extra_text="hidden-exif-or-chunk")
    response = client.post(
        "/api/v1/snapshots",
        files={"file": ("../../etc/passwd.png", png_bytes, "image/png")},
        data={
            "capture_mode": "artwork-only",
            "title": "  Air Circle  ",
            "stroke_count": "2",
            "physics_body_count": "1",
        },
    )

    assert response.status_code == 201
    body = response.json()
    snapshot = body["snapshot"]
    snapshot_uuid = UUID(snapshot["id"])

    assert snapshot["mime_type"] == "image/png"
    assert snapshot["width"] == 120
    assert snapshot["height"] == 90
    assert snapshot["capture_mode"] == "artwork-only"
    assert snapshot["title"] == "Air Circle"
    assert snapshot["stroke_count"] == 2
    assert snapshot["physics_body_count"] == 1
    assert len(body["share_token"]) >= 16

    expected_path = tmp_path / "snapshots" / f"{snapshot_uuid}.png"
    assert expected_path.is_file()
    # Re-encoded output strips embedded PNG text chunks
    with Image.open(expected_path) as stored:
        assert stored.format == "PNG"
        assert stored.size == (120, 90)
        assert "SecretNote" not in stored.info


def test_valid_jpeg_upload_works_on_api_snapshots_route(tmp_path: Path) -> None:
    app = create_app(Settings(environment="test", storage_dir=tmp_path))
    client = TestClient(app)

    jpeg_bytes = _make_jpeg_bytes(96, 72)
    response = client.post(
        "/api/snapshots",
        files={"file": ("snap.jpg", jpeg_bytes, "image/jpeg")},
        data={"capture_mode": "composite"},
    )

    assert response.status_code == 201
    snapshot = response.json()["snapshot"]
    snapshot_uuid = UUID(snapshot["id"])
    assert snapshot["mime_type"] == "image/jpeg"
    assert snapshot["width"] == 96
    assert snapshot["height"] == 72
    assert (tmp_path / "snapshots" / f"{snapshot_uuid}.jpg").is_file()
