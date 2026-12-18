"""Data for the clinic tests, written straight to the database, and sign-in helpers."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.models import (
    Appointment,
    AppointmentStatus,
    Doctor,
    DoctorSchedule,
    Patient,
    Specialty,
    User,
    UserRole,
)
from app.ownership import account_owner_id
from app.repositories import AccountRepository, ClinicRepository
from app.services import AccountService
from app.services.scheduling import BOOKING_TIMEZONE, WorkingHours

PASSWORD = "correct-horse-1"
# Open around the clock, so tests do not depend on the hour they run at.
ALL_DAY = [WorkingHours(weekday, 0, 24 * 60) for weekday in range(7)]


def local_day(days: int = 1) -> date:
    return datetime.now(BOOKING_TIMEZONE).date() + timedelta(days=days)


def at(hour: int, minute: int = 0, days: int = 1) -> datetime:
    """A local time ``days`` days from today."""
    day = local_day(days)
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=BOOKING_TIMEZONE)


def now_plus(minutes: int) -> datetime:
    return datetime.now(BOOKING_TIMEZONE).replace(microsecond=0) + timedelta(minutes=minutes)


def unique_email(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}@example.test"


async def add_specialty(
    factory: async_sessionmaker, *, code: str | None = None, name: str = "Tim mạch"
) -> Specialty:
    async with factory() as session:
        specialty = Specialty(code=code or f"sp-{uuid.uuid4().hex[:8]}", name=name)
        session.add(specialty)
        await session.commit()
        return specialty


async def add_doctor(
    factory: async_sessionmaker,
    specialty: Specialty,
    *,
    full_name: str = "BS. Nguyễn Văn An",
    title: str | None = None,
    room: str | None = None,
    slot_minutes: int = 30,
    hours: list[WorkingHours] = ALL_DAY,
    active: bool = True,
) -> Doctor:
    async with factory() as session:
        doctor = Doctor(
            specialty_id=specialty.id,
            full_name=full_name,
            title=title,
            room=room,
            slot_minutes=slot_minutes,
            is_active=active,
        )
        session.add(doctor)
        await session.flush()
        session.add_all(
            DoctorSchedule(
                doctor_id=doctor.id,
                weekday=block.weekday,
                start_minute=block.start_minute,
                end_minute=block.end_minute,
            )
            for block in hours
        )
        await session.commit()
        return doctor


async def add_patient(
    factory: async_sessionmaker,
    *,
    email: str | None = None,
    full_name: str = "Trần Thị Lan",
) -> tuple[User, Patient]:
    async with factory() as session:
        service = AccountService(AccountRepository(session), ClinicRepository(session))
        user = await service.register_patient(
            email=email or unique_email("patient"),
            password=PASSWORD,
            full_name=full_name,
            phone="0912345678",
            date_of_birth=date(1990, 5, 17),
            gender="female",
        )
        await session.commit()
        patient = await AccountRepository(session).get_patient_for_user(user.id)
        assert patient is not None
        return user, patient


async def add_staff(
    factory: async_sessionmaker, role: UserRole, *, email: str | None = None
) -> User:
    """A reception or administrator account; doctors get theirs from add_doctor_account."""
    async with factory() as session:
        service = AccountService(AccountRepository(session), ClinicRepository(session))
        return await service.create_staff(
            email=email or unique_email(role.value),
            password=PASSWORD,
            full_name=f"{role.value.title()} Test",
            role=role,
        )


async def add_doctor_account(
    factory: async_sessionmaker, doctor: Doctor, *, email: str | None = None
) -> User:
    """The account a doctor signs in with, linked to them as POST /api/admin/doctors does."""
    async with factory() as session:
        service = AccountService(AccountRepository(session), ClinicRepository(session))
        user = await service.add_doctor_account(
            email=email or unique_email("doctor"), password=PASSWORD, full_name=doctor.full_name
        )
        linked = await session.get(Doctor, doctor.id)
        assert linked is not None
        linked.user_id = user.id
        await session.commit()
        return user


async def insert_visit(
    factory: async_sessionmaker,
    *,
    doctor: Doctor,
    user: User,
    patient: Patient,
    starts_at: datetime,
    status: AppointmentStatus = AppointmentStatus.BOOKED,
    reason: str | None = "Đau ngực khi gắng sức",
    booked_minutes_ago: int | None = None,
) -> Appointment:
    """A visit at any time, past ones included, without the booking rules."""
    async with factory() as session:
        appointment = Appointment(
            customer_name=patient.full_name,
            owner_id=account_owner_id(user.id),
            doctor_id=doctor.id,
            patient_id=patient.id,
            starts_at=starts_at,
            ends_at=starts_at + timedelta(minutes=doctor.slot_minutes),
            reason=reason,
            booking_code=uuid.uuid4().hex[:8].upper(),
            status=status.value,
        )
        if booked_minutes_ago is not None:
            appointment.created_at = datetime.now(BOOKING_TIMEZONE) - timedelta(
                minutes=booked_minutes_ago
            )
        session.add(appointment)
        await session.commit()
        return appointment


async def sign_in(client: AsyncClient, email: str, password: str = PASSWORD) -> AsyncClient:
    response = await client.post("/api/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return client
