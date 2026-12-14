from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import EmailAlreadyRegistered
from app.models import STAFF_ROLES, Doctor, Patient, User, UserSession

EMAIL_CONSTRAINT = "uq_users_email"


class AccountRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_user(self, user_id: UUID) -> User | None:
        return await self.session.get(User, user_id)

    async def get_user_by_email(self, email: str) -> User | None:
        return await self.session.scalar(select(User).where(User.email == email))

    async def delete_user(self, user: User) -> None:
        """Delete the account; its sessions and patient record go with it (ON DELETE CASCADE)."""
        await self.session.delete(user)
        await self.session.flush()

    async def add_user(self, user: User) -> User:
        self.session.add(user)
        try:
            await self.session.flush()
        except IntegrityError as exc:
            await self.session.rollback()
            # Two sign-ups with one address at once: the second one loses here.
            if EMAIL_CONSTRAINT in str(exc.orig):
                raise EmailAlreadyRegistered("An account already uses this email") from exc
            raise
        return user

    async def add_patient(self, patient: Patient) -> Patient:
        self.session.add(patient)
        await self.session.flush()
        return patient

    async def get_patient_for_user(self, user_id: UUID) -> Patient | None:
        return await self.session.scalar(select(Patient).where(Patient.user_id == user_id))

    async def add_session(self, user_session: UserSession) -> None:
        self.session.add(user_session)
        await self.session.flush()

    async def get_user_for_session(self, token_hash: str, now: datetime) -> User | None:
        return await self.session.scalar(
            select(User)
            .join(UserSession, UserSession.user_id == User.id)
            .where(
                UserSession.token_hash == token_hash,
                UserSession.expires_at > now,
                User.is_active.is_(True),
            )
        )

    async def delete_session(self, token_hash: str) -> None:
        await self.session.execute(delete(UserSession).where(UserSession.token_hash == token_hash))

    async def delete_expired_sessions(self, user_id: UUID, now: datetime) -> None:
        await self.session.execute(
            delete(UserSession).where(UserSession.user_id == user_id, UserSession.expires_at <= now)
        )

    async def delete_sessions_for_user(self, user_id: UUID) -> None:
        await self.session.execute(delete(UserSession).where(UserSession.user_id == user_id))

    async def list_staff(self) -> list[tuple[User, Doctor | None]]:
        rows = await self.session.execute(
            select(User, Doctor)
            .outerjoin(Doctor, Doctor.user_id == User.id)
            .where(User.role.in_([role.value for role in STAFF_ROLES]))
            .order_by(User.role, User.full_name)
        )
        return [(row[0], row[1]) for row in rows]

    async def flush(self) -> None:
        await self.session.flush()

    async def commit(self) -> None:
        await self.session.commit()
