"""Medicines and the movements of their stock."""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import MedicineConflict
from app.models import Medicine, StockMovement, User

MEDICINE_NAME_CONSTRAINT = "uq_medicines_name_strength"


@dataclass(frozen=True)
class MovementEntry:
    """A stock movement with its medicine, and the account that made it if it still exists."""

    movement: StockMovement
    medicine: Medicine
    actor: User | None


class PharmacyRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def medicines(self) -> list[Medicine]:
        return list(
            await self.session.scalars(
                select(Medicine).order_by(
                    func.lower(Medicine.name), Medicine.strength.asc().nulls_first()
                )
            )
        )

    async def get_medicine(self, medicine_id: UUID, for_update: bool = False) -> Medicine | None:
        query = select(Medicine).where(Medicine.id == medicine_id)
        if for_update:
            query = query.with_for_update()
        return await self.session.scalar(query)

    async def add_medicine(self, medicine: Medicine) -> Medicine:
        self.session.add(medicine)
        await self.flush()
        return medicine

    async def add_movement(self, movement: StockMovement) -> StockMovement:
        self.session.add(movement)
        await self.flush()
        return movement

    async def movements(
        self,
        *,
        medicine_id: UUID | None,
        kind: str | None,
        limit: int,
        offset: int,
    ) -> tuple[list[MovementEntry], int]:
        """Movements newest first, of one medicine or kind if given, and how many there are."""
        conditions = []
        if medicine_id is not None:
            conditions.append(StockMovement.medicine_id == medicine_id)
        if kind is not None:
            conditions.append(StockMovement.kind == kind)
        total = await self.session.scalar(
            select(func.count()).select_from(StockMovement).where(*conditions)
        )
        rows = await self.session.execute(
            select(StockMovement, Medicine, User)
            .join(Medicine, Medicine.id == StockMovement.medicine_id)
            .outerjoin(User, User.id == StockMovement.actor_id)
            .where(*conditions)
            .order_by(StockMovement.created_at.desc(), StockMovement.id.desc())
            .limit(limit)
            .offset(offset)
        )
        entries = [
            MovementEntry(movement=movement, medicine=medicine, actor=actor)
            for movement, medicine, actor in rows
        ]
        return entries, total or 0

    async def flush(self) -> None:
        try:
            await self.session.flush()
        except IntegrityError as exc:
            await self.session.rollback()
            if MEDICINE_NAME_CONSTRAINT in str(exc.orig):
                raise MedicineConflict(
                    "Another medicine already has this name and strength"
                ) from exc
            raise

    async def commit(self) -> None:
        await self.session.commit()
