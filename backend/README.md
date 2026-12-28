# Air-Canvas AR Backend

Typed FastAPI service for snapshot storage and diagnostics. All camera video and MediaPipe hand/pose inference stay completely in the browser.

## Local Development (`uv`)

```bash
cd backend
uv sync
uv run uvicorn app.main:app --reload
```

## Quality Checks

```bash
uv run ruff check .
uv run ruff format --check .
uv run pytest
```
