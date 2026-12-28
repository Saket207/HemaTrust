"""Authentication & RBAC Pydantic Schemas."""

from enum import Enum

from pydantic import BaseModel, Field


class UserRole(str, Enum):
    """System user roles with distinct privilege boundaries."""

    LAB_TECHNICIAN = "LAB_TECHNICIAN"
    PATHOLOGIST = "PATHOLOGIST"
    ADMIN = "ADMIN"


class UserProfile(BaseModel):
    """User profile representation."""

    id: str = Field(..., description="User unique identifier")
    name: str = Field(..., description="Full display name")
    email: str = Field(..., description="Hospital staff email")
    role: UserRole = Field(..., description="Active RBAC role")
    wallet_address: str | None = Field(None, description="Linked MetaMask wallet address")
    permissions: list[str] = Field(
        default_factory=list, description="List of granted permission scopes"
    )


class LoginRequest(BaseModel):
    """Username + password login."""

    username: str = Field(..., min_length=1, max_length=80)
    password: str = Field(..., min_length=1, max_length=200)
    wallet_address: str | None = Field(
        None, pattern=r"^0x[0-9a-fA-F]{40}$", description="Optional MetaMask wallet address"
    )


class AuthTokenResponse(BaseModel):
    """Authentication token response with active profile."""

    access_token: str = Field(..., description="JWT / Bearer access token")
    token_type: str = Field(default="bearer")
    user: UserProfile
