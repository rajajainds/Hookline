import time

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api import auth as auth_api
from app.config import settings
from app.main import app
from app.models import User
from app.services.auth import issue_user_token


@pytest.mark.asyncio
async def test_auth_config_and_me_defaults(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """GET /api/auth/config and /api/auth/me reflect configured auth flags and guest state."""
    monkeypatch.setattr(settings, "google_client_id", "")
    monkeypatch.setattr(settings, "admin_password", "")

    cfg = await client.get("/api/auth/config")
    assert cfg.status_code == 200
    assert cfg.json() == {
        "google_enabled": False,
        "google_client_id": None,
        "admin_configured": False,
    }

    me = await client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json() == {"user": None, "is_admin": False}


@pytest.mark.asyncio
async def test_admin_login_cookie_and_logout_flow(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Secret-password admin login validates configuration, wrong password, cookie, and logout."""
    monkeypatch.setattr(settings, "admin_password", "")
    not_cfg = await client.post("/api/admin/login", json={"password": "secret"})
    assert not_cfg.status_code == 400
    assert not_cfg.json()["error"]["code"] == "admin_not_configured"

    monkeypatch.setattr(settings, "admin_password", "super-secret-dj")
    wrong = await client.post("/api/admin/login", json={"password": "wrong"})
    assert wrong.status_code == 401
    assert wrong.json()["error"]["code"] == "invalid_admin_password"

    ok = await client.post("/api/admin/login", json={"password": "super-secret-dj"})
    assert ok.status_code == 200
    assert ok.json() == {"is_admin": True}

    me_after = await client.get("/api/auth/me")
    assert me_after.status_code == 200
    assert me_after.json()["is_admin"] is True

    # Now creating a category/vibe succeeds with the admin cookie
    vibe_res = await client.post("/api/vibes", json={"name": "Desi Hip Hop"})
    assert vibe_res.status_code == 201

    logout_res = await client.post("/api/admin/logout")
    assert logout_res.status_code == 204

    me_logged_out = await client.get("/api/auth/me")
    assert me_logged_out.json()["is_admin"] is False

    forbidden_after = await client.post("/api/vibes", json={"name": "Blocked Category"})
    assert forbidden_after.status_code == 403
    assert forbidden_after.json()["error"]["code"] == "forbidden"


@pytest.mark.asyncio
async def test_admin_rbac_locks_catalog_mutations_but_allows_public_reads(
    client: AsyncClient,
    admin_client: AsyncClient,
) -> None:
    """Unauthenticated callers cannot mutate catalog/categories/backups, only read & play."""
    song_payload = {
        "youtube_id": "rbac0000001",
        "title": "Public Check",
        "artists": ["DJ"],
        "language": "Hindi",
        "duration_sec": 200,
        "hook_start_sec": 30,
        "hook_end_sec": 90,
        "energy": 2,
        "vibes": ["Party"],
    }
    assert (await client.post("/api/songs", json=song_payload)).status_code == 403
    assert (await client.post("/api/vibes", json={"name": "NewCat"})).status_code == 403
    assert (
        await client.post("/api/youtube/resolve", json={"url": "https://youtu.be/rbac0000001"})
    ).status_code == 403
    assert (
        await client.post(
            "/api/youtube/playlist-import",
            json={
                "url": "https://youtu.be/playlist?list=PL1",
                "language": "Hindi",
                "vibes": ["Party"],
            },
        )
    ).status_code == 403
    assert (await client.get("/api/export")).status_code == 403

    created = await admin_client.post("/api/songs", json=song_payload)
    assert created.status_code == 201
    song_id = created.json()["id"]

    assert (await client.patch(f"/api/songs/{song_id}", json={"title": "Hack"})).status_code == 403
    assert (await client.delete(f"/api/songs/{song_id}")).status_code == 403
    assert (
        await client.post(
            f"/api/songs/{song_id}/hook",
            json={"start_sec": 10, "end_sec": 40, "kind": "drag"},
        )
    ).status_code == 403

    # Live player auto-blocking on error works, but unblocking requires Admin
    assert (
        await client.post(f"/api/songs/{song_id}/blocked", json={"blocked": True})
    ).status_code == 200
    assert (
        await client.post(f"/api/songs/{song_id}/blocked", json={"blocked": False})
    ).status_code == 403

    # Public browsing + crowd request submission work anonymously
    assert (await client.get("/api/songs")).status_code == 200
    req_res = await client.post("/api/requests", json={"title_text": "Public Req"})
    assert req_res.status_code == 201
    req_id = req_res.json()["id"]
    assert (
        await client.patch(f"/api/requests/{req_id}", json={"status": "added"})
    ).status_code == 403


@pytest.mark.asyncio
async def test_google_login_verifies_id_token_and_scopes_saved_sets_per_user(
    client: AsyncClient,
    admin_client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Google Sign-In verifies ID token, persists User, and isolates saved sets by owner."""
    monkeypatch.setattr(settings, "google_client_id", "")
    not_cfg = await client.post("/api/auth/google", json={"id_token": "tok-1"})
    assert not_cfg.status_code == 400
    assert not_cfg.json()["error"]["code"] == "google_not_configured"

    monkeypatch.setattr(settings, "google_client_id", "client-id-123.apps.googleusercontent.com")
    exp_future = str(int(time.time()) + 3600)

    def tokeninfo_handler(request: httpx.Request) -> httpx.Response:
        tok = request.url.params.get("id_token")
        if tok == "valid-google-token":
            return httpx.Response(
                200,
                json={
                    "sub": "sub-alice-1",
                    "email": "alice@gmail.com",
                    "email_verified": "true",
                    "name": "Alice DJ",
                    "picture": "https://example.com/alice.png",
                    "aud": "client-id-123.apps.googleusercontent.com",
                    "iss": "https://accounts.google.com",
                    "exp": exp_future,
                },
            )
        if tok == "wrong-aud-token":
            return httpx.Response(
                200,
                json={
                    "sub": "sub-mallory",
                    "email": "mallory@gmail.com",
                    "email_verified": "true",
                    "aud": "other-app.apps.googleusercontent.com",
                    "iss": "https://accounts.google.com",
                    "exp": exp_future,
                },
            )
        return httpx.Response(400, json={"error_description": "Invalid Value"})

    monkeypatch.setattr(
        auth_api,
        "_make_google_http_client",
        lambda: httpx.AsyncClient(transport=httpx.MockTransport(tokeninfo_handler)),
    )

    # Seed one song as Admin
    song_res = await admin_client.post(
        "/api/songs",
        json={
            "youtube_id": "goog0000001",
            "title": "Google Set Track",
            "artists": ["DJ"],
            "language": "Hindi",
            "duration_sec": 210,
            "hook_start_sec": 40,
            "hook_end_sec": 100,
            "energy": 3,
            "vibes": ["Party"],
        },
    )
    assert song_res.status_code == 201
    song_id = song_res.json()["id"]

    # Saving/listing sets without Google login returns 401
    anon_save = await client.post(
        "/api/sets",
        json={"name": "Anon Set", "config": {}, "song_ids": [song_id]},
    )
    assert anon_save.status_code == 401
    assert anon_save.json()["error"]["code"] == "google_login_required"
    assert (await client.get("/api/sets")).status_code == 401

    wrong_aud = await client.post("/api/auth/google", json={"id_token": "wrong-aud-token"})
    assert wrong_aud.status_code == 401
    assert wrong_aud.json()["error"]["code"] == "invalid_google_token"

    login = await client.post("/api/auth/google", json={"id_token": "valid-google-token"})
    assert login.status_code == 200
    assert login.json()["user"]["email"] == "alice@gmail.com"
    assert login.json()["user"]["name"] == "Alice DJ"

    # Cookie works to save and list Alice's set
    saved = await client.post(
        "/api/sets",
        json={"name": "Alice Night", "config": {"vibes": ["Party"]}, "song_ids": [song_id]},
    )
    assert saved.status_code == 201
    alice_set_id = saved.json()["id"]

    listed = await client.get("/api/sets")
    assert listed.status_code == 200
    assert [s["name"] for s in listed.json()["items"]] == ["Alice Night"]

    # Another Google user cannot view, rename, or delete Alice's set
    bob = User(google_sub="sub-bob-2", email="bob@gmail.com", name="Bob", picture_url=None)
    db_session.add(bob)
    await db_session.commit()
    await db_session.refresh(bob)

    bob_headers = {"Authorization": f"Bearer {issue_user_token(bob.id)}"}
    bob_client = AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
        headers=bob_headers,
    )
    async with bob_client:
        assert (await bob_client.get("/api/sets")).json()["items"] == []
        assert (await bob_client.get(f"/api/sets/{alice_set_id}")).status_code == 404
        assert (
            await bob_client.patch(f"/api/sets/{alice_set_id}", json={"name": "Stolen"})
        ).status_code == 404
        assert (await bob_client.delete(f"/api/sets/{alice_set_id}")).status_code == 404

    # DB has User persisted
    stored_alice = (
        await db_session.execute(select(User).where(User.google_sub == "sub-alice-1"))
    ).scalar_one_or_none()
    assert stored_alice is not None
