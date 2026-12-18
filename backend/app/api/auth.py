from __future__ import annotations

from fastapi import APIRouter, Request, Response, status

from app.api.deps import AnyAccount, SessionDependency, account_service
from app.config import get_settings
from app.models import User, UserRole
from app.repositories import AccountRepository, ClinicRepository
from app.schemas.auth import (
    AccountDoctor,
    ChangePasswordRequest,
    LoginRequest,
    MeRead,
    PatientRead,
    ProfileUpdate,
    RegisterRequest,
)
from app.security import SESSION_COOKIE_NAME
from app.services import SessionGrant

router = APIRouter(prefix="/api/auth", tags=["auth"])
# Only API calls need the session; static files and the page itself never carry it.
COOKIE_PATH = "/api"


def _set_session_cookie(response: Response, grant: SessionGrant) -> None:
    settings = get_settings()
    response.set_cookie(
        SESSION_COOKIE_NAME,
        grant.token,
        max_age=settings.session_ttl_hours * 3600,
        path=COOKIE_PATH,
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite="lax",
    )


def _clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        SESSION_COOKIE_NAME,
        path=COOKIE_PATH,
        secure=get_settings().session_cookie_secure,
        httponly=True,
        samesite="lax",
    )


async def me_read(session: SessionDependency, user: User) -> MeRead:
    patient = None
    doctor = None
    if user.role == UserRole.PATIENT:
        record = await AccountRepository(session).get_patient_for_user(user.id)
        patient = PatientRead.model_validate(record) if record is not None else None
    elif user.role == UserRole.DOCTOR:
        clinic = ClinicRepository(session)
        linked = await clinic.get_doctor_for_user(user.id)
        found = await clinic.get_doctor(linked.id) if linked is not None else None
        if found is not None:
            doctor = AccountDoctor(
                id=found[0].id,
                full_name=found[0].full_name,
                specialty_name=found[1].name,
                title=found[0].title,
                room=found[0].room,
            )
    return MeRead(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
        patient=patient,
        doctor=doctor,
    )


@router.post("/register", response_model=MeRead, status_code=status.HTTP_201_CREATED)
async def register(
    payload: RegisterRequest, session: SessionDependency, response: Response
) -> MeRead:
    """Create a patient account and sign in. Staff accounts are created by an administrator."""
    service = account_service(session)
    user = await service.register_patient(**payload.model_dump())
    grant = await service.open_session(user)
    _set_session_cookie(response, grant)
    return await me_read(session, user)


@router.post("/login", response_model=MeRead)
async def login(
    payload: LoginRequest, request: Request, session: SessionDependency, response: Response
) -> MeRead:
    service = account_service(session)
    user = await service.authenticate(payload.email, payload.password)
    previous = request.cookies.get(SESSION_COOKIE_NAME)
    if previous:
        await service.close_session(previous)
    grant = await service.open_session(user)
    _set_session_cookie(response, grant)
    return await me_read(session, user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(request: Request, session: SessionDependency) -> Response:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if token:
        await account_service(session).close_session(token)
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    _clear_session_cookie(response)
    return response


@router.get("/me", response_model=MeRead)
async def me(user: AnyAccount, session: SessionDependency) -> MeRead:
    return await me_read(session, user)


@router.patch("/me", response_model=MeRead)
async def update_me(payload: ProfileUpdate, user: AnyAccount, session: SessionDependency) -> MeRead:
    updated = await account_service(session).update_profile(
        user,
        full_name=payload.full_name,
        phone=payload.phone,
        date_of_birth=payload.date_of_birth,
        gender=payload.gender,
    )
    return await me_read(session, updated)


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    payload: ChangePasswordRequest, user: AnyAccount, session: SessionDependency
) -> Response:
    grant = await account_service(session).change_password(
        user,
        current_password=payload.current_password,
        new_password=payload.new_password,
    )
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    _set_session_cookie(response, grant)
    return response
