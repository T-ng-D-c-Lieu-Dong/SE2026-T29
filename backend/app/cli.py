"""Administration from a shell: ``python -m app.cli <command>``.

create-staff         Create an administrator account (--role admin is the only role, and the
                     default). The password is read from BOOKING_NEW_USER_PASSWORD, or asked
                     for when that is not set. A doctor's account is made together with the
                     doctor, on the administration page; no reception accounts are made.
seed-demo            Add the demo specialties. Specialties that already exist (same code) are
                     left alone, so running it again changes nothing. It adds no doctors.
remove-demo-doctors  Take out the demo doctors that earlier versions of seed-demo added. One who
                     never had a visit is deleted, with their account. One who had visits keeps
                     them on record but stops taking bookings: their booked visits are cancelled
                     for the clinic and their account is disabled. Without --apply it only shows
                     what it would do and changes nothing.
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
from app.services.clinic import DoctorRetirement

PASSWORD_ENV = "BOOKING_NEW_USER_PASSWORD"
MIN_PASSWORD_LENGTH = 8

# Demo specialties: (code, name, description).
DEMO_SPECIALTIES: list[tuple[str, str, str]] = [
    ("noi-tong-quat", "Nội tổng quát", "Khám và theo dõi các bệnh nội khoa thường gặp"),
    ("tim-mach", "Tim mạch", "Tăng huyết áp, rối loạn nhịp tim, bệnh mạch vành"),
    ("nhi-khoa", "Nhi khoa", "Khám sức khoẻ và các bệnh thường gặp ở trẻ em"),
    ("da-lieu", "Da liễu", "Bệnh về da, tóc và móng"),
    ("tai-mui-hong", "Tai Mũi Họng", "Viêm xoang, viêm họng, nghe kém"),
]

# The made-up doctors earlier versions of seed-demo added, without accounts:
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


async def create_admin(email: str, full_name: str) -> int:
    password = _read_password()
    async with SessionFactory() as session:
        service = AccountService(AccountRepository(session), ClinicRepository(session))
        try:
            user = await service.create_staff(
                email=email, password=password, full_name=full_name, role=UserRole.ADMIN
            )
        except (AccountError, BookingError, ValueError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 1
    print(f"Created the {user.role} account {user.email} ({user.id})")
    return 0


async def seed_demo() -> int:
    async with SessionFactory() as session:
        clinic = ClinicRepository(session)
        service = ClinicService(clinic, AppointmentRepository(session))
        existing = {specialty.code for specialty in await clinic.list_specialties(True)}
        for code, name, description in DEMO_SPECIALTIES:
            if code in existing:
                print(f"skip: the specialty {code} already exists")
                continue
            await service.add_specialty(code=code, name=name, description=description)
            print(f"added: {name}")
    return 0


def _describe(retired: DoctorRetirement, account: User | None) -> str:
    doctor = retired.doctor
    who = f"{doctor.title} {doctor.full_name} ({retired.specialty.name})"
    if retired.deleted:
        line = f"delete: {who}, who never had a visit"
    else:
        line = (
            f"stop bookings: {who}, who keeps {retired.visits} visits on record; "
            f"{len(retired.cancelled)} booked visits cancelled for the clinic"
        )
    if account is not None:
        line += f"; account {account.email} {'deleted' if retired.deleted else 'disabled'}"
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
            if not doctor.is_active and await appointments.count_for_doctor(doctor.id) > 0:
                print(f"skip: {doctor.title} {doctor.full_name} already stopped taking bookings")
                continue
            outcome = await service.retire_doctor(doctor.id)
            account = None
            if outcome.user_id is not None:
                account = await accounts.retire_account(outcome.user_id, delete=outcome.deleted)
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


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)

    staff = commands.add_parser("create-staff", help="create an administrator account")
    staff.add_argument("--email", required=True)
    staff.add_argument("--full-name", required=True)
    # Kept so existing scripts (CI, runbooks) that pass --role admin go on working.
    staff.add_argument("--role", default=UserRole.ADMIN, choices=[UserRole.ADMIN])

    commands.add_parser("seed-demo", help="add the demo specialties")

    remove = commands.add_parser("remove-demo-doctors", help="take out the old demo doctors")
    remove.add_argument(
        "--apply", action="store_true", help="make the changes; without it nothing is changed"
    )

    args = parser.parse_args(argv)
    if args.command == "create-staff":
        return asyncio.run(create_admin(args.email, args.full_name))
    if args.command == "remove-demo-doctors":
        return asyncio.run(remove_demo_doctors(apply=args.apply))
    return asyncio.run(seed_demo())


if __name__ == "__main__":
    raise SystemExit(main())
