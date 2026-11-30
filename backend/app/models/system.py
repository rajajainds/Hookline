import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Text, text
from sqlalchemy import Enum as SqlEnum
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.enums import RequestStatus


class SongRequest(Base):
    """Missing song submitted from Tonight's set for later addition."""

    __tablename__ = "song_requests"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )
    title_text: Mapped[str] = mapped_column(Text, nullable=False)
    artist_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    song_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[RequestStatus] = mapped_column(
        SqlEnum(
            RequestStatus,
            name="request_status",
            values_callable=lambda obj: [e.value for e in obj],
        ),
        nullable=False,
        default=RequestStatus.OPEN,
        server_default=text("'open'::request_status"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )


class Setting(Base):
    """Key-value configuration store (crossfade_sec, volume, display_name)."""

    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(Text, primary_key=True)
    value: Mapped[Any] = mapped_column(JSONB, nullable=False)
