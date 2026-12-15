"""The clinic's pharmacy: its medicines, receiving stock and correcting it after a count.

A medicine's stock changes only together with a stock movement in the same transaction, the
medicine's row locked, so the movements always add up to the stock and say who changed it.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any
from uuid import UUID

from app.domain import MedicineNotFound
from app.models import Medicine, StockMovement, StockMovementKind
from app.repositories.pharmacy import MovementEntry, PharmacyRepository


class PharmacyService:
    def __init__(self, pharmacy: PharmacyRepository) -> None:
        self.pharmacy = pharmacy

    async def medicines(self) -> list[Medicine]:
        return await self.pharmacy.medicines()

    async def add_medicine(
        self,
        *,
        name: str,
        strength: str | None,
        unit: str,
        price: int,
        low_stock_at: int,
    ) -> Medicine:
        """A new medicine, with no stock until some is received."""
        medicine = await self.pharmacy.add_medicine(
            Medicine(
                name=name,
                strength=strength,
                unit=unit,
                price=price,
                low_stock_at=low_stock_at,
                stock=0,
                is_active=True,
            )
        )
        await self.pharmacy.commit()
        return medicine

    async def update_medicine(self, medicine_id: UUID, changes: Mapping[str, Any]) -> Medicine:
        """Change what a medicine is or costs, or stop keeping it; never its stock."""
        medicine = await self._locked(medicine_id)
        for field, value in changes.items():
            setattr(medicine, field, value)
        await self.pharmacy.flush()
        await self.pharmacy.commit()
        return medicine

    async def receive(
        self, medicine_id: UUID, *, quantity: int, note: str | None, actor_id: UUID
    ) -> Medicine:
        """Stock received from a supplier: the units are added to the medicine's stock."""
        medicine = await self._locked(medicine_id)
        await self._move(medicine, StockMovementKind.IMPORT, quantity, note, actor_id)
        await self.pharmacy.commit()
        return medicine

    async def count(self, medicine_id: UUID, *, stock: int, note: str, actor_id: UUID) -> Medicine:
        """The stock a count found. The difference is recorded as an adjustment with the reason;
        a count that agrees with the books records nothing."""
        medicine = await self._locked(medicine_id)
        difference = stock - medicine.stock
        if difference != 0:
            await self._move(medicine, StockMovementKind.ADJUST, difference, note, actor_id)
        await self.pharmacy.commit()
        return medicine

    async def movements(
        self,
        *,
        medicine_id: UUID | None = None,
        kind: StockMovementKind | None = None,
        limit: int = 20,
        offset: int = 0,
    ) -> tuple[list[MovementEntry], int]:
        return await self.pharmacy.movements(
            medicine_id=medicine_id,
            kind=kind.value if kind is not None else None,
            limit=limit,
            offset=offset,
        )

    async def _locked(self, medicine_id: UUID) -> Medicine:
        medicine = await self.pharmacy.get_medicine(medicine_id, for_update=True)
        if medicine is None:
            raise MedicineNotFound("Medicine was not found")
        return medicine

    async def _move(
        self,
        medicine: Medicine,
        kind: StockMovementKind,
        quantity: int,
        note: str | None,
        actor_id: UUID | None,
    ) -> None:
        medicine.stock += quantity
        await self.pharmacy.add_movement(
            StockMovement(
                medicine_id=medicine.id,
                kind=kind.value,
                quantity=quantity,
                stock_after=medicine.stock,
                note=note,
                actor_id=actor_id,
            )
        )
