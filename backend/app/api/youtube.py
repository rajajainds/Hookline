from typing import Annotated

import httpx
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_db
from app.schemas.youtube import (
    PlaylistImportRequest,
    PlaylistImportResponse,
    YouTubeResolveRequest,
    YouTubeResolveResponse,
)
from app.services.auth import require_admin
from app.services.youtube_resolver import YouTubeResolver

router = APIRouter(prefix="/youtube", tags=["youtube"])


def _make_resolver() -> YouTubeResolver:
    """Create a YouTubeResolver using the server-side API key from settings."""
    client = httpx.AsyncClient(timeout=10.0)
    return YouTubeResolver(api_key=settings.youtube_api_key, http_client=client)


@router.post(
    "/resolve", response_model=YouTubeResolveResponse, dependencies=[Depends(require_admin)]
)
async def resolve_youtube_url(payload: YouTubeResolveRequest) -> YouTubeResolveResponse:
    """Resolve a YouTube or YouTube Music link into video/playlist metadata (Admin only)."""
    resolver = _make_resolver()
    try:
        result = await resolver.resolve(payload.url)
    finally:
        await resolver.http_client.aclose()
    return YouTubeResolveResponse(
        kind=result.kind,
        youtube_id=result.youtube_id,
        playlist_id=result.playlist_id,
        title=result.title,
        channel=result.channel,
        duration_sec=result.duration_sec,
        embeddable=result.embeddable,
        provider=result.provider,
    )


@router.post(
    "/playlist-import",
    response_model=PlaylistImportResponse,
    dependencies=[Depends(require_admin)],
)
async def import_youtube_playlist(
    payload: PlaylistImportRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PlaylistImportResponse:
    """Import a YouTube or YouTube Music playlist as draft songs (Admin only)."""
    resolver = _make_resolver()
    try:
        imported, skipped = await resolver.import_playlist(
            session=db,
            url=payload.url,
            language=payload.language,
            vibes=payload.vibes,
        )
    finally:
        await resolver.http_client.aclose()
    return PlaylistImportResponse(
        imported=len(imported),
        skipped=skipped,
        songs=imported,
    )
