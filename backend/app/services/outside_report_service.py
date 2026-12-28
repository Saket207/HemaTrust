"""Old reports from another lab.

The rule for everything here: an outside report can raise a warning, but it can never clear a
tube. Only tests from our own lab can do that. A careful fake may look right, and the
blockchain can only show that a report was not changed AFTER it was added.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.logging_config import get_logger
from app.models.audit import AuditPathwayCategory
from app.models.cbc_report import CBCReport, OutsideStatus, ReportOrigin, ReportSource
from app.models.patient import Patient
from app.models.user import StaffUser
from app.schemas.outside_report import OutsideReport, OutsideReportCreate, OutsideReportDecision
from app.services.baseline_service import get_trusted_reports
from app.services.blockchain_service import record_outside_report_event
from ml.engine.decision import plausibility_problems
from ml.engine.likelihood import PARAMS, PriorSample, build_person_model, score_identity

logger = get_logger(__name__)

OLD_AFTER_DAYS = 730


class OutsideReportError(Exception):
    """A refusal with the HTTP status to answer with."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


def _values(report: CBCReport) -> dict[str, float | None]:
    return {p: getattr(report, p) for p in PARAMS}


async def get_outside_reports(
    db: AsyncSession, patient_id: uuid.UUID, before: datetime | None = None
) -> list[CBCReport]:
    """Outside reports that may raise a warning: every one that was not rejected."""
    query = select(CBCReport).where(
        CBCReport.patient_id == patient_id,
        CBCReport.origin == ReportOrigin.OUTSIDE.value,
        CBCReport.outside_status != OutsideStatus.REJECTED.value,
    )
    if before is not None:
        query = query.where(CBCReport.collected_at < before)
    return list((await db.execute(query.order_by(CBCReport.collected_at.asc()))).scalars().all())


async def _refuse_copies(
    db: AsyncSession, data: OutsideReportCreate, values: dict[str, float | None], when: datetime
) -> None:
    rows = (
        (await db.execute(select(CBCReport).where(CBCReport.patient_id == data.patient_id)))
        .scalars()
        .all()
    )
    number = (data.outside_lab_name.lower(), data.outside_report_no.lower())
    for r in rows:
        same_number = (
            r.origin == ReportOrigin.OUTSIDE.value
            and ((r.outside_lab_name or "").lower(), (r.outside_report_no or "").lower()) == number
        )
        same_file = data.document_sha256 is not None and r.document_sha256 == data.document_sha256
        same_blood = _utc(r.collected_at).date() == when.date() and _values(r) == values
        if same_number or same_file or same_blood:
            what = (
                "the same lab and report number"
                if same_number
                else "the same file"
                if same_file
                else "the same values and date"
            )
            raise OutsideReportError(409, f"This patient already has a report with {what}.")


async def _warnings(
    db: AsyncSession,
    data: OutsideReportCreate,
    values: dict[str, float | None],
    when: datetime,
    is_pediatric: bool,
) -> list[str]:
    flags = []
    same = [
        (func.lower(CBCReport.outside_lab_name) == data.outside_lab_name.lower())
        & (func.lower(CBCReport.outside_report_no) == data.outside_report_no.lower())
    ]
    if data.document_sha256:
        same.append(CBCReport.document_sha256 == data.document_sha256)
    used_elsewhere = await db.scalar(
        select(func.count())
        .select_from(CBCReport)
        .where(CBCReport.patient_id != data.patient_id, or_(*same))
    )
    if used_elsewhere:
        flags.append("The same file or report number was also added for another patient.")

    # Compare with the patient's other reports. Later ones count as if they were just as far
    # in the past, because the engine only looks back.
    others = await get_trusted_reports(db, data.patient_id)
    others += await get_outside_reports(db, data.patient_id)
    priors = [
        PriorSample(when - max(abs(when - _utc(r.collected_at)), timedelta(hours=1)), _values(r))
        for r in others
    ]
    model = build_person_model(priors, when, is_pediatric=is_pediatric)
    if model is not None:
        from app.services.verification_service import get_thresholds

        if score_identity(values, model).log10_lr >= get_thresholds().flag_log10_lr:
            flags.append("The values do not fit this patient's other reports.")
    if datetime.now(UTC) - when > timedelta(days=OLD_AFTER_DAYS):
        flags.append("This report is more than 2 years old.")
    return flags


async def add_outside_report(
    db: AsyncSession, data: OutsideReportCreate, user_id: uuid.UUID
) -> CBCReport:
    """Check an old report, save it as UNCONFIRMED and write its audit event."""
    patient = await db.get(Patient, data.patient_id)
    if patient is None:
        raise OutsideReportError(404, "Patient not found.")
    when = _utc(data.collected_at)
    if when > datetime.now(UTC):
        raise OutsideReportError(422, "The date of the report is in the future.")
    if when.date() < patient.date_of_birth:
        raise OutsideReportError(422, "The date of the report is before the patient was born.")
    values = {p: getattr(data, p) for p in PARAMS}
    if all(v is None for v in values.values()):
        raise OutsideReportError(422, "Enter at least one blood value.")
    problems = plausibility_problems(values)
    if problems:
        raise OutsideReportError(422, "Impossible value: " + "; ".join(problems) + ".")
    await _refuse_copies(db, data, values, when)
    age_days = (when.date() - patient.date_of_birth).days

    report = CBCReport(
        patient_id=patient.id,
        **values,
        collected_at=when,
        source=ReportSource.EXTERNAL_TRANSFER,
        is_demo=patient.is_demo,
        age_at_collection_days=age_days,
        origin=ReportOrigin.OUTSIDE.value,
        outside_lab_name=data.outside_lab_name,
        outside_report_no=data.outside_report_no,
        document_sha256=data.document_sha256,
        outside_status=OutsideStatus.UNCONFIRMED.value,
        added_by=user_id,
        outside_flags=await _warnings(db, data, values, when, age_days / 365.25 < 14.0),
    )
    db.add(report)
    await db.flush()
    await record_outside_report_event(db, report, AuditPathwayCategory.OUTSIDE_REPORT_ADDED)
    logger.info("outside_report_added", report_id=str(report.id), flags=len(report.outside_flags))
    return report


async def decide_outside_report(
    db: AsyncSession, report_id: uuid.UUID, data: OutsideReportDecision, user_id: uuid.UUID
) -> CBCReport:
    """A second person confirms or rejects the report. Rejected reports are not used any more."""
    report = await db.get(CBCReport, report_id)
    if report is None or report.origin != ReportOrigin.OUTSIDE.value:
        raise OutsideReportError(404, "Old report not found.")
    if report.outside_status != OutsideStatus.UNCONFIRMED.value:
        raise OutsideReportError(409, "This report was already confirmed or rejected.")
    if report.added_by == user_id:
        # Also for REJECTED: a rejected report can no longer warn, so one person must not do both.
        raise OutsideReportError(
            403, "You added this report, so another person must confirm or reject it."
        )
    if data.decision == "CONFIRMED" and data.method is None:
        raise OutsideReportError(422, "Choose how you checked the report with the other lab.")
    report.outside_status = data.decision
    report.confirm_method = data.method
    report.confirmed_by = user_id
    report.confirmed_at = datetime.now(UTC)
    await db.flush()
    await record_outside_report_event(
        db,
        report,
        AuditPathwayCategory.OUTSIDE_REPORT_CONFIRMED
        if data.decision == "CONFIRMED"
        else AuditPathwayCategory.OUTSIDE_REPORT_REJECTED,
    )
    logger.info("outside_report_decided", report_id=str(report.id), decision=data.decision)
    return report


async def list_outside_reports(db: AsyncSession, patient_id: uuid.UUID) -> list[CBCReport]:
    if await db.get(Patient, patient_id) is None:
        raise OutsideReportError(404, "Patient not found.")
    rows = await db.execute(
        select(CBCReport)
        .where(CBCReport.patient_id == patient_id, CBCReport.origin == ReportOrigin.OUTSIDE.value)
        .order_by(CBCReport.collected_at.desc())
    )
    return list(rows.scalars().all())


async def to_answers(db: AsyncSession, reports: list[CBCReport]) -> list[OutsideReport]:
    ids = {i for r in reports for i in (r.added_by, r.confirmed_by) if i}
    staff = await db.execute(
        select(StaffUser.id, StaffUser.display_name).where(StaffUser.id.in_(ids))
    )
    names = dict(staff.tuples().all())
    return [
        OutsideReport(
            id=r.id,
            patient_id=r.patient_id,
            collected_at=_utc(r.collected_at),
            outside_lab_name=r.outside_lab_name or "",
            outside_report_no=r.outside_report_no or "",
            document_sha256=r.document_sha256,
            outside_status=r.outside_status,
            added_by_name=names.get(r.added_by),
            confirmed_by_name=names.get(r.confirmed_by),
            confirmed_at=_utc(r.confirmed_at) if r.confirmed_at else None,
            confirm_method=r.confirm_method,
            flags=r.outside_flags or [],
            values=_values(r),
            created_at=_utc(r.created_at),
        )
        for r in reports
    ]
