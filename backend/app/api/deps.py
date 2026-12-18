"""The signed-in account behind the session cookie, role checks and service factories."""

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import get_session
from app.models import User, UserRole
from app.repositories import AccountRepository, AppointmentRepository, ClinicRepository
from app.repositories.pharmacy import PharmacyRepository
from app.repositories.prescriptions import PrescriptionRepository
from app.security import SESSION_COOKIE_NAME
from app.services import AccountService, ClinicService
from app.services.pharmacy import PharmacyService
from app.services.prescriptions import PrescriptionService
from app.telemetry import TelemetryRuntime

SessionDependency = Annotated[AsyncSession, Depends(get_session)]


def account_service(session: AsyncSession) -> AccountService:
    settings = get_settings()
    return AccountService(
        AccountRepository(session),
        ClinicRepository(session),
        session_ttl=timedelta(hours=settings.session_ttl_hours),
    )


def clinic_service(
    session: AsyncSession, telemetry: TelemetryRuntime | None = None
) -> ClinicService:
    settings = get_settings()
    return ClinicService(
        ClinicRepository(session),
        AppointmentRepository(session),
        max_days_ahead=settings.max_days_ahead,
        check_in_opens=timedelta(minutes=settings.check_in_opens_minutes),
        late_arrival=timedelta(minutes=settings.late_arrival_minutes),
        telemetry=telemetry,
    )


def pharmacy_service(session: AsyncSession) -> PharmacyService:
    return PharmacyService(PharmacyRepository(session))


def prescription_service(session: AsyncSession) -> PrescriptionService:
    return PrescriptionService(PrescriptionRepository(session))


async def signed_in_user(request: Request, session: SessionDependency) -> User | None:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        return None
    return await account_service(session).user_for_token(token)


SignedInUser = Annotated[User | None, Depends(signed_in_user)]


def require_user(user: SignedInUser) -> User:
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in required")
    return user


def require_roles(*roles: UserRole) -> Callable[[User], User]:
    allowed = frozenset(roles)

    def dependency(user: Annotated[User, Depends(require_user)]) -> User:
        if user.role not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail="Your account cannot do this"
            )
        return user

    return dependency


AnyAccount = Annotated[User, Depends(require_user)]
PatientAccount = Annotated[User, Depends(require_roles(UserRole.PATIENT))]
StaffAccount = Annotated[
    User, Depends(require_roles(UserRole.RECEPTIONIST, UserRole.DOCTOR, UserRole.ADMIN))
]
ReceptionOrAdmin = Annotated[
    User, Depends(require_roles(UserRole.RECEPTIONIST, UserRole.ADMIN))
]
DoctorAccount = Annotated[User, Depends(require_roles(UserRole.DOCTOR, UserRole.ADMIN))]
AdminAccount = Annotated[User, Depends(require_roles(UserRole.ADMIN))]
