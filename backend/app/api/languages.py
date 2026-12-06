from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.schemas.catalog import LanguageListResponse
from app.security import etag_response
from app.services.catalog import CatalogService

router = APIRouter(prefix="/languages", tags=["languages"])


def _get_service(db: Annotated[AsyncSession, Depends(get_db)]) -> CatalogService:
    return CatalogService(db)


@router.get("", response_model=LanguageListResponse)
async def list_languages(
    request: Request,
    service: Annotated[CatalogService, Depends(_get_service)],
) -> Response:
    """Return distinct playable languages with counts."""
    return etag_response(request, await service.list_languages())
