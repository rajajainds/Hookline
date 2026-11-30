import uuid
from typing import TYPE_CHECKING, Any

from sqlalchemy import Boolean, ForeignKey, Index, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base

if TYPE_CHECKING:
    from app.models.song import Song


class Vibe(Base):
    """Mood/category tag on songs (built-ins protected, theme reserved for future)."""

    __tablename__ = "vibes"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )
    name: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    slug: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    is_builtin: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    theme: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)

    song_links: Mapped[list["SongVibe"]] = relationship(
        back_populates="vibe",
        cascade="all, delete-orphan",
    )


class SongVibe(Base):
    """Many-to-many link between songs and vibes."""

    __tablename__ = "song_vibes"
    __table_args__ = (Index("song_vibes_vibe_idx", "vibe_id"),)

    song_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("songs.id", ondelete="CASCADE"),
        primary_key=True,
    )
    vibe_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("vibes.id", ondelete="CASCADE"),
        primary_key=True,
    )

    song: Mapped["Song"] = relationship(back_populates="vibe_links")
    vibe: Mapped["Vibe"] = relationship(back_populates="song_links")
