import time
import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Artist, Song, SongArtist, SongVibe, Vibe


async def _create_song(
    client: AsyncClient,
    *,
    youtube_id: str,
    title: str,
    artists: list[str],
    language: str = "Hindi",
    vibes: list[str] | None = None,
    energy: int = 2,
) -> dict:
    res = await client.post(
        "/api/songs",
        json={
            "youtube_id": youtube_id,
            "title": title,
            "artists": artists,
            "language": language,
            "duration_sec": 220,
            "hook_start_sec": 40,
            "hook_end_sec": 100,
            "energy": energy,
            "vibes": vibes or ["Party"],
        },
    )
    assert res.status_code == 201
    return res.json()


@pytest.mark.asyncio
async def test_sets_preview_crud_and_deleted_song_skipped_on_load(user_client: AsyncClient) -> None:
    """Preview builds queue, set saves/renames/deletes, and deleted songs skip on load."""
    s1 = await _create_song(
        user_client, youtube_id="m5set000001", title="One", artists=["A"], energy=3
    )
    s2 = await _create_song(
        user_client, youtube_id="m5set000002", title="Two", artists=["B"], energy=2
    )
    s3 = await _create_song(
        user_client, youtube_id="m5set000003", title="Three", artists=["C"], energy=1
    )

    preview = await user_client.post(
        "/api/sets/preview",
        json={
            "languages": ["Hindi"],
            "vibes": ["Party"],
            "artists": ["A"],
            "energy": "only_bangers",
            "crowd": "20+",
            "limit": 30,
            "exclude_ids": [],
            "seed": 123,
        },
    )
    assert preview.status_code == 200
    assert preview.json()["total_candidates"] == 3
    assert len(preview.json()["items"]) == 3

    saved = await user_client.post(
        "/api/sets",
        json={
            "name": "Diwali Night",
            "config": {"languages": ["Hindi"], "vibes": ["Party"], "crowd": "20+"},
            "song_ids": [s1["id"], s2["id"], s3["id"]],
        },
    )
    assert saved.status_code == 201
    set_id = saved.json()["id"]
    assert saved.json()["config"]["crowd"] == "20+"
    assert [item["id"] for item in saved.json()["items"]] == [s1["id"], s2["id"], s3["id"]]

    # Delete middle song; loading saved set still succeeds with remaining 2 songs
    del_song = await user_client.delete(f"/api/songs/{s2['id']}")
    assert del_song.status_code == 204

    loaded = await user_client.get(f"/api/sets/{set_id}")
    assert loaded.status_code == 200
    assert [item["id"] for item in loaded.json()["items"]] == [s1["id"], s3["id"]]

    renamed = await user_client.patch(f"/api/sets/{set_id}", json={"name": "Afterparty"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Afterparty"

    listed = await user_client.get("/api/sets")
    assert listed.status_code == 200
    assert len(listed.json()["items"]) == 1

    deleted = await user_client.delete(f"/api/sets/{set_id}")
    assert deleted.status_code == 204


@pytest.mark.asyncio
async def test_session_events_end_and_summary_counts(admin_client: AsyncClient) -> None:
    """Session records events and summarizes played and skipped counts."""
    s1 = await _create_song(admin_client, youtube_id="m5ses000001", title="Played", artists=["A"])
    s2 = await _create_song(admin_client, youtube_id="m5ses000002", title="Skipped", artists=["B"])

    started = await admin_client.post(
        "/api/sessions",
        json={"song_ids": [s1["id"], s2["id"]], "config": {"energy": "peak"}},
    )
    assert started.status_code == 201
    session_id = started.json()["id"]

    await admin_client.post(
        f"/api/sessions/{session_id}/events",
        json={"song_id": s1["id"], "event": "start", "at_sec": 40.0},
    )
    await admin_client.post(
        f"/api/sessions/{session_id}/events",
        json={"song_id": s1["id"], "event": "hook_out", "at_sec": 100.0},
    )
    await admin_client.post(
        f"/api/sessions/{session_id}/events",
        json={"song_id": s2["id"], "event": "start", "at_sec": 40.0},
    )
    await admin_client.post(
        f"/api/sessions/{session_id}/events",
        json={"song_id": s2["id"], "event": "skip", "at_sec": 55.2},
    )

    ended = await admin_client.post(f"/api/sessions/{session_id}/end")
    assert ended.status_code == 200
    assert ended.json()["ended_at"] is not None

    summary = await admin_client.get(f"/api/sessions/{session_id}/summary")
    assert summary.status_code == 200
    body = summary.json()
    assert body["played_count"] == 1
    assert body["skipped_count"] == 1
    assert [item["status"] for item in body["items"]] == ["played", "skipped"]


@pytest.mark.asyncio
async def test_song_requests_create_list_and_patch(admin_client: AsyncClient) -> None:
    """Missing song requests can be created, listed, and updated."""
    created = await admin_client.post(
        "/api/requests",
        json={"title_text": "Kala Chashma", "artist_text": "Badshah"},
    )
    assert created.status_code == 201
    req_id = created.json()["id"]
    assert created.json()["status"] == "open"

    listed = await admin_client.get("/api/requests")
    assert listed.status_code == 200
    assert len(listed.json()["items"]) == 1

    patched = await admin_client.patch(f"/api/requests/{req_id}", json={"status": "added"})
    assert patched.status_code == 200
    assert patched.json()["status"] == "added"


@pytest.mark.asyncio
async def test_export_then_import_round_trip(user_client: AsyncClient) -> None:
    """Exporting library+sets, deleting everything, and importing restores identical data."""
    s1 = await _create_song(
        user_client,
        youtube_id="m5exp000001",
        title="Export One",
        artists=["Artist X", "Artist Y"],
        vibes=["Party", "House Vibes"],
        energy=3,
    )
    await user_client.post(
        "/api/sets",
        json={
            "name": "Saved Export Set",
            "config": {"energy": "only_bangers"},
            "song_ids": [s1["id"]],
        },
    )
    await user_client.put(
        "/api/settings",
        json={"crossfade_sec": 7, "volume": 85, "display_name": "Raja"},
    )

    exported = await user_client.get("/api/export")
    assert exported.status_code == 200
    bundle = exported.json()

    # Wipe the song and set
    sets_list = await user_client.get("/api/sets")
    for st in sets_list.json()["items"]:
        await user_client.delete(f"/api/sets/{st['id']}")
    await user_client.delete(f"/api/songs/{s1['id']}")

    imported = await user_client.post("/api/import", json=bundle)
    assert imported.status_code == 200
    assert imported.json()["songs_created"] == 1
    assert imported.json()["sets_created"] == 1

    songs_after = await user_client.get("/api/songs")
    assert len(songs_after.json()["items"]) == 1
    restored = songs_after.json()["items"][0]
    assert restored["youtube_id"] == "m5exp000001"
    assert restored["artists"] == ["Artist X", "Artist Y"]
    assert set(restored["vibes"]) == {"Party", "House Vibes"}

    sets_after = await user_client.get("/api/sets")
    assert len(sets_after.json()["items"]) == 1
    assert sets_after.json()["items"][0]["name"] == "Saved Export Set"


@pytest.mark.slow
@pytest.mark.asyncio
async def test_queue_preview_under_200ms_for_5000_songs(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """NFR-01: Queue preview completes in under 200 ms with 5,000 seeded songs."""
    party = (await db_session.execute(select(Vibe).where(Vibe.slug == "party"))).scalar_one()
    artists = [Artist(name=f"PerfArtist_{i}") for i in range(50)]
    db_session.add_all(artists)
    await db_session.flush()

    songs = [
        Song(
            id=uuid.uuid4(),
            youtube_id=f"prf{i:08d}",
            title=f"Perf Song {i}",
            language="Hindi",
            duration_sec=200,
            hook_start_sec=30,
            hook_end_sec=90,
            energy=(i % 3) + 1,
        )
        for i in range(5000)
    ]
    db_session.add_all(songs)
    await db_session.flush()

    db_session.add_all(
        [
            SongArtist(song_id=song.id, artist_id=artists[idx % 50].id, position=0)
            for idx, song in enumerate(songs)
        ]
    )
    db_session.add_all([SongVibe(song_id=song.id, vibe_id=party.id) for song in songs])
    await db_session.commit()

    # Warm up SQLAlchemy statement cache & asyncpg prepared statements (steady-state NFR-01)
    warmup_payload = {
        "languages": ["Hindi"],
        "vibes": ["Party"],
        "artists": ["PerfArtist_0"],
        "energy": "only_bangers",
        "crowd": "20+",
        "limit": 30,
        "exclude_ids": [],
        "seed": 1,
    }
    warmup = await client.post("/api/sets/preview", json=warmup_payload)
    assert warmup.status_code == 200

    start = time.perf_counter()
    res = await client.post("/api/sets/preview", json=warmup_payload)
    elapsed_ms = (time.perf_counter() - start) * 1000.0
    assert res.status_code == 200
    assert res.json()["total_candidates"] == 5000
    assert len(res.json()["items"]) == 30
    assert elapsed_ms < 200.0
