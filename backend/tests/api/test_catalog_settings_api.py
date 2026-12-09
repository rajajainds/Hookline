import pytest
from httpx import AsyncClient


async def _add_song(
    client: AsyncClient,
    *,
    youtube_id: str,
    title: str,
    artists: list[str],
    language: str,
    vibes: list[str],
    embeddable: bool = True,
) -> str:
    res = await client.post(
        "/api/songs",
        json={
            "youtube_id": youtube_id,
            "title": title,
            "artists": artists,
            "language": language,
            "duration_sec": 200,
            "hook_start_sec": 30,
            "hook_end_sec": 90,
            "energy": 2,
            "vibes": vibes,
            "embeddable": embeddable,
        },
    )
    assert res.status_code == 201
    return str(res.json()["id"])


@pytest.mark.asyncio
async def test_counts_exclude_blocked_and_non_embeddable_songs(admin_client: AsyncClient) -> None:
    """Vibe, language, and artist counts include only playable songs."""
    await _add_song(
        admin_client,
        youtube_id="m4cnt000001",
        title="Playable Hindi Party",
        artists=["Arijit Singh"],
        language="Hindi",
        vibes=["Party"],
        embeddable=True,
    )
    blocked_id = await _add_song(
        admin_client,
        youtube_id="m4cnt000002",
        title="Blocked Hindi Party",
        artists=["Arijit Singh", "Blocked Only"],
        language="Hindi",
        vibes=["Party"],
        embeddable=True,
    )
    block_res = await admin_client.post(f"/api/songs/{blocked_id}/blocked", json={"blocked": True})
    assert block_res.status_code == 200

    await _add_song(
        admin_client,
        youtube_id="m4cnt000003",
        title="Non-embeddable Tamil Party",
        artists=["Anirudh"],
        language="Tamil",
        vibes=["Party"],
        embeddable=False,
    )

    vibes_res = await admin_client.get("/api/vibes")
    assert vibes_res.status_code == 200
    party = next(v for v in vibes_res.json()["items"] if v["name"] == "Party")
    assert party["song_count"] == 1

    langs_res = await admin_client.get("/api/languages")
    assert langs_res.status_code == 200
    assert langs_res.json()["items"] == [{"language": "Hindi", "song_count": 1}]

    artists_res = await admin_client.get("/api/artists")
    assert artists_res.status_code == 200
    assert [(a["name"], a["song_count"]) for a in artists_res.json()["items"]] == [
        ("Arijit Singh", 1)
    ]


@pytest.mark.asyncio
async def test_vibes_crud_and_builtin_protection(admin_client: AsyncClient) -> None:
    """Custom vibes can be created, renamed, deleted (tag only); built-in delete returns 409."""
    created = await admin_client.post("/api/vibes", json={"name": "Sufi"})
    assert created.status_code == 201
    vibe_id = created.json()["id"]
    assert created.json()["slug"] == "sufi"
    assert created.json()["is_builtin"] is False

    song_id = await _add_song(
        admin_client,
        youtube_id="m4vibe00001",
        title="Sufi Song",
        artists=["Nusrat"],
        language="Urdu",
        vibes=["Sufi"],
    )

    renamed = await admin_client.patch(f"/api/vibes/{vibe_id}", json={"name": "Sufi Nights"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Sufi Nights"
    assert renamed.json()["slug"] == "sufi-nights"

    deleted = await admin_client.delete(f"/api/vibes/{vibe_id}")
    assert deleted.status_code == 204

    # Song still exists after custom vibe tag deletion
    song_res = await admin_client.get(f"/api/songs/{song_id}")
    assert song_res.status_code == 200
    assert song_res.json()["vibes"] == []

    # Built-in vibe cannot be deleted -> 409 builtin_vibe
    vibes_res = await admin_client.get("/api/vibes")
    party_id = next(v["id"] for v in vibes_res.json()["items"] if v["name"] == "Party")
    builtin_del = await admin_client.delete(f"/api/vibes/{party_id}")
    assert builtin_del.status_code == 409
    assert builtin_del.json()["error"]["code"] == "builtin_vibe"


@pytest.mark.asyncio
async def test_artists_filter_and_case_insensitive_search(admin_client: AsyncClient) -> None:
    """GET /api/artists filters by language/vibe and searches q case-insensitively."""
    await _add_song(
        admin_client,
        youtube_id="m4art000001",
        title="Punjabi Banger",
        artists=["Diljit Dosanjh"],
        language="Punjabi",
        vibes=["Party"],
    )
    await _add_song(
        admin_client,
        youtube_id="m4art000002",
        title="Hindi Chill",
        artists=["Prateek Kuhad"],
        language="Hindi",
        vibes=["Chill"],
    )

    res = await admin_client.get(
        "/api/artists",
        params={"language": "Punjabi", "vibe": "Party", "q": "diljit"},
    )
    assert res.status_code == 200
    items = res.json()["items"]
    assert len(items) == 1
    assert items[0]["name"] == "Diljit Dosanjh"
    assert items[0]["song_count"] == 1


@pytest.mark.asyncio
async def test_settings_roundtrip_and_validation(client: AsyncClient) -> None:
    """GET/PUT /api/settings persists valid values and validates crossfade and volume."""
    initial = await client.get("/api/settings")
    assert initial.status_code == 200
    assert initial.json() == {
        "crossfade_sec": 6,
        "volume": 90,
        "display_name": "Local DJ",
    }

    updated = await client.put(
        "/api/settings",
        json={"crossfade_sec": 8, "volume": 75, "display_name": "Raja"},
    )
    assert updated.status_code == 200
    assert updated.json() == {
        "crossfade_sec": 8,
        "volume": 75,
        "display_name": "Raja",
    }

    fetched = await client.get("/api/settings")
    assert fetched.status_code == 200
    assert fetched.json()["display_name"] == "Raja"

    bad_cf = await client.put(
        "/api/settings",
        json={"crossfade_sec": 1, "volume": 80, "display_name": "Raja"},
    )
    assert bad_cf.status_code == 422
    assert bad_cf.json()["error"]["code"] == "validation_error"
    assert "crossfade_sec" in bad_cf.json()["error"]["fields"]

    bad_vol = await client.put(
        "/api/settings",
        json={"crossfade_sec": 6, "volume": 120, "display_name": "Raja"},
    )
    assert bad_vol.status_code == 422
    assert "volume" in bad_vol.json()["error"]["fields"]
