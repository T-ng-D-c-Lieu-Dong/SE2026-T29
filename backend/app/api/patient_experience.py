"""Patient family profiles, guest visit lookup, and slot waitlist endpoints."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Response, status

from app.api.deps import PatientAccount, SessionDependency
from app.config import get_settings
from app.schemas.patient_experience import (
    FamilyMemberCreate,
    FamilyMemberRead,
    FamilyMemberUpdate,
    PublicVisitLookupRead,
    PublicVisitLookupRequest,
    WaitlistCreate,
    WaitlistRead,
)
from app.services.family_lookup_waitlist import (
    FamilyProfileService,
    PublicLookupService,
    WaitlistService,
)

router = APIRouter(prefix="/api", tags=["patient-experience"])


@router.get("/family-members", response_model=list[FamilyMemberRead])
async def list_family_members(
    user: PatientAccount, session: SessionDependency
) -> list[FamilyMemberRead]:
    return await FamilyProfileService(session).list_members(user.id)


@router.post(
    "/family-members",
    response_model=FamilyMemberRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_family_member(
    payload: FamilyMemberCreate,
    user: PatientAccount,
    session: SessionDependency,
) -> FamilyMemberRead:
    return await FamilyProfileService(session).create_member(user.id, payload)


@router.patch("/family-members/{member_id}", response_model=FamilyMemberRead)
async def update_family_member(
    member_id: UUID,
    payload: FamilyMemberUpdate,
    user: PatientAccount,
    session: SessionDependency,
) -> FamilyMemberRead:
    return await FamilyProfileService(session).update_member(user.id, member_id, payload)


@router.delete("/family-members/{member_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_family_member(
    member_id: UUID,
    user: PatientAccount,
    session: SessionDependency,
) -> Response:
    await FamilyProfileService(session).delete_member(user.id, member_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/public/visits/lookup", response_model=PublicVisitLookupRead)
async def public_visit_lookup(
    payload: PublicVisitLookupRequest, session: SessionDependency
) -> PublicVisitLookupRead:
    """Look up a visit ticket and live queue status using booking code + phone without sign-in."""
    return await PublicLookupService(session).lookup(payload)


@router.get("/waitlist", response_model=list[WaitlistRead])
async def list_waitlist(
    user: PatientAccount, session: SessionDependency
) -> list[WaitlistRead]:
    return await WaitlistService(session).list_for_user(user.id)


@router.post("/waitlist", response_model=WaitlistRead, status_code=status.HTTP_201_CREATED)
async def join_waitlist(
    payload: WaitlistCreate, user: PatientAccount, session: SessionDependency
) -> WaitlistRead:
    return await WaitlistService(
        session, max_days_ahead=get_settings().max_days_ahead
    ).join(user.id, payload)


@router.delete("/waitlist/{waitlist_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_waitlist(
    waitlist_id: UUID, user: PatientAccount, session: SessionDependency
) -> Response:
    await WaitlistService(session).cancel(user.id, waitlist_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
