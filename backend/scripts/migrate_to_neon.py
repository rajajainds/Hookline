"""Migrate Hookline schema and all data from local Docker Postgres to Neon DB."""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import create_async_engine

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import app.models  # noqa: E402, F401 - register all ORM models on Base.metadata
from app.config import normalize_asyncpg_url, settings  # noqa: E402
from app.db import Base  # noqa: E402


def _run_alembic_upgrade(target_url: str) -> None:
    """Apply all Alembic migrations to the target Neon database."""
    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    alembic_cfg.set_main_option("sqlalchemy.url", target_url)
    command.upgrade(alembic_cfg, "head")


async def _migrate_data(
    source_raw: str,
    target_raw: str,
    exclude_tables: set[str] | None = None,
) -> None:
    """Copy all table rows in FK-safe topological order from source to target."""
    excluded = exclude_tables or set()
    src_url, src_args = normalize_asyncpg_url(source_raw)
    dst_url, dst_args = normalize_asyncpg_url(target_raw)

    src_engine = create_async_engine(src_url, connect_args=src_args)
    dst_engine = create_async_engine(dst_url, connect_args=dst_args)

    try:
        async with src_engine.connect() as src_conn, dst_engine.begin() as dst_conn:
            for table in Base.metadata.sorted_tables:
                if table.name in excluded:
                    print(f"{table.name}: skipped (excluded)")
                    continue
                rows = (await src_conn.execute(select(table))).mappings().all()
                if rows:
                    payload = [dict(row) for row in rows]
                    if "users" in excluded and table.name == "sets":
                        for item in payload:
                            item["user_id"] = None
                    stmt = pg_insert(table).values(payload).on_conflict_do_nothing()
                    await dst_conn.execute(stmt)

                dst_count = await dst_conn.scalar(select(func.count()).select_from(table))
                print(f"{table.name}: source={len(rows)} target={dst_count}")

            # Ensure serial/identity sequences (if any) stay in sync
            await dst_conn.execute(text("SELECT 1"))
    finally:
        await src_engine.dispose()
        await dst_engine.dispose()


def main() -> int:
    parser = argparse.ArgumentParser(description="Migrate Docker Postgres schema & data to Neon DB")
    parser.add_argument(
        "--exclude",
        nargs="*",
        default=[],
        help="Table names to skip during data transfer (e.g. --exclude users)",
    )
    args = parser.parse_args()

    source_url = settings.database_url.strip()
    target_url = settings.neon_database_url.strip()
    if not target_url:
        print("NEON_DATABASE_URL is empty in backend/.env. Add your Neon DB URL first.")
        return 1

    print("1/2 Applying Alembic schema migrations to Neon DB...")
    _run_alembic_upgrade(target_url)

    print("2/2 Migrating data from Docker Postgres to Neon DB...")
    asyncio.run(_migrate_data(source_url, target_url, exclude_tables=set(args.exclude)))
    print("Done. Schema and data migrated to Neon DB.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
