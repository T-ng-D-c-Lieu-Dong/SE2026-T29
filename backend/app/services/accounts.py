from __future__ import annotations

import asyncio
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from uuid import UUID

from app.domain import EmailAlreadyRegistered, InvalidCredentials, PatientNotFound, WrongPassword
from app.models import STAFF_ROLES, Patient, User, UserRole, UserSession
from app.repositories import AccountRepository, ClinicRepository
from app.security import (
    hash_password,
    new_session_token,
    session_token_digest,
    spend_password_check,
    verify_password,
)

DEFAULT_SESSION_TTL = timedelta(hours=12)
# What a patient may change about themselves; the sign-in email is not among them.
PROFILE_FIELDS = ("full_name", "phone", "date_of_birth", "gender")


def utc_now() -> datetime:
    return datetime.now(UTC)


def normalize_email(email: str) -> str:
    return email.strip().lower()


@dataclass(frozen=True, slots=True)
class SessionGrant:
    token: str
    expires_at: datetime


class AccountService:
    def __init__(
        self,
        accounts: AccountRepository,
        clinic: ClinicRepository,
        now_provider: Callable[[], datetime] = utc_now,
        session_ttl: timedelta = DEFAULT_SESSION_TTL,
    ) -> None:
        self.accounts = accounts
        self.clinic = clinic
        self.now_provider = now_provider
        self.session_ttl = session_ttl

    async def _new_user(self, email: str, password: str, full_name: str, role: UserRole) -> User:
        email = normalize_email(email)
        if await self.accounts.get_user_by_email(email) is not None:
            raise EmailAlreadyRegistered("An account already uses this email")
        # Argon2 is CPU-bound for tens of milliseconds; keep it off the event loop.
        password_hash = await asyncio.to_thread(hash_password, password)
        return await self.accounts.add_user(
            User(email=email, password_hash=password_hash, full_name=full_name, role=role.value)
        )

    async def register_patient(
        self,
        *,
        email: str,
        password: str,
        full_name: str,
        phone: str,
        date_of_birth: date,
        gender: str,
    ) -> User:
        """Create a patient account and its patient record; the caller commits."""
        user = await self._new_user(email, password, full_name, UserRole.PATIENT)
        await self.accounts.add_patient(
            Patient(
                user_id=user.id,
                full_name=full_name,
                date_of_birth=date_of_birth,
                gender=gender,
                phone=phone,
            )
        )
        return user

    async def create_staff(
        self, *, email: str, password: str, full_name: str, role: UserRole
    ) -> User:
        """Create a reception or administrator account and commit.

        A doctor's account is made together with the doctor: see ``add_doctor_account``.
        """
        if role not in STAFF_ROLES:
            raise ValueError(f"{role} is not a staff role")
        if role == UserRole.DOCTOR:
            raise ValueError("A doctor account is created together with the doctor")
        user = await self._new_user(email, password, full_name, role)
        await self.accounts.commit()
        return user

    async def add_doctor_account(self, *, email: str, password: str, full_name: str) -> User:
        """Add the account a new doctor signs in with, without committing.

        The caller links the doctor to it and commits both together, so neither exists alone.
        """
        return await self._new_user(email, password, full_name, UserRole.DOCTOR)

    async def delete_account(self, user_id: UUID) -> User | None:
        """Delete the account and its sessions; the caller commits.

        Returns the account as it was found, or None when there is none.
        """
        user = await self.accounts.get_user(user_id)
        if user is None:
            return None
        await self.accounts.delete_sessions_for_user(user.id)
        await self.accounts.delete_user(user)
        return user

    async def set_patient_active(self, patient_id: UUID, active: bool) -> None:
        """Lock or unlock a patient's account and commit. Locking signs them out everywhere;
        their visits stay as they are."""
        found = await self.accounts.get_patient(patient_id)
        if found is None:
            raise PatientNotFound("Patient was not found")
        _, user = found
        user.is_active = active
        if not active:
            await self.accounts.delete_sessions_for_user(user.id)
        await self.accounts.commit()

    async def update_profile(self, user: User, changes: Mapping[str, object]) -> None:
        """Change a patient's own details and commit.

        The account's name follows the patient's, so the page header shows the new one. Visits
        booked before keep the name they were booked under; later ones take the new one.
        """
        patient = await self.accounts.get_patient_for_user(user.id)
        if patient is None:
            raise PatientNotFound("Patient was not found")
        for field in PROFILE_FIELDS:
            if field in changes:
                setattr(patient, field, changes[field])
        if "full_name" in changes:
            user.full_name = patient.full_name
        await self.accounts.commit()

    async def change_password(
        self, user: User, session_token: str, current_password: str, new_password: str
    ) -> None:
        """Set a new password and commit. Every other session of the account ends; this one,
        the browser that changed it, stays signed in."""
        if not await asyncio.to_thread(verify_password, user.password_hash, current_password):
            raise WrongPassword("The current password is incorrect")
        user.password_hash = await asyncio.to_thread(hash_password, new_password)
        await self.accounts.delete_other_sessions(user.id, session_token_digest(session_token))
        await self.accounts.commit()

    async def authenticate(self, email: str, password: str) -> User:
        user = await self.accounts.get_user_by_email(normalize_email(email))
        if user is None or not user.is_active:
            await asyncio.to_thread(spend_password_check, password)
            raise InvalidCredentials("Email or password is incorrect")
        if not await asyncio.to_thread(verify_password, user.password_hash, password):
            raise InvalidCredentials("Email or password is incorrect")
        return user

    async def open_session(self, user: User) -> SessionGrant:
        """Start a session for the user and commit, along with anything the caller added."""
        now = self.now_provider().astimezone(UTC)
        token = new_session_token()
        expires_at = now + self.session_ttl
        await self.accounts.delete_expired_sessions(user.id, now)
        await self.accounts.add_session(
            UserSession(
                token_hash=session_token_digest(token), user_id=user.id, expires_at=expires_at
            )
        )
        await self.accounts.commit()
        return SessionGrant(token=token, expires_at=expires_at)

    async def user_for_token(self, token: str) -> User | None:
        return await self.accounts.get_user_for_session(
            session_token_digest(token), self.now_provider().astimezone(UTC)
        )

    async def close_session(self, token: str) -> None:
        await self.accounts.delete_session(session_token_digest(token))
        await self.accounts.commit()
