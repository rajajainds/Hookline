import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from app.models.enums import PlayEventKind


class SetPreviewRequest(BaseModel):
    """Wizard criteria posted to POST /api/sets/preview."""

    languages: list[str] = Field(min_length=1)
    vibes: list[str] = Field(default_factory=list)
    artists: list[str] = Field(default_factory=list)
    energy: Literal["only_bangers", "peak", "warming_up"] = "peak"
    crowd: Literal["small", "medium", "20+"] = "medium"
    limit: int = Field(default=30, ge=1, le=100)
    exclude_ids: list[uuid.UUID] = Field(default_factory=list)
    seed: int | None = None


class QueueSongItem(BaseModel):
    """Track item returned in a set preview or saved set."""

    id: uuid.UUID
    youtube_id: str
    title: str
    artists: list[str]
    hook_start_sec: float
    hook_end_sec: float
    duration_sec: int
    energy: int
    vibes: list[str] = Field(default_factory=list)


class SetPreviewResponse(BaseModel):
    """Queue preview result with matching candidate total."""

    items: list[QueueSongItem]
    total_candidates: int


class SetCreateRequest(BaseModel):
    """Payload to save a set from Tonight's set or End screen."""

    name: str = Field(min_length=1)
    config: dict[str, Any] = Field(default_factory=dict)
    song_ids: list[uuid.UUID] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        """Trim set name and reject blank names."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Set name is required.")
        return cleaned


class SetUpdateRequest(BaseModel):
    """Partial update payload for renaming or updating a saved set."""

    name: str | None = Field(default=None, min_length=1)
    config: dict[str, Any] | None = None
    song_ids: list[uuid.UUID] | None = None

    @field_validator("name")
    @classmethod
    def strip_optional_name(cls, value: str | None) -> str | None:
        """Trim set name when provided."""
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Set name cannot be blank.")
        return cleaned


class SetSummaryItem(BaseModel):
    """Saved set metadata shown on My sets."""

    id: uuid.UUID
    name: str
    config: dict[str, Any]
    song_count: int
    created_at: datetime


class SetListResponse(BaseModel):
    """List of saved sets."""

    items: list[SetSummaryItem]


class SetDetailResponse(BaseModel):
    """Full saved set including ordered playable songs."""

    id: uuid.UUID
    name: str
    config: dict[str, Any]
    created_at: datetime
    items: list[QueueSongItem]


class SessionCreateRequest(BaseModel):
    """Request payload for starting a live playback session."""

    set_id: uuid.UUID | None = None
    song_ids: list[uuid.UUID] = Field(default_factory=list)
    config: dict[str, Any] = Field(default_factory=dict)


class SessionResponse(BaseModel):
    """Live playback session state."""

    id: uuid.UUID
    set_id: uuid.UUID | None
    config: dict[str, Any]
    started_at: datetime
    ended_at: datetime | None


class SessionEventCreate(BaseModel):
    """Playback event logged by the live player."""

    song_id: uuid.UUID
    event: PlayEventKind
    at_sec: float | None = None


class SessionEventResponse(BaseModel):
    """Serialized playback event."""

    id: uuid.UUID
    session_id: uuid.UUID
    song_id: uuid.UUID
    event: PlayEventKind
    at_sec: float | None
    created_at: datetime


class SessionSummarySong(BaseModel):
    """Track summary item on the End screen."""

    song_id: uuid.UUID
    youtube_id: str | None
    title: str
    artists: list[str]
    status: Literal["played", "skipped", "removed", "queued"]


class SessionSummaryResponse(BaseModel):
    """End screen summary with played/skipped counts and ordered song statuses."""

    session_id: uuid.UUID
    started_at: datetime
    ended_at: datetime | None
    played_count: int
    skipped_count: int
    items: list[SessionSummarySong]
