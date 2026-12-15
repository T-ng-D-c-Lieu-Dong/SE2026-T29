"""Administration: the clinic's pharmacy. Medicines, receiving stock, counting it, and the
history of every movement."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, status

from app.api.deps import AdminAccount, SessionDependency, pharmacy_service
from app.models import Medicine, StockMovementKind
from app.repositories.pharmacy import MovementEntry
from app.schemas.pharmacy import (
    MedicineBrief,
    MedicineCreate,
    MedicineRead,
    MedicineUpdate,
    StockCount,
    StockImport,
    StockMovementList,
    StockMovementRead,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])


def medicine_read(medicine: Medicine) -> MedicineRead:
    return MedicineRead(
        id=medicine.id,
        name=medicine.name,
        strength=medicine.strength,
        unit=medicine.unit,
        price=medicine.price,
        stock=medicine.stock,
        low_stock_at=medicine.low_stock_at,
        is_low=medicine.stock <= medicine.low_stock_at,
        is_active=medicine.is_active,
    )


def movement_read(entry: MovementEntry) -> StockMovementRead:
    movement, medicine = entry.movement, entry.medicine
    return StockMovementRead(
        id=movement.id,
        medicine=MedicineBrief(
            id=medicine.id, name=medicine.name, strength=medicine.strength, unit=medicine.unit
        ),
        kind=StockMovementKind(movement.kind),
        quantity=movement.quantity,
        stock_after=movement.stock_after,
        note=movement.note,
        actor_name=entry.actor.full_name if entry.actor else None,
        created_at=movement.created_at,
    )


@router.get("/medicines", response_model=list[MedicineRead])
async def list_medicines(_: AdminAccount, session: SessionDependency) -> list[MedicineRead]:
    """Every medicine, those the clinic stopped keeping too, by name."""
    return [medicine_read(medicine) for medicine in await pharmacy_service(session).medicines()]


@router.post("/medicines", response_model=MedicineRead, status_code=status.HTTP_201_CREATED)
async def create_medicine(
    payload: MedicineCreate, _: AdminAccount, session: SessionDependency
) -> MedicineRead:
    """Add a medicine, with no stock yet; a name and strength another has is 409
    ``medicine_taken``."""
    medicine = await pharmacy_service(session).add_medicine(**payload.model_dump())
    return medicine_read(medicine)


@router.patch("/medicines/{medicine_id}", response_model=MedicineRead)
async def update_medicine(
    medicine_id: UUID, payload: MedicineUpdate, _: AdminAccount, session: SessionDependency
) -> MedicineRead:
    """Change a medicine, or stop keeping it (is_active false) and keep it again."""
    medicine = await pharmacy_service(session).update_medicine(
        medicine_id, payload.model_dump(exclude_unset=True)
    )
    return medicine_read(medicine)


@router.post("/medicines/{medicine_id}/import", response_model=MedicineRead)
async def import_stock(
    medicine_id: UUID, payload: StockImport, admin: AdminAccount, session: SessionDependency
) -> MedicineRead:
    """Receive stock: the units are added and recorded as an import by this administrator."""
    medicine = await pharmacy_service(session).receive(
        medicine_id, quantity=payload.quantity, note=payload.note, actor_id=admin.id
    )
    return medicine_read(medicine)


@router.post("/medicines/{medicine_id}/count", response_model=MedicineRead)
async def count_stock(
    medicine_id: UUID, payload: StockCount, admin: AdminAccount, session: SessionDependency
) -> MedicineRead:
    """Set the stock a count found; the difference is recorded as an adjustment with why."""
    medicine = await pharmacy_service(session).count(
        medicine_id, stock=payload.stock, note=payload.note, actor_id=admin.id
    )
    return medicine_read(medicine)


@router.get("/stock-movements", response_model=StockMovementList)
async def list_stock_movements(
    _: AdminAccount,
    session: SessionDependency,
    medicine_id: UUID | None = None,
    kind: StockMovementKind | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> StockMovementList:
    """Stock movements newest first, of one medicine or kind if given."""
    entries, total = await pharmacy_service(session).movements(
        medicine_id=medicine_id, kind=kind, limit=limit, offset=offset
    )
    return StockMovementList(items=[movement_read(entry) for entry in entries], total=total)
