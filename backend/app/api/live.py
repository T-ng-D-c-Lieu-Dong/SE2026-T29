"""Live clinic status board, cinema-style slot maps, temporary slot holds, and notifications."""

from __future__ import annotations

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response, status

from app.api.deps import AnyAccount, SessionDependency, SignedInUser
from app.config import get_settings
from app.repositories.live import NotificationRepository
from app.schemas.live import (
    DoctorLiveStatusRead,
    NotificationList,
    NotificationRead,
    SlotHoldCreate,
    SlotHoldRead,
    SlotMapEntry,
)
from app.services.live import LiveClinicService

router = APIRouter(prefix="/api", tags=["live"])


@router.get("/clinic/live-status", response_model=list[DoctorLiveStatusRead])
async def get_clinic_live_status(session: SessionDependency) -> list[DoctorLiveStatusRead]:
    """Real-time clinic room & queue overview for patients and the public home page."""
    return await LiveClinicService(
        session, max_days_ahead=get_settings().max_days_ahead
    ).live_status()


@router.get("/doctors/{doctor_id}/slot-map", response_model=list[SlotMapEntry])
async def get_doctor_slot_map(
    doctor_id: UUID,
    session: SessionDependency,
    user: SignedInUser,
    day: Annotated[date, Query(alias="date")],
    holder_token: Annotated[str | None, Query(max_length=64)] = None,
) -> list[SlotMapEntry]:
    """Full cinema-style slot grid for a doctor on a day: available, booked, held, time_off, past."""
    return await LiveClinicService(session, max_days_ahead=get_settings().max_days_ahead).slot_map(
        doctor_id,
        day,
        holder_token=holder_token,
        user_id=user.id if user else None,
    )


@router.post(
    "/doctors/{doctor_id}/slot-holds",
    response_model=SlotHoldRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_slot_hold(
    doctor_id: UUID,
    payload: SlotHoldCreate,
    session: SessionDependency,
    user: SignedInUser,
) -> SlotHoldRead:
    hold = await LiveClinicService(
        session, max_days_ahead=get_settings().max_days_ahead
    ).hold_slot(
        doctor_id,
        payload.starts_at,
        holder_token=payload.holder_token,
        user_id=user.id if user else None,
    )
    return SlotHoldRead.model_validate(hold)


@router.delete("/slot-holds/{hold_id}", status_code=status.HTTP_204_NO_CONTENT)
async def release_slot_hold(
    hold_id: UUID,
    session: SessionDependency,
    user: SignedInUser,
    holder_token: Annotated[str | None, Query(max_length=64)] = None,
) -> Response:
    await LiveClinicService(session).release_hold(
        hold_id, holder_token=holder_token, user_id=user.id if user else None
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/notifications", response_model=NotificationList)
async def list_notifications(
    user: AnyAccount,
    session: SessionDependency,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> NotificationList:
    repo = NotificationRepository(session)
    items = await repo.list_for_user(user.id, limit=limit)
    unread = await repo.unread_count(user.id)
    return NotificationList(
        items=[NotificationRead.model_validate(item) for item in items],
        unread_count=unread,
    )


@router.patch("/notifications/{notification_id}/read", response_model=NotificationRead)
async def mark_notification_read(
    notification_id: UUID, user: AnyAccount, session: SessionDependency
) -> NotificationRead:
    notif = await NotificationRepository(session).mark_read(notification_id, user.id)
    if notif is None:
        raise HTTPException(status_code=404, detail="Notification was not found")
    return NotificationRead.model_validate(notif)


@router.post("/notifications/read-all", status_code=status.HTTP_204_NO_CONTENT)
async def mark_all_notifications_read(user: AnyAccount, session: SessionDependency) -> Response:
    await NotificationRepository(session).mark_all_read(user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
