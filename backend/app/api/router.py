"""Main API router. Every router except /auth requires a logged-in user.

Read requests (GET) need the router's read permission; any change
(POST/PUT/DELETE) needs its write permission. Some endpoints add a
stricter check of their own (overrides, configuration, dev tools).
"""

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.api import (
    audit,
    auth,
    baselines,
    cbc_reports,
    config,
    demo,
    dev,
    ml_monitoring,
    outside_reports,
    patients,
    verification,
)
from app.api.auth import CurrentUser, denied


def access(read: str, write: str):
    async def dependency(request: Request, user: CurrentUser) -> None:
        needed = read if request.method in ("GET", "HEAD", "OPTIONS") else write
        if needed not in user.permissions:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=denied(needed),
            )

    return Depends(dependency)


api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(
    patients.router, dependencies=[access("patients:read", "patients:create")]
)
api_router.include_router(
    cbc_reports.router, dependencies=[access("reports:read", "reports:create")]
)
api_router.include_router(
    outside_reports.router, dependencies=[access("reports:read", "reports:create")]
)
api_router.include_router(
    baselines.router, dependencies=[access("reports:read", "verification:review")]
)
api_router.include_router(
    verification.router, dependencies=[access("verification:view", "verification:view")]
)
api_router.include_router(
    audit.router,
    prefix="/audit",
    tags=["Blockchain Audit Trail"],
    dependencies=[access("audit:read", "audit:reconcile")],
)
api_router.include_router(
    ml_monitoring.router, dependencies=[access("verification:view", "config:write")]
)
api_router.include_router(demo.router, dependencies=[access("verification:view", "demo:run")])
api_router.include_router(config.router, dependencies=[access("config:read", "config:write")])
api_router.include_router(dev.router, dependencies=[access("config:write", "config:write")])
