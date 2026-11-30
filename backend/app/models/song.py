import uuid
from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    text,
)
from sqlalchemy import Enum as SqlEnum
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.enums import HookVoteKind

if TYPE_CHECKING:
    from app.models.vibe import SongVibe


class Song(Base):
    """A track stored by YouTube ID with its hook window and selection tags."""

    __tablename__ = "songs"
    __table_args__ = (
        CheckConstraint("duration_sec > 0", name="songs_duration_sec_check"),
        CheckConstraint("hook_start_sec >= 0", name="songs_hook_start_sec_check"),
        CheckConstraint("energy BETWEEN 1 AND 3", name="songs_energy_check"),
        CheckConstraint("hook_end_sec >= hook_start_sec + 5", name="hook_order"),
        CheckConstraint("hook_end_sec <= duration_sec", name="hook_inside"),
        Index("songs_language_idx", "language"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )
    youtube_id: Mapped[str] = mapped_column(String(11), nullable=False, unique=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    language: Mapped[str] = mapped_column(Text, nullable=False)
    duration_sec: Mapped[int] = mapped_column(Integer, nullable=False)
    hook_start_sec: Mapped[Decimal] = mapped_column(Numeric(7, 2), nullable=False)
    hook_end_sec: Mapped[Decimal] = mapped_column(Numeric(7, 2), nullable=False)
    energy: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=2,
        server_default=text("2"),
    )
    embeddable: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )
    is_blocked: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    needs_tuning: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )

    artist_links: Mapped[list["SongArtist"]] = relationship(
        back_populates="song",
        cascade="all, delete-orphan",
        order_by="SongArtist.position",
    )
    vibe_links: Mapped[list["SongVibe"]] = relationship(
        back_populates="song",
        cascade="all, delete-orphan",
    )
    hook_votes: Mapped[list["HookVote"]] = relationship(
        back_populates="song",
        cascade="all, delete-orphan",
    )


class Artist(Base):
    """Normalised artist record used for guest-list counts and search."""

    __tablename__ = "artists"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )
    name: Mapped[str] = mapped_column(Text, nullable=False, unique=True)

    song_links: Mapped[list["SongArtist"]] = relationship(
        back_populates="artist",
        cascade="all, delete-orphan",
    )


class SongArtist(Base):
    """Ordered many-to-many link between songs and artists."""

    __tablename__ = "song_artists"
    __table_args__ = (Index("song_artists_artist_idx", "artist_id"),)

    song_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("songs.id", ondelete="CASCADE"),
        primary_key=True,
    )
    artist_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("artists.id", ondelete="CASCADE"),
        primary_key=True,
    )
    position: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=0,
        server_default=text("0"),
    )

    song: Mapped["Song"] = relationship(back_populates="artist_links")
    artist: Mapped["Artist"] = relationship(back_populates="song_links")


class HookVote(Base):
    """History of user hook adjustments, confirmations, and rejections."""

    __tablename__ = "hook_votes"
    __table_args__ = (Index("hook_votes_song_idx", "song_id", text("created_at DESC")),)

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )
    song_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("songs.id", ondelete="CASCADE"),
        nullable=False,
    )
    start_sec: Mapped[Decimal] = mapped_column(Numeric(7, 2), nullable=False)
    end_sec: Mapped[Decimal] = mapped_column(Numeric(7, 2), nullable=False)
    kind: Mapped[HookVoteKind] = mapped_column(
        SqlEnum(
            HookVoteKind,
            name="hook_vote_kind",
            values_callable=lambda obj: [e.value for e in obj],
        ),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )

    song: Mapped["Song"] = relationship(back_populates="hook_votes")
