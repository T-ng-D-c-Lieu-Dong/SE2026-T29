"""Administration: prescriptions waiting to be handed out and those handed out, and handing
one out, which takes its medicines off the stock."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.api.deps import AdminAccount, SessionDependency, prescription_service
from app.api.prescriptions import admin_prescription_read, admin_prescription_summary
from app.models import PrescriptionStatus
from app.schemas.prescriptions import AdminPrescriptionList, AdminPrescriptionRead

router = APIRouter(prefix="/api/admin/prescriptions", tags=["admin"])


@router.get("", response_model=AdminPrescriptionList)
async def list_prescriptions(
    _: AdminAccount,
    session: SessionDependency,
    status: PrescriptionStatus | None = None,
    q: Annotated[str | None, Query(max_length=100)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AdminPrescriptionList:
    """Prescriptions of one status if given: those waiting oldest first, the others newest
    first. ``q`` finds a patient's name or a booking code."""
    search = q.strip() if q else None
    summaries, total = await prescription_service(session).summaries(
        status=status, search=search or None, limit=limit, offset=offset
    )
    return AdminPrescriptionList(
        items=[admin_prescription_summary(summary) for summary in summaries],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{prescription_id}", response_model=AdminPrescriptionRead)
async def get_prescription(
    prescription_id: UUID, _: AdminAccount, session: SessionDependency
) -> AdminPrescriptionRead:
    """A prescription with how many units of each medicine the pharmacy has now."""
    return admin_prescription_read(await prescription_service(session).record(prescription_id))


@router.post("/{prescription_id}/dispense", response_model=AdminPrescriptionRead)
async def dispense_prescription(
    prescription_id: UUID, admin: AdminAccount, session: SessionDependency
) -> AdminPrescriptionRead:
    """Hand the prescription out: every medicine comes off the stock with a dispense movement,
    in one transaction. 409 ``stock_short`` names in ``lacking`` the medicines the pharmacy
    lacks, and nothing changes; 409 ``prescription_dispensed`` when it was handed out."""
    record = await prescription_service(session).dispense(prescription_id, admin.id)
    return admin_prescription_read(record)
