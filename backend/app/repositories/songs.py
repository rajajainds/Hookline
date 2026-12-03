import uuid

from sqlalchemy import Float, cast, delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import Artist, HookVote, Song, SongArtist, SongVibe, Vibe
from app.repositories.base import BaseRepository
from app.services.queue_builder import CandidateSong


class SongRepository(BaseRepository[Song]):
    """Data access helpers for songs and their relations."""

    def __init__(self, session: AsyncSession) -> None:
        super().__init__(session, Song)

    def _with_relations(self):
        return (
            selectinload(Song.artist_links).joinedload(SongArtist.artist),
            selectinload(Song.vibe_links).joinedload(SongVibe.vibe),
        )

    async def get_with_relations(self, song_id: uuid.UUID) -> Song | None:
        """Fetch a song with artists and vibes eagerly loaded."""
        stmt = select(Song).where(Song.id == song_id).options(*self._with_relations())
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_by_youtube_id(self, youtube_id: str) -> Song | None:
        """Look up a song by its unique 11-character YouTube ID."""
        stmt = select(Song).where(Song.youtube_id == youtube_id)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_filtered(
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
    ) -> tuple[list[Song], int]:
        """Return filtered songs (with eager relations) and total matching count."""
        stmt = select(Song)

        if q:
            pattern = f"%{q.strip()}%"
            stmt = stmt.where(
                or_(
                    Song.title.ilike(pattern),
                    Song.artist_links.any(SongArtist.artist.has(Artist.name.ilike(pattern))),
                )
            )
        if language:
            stmt = stmt.where(func.lower(Song.language) == language.strip().lower())
        if vibe:
            vibe_norm = vibe.strip().lower()
            stmt = stmt.where(
                Song.vibe_links.any(
                    SongVibe.vibe.has(
                        or_(func.lower(Vibe.name) == vibe_norm, Vibe.slug == vibe_norm)
                    )
                )
            )
        if artist:
            artist_norm = artist.strip().lower()
            stmt = stmt.where(
                Song.artist_links.any(SongArtist.artist.has(func.lower(Artist.name) == artist_norm))
            )
        if blocked is not None:
            stmt = stmt.where(Song.is_blocked.is_(blocked))
        if needs_tuning is not None:
            stmt = stmt.where(Song.needs_tuning.is_(needs_tuning))

        rows_stmt = (
            select(Song, func.count(Song.id).over().label("_total"))
            .where(Song.id.in_(select(stmt.with_only_columns(Song.id).subquery().c.id)))
            .options(*self._with_relations())
            .order_by(Song.created_at.desc(), Song.title.asc())
            .limit(limit)
            .offset(offset)
        )
        result_rows = (await self.session.execute(rows_stmt)).all()
        if result_rows:
            rows = [row[0] for row in result_rows]
            total = int(result_rows[0][1])
        else:
            rows = []
            if offset > 0:
                count_stmt = select(func.count()).select_from(stmt.subquery())
                total = int((await self.session.execute(count_stmt)).scalar_one())
            else:
                total = 0
        return rows, total

    async def replace_artists(self, song_id: uuid.UUID, artists: list[Artist]) -> None:
        """Replace ordered artist links for a song."""
        await self.session.execute(delete(SongArtist).where(SongArtist.song_id == song_id))
        for position, artist in enumerate(artists):
            self.session.add(SongArtist(song_id=song_id, artist_id=artist.id, position=position))

    async def replace_vibes(self, song_id: uuid.UUID, vibes: list[Vibe]) -> None:
        """Replace vibe links for a song."""
        await self.session.execute(delete(SongVibe).where(SongVibe.song_id == song_id))
        for vibe in vibes:
            self.session.add(SongVibe(song_id=song_id, vibe_id=vibe.id))

    def add_hook_vote(self, vote: HookVote) -> HookVote:
        """Stage a new hook vote row."""
        self.session.add(vote)
        return vote

    async def list_languages_with_counts(self) -> list[tuple[str, int]]:
        """List distinct languages and their playable song counts."""
        stmt = (
            select(Song.language, func.count(Song.id))
            .where(Song.is_blocked.is_(False), Song.embeddable.is_(True))
            .group_by(Song.language)
            .order_by(func.count(Song.id).desc(), Song.language.asc())
        )
        rows = (await self.session.execute(stmt)).all()
        return [(str(lang), int(count)) for lang, count in rows]

    async def list_queue_candidates(self, languages: list[str]) -> list[CandidateSong]:
        """Load playable candidate projections in one filtered Postgres pass for NFR-01 speed."""
        lowered = [lang.strip().lower() for lang in languages if lang.strip()]
        if not lowered:
            return []

        filtered_songs = (
            select(
                Song.id,
                Song.youtube_id,
                Song.title,
                Song.language,
                Song.duration_sec,
                cast(Song.hook_start_sec, Float).label("hook_start_sec"),
                cast(Song.hook_end_sec, Float).label("hook_end_sec"),
                Song.energy,
                Song.needs_tuning,
            )
            .where(
                Song.is_blocked.is_(False),
                Song.embeddable.is_(True),
                func.lower(Song.language).in_(lowered),
            )
            .cte("filtered_songs")
        )

        artist_agg = (
            select(
                SongArtist.song_id.label("song_id"),
                func.array_agg(Artist.name).label("artists"),
            )
            .select_from(SongArtist)
            .join(filtered_songs, filtered_songs.c.id == SongArtist.song_id)
            .join(Artist, Artist.id == SongArtist.artist_id)
            .group_by(SongArtist.song_id)
            .subquery()
        )

        vibe_agg = (
            select(
                SongVibe.song_id.label("song_id"),
                func.array_agg(Vibe.name).label("vibes"),
            )
            .select_from(SongVibe)
            .join(filtered_songs, filtered_songs.c.id == SongVibe.song_id)
            .join(Vibe, Vibe.id == SongVibe.vibe_id)
            .group_by(SongVibe.song_id)
            .subquery()
        )

        stmt = (
            select(
                filtered_songs.c.id,
                filtered_songs.c.youtube_id,
                filtered_songs.c.title,
                filtered_songs.c.language,
                filtered_songs.c.duration_sec,
                filtered_songs.c.hook_start_sec,
                filtered_songs.c.hook_end_sec,
                filtered_songs.c.energy,
                filtered_songs.c.needs_tuning,
                artist_agg.c.artists,
                vibe_agg.c.vibes,
            )
            .select_from(filtered_songs)
            .outerjoin(artist_agg, artist_agg.c.song_id == filtered_songs.c.id)
            .outerjoin(vibe_agg, vibe_agg.c.song_id == filtered_songs.c.id)
        )

        rows = (await self.session.execute(stmt)).all()
        return [
            CandidateSong(
                id=sid,
                youtube_id=yt_id,
                title=title,
                language=lang,
                artists=artists_arr if artists_arr else [],
                vibes=vibes_arr if vibes_arr else [],
                energy=energy,
                duration_sec=dur,
                hook_start_sec=hook_start,
                hook_end_sec=hook_end,
                is_blocked=False,
                embeddable=True,
                needs_tuning=tuning,
            )
            for (
                sid,
                yt_id,
                title,
                lang,
                dur,
                hook_start,
                hook_end,
                energy,
                tuning,
                artists_arr,
                vibes_arr,
            ) in rows
        ]

    async def get_many_with_relations(self, song_ids: list[uuid.UUID]) -> dict[uuid.UUID, Song]:
        """Fetch multiple songs keyed by ID with artists and vibes eagerly loaded."""
        if not song_ids:
            return {}
        stmt = select(Song).where(Song.id.in_(song_ids)).options(*self._with_relations())
        rows = (await self.session.execute(stmt)).scalars().all()
        return {song.id: song for song in rows}

    async def list_all_with_relations(self) -> list[Song]:
        """Fetch all songs with artists and vibes for export."""
        stmt = (
            select(Song)
            .options(*self._with_relations())
            .order_by(Song.created_at.asc(), Song.title.asc())
        )
        return list((await self.session.execute(stmt)).scalars().all())
