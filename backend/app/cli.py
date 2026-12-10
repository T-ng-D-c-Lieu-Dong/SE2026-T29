"""Administration from a shell: ``python -m app.cli <command>``.

create-staff  Create a staff account (receptionist, doctor or admin). The password is read from
              BOOKING_NEW_USER_PASSWORD, or asked for when that is not set.
seed-demo     Add demo specialties and doctors with weekly hours. Specialties that already exist
              (same code) are left alone, so running it again changes nothing.
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import os
import sys
from collections.abc import Sequence
from uuid import UUID

from app.db import SessionFactory
from app.domain import AccountError, BookingError
from app.models import UserRole
from app.repositories import AccountRepository, AppointmentRepository, ClinicRepository
from app.services import AccountService, ClinicService
from app.services.scheduling import WorkingHours

PASSWORD_ENV = "BOOKING_NEW_USER_PASSWORD"
MIN_PASSWORD_LENGTH = 8

MORNING = (7 * 60 + 30, 11 * 60 + 30)
AFTERNOON = (13 * 60 + 30, 16 * 60 + 30)
# Monday to Friday, mornings and afternoons; Saturday mornings.
DEMO_HOURS = [
    WorkingHours(weekday, start, end) for weekday in range(5) for start, end in (MORNING, AFTERNOON)
] + [WorkingHours(5, *MORNING)]

# Made-up doctors for demos and tests: (full name, title, room, slot minutes).
DEMO_CATALOG: list[tuple[str, str, str, list[tuple[str, str, str, int]]]] = [
    (
        "noi-tong-quat",
        "Nội tổng quát",
        "Khám và theo dõi các bệnh nội khoa thường gặp",
        [
            ("Nguyễn Văn An", "ThS.BS", "P.101", 15),
            ("Trần Thị Bình", "BS.CKI", "P.102", 15),
        ],
    ),
    (
        "tim-mach",
        "Tim mạch",
        "Tăng huyết áp, rối loạn nhịp tim, bệnh mạch vành",
        [
            ("Lê Minh Châu", "PGS.TS.BS", "P.201", 20),
            ("Phạm Quốc Dũng", "BS.CKII", "P.202", 20),
        ],
    ),
    (
        "nhi-khoa",
        "Nhi khoa",
        "Khám sức khoẻ và các bệnh thường gặp ở trẻ em",
        [
            ("Hoàng Thu Hà", "BS.CKI", "P.301", 15),
            ("Vũ Đức Hải", "ThS.BS", "P.302", 15),
        ],
    ),
    (
        "da-lieu",
        "Da liễu",
        "Bệnh về da, tóc và móng",
        [("Đặng Ngọc Lan", "BS.CKI", "P.401", 20)],
    ),
    (
        "tai-mui-hong",
        "Tai Mũi Họng",
        "Viêm xoang, viêm họng, nghe kém",
        [
            ("Bùi Thanh Long", "ThS.BS", "P.402", 15),
            ("Đỗ Mai Phương", "BS", "P.403", 15),
        ],
    ),
]


def _read_password() -> str:
    password = os.environ.get(PASSWORD_ENV)
    if password is None:
        password = getpass.getpass("Password: ")
        if getpass.getpass("Repeat the password: ") != password:
            raise SystemExit("error: the passwords do not match")
    if len(password) < MIN_PASSWORD_LENGTH:
        raise SystemExit(f"error: the password needs at least {MIN_PASSWORD_LENGTH} characters")
    return password


async def create_staff(email: str, full_name: str, role: UserRole, doctor_id: UUID | None) -> int:
    password = _read_password()
    async with SessionFactory() as session:
        service = AccountService(AccountRepository(session), ClinicRepository(session))
        try:
            user = await service.create_staff(
                email=email,
                password=password,
                full_name=full_name,
                role=role,
                doctor_id=doctor_id,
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
        for code, name, description, doctors in DEMO_CATALOG:
            if code in existing:
                print(f"skip: the specialty {code} already exists")
                continue
            specialty = await service.add_specialty(code=code, name=name, description=description)
            for full_name, title, room, slot_minutes in doctors:
                await service.add_doctor(
                    specialty_id=specialty.id,
                    full_name=full_name,
                    title=title,
                    room=room,
                    slot_minutes=slot_minutes,
                    hours=DEMO_HOURS,
                )
            print(f"added: {name} with {len(doctors)} doctors")
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)

    staff = commands.add_parser("create-staff", help="create a staff account")
    staff.add_argument("--email", required=True)
    staff.add_argument("--full-name", required=True)
    staff.add_argument(
        "--role",
        required=True,
        choices=[UserRole.RECEPTIONIST, UserRole.DOCTOR, UserRole.ADMIN],
    )
    staff.add_argument("--doctor-id", type=UUID, help="the doctor a doctor account signs in as")

    commands.add_parser("seed-demo", help="add demo specialties and doctors")

    args = parser.parse_args(argv)
    if args.command == "create-staff":
        return asyncio.run(
            create_staff(args.email, args.full_name, UserRole(args.role), args.doctor_id)
        )
    return asyncio.run(seed_demo())


if __name__ == "__main__":
    raise SystemExit(main())
