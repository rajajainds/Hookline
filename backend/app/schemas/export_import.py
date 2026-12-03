from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class ExportedVibe(BaseModel):
    """Portable vibe record in an export bundle."""

    name: str
    slug: str
    is_builtin: bool = False
    theme: dict[str, Any] | None = None


class ExportedSong(BaseModel):
    """Portable song record keyed by youtube_id."""

    youtube_id: str
    title: str
    artists: list[str]
    language: str
    duration_sec: int
    hook_start_sec: float
    hook_end_sec: float
    energy: int
    embeddable: bool = True
    is_blocked: bool = False
    needs_tuning: bool = False
    vibes: list[str]


class ExportedSet(BaseModel):
    """Portable saved set referencing songs by youtube_id."""

    name: str
    config: dict[str, Any] = Field(default_factory=dict)
    song_youtube_ids: list[str] = Field(default_factory=list)


class ExportBundle(BaseModel):
    """Full library, vibes, saved sets, and settings export document."""

    version: int = 1
    exported_at: datetime
    vibes: list[ExportedVibe] = Field(default_factory=list)
    songs: list[ExportedSong] = Field(default_factory=list)
    sets: list[ExportedSet] = Field(default_factory=list)
    settings: dict[str, Any] = Field(default_factory=dict)


class ImportSummaryResponse(BaseModel):
    """Counts returned after importing an ExportBundle."""

    vibes_created: int
    songs_created: int
    songs_updated: int
    sets_created: int
