from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings for the Air-Canvas AR backend service."""

    app_name: str = "Air-Canvas AR API"
    app_version: str = "0.1.0"
    environment: Literal["development", "test", "production"] = "development"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    allowed_origins: tuple[str, ...] = Field(
        default=("http://localhost:5173", "http://127.0.0.1:5173"),
    )
    max_snapshot_bytes: int = Field(default=5 * 1024 * 1024, gt=0)
    max_snapshot_width: int = Field(default=4096, gt=0)
    max_snapshot_height: int = Field(default=4096, gt=0)
    max_snapshot_pixels: int = Field(default=4096 * 4096, gt=0)
    storage_dir: Path = Path("./storage")

    model_config = SettingsConfigDict(
        env_prefix="AIR_CANVAS_",
        env_file=".env",
        extra="ignore",
    )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached backend application settings."""
    return Settings()
