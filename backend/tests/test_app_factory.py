from app.config import Settings
from app.main import create_app


def test_create_app_uses_typed_settings() -> None:
    custom = Settings(app_name="Test Canvas API", environment="test")
    app = create_app(custom)

    assert app.title == "Test Canvas API"
    assert app.state.settings.environment == "test"
    assert app.state.settings.max_snapshot_bytes == 5 * 1024 * 1024
