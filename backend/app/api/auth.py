"""Authentication & role-based access control.

* Real accounts with hashed passwords (table staff_users).
* Signed, expiring bearer tokens. No token means no access: there is no default role.
* Accounts lock for 15 minutes after repeated wrong passwords.
* Three demo accounts are created automatically in development/testing only.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.logging_config import get_logger
from app.models.user import AccessLog, StaffRole, StaffUser
from app.schemas.auth import AuthTokenResponse, LoginRequest, UserProfile, UserRole
from app.security import create_token, hash_password, read_token, verify_password

logger = get_logger(__name__)
router = APIRouter(prefix="/auth", tags=["auth"])

ROLE_PERMISSIONS: dict[UserRole, list[str]] = {
    UserRole.LAB_TECHNICIAN: [
        "reports:read",
        "reports:create",
        "verification:view",
        "patients:read",
        "patients:create",
        "audit:read",
    ],
    UserRole.PATHOLOGIST: [
        "reports:read",
        "reports:create",
        "verification:view",
        "verification:review",
        "verification:override",
        "audit:read",
        "audit:reconcile",
        "audit:anchor",
        "patients:read",
        "patients:create",
    ],
    UserRole.ADMIN: [
        "reports:read",
        "reports:create",
        "verification:view",
        "verification:review",
        "verification:override",
        "audit:read",
        "audit:reconcile",
        "audit:anchor",
        "config:read",
        "config:write",
        "patients:read",
        "patients:create",
        "demo:run",
    ],
}

DEMO_ACCOUNTS = [
    (
        "tech",
        "Demo Lab Technician",
        UserRole.LAB_TECHNICIAN,
        "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
    ),
    (
        "pathologist",
        "Demo Pathologist",
        UserRole.PATHOLOGIST,
        "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    ),
    ("admin", "Demo Lab Director", UserRole.ADMIN, "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"),
]
DEFAULT_DEMO_PASSWORD = "hematrust-demo"


async def ensure_demo_accounts(db: AsyncSession) -> None:
    """Create demo accounts in development/testing only. Never in production."""
    if not (settings.is_development or settings.is_testing):
        return
    password = settings.demo_password or DEFAULT_DEMO_PASSWORD
    for username, name, role, wallet in DEMO_ACCOUNTS:
        res = await db.execute(select(StaffUser).where(StaffUser.username == username))
        if res.scalar_one_or_none() is None:
            db.add(
                StaffUser(
                    username=username,
                    display_name=name,
                    email=f"{username}@demo.invalid",
                    role=StaffRole(role.value),
                    password_hash=hash_password(password),
                    wallet_address=wallet,
                )
            )
    await db.flush()


def _profile(user: StaffUser) -> UserProfile:
    role = UserRole(user.role.value)
    return UserProfile(
        id=str(user.id),
        name=user.display_name,
        email=user.email,
        role=role,
        wallet_address=user.wallet_address,
        permissions=ROLE_PERMISSIONS[role],
    )


async def log_access(
    db: AsyncSession,
    user: UserProfile | None,
    action: str,
    target_type: str = "",
    target_id: str = "",
    request: Request | None = None,
    success: bool = True,
    username: str | None = None,
) -> None:
    """Write one row to the access log. Never stores medical values."""
    name = username or (user.email.split("@")[0] if user else "anonymous")
    db.add(
        AccessLog(
            user_id=uuid.UUID(user.id) if user else None,
            username=name[:80],
            role=user.role.value if user else "NONE",
            action=action,
            target_type=target_type,
            target_id=str(target_id)[:80],
            ip_address=(request.client.host if request and request.client else "")[:64],
            success=success,
        )
    )
    await db.flush()


@router.post("/login", response_model=AuthTokenResponse)
async def login(
    data: LoginRequest, request: Request, db: AsyncSession = Depends(get_db)
) -> AuthTokenResponse:
    await ensure_demo_accounts(db)
    username = data.username.strip().lower()
    res = await db.execute(select(StaffUser).where(StaffUser.username == username))
    user = res.scalar_one_or_none()
    now = datetime.now(UTC)
    wrong = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED, detail="Wrong username or password"
    )

    if user is None or not user.is_active:
        await log_access(db, None, "login", request=request, success=False, username=username)
        await db.commit()
        raise wrong
    locked = user.locked_until
    if locked is not None and locked.tzinfo is None:
        locked = locked.replace(tzinfo=UTC)
    if locked and locked > now:
        await log_access(
            db, None, "login_locked", request=request, success=False, username=username
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED, detail="Account locked for a few minutes"
        )
    if not verify_password(data.password, user.password_hash):
        user.failed_logins += 1
        if user.failed_logins >= settings.max_failed_logins:
            user.locked_until = now + timedelta(minutes=15)
            user.failed_logins = 0
        await log_access(db, None, "login", request=request, success=False, username=username)
        await db.commit()
        raise wrong

    user.failed_logins = 0
    user.locked_until = None
    if data.wallet_address:
        user.wallet_address = data.wallet_address
    profile = _profile(user)
    await log_access(db, profile, "login", request=request, username=user.username)
    await db.commit()
    return AuthTokenResponse(
        access_token=create_token(str(user.id), profile.role.value), user=profile
    )


async def get_current_user(
    authorization: Annotated[str | None, Header()] = None,
    db: AsyncSession = Depends(get_db),
) -> UserProfile:
    """Return the logged-in user, or 401. There is no default user."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Login required")
    payload = read_token(authorization.removeprefix("Bearer ").strip())
    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired or invalid"
        )
    try:
        uid = uuid.UUID(str(payload["sub"]))
    except (KeyError, ValueError) as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid session"
        ) from e
    res = await db.execute(select(StaffUser).where(StaffUser.id == uid))
    user = res.scalar_one_or_none()
    if user is None or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account disabled")
    return _profile(user)


@router.get("/me", response_model=UserProfile)
async def me(current_user: Annotated[UserProfile, Depends(get_current_user)]) -> UserProfile:
    return current_user


ROLE_WORDS = {
    UserRole.LAB_TECHNICIAN: "a lab technician",
    UserRole.PATHOLOGIST: "a pathologist",
    UserRole.ADMIN: "the lab director",
}


def denied(permission: str) -> str:
    """Says in plain words who can do it."""
    who = " or ".join(ROLE_WORDS[r] for r in ROLE_WORDS if permission in ROLE_PERMISSIONS[r])
    return f"Only {who} can do this. Sign in with that role to go on."


def require_role(allowed_roles: list[UserRole]):
    """Dependency: the user must have one of these roles."""

    async def role_checker(
        current_user: Annotated[UserProfile, Depends(get_current_user)],
    ) -> UserProfile:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Permission denied: needs one of {[r.value for r in allowed_roles]}",
            )
        return current_user

    return role_checker


def require_permission(permission: str):
    """Dependency: the user's role must include this permission."""

    async def checker(
        current_user: Annotated[UserProfile, Depends(get_current_user)],
    ) -> UserProfile:
        if permission not in current_user.permissions:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=denied(permission),
            )
        return current_user

    return checker


CurrentUser = Annotated[UserProfile, Depends(get_current_user)]
