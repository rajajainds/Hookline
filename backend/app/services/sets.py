import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import NotFoundError
from app.models import Set, Song
from app.repositories.sets import SetRepository
from app.repositories.songs import SongRepository
from app.schemas.sets import (
    QueueSongItem,
    SetCreateRequest,
    SetDetailResponse,
    SetListResponse,
    SetPreviewRequest,
    SetPreviewResponse,
    SetSummaryItem,
    SetUpdateRequest,
)
from app.services.queue_builder import CandidateSong, QueueFilters, build_queue


def _candidate_to_item(song: CandidateSong) -> QueueSongItem:
    return QueueSongItem(
        id=song.id,
        youtube_id=song.youtube_id,
        title=song.title,
        artists=song.artists,
        hook_start_sec=song.hook_start_sec,
        hook_end_sec=song.hook_end_sec,
        duration_sec=song.duration_sec,
        energy=song.energy,
        vibes=song.vibes,
    )


def _orm_to_item(song: Song) -> QueueSongItem:
    artists = [
        link.artist.name for link in sorted(song.artist_links, key=lambda item: item.position)
    ]
    vibes = sorted(link.vibe.name for link in song.vibe_links)
    return QueueSongItem(
        id=song.id,
        youtube_id=song.youtube_id,
        title=song.title,
        artists=artists,
        hook_start_sec=float(song.hook_start_sec),
        hook_end_sec=float(song.hook_end_sec),
        duration_sec=song.duration_sec,
        energy=song.energy,
        vibes=vibes,
    )


class SetsService:
    """Business logic for queue previews and saved sets CRUD."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.songs = SongRepository(session)
        self.sets = SetRepository(session)

    async def preview_set(self, payload: SetPreviewRequest) -> SetPreviewResponse:
        """Load candidates in one SQL pass and run the pure queue builder."""
        candidates = await self.songs.list_queue_candidates(payload.languages)
        filters = QueueFilters(
            languages=payload.languages,
            vibes=payload.vibes,
            artists=payload.artists,
            energy=payload.energy,
            crowd=payload.crowd,
            limit=payload.limit,
            exclude_ids=set(payload.exclude_ids),
            seed=payload.seed,
        )
        picked, total_candidates = build_queue(candidates, filters)
        return SetPreviewResponse(
            items=[_candidate_to_item(song) for song in picked],
            total_candidates=total_candidates,
        )

    async def list_sets(self, user_id: uuid.UUID | None = None) -> SetListResponse:
        """Return saved sets ordered newest first, scoped to user_id when provided."""
        rows = await self.sets.list_with_counts(user_id=user_id)
        return SetListResponse(
            items=[
                SetSummaryItem(
                    id=set_obj.id,
                    name=set_obj.name,
                    config=set_obj.config,
                    song_count=count,
                    created_at=set_obj.created_at,
                )
                for set_obj, count in rows
            ]
        )

    async def create_set(
        self,
        payload: SetCreateRequest,
        user_id: uuid.UUID | None = None,
    ) -> SetDetailResponse:
        """Persist a new saved set with ordered song IDs and owner."""
        song_map = await self.songs.get_many_with_relations(payload.song_ids)
        valid_ids = [sid for sid in payload.song_ids if sid in song_map]

        set_obj = Set(name=payload.name, config=payload.config, user_id=user_id)
        self.sets.add(set_obj)
        await self.sets.flush()
        target_id = set_obj.id
        await self.sets.replace_items(target_id, valid_ids)
        await self.session.commit()

        self.session.expire_all()
        return await self.get_set(target_id, user_id=user_id)

    async def get_set(
        self,
        set_id: uuid.UUID,
        user_id: uuid.UUID | None = None,
    ) -> SetDetailResponse:
        """Load a saved set, gracefully skipping any songs deleted since save."""
        set_obj = await self.sets.get_with_items(set_id, user_id=user_id)
        if set_obj is None:
            raise NotFoundError(f"Set {set_id} not found.")

        ordered_ids = [item.song_id for item in sorted(set_obj.items, key=lambda i: i.position)]
        song_map = await self.songs.get_many_with_relations(ordered_ids)
        items = [_orm_to_item(song_map[sid]) for sid in ordered_ids if sid in song_map]

        return SetDetailResponse(
            id=set_obj.id,
            name=set_obj.name,
            config=set_obj.config,
            created_at=set_obj.created_at,
            items=items,
        )

    async def update_set(
        self,
        set_id: uuid.UUID,
        payload: SetUpdateRequest,
        user_id: uuid.UUID | None = None,
    ) -> SetDetailResponse:
        """Rename a saved set or replace its config/songs."""
        set_obj = await self.sets.get_with_items(set_id, user_id=user_id)
        if set_obj is None:
            raise NotFoundError(f"Set {set_id} not found.")

        if payload.name is not None:
            set_obj.name = payload.name
        if payload.config is not None:
            set_obj.config = payload.config
        if payload.song_ids is not None:
            song_map = await self.songs.get_many_with_relations(payload.song_ids)
            valid_ids = [sid for sid in payload.song_ids if sid in song_map]
            await self.sets.replace_items(set_obj.id, valid_ids)

        target_id = set_obj.id
        await self.session.commit()
        self.session.expire_all()
        return await self.get_set(target_id, user_id=user_id)

    async def delete_set(self, set_id: uuid.UUID, user_id: uuid.UUID | None = None) -> None:
        """Delete a saved set owned by the caller."""
        set_obj = await self.sets.get_with_items(set_id, user_id=user_id)
        if set_obj is None:
            raise NotFoundError(f"Set {set_id} not found.")
        await self.sets.delete(set_obj)
        await self.session.commit()
