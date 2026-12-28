"""Application configuration via environment variables.

Uses pydantic-settings for typed, validated configuration.
All settings are read from environment variables (or .env file in dev).
"""

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings, loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # --- Database ---
    database_url: str = "postgresql+asyncpg://hematrust:hematrust_dev@localhost:5432/hematrust"

    # --- Application ---
    environment: str = "development"
    log_level: str = "INFO"
    api_host: str = "0.0.0.0"
    api_port: int = 8000

    # --- Baseline Configuration ---
    # Number of reports required to move from NOT_ESTABLISHED to PARTIAL
    baseline_partial_threshold: int = 1
    # Number of reports required to move from PARTIAL to ESTABLISHED
    baseline_established_threshold: int = 3
    # Minimum samples for HIGH confidence
    baseline_high_confidence_min_samples: int = 6
    # Minimum time span (days) across samples for HIGH confidence
    baseline_high_confidence_min_days: int = 90
    # Days since last report before baseline is considered stale
    baseline_staleness_days: int = 730  # ~2 years

    # --- Blockchain Configuration ---
    blockchain_enabled: bool = True
    blockchain_rpc_url: str = "http://127.0.0.1:8545"
    blockchain_private_key: str = (
        "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
    )
    blockchain_contract_address: str | None = None
    blockchain_chain_id: int = 31337
    blockchain_network_name: str = "hardhat_local"
    blockchain_explorer_base_url: str = "https://amoy.polygonscan.com/tx/"
    blockchain_max_retries: int = 3

    # --- Security & privacy ---
    # Secret used to sign login tokens. REQUIRED outside development.
    auth_secret: str | None = None
    auth_token_hours: float = 8.0
    # Secret key for pseudonymous sample references (HMAC). Strongly recommended.
    pseudonym_secret: str | None = None
    # Password for the three demo accounts created in development only.
    demo_password: str | None = None
    # Comma-separated list of allowed browser origins.
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    # Lock an account for 15 minutes after this many failed logins.
    max_failed_logins: int = 5

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def uses_public_test_key(self) -> bool:
        return self.blockchain_private_key.lower() == (
            "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
        )

    @property
    def is_development(self) -> bool:
        return self.environment == "development"

    @property
    def is_testing(self) -> bool:
        return self.environment == "testing"

    @property
    def sync_database_url(self) -> str:
        """Convert async URL to sync URL for Alembic migrations."""
        return self.database_url.replace("+asyncpg", "")


settings = Settings()
