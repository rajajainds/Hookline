import httpx
import pytest
from httpx import AsyncClient

from app.api import youtube as youtube_api
from app.config import settings
from app.services.youtube_resolver import YouTubeResolver


@pytest.mark.asyncio
async def test_resolve_endpoint_uses_oembed_without_api_key(
    admin_client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """POST /api/youtube/resolve succeeds via oEmbed even when YOUTUBE_API_KEY is unset."""
    monkeypatch.setattr(settings, "youtube_api_key", "")

    def handler(request: httpx.Request) -> httpx.Response:
        assert "youtube.com/oembed" in str(request.url)
        return httpx.Response(200, json={"title": "Party Track", "author_name": "DJ Test"})

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    monkeypatch.setattr(
        youtube_api,
        "_make_resolver",
        lambda: YouTubeResolver(api_key="", http_client=mock_http),
    )

    async with mock_http:
        res = await admin_client.post(
            "/api/youtube/resolve",
            json={"url": "https://music.youtube.com/watch?v=m3res000001"},
        )

    assert res.status_code == 200
    assert res.json() == {
        "kind": "video",
        "youtube_id": "m3res000001",
        "playlist_id": None,
        "title": "Party Track",
        "channel": "DJ Test",
        "duration_sec": None,
        "embeddable": None,
        "provider": "oembed",
    }


@pytest.mark.asyncio
async def test_playlist_import_without_key_returns_400_api_key_missing(
    admin_client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """POST /api/youtube/playlist-import requires an API key."""
    monkeypatch.setattr(settings, "youtube_api_key", "")
    res = await admin_client.post(
        "/api/youtube/playlist-import",
        json={
            "url": "https://music.youtube.com/playlist?list=PLtest001",
            "language": "Hindi",
            "vibes": ["Party"],
        },
    )
    assert res.status_code == 400
    assert res.json()["error"]["code"] == "api_key_missing"


@pytest.mark.asyncio
async def test_playlist_import_two_pages_creates_drafts_and_skips_duplicates(
    admin_client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Playlist import pages through 2 playlistItems pages, creates drafts, skips duplicates."""
    # Pre-seed one existing song to verify duplicate skipping
    existing = await admin_client.post(
        "/api/songs",
        json={
            "youtube_id": "plvid000001",
            "title": "Already There",
            "artists": ["Existing Artist"],
            "language": "Hindi",
            "duration_sec": 200,
            "hook_start_sec": 40,
            "hook_end_sec": 100,
            "energy": 2,
            "vibes": ["Party"],
        },
    )
    assert existing.status_code == 201

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "playlistItems" in url:
            page_token = request.url.params.get("pageToken")
            if not page_token:
                return httpx.Response(
                    200,
                    json={
                        "nextPageToken": "PAGE2",
                        "items": [
                            {"contentDetails": {"videoId": "plvid000001"}},
                            {"contentDetails": {"videoId": "plvid000002"}},
                        ],
                    },
                )
            return httpx.Response(
                200,
                json={
                    "items": [
                        {"contentDetails": {"videoId": "plvid000003"}},
                    ]
                },
            )
        if "youtube/v3/videos" in url:
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "id": "plvid000001",
                            "snippet": {"title": "Already There", "channelTitle": "Old"},
                            "contentDetails": {"duration": "PT3M20S"},
                            "status": {"embeddable": True},
                        },
                        {
                            "id": "plvid000002",
                            "snippet": {"title": "Track Two", "channelTitle": "Artist A - Topic"},
                            "contentDetails": {"duration": "PT4M00S"},
                            "status": {"embeddable": True},
                        },
                        {
                            "id": "plvid000003",
                            "snippet": {"title": "Track Three", "channelTitle": "Artist B"},
                            "contentDetails": {"duration": "PT1M10S"},
                            "status": {"embeddable": True},
                        },
                    ]
                },
            )
        return httpx.Response(404)

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    monkeypatch.setattr(
        youtube_api,
        "_make_resolver",
        lambda: YouTubeResolver(api_key="test-key", http_client=mock_http),
    )

    async with mock_http:
        res = await admin_client.post(
            "/api/youtube/playlist-import",
            json={
                "url": "https://www.youtube.com/playlist?list=PLtest001",
                "language": "Hindi",
                "vibes": ["Party"],
            },
        )

    assert res.status_code == 200
    body = res.json()
    assert body["imported"] == 2
    assert body["skipped"] == 1
    assert {s["youtube_id"] for s in body["songs"]} == {"plvid000002", "plvid000003"}
    for song in body["songs"]:
        assert song["needs_tuning"] is True
        assert song["language"] == "Hindi"
        assert song["vibes"] == ["Party"]
    track_two = next(s for s in body["songs"] if s["youtube_id"] == "plvid000002")
    assert track_two["artists"] == ["Artist A"]
    track_three = next(s for s in body["songs"] if s["youtube_id"] == "plvid000003")
    assert track_three["hook_start_sec"] == 14.0
    assert track_three["hook_end_sec"] == 65.0
