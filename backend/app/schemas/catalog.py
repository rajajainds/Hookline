import uuid
from typing import Any

from pydantic import BaseModel, Field, field_validator


class VibeCreate(BaseModel):
    """Request payload for creating a custom vibe."""

    name: str = Field(min_length=1)
    theme: dict[str, Any] | None = None

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        """Trim surrounding whitespace and reject blank names."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Vibe name is required.")
        return cleaned


class VibeUpdate(BaseModel):
    """Request payload for renaming a vibe or setting its future theme."""

    name: str | None = Field(default=None, min_length=1)
    theme: dict[str, Any] | None = None

    @field_validator("name")
    @classmethod
    def strip_optional_name(cls, value: str | None) -> str | None:
        """Trim name when provided and reject blank strings."""
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Vibe name cannot be blank.")
        return cleaned


class VibeResponse(BaseModel):
    """Vibe item with playable song count."""

    id: uuid.UUID
    name: str
    slug: str
    is_builtin: bool
    theme: dict[str, Any] | None = None
    song_count: int


class VibeListResponse(BaseModel):
    """List of vibes with counts."""

    items: list[VibeResponse]


class LanguageResponse(BaseModel):
    """Distinct playable language with song count."""

    language: str
    song_count: int


class LanguageListResponse(BaseModel):
    """List of available languages with counts."""

    items: list[LanguageResponse]


class ArtistResponse(BaseModel):
    """Artist item with matching playable song count."""

    id: uuid.UUID
    name: str
    song_count: int


class ArtistListResponse(BaseModel):
    """List of artists with counts."""

    items: list[ArtistResponse]


class SettingsPayload(BaseModel):
    """Application settings persisted in the settings table."""

    crossfade_sec: int = Field(ge=2, le=10)
    volume: int = Field(ge=0, le=100)
    display_name: str = Field(min_length=1)

    @field_validator("display_name")
    @classmethod
    def strip_display_name(cls, value: str) -> str:
        """Trim display name and ensure it is not blank."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Display name is required.")
        return cleaned
