import asyncio
from io import BytesIO
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings
from app.main import create_app
from app.services.snapshot_upload import (
    SnapshotUploadServiceError,
    read_upload_bounded,
    write_snapshot_bytes_safely,
)


def _encode_image(image_format: str, size: tuple[int, int] = (32, 24)) -> bytes:
    mode = "RGBA" if image_format in ("PNG", "WEBP") else "RGB"
    img = Image.new(mode, size, (30, 144, 255))
    buf = BytesIO()
    img.save(buf, format=image_format)
    return buf.getvalue()


class _FakeChunkedUpload:
    """Simulates a huge incoming stream to verify bounded reads abort early."""

    def __init__(self, chunk_size: int, total_chunks: int) -> None:
        self._chunk = b"x" * chunk_size
        self._remaining = total_chunks
        self.read_calls = 0

    async def read(self, _size: int = -1) -> bytes:
        if self._remaining <= 0:
            return b""
        self.read_calls += 1
        self._remaining -= 1
        return self._chunk


def test_bounded_stream_read_aborts_before_consuming_excess_chunks() -> None:
    fake_upload = _FakeChunkedUpload(chunk_size=512, total_chunks=20)

    with pytest.raises(SnapshotUploadServiceError) as exc_info:
        asyncio.run(read_upload_bounded(fake_upload, max_bytes=1024, chunk_size=512))  # type: ignore[arg-type]

    assert exc_info.value.status_code == 413
    assert exc_info.value.code == "snapshot_too_large"
    # Reads chunks 1 (512B), 2 (1024B), and aborts on chunk 3 (1536B) without reading chunks 4..20
    assert fake_upload.read_calls == 3


def test_rejects_oversized_and_empty_uploads_without_writing_files(tmp_path: Path) -> None:
    app = create_app(Settings(environment="test", storage_dir=tmp_path, max_snapshot_bytes=512))
    client = TestClient(app)

    oversized_png = _encode_image("PNG", size=(256, 256))
    assert len(oversized_png) > 512

    res_large = client.post(
        "/api/v1/snapshots",
        files={"file": ("big.png", oversized_png, "image/png")},
        headers={"X-Request-ID": "req-oversize-413"},
    )
    assert res_large.status_code == 413
    assert res_large.json()["error"]["code"] == "snapshot_too_large"
    assert res_large.json()["error"]["request_id"] == "req-oversize-413"

    res_empty = client.post(
        "/api/v1/snapshots",
        files={"file": ("empty.png", b"", "image/png")},
        headers={"X-Request-ID": "req-empty-400"},
    )
    assert res_empty.status_code == 400
    assert res_empty.json()["error"]["code"] == "empty_snapshot_file"
    assert res_empty.json()["error"]["request_id"] == "req-empty-400"

    snapshots_dir = tmp_path / "snapshots"
    assert not snapshots_dir.exists() or list(snapshots_dir.iterdir()) == []


def test_rejects_wrong_declared_mime_and_spoofed_formats(tmp_path: Path) -> None:
    app = create_app(Settings(environment="test", storage_dir=tmp_path))
    client = TestClient(app)

    # 1. Explicit non-image or SVG MIME type blocked with 415
    svg_res = client.post(
        "/api/v1/snapshots",
        files={"file": ("icon.svg", b"<svg></svg>", "image/svg+xml")},
    )
    assert svg_res.status_code == 415
    assert svg_res.json()["error"]["code"] == "unsupported_media_type"

    # 2. Real GIF disguised with fake image/png Content-Type & .png filename rejected by decoder
    gif_bytes = _encode_image("GIF")
    spoofed_gif = client.post(
        "/api/v1/snapshots",
        files={"file": ("evil.png", gif_bytes, "image/png")},
    )
    assert spoofed_gif.status_code == 415
    assert spoofed_gif.json()["error"]["code"] == "unsupported_image_format"

    # 3. Valid WebP disguised as JPEG rejected because only PNG/JPEG are permitted
    webp_bytes = _encode_image("WEBP")
    spoofed_webp = client.post(
        "/api/v1/snapshots",
        files={"file": ("photo.jpg", webp_bytes, "image/jpeg")},
    )
    assert spoofed_webp.status_code == 415
    assert spoofed_webp.json()["error"]["code"] == "unsupported_image_format"


def test_rejects_malformed_and_truncated_image_payloads(tmp_path: Path) -> None:
    app = create_app(Settings(environment="test", storage_dir=tmp_path))
    client = TestClient(app)

    garbage_res = client.post(
        "/api/v1/snapshots",
        files={"file": ("broken.png", b"not-an-image-payload", "image/png")},
    )
    assert garbage_res.status_code == 400
    assert garbage_res.json()["error"]["code"] == "malformed_image_payload"

    png_bytes = _encode_image("PNG", size=(64, 64))
    truncated_png = png_bytes[: len(png_bytes) // 2]
    truncated_res = client.post(
        "/api/v1/snapshots",
        files={"file": ("cut.png", truncated_png, "image/png")},
    )
    assert truncated_res.status_code == 400
    assert truncated_res.json()["error"]["code"] == "malformed_image_payload"


def test_rejects_oversized_dimensions_pixel_bombs_and_bad_metadata(tmp_path: Path) -> None:
    app = create_app(
        Settings(
            environment="test",
            storage_dir=tmp_path,
            max_snapshot_width=100,
            max_snapshot_height=100,
            max_snapshot_pixels=2500,
        )
    )
    client = TestClient(app)

    # Exceeds max width (150 > 100)
    too_wide = _encode_image("PNG", size=(150, 10))
    res_wide = client.post(
        "/api/v1/snapshots",
        files={"file": ("wide.png", too_wide, "image/png")},
    )
    assert res_wide.status_code == 422
    assert res_wide.json()["error"]["code"] == "invalid_image_dimensions"

    # Within single dimension bounds (60 <= 100) but exceeds pixel area budget (3600 > 2500)
    too_many_pixels = _encode_image("PNG", size=(60, 60))
    res_pixels = client.post(
        "/api/v1/snapshots",
        files={"file": ("area.png", too_many_pixels, "image/png")},
    )
    assert res_pixels.status_code == 422
    assert res_pixels.json()["error"]["code"] == "image_pixels_exceeded"

    # Invalid capture_mode form field fails validation before writing anything
    valid_small = _encode_image("PNG", size=(20, 20))
    res_bad_meta = client.post(
        "/api/v1/snapshots",
        files={"file": ("ok.png", valid_small, "image/png")},
        data={"capture_mode": "live-webcam-stream"},
    )
    assert res_bad_meta.status_code == 422


def test_prevents_user_controlled_storage_paths(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="outside snapshot directory"):
        write_snapshot_bytes_safely(tmp_path, "../../escaped.png", b"bytes")
