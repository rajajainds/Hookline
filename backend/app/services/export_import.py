import uuid
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Set, Song, Vibe
from app.repositories.artists import ArtistRepository
from app.repositories.sets import SetRepository
from app.repositories.settings import SettingsRepository
from app.repositories.songs import SongRepository
from app.repositories.vibes import VibeRepository, slugify_vibe
from app.schemas.export_import import (
    ExportBundle,
    ExportedSet,
    ExportedSong,
    ExportedVibe,
    ImportSummaryResponse,
)


class ExportImportService:
    """Full library, vibes, sets, and settings backup/restore (FR-LIB-10)."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.songs = SongRepository(session)
        self.artists = ArtistRepository(session)
        self.vibes = VibeRepository(session)
        self.sets = SetRepository(session)
        self.settings = SettingsRepository(session)

    async def export_all(self) -> ExportBundle:
        """Serialize all vibes, songs, saved sets, and settings into one JSON bundle."""
        vibes = await self.vibes.list_all(limit=1000)
        songs = await self.songs.list_all_with_relations()
        sets = await self.sets.list_all_with_items()
        settings_map = await self.settings.get_all_map()

        song_yt_by_id = {song.id: song.youtube_id for song in songs}

        exported_vibes = [
            ExportedVibe(
                name=vibe.name,
                slug=vibe.slug,
                is_builtin=vibe.is_builtin,
                theme=vibe.theme,
            )
            for vibe in vibes
        ]
        exported_songs = [
            ExportedSong(
                youtube_id=song.youtube_id,
                title=song.title,
                artists=[
                    link.artist.name
                    for link in sorted(song.artist_links, key=lambda item: item.position)
                ],
                language=song.language,
                duration_sec=song.duration_sec,
                hook_start_sec=float(song.hook_start_sec),
                hook_end_sec=float(song.hook_end_sec),
                energy=song.energy,
                embeddable=song.embeddable,
                is_blocked=song.is_blocked,
                needs_tuning=song.needs_tuning,
                vibes=sorted(link.vibe.name for link in song.vibe_links),
            )
            for song in songs
        ]
        exported_sets = [
            ExportedSet(
                name=set_obj.name,
                config=set_obj.config,
                song_youtube_ids=[
                    song_yt_by_id[item.song_id]
                    for item in sorted(set_obj.items, key=lambda i: i.position)
                    if item.song_id in song_yt_by_id
                ],
            )
            for set_obj in sets
        ]

        return ExportBundle(
            version=1,
            exported_at=datetime.now(UTC),
            vibes=exported_vibes,
            songs=exported_songs,
            sets=exported_sets,
            settings=settings_map,
        )

    async def import_all(
        self,
        bundle: ExportBundle,
        user_id: uuid.UUID | None = None,
    ) -> ImportSummaryResponse:
        """Merge vibes, songs (by youtube_id), sets, and settings into the database."""
        vibes_created = 0
        songs_created = 0
        songs_updated = 0
        sets_created = 0

        for vibe_item in bundle.vibes:
            slug = vibe_item.slug or slugify_vibe(vibe_item.name)
            existing_vibe = await self.vibes.get_by_name_or_slug(vibe_item.name, slug)
            if existing_vibe is None:
                self.vibes.add(
                    Vibe(
                        name=vibe_item.name,
                        slug=slug,
                        is_builtin=False,
                        theme=vibe_item.theme,
                    )
                )
                vibes_created += 1
            elif vibe_item.theme is not None:
                existing_vibe.theme = vibe_item.theme
        await self.session.flush()

        yt_to_song_id = {}
        for song_item in bundle.songs:
            existing_song = await self.songs.get_by_youtube_id(song_item.youtube_id)
            artists = await self.artists.upsert_many(song_item.artists)
            vibes = await self.vibes.get_or_create_many(song_item.vibes)

            if existing_song is None:
                song = Song(
                    youtube_id=song_item.youtube_id,
                    title=song_item.title,
                    language=song_item.language,
                    duration_sec=song_item.duration_sec,
                    hook_start_sec=Decimal(str(song_item.hook_start_sec)),
                    hook_end_sec=Decimal(str(song_item.hook_end_sec)),
                    energy=song_item.energy,
                    embeddable=song_item.embeddable,
                    is_blocked=song_item.is_blocked,
                    needs_tuning=song_item.needs_tuning,
                )
                self.songs.add(song)
                await self.songs.flush()
                songs_created += 1
            else:
                song = existing_song
                song.title = song_item.title
                song.language = song_item.language
                song.duration_sec = song_item.duration_sec
                song.hook_start_sec = Decimal(str(song_item.hook_start_sec))
                song.hook_end_sec = Decimal(str(song_item.hook_end_sec))
                song.energy = song_item.energy
                song.embeddable = song_item.embeddable
                song.is_blocked = song_item.is_blocked
                song.needs_tuning = song_item.needs_tuning
                song.updated_at = datetime.now(UTC)
                songs_updated += 1

            await self.songs.replace_artists(song.id, artists)
            await self.songs.replace_vibes(song.id, vibes)
            yt_to_song_id[song.youtube_id] = song.id

        for set_item in bundle.sets:
            resolved_ids = []
            for yt_id in set_item.song_youtube_ids:
                if yt_id not in yt_to_song_id:
                    found = await self.songs.get_by_youtube_id(yt_id)
                    if found is not None:
                        yt_to_song_id[yt_id] = found.id
                if yt_id in yt_to_song_id:
                    resolved_ids.append(yt_to_song_id[yt_id])

            set_obj = Set(name=set_item.name, config=set_item.config, user_id=user_id)
            self.sets.add(set_obj)
            await self.sets.flush()
            await self.sets.replace_items(set_obj.id, resolved_ids)
            sets_created += 1

        if bundle.settings:
            await self.settings.upsert_many(bundle.settings)

        await self.session.commit()
        return ImportSummaryResponse(
            vibes_created=vibes_created,
            songs_created=songs_created,
            songs_updated=songs_updated,
            sets_created=sets_created,
        )
