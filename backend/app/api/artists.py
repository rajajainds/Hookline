from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.schemas.catalog import ArtistListResponse
from app.security import etag_response
from app.services.catalog import CatalogService

router = APIRouter(prefix="/artists", tags=["artists"])


def _get_service(db: Annotated[AsyncSession, Depends(get_db)]) -> CatalogService:
    return CatalogService(db)


@router.get("", response_model=ArtistListResponse)
async def list_artists(
    request: Request,
    service: Annotated[CatalogService, Depends(_get_service)],
    language: Annotated[list[str] | None, Query()] = None,
    vibe: Annotated[list[str] | None, Query()] = None,
    q: str | None = None,
) -> Response:
    """List artists with playable song counts filtered by language, vibe, and search."""
    return etag_response(request, await service.list_artists(language=language, vibe=vibe, q=q))
