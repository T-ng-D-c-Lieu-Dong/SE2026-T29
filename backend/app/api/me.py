"""The signed-in account's own details: a patient's profile, and any account's password."""

from __future__ import annotations

from fastapi import APIRouter, Request, Response, status

from app.api.auth import me_read
from app.api.deps import AnyAccount, PatientAccount, SessionDependency, account_service
from app.schemas.auth import MeRead, PasswordChange, ProfileUpdate
from app.security import SESSION_COOKIE_NAME

router = APIRouter(prefix="/api/me", tags=["me"])


@router.patch("/profile", response_model=MeRead)
async def update_profile(
    payload: ProfileUpdate, user: PatientAccount, session: SessionDependency
) -> MeRead:
    """Change the signed-in patient's name, phone, date of birth or gender."""
    await account_service(session).update_profile(user, payload.model_dump(exclude_unset=True))
    return await me_read(session, user)


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    payload: PasswordChange, request: Request, user: AnyAccount, session: SessionDependency
) -> Response:
    """Change the account's password, given the current one. Signs out the account's other
    sessions; this one stays. A wrong current password is a 400 with the code wrong_password."""
    # Signed in, so the cookie is there.
    token = request.cookies[SESSION_COOKIE_NAME]
    await account_service(session).change_password(
        user, token, payload.current_password, payload.new_password
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
