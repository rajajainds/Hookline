import uuid
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import DomainValidationError, NotFoundError, SongExistsError
from app.models import HookVote, Song
from app.repositories.artists import ArtistRepository
from app.repositories.songs import SongRepository
from app.repositories.vibes import VibeRepository
from app.schemas.songs import (
    SongCreate,
    SongHookUpdate,
    SongListResponse,
    SongResponse,
    SongUpdate,
)
from app.services.hook_tuning import apply_vote


def _validate_hook_bounds(
    start_sec: Decimal,
    end_sec: Decimal,
    duration_sec: int,
) -> None:
    """Enforce FR-LIB-05 hook timing constraints with field-level errors."""
    fields: dict[str, str] = {}
    if start_sec < 0:
        fields["hook_start_sec"] = "Hook start must be at least 0 seconds."
    if end_sec < start_sec + Decimal("5"):
        fields["hook_end_sec"] = "Must be at least 5 seconds after the start."
    elif end_sec > Decimal(duration_sec):
        fields["hook_end_sec"] = "Must not exceed song duration."
    if fields:
        raise DomainValidationError(fields=fields)


def _to_response(song: Song) -> SongResponse:
    """Map an ORM Song with loaded relations into a SongResponse schema."""
    artists = [
        link.artist.name for link in sorted(song.artist_links, key=lambda item: item.position)
    ]
    vibes = sorted(link.vibe.name for link in song.vibe_links)
    return SongResponse(
        id=song.id,
        youtube_id=song.youtube_id,
        title=song.title,
        artists=artists,
        language=song.language,
        duration_sec=song.duration_sec,
        hook_start_sec=float(song.hook_start_sec),
        hook_end_sec=float(song.hook_end_sec),
        energy=song.energy,
        embeddable=song.embeddable,
        is_blocked=song.is_blocked,
        needs_tuning=song.needs_tuning,
        vibes=vibes,
        created_at=song.created_at,
        updated_at=song.updated_at,
    )


class SongsService:
    """Business logic for song CRUD, hook corrections, and blocking."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.songs = SongRepository(session)
        self.artists = ArtistRepository(session)
        self.vibes = VibeRepository(session)

    async def list_songs(
        self,
        *,
        q: str | None = None,
        language: str | None = None,
        vibe: str | None = None,
        artist: str | None = None,
        blocked: bool | None = None,
        needs_tuning: bool | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> SongListResponse:
        """List songs matching optional library filters."""
        rows, total = await self.songs.list_filtered(
            q=q,
            language=language,
            vibe=vibe,
            artist=artist,
            blocked=blocked,
            needs_tuning=needs_tuning,
            limit=limit,
            offset=offset,
        )
        return SongListResponse(
            items=[_to_response(song) for song in rows],
            total=total,
            limit=limit,
            offset=offset,
        )

    async def get_song(self, song_id: uuid.UUID) -> SongResponse:
        """Return a single song or raise NotFoundError."""
        song = await self.songs.get_with_relations(song_id)
        if song is None:
            raise NotFoundError(f"Song {song_id} not found.")
        return _to_response(song)

    async def create_song(self, payload: SongCreate) -> SongResponse:
        """Create a song, upsert artists, link/create vibes in one transaction."""
        _validate_hook_bounds(payload.hook_start_sec, payload.hook_end_sec, payload.duration_sec)

        existing = await self.songs.get_by_youtube_id(payload.youtube_id)
        if existing is not None:
            raise SongExistsError(payload.youtube_id, str(existing.id))

        song = Song(
            youtube_id=payload.youtube_id,
            title=payload.title,
            language=payload.language,
            duration_sec=payload.duration_sec,
            hook_start_sec=payload.hook_start_sec,
            hook_end_sec=payload.hook_end_sec,
            energy=payload.energy,
            embeddable=payload.embeddable,
            needs_tuning=payload.needs_tuning,
        )
        self.songs.add(song)
        await self.songs.flush()
        target_id = song.id

        artists = await self.artists.upsert_many(payload.artists)
        vibes = await self.vibes.get_or_create_many(payload.vibes)
        await self.songs.replace_artists(target_id, artists)
        await self.songs.replace_vibes(target_id, vibes)
        await self.session.commit()

        self.session.expire_all()
        created = await self.songs.get_with_relations(target_id)
        assert created is not None
        return _to_response(created)

    async def update_song(self, song_id: uuid.UUID, payload: SongUpdate) -> SongResponse:
        """Partially update song metadata, artists, vibes, and hook bounds."""
        song = await self.songs.get_with_relations(song_id)
        if song is None:
            raise NotFoundError(f"Song {song_id} not found.")

        next_duration = (
            payload.duration_sec if payload.duration_sec is not None else song.duration_sec
        )
        next_start = (
            payload.hook_start_sec if payload.hook_start_sec is not None else song.hook_start_sec
        )
        next_end = payload.hook_end_sec if payload.hook_end_sec is not None else song.hook_end_sec
        _validate_hook_bounds(next_start, next_end, next_duration)

        if payload.title is not None:
            song.title = payload.title
        if payload.language is not None:
            song.language = payload.language
        song.duration_sec = next_duration
        song.hook_start_sec = next_start
        song.hook_end_sec = next_end
        if payload.energy is not None:
            song.energy = payload.energy
        if payload.embeddable is not None:
            song.embeddable = payload.embeddable
        if payload.is_blocked is not None:
            song.is_blocked = payload.is_blocked
        if payload.needs_tuning is not None:
            song.needs_tuning = payload.needs_tuning
        song.updated_at = datetime.now(UTC)

        target_id = song.id
        if payload.artists is not None:
            artists = await self.artists.upsert_many(payload.artists)
            await self.songs.replace_artists(target_id, artists)
        if payload.vibes is not None:
            vibes = await self.vibes.get_or_create_many(payload.vibes)
            await self.songs.replace_vibes(target_id, vibes)

        await self.session.commit()
        self.session.expire_all()
        updated = await self.songs.get_with_relations(target_id)
        assert updated is not None
        return _to_response(updated)

    async def delete_song(self, song_id: uuid.UUID) -> None:
        """Delete a song and cascade its relation rows."""
        song = await self.songs.get_by_id(song_id)
        if song is None:
            raise NotFoundError(f"Song {song_id} not found.")
        await self.songs.delete(song)
        await self.session.commit()

    async def update_hook(self, song_id: uuid.UUID, payload: SongHookUpdate) -> SongResponse:
        """Validate hook vote, insert hook_votes row, and update the song."""
        song = await self.songs.get_with_relations(song_id)
        if song is None:
            raise NotFoundError(f"Song {song_id} not found.")

        _validate_hook_bounds(payload.start_sec, payload.end_sec, song.duration_sec)
        result = apply_vote(
            current_start=song.hook_start_sec,
            current_end=song.hook_end_sec,
            current_needs_tuning=song.needs_tuning,
            new_start=payload.start_sec,
            new_end=payload.end_sec,
            kind=payload.kind,
        )

        target_id = song.id
        self.songs.add_hook_vote(
            HookVote(
                song_id=target_id,
                start_sec=payload.start_sec,
                end_sec=payload.end_sec,
                kind=payload.kind,
            )
        )
        song.hook_start_sec = result.start_sec
        song.hook_end_sec = result.end_sec
        song.needs_tuning = result.needs_tuning
        song.updated_at = datetime.now(UTC)

        await self.session.commit()
        self.session.expire_all()
        updated = await self.songs.get_with_relations(target_id)
        assert updated is not None
        return _to_response(updated)

    async def set_blocked(self, song_id: uuid.UUID, blocked: bool) -> SongResponse:
        """Flag or unflag a song as blocked from set selection."""
        song = await self.songs.get_with_relations(song_id)
        if song is None:
            raise NotFoundError(f"Song {song_id} not found.")
        target_id = song.id
        song.is_blocked = blocked
        song.updated_at = datetime.now(UTC)
        await self.session.commit()
        self.session.expire_all()
        updated = await self.songs.get_with_relations(target_id)
        assert updated is not None
        return _to_response(updated)
