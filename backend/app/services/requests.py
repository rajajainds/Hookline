import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import NotFoundError
from app.models import SongRequest
from app.models.enums import RequestStatus
from app.repositories.requests import RequestRepository
from app.schemas.requests import (
    SongRequestCreate,
    SongRequestListResponse,
    SongRequestResponse,
    SongRequestUpdate,
)


def _to_response(req: SongRequest) -> SongRequestResponse:
    return SongRequestResponse(
        id=req.id,
        title_text=req.title_text,
        artist_text=req.artist_text,
        song_url=req.song_url,
        status=req.status,
        created_at=req.created_at,
    )


class RequestsService:
    """Business logic for missing song requests."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.requests = RequestRepository(session)

    async def list_requests(
        self,
        status_filter: RequestStatus | None = None,
    ) -> SongRequestListResponse:
        """List song requests filtered optionally by triage status."""
        rows = await self.requests.list_by_status(status_filter)
        return SongRequestListResponse(items=[_to_response(row) for row in rows])

    async def create_request(self, payload: SongRequestCreate) -> SongRequestResponse:
        """Log a missing song request."""
        req = SongRequest(
            title_text=payload.title_text,
            artist_text=payload.artist_text,
            song_url=payload.song_url,
            status=RequestStatus.OPEN,
        )
        self.requests.add(req)
        await self.session.commit()
        await self.session.refresh(req)
        return _to_response(req)

    async def update_request(
        self,
        request_id: uuid.UUID,
        payload: SongRequestUpdate,
    ) -> SongRequestResponse:
        """Update triage status of a song request."""
        req = await self.requests.get_by_id(request_id)
        if req is None:
            raise NotFoundError(f"Request {request_id} not found.")
        req.status = payload.status
        await self.session.commit()
        await self.session.refresh(req)
        return _to_response(req)
