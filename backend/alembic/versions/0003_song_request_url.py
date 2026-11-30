"""Add song_url column to song_requests table.

Revision ID: 0003_song_request_url
Revises: 0002_users_and_set_ownership
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_song_request_url"
down_revision: str | None = "0002_users_and_set_ownership"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add nullable song_url column on song_requests."""
    op.add_column("song_requests", sa.Column("song_url", sa.Text(), nullable=True))


def downgrade() -> None:
    """Remove song_url column from song_requests."""
    op.drop_column("song_requests", "song_url")
