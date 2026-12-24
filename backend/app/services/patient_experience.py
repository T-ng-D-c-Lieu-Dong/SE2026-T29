"""Patient-facing clinic discovery: enriched doctor directory, detail profiles, and verified
reviews."""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import UTC, date, datetime, timedelta
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import AppointmentNotFound, DoctorNotFound, InvalidTransition
from app.models import (
    DEFAULT_DOCTOR_ID,
    Appointment,
    AppointmentStatus,
    Doctor,
    DoctorReview,
    DoctorTimeOff,
    Patient,
    SlotHold,
    Specialty,
    User,
)
from app.ownership import account_owner_id
from app.repositories import ClinicRepository
from app.repositories.appointments import OCCUPYING, _appointment_end
from app.schemas.clinic import SpecialtyBrief, VisitSlotRead, WorkingHoursBlock
from app.schemas.patient_experience import (
    DirectorySortLiteral,
    DoctorDetailRead,
    DoctorDirectoryItem,
    DoctorReviewCreate,
    DoctorReviewRead,
    DoctorReviewSummary,
    ReviewTagCount,
)
from app.services.clinic import working_hours_of
from app.services.scheduling import (
    BOOKING_TIMEZONE,
    local_day_bounds,
    overlaps,
    slot_starts,
)

DIRECTORY_LOOKAHEAD_DAYS = 14
MAX_CARD_SLOTS = 8


def mask_person_name(full_name: str | None) -> str:
    """Mask middle characters so reviews and public lookups protect patient privacy."""
    cleaned = (full_name or "").strip()
    if not cleaned:
        return "Bệnh nhân đã khám"
    parts = [part for part in cleaned.split() if part]
    if len(parts) == 1:
        word = parts[0]
        return f"{word[0]}***"
    if len(parts) == 2:
        return f"{parts[0]} {parts[1][0]}***"
    middle = " ".join(f"{part[0]}***" for part in parts[1:-1])
    return f"{parts[0]} {middle} {parts[-1]}"


class DoctorDiscoveryService:
    def __init__(self, session: AsyncSession, *, max_days_ahead: int = 365) -> None:
        self.session = session
        self.clinic = ClinicRepository(session)
        self.max_days_ahead = max_days_ahead

    async def _review_aggregates(
        self, doctor_ids: list[UUID]
    ) -> dict[UUID, tuple[float | None, int, list[str]]]:
        if not doctor_ids:
            return {}
        rows = (
            await self.session.execute(
                select(DoctorReview.doctor_id, DoctorReview.rating, DoctorReview.tags).where(
                    DoctorReview.doctor_id.in_(doctor_ids)
                )
            )
        ).all()
        ratings_by_doc: dict[UUID, list[int]] = defaultdict(list)
        tags_by_doc: dict[UUID, Counter[str]] = defaultdict(Counter)
        for doc_id, rating, tags in rows:
            ratings_by_doc[doc_id].append(int(rating))
            for tag in tags or []:
                if isinstance(tag, str) and tag.strip():
                    tags_by_doc[doc_id][tag.strip()] += 1
        result: dict[UUID, tuple[float | None, int, list[str]]] = {}
        for doc_id in doctor_ids:
            scores = ratings_by_doc.get(doc_id, [])
            if not scores:
                result[doc_id] = (None, 0, [])
                continue
            avg = round(sum(scores) / len(scores), 1)
            top_tags = [tag for tag, _ in tags_by_doc[doc_id].most_common(3)]
            result[doc_id] = (avg, len(scores), top_tags)
        return result

    async def _build_directory_items(
        self,
        pairs: list[tuple[Doctor, Specialty]],
        *,
        requested_day: date | None = None,
    ) -> list[DoctorDirectoryItem]:
        if not pairs:
            return []
        now = datetime.now(UTC)
        local_today = now.astimezone(BOOKING_TIMEZONE).date()
        lookahead_days = min(DIRECTORY_LOOKAHEAD_DAYS, max(1, self.max_days_ahead))
        latest = now + timedelta(days=self.max_days_ahead)

        scan_start_day = local_today
        scan_end_day = local_today + timedelta(days=lookahead_days - 1)
        if requested_day is not None and requested_day > scan_end_day:
            scan_end_day = requested_day
        if requested_day is not None and requested_day < scan_start_day:
            scan_start_day = requested_day

        range_start, _ = local_day_bounds(scan_start_day)
        _, range_end = local_day_bounds(scan_end_day)

        doctor_ids = [doc.id for doc, _ in pairs]
        hours_map = await self.clinic.working_hours(doctor_ids)
        reviews_map = await self._review_aggregates(doctor_ids)

        busy_rows = (
            await self.session.execute(
                select(Appointment.doctor_id, Appointment.starts_at, _appointment_end()).where(
                    Appointment.doctor_id.in_(doctor_ids),
                    OCCUPYING,
                    Appointment.is_deleted.is_(False),
                    Appointment.starts_at < range_end,
                    _appointment_end() > range_start,
                )
            )
        ).all()
        busy_by_doc: dict[UUID, list[tuple[datetime, datetime]]] = defaultdict(list)
        for doc_id, s_at, e_at in busy_rows:
            busy_by_doc[doc_id].append((s_at, e_at))

        off_rows = (
            await self.session.execute(
                select(
                    DoctorTimeOff.doctor_id, DoctorTimeOff.starts_at, DoctorTimeOff.ends_at
                ).where(
                    DoctorTimeOff.doctor_id.in_(doctor_ids),
                    DoctorTimeOff.starts_at < range_end,
                    DoctorTimeOff.ends_at > range_start,
                )
            )
        ).all()
        off_by_doc: dict[UUID, list[tuple[datetime, datetime]]] = defaultdict(list)
        for doc_id, s_at, e_at in off_rows:
            off_by_doc[doc_id].append((s_at, e_at))

        hold_rows = (
            await self.session.execute(
                select(SlotHold.doctor_id, SlotHold.starts_at, SlotHold.ends_at).where(
                    SlotHold.doctor_id.in_(doctor_ids),
                    SlotHold.expires_at > now,
                    SlotHold.starts_at < range_end,
                    SlotHold.ends_at > range_start,
                )
            )
        ).all()
        holds_by_doc: dict[UUID, list[tuple[datetime, datetime]]] = defaultdict(list)
        for doc_id, s_at, e_at in hold_rows:
            holds_by_doc[doc_id].append((s_at, e_at))

        def compute_free_slots(
            target_day: date,
            doc_hours: list[object],
            slot_minutes: int,
            blocked_intervals: list[tuple[datetime, datetime]],
        ) -> list[VisitSlotRead]:
            d_start, d_end = local_day_bounds(target_day)
            if d_end <= now or d_start > latest:
                return []
            slot_len = timedelta(minutes=slot_minutes)
            out: list[VisitSlotRead] = []
            for local_start in slot_starts(target_day, doc_hours, slot_minutes):  # type: ignore[arg-type]
                utc_start = local_start.astimezone(UTC)
                utc_end = utc_start + slot_len
                if not now < utc_start <= latest:
                    continue
                if overlaps(utc_start, utc_end, blocked_intervals):
                    continue
                out.append(VisitSlotRead(starts_at=local_start, ends_at=local_start + slot_len))
            return out

        items: list[DoctorDirectoryItem] = []
        for doctor, specialty in pairs:
            hours = working_hours_of(hours_map.get(doctor.id, []))
            blocked = (
                busy_by_doc.get(doctor.id, [])
                + off_by_doc.get(doctor.id, [])
                + holds_by_doc.get(doctor.id, [])
            )

            today_slots = compute_free_slots(local_today, hours, doctor.slot_minutes, blocked)
            next_date: date | None = None
            next_slot: datetime | None = None
            next_day_slots: list[VisitSlotRead] = []

            if today_slots:
                next_date = local_today
                next_slot = today_slots[0].starts_at
                next_day_slots = today_slots
            else:
                for offset in range(1, lookahead_days):
                    candidate_day = local_today + timedelta(days=offset)
                    day_slots = compute_free_slots(
                        candidate_day, hours, doctor.slot_minutes, blocked
                    )
                    if day_slots:
                        next_date = candidate_day
                        next_slot = day_slots[0].starts_at
                        next_day_slots = day_slots
                        break

            display_slots = (
                compute_free_slots(requested_day, hours, doctor.slot_minutes, blocked)[
                    :MAX_CARD_SLOTS
                ]
                if requested_day is not None
                else next_day_slots[:MAX_CARD_SLOTS]
            )
            avg_rating, review_count, top_tags = reviews_map.get(doctor.id, (None, 0, []))

            items.append(
                DoctorDirectoryItem(
                    id=doctor.id,
                    full_name=doctor.full_name,
                    title=doctor.title,
                    room=doctor.room,
                    room_id=doctor.room_id,
                    slot_minutes=doctor.slot_minutes,
                    consultation_fee=doctor.consultation_fee,
                    experience_years=doctor.experience_years,
                    bio=doctor.bio,
                    languages=doctor.languages,
                    accepts_insurance=doctor.accepts_insurance,
                    avatar_url=doctor.avatar_url,
                    is_active=doctor.is_active,
                    has_account=doctor.user_id is not None,
                    specialty=SpecialtyBrief(id=specialty.id, name=specialty.name),
                    working_hours=[WorkingHoursBlock.from_hours(block) for block in hours],
                    avg_rating=avg_rating,
                    review_count=review_count,
                    top_tags=top_tags,
                    next_available_slot=next_slot,
                    next_available_date=next_date,
                    upcoming_slots=display_slots,
                    available_slots_today=len(today_slots),
                )
            )
        return items

    async def directory(
        self,
        *,
        specialty_id: UUID | None = None,
        q: str | None = None,
        accepts_insurance: bool | None = None,
        available_today: bool = False,
        sort: DirectorySortLiteral = "soonest",
        day: date | None = None,
    ) -> list[DoctorDirectoryItem]:
        query = (
            select(Doctor, Specialty)
            .join(Specialty, Specialty.id == Doctor.specialty_id)
            .where(
                Doctor.id != DEFAULT_DOCTOR_ID,
                Doctor.removed_at.is_(None),
                Doctor.is_active.is_(True),
                Specialty.is_active.is_(True),
            )
        )
        if specialty_id is not None:
            query = query.where(Doctor.specialty_id == specialty_id)
        if accepts_insurance is not None:
            query = query.where(Doctor.accepts_insurance.is_(accepts_insurance))
        rows = [(row[0], row[1]) for row in (await self.session.execute(query)).all()]

        term = (q or "").strip().lower()
        if term:
            tokens = [tok for tok in term.split() if tok]
            filtered: list[tuple[Doctor, Specialty]] = []
            for doc, spec in rows:
                haystack = " ".join(
                    filter(
                        None,
                        [
                            doc.full_name,
                            doc.title,
                            doc.bio,
                            spec.name,
                            spec.description,
                            spec.code,
                        ],
                    )
                ).lower()
                if all(tok in haystack for tok in tokens):
                    filtered.append((doc, spec))
            rows = filtered

        items = await self._build_directory_items(rows, requested_day=day)
        if available_today:
            items = [item for item in items if item.available_slots_today > 0]

        far_future = datetime(9999, 1, 1, tzinfo=UTC)
        if sort == "rating":
            items.sort(
                key=lambda item: (
                    -(item.avg_rating or 0.0),
                    -item.review_count,
                    item.next_available_slot or far_future,
                    item.full_name,
                )
            )
        elif sort == "fee_asc":
            items.sort(
                key=lambda item: (
                    item.consultation_fee,
                    item.next_available_slot or far_future,
                    item.full_name,
                )
            )
        elif sort == "fee_desc":
            items.sort(
                key=lambda item: (
                    -item.consultation_fee,
                    item.next_available_slot or far_future,
                    item.full_name,
                )
            )
        elif sort == "experience":
            items.sort(
                key=lambda item: (
                    -(item.experience_years or -1),
                    -(item.avg_rating or 0.0),
                    item.full_name,
                )
            )
        else:
            items.sort(
                key=lambda item: (
                    item.next_available_slot or far_future,
                    -(item.avg_rating or 0.0),
                    item.full_name,
                )
            )
        return items

    async def reviews_summary(self, doctor_id: UUID, *, limit: int = 20) -> DoctorReviewSummary:
        rows = (
            await self.session.execute(
                select(DoctorReview, Patient.full_name)
                .outerjoin(Patient, Patient.id == DoctorReview.patient_id)
                .where(DoctorReview.doctor_id == doctor_id)
                .order_by(DoctorReview.created_at.desc())
            )
        ).all()
        if not rows:
            return DoctorReviewSummary(
                avg_rating=None,
                review_count=0,
                rating_breakdown={5: 0, 4: 0, 3: 0, 2: 0, 1: 0},
                tag_counts=[],
                items=[],
            )
        breakdown = {5: 0, 4: 0, 3: 0, 2: 0, 1: 0}
        tag_counter: Counter[str] = Counter()
        total_score = 0
        items: list[DoctorReviewRead] = []
        for idx, (review, patient_name) in enumerate(rows):
            score = int(review.rating)
            total_score += score
            if score in breakdown:
                breakdown[score] += 1
            for tag in review.tags or []:
                if isinstance(tag, str) and tag.strip():
                    tag_counter[tag.strip()] += 1
            if idx < limit:
                items.append(
                    DoctorReviewRead(
                        id=review.id,
                        appointment_id=review.appointment_id,
                        doctor_id=review.doctor_id,
                        reviewer_name=mask_person_name(patient_name),
                        rating=score,
                        tags=list(review.tags or []),
                        comment=review.comment,
                        created_at=review.created_at,
                    )
                )
        return DoctorReviewSummary(
            avg_rating=round(total_score / len(rows), 1),
            review_count=len(rows),
            rating_breakdown=breakdown,
            tag_counts=[
                ReviewTagCount(tag=tag, count=count) for tag, count in tag_counter.most_common(6)
            ],
            items=items,
        )

    async def doctor_detail(self, doctor_id: UUID, *, day: date | None = None) -> DoctorDetailRead:
        found = await self.clinic.get_doctor(doctor_id)
        if found is None or not (found[0].is_active and found[1].is_active):
            raise DoctorNotFound("Doctor was not found")
        items = await self._build_directory_items([found], requested_day=day)
        reviews = await self.reviews_summary(doctor_id)
        return DoctorDetailRead(doctor=items[0], reviews=reviews)

    async def create_review(
        self, visit_id: UUID, user: User, payload: DoctorReviewCreate
    ) -> DoctorReviewRead:
        appointment = await self.session.get(Appointment, visit_id)
        owner = account_owner_id(user.id)
        if (
            appointment is None
            or appointment.is_deleted
            or appointment.owner_id != owner
            or not appointment.owner_access_enabled
        ):
            raise AppointmentNotFound("Appointment was not found")
        if appointment.status != AppointmentStatus.COMPLETED.value:
            raise InvalidTransition("Only completed visits can be reviewed")
        existing = await self.session.scalar(
            select(DoctorReview.id).where(DoctorReview.appointment_id == appointment.id)
        )
        if existing is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This visit has already been reviewed",
            )
        review = DoctorReview(
            appointment_id=appointment.id,
            doctor_id=appointment.doctor_id,
            patient_id=appointment.patient_id,
            rating=payload.rating,
            tags=payload.tags,
            comment=payload.comment,
        )
        self.session.add(review)
        await self.session.commit()
        await self.session.refresh(review)

        patient_name: str | None = appointment.customer_name
        if appointment.patient_id is not None:
            patient = await self.session.get(Patient, appointment.patient_id)
            if patient is not None:
                patient_name = patient.full_name
        return DoctorReviewRead(
            id=review.id,
            appointment_id=review.appointment_id,
            doctor_id=review.doctor_id,
            reviewer_name=mask_person_name(patient_name),
            rating=review.rating,
            tags=list(review.tags or []),
            comment=review.comment,
            created_at=review.created_at,
        )

    async def review_ratings_for_appointments(self, appointment_ids: list[UUID]) -> dict[UUID, int]:
        if not appointment_ids:
            return {}
        rows = (
            await self.session.execute(
                select(DoctorReview.appointment_id, func.max(DoctorReview.rating))
                .where(DoctorReview.appointment_id.in_(appointment_ids))
                .group_by(DoctorReview.appointment_id)
            )
        ).all()
        return {row[0]: int(row[1]) for row in rows}
