import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import HookVoteKind


def _clean_nonempty_list(values: list[str], field_label: str) -> list[str]:
    """Trim strings, reject blanks, and deduplicate while preserving order."""
    seen: set[str] = set()
    cleaned: list[str] = []
    for raw in values:
        item = raw.strip()
        if not item:
            continue
        key = item.lower()
        if key not in seen:
            seen.add(key)
            cleaned.append(item)
    if not cleaned:
        raise ValueError(f"At least one {field_label} is required.")
    return cleaned


class SongCreate(BaseModel):
    """Request payload for creating a song."""

    model_config = ConfigDict(extra="forbid")

    youtube_id: str = Field(min_length=11, max_length=11, pattern=r"^[A-Za-z0-9_-]{11}$")
    title: str = Field(min_length=1, max_length=200)
    artists: list[str] = Field(min_length=1, max_length=15)
    language: str = Field(min_length=1, max_length=60)
    duration_sec: int = Field(gt=0, le=43200)
    hook_start_sec: Decimal = Field(ge=0)
    hook_end_sec: Decimal
    energy: int = Field(default=2, ge=1, le=3)
    vibes: list[str] = Field(min_length=1, max_length=15)
    embeddable: bool = True
    needs_tuning: bool = False

    @field_validator("youtube_id", "title", "language")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        """Trim surrounding whitespace and ensure text is non-empty."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Value must not be blank.")
        return cleaned

    @field_validator("artists")
    @classmethod
    def clean_artists(cls, value: list[str]) -> list[str]:
        """Validate at least one non-empty artist name."""
        return _clean_nonempty_list(value, "artist")

    @field_validator("vibes")
    @classmethod
    def clean_vibes(cls, value: list[str]) -> list[str]:
        """Validate at least one non-empty vibe name."""
        return _clean_nonempty_list(value, "vibe")


class SongUpdate(BaseModel):
    """Partial update payload for editing an existing song."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    artists: list[str] | None = Field(default=None, min_length=1, max_length=15)
    language: str | None = Field(default=None, min_length=1, max_length=60)
    duration_sec: int | None = Field(default=None, gt=0, le=43200)
    hook_start_sec: Decimal | None = Field(default=None, ge=0)
    hook_end_sec: Decimal | None = None
    energy: int | None = Field(default=None, ge=1, le=3)
    vibes: list[str] | None = Field(default=None, min_length=1)
    embeddable: bool | None = None
    is_blocked: bool | None = None
    needs_tuning: bool | None = None

    @field_validator("title", "language")
    @classmethod
    def strip_optional_text(cls, value: str | None) -> str | None:
        """Trim optional text fields when provided."""
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Value must not be blank.")
        return cleaned

    @field_validator("artists")
    @classmethod
    def clean_optional_artists(cls, value: list[str] | None) -> list[str] | None:
        """Validate artists when provided."""
        return None if value is None else _clean_nonempty_list(value, "artist")

    @field_validator("vibes")
    @classmethod
    def clean_optional_vibes(cls, value: list[str] | None) -> list[str] | None:
        """Validate vibes when provided."""
        return None if value is None else _clean_nonempty_list(value, "vibe")


class SongHookUpdate(BaseModel):
    """Request payload for recording a hook adjustment or tune vote."""

    model_config = ConfigDict(extra="forbid")

    start_sec: Decimal = Field(ge=0)
    end_sec: Decimal
    kind: HookVoteKind


class SongBlockedUpdate(BaseModel):
    """Request payload for blocking or unblocking a song."""

    model_config = ConfigDict(extra="forbid")

    blocked: bool


class SongResponse(BaseModel):
    """Serialized song with ordered artists and vibes."""

    id: uuid.UUID
    youtube_id: str
    title: str
    artists: list[str]
    language: str
    duration_sec: int
    hook_start_sec: float
    hook_end_sec: float
    energy: int
    embeddable: bool
    is_blocked: bool
    needs_tuning: bool
    vibes: list[str]
    created_at: datetime
    updated_at: datetime


class SongListResponse(BaseModel):
    """Paginated list of songs returned by GET /api/songs."""

    items: list[SongResponse]
    total: int
    limit: int
    offset: int
