import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import BuiltinVibeError, NotFoundError, VibeExistsError
from app.models import Vibe
from app.repositories.artists import ArtistRepository
from app.repositories.songs import SongRepository
from app.repositories.vibes import VibeRepository, slugify_vibe
from app.schemas.catalog import (
    ArtistListResponse,
    ArtistResponse,
    LanguageListResponse,
    LanguageResponse,
    VibeCreate,
    VibeListResponse,
    VibeResponse,
    VibeUpdate,
)


def _split_multi(values: list[str] | None) -> list[str]:
    """Flatten repeated or comma-separated query parameters into clean strings."""
    if not values:
        return []
    result: list[str] = []
    for raw in values:
        for part in raw.split(","):
            cleaned = part.strip()
            if cleaned:
                result.append(cleaned)
    return result


class CatalogService:
    """Business logic for vibes, languages, and artist wizard feeds."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.vibes = VibeRepository(session)
        self.artists = ArtistRepository(session)
        self.songs = SongRepository(session)

    async def list_vibes(self, language: list[str] | None = None) -> VibeListResponse:
        """Return vibes with playable song counts."""
        langs = _split_multi(language)
        rows = await self.vibes.list_with_counts(langs or None)
        return VibeListResponse(
            items=[
                VibeResponse(
                    id=vibe.id,
                    name=vibe.name,
                    slug=vibe.slug,
                    is_builtin=vibe.is_builtin,
                    theme=vibe.theme,
                    song_count=count,
                )
                for vibe, count in rows
            ]
        )

    async def create_vibe(self, payload: VibeCreate) -> VibeResponse:
        """Create a new custom vibe (rejecting duplicate names/slugs)."""
        slug = slugify_vibe(payload.name)
        existing = await self.vibes.get_by_name_or_slug(payload.name, slug)
        if existing is not None:
            raise VibeExistsError(payload.name)

        vibe = Vibe(name=payload.name, slug=slug, is_builtin=False, theme=payload.theme)
        self.vibes.add(vibe)
        await self.session.commit()
        await self.session.refresh(vibe)
        return VibeResponse(
            id=vibe.id,
            name=vibe.name,
            slug=vibe.slug,
            is_builtin=vibe.is_builtin,
            theme=vibe.theme,
            song_count=0,
        )

    async def update_vibe(self, vibe_id: uuid.UUID, payload: VibeUpdate) -> VibeResponse:
        """Rename a custom vibe or update its theme."""
        vibe = await self.vibes.get_by_id(vibe_id)
        if vibe is None:
            raise NotFoundError(f"Vibe {vibe_id} not found.")

        if payload.name is not None and payload.name != vibe.name:
            if vibe.is_builtin:
                raise BuiltinVibeError(vibe.name)
            next_slug = slugify_vibe(payload.name)
            conflict = await self.vibes.get_by_name_or_slug(
                payload.name,
                next_slug,
                exclude_id=vibe.id,
            )
            if conflict is not None:
                raise VibeExistsError(payload.name)
            vibe.name = payload.name
            vibe.slug = next_slug

        if "theme" in payload.model_fields_set:
            vibe.theme = payload.theme

        target_id = vibe.id
        await self.session.commit()
        self.session.expire_all()

        refreshed = await self.vibes.list_with_counts()
        for item, count in refreshed:
            if item.id == target_id:
                return VibeResponse(
                    id=item.id,
                    name=item.name,
                    slug=item.slug,
                    is_builtin=item.is_builtin,
                    theme=item.theme,
                    song_count=count,
                )
        raise NotFoundError(f"Vibe {target_id} not found.")

    async def delete_vibe(self, vibe_id: uuid.UUID) -> None:
        """Delete a custom vibe tag (built-in vibes are protected)."""
        vibe = await self.vibes.get_by_id(vibe_id)
        if vibe is None:
            raise NotFoundError(f"Vibe {vibe_id} not found.")
        if vibe.is_builtin:
            raise BuiltinVibeError(vibe.name)
        await self.vibes.delete(vibe)
        await self.session.commit()

    async def list_languages(self) -> LanguageListResponse:
        """Return distinct playable languages with counts."""
        rows = await self.songs.list_languages_with_counts()
        return LanguageListResponse(
            items=[LanguageResponse(language=lang, song_count=count) for lang, count in rows]
        )

    async def list_artists(
        self,
        *,
        language: list[str] | None = None,
        vibe: list[str] | None = None,
        q: str | None = None,
    ) -> ArtistListResponse:
        """Return artists filtered by language, vibe, and search text."""
        rows = await self.artists.list_with_counts(
            languages=_split_multi(language) or None,
            vibes=_split_multi(vibe) or None,
            q=q,
        )
        return ArtistListResponse(
            items=[
                ArtistResponse(id=artist.id, name=artist.name, song_count=count)
                for artist, count in rows
            ]
        )
