from dataclasses import dataclass
from typing import Any, Literal

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import ApiKeyMissingError, DomainValidationError, YoutubeUnavailableError
from app.repositories.songs import SongRepository
from app.schemas.songs import SongCreate, SongResponse
from app.services.songs import SongsService
from app.services.youtube_url import (
    clean_channel_to_artist,
    parse_iso8601_duration,
    parse_youtube_url,
    suggest_default_hook,
)

YOUTUBE_DATA_API_BASE = "https://www.googleapis.com/youtube/v3"
YOUTUBE_OEMBED_URL = "https://www.youtube.com/oembed"


@dataclass(frozen=True)
class ResolvedMetadata:
    """Resolved video or playlist metadata returned by YouTubeResolver."""

    kind: Literal["video", "playlist"]
    youtube_id: str | None
    playlist_id: str | None
    title: str | None
    channel: str | None
    duration_sec: int | None
    embeddable: bool | None
    provider: Literal["data_api", "oembed", "url_only"]


class DataApiProvider:
    """YouTube Data API v3 client using an optional backend API key."""

    def __init__(self, api_key: str, http_client: httpx.AsyncClient) -> None:
        self.api_key = api_key
        self.http_client = http_client

    async def fetch_video(self, youtube_id: str) -> ResolvedMetadata | None:
        """Fetch snippet, duration, and embeddable flag for one video ID."""
        response = await self.http_client.get(
            f"{YOUTUBE_DATA_API_BASE}/videos",
            params={
                "part": "snippet,contentDetails,status",
                "id": youtube_id,
                "key": self.api_key,
            },
        )
        if response.status_code != 200:
            return None
        items = response.json().get("items") or []
        if not items:
            return None
        item = items[0]
        snippet = item.get("snippet") or {}
        content = item.get("contentDetails") or {}
        status = item.get("status") or {}
        duration_iso = content.get("duration")
        duration_sec = parse_iso8601_duration(duration_iso) if duration_iso else None
        return ResolvedMetadata(
            kind="video",
            youtube_id=youtube_id,
            playlist_id=None,
            title=snippet.get("title"),
            channel=snippet.get("channelTitle"),
            duration_sec=duration_sec,
            embeddable=status.get("embeddable"),
            provider="data_api",
        )

    async def fetch_playlist_videos(self, playlist_id: str) -> list[ResolvedMetadata]:
        """Page through playlistItems.list and hydrate details via videos.list."""
        video_ids: list[str] = []
        seen: set[str] = set()
        page_token: str | None = None

        while True:
            params: dict[str, Any] = {
                "part": "contentDetails",
                "playlistId": playlist_id,
                "maxResults": 50,
                "key": self.api_key,
            }
            if page_token:
                params["pageToken"] = page_token
            response = await self.http_client.get(
                f"{YOUTUBE_DATA_API_BASE}/playlistItems",
                params=params,
            )
            if response.status_code != 200:
                raise YoutubeUnavailableError("Failed to fetch playlist items from YouTube.")
            payload = response.json()
            for item in payload.get("items") or []:
                vid = (item.get("contentDetails") or {}).get("videoId")
                if vid and vid not in seen:
                    seen.add(vid)
                    video_ids.append(vid)
            page_token = payload.get("nextPageToken")
            if not page_token:
                break

        videos: list[ResolvedMetadata] = []
        for idx in range(0, len(video_ids), 50):
            chunk = video_ids[idx : idx + 50]
            response = await self.http_client.get(
                f"{YOUTUBE_DATA_API_BASE}/videos",
                params={
                    "part": "snippet,contentDetails,status",
                    "id": ",".join(chunk),
                    "key": self.api_key,
                },
            )
            if response.status_code != 200:
                raise YoutubeUnavailableError("Failed to fetch video metadata from YouTube.")
            for item in response.json().get("items") or []:
                vid = item.get("id")
                snippet = item.get("snippet") or {}
                content = item.get("contentDetails") or {}
                status = item.get("status") or {}
                duration_iso = content.get("duration")
                duration_sec = parse_iso8601_duration(duration_iso) if duration_iso else None
                videos.append(
                    ResolvedMetadata(
                        kind="video",
                        youtube_id=vid,
                        playlist_id=playlist_id,
                        title=snippet.get("title"),
                        channel=snippet.get("channelTitle"),
                        duration_sec=duration_sec,
                        embeddable=status.get("embeddable"),
                        provider="data_api",
                    )
                )
        return videos


class OEmbedProvider:
    """Keyless fallback metadata client using YouTube's oEmbed endpoint."""

    def __init__(self, http_client: httpx.AsyncClient) -> None:
        self.http_client = http_client

    async def fetch_video(self, youtube_id: str) -> ResolvedMetadata | None:
        """Fetch title and author_name via oEmbed."""
        watch_url = f"https://www.youtube.com/watch?v={youtube_id}"
        response = await self.http_client.get(
            YOUTUBE_OEMBED_URL,
            params={"url": watch_url, "format": "json"},
        )
        if response.status_code != 200:
            return None
        payload = response.json()
        return ResolvedMetadata(
            kind="video",
            youtube_id=youtube_id,
            playlist_id=None,
            title=payload.get("title"),
            channel=payload.get("author_name"),
            duration_sec=None,
            embeddable=None,
            provider="oembed",
        )


class YouTubeResolver:
    """Coordinates URL parsing, Data API -> oEmbed fallback, and playlist import."""

    def __init__(self, api_key: str, http_client: httpx.AsyncClient) -> None:
        self.api_key = api_key.strip()
        self.http_client = http_client
        self.data_api = DataApiProvider(self.api_key, http_client) if self.api_key else None
        self.oembed = OEmbedProvider(http_client)

    async def resolve(self, url: str) -> ResolvedMetadata:
        """Resolve a video or playlist URL using Data API first, then oEmbed."""
        parsed = parse_youtube_url(url)
        if parsed.kind == "playlist":
            return ResolvedMetadata(
                kind="playlist",
                youtube_id=None,
                playlist_id=parsed.playlist_id,
                title=None,
                channel=None,
                duration_sec=None,
                embeddable=None,
                provider="url_only",
            )

        assert parsed.youtube_id is not None
        if self.data_api is not None:
            try:
                data_res = await self.data_api.fetch_video(parsed.youtube_id)
                if data_res is not None:
                    return data_res
            except httpx.HTTPError:
                pass

        try:
            oembed_res = await self.oembed.fetch_video(parsed.youtube_id)
            if oembed_res is not None:
                return oembed_res
        except httpx.HTTPError as exc:
            raise YoutubeUnavailableError() from exc

        raise YoutubeUnavailableError()

    async def fetch_playlist_videos(self, playlist_id: str) -> list[ResolvedMetadata]:
        """Fetch playlist items using the Data API (requires YOUTUBE_API_KEY)."""
        if self.data_api is None:
            raise ApiKeyMissingError("Playlist import requires YOUTUBE_API_KEY in backend/.env.")
        return await self.data_api.fetch_playlist_videos(playlist_id)

    async def import_playlist(
        self,
        *,
        session: AsyncSession,
        url: str,
        language: str,
        vibes: list[str],
    ) -> tuple[list[SongResponse], int]:
        """Import a YouTube/YouTube Music playlist as draft songs, skipping duplicates."""
        if self.data_api is None:
            raise ApiKeyMissingError("Playlist import requires YOUTUBE_API_KEY in backend/.env.")

        parsed = parse_youtube_url(url)
        if not parsed.playlist_id:
            raise DomainValidationError(fields={"url": "Link must include a playlist list= ID."})

        videos = await self.fetch_playlist_videos(parsed.playlist_id)
        song_repo = SongRepository(session)
        songs_service = SongsService(session)

        imported: list[SongResponse] = []
        skipped = 0
        for video in videos:
            if not video.youtube_id or not video.title or not video.duration_sec:
                skipped += 1
                continue
            existing = await song_repo.get_by_youtube_id(video.youtube_id)
            if existing is not None:
                skipped += 1
                continue

            start_sec, end_sec = suggest_default_hook(video.duration_sec)
            artist = clean_channel_to_artist(video.channel)
            created = await songs_service.create_song(
                SongCreate(
                    youtube_id=video.youtube_id,
                    title=video.title,
                    artists=[artist],
                    language=language,
                    duration_sec=video.duration_sec,
                    hook_start_sec=start_sec,  # type: ignore[arg-type]
                    hook_end_sec=end_sec,  # type: ignore[arg-type]
                    energy=2,
                    vibes=vibes,
                    embeddable=bool(video.embeddable if video.embeddable is not None else True),
                    needs_tuning=True,
                )
            )
            imported.append(created)
        return imported, skipped
