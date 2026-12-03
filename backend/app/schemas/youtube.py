from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.songs import SongResponse


class YouTubeResolveRequest(BaseModel):
    """Request payload for resolving a YouTube or YouTube Music URL."""

    model_config = ConfigDict(extra="forbid")

    url: str = Field(min_length=1, max_length=2048)


class YouTubeResolveResponse(BaseModel):
    """Resolved metadata returned to the Add Song dialog."""

    kind: Literal["video", "playlist"]
    youtube_id: str | None = None
    playlist_id: str | None = None
    title: str | None = None
    channel: str | None = None
    duration_sec: int | None = None
    embeddable: bool | None = None
    provider: Literal["data_api", "oembed", "url_only"]


class PlaylistImportRequest(BaseModel):
    """Request payload for importing a playlist into draft songs."""

    model_config = ConfigDict(extra="forbid")

    url: str = Field(min_length=1, max_length=2048)
    language: str = Field(min_length=1, max_length=60)
    vibes: list[str] = Field(min_length=1, max_length=10)

    @field_validator("language")
    @classmethod
    def strip_language(cls, value: str) -> str:
        """Trim surrounding whitespace and reject blank language."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Language is required.")
        return cleaned


class PlaylistImportResponse(BaseModel):
    """Result summary for a playlist import."""

    imported: int
    skipped: int
    songs: list[SongResponse]
