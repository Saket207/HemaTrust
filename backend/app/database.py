"""Async SQLAlchemy database engine and session management."""

from collections.abc import AsyncGenerator

from sqlalchemy import Connection, inspect, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateColumn, MetaData

from app.config import settings

try:
    if "sqlite" in settings.database_url:
        engine = create_async_engine(
            settings.database_url,
            echo=False,
            hide_parameters=True,  # error texts must not show patient data
            connect_args={"check_same_thread": False},
        )
    else:
        engine = create_async_engine(
            settings.database_url,
            echo=False,
            hide_parameters=True,
            pool_size=10,
            max_overflow=20,
            pool_pre_ping=True,
        )
except Exception:
    # Fallback for local dev environments
    engine = create_async_engine(
        "sqlite+aiosqlite:///./hematrust.db",
        echo=False,
        hide_parameters=True,
        connect_args={"check_same_thread": False},
    )

async_session_factory = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


def add_missing_columns(conn: Connection, metadata: MetaData) -> list[str]:
    """Bring an older database up to date by adding new columns to tables that already exist.

    Only adds. Bigger changes are the job of the Alembic migrations.
    """
    added = []
    there = inspect(conn)
    for table in metadata.sorted_tables:
        have = {c["name"] for c in there.get_columns(table.name)}
        for column in table.columns:
            if column.name not in have:
                ddl = CreateColumn(column).compile(dialect=conn.dialect)
                conn.execute(text(f"ALTER TABLE {table.name} ADD COLUMN {ddl}"))
                added.append(f"{table.name}.{column.name}")
    return added


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency that provides an async database session.

    The session is automatically committed on success and rolled back on error.
    """
    async with async_session_factory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
