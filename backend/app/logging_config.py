import json
import logging
import re
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Any, TextIO
from uuid import uuid4

REQUEST_ID_HEADER = "X-Request-ID"
REQUEST_ID_CTX: ContextVar[str | None] = ContextVar("air_canvas_request_id", default=None)

_REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_CONTROL_CHAR_PATTERN = re.compile(r"[\x00-\x1f\x7f]")
_SHARE_SEGMENT_PATTERN = re.compile(r"(/share/)[^/]+")

_SENSITIVE_FIELD_TOKENS = (
    "authorization",
    "cookie",
    "token",
    "secret",
    "password",
    "api_key",
    "apikey",
    "share_id",
    "image_bytes",
    "raw_body",
)

_EXACT_SENSITIVE_KEYS = frozenset({"file", "image", "body", "payload"})

_SAFE_EXTRA_KEYS = (
    "event",
    "request_id",
    "request_id_generated",
    "method",
    "path",
    "route",
    "status_code",
    "duration_ms",
    "error_type",
)


def sanitize_request_id(raw_value: str | None) -> tuple[str, bool]:
    """Return a safe request ID (propagated if valid, otherwise a fresh UUID hex)."""
    if raw_value is not None:
        candidate = raw_value.strip()
        if _REQUEST_ID_PATTERN.fullmatch(candidate):
            return candidate, False

    return uuid4().hex, True


def sanitize_logged_path(raw_path: str) -> str:
    """Strip query params, control chars, and secret share tokens from logged URL paths."""
    without_query = raw_path.split("?", 1)[0]
    cleaned = _CONTROL_CHAR_PATTERN.sub("", without_query)
    return _SHARE_SEGMENT_PATTERN.sub(r"\1[REDACTED]", cleaned)


def _is_sensitive_key(key: str) -> bool:
    lowered = key.lower()
    if lowered in _EXACT_SENSITIVE_KEYS:
        return True
    return any(marker in lowered for marker in _SENSITIVE_FIELD_TOKENS)


def scrub_log_fields(fields: dict[str, Any]) -> dict[str, Any]:
    """Recursively redact sensitive keys and strip control characters from log metadata."""
    cleaned: dict[str, Any] = {}
    for key, value in fields.items():
        if _is_sensitive_key(key):
            cleaned[key] = "[REDACTED]"
        elif isinstance(value, dict):
            cleaned[key] = scrub_log_fields(value)
        elif isinstance(value, str):
            cleaned[key] = _CONTROL_CHAR_PATTERN.sub(" ", value)
        else:
            cleaned[key] = value
    return cleaned


class JsonLogFormatter(logging.Formatter):
    """Formats structured log records as single-line JSON with secret redaction."""

    def format(self, record: logging.LogRecord) -> str:
        message = _CONTROL_CHAR_PATTERN.sub(" ", record.getMessage())
        event = getattr(record, "event", None) or message

        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "event": event,
            "message": message,
        }

        request_id = getattr(record, "request_id", None) or REQUEST_ID_CTX.get()
        if request_id is not None:
            payload["request_id"] = request_id

        extra_fields: dict[str, Any] = {}
        for key in _SAFE_EXTRA_KEYS:
            if key in ("event", "request_id"):
                continue
            val = getattr(record, key, None)
            if val is not None:
                extra_fields[key] = val

        custom_fields = getattr(record, "fields", None)
        if isinstance(custom_fields, dict):
            extra_fields.update(custom_fields)

        if extra_fields:
            payload.update(scrub_log_fields(extra_fields))

        return json.dumps(payload, separators=(",", ":"), default=str)


class StructuredStreamHandler(logging.StreamHandler[TextIO]):
    """Marker StreamHandler subclass so repeated configure_logging calls stay idempotent."""


def configure_logging(
    level: str = "INFO",
    stream: TextIO | None = None,
) -> logging.Logger:
    """Configure the application logger with JSON structured formatting."""
    app_logger = logging.getLogger("air_canvas")
    numeric_level = getattr(logging, level.upper(), logging.INFO)
    app_logger.setLevel(numeric_level)

    formatter = JsonLogFormatter()
    existing_handlers = [h for h in app_logger.handlers if isinstance(h, StructuredStreamHandler)]

    if existing_handlers:
        handler = existing_handlers[0]
        if stream is not None:
            handler.setStream(stream)
        handler.setFormatter(formatter)
        handler.setLevel(numeric_level)
    else:
        handler = StructuredStreamHandler(stream)
        handler.setFormatter(formatter)
        handler.setLevel(numeric_level)
        app_logger.addHandler(handler)

    return app_logger
