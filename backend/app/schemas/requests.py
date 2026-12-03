import uuid
from datetime import datetime
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import RequestStatus


class SongRequestCreate(BaseModel):
    """Request payload for logging a missing song."""

    model_config = ConfigDict(extra="forbid")

    title_text: str = Field(min_length=1, max_length=200)
    artist_text: str | None = Field(default=None, max_length=200)
    song_url: str | None = Field(default=None, max_length=2048)

    @field_validator("title_text")
    @classmethod
    def strip_title(cls, value: str) -> str:
        """Trim title_text and ensure it is not blank."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Song title is required.")
        return cleaned

    @field_validator("artist_text")
    @classmethod
    def strip_artist(cls, value: str | None) -> str | None:
        """Trim optional artist_text."""
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("song_url")
    @classmethod
    def strip_url(cls, value: str | None) -> str | None:
        """Trim optional song_url and allow only http/https URLs."""
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        parsed = urlparse(cleaned)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc or "@" in parsed.netloc:
            raise ValueError("Enter a valid http or https song link.")
        return cleaned


class SongRequestUpdate(BaseModel):
    """Request payload for updating request triage status."""

    model_config = ConfigDict(extra="forbid")

    status: RequestStatus


class SongRequestResponse(BaseModel):
    """Serialized song request."""

    id: uuid.UUID
    title_text: str
    artist_text: str | None
    song_url: str | None
    status: RequestStatus
    created_at: datetime


class SongRequestListResponse(BaseModel):
    """List of missing song requests."""

    items: list[SongRequestResponse]
