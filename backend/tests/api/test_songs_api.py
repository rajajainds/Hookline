import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import HookVote, SongArtist, SongVibe


def _sample_song_payload(youtube_id: str = "dQw4w9WgXcQ", **overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "youtube_id": youtube_id,
        "title": "Song Title",
        "artists": ["Artist One", "Artist Two"],
        "language": "Hindi",
        "duration_sec": 253,
        "hook_start_sec": 51,
        "hook_end_sec": 111,
        "energy": 3,
        "vibes": ["Party", "Workout"],
    }
    payload.update(overrides)
    return payload


@pytest.mark.asyncio
async def test_create_song_returns_artists_and_vibes(admin_client: AsyncClient) -> None:
    """POST /api/songs creates a song with ordered artists and vibes (including custom)."""
    payload = _sample_song_payload(
        youtube_id="m2create001",
        vibes=["Party", "Late Night Drive"],
    )
    res = await admin_client.post("/api/songs", json=payload)
    assert res.status_code == 201
    data = res.json()
    assert data["youtube_id"] == "m2create001"
    assert data["artists"] == ["Artist One", "Artist Two"]
    assert set(data["vibes"]) == {"Party", "Late Night Drive"}
    assert data["energy"] == 3
    assert float(data["hook_start_sec"]) == 51.0
    assert float(data["hook_end_sec"]) == 111.0


@pytest.mark.asyncio
async def test_duplicate_youtube_id_returns_409_song_exists(admin_client: AsyncClient) -> None:
    """Duplicate youtube_id returns 409 with error.code == song_exists."""
    payload = _sample_song_payload(youtube_id="m2dup000001")
    first = await admin_client.post("/api/songs", json=payload)
    assert first.status_code == 201

    second = await admin_client.post("/api/songs", json=payload)
    assert second.status_code == 409
    body = second.json()
    assert body["error"]["code"] == "song_exists"
    assert "youtube_id" in body["error"]["fields"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("overrides", "expected_field"),
    [
        ({"hook_start_sec": 50, "hook_end_sec": 54}, "hook_end_sec"),
        ({"hook_start_sec": 50, "hook_end_sec": 300, "duration_sec": 250}, "hook_end_sec"),
        ({"hook_start_sec": -1, "hook_end_sec": 20}, "hook_start_sec"),
        ({"energy": 4}, "energy"),
        ({"vibes": []}, "vibes"),
        ({"artists": []}, "artists"),
    ],
)
async def test_create_song_validation_errors_return_422_shape(
    admin_client: AsyncClient,
    overrides: dict[str, object],
    expected_field: str,
) -> None:
    """Validation violations return HTTP 422 with the standard error shape and field key."""
    payload = _sample_song_payload(youtube_id="m2val000001", **overrides)
    res = await admin_client.post("/api/songs", json=payload)
    assert res.status_code == 422
    body = res.json()
    assert body["error"]["code"] == "validation_error"
    assert expected_field in body["error"]["fields"]


@pytest.mark.asyncio
async def test_get_patch_and_filters_return_expected_rows(admin_client: AsyncClient) -> None:
    """GET /api/songs filters by q, language, vibe, artist, blocked, and needs_tuning."""
    s1 = await admin_client.post(
        "/api/songs",
        json=_sample_song_payload(
            youtube_id="m2filt00001",
            title="Midnight Anthem",
            artists=["Diljit Dosanjh"],
            language="Punjabi",
            vibes=["Party"],
            energy=3,
        ),
    )
    assert s1.status_code == 201
    s1_id = s1.json()["id"]

    s2 = await admin_client.post(
        "/api/songs",
        json=_sample_song_payload(
            youtube_id="m2filt00002",
            title="Rainy Echoes",
            artists=["Arijit Singh"],
            language="Hindi",
            vibes=["Sad"],
            energy=1,
            needs_tuning=True,
        ),
    )
    assert s2.status_code == 201
    s2_id = s2.json()["id"]

    # Block song 2
    block_res = await admin_client.post(f"/api/songs/{s2_id}/blocked", json={"blocked": True})
    assert block_res.status_code == 200
    assert block_res.json()["is_blocked"] is True

    # Filter by language
    by_lang = await admin_client.get("/api/songs", params={"language": "Punjabi"})
    assert by_lang.status_code == 200
    assert [row["youtube_id"] for row in by_lang.json()["items"]] == ["m2filt00001"]

    # Filter by vibe
    by_vibe = await admin_client.get("/api/songs", params={"vibe": "Sad"})
    assert by_vibe.status_code == 200
    assert [row["youtube_id"] for row in by_vibe.json()["items"]] == ["m2filt00002"]

    # Filter by artist + search q
    by_artist = await admin_client.get(
        "/api/songs", params={"artist": "Diljit Dosanjh", "q": "Mid"}
    )
    assert by_artist.status_code == 200
    assert len(by_artist.json()["items"]) == 1

    # Filter by blocked & needs_tuning
    by_blocked = await admin_client.get(
        "/api/songs", params={"blocked": "true", "needs_tuning": "true"}
    )
    assert by_blocked.status_code == 200
    assert [row["youtube_id"] for row in by_blocked.json()["items"]] == ["m2filt00002"]

    # GET single song
    get_one = await admin_client.get(f"/api/songs/{s1_id}")
    assert get_one.status_code == 200
    assert get_one.json()["youtube_id"] == "m2filt00001"

    # PATCH song 1
    patch_res = await admin_client.patch(
        f"/api/songs/{s1_id}",
        json={
            "title": "Midnight Anthem (Live)",
            "energy": 2,
            "artists": ["Diljit Dosanjh", "Badshah"],
            "vibes": ["Party", "Workout"],
        },
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["title"] == "Midnight Anthem (Live)"
    assert patch_res.json()["energy"] == 2
    assert patch_res.json()["artists"] == ["Diljit Dosanjh", "Badshah"]
    assert set(patch_res.json()["vibes"]) == {"Party", "Workout"}

    # PATCH invalid hook order returns 422
    bad_patch = await admin_client.patch(
        f"/api/songs/{s1_id}",
        json={"hook_end_sec": 52},
    )
    assert bad_patch.status_code == 422
    assert bad_patch.json()["error"]["code"] == "validation_error"


@pytest.mark.asyncio
async def test_hook_endpoint_updates_song_and_inserts_vote(
    admin_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """POST /api/songs/{id}/hook updates hook timestamps and inserts a hook_votes row."""
    created = await admin_client.post(
        "/api/songs",
        json=_sample_song_payload(youtube_id="m2hook00001", needs_tuning=True),
    )
    assert created.status_code == 201
    song_id = uuid.UUID(created.json()["id"])

    res = await admin_client.post(
        f"/api/songs/{song_id}/hook",
        json={"start_sec": 62.5, "end_sec": 122.5, "kind": "drag"},
    )
    assert res.status_code == 200
    assert float(res.json()["hook_start_sec"]) == 62.5
    assert float(res.json()["hook_end_sec"]) == 122.5

    votes_count = await db_session.scalar(
        select(func.count()).select_from(HookVote).where(HookVote.song_id == song_id)
    )
    assert votes_count == 1


@pytest.mark.asyncio
async def test_delete_song_cascades_links_and_returns_404_afterward(
    admin_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """DELETE /api/songs/{id} deletes the song and cascades artist/vibe links."""
    created = await admin_client.post(
        "/api/songs",
        json=_sample_song_payload(youtube_id="m2del000001"),
    )
    assert created.status_code == 201
    song_id = uuid.UUID(created.json()["id"])

    del_res = await admin_client.delete(f"/api/songs/{song_id}")
    assert del_res.status_code == 204

    get_res = await admin_client.get(f"/api/songs/{song_id}")
    assert get_res.status_code == 404
    assert get_res.json()["error"]["code"] == "not_found"

    artist_links = await db_session.scalar(
        select(func.count()).select_from(SongArtist).where(SongArtist.song_id == song_id)
    )
    vibe_links = await db_session.scalar(
        select(func.count()).select_from(SongVibe).where(SongVibe.song_id == song_id)
    )
    assert artist_links == 0
    assert vibe_links == 0
