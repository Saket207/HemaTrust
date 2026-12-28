"""Unit tests for Biological Baseline service logic."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.baseline import BaselineStatus, ConfidenceLevel
from app.models.patient import Patient, PatientSex, PatientSource
from app.schemas.cbc_report import CBCReportCreate
from app.services.baseline_service import get_baseline, recompute_baseline
from app.services.ingestion_service import ingest_report


@pytest.mark.asyncio
async def test_baseline_status_progression(db_session: AsyncSession) -> None:
    # 1. Create Patient
    patient = Patient(
        mrn="MRN-BASE-01",
        date_of_birth=datetime(1990, 1, 1).date(),
        sex=PatientSex.MALE,
        source=PatientSource.LOCAL,
    )
    db_session.add(patient)
    await db_session.flush()

    # 0 reports => NOT_ESTABLISHED
    base_0 = await recompute_baseline(db_session, patient.id)
    assert base_0.status == BaselineStatus.NOT_ESTABLISHED
    assert base_0.sample_count == 0
    assert base_0.confidence_level is None

    # Ingest 1 report => PARTIAL, LOW confidence
    rep1 = CBCReportCreate(
        patient_id=patient.id,
        hemoglobin=14.8,
        rbc=5.0,
        mcv=90.0,
        rdw=13.0,
        wbc=7.2,
        platelets=240.0,
        collected_at=datetime(2025, 1, 1, tzinfo=UTC),
    )
    await ingest_report(db_session, rep1)
    base_1 = await get_baseline(db_session, patient.id)
    assert base_1 is not None
    assert base_1.status == BaselineStatus.PARTIAL
    assert base_1.sample_count == 1
    assert base_1.confidence_level == ConfidenceLevel.LOW

    # Ingest 2nd report => Still PARTIAL
    rep2 = CBCReportCreate(
        patient_id=patient.id,
        hemoglobin=15.0,
        rbc=5.1,
        mcv=90.5,
        rdw=13.1,
        wbc=6.9,
        platelets=250.0,
        collected_at=datetime(2025, 2, 1, tzinfo=UTC),
    )
    await ingest_report(db_session, rep2)
    base_2 = await get_baseline(db_session, patient.id)
    assert base_2.status == BaselineStatus.PARTIAL
    assert base_2.sample_count == 2

    # Ingest 3rd report => ESTABLISHED, MEDIUM confidence
    rep3 = CBCReportCreate(
        patient_id=patient.id,
        hemoglobin=15.1,
        rbc=5.05,
        mcv=90.0,
        rdw=13.0,
        wbc=7.0,
        platelets=245.0,
        collected_at=datetime(2025, 3, 1, tzinfo=UTC),
    )
    await ingest_report(db_session, rep3)
    base_3 = await get_baseline(db_session, patient.id)
    assert base_3.status == BaselineStatus.ESTABLISHED
    assert base_3.sample_count == 3
    assert base_3.confidence_level == ConfidenceLevel.MEDIUM
    assert "hemoglobin" in base_3.parameter_stats
    assert base_3.parameter_stats["hemoglobin"]["mean"] > 14.5


@pytest.mark.asyncio
async def test_baseline_high_confidence_and_staleness(db_session: AsyncSession) -> None:
    patient = Patient(
        mrn="MRN-CONF-01",
        date_of_birth=datetime(1985, 1, 1).date(),
        sex=PatientSex.FEMALE,
        source=PatientSource.LOCAL,
    )
    db_session.add(patient)
    await db_session.flush()

    # 1. Ingest 6 recent reports spanning 120 days => Fresh HIGH confidence
    recent_start = datetime.now(UTC) - timedelta(days=130)
    for i in range(6):
        rep = CBCReportCreate(
            patient_id=patient.id,
            hemoglobin=13.5,
            rbc=4.5,
            mcv=89.0,
            rdw=13.0,
            wbc=6.5,
            platelets=260.0,
            collected_at=recent_start + timedelta(days=i * 20),
        )
        await ingest_report(db_session, rep)

    base = await get_baseline(db_session, patient.id)
    assert base is not None
    assert base.status == BaselineStatus.ESTABLISHED
    assert base.confidence_level == ConfidenceLevel.HIGH
    assert base.is_stale is False
    assert base.sample_count == 6

    # 2. Test stale baseline degradation on a separate patient
    stale_patient = Patient(
        mrn="MRN-CONF-STALE",
        date_of_birth=datetime(1980, 1, 1).date(),
        sex=PatientSex.MALE,
        source=PatientSource.LOCAL,
    )
    db_session.add(stale_patient)
    await db_session.flush()

    old_start = datetime(2021, 1, 1, tzinfo=UTC)
    for i in range(6):
        rep = CBCReportCreate(
            patient_id=stale_patient.id,
            hemoglobin=15.0,
            rbc=5.0,
            mcv=90.0,
            collected_at=old_start + timedelta(days=i * 25),
        )
        await ingest_report(db_session, rep)

    stale_base = await get_baseline(db_session, stale_patient.id)
    assert stale_base is not None
    assert stale_base.is_stale is True
    # HIGH is degraded to MEDIUM due to staleness
    assert stale_base.confidence_level == ConfidenceLevel.MEDIUM
