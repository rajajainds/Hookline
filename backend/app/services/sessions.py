import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import NotFoundError
from app.models import PlayEvent, PlaySession
from app.models.enums import PlayEventKind
from app.repositories.sessions import SessionRepository
from app.repositories.sets import SetRepository
from app.repositories.songs import SongRepository
from app.schemas.sets import (
    SessionCreateRequest,
    SessionEventCreate,
    SessionEventResponse,
    SessionResponse,
    SessionSummaryResponse,
    SessionSummarySong,
)


def _to_session_response(session_obj: PlaySession) -> SessionResponse:
    return SessionResponse(
        id=session_obj.id,
        set_id=session_obj.set_id,
        config=session_obj.config,
        started_at=session_obj.started_at,
        ended_at=session_obj.ended_at,
    )


class SessionsService:
    """Business logic for live playback sessions, event logging, and summaries."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.sessions = SessionRepository(session)
        self.sets = SetRepository(session)
        self.songs = SongRepository(session)

    async def create_session(self, payload: SessionCreateRequest) -> SessionResponse:
        """Start a new live playback session."""
        if payload.set_id is not None:
            set_obj = await self.sets.get_by_id(payload.set_id)
            if set_obj is None:
                raise NotFoundError(f"Set {payload.set_id} not found.")

        config = dict(payload.config)
        config["song_ids"] = [str(sid) for sid in payload.song_ids]

        play_session = PlaySession(set_id=payload.set_id, config=config)
        self.sessions.add(play_session)
        await self.session.commit()
        await self.session.refresh(play_session)
        return _to_session_response(play_session)

    async def log_event(
        self,
        session_id: uuid.UUID,
        payload: SessionEventCreate,
    ) -> SessionEventResponse:
        """Record a playback event for an active session."""
        play_session = await self.sessions.get_by_id(session_id)
        if play_session is None:
            raise NotFoundError(f"Session {session_id} not found.")

        song = await self.songs.get_by_id(payload.song_id)
        if song is None:
            raise NotFoundError(f"Song {payload.song_id} not found.")

        event = PlayEvent(
            session_id=session_id,
            song_id=payload.song_id,
            event=payload.event,
            at_sec=Decimal(str(payload.at_sec)) if payload.at_sec is not None else None,
        )
        self.sessions.add_event(event)
        await self.session.commit()
        await self.session.refresh(event)
        return SessionEventResponse(
            id=event.id,
            session_id=event.session_id,
            song_id=event.song_id,
            event=event.event,
            at_sec=float(event.at_sec) if event.at_sec is not None else None,
            created_at=event.created_at,
        )

    async def end_session(self, session_id: uuid.UUID) -> SessionResponse:
        """Mark a live session as ended."""
        play_session = await self.sessions.get_by_id(session_id)
        if play_session is None:
            raise NotFoundError(f"Session {session_id} not found.")
        if play_session.ended_at is None:
            play_session.ended_at = datetime.now(UTC)
            await self.session.commit()
            await self.session.refresh(play_session)
        return _to_session_response(play_session)

    async def get_summary(self, session_id: uuid.UUID) -> SessionSummaryResponse:
        """Compute played/skipped counts and ordered song statuses for the End screen."""
        play_session = await self.sessions.get_with_events(session_id)
        if play_session is None:
            raise NotFoundError(f"Session {session_id} not found.")

        events_by_song: dict[uuid.UUID, list[PlayEventKind]] = {}
        ordered_song_ids: list[uuid.UUID] = []
        seen_ids: set[uuid.UUID] = set()

        for ev in play_session.events:
            events_by_song.setdefault(ev.song_id, []).append(ev.event)
            if ev.song_id not in seen_ids:
                seen_ids.add(ev.song_id)
                ordered_song_ids.append(ev.song_id)

        for raw_id in play_session.config.get("song_ids", []):
            try:
                sid = uuid.UUID(str(raw_id))
            except ValueError:
                continue
            if sid not in seen_ids:
                seen_ids.add(sid)
                ordered_song_ids.append(sid)

        song_map = await self.songs.get_many_with_relations(ordered_song_ids)

        items: list[SessionSummarySong] = []
        played_count = 0
        skipped_count = 0

        for sid in ordered_song_ids:
            ev_list = events_by_song.get(sid, [])
            status_val: Literal["played", "skipped", "removed", "queued"]
            if PlayEventKind.SKIP in ev_list or PlayEventKind.ERROR in ev_list:
                status_val = "skipped"
                skipped_count += 1
            elif PlayEventKind.REMOVE in ev_list and PlayEventKind.START not in ev_list:
                status_val = "removed"
            elif ev_list:
                status_val = "played"
                played_count += 1
            else:
                status_val = "queued"

            song = song_map.get(sid)
            artists = (
                [
                    link.artist.name
                    for link in sorted(song.artist_links, key=lambda item: item.position)
                ]
                if song is not None
                else []
            )
            items.append(
                SessionSummarySong(
                    song_id=sid,
                    youtube_id=song.youtube_id if song is not None else None,
                    title=song.title if song is not None else "Removed song",
                    artists=artists,
                    status=status_val,
                )
            )

        return SessionSummaryResponse(
            session_id=play_session.id,
            started_at=play_session.started_at,
            ended_at=play_session.ended_at,
            played_count=played_count,
            skipped_count=skipped_count,
            items=items,
        )
