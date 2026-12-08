from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.domain import InvalidSlot
from app.repositories import AppointmentRepository
from app.schemas import SlotRead
from app.services import BookingService

router = APIRouter(prefix="/api/slots", tags=["slots"])
SessionDependency = Annotated[AsyncSession, Depends(get_session)]


@router.get("", response_model=list[SlotRead])
async def list_available_slots(
    session: SessionDependency,
    day: Annotated[date, Query(alias="date")],
) -> list[SlotRead]:
    service = BookingService(AppointmentRepository(session))
    try:
        slots = await service.available_slots(day)
    except InvalidSlot as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return [SlotRead(starts_at=starts_at) for starts_at in slots]
