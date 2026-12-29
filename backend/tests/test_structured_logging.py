import json
import logging
from io import StringIO

from fastapi.testclient import TestClient

from app.config import Settings
from app.logging_config import REQUEST_ID_HEADER, configure_logging, scrub_log_fields
from app.main import create_app


def _make_logged_client() -> tuple[TestClient, StringIO, object]:
    app = create_app(Settings(environment="test", log_level="INFO"))
    stream = StringIO()
    configure_logging(level="INFO", stream=stream)
    return TestClient(app, raise_server_exceptions=False), stream, app


def _read_log_events(stream: StringIO) -> list[dict[str, object]]:
    lines = [line.strip() for line in stream.getvalue().splitlines() if line.strip()]
    return [json.loads(line) for line in lines]


def test_valid_request_produces_searchable_json_event_and_propagates_id() -> None:
    client, stream, _ = _make_logged_client()
    response = client.get("/health/live", headers={REQUEST_ID_HEADER: "client-req-007"})

    assert response.status_code == 200
    assert response.headers[REQUEST_ID_HEADER] == "client-req-007"

    events = _read_log_events(stream)
    assert len(events) == 1
    event = events[0]
    assert event["level"] == "INFO"
    assert event["event"] == "http.request.completed"
    assert event["method"] == "GET"
    assert event["route"] == "/health/live"
    assert event["status_code"] == 200
    assert event["request_id"] == "client-req-007"
    assert event["request_id_generated"] is False
    assert isinstance(event["duration_ms"], (int, float))
    assert event["duration_ms"] >= 0


def test_missing_or_unsafe_request_id_generates_clean_uuid() -> None:
    client, stream, _ = _make_logged_client()

    missing = client.get("/health/live")
    generated_id = missing.headers[REQUEST_ID_HEADER]
    assert len(generated_id) == 32

    unsafe = client.get(
        "/health/live",
        headers={REQUEST_ID_HEADER: "bad id with spaces;drop=1"},
    )
    fallback_id = unsafe.headers[REQUEST_ID_HEADER]
    assert len(fallback_id) == 32
    assert fallback_id != "bad id with spaces;drop=1"

    events = _read_log_events(stream)
    assert len(events) == 2
    assert events[0]["request_id"] == generated_id
    assert events[0]["request_id_generated"] is True
    assert events[1]["request_id"] == fallback_id
    assert events[1]["request_id_generated"] is True


def test_validation_422_and_server_500_emit_correlated_safe_logs() -> None:
    client, stream, app = _make_logged_client()

    @app.get("/_test_boom")
    def trigger_boom() -> dict[str, str]:
        raise RuntimeError("secret=super-private-leak")

    invalid = client.get(
        "/api/v1/snapshots/not-a-uuid",
        headers={REQUEST_ID_HEADER: "err-422-corr"},
    )
    assert invalid.status_code == 422
    assert invalid.headers[REQUEST_ID_HEADER] == "err-422-corr"
    assert invalid.json()["error"]["code"] == "validation_error"
    assert invalid.json()["error"]["request_id"] == "err-422-corr"

    failed = client.get("/_test_boom", headers={REQUEST_ID_HEADER: "err-500-corr"})
    assert failed.status_code == 500
    assert failed.headers[REQUEST_ID_HEADER] == "err-500-corr"
    assert failed.json()["error"]["code"] == "internal_server_error"
    assert failed.json()["error"]["request_id"] == "err-500-corr"
    assert "super-private-leak" not in failed.text

    events = _read_log_events(stream)
    assert len(events) == 2

    warn_log, err_log = events
    assert warn_log["level"] == "WARNING"
    assert warn_log["status_code"] == 422
    assert warn_log["request_id"] == "err-422-corr"

    assert err_log["level"] == "ERROR"
    assert err_log["event"] == "http.request.failed"
    assert err_log["status_code"] == 500
    assert err_log["request_id"] == "err-500-corr"
    assert err_log["error_type"] == "RuntimeError"
    assert "super-private-leak" not in stream.getvalue()


def test_logs_never_leak_share_tokens_auth_headers_or_image_bytes() -> None:
    client, stream, _ = _make_logged_client()

    share_res = client.get(
        "/api/v1/snapshots/share/my-secret-share-id-999?token=query-secret",
        headers={"Authorization": "Bearer super-secret-jwt"},
    )
    assert share_res.status_code == 501

    unmatched_share = client.get("/api/v1/snapshots/share/hidden-token-404/typo")
    assert unmatched_share.status_code == 404

    app_logger = logging.getLogger("air_canvas.snapshot")
    app_logger.info(
        "Snapshot upload scrubbed",
        extra={
            "event": "snapshot.upload.checked",
            "fields": {
                "share_token": "secret-share-token-abc",
                "image_bytes": b"\x89PNG\r\n",
                "nested": {"authorization": "Bearer xyz", "width": 960},
            },
        },
    )

    raw_output = stream.getvalue()
    assert "my-secret-share-id-999" not in raw_output
    assert "query-secret" not in raw_output
    assert "super-secret-jwt" not in raw_output
    assert "hidden-token-404" not in raw_output
    assert "secret-share-token-abc" not in raw_output
    assert "Bearer xyz" not in raw_output

    events = _read_log_events(stream)
    assert events[0]["path"] == "/api/v1/snapshots/share/[REDACTED]"
    assert events[1]["path"] == "/api/v1/snapshots/share/[REDACTED]/typo"
    assert events[2]["share_token"] == "[REDACTED]"
    assert events[2]["image_bytes"] == "[REDACTED]"
    assert events[2]["nested"] == {"authorization": "[REDACTED]", "width": 960}

    assert scrub_log_fields({"file": b"png", "safe_count": 3}) == {
        "file": "[REDACTED]",
        "safe_count": 3,
    }
