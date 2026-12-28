"""Pydantic schemas for blockchain audit trail API."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.models.audit import AuditEventStatus, AuditPathwayCategory


class BlockchainAuditEventRead(BaseModel):
    id: uuid.UUID
    verification_id: uuid.UUID | None
    report_id: uuid.UUID | None
    patient_id: uuid.UUID
    event_id_hex: str
    sample_ref_hex: str
    report_hash_hex: str
    event_type: str
    pathway: AuditPathwayCategory
    model_version: str
    score: float | None
    has_score: bool
    status: AuditEventStatus
    tx_hash: str | None
    block_number: int | None
    network: str
    contract_address: str | None
    actor_address: str | None
    actor_role: str
    retry_count: int
    error_message: str | None
    notes: str | None
    created_at: datetime
    submitted_at: datetime | None
    confirmed_at: datetime | None
    explorer_url: str | None = None

    model_config = {"from_attributes": True}


class EmergencyOverrideCreate(BaseModel):
    verification_id: uuid.UUID = Field(..., description="ID of the verification record to override")
    reason: str = Field(
        ..., min_length=5, description="Mandatory clinical justification for the override"
    )
    actor_address: str | None = Field(
        None, description="Optional MetaMask wallet address of the overriding clinician"
    )


class ReconciliationResponse(BaseModel):
    audit_id: uuid.UUID
    event_id_hex: str
    status: str = Field(..., description="'VERIFIED' or 'TAMPER_DETECTED'")
    matches: bool
    on_chain_hash: str = Field(
        ..., description="The hash compared with. See checked_against for where it came from"
    )
    recomputed_hash: str
    checked_against: Literal["chain", "database"] = Field(
        ..., description="'chain' only when the hash was really read from the contract"
    )
    checked_at: datetime
    message: str


class AnchorReceiptSubmit(BaseModel):
    tx_hash: str = Field(..., description="Real on-chain transaction hash")
    block_number: int = Field(..., description="Block number from transaction receipt")
    actor_address: str | None = Field(
        None, description="MetaMask wallet address that signed the tx"
    )
    network: str | None = Field(
        None, description="EVM network name (e.g. Hardhat Localhost, Polygon Amoy)"
    )
    contract_address: str | None = Field(None, description="Target smart contract address")


class TamperSimulationResponse(BaseModel):
    audit_id: uuid.UUID
    event_id_hex: str
    original_hash: str
    tampered_hash: str
    status: str
    message: str


class RecordMismatchCreate(BaseModel):
    audit_id: uuid.UUID = Field(..., description="Audit record ID where mismatch occurred")
    on_chain_hash: str = Field(..., description="Original immutable on-chain report hash")
    calculated_hash: str = Field(..., description="Calculated off-chain hash that differed")
    notes: str | None = Field(None, description="Optional diagnostic notes")


class BlockchainStatsResponse(BaseModel):
    total_audit_records: int
    pending_count: int
    confirmed_count: int
    failed_count: int
    network: str
    contract_address: str | None
    is_connected: bool
