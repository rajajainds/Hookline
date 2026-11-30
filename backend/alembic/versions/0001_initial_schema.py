"""Initial Hookline schema (Appendix A).

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-25
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001_initial_schema"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

hook_vote_kind = postgresql.ENUM(
    "confirm",
    "reject",
    "drag",
    "click",
    name="hook_vote_kind",
    create_type=False,
)
play_event_kind = postgresql.ENUM(
    "start",
    "hook_out",
    "skip",
    "full",
    "error",
    "remove",
    name="play_event_kind",
    create_type=False,
)
request_status = postgresql.ENUM(
    "open",
    "added",
    "dismissed",
    name="request_status",
    create_type=False,
)


def upgrade() -> None:
    """Create enums, tables, constraints, and indexes matching Appendix A."""
    bind = op.get_bind()
    hook_vote_kind.create(bind, checkfirst=True)
    play_event_kind.create(bind, checkfirst=True)
    request_status.create(bind, checkfirst=True)

    op.create_table(
        "songs",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("youtube_id", sa.String(length=11), nullable=False, unique=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("language", sa.Text(), nullable=False),
        sa.Column("duration_sec", sa.Integer(), nullable=False),
        sa.Column("hook_start_sec", sa.Numeric(precision=7, scale=2), nullable=False),
        sa.Column("hook_end_sec", sa.Numeric(precision=7, scale=2), nullable=False),
        sa.Column("energy", sa.SmallInteger(), nullable=False, server_default=sa.text("2")),
        sa.Column("embeddable", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("is_blocked", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("needs_tuning", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint("duration_sec > 0", name="songs_duration_sec_check"),
        sa.CheckConstraint("hook_start_sec >= 0", name="songs_hook_start_sec_check"),
        sa.CheckConstraint("energy BETWEEN 1 AND 3", name="songs_energy_check"),
        sa.CheckConstraint("hook_end_sec >= hook_start_sec + 5", name="hook_order"),
        sa.CheckConstraint("hook_end_sec <= duration_sec", name="hook_inside"),
    )
    op.create_index("songs_language_idx", "songs", ["language"])

    op.create_table(
        "artists",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("name", sa.Text(), nullable=False, unique=True),
    )

    op.create_table(
        "song_artists",
        sa.Column(
            "song_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("songs.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "artist_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("artists.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("position", sa.SmallInteger(), nullable=False, server_default=sa.text("0")),
    )
    op.create_index("song_artists_artist_idx", "song_artists", ["artist_id"])

    op.create_table(
        "vibes",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("name", sa.Text(), nullable=False, unique=True),
        sa.Column("slug", sa.Text(), nullable=False, unique=True),
        sa.Column("is_builtin", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("theme", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )

    op.create_table(
        "song_vibes",
        sa.Column(
            "song_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("songs.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "vibe_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("vibes.id", ondelete="CASCADE"),
            primary_key=True,
        ),
    )
    op.create_index("song_vibes_vibe_idx", "song_vibes", ["vibe_id"])

    op.create_table(
        "hook_votes",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "song_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("songs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("start_sec", sa.Numeric(precision=7, scale=2), nullable=False),
        sa.Column("end_sec", sa.Numeric(precision=7, scale=2), nullable=False),
        sa.Column("kind", hook_vote_kind, nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index(
        "hook_votes_song_idx",
        "hook_votes",
        ["song_id", sa.text("created_at DESC")],
    )

    op.create_table(
        "sets",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column(
            "config",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )

    op.create_table(
        "set_items",
        sa.Column(
            "set_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("sets.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("position", sa.Integer(), primary_key=True),
        sa.Column(
            "song_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("songs.id", ondelete="CASCADE"),
            nullable=False,
        ),
    )

    op.create_table(
        "play_sessions",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "set_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("sets.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "config",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "play_events",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "session_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("play_sessions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "song_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("songs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("event", play_event_kind, nullable=False),
        sa.Column("at_sec", sa.Numeric(precision=7, scale=2), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("play_events_session_idx", "play_events", ["session_id", "created_at"])

    op.create_table(
        "song_requests",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("title_text", sa.Text(), nullable=False),
        sa.Column("artist_text", sa.Text(), nullable=True),
        sa.Column(
            "status",
            request_status,
            nullable=False,
            server_default=sa.text("'open'::request_status"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )

    op.create_table(
        "settings",
        sa.Column("key", sa.Text(), primary_key=True),
        sa.Column("value", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    )


def downgrade() -> None:
    """Drop all tables and custom enums cleanly."""
    op.drop_table("settings")
    op.drop_table("song_requests")
    op.drop_index("play_events_session_idx", table_name="play_events")
    op.drop_table("play_events")
    op.drop_table("play_sessions")
    op.drop_table("set_items")
    op.drop_table("sets")
    op.drop_index("hook_votes_song_idx", table_name="hook_votes")
    op.drop_table("hook_votes")
    op.drop_index("song_vibes_vibe_idx", table_name="song_vibes")
    op.drop_table("song_vibes")
    op.drop_table("vibes")
    op.drop_index("song_artists_artist_idx", table_name="song_artists")
    op.drop_table("song_artists")
    op.drop_table("artists")
    op.drop_index("songs_language_idx", table_name="songs")
    op.drop_table("songs")

    bind = op.get_bind()
    request_status.drop(bind, checkfirst=True)
    play_event_kind.drop(bind, checkfirst=True)
    hook_vote_kind.drop(bind, checkfirst=True)
