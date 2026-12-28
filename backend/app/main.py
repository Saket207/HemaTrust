"""HemaTrust Backend — FastAPI Application Entry Point.

Decision-support system for detecting Wrong Blood in Tube (WBIT) errors
in clinical blood testing.
"""

import sys
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

# Ensure root project path is in sys.path for ML package resolution
_ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(_ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(_ROOT_DIR))

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.config import settings
from app.logging_config import get_logger, setup_logging

# Initialize structured logging before anything else
setup_logging()
logger = get_logger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Application lifespan: startup and shutdown events."""
    logger.info(
        "app_starting",
        environment=settings.environment,
        log_level=settings.log_level,
    )
    # Refuse unsafe settings outside development / testing
    if not (settings.is_development or settings.is_testing):
        if not settings.auth_secret:
            raise RuntimeError("AUTH_SECRET must be set in production")
        if not settings.pseudonym_secret:
            raise RuntimeError("PSEUDONYM_SECRET must be set in production")
        if settings.blockchain_enabled and settings.uses_public_test_key:
            raise RuntimeError("The public Hardhat test key must not be used in production")
    # Ensure database tables exist on startup
    try:
        from app.database import add_missing_columns, engine
        from app.models.base import Base

        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
            added = await conn.run_sync(add_missing_columns, Base.metadata)
        logger.info("database_tables_initialized", columns_added=added)
        from app.api.auth import ensure_demo_accounts
        from app.database import async_session_factory

        async with async_session_factory() as session:
            await ensure_demo_accounts(session)
            await session.commit()
    except Exception as e:
        logger.warning("db_init_warning", error=str(e))

    yield
    logger.info("app_shutting_down")


app = FastAPI(
    title="HemaTrust",
    description=(
        "Decision-support system for detecting Wrong Blood in Tube (WBIT) errors "
        "in clinical blood testing. Compares each blood count with the patient's own "
        "history (same-person vs other-patient likelihood), explains every decision in "
        "plain words, and anchors a privacy-safe audit hash on a blockchain."
    ),
    version="0.1.0",
    lifespan=lifespan,
    docs_url="/docs" if settings.is_development else None,
    redoc_url="/redoc" if settings.is_development else None,
)

# CORS: only the origins listed in CORS_ORIGINS (never "*" with credentials)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def security_headers(request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Cache-Control", "no-store")
    return response


# Include API routes
app.include_router(api_router)


@app.get("/health", tags=["system"])
async def health_check() -> dict:
    """Health check endpoint."""
    return {
        "status": "healthy",
        "version": "0.1.0",
        "environment": settings.environment,
    }
