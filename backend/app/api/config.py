"""Decision limits used by the identity engine (read: config:read, change: ADMIN only).

These are the real limits the engine uses. They start from the values chosen on the
validation split by `python -m ml.evaluation.run`. Every change is logged.
"""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth import CurrentUser, log_access, require_role
from app.database import get_db
from app.schemas.auth import UserProfile, UserRole
from app.services import verification_service

router = APIRouter(prefix="/config", tags=["config"])


class ThresholdConfigSchema(BaseModel):
    flag_log10_lr: float = Field(
        ...,
        ge=0.0,
        le=20.0,
        description="Send to review when values are 10^x times more likely from another patient",
    )
    lock_log10_lr: float = Field(..., ge=0.0, le=40.0, description="Hard-lock limit, same scale")
    second_opinion_flag: float = Field(..., ge=0.0, le=1.0)
    prior_wbit: float = Field(..., gt=0.0, lt=0.1, description="Share of samples that are WBIT")
    source: str = ""


@router.get("/thresholds", response_model=ThresholdConfigSchema)
async def get_thresholds(_: CurrentUser) -> ThresholdConfigSchema:
    return ThresholdConfigSchema(**verification_service.get_thresholds().__dict__)


@router.put("/thresholds", response_model=ThresholdConfigSchema)
async def update_thresholds(
    new_config: ThresholdConfigSchema,
    request: Request,
    current_user: UserProfile = Depends(require_role([UserRole.ADMIN])),
    db: AsyncSession = Depends(get_db),
) -> ThresholdConfigSchema:
    if new_config.lock_log10_lr < new_config.flag_log10_lr:
        new_config.lock_log10_lr = new_config.flag_log10_lr
    new_config.source = f"changed by {current_user.name} on {datetime.now(UTC):%Y-%m-%d %H:%M} UTC"
    thr = verification_service.set_thresholds(new_config.model_dump())
    await log_access(db, current_user, "config_thresholds_update", "config", "thresholds", request)
    return ThresholdConfigSchema(**thr.__dict__)
