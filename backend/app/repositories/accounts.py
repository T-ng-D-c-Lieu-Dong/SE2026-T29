from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import case, delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import EmailAlreadyRegistered
from app.models import (
    DEFAULT_DOCTOR_ID,
    STAFF_ROLES,
    Appointment,
    AppointmentStatus,
    Doctor,
    Patient,
    User,
    UserSession,
)
from app.repositories.search import LIKE_ESCAPE, contains_pattern

EMAIL_CONSTRAINT = "uq_users_email"


@dataclass(frozen=True)
class PatientSummary:
    """A patient with their account, how many visits they have had or booked with a doctor
    (cancelled ones too), and when the last one they were seen at started."""

    patient: Patient
    user: User
    visits: int
    last_visit_at: datetime | None


class AccountRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_user(self, user_id: UUID) -> User | None:
        return await self.session.get(User, user_id)

    async def get_user_by_email(self, email: str) -> User | None:
        return await self.session.scalar(select(User).where(User.email == email))

    async def delete_user(self, user: User) -> None:
        """Delete the account; its sessions and patient record go with it (ON DELETE CASCADE)."""
        await self.session.delete(user)
        await self.session.flush()

    async def add_user(self, user: User) -> User:
        self.session.add(user)
        try:
            await self.session.flush()
        except IntegrityError as exc:
            await self.session.rollback()
            # Two sign-ups with one address at once: the second one loses here.
            if EMAIL_CONSTRAINT in str(exc.orig):
                raise EmailAlreadyRegistered("An account already uses this email") from exc
            raise
        return user

    async def add_patient(self, patient: Patient) -> Patient:
        self.session.add(patient)
        await self.session.flush()
        return patient

    async def get_patient_for_user(self, user_id: UUID) -> Patient | None:
        return await self.session.scalar(select(Patient).where(Patient.user_id == user_id))

    async def add_session(self, user_session: UserSession) -> None:
        self.session.add(user_session)
        await self.session.flush()

    async def get_user_for_session(self, token_hash: str, now: datetime) -> User | None:
        return await self.session.scalar(
            select(User)
            .join(UserSession, UserSession.user_id == User.id)
            .where(
                UserSession.token_hash == token_hash,
                UserSession.expires_at > now,
                User.is_active.is_(True),
            )
        )

    async def delete_session(self, token_hash: str) -> None:
        await self.session.execute(delete(UserSession).where(UserSession.token_hash == token_hash))

    async def delete_expired_sessions(self, user_id: UUID, now: datetime) -> None:
        await self.session.execute(
            delete(UserSession).where(UserSession.user_id == user_id, UserSession.expires_at <= now)
        )

    async def delete_sessions_for_user(self, user_id: UUID) -> None:
        await self.session.execute(delete(UserSession).where(UserSession.user_id == user_id))

    async def list_staff(self) -> list[tuple[User, Doctor | None]]:
        rows = await self.session.execute(
            select(User, Doctor)
            .outerjoin(Doctor, Doctor.user_id == User.id)
            .where(User.role.in_([role.value for role in STAFF_ROLES]))
            .order_by(User.role, User.full_name)
        )
        return [(row[0], row[1]) for row in rows]

    async def get_patient_by_id(self, patient_id: UUID) -> Patient | None:
        return await self.session.get(Patient, patient_id)

    async def get_patient_by_phone(self, phone: str) -> Patient | None:
        return await self.session.scalar(select(Patient).where(Patient.phone == phone).limit(1))

    async def search_patients(self, q: str, limit: int = 10) -> list[Patient]:
        term = q.strip()
        if not term:
            return []
        digits = "".join(ch for ch in term if ch.isdigit())
        pattern = contains_pattern(term)
        cond = Patient.full_name.ilike(pattern, escape=LIKE_ESCAPE) | Patient.phone.ilike(
            pattern, escape=LIKE_ESCAPE
        )
        if digits:
            cond = cond | Patient.phone.ilike(contains_pattern(digits), escape=LIKE_ESCAPE)
        rows = await self.session.scalars(
            select(Patient).where(cond).order_by(Patient.full_name).limit(limit)
        )
        return list(rows)

    async def get_patient(self, patient_id: UUID) -> tuple[Patient, User] | None:
        row = (
            await self.session.execute(
                select(Patient, User)
                .join(User, User.id == Patient.user_id)
                .where(Patient.id == patient_id)
            )
        ).first()
        return (row[0], row[1]) if row is not None else None

    async def patient_summaries(
        self, *, search: str | None, limit: int, offset: int, patient_id: UUID | None = None
    ) -> tuple[list[PatientSummary], int]:
        """Patients, newest account first, and how many match in all. ``search`` matches the
        name, the phone or the account's email."""
        visits = (
            select(
                Appointment.patient_id.label("patient_id"),
                func.count().label("visits"),
                func.max(
                    case(
                        (
                            Appointment.status == AppointmentStatus.COMPLETED.value,
                            Appointment.starts_at,
                        )
                    )
                ).label("last_visit_at"),
            )
            .where(
                Appointment.patient_id.is_not(None),
                Appointment.doctor_id != DEFAULT_DOCTOR_ID,
                Appointment.is_deleted.is_(False),
            )
            .group_by(Appointment.patient_id)
            .subquery()
        )
        conditions = []
        if search:
            pattern = contains_pattern(search)
            conditions.append(
                Patient.full_name.ilike(pattern, escape=LIKE_ESCAPE)
                | Patient.phone.ilike(pattern, escape=LIKE_ESCAPE)
                | User.email.ilike(pattern, escape=LIKE_ESCAPE)
            )
        if patient_id is not None:
            conditions.append(Patient.id == patient_id)
        rows = await self.session.execute(
            select(Patient, User, func.coalesce(visits.c.visits, 0), visits.c.last_visit_at)
            .join(User, User.id == Patient.user_id)
            .outerjoin(visits, visits.c.patient_id == Patient.id)
            .where(*conditions)
            .order_by(Patient.created_at.desc(), Patient.id)
            .limit(limit)
            .offset(offset)
        )
        total = await self.session.scalar(
            select(func.count())
            .select_from(Patient)
            .join(User, User.id == Patient.user_id)
            .where(*conditions)
        )
        return [PatientSummary(*row) for row in rows], int(total or 0)

    async def commit(self) -> None:
        await self.session.commit()
