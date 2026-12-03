from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Artist, Song, SongArtist, SongVibe, Vibe
from app.repositories.base import BaseRepository


class ArtistRepository(BaseRepository[Artist]):
    """Data access helpers for artists."""

    def __init__(self, session: AsyncSession) -> None:
        super().__init__(session, Artist)

    async def upsert_many(self, names: list[str]) -> list[Artist]:
        """Find or create artists by case-insensitive name, preserving input order."""
        cleaned_names = [name.strip() for name in names if name.strip()]
        if not cleaned_names:
            return []

        lowered = [name.lower() for name in cleaned_names]
        stmt = select(Artist).where(func.lower(Artist.name).in_(lowered))
        existing_rows = (await self.session.execute(stmt)).scalars().all()
        by_lower: dict[str, Artist] = {artist.name.lower(): artist for artist in existing_rows}

        ordered: list[Artist] = []
        for name in cleaned_names:
            key = name.lower()
            artist = by_lower.get(key)
            if artist is None:
                artist = Artist(name=name)
                self.session.add(artist)
                by_lower[key] = artist
            ordered.append(artist)

        await self.session.flush()
        return ordered

    async def list_with_counts(
        self,
        *,
        languages: list[str] | None = None,
        vibes: list[str] | None = None,
        q: str | None = None,
    ) -> list[tuple[Artist, int]]:
        """List artists with playable song counts matching language, vibe, and search."""
        stmt = (
            select(Artist, func.count(func.distinct(Song.id)).label("song_count"))
            .join(SongArtist, SongArtist.artist_id == Artist.id)
            .join(Song, Song.id == SongArtist.song_id)
            .where(Song.is_blocked.is_(False), Song.embeddable.is_(True))
        )

        if languages:
            lowered_langs = [lang.strip().lower() for lang in languages if lang.strip()]
            if lowered_langs:
                stmt = stmt.where(func.lower(Song.language).in_(lowered_langs))

        if vibes:
            lowered_vibes = [v.strip().lower() for v in vibes if v.strip()]
            if lowered_vibes:
                stmt = stmt.where(
                    Song.vibe_links.any(
                        SongVibe.vibe.has(
                            or_(
                                func.lower(Vibe.name).in_(lowered_vibes),
                                Vibe.slug.in_(lowered_vibes),
                            )
                        )
                    )
                )

        if q and q.strip():
            stmt = stmt.where(Artist.name.ilike(f"%{q.strip()}%"))

        stmt = stmt.group_by(Artist.id).order_by(
            func.count(func.distinct(Song.id)).desc(), Artist.name.asc()
        )
        rows = (await self.session.execute(stmt)).all()
        return [(artist, int(count)) for artist, count in rows]
