from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import SlotAlreadyBooked
from app.models import Appointment, AppointmentStatus

ACTIVE_SLOT_CONSTRAINT = "uq_appointments_active_starts_at"
# The advisory lock (OWNER_BOOKINGS_LOCK, hashtext(owner_id)) serializes one owner's bookings. Two
# owners whose hashes collide only wait for each other.
OWNER_BOOKINGS_LOCK = 1001


class AppointmentRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(
        self,
        customer_name: str,
        starts_at: datetime,
        owner_id: str,
    ) -> Appointment:
        appointment = Appointment(
            customer_name=customer_name,
            starts_at=starts_at,
            owner_id=owner_id,
        )
        self.session.add(appointment)
        try:
            await self.session.flush()
        except IntegrityError as exc:
            await self.session.rollback()
            if ACTIVE_SLOT_CONSTRAINT in str(exc.orig):
                raise SlotAlreadyBooked("This slot already has an active booking") from exc
            raise
        return appointment

    async def get(self, appointment_id: UUID, include_deleted: bool = False) -> Appointment | None:
        query = select(Appointment).where(Appointment.id == appointment_id)
        if not include_deleted:
            query = query.where(Appointment.is_deleted.is_(False))
        return await self.session.scalar(query)

    async def list(
        self,
        limit: int,
        offset: int,
        owner_id: str | None = None,
    ) -> tuple[list[Appointment], int]:
        accessible_owner = (
            Appointment.owner_access_enabled.is_(True)
            & ~Appointment.owner_id.startswith("legacy_", autoescape=True)
            & Appointment.owner_id.not_in(["anonymous", "unassigned"])
        )
        query = select(Appointment).where(Appointment.is_deleted.is_(False), accessible_owner)
        count_query = (
            select(func.count())
            .select_from(Appointment)
            .where(Appointment.is_deleted.is_(False), accessible_owner)
        )

        if owner_id is not None:
            query = query.where(Appointment.owner_id == owner_id)
            count_query = count_query.where(Appointment.owner_id == owner_id)

        rows = await self.session.scalars(
            query.order_by(Appointment.starts_at, Appointment.created_at)
            .limit(limit)
            .offset(offset)
        )
        total = await self.session.scalar(count_query)
        return list(rows), int(total or 0)

    async def list_trash(
        self,
        owner_id: str,
        limit: int,
        offset: int,
    ) -> tuple[list[Appointment], int]:
        query = (
            select(Appointment)
            .where(
                Appointment.is_deleted.is_(True),
                Appointment.owner_id == owner_id,
                Appointment.owner_access_enabled.is_(True),
            )
            .order_by(Appointment.starts_at.desc())
            .limit(limit)
            .offset(offset)
        )
        count_query = (
            select(func.count())
            .select_from(Appointment)
            .where(
                Appointment.is_deleted.is_(True),
                Appointment.owner_id == owner_id,
                Appointment.owner_access_enabled.is_(True),
            )
        )
        rows = await self.session.scalars(query)
        total = await self.session.scalar(count_query)
        return list(rows), int(total or 0)

    async def lock_and_count_upcoming(self, owner_id: str, after: datetime) -> int:
        """Count the owner's active bookings that start after ``after``.

        Locks the owner for the rest of the transaction first, so concurrent requests from one
        owner count one after another and cannot all pass the same limit. Commit or rollback
        releases the lock.
        """
        await self.session.execute(
            select(func.pg_advisory_xact_lock(OWNER_BOOKINGS_LOCK, func.hashtext(owner_id)))
        )
        count = await self.session.scalar(
            select(func.count())
            .select_from(Appointment)
            .where(
                Appointment.owner_id == owner_id,
                Appointment.status == AppointmentStatus.BOOKED.value,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at > after,
            )
        )
        return int(count or 0)

    async def is_slot_booked(self, starts_at: datetime, exclude_id: UUID | None = None) -> bool:
        query = (
            select(func.count())
            .select_from(Appointment)
            .where(
                Appointment.starts_at == starts_at,
                Appointment.status == AppointmentStatus.BOOKED.value,
                Appointment.is_deleted.is_(False),
            )
        )
        if exclude_id is not None:
            query = query.where(Appointment.id != exclude_id)
        count = await self.session.scalar(query)
        return bool(count and count > 0)

    async def booked_starts_between(
        self,
        start: datetime,
        end: datetime,
    ) -> set[datetime]:
        rows = await self.session.scalars(
            select(Appointment.starts_at).where(
                Appointment.status == AppointmentStatus.BOOKED.value,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at >= start,
                Appointment.starts_at < end,
            )
        )
        return set(rows)

    async def export_between(
        self,
        start: datetime,
        end: datetime,
        include_cancelled: bool,
    ) -> list[Any]:
        """Return read-only rows (column tuples, not ORM entities) for the export."""
        statement = select(
            Appointment.id,
            Appointment.customer_name,
            Appointment.starts_at,
            Appointment.status,
            Appointment.created_at,
            Appointment.cancelled_at,
        ).where(
            # Soft-deleted rows (vt116) are never exported, matching every other query here.
            Appointment.is_deleted.is_(False),
            Appointment.starts_at >= start,
            Appointment.starts_at < end,
        )
        if not include_cancelled:
            statement = statement.where(Appointment.status == AppointmentStatus.BOOKED.value)
        result = await self.session.execute(
            statement.order_by(Appointment.starts_at, Appointment.created_at, Appointment.id)
        )
        return list(result.all())

    async def commit(self) -> None:
        try:
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            if ACTIVE_SLOT_CONSTRAINT in str(exc.orig):
                raise SlotAlreadyBooked("This slot already has an active booking") from exc
            raise

    async def refresh(self, appointment: Appointment) -> None:
        await self.session.refresh(appointment)
