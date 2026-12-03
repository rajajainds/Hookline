import re
import uuid

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Song, SongVibe, Vibe
from app.repositories.base import BaseRepository

_SLUG_RE = re.compile(r"[^a-z0-9]+")


def slugify_vibe(name: str) -> str:
    """Convert a vibe display name into a URL/DB slug."""
    slug = _SLUG_RE.sub("-", name.strip().lower()).strip("-")
    return slug or "vibe"


class VibeRepository(BaseRepository[Vibe]):
    """Data access helpers for vibes."""

    def __init__(self, session: AsyncSession) -> None:
        super().__init__(session, Vibe)

    async def get_by_name_or_slug(
        self,
        name: str,
        slug: str,
        *,
        exclude_id: uuid.UUID | None = None,
    ) -> Vibe | None:
        """Find a vibe matching either case-insensitive name or slug."""
        stmt = select(Vibe).where(
            or_(func.lower(Vibe.name) == name.strip().lower(), Vibe.slug == slug)
        )
        if exclude_id is not None:
            stmt = stmt.where(Vibe.id != exclude_id)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_with_counts(self, languages: list[str] | None = None) -> list[tuple[Vibe, int]]:
        """List all vibes paired with counts of playable songs (optionally by language)."""
        song_conditions = [
            Song.id == SongVibe.song_id,
            Song.is_blocked.is_(False),
            Song.embeddable.is_(True),
        ]
        if languages:
            lowered = [lang.strip().lower() for lang in languages if lang.strip()]
            if lowered:
                song_conditions.append(func.lower(Song.language).in_(lowered))

        stmt = (
            select(Vibe, func.count(func.distinct(Song.id)))
            .outerjoin(SongVibe, SongVibe.vibe_id == Vibe.id)
            .outerjoin(Song, and_(*song_conditions))
            .group_by(Vibe.id)
            .order_by(Vibe.is_builtin.desc(), Vibe.name.asc())
        )
        rows = (await self.session.execute(stmt)).all()
        return [(vibe, int(count)) for vibe, count in rows]

    async def get_or_create_many(self, names: list[str]) -> list[Vibe]:
        """Resolve vibes by name/slug, creating custom vibes for new names."""
        cleaned_names = [name.strip() for name in names if name.strip()]
        if not cleaned_names:
            return []

        lowers = [name.lower() for name in cleaned_names]
        slugs = [slugify_vibe(name) for name in cleaned_names]

        stmt = select(Vibe).where(or_(func.lower(Vibe.name).in_(lowers), Vibe.slug.in_(slugs)))
        existing_rows = (await self.session.execute(stmt)).scalars().all()

        by_key: dict[str, Vibe] = {}
        for vibe in existing_rows:
            by_key[vibe.name.lower()] = vibe
            by_key[vibe.slug] = vibe

        resolved: list[Vibe] = []
        seen_ids: set[int] = set()
        for name in cleaned_names:
            slug = slugify_vibe(name)
            vibe = by_key.get(name.lower()) or by_key.get(slug)
            if vibe is None:
                vibe = Vibe(name=name, slug=slug, is_builtin=False, theme=None)
                self.session.add(vibe)
                by_key[name.lower()] = vibe
                by_key[slug] = vibe
            if id(vibe) not in seen_ids:
                seen_ids.add(id(vibe))
                resolved.append(vibe)

        await self.session.flush()
        return resolved
