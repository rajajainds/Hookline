import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import ForbiddenError
from app.schemas.songs import (
    SongBlockedUpdate,
    SongCreate,
    SongHookUpdate,
    SongListResponse,
    SongResponse,
    SongUpdate,
)
from app.security import etag_response
from app.services.auth import is_admin_request, require_admin
from app.services.songs import SongsService

router = APIRouter(prefix="/songs", tags=["songs"])


def _get_service(db: Annotated[AsyncSession, Depends(get_db)]) -> SongsService:
    return SongsService(db)


ServiceDep = Annotated[SongsService, Depends(_get_service)]


@router.get("", response_model=SongListResponse)
async def list_songs(
    request: Request,
    service: ServiceDep,
    q: str | None = None,
    language: str | None = None,
    vibe: str | None = None,
    artist: str | None = None,
    blocked: bool | None = None,
    needs_tuning: bool | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Response:
    """List songs filtered by optional search, language, vibe, artist, or flags."""
    result = await service.list_songs(
        q=q,
        language=language,
        vibe=vibe,
        artist=artist,
        blocked=blocked,
        needs_tuning=needs_tuning,
        limit=limit,
        offset=offset,
    )
    return etag_response(request, result)


@router.post(
    "",
    response_model=SongResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_admin)],
)
async def create_song(payload: SongCreate, service: ServiceDep) -> SongResponse:
    """Create a song with ordered artists and vibes (Admin only)."""
    return await service.create_song(payload)


@router.get("/{song_id}", response_model=SongResponse)
async def get_song(song_id: uuid.UUID, service: ServiceDep) -> SongResponse:
    """Fetch a single song by ID."""
    return await service.get_song(song_id)


@router.patch(
    "/{song_id}",
    response_model=SongResponse,
    dependencies=[Depends(require_admin)],
)
async def update_song(
    song_id: uuid.UUID,
    payload: SongUpdate,
    service: ServiceDep,
) -> SongResponse:
    """Partially update a song (Admin only)."""
    return await service.update_song(song_id, payload)


@router.delete(
    "/{song_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_admin)],
)
async def delete_song(song_id: uuid.UUID, service: ServiceDep) -> Response:
    """Delete a song and cascade its relation rows (Admin only)."""
    await service.delete_song(song_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{song_id}/hook",
    response_model=SongResponse,
    dependencies=[Depends(require_admin)],
)
async def update_song_hook(
    song_id: uuid.UUID,
    payload: SongHookUpdate,
    service: ServiceDep,
) -> SongResponse:
    """Save a hook adjustment or tuning vote for a song (Admin only)."""
    return await service.update_hook(song_id, payload)


@router.post("/{song_id}/blocked", response_model=SongResponse)
async def set_song_blocked(
    song_id: uuid.UUID,
    payload: SongBlockedUpdate,
    service: ServiceDep,
    request: Request,
) -> SongResponse:
    """Flag a song as blocked during playback, or unblock it (Admin only)."""
    if not payload.blocked and not is_admin_request(request):
        raise ForbiddenError("Admin password login is required to unblock songs.")
    return await service.set_blocked(song_id, payload.blocked)
