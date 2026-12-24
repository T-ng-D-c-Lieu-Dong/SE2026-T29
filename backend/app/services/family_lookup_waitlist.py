"""Family member profiles, guest visit lookup, and cancellation waitlist alerts."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import DoctorNotFound, InvalidSlot
from app.models import (
    Appointment,
    AppointmentStatus,
    Doctor,
    Notification,
    Patient,
    SlotWaitlist,
    Specialty,
    User,
    WaitlistStatus,
)
from app.repositories import AccountRepository, ClinicRepository
from app.schemas.patient_experience import (
    FamilyMemberCreate,
    FamilyMemberRead,
    FamilyMemberUpdate,
    PublicVisitLookupRead,
    PublicVisitLookupRequest,
    WaitlistCreate,
    WaitlistRead,
)
from app.schemas.visits import VisitDoctor
from app.services.patient_experience import mask_person_name
from app.services.scheduling import BOOKING_TIMEZONE

MAX_FAMILY_MEMBERS = 15


def normalize_vn_phone(raw: str) -> str:
    """Normalize Vietnamese phone numbers so +84 / 84 / spaces match 0xxx cleanly."""
    digits = "".join(ch for ch in raw if ch.isdigit())
    if digits.startswith("84") and len(digits) >= 10:
        return "0" + digits[2:]
    return digits


class FamilyProfileService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_members(self, user_id: UUID) -> list[FamilyMemberRead]:
        rows = await self.session.scalars(
            select(Patient)
            .where(Patient.managed_by_user_id == user_id)
            .order_by(Patient.created_at.asc(), Patient.full_name.asc())
        )
        return [
            FamilyMemberRead(
                id=row.id,
                full_name=row.full_name,
                date_of_birth=row.date_of_birth,
                gender=row.gender,
                phone=row.phone,
                relationship=row.relationship or "other",
                allergies=row.allergies,
                chronic_conditions=row.chronic_conditions,
                created_at=row.created_at,
            )
            for row in rows
        ]

    async def create_member(
        self, user_id: UUID, payload: FamilyMemberCreate
    ) -> FamilyMemberRead:
        count = int(
            (
                await self.session.scalar(
                    select(func.count())
                    .select_from(Patient)
                    .where(Patient.managed_by_user_id == user_id)
                )
            )
            or 0
        )
        if count >= MAX_FAMILY_MEMBERS:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"You can save at most {MAX_FAMILY_MEMBERS} family profiles",
            )
        member = Patient(
            user_id=None,
            managed_by_user_id=user_id,
            relationship=payload.relationship,
            full_name=payload.full_name,
            date_of_birth=payload.date_of_birth,
            gender=payload.gender,
            phone=payload.phone,
            allergies=payload.allergies,
            chronic_conditions=payload.chronic_conditions,
        )
        self.session.add(member)
        await self.session.commit()
        await self.session.refresh(member)
        return FamilyMemberRead(
            id=member.id,
            full_name=member.full_name,
            date_of_birth=member.date_of_birth,
            gender=member.gender,
            phone=member.phone,
            relationship=member.relationship or "other",
            allergies=member.allergies,
            chronic_conditions=member.chronic_conditions,
            created_at=member.created_at,
        )

    async def update_member(
        self, user_id: UUID, member_id: UUID, payload: FamilyMemberUpdate
    ) -> FamilyMemberRead:
        member = await self.session.get(Patient, member_id)
        if member is None or member.managed_by_user_id != user_id:
            raise HTTPException(status_code=404, detail="Family member was not found")
        updates = payload.model_dump(exclude_unset=True)
        for field, value in updates.items():
            if field in {"full_name", "date_of_birth", "gender", "phone", "relationship"}:
                if value is None:
                    continue
            setattr(member, field, value)
        await self.session.commit()
        await self.session.refresh(member)
        return FamilyMemberRead(
            id=member.id,
            full_name=member.full_name,
            date_of_birth=member.date_of_birth,
            gender=member.gender,
            phone=member.phone,
            relationship=member.relationship or "other",
            allergies=member.allergies,
            chronic_conditions=member.chronic_conditions,
            created_at=member.created_at,
        )

    async def delete_member(self, user_id: UUID, member_id: UUID) -> None:
        member = await self.session.get(Patient, member_id)
        if member is None or member.managed_by_user_id != user_id:
            raise HTTPException(status_code=404, detail="Family member was not found")
        has_visits = bool(
            await self.session.scalar(
                select(func.count())
                .select_from(Appointment)
                .where(Appointment.patient_id == member.id)
            )
        )
        if has_visits:
            # Detach from the family list while preserving medical/appointment records.
            member.managed_by_user_id = None
        else:
            await self.session.delete(member)
        await self.session.commit()

    async def resolve_booking_patient(self, user: User, patient_id: UUID | None) -> Patient:
        if patient_id is None:
            patient = await AccountRepository(self.session).get_patient_for_user(user.id)
            if patient is None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="This account has no patient record",
                )
            return patient
        patient = await self.session.get(Patient, patient_id)
        if patient is None or (
            patient.user_id != user.id and patient.managed_by_user_id != user.id
        ):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Patient profile was not found",
            )
        return patient


class PublicLookupService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def lookup(self, payload: PublicVisitLookupRequest) -> PublicVisitLookupRead:
        not_found = HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No visit matches this booking code and phone number",
        )
        appointment = await self.session.scalar(
            select(Appointment).where(
                Appointment.booking_code == payload.booking_code,
                Appointment.is_deleted.is_(False),
            )
        )
        if appointment is None or appointment.patient_id is None:
            raise not_found
        patient = await self.session.get(Patient, appointment.patient_id)
        if patient is None:
            raise not_found
        if normalize_vn_phone(patient.phone) != normalize_vn_phone(payload.phone):
            raise not_found

        doctors = await ClinicRepository(self.session).doctors_by_id({appointment.doctor_id})
        doc, spec = doctors[appointment.doctor_id]

        current_q: int | None = None
        ahead: int | None = None
        est_wait: int | None = None
        if (
            appointment.status == AppointmentStatus.CHECKED_IN.value
            and appointment.queue_date is not None
        ):
            current_q = await self.session.scalar(
                select(Appointment.queue_number)
                .where(
                    Appointment.doctor_id == appointment.doctor_id,
                    Appointment.queue_date == appointment.queue_date,
                    Appointment.status == AppointmentStatus.IN_PROGRESS.value,
                    Appointment.is_deleted.is_(False),
                )
                .limit(1)
            )
            ahead_count = 0
            if appointment.queue_number is not None:
                ahead_count = int(
                    (
                        await self.session.scalar(
                            select(func.count())
                            .select_from(Appointment)
                            .where(
                                Appointment.doctor_id == appointment.doctor_id,
                                Appointment.queue_date == appointment.queue_date,
                                Appointment.status == AppointmentStatus.CHECKED_IN.value,
                                Appointment.is_deleted.is_(False),
                                Appointment.queue_number < appointment.queue_number,
                            )
                        )
                    )
                    or 0
                )
            ahead = ahead_count
            est_wait = ahead * doc.slot_minutes + (
                doc.slot_minutes // 2 if current_q is not None else 0
            )

        return PublicVisitLookupRead(
            booking_code=appointment.booking_code or payload.booking_code,
            starts_at=appointment.starts_at,
            ends_at=appointment.ends_at,
            status=appointment.status,
            doctor=VisitDoctor(
                id=doc.id,
                full_name=doc.full_name,
                title=doc.title,
                room=doc.room,
                specialty_id=spec.id,
                specialty_name=spec.name,
                consultation_fee=doc.consultation_fee,
            ),
            patient_name_masked=mask_person_name(patient.full_name),
            booking_source=appointment.booking_source,
            queue_number=appointment.queue_number,
            queue_date=appointment.queue_date,
            current_queue_number=current_q,
            ahead_in_queue=ahead,
            estimated_wait_minutes=est_wait,
        )


class WaitlistService:
    def __init__(self, session: AsyncSession, *, max_days_ahead: int = 365) -> None:
        self.session = session
        self.clinic = ClinicRepository(session)
        self.max_days_ahead = max_days_ahead

    async def list_for_user(self, user_id: UUID) -> list[WaitlistRead]:
        rows = (
            await self.session.execute(
                select(SlotWaitlist, Doctor, Specialty)
                .join(Doctor, Doctor.id == SlotWaitlist.doctor_id)
                .join(Specialty, Specialty.id == Doctor.specialty_id)
                .where(
                    SlotWaitlist.user_id == user_id,
                    SlotWaitlist.status.in_(
                        [WaitlistStatus.ACTIVE.value, WaitlistStatus.NOTIFIED.value]
                    ),
                )
                .order_by(SlotWaitlist.desired_date.asc(), SlotWaitlist.created_at.desc())
            )
        ).all()
        return [
            WaitlistRead(
                id=entry.id,
                doctor_id=doc.id,
                doctor_name=doc.full_name,
                doctor_title=doc.title,
                specialty_name=spec.name,
                desired_date=entry.desired_date,
                period=entry.period,
                status=entry.status,
                created_at=entry.created_at,
                notified_at=entry.notified_at,
            )
            for entry, doc, spec in rows
        ]

    async def join(self, user_id: UUID, payload: WaitlistCreate) -> WaitlistRead:
        found = await self.clinic.get_doctor(payload.doctor_id)
        if found is None or not (found[0].is_active and found[1].is_active):
            raise DoctorNotFound("Doctor was not found")
        doc, spec = found
        today = datetime.now(UTC).astimezone(BOOKING_TIMEZONE).date()
        if payload.desired_date < today:
            raise InvalidSlot("Desired date cannot be in the past")
        if payload.desired_date > today + timedelta(days=self.max_days_ahead):
            raise InvalidSlot("Desired date is too far ahead")

        existing = await self.session.scalar(
            select(SlotWaitlist).where(
                SlotWaitlist.user_id == user_id,
                SlotWaitlist.doctor_id == payload.doctor_id,
                SlotWaitlist.desired_date == payload.desired_date,
                SlotWaitlist.status == WaitlistStatus.ACTIVE.value,
            )
        )
        if existing is not None:
            existing.period = payload.period
            await self.session.commit()
            await self.session.refresh(existing)
            entry = existing
        else:
            entry = SlotWaitlist(
                doctor_id=payload.doctor_id,
                user_id=user_id,
                desired_date=payload.desired_date,
                period=payload.period,
                status=WaitlistStatus.ACTIVE.value,
            )
            self.session.add(entry)
            await self.session.commit()
            await self.session.refresh(entry)
        return WaitlistRead(
            id=entry.id,
            doctor_id=doc.id,
            doctor_name=doc.full_name,
            doctor_title=doc.title,
            specialty_name=spec.name,
            desired_date=entry.desired_date,
            period=entry.period,
            status=entry.status,
            created_at=entry.created_at,
            notified_at=entry.notified_at,
        )

    async def cancel(self, user_id: UUID, waitlist_id: UUID) -> None:
        entry = await self.session.get(SlotWaitlist, waitlist_id)
        if entry is None or entry.user_id != user_id:
            raise HTTPException(status_code=404, detail="Waitlist entry was not found")
        entry.status = WaitlistStatus.CANCELLED.value
        await self.session.commit()

    async def notify_slot_opened(self, doctor_id: UUID, starts_at: datetime) -> int:
        now = datetime.now(UTC)
        if starts_at.astimezone(UTC) <= now:
            return 0
        local_dt = starts_at.astimezone(BOOKING_TIMEZONE)
        desired_date = local_dt.date()
        slot_period = "morning" if local_dt.hour < 12 else "afternoon"

        entries = list(
            await self.session.scalars(
                select(SlotWaitlist).where(
                    SlotWaitlist.doctor_id == doctor_id,
                    SlotWaitlist.desired_date == desired_date,
                    SlotWaitlist.status == WaitlistStatus.ACTIVE.value,
                    SlotWaitlist.period.in_(["any", slot_period]),
                )
            )
        )
        if not entries:
            return 0
        doctor = await self.session.get(Doctor, doctor_id)
        doc_label = (
            f"{doctor.title} {doctor.full_name}".strip()
            if doctor and doctor.title
            else (doctor.full_name if doctor else "Bác sĩ")
        )
        time_label = local_dt.strftime("%H:%M ngày %d/%m/%Y")
        for entry in entries:
            entry.status = WaitlistStatus.NOTIFIED.value
            entry.notified_at = now
            self.session.add(
                Notification(
                    user_id=entry.user_id,
                    kind="waitlist_open",
                    title="Có khung giờ trống vừa mở!",
                    body=(
                        f"{doc_label} vừa có khung giờ trống lúc {time_label}. "
                        "Bạn có thể vào Đặt lịch ngay trước khi người khác chọn."
                    ),
                )
            )
        await self.session.commit()
        return len(entries)
