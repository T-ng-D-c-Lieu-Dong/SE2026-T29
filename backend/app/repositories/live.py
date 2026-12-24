from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Notification, SlotHold


class SlotHoldRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def purge_expired(self, now: datetime) -> None:
        await self.session.execute(delete(SlotHold).where(SlotHold.expires_at <= now))

    async def active_between(
        self, doctor_id: UUID, start: datetime, end: datetime, now: datetime
    ) -> list[SlotHold]:
        rows = await self.session.scalars(
            select(SlotHold)
            .where(
                SlotHold.doctor_id == doctor_id,
                SlotHold.expires_at > now,
                SlotHold.starts_at < end,
                SlotHold.ends_at > start,
            )
            .order_by(SlotHold.starts_at)
        )
        return list(rows)

    async def is_held_by_other(
        self,
        doctor_id: UUID,
        start: datetime,
        end: datetime,
        now: datetime,
        *,
        holder_token: str | None = None,
        user_id: UUID | None = None,
    ) -> bool:
        holds = await self.active_between(doctor_id, start, end, now)
        for hold in holds:
            if holder_token and hold.holder_token == holder_token:
                continue
            if user_id is not None and hold.user_id == user_id:
                continue
            return True
        return False

    async def delete_for_holder(self, holder_token: str, user_id: UUID | None = None) -> None:
        if user_id is not None:
            await self.session.execute(
                delete(SlotHold).where(
                    (SlotHold.holder_token == holder_token) | (SlotHold.user_id == user_id)
                )
            )
        else:
            await self.session.execute(
                delete(SlotHold).where(SlotHold.holder_token == holder_token)
            )

    async def delete_for_slot(self, doctor_id: UUID, start: datetime, end: datetime) -> None:
        await self.session.execute(
            delete(SlotHold).where(
                SlotHold.doctor_id == doctor_id,
                SlotHold.starts_at < end,
                SlotHold.ends_at > start,
            )
        )

    async def get(self, hold_id: UUID) -> SlotHold | None:
        return await self.session.get(SlotHold, hold_id)

    async def add(self, hold: SlotHold) -> SlotHold:
        self.session.add(hold)
        await self.session.flush()
        return hold

    async def delete(self, hold: SlotHold) -> None:
        await self.session.delete(hold)
        await self.session.flush()

    async def commit(self) -> None:
        await self.session.commit()


class NotificationRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def add(self, notification: Notification) -> Notification:
        self.session.add(notification)
        await self.session.flush()
        return notification

    async def list_for_user(self, user_id: UUID, limit: int = 30) -> list[Notification]:
        rows = await self.session.scalars(
            select(Notification)
            .where(Notification.user_id == user_id)
            .order_by(Notification.created_at.desc())
            .limit(limit)
        )
        return list(rows)

    async def unread_count(self, user_id: UUID) -> int:
        count = await self.session.scalar(
            select(func.count())
            .select_from(Notification)
            .where(Notification.user_id == user_id, Notification.is_read.is_(False))
        )
        return int(count or 0)

    async def mark_read(self, notification_id: UUID, user_id: UUID) -> Notification | None:
        notif = await self.session.scalar(
            select(Notification).where(
                Notification.id == notification_id, Notification.user_id == user_id
            )
        )
        if notif is None:
            return None
        notif.is_read = True
        await self.session.commit()
        return notif

    async def mark_all_read(self, user_id: UUID) -> None:
        await self.session.execute(
            update(Notification)
            .where(Notification.user_id == user_id, Notification.is_read.is_(False))
            .values(is_read=True)
        )
        await self.session.commit()
