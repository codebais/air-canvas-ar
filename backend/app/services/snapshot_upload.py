from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import Literal
from uuid import uuid4

from fastapi import UploadFile, status
from PIL import Image, ImageOps, UnidentifiedImageError

from app.schemas.snapshot import SnapshotMimeType

UPLOAD_READ_CHUNK_BYTES = 64 * 1024

_ALLOWED_DECLARED_CONTENT_TYPES = frozenset(
    {
        "image/png",
        "image/jpeg",
        "image/jpg",
        "application/octet-stream",
    }
)


class SnapshotUploadServiceError(Exception):
    """Controlled HTTP error raised during bounded upload reading or image validation."""

    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


@dataclass(frozen=True, slots=True)
class ReencodedSnapshot:
    """Validated and safely re-encoded snapshot image bytes."""

    image_bytes: bytes
    mime_type: SnapshotMimeType
    file_extension: Literal["png", "jpg"]
    width: int
    height: int


async def read_upload_bounded(
    upload_file: UploadFile,
    max_bytes: int,
    chunk_size: int = UPLOAD_READ_CHUNK_BYTES,
) -> bytes:
    """Read an uploaded file in chunks and abort immediately if byte limit is exceeded."""
    chunks: list[bytes] = []
    total_bytes = 0

    while True:
        chunk = await upload_file.read(chunk_size)
        if not chunk:
            break
        total_bytes += len(chunk)
        if total_bytes > max_bytes:
            raise SnapshotUploadServiceError(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                code="snapshot_too_large",
                message=f"Snapshot exceeds maximum allowed size of {max_bytes} bytes.",
            )
        chunks.append(chunk)

    if total_bytes == 0:
        raise SnapshotUploadServiceError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="empty_snapshot_file",
            message="Uploaded snapshot file is empty.",
        )

    return b"".join(chunks)


def validate_and_reencode_snapshot(
    raw_bytes: bytes,
    declared_content_type: str | None,
    *,
    max_bytes: int,
    max_width: int,
    max_height: int,
    max_pixels: int,
) -> ReencodedSnapshot:
    """Decode raw bytes as PNG or JPEG, check dimensions, and re-encode cleanly without EXIF."""
    if declared_content_type:
        normalized_ct = declared_content_type.split(";", 1)[0].strip().lower()
        if normalized_ct and normalized_ct not in _ALLOWED_DECLARED_CONTENT_TYPES:
            raise SnapshotUploadServiceError(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                code="unsupported_media_type",
                message="Only PNG and JPEG snapshot images are supported.",
            )

    previous_max_pixels = Image.MAX_IMAGE_PIXELS
    Image.MAX_IMAGE_PIXELS = max_pixels
    try:
        try:
            with Image.open(BytesIO(raw_bytes)) as probe_img:
                detected_format = probe_img.format
                width, height = probe_img.size
                if detected_format not in ("PNG", "JPEG"):
                    raise SnapshotUploadServiceError(
                        status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                        code="unsupported_image_format",
                        message="Decoded file must be a valid PNG or JPEG image.",
                    )
                if width <= 0 or height <= 0 or width > max_width or height > max_height:
                    raise SnapshotUploadServiceError(
                        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                        code="invalid_image_dimensions",
                        message=(
                            f"Image dimensions {width}x{height} exceed allowed "
                            f"maximum {max_width}x{max_height}."
                        ),
                    )
                if width * height > max_pixels:
                    raise SnapshotUploadServiceError(
                        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                        code="image_pixels_exceeded",
                        message="Image pixel area exceeds maximum allowed limit.",
                    )
                probe_img.verify()

            with Image.open(BytesIO(raw_bytes)) as img:
                transposed = ImageOps.exif_transpose(img)
                out_buffer = BytesIO()
                if detected_format == "PNG":
                    clean_img = (
                        transposed
                        if transposed.mode in ("RGB", "RGBA")
                        else transposed.convert("RGBA" if "A" in transposed.getbands() else "RGB")
                    )
                    clean_img.save(out_buffer, format="PNG", optimize=True)
                    mime_type: SnapshotMimeType = "image/png"
                    ext: Literal["png", "jpg"] = "png"
                else:
                    clean_img = (
                        transposed if transposed.mode == "RGB" else transposed.convert("RGB")
                    )
                    clean_img.save(out_buffer, format="JPEG", quality=90)
                    mime_type = "image/jpeg"
                    ext = "jpg"

                clean_width, clean_height = clean_img.size
        except SnapshotUploadServiceError:
            raise
        except Image.DecompressionBombError as exc:
            raise SnapshotUploadServiceError(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                code="image_decompression_bomb",
                message="Image dimensions exceed decompression safety limit.",
            ) from exc
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            raise SnapshotUploadServiceError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="malformed_image_payload",
                message="Uploaded file could not be decoded as a valid PNG or JPEG image.",
            ) from exc
    finally:
        Image.MAX_IMAGE_PIXELS = previous_max_pixels

    reencoded = out_buffer.getvalue()
    if len(reencoded) > max_bytes:
        raise SnapshotUploadServiceError(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            code="snapshot_too_large",
            message=f"Re-encoded snapshot exceeds maximum allowed size of {max_bytes} bytes.",
        )

    return ReencodedSnapshot(
        image_bytes=reencoded,
        mime_type=mime_type,
        file_extension=ext,
        width=clean_width,
        height=clean_height,
    )


def write_snapshot_bytes_safely(
    storage_dir: Path,
    storage_key: str,
    image_bytes: bytes,
) -> Path:
    """Persist re-encoded snapshot bytes under a strictly server-generated relative key."""
    snapshots_root = (storage_dir / "snapshots").resolve()
    snapshots_root.mkdir(parents=True, exist_ok=True)

    target_path = (snapshots_root / storage_key).resolve()
    if not target_path.is_relative_to(snapshots_root):
        raise ValueError("Unsafe storage key resolved outside snapshot directory.")

    temp_path = snapshots_root / f".tmp-{uuid4().hex}"
    temp_path.write_bytes(image_bytes)
    temp_path.replace(target_path)
    return target_path
