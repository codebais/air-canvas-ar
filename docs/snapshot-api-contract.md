# Snapshot API Contract & Storage Design

The FastAPI backend stores user-approved canvas snapshots and metadata. Camera capture, MediaPipe hand/pose inference, and Matter.js physics remain completely in the browser.

## 1. Liveness & Diagnostics Endpoints

| Method | Path | Success Status | Response Model | Purpose |
|:---|:---|:---|:---|:---|
| `GET` | `/health/live` | `200 OK` | `HealthLiveResponse` | Confirms API process is alive without touching external storage |

## 2. Snapshot REST API Contract (`/api/v1/snapshots`)

| Method | Path | Request | Success Status | Error Statuses |
|:---|:---|:---|:---|:---|
| `POST` | `/api/v1/snapshots` | `multipart/form-data` (`image` PNG/WebP <= 5 MB + `SnapshotCreateMetadata` fields) | `201 Created` (`SnapshotCreateResponse`) | `400`, `413`, `415`, `422` |
| `GET` | `/api/v1/snapshots` | Query `limit` (`1..50`), `offset` (`>=0`) | `200 OK` (`SnapshotListResponse`) | `422` |
| `GET` | `/api/v1/snapshots/{snapshot_id}` | Path UUID | `200 OK` (`SnapshotResource`) | `404`, `422` |
| `GET` | `/api/v1/snapshots/share/{share_token}` | URL-safe token | `200 OK` (`SnapshotResource`) | `404` |
| `GET` | `/api/v1/snapshots/{snapshot_id}/image` | Path UUID | `200 OK` (`image/png` or `image/webp` bytes) | `404`, `422` |
| `DELETE` | `/api/v1/snapshots/{snapshot_id}` | Path UUID | `204 No Content` | `404`, `422` |

### Error Envelope (`ApiErrorResponse`)

All error responses return structured JSON (`error.code`, `error.message`, optional `request_id`) and never leak stack traces, filesystem paths, or internal tokens.

## 3. Storage & Privacy Design

- **Metadata table (`snapshots`)**:
  - `id`: UUIDv4 primary key
  - `share_token_hash` / `share_token`: high-entropy URL-safe share identifier (kept out of request logs)
  - `storage_key`: server-generated safe filename (`<uuid>.png` or `<uuid>.webp`); client filenames are never used on disk
  - `mime_type`, `byte_size`, `width`, `height`, `capture_mode` (`composite` or `artwork-only`), `title`, `stroke_count`, `physics_body_count`, `created_at` (UTC)
- **Image bytes**: Stored outside source code (`AIR_CANVAS_STORAGE_DIR/snapshots/<storage_key>`), served with `X-Content-Type-Options: nosniff`.
- **Inference separation (`NFR-09`)**: Only explicit, user-confirmed snapshot images are transmitted; continuous webcam frames are never sent to the backend.
