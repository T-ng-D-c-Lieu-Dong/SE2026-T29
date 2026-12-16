"""Administration: the clinic's rooms. Doctors are given one of the open rooms; a room that
has doctors can be closed but not deleted."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Response, status

from app.api.deps import AdminAccount, SessionDependency, clinic_service
from app.repositories import RoomSummary
from app.schemas.clinic import RoomCreate, RoomRead, RoomUpdate, SpecialtyBrief

router = APIRouter(prefix="/api/admin/rooms", tags=["admin"])


def room_read(summary: RoomSummary) -> RoomRead:
    room, specialty = summary.room, summary.specialty
    return RoomRead(
        id=room.id,
        code=room.code,
        name=room.name,
        floor=room.floor,
        specialty=SpecialtyBrief(id=specialty.id, name=specialty.name) if specialty else None,
        is_active=room.is_active,
        doctors=summary.doctors,
    )


@router.get("", response_model=list[RoomRead])
async def list_rooms(_: AdminAccount, session: SessionDependency) -> list[RoomRead]:
    """Every room, closed ones too, by floor and code, with how many doctors are in each."""
    return [room_read(summary) for summary in await clinic_service(session).rooms()]


@router.post("", response_model=RoomRead, status_code=status.HTTP_201_CREATED)
async def create_room(payload: RoomCreate, _: AdminAccount, session: SessionDependency) -> RoomRead:
    """Add a room; a code another room has is 409 ``room_taken``."""
    summary = await clinic_service(session).add_room(
        code=payload.code,
        name=payload.name,
        floor=payload.floor,
        specialty_id=payload.specialty_id,
    )
    return room_read(summary)


@router.patch("/{room_id}", response_model=RoomRead)
async def update_room(
    room_id: UUID, payload: RoomUpdate, _: AdminAccount, session: SessionDependency
) -> RoomRead:
    """Change a room, or close (is_active false) and reopen it. Its doctors stay in it."""
    summary = await clinic_service(session).update_room(
        room_id, payload.model_dump(exclude_unset=True)
    )
    return room_read(summary)


@router.delete("/{room_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_room(room_id: UUID, _: AdminAccount, session: SessionDependency) -> Response:
    """Delete a room no doctor is in; one with doctors is 409 ``room_in_use``, close it."""
    await clinic_service(session).delete_room(room_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
