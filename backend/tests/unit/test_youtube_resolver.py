import httpx
import pytest

from app.errors import ApiKeyMissingError
from app.services.youtube_resolver import YouTubeResolver


@pytest.mark.asyncio
async def test_resolver_prefers_data_api_when_key_present() -> None:
    """When API key is set and Data API succeeds, DataApiProvider is used first."""

    def handler(request: httpx.Request) -> httpx.Response:
        assert "googleapis.com/youtube/v3/videos" in str(request.url)
        return httpx.Response(
            200,
            json={
                "items": [
                    {
                        "id": "dQw4w9WgXcQ",
                        "snippet": {
                            "title": "Song Title",
                            "channelTitle": "Artist - Topic",
                        },
                        "contentDetails": {"duration": "PT4M13S"},
                        "status": {"embeddable": True},
                    }
                ]
            },
        )

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        resolver = YouTubeResolver(api_key="test-key", http_client=client)
        result = await resolver.resolve("https://music.youtube.com/watch?v=dQw4w9WgXcQ")

    assert result.kind == "video"
    assert result.youtube_id == "dQw4w9WgXcQ"
    assert result.title == "Song Title"
    assert result.channel == "Artist - Topic"
    assert result.duration_sec == 253
    assert result.embeddable is True
    assert result.provider == "data_api"


@pytest.mark.asyncio
async def test_resolver_falls_back_to_oembed_when_data_api_fails_or_missing_key() -> None:
    """If Data API fails (or no key), resolver falls back to oEmbed without error."""
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        calls.append(url)
        if "googleapis.com" in url:
            return httpx.Response(403, json={"error": {"message": "quotaExceeded"}})
        if "youtube.com/oembed" in url:
            return httpx.Response(
                200,
                json={"title": "Fallback Song", "author_name": "Fallback Channel"},
            )
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        resolver_with_key = YouTubeResolver(api_key="test-key", http_client=client)
        res1 = await resolver_with_key.resolve("https://youtu.be/dQw4w9WgXcQ")

        resolver_no_key = YouTubeResolver(api_key="", http_client=client)
        res2 = await resolver_no_key.resolve("https://youtu.be/dQw4w9WgXcQ")

    assert len(calls) == 3  # Data API + oEmbed for res1, then oEmbed only for res2
    assert res1.provider == "oembed"
    assert res1.title == "Fallback Song"
    assert res1.channel == "Fallback Channel"
    assert res1.duration_sec is None
    assert res1.embeddable is None
    assert res2.provider == "oembed"


@pytest.mark.asyncio
async def test_playlist_items_requires_api_key() -> None:
    """fetch_playlist_videos raises ApiKeyMissingError when no key is configured."""
    async with httpx.AsyncClient() as client:
        resolver = YouTubeResolver(api_key="", http_client=client)
        with pytest.raises(ApiKeyMissingError):
            await resolver.fetch_playlist_videos("PL1234567890")
