"""Administration from a shell: ``python -m app.cli <command>``.

create-staff         Create an administrator account (--role admin is the only role, and the
                     default). The password is read from BOOKING_NEW_USER_PASSWORD, or asked
                     for when that is not set. A doctor's account is made together with the
                     doctor, on the administration page; no reception accounts are made.
remove-demo-doctors  Remove the demo doctors that the seed-demo command used to add, as the
                     administration page removes a doctor: their account is deleted and their
                     booked visits are cancelled for the clinic. One who had visits stays in the
                     database for them, out of every list. Without --apply it only shows what it
                     would do and changes nothing.
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import os
import sys
from collections.abc import Sequence

from app.db import SessionFactory
from app.domain import AccountError, BookingError
from app.models import User, UserRole
from app.repositories import AccountRepository, AppointmentRepository, ClinicRepository
from app.services import AccountService, ClinicService
from app.services.clinic import DoctorRetirement, mark_overdue_appointments_no_show

PASSWORD_ENV = "BOOKING_NEW_USER_PASSWORD"
MIN_PASSWORD_LENGTH = 8

# The made-up doctors the seed-demo command used to add, without accounts:
# (specialty code, full name, title, room). Only remove-demo-doctors uses them, to find them.
LEGACY_DEMO_DOCTORS: frozenset[tuple[str, str, str, str]] = frozenset(
    {
        ("noi-tong-quat", "Nguyễn Văn An", "ThS.BS", "P.101"),
        ("noi-tong-quat", "Trần Thị Bình", "BS.CKI", "P.102"),
        ("tim-mach", "Lê Minh Châu", "PGS.TS.BS", "P.201"),
        ("tim-mach", "Phạm Quốc Dũng", "BS.CKII", "P.202"),
        ("nhi-khoa", "Hoàng Thu Hà", "BS.CKI", "P.301"),
        ("nhi-khoa", "Vũ Đức Hải", "ThS.BS", "P.302"),
        ("da-lieu", "Đặng Ngọc Lan", "BS.CKI", "P.401"),
        ("tai-mui-hong", "Bùi Thanh Long", "ThS.BS", "P.402"),
        ("tai-mui-hong", "Đỗ Mai Phương", "BS", "P.403"),
    }
)


def _read_password() -> str:
    password = os.environ.get(PASSWORD_ENV)
    if password is None:
        password = getpass.getpass("Password: ")
        if getpass.getpass("Repeat the password: ") != password:
            raise SystemExit("error: the passwords do not match")
    if len(password) < MIN_PASSWORD_LENGTH:
        raise SystemExit(f"error: the password needs at least {MIN_PASSWORD_LENGTH} characters")
    return password


async def create_admin(email: str, full_name: str, role: UserRole = UserRole.ADMIN) -> int:
    password = _read_password()
    async with SessionFactory() as session:
        service = AccountService(AccountRepository(session), ClinicRepository(session))
        try:
            user = await service.create_staff(
                email=email, password=password, full_name=full_name, role=role
            )
        except (AccountError, BookingError, ValueError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 1
    print(f"Created the {user.role} account {user.email} ({user.id})")
    return 0


def _describe(retired: DoctorRetirement, account: User | None) -> str:
    doctor = retired.doctor
    who = f"{doctor.title} {doctor.full_name} ({retired.specialty.name})"
    if retired.deleted:
        line = f"delete: {who}, who never had a visit"
    else:
        line = (
            f"remove: {who}, whose {retired.visits} visits stay on record; "
            f"{len(retired.cancelled)} booked visits cancelled for the clinic"
        )
    if account is not None:
        line += f"; account {account.email} deleted"
    return line


async def remove_demo_doctors(*, apply: bool) -> int:
    """Retire every demo doctor in one transaction, committed only with ``apply``."""
    async with SessionFactory() as session:
        clinic = ClinicRepository(session)
        appointments = AppointmentRepository(session)
        service = ClinicService(clinic, appointments)
        accounts = AccountService(AccountRepository(session), clinic)
        retired = 0
        for doctor, specialty in await clinic.list_doctors(include_inactive=True):
            identity = (specialty.code, doctor.full_name, doctor.title, doctor.room)
            if identity not in LEGACY_DEMO_DOCTORS:
                continue
            outcome = await service.retire_doctor(doctor.id)
            account = None
            if outcome.user_id is not None:
                account = await accounts.delete_account(outcome.user_id)
            print(_describe(outcome, account))
            retired += 1
        if retired == 0:
            print("nothing to do: no demo doctor is left")
            return 0
        if apply:
            await session.commit()
            print(f"done: {retired} demo doctors removed")
        else:
            await session.rollback()
            print("dry run: nothing was changed; run again with --apply to make these changes")
    return 0


async def mark_no_show_cli(*, grace_minutes: int) -> int:
    async with SessionFactory() as session:
        updated = await mark_overdue_appointments_no_show(session, grace_minutes=grace_minutes)
    print(f"Marked {updated} overdue booked appointments as no_show")
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)

    staff = commands.add_parser("create-staff", help="create an administrator or receptionist account")
    staff.add_argument("--email", required=True)
    staff.add_argument("--full-name", required=True)
    staff.add_argument(
        "--role",
        default=UserRole.ADMIN,
        type=UserRole,
        choices=[UserRole.ADMIN, UserRole.RECEPTIONIST],
    )

    remove = commands.add_parser("remove-demo-doctors", help="take out the old demo doctors")
    remove.add_argument(
        "--apply", action="store_true", help="make the changes; without it nothing is changed"
    )

    noshow = commands.add_parser(
        "mark-no-show", help="mark overdue booked appointments as no_show"
    )
    noshow.add_argument("--grace-minutes", type=int, default=30)

    args = parser.parse_args(argv)
    if args.command == "create-staff":
        return asyncio.run(create_admin(args.email, args.full_name, args.role))
    if args.command == "mark-no-show":
        return asyncio.run(mark_no_show_cli(grace_minutes=args.grace_minutes))
    return asyncio.run(remove_demo_doctors(apply=args.apply))


if __name__ == "__main__":
    raise SystemExit(main())
