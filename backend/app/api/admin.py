"""Administration: specialties, doctors with their accounts, working hours, time off and the
clinic's visits, which the administrator may cancel for the clinic.

The only accounts made here are doctors', with the doctor, and removing a doctor deletes
their account with them. Administrators are made from a shell
(``python -m app.cli create-staff``), and no new reception accounts are made at all.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Response, status

from app.api.appointments import TelemetryDependency
from app.api.clinic import doctor_read
from app.api.deps import AdminAccount, SessionDependency, account_service, clinic_service
from app.api.staff import staff_visit_read
from app.models import UserRole
from app.repositories import AccountRepository
from app.schemas.clinic import (
    DoctorCreate,
    DoctorCreated,
    DoctorRead,
    DoctorRemoved,
    DoctorUpdate,
    SpecialtyCreate,
    SpecialtyRead,
    SpecialtyUpdate,
    StaffRead,
    TimeOffCreate,
    TimeOffCreated,
    TimeOffRead,
    WorkingHoursUpdate,
)
from app.schemas.visits import AdminVisitList, ClinicCancellation, StaffVisitRead, VisitStatus
from app.services.scheduling import DEFAULT_WORKING_HOURS

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/specialties", response_model=list[SpecialtyRead])
async def list_specialties(_: AdminAccount, session: SessionDependency) -> list[SpecialtyRead]:
    specialties = await clinic_service(session).specialties(include_inactive=True)
    return [SpecialtyRead.model_validate(specialty) for specialty in specialties]


@router.post("/specialties", response_model=SpecialtyRead, status_code=status.HTTP_201_CREATED)
async def create_specialty(
    payload: SpecialtyCreate, _: AdminAccount, session: SessionDependency
) -> SpecialtyRead:
    specialty = await clinic_service(session).add_specialty(
        code=payload.code, name=payload.name, description=payload.description
    )
    return SpecialtyRead.model_validate(specialty)


@router.patch("/specialties/{specialty_id}", response_model=SpecialtyRead)
async def update_specialty(
    specialty_id: UUID, payload: SpecialtyUpdate, _: AdminAccount, session: SessionDependency
) -> SpecialtyRead:
    specialty = await clinic_service(session).update_specialty(
        specialty_id, payload.model_dump(exclude_unset=True)
    )
    return SpecialtyRead.model_validate(specialty)


@router.get("/doctors", response_model=list[DoctorRead])
async def list_doctors(_: AdminAccount, session: SessionDependency) -> list[DoctorRead]:
    profiles = await clinic_service(session).doctors(include_inactive=True)
    return [doctor_read(profile) for profile in profiles]


@router.post("/doctors", response_model=DoctorCreated, status_code=status.HTTP_201_CREATED)
async def create_doctor(
    payload: DoctorCreate, _: AdminAccount, session: SessionDependency
) -> DoctorCreated:
    """Add a doctor together with the account they sign in with to receive their visits.

    Both are written in one transaction: when the doctor cannot be added (unknown specialty,
    invalid hours) the session ends without a commit, so the account is not kept either.
    """
    account = await account_service(session).add_doctor_account(
        email=payload.account.email,
        password=payload.account.password,
        full_name=payload.full_name,
    )
    hours = (
        list(DEFAULT_WORKING_HOURS)
        if payload.working_hours is None
        else [block.to_hours() for block in payload.working_hours]
    )
    profile = await clinic_service(session).add_doctor(
        specialty_id=payload.specialty_id,
        full_name=payload.full_name,
        title=payload.title,
        room_id=payload.room_id,
        slot_minutes=payload.slot_minutes,
        hours=hours,
        user_id=account.id,
    )
    return DoctorCreated(**doctor_read(profile).model_dump(), account_email=account.email)


@router.patch("/doctors/{doctor_id}", response_model=DoctorRead)
async def update_doctor(
    doctor_id: UUID, payload: DoctorUpdate, _: AdminAccount, session: SessionDependency
) -> DoctorRead:
    profile = await clinic_service(session).update_doctor(
        doctor_id, payload.model_dump(exclude_unset=True)
    )
    return doctor_read(profile)


@router.delete("/doctors/{doctor_id}", response_model=DoctorRemoved)
async def remove_doctor(
    doctor_id: UUID, _: AdminAccount, session: SessionDependency
) -> DoctorRemoved:
    """Take a doctor out of the clinic, and delete their account, in one transaction.

    The doctor leaves every list at once, and their booked visits from now on are cancelled
    for the clinic. One who had visits stays in the database for them, so patients still see
    who saw them; one who never had a visit is deleted. A doctor already removed, and the
    hidden doctor of the old booking API, are not found.
    """
    retired = await clinic_service(session).retire_doctor(doctor_id)
    if retired.user_id is not None:
        await account_service(session).delete_account(retired.user_id)
    removed = DoctorRemoved(
        id=retired.doctor.id,
        full_name=retired.doctor.full_name,
        cancelled_visits=len(retired.cancelled),
    )
    await session.commit()
    return removed


@router.put("/doctors/{doctor_id}/working-hours", response_model=DoctorRead)
async def replace_working_hours(
    doctor_id: UUID, payload: WorkingHoursUpdate, _: AdminAccount, session: SessionDependency
) -> DoctorRead:
    profile = await clinic_service(session).set_working_hours(
        doctor_id, [block.to_hours() for block in payload.working_hours]
    )
    return doctor_read(profile)


@router.get("/doctors/{doctor_id}/time-off", response_model=list[TimeOffRead])
async def list_time_off(
    doctor_id: UUID, _: AdminAccount, session: SessionDependency
) -> list[TimeOffRead]:
    entries = await clinic_service(session).upcoming_time_off(doctor_id)
    return [TimeOffRead.model_validate(entry) for entry in entries]


@router.post(
    "/doctors/{doctor_id}/time-off",
    response_model=TimeOffCreated,
    status_code=status.HTTP_201_CREATED,
)
async def create_time_off(
    doctor_id: UUID,
    payload: TimeOffCreate,
    _: AdminAccount,
    session: SessionDependency,
    telemetry: TelemetryDependency,
) -> TimeOffCreated:
    """Record time off; booked visits in it are cancelled for the clinic."""
    outcome = await clinic_service(session, telemetry).add_time_off(
        doctor_id, payload.starts_at, payload.ends_at, payload.reason
    )
    return TimeOffCreated(
        **TimeOffRead.model_validate(outcome.time_off).model_dump(),
        cancelled_visits=len(outcome.cancelled),
    )


@router.delete("/time-off/{time_off_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_time_off(
    time_off_id: UUID, _: AdminAccount, session: SessionDependency
) -> Response:
    await clinic_service(session).remove_time_off(time_off_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/staff", response_model=list[StaffRead])
async def list_staff(_: AdminAccount, session: SessionDependency) -> list[StaffRead]:
    """Staff accounts, so the doctor list can show the email each doctor signs in with."""
    rows = await AccountRepository(session).list_staff()
    return [
        StaffRead(
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            role=user.role,
            is_active=user.is_active,
            doctor_id=doctor.id if doctor is not None else None,
        )
        for user, doctor in rows
    ]


@router.get("/visits", response_model=AdminVisitList)
async def list_visits(
    _: AdminAccount,
    session: SessionDependency,
    date_from: date | None = None,
    date_to: date | None = None,
    doctor_id: UUID | None = None,
    visit_status: Annotated[VisitStatus | None, Query(alias="status")] = None,
    q: Annotated[str | None, Query(max_length=100)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AdminVisitList:
    """Every doctor's visits, filtered; days are clinic-calendar days, both ends included.

    ``q`` finds a patient by name or phone, or a visit by its booking code. Cancelled visits
    (``status=cancelled``) come newest cancellation first, the others by start.
    """
    visits, total = await clinic_service(session).admin_visits(
        date_from=date_from,
        date_to=date_to,
        doctor_id=doctor_id,
        status=visit_status,
        search=(q or "").strip() or None,
        limit=limit,
        offset=offset,
    )
    return AdminVisitList(
        items=[staff_visit_read(visit, UserRole.ADMIN) for visit in visits],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post("/visits/{visit_id}/cancel", response_model=StaffVisitRead)
async def cancel_visit(
    visit_id: UUID,
    payload: ClinicCancellation,
    _: AdminAccount,
    session: SessionDependency,
    telemetry: TelemetryDependency,
) -> StaffVisitRead:
    """Cancel a booked visit for the clinic; the patient sees it cancelled by the clinic, with
    the reason when one is given. Any other visit is 409 ``invalid_status``."""
    visit = await clinic_service(session, telemetry).cancel_for_clinic(visit_id, payload.reason)
    return staff_visit_read(visit, UserRole.ADMIN)
