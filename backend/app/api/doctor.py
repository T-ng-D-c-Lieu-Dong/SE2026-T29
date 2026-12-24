"""Doctor self-service endpoints: own schedule/time-off, follow-up booking, and personal stats."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import select

from app.api.appointments import TelemetryDependency
from app.api.clinic import doctor_read
from app.api.deps import DoctorAccount, SessionDependency, clinic_service
from app.api.staff import _own_doctor_id, staff_visit_read
from app.domain import AccessDeniedError, AppointmentNotFound, PatientNotFound, TimeOffNotFound
from app.models import Appointment, AppointmentStatus, User
from app.repositories import AccountRepository, AppointmentRepository, ClinicRepository
from app.schemas.clinic import TimeOffCreate, TimeOffCreated, TimeOffRead
from app.schemas.doctor import (
    DoctorDailyStat,
    DoctorScheduleOverview,
    DoctorStatsRead,
    FollowUpCreate,
)
from app.schemas.visits import StaffVisitRead
from app.services.live import notify_patient_of_appointment
from app.services.scheduling import BOOKING_TIMEZONE, local_day_bounds

router = APIRouter(prefix="/api/doctor", tags=["doctor"])


async def _require_linked_doctor_id(session: SessionDependency, user: User) -> UUID:
    own = await _own_doctor_id(session, user)
    if own is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This endpoint requires a doctor account linked to a doctor profile",
        )
    return own


@router.get("/schedule", response_model=DoctorScheduleOverview)
async def get_my_schedule(
    user: DoctorAccount, session: SessionDependency
) -> DoctorScheduleOverview:
    doctor_id = await _require_linked_doctor_id(session, user)
    service = clinic_service(session)
    profile = await service.doctor(doctor_id, include_inactive=True)
    time_off = await service.upcoming_time_off(doctor_id)
    return DoctorScheduleOverview(
        doctor=doctor_read(profile),
        time_off=[TimeOffRead.model_validate(item) for item in time_off],
    )


@router.post(
    "/time-off",
    response_model=TimeOffCreated,
    status_code=status.HTTP_201_CREATED,
)
async def create_my_time_off(
    payload: TimeOffCreate,
    user: DoctorAccount,
    session: SessionDependency,
    telemetry: TelemetryDependency,
) -> TimeOffCreated:
    doctor_id = await _require_linked_doctor_id(session, user)
    outcome = await clinic_service(session, telemetry).add_time_off(
        doctor_id, payload.starts_at, payload.ends_at, payload.reason
    )
    return TimeOffCreated(
        **TimeOffRead.model_validate(outcome.time_off).model_dump(),
        cancelled_visits=len(outcome.cancelled),
    )


@router.delete("/time-off/{time_off_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_my_time_off(
    time_off_id: UUID, user: DoctorAccount, session: SessionDependency
) -> Response:
    doctor_id = await _require_linked_doctor_id(session, user)
    repo = ClinicRepository(session)
    entry = await repo.get_time_off(time_off_id)
    if entry is None:
        raise TimeOffNotFound("Time off was not found")
    if entry.doctor_id != doctor_id:
        raise AccessDeniedError("This time off belongs to another doctor")
    await repo.delete_time_off(entry)
    await repo.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/appointments/{appointment_id}/follow-up",
    response_model=StaffVisitRead,
    status_code=status.HTTP_201_CREATED,
)
async def book_follow_up_visit(
    appointment_id: UUID,
    payload: FollowUpCreate,
    user: DoctorAccount,
    session: SessionDependency,
    telemetry: TelemetryDependency,
) -> StaffVisitRead:
    """Book a real follow-up slot with the same doctor for the patient of an existing visit."""
    own = await _own_doctor_id(session, user)
    existing = await AppointmentRepository(session).get(appointment_id)
    if existing is None or existing.is_deleted:
        raise AppointmentNotFound("Appointment was not found")
    if own is not None and existing.doctor_id != own:
        raise AccessDeniedError("This visit belongs to another doctor")
    if existing.patient_id is None:
        raise PatientNotFound("This visit has no patient record")

    created = await clinic_service(session, telemetry).book_walk_in(
        accounts=AccountRepository(session),
        patient_id=existing.patient_id,
        new_patient=None,
        allow_duplicate_phone=True,
        doctor_id=existing.doctor_id,
        starts_at=payload.starts_at,
        reason=payload.reason or "Tái khám",
        auto_check_in=False,
    )
    local_time = created.appointment.starts_at.astimezone(BOOKING_TIMEZONE)
    await notify_patient_of_appointment(
        session,
        created.appointment,
        kind="follow_up_booked",
        title="Bác sĩ đã đặt lịch tái khám cho bạn",
        body=(
            f"Lịch tái khám lúc {local_time.strftime('%H:%M %d/%m/%Y')} "
            f"với {created.doctor.full_name} (Mã: {created.appointment.booking_code or '—'})."
        ),
    )
    await session.commit()
    return staff_visit_read(created, user.role)


@router.get("/stats", response_model=DoctorStatsRead)
async def get_my_stats(
    user: DoctorAccount,
    session: SessionDependency,
    days: Annotated[int, Query(ge=7, le=90)] = 30,
) -> DoctorStatsRead:
    doctor_id = await _require_linked_doctor_id(session, user)
    now = datetime.now(UTC)
    today = now.astimezone(BOOKING_TIMEZONE).date()
    start_day = today - timedelta(days=days - 1)
    range_start, _ = local_day_bounds(start_day)
    _, range_end = local_day_bounds(today)

    visits = list(
        await session.scalars(
            select(Appointment).where(
                Appointment.doctor_id == doctor_id,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at >= range_start,
                Appointment.starts_at < range_end,
            )
        )
    )

    counts = {
        AppointmentStatus.BOOKED.value: 0,
        AppointmentStatus.CHECKED_IN.value: 0,
        AppointmentStatus.IN_PROGRESS.value: 0,
        AppointmentStatus.COMPLETED.value: 0,
        AppointmentStatus.NO_SHOW.value: 0,
        AppointmentStatus.CANCELLED.value: 0,
    }
    by_day: dict[date, dict[str, int]] = {}
    today_total = 0
    today_completed = 0
    today_waiting = 0

    for visit in visits:
        counts[visit.status] = counts.get(visit.status, 0) + 1
        v_day = visit.starts_at.astimezone(BOOKING_TIMEZONE).date()
        bucket = by_day.setdefault(
            v_day, {"total": 0, "completed": 0, "no_show": 0, "cancelled": 0}
        )
        bucket["total"] += 1
        if visit.status == AppointmentStatus.COMPLETED.value:
            bucket["completed"] += 1
        elif visit.status == AppointmentStatus.NO_SHOW.value:
            bucket["no_show"] += 1
        elif visit.status == AppointmentStatus.CANCELLED.value:
            bucket["cancelled"] += 1

        if v_day == today and visit.status != AppointmentStatus.CANCELLED.value:
            today_total += 1
            if visit.status == AppointmentStatus.COMPLETED.value:
                today_completed += 1
            elif visit.status == AppointmentStatus.CHECKED_IN.value:
                today_waiting += 1

    total = len(visits)
    finished_base = (
        counts[AppointmentStatus.COMPLETED.value] + counts[AppointmentStatus.NO_SHOW.value]
    )
    completion_rate = (
        round(counts[AppointmentStatus.COMPLETED.value] * 100.0 / finished_base, 1)
        if finished_base > 0
        else 0.0
    )
    no_show_rate = (
        round(counts[AppointmentStatus.NO_SHOW.value] * 100.0 / finished_base, 1)
        if finished_base > 0
        else 0.0
    )

    daily = [
        DoctorDailyStat(
            date=day,
            total=bucket["total"],
            completed=bucket["completed"],
            no_show=bucket["no_show"],
            cancelled=bucket["cancelled"],
        )
        for day, bucket in sorted(by_day.items(), reverse=True)
    ]

    return DoctorStatsRead(
        days=days,
        total_visits=total,
        completed=counts[AppointmentStatus.COMPLETED.value],
        no_show=counts[AppointmentStatus.NO_SHOW.value],
        cancelled=counts[AppointmentStatus.CANCELLED.value],
        booked=counts[AppointmentStatus.BOOKED.value],
        checked_in=counts[AppointmentStatus.CHECKED_IN.value],
        in_progress=counts[AppointmentStatus.IN_PROGRESS.value],
        completion_rate=completion_rate,
        no_show_rate=no_show_rate,
        today_total=today_total,
        today_completed=today_completed,
        today_waiting=today_waiting,
        daily=daily,
    )
