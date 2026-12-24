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
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import select

from app.db import SessionFactory
from app.domain import AccountError, BookingError
from app.models import (
    Appointment,
    AppointmentStatus,
    Doctor,
    DoctorReview,
    DoctorSchedule,
    Room,
    Specialty,
    User,
    UserRole,
)
from app.ownership import account_owner_id
from app.repositories import AccountRepository, AppointmentRepository, ClinicRepository
from app.services import AccountService, ClinicService
from app.services.clinic import DoctorRetirement, mark_overdue_appointments_no_show
from app.services.scheduling import WorkingHours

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


DEMO_SPECIALTIES: tuple[tuple[str, str, str], ...] = (
    (
        "noi-tong-quat",
        "Nội tổng quát",
        "Khám sức khoẻ định kỳ, sốt, ho, mệt mỏi, tăng huyết áp, tiểu đường, rối loạn tiêu hoá",
    ),
    (
        "tim-mach",
        "Tim mạch",
        "Đau tức ngực, hồi hộp đánh trống ngực, huyết áp cao/thấp, mỡ máu, kiểm tra tim mạch",
    ),
    (
        "nhi-khoa",
        "Nhi khoa",
        "Khám trẻ em: sốt, ho, viêm hô hấp, biếng ăn, tiêu hoá, theo dõi tăng trưởng",
    ),
    (
        "da-lieu",
        "Da liễu",
        "Viêm da cơ địa, dị ứng, nổi mề đay, mụn trứng cá, nấm da, chăm sóc da liễu",
    ),
    (
        "tai-mui-hong",
        "Tai Mũi Họng",
        "Đau họng, viêm xoang, nghẹt mũi, ù tai, viêm amidan, khàn tiếng kéo dài",
    ),
    (
        "co-xuong-khop",
        "Cơ xương khớp",
        "Đau lưng, thoái hoá cột sống, đau khớp gối, tê bì chân tay, chấn thương thể thao",
    ),
)

DEMO_DOCTORS: tuple[dict[str, object], ...] = (
    {
        "email": "doctor@clinic.local",
        "specialty_code": "noi-tong-quat",
        "full_name": "Nguyễn Văn An",
        "title": "ThS.BS",
        "room_code": "P.101",
        "room_name": "Phòng Nội tổng quát 1",
        "floor": 1,
        "slot_minutes": 30,
        "consultation_fee": 250000,
        "experience_years": 12,
        "languages": "Tiếng Việt, Tiếng Anh",
        "accepts_insurance": True,
        "bio": (
            "Hơn 12 năm kinh nghiệm chẩn đoán và điều trị bệnh lý nội khoa tổng quát, "
            "tăng huyết áp, đái tháo đường, rối loạn mỡ máu và tầm soát sức khoẻ định kỳ."
        ),
        "reviews": [
            (
                5,
                ["Bác sĩ tận tâm", "Giải thích dễ hiểu", "Đúng giờ"],
                "Bác sĩ hỏi bệnh kỹ, giải thích kết quả rất rõ ràng và không phải chờ lâu.",
            ),
            (
                5,
                ["Bác sĩ tận tâm", "Phòng khám sạch sẽ"],
                "Đặt lịch trên web có mã QR vào khám rất nhanh, bác sĩ nhẹ nhàng.",
            ),
        ],
    },
    {
        "email": "chau.timmach@clinic.local",
        "specialty_code": "tim-mach",
        "full_name": "Lê Minh Châu",
        "title": "PGS.TS.BS",
        "room_code": "P.201",
        "room_name": "Phòng Tim mạch chuyên sâu",
        "floor": 2,
        "slot_minutes": 30,
        "consultation_fee": 400000,
        "experience_years": 20,
        "languages": "Tiếng Việt, Tiếng Anh",
        "accepts_insurance": True,
        "bio": (
            "Nguyên Trưởng khoa Tim mạch lâm sàng. Chuyên sâu điều trị tăng huyết áp kháng trị, "
            "rối loạn nhịp tim, bệnh mạch vành và tư vấn dự phòng đột quỵ."
        ),
        "reviews": [
            (
                5,
                ["Chuyên môn cao", "Giải thích dễ hiểu", "Bác sĩ tận tâm"],
                "Đưa mẹ mình đi khám huyết áp, bác sĩ chỉnh lại đơn thuốc rất hợp và kỹ lưỡng.",
            ),
            (
                5,
                ["Chuyên môn cao", "Đúng giờ"],
                "Khám đúng khung giờ đã chọn, không bị xếp hàng như bệnh viện lớn.",
            ),
        ],
    },
    {
        "email": "ha.nhikhoa@clinic.local",
        "specialty_code": "nhi-khoa",
        "full_name": "Hoàng Thu Hà",
        "title": "BS.CKII",
        "room_code": "P.202",
        "room_name": "Phòng Nhi khoa",
        "floor": 2,
        "slot_minutes": 20,
        "consultation_fee": 280000,
        "experience_years": 14,
        "languages": "Tiếng Việt, Tiếng Anh",
        "accepts_insurance": True,
        "bio": (
            "Bác sĩ chuyên khoa II Nhi khoa, tận tâm và thân thiện với trẻ nhỏ. "
            "Thế mạnh về hô hấp nhi, dinh dưỡng, dị ứng sữa và hạn chế lạm dụng kháng sinh."
        ),
        "reviews": [
            (
                5,
                ["Thân thiện với trẻ em", "Giải thích dễ hiểu", "Bác sĩ tận tâm"],
                "Bé nhà mình sợ đi khám mà gặp cô Hà lại rất ngoan, tư vấn chăm sóc tại nhà kỹ.",
            ),
        ],
    },
    {
        "email": "lan.dalieu@clinic.local",
        "specialty_code": "da-lieu",
        "full_name": "Đặng Ngọc Lan",
        "title": "BS.CKI",
        "room_code": "P.301",
        "room_name": "Phòng Da liễu",
        "floor": 3,
        "slot_minutes": 20,
        "consultation_fee": 260000,
        "experience_years": 9,
        "languages": "Tiếng Việt",
        "accepts_insurance": True,
        "bio": (
            "Chuyên điều trị viêm da cơ địa, mề đay, mụn trứng cá, viêm da tiếp xúc "
            "và phục hồi hàng rào bảo vệ da bằng phác đồ chuẩn y khoa."
        ),
        "reviews": [
            (
                5,
                ["Phòng khám sạch sẽ", "Giải thích dễ hiểu"],
                "Bác sĩ soi da kỹ và kê thuốc bôi rõ ràng, sau 2 tuần đỡ hẳn.",
            ),
            (
                4,
                ["Bác sĩ tận tâm", "Đúng giờ"],
                "Tư vấn nhẹ nhàng, giá khám minh bạch đúng như hiển thị lúc đặt.",
            ),
        ],
    },
    {
        "email": "long.tmh@clinic.local",
        "specialty_code": "tai-mui-hong",
        "full_name": "Bùi Thanh Long",
        "title": "ThS.BS",
        "room_code": "P.302",
        "room_name": "Phòng Tai Mũi Họng",
        "floor": 3,
        "slot_minutes": 20,
        "consultation_fee": 250000,
        "experience_years": 11,
        "languages": "Tiếng Việt, Tiếng Anh",
        "accepts_insurance": True,
        "bio": (
            "Thạc sĩ Tai Mũi Họng, chuyên nội soi chẩn đoán viêm xoang mạn tính, "
            "viêm họng hạt, viêm tai giữa và rối loạn tiền đình."
        ),
        "reviews": [
            (
                5,
                ["Đúng giờ", "Chuyên môn cao"],
                "Khám nhẹ nhàng, dặn dò cách vệ sinh mũi họng rất chi tiết.",
            ),
        ],
    },
    {
        "email": "hung.cxk@clinic.local",
        "specialty_code": "co-xuong-khop",
        "full_name": "Phạm Quốc Hưng",
        "title": "BS.CKII",
        "room_code": "P.401",
        "room_name": "Phòng Cơ xương khớp",
        "floor": 4,
        "slot_minutes": 30,
        "consultation_fee": 350000,
        "experience_years": 16,
        "languages": "Tiếng Việt, Tiếng Anh",
        "accepts_insurance": False,
        "bio": (
            "16 năm kinh nghiệm điều trị thoát vị đĩa đệm, đau thần kinh toạ, "
            "thoái hoá khớp gối, gout và phục hồi chức năng sau chấn thương thể thao."
        ),
        "reviews": [
            (
                5,
                ["Chuyên môn cao", "Giải thích dễ hiểu"],
                "Bác sĩ hướng dẫn bài tập vật lý trị liệu kèm thuốc rất hiệu quả.",
            ),
        ],
    },
)


async def seed_demo_clinic() -> int:
    """Idempotently populate realistic demo specialties, rooms, doctors, schedules, and reviews."""
    async with SessionFactory() as session:
        clinic_repo = ClinicRepository(session)
        accounts = AccountService(AccountRepository(session), clinic_repo)
        spec_by_code: dict[str, Specialty] = {}

        for code, name, description in DEMO_SPECIALTIES:
            existing = await session.scalar(select(Specialty).where(Specialty.code == code))
            if existing is None:
                existing = Specialty(code=code, name=name, description=description, is_active=True)
                session.add(existing)
                await session.flush()
            else:
                existing.name = name
                existing.description = description
                existing.is_active = True
            spec_by_code[code] = existing

        # Demo reviewer patient so sample verified reviews have realistic masked names.
        reviewer_email = "reviewer.demo@clinic.local"
        reviewer_user = await AccountRepository(session).get_user_by_email(reviewer_email)
        if reviewer_user is None:
            reviewer_user = await accounts.register_patient(
                email=reviewer_email,
                password="demo-patient-123",
                full_name="Nguyễn Minh Quân",
                date_of_birth=date(1992, 6, 15),
                gender="male",
                phone="0909888777",
            )
        reviewer_patient = await AccountRepository(session).get_patient_for_user(reviewer_user.id)

        demo_hours = [WorkingHours(weekday, 7 * 60 + 30, 11 * 60 + 30) for weekday in range(7)] + [
            WorkingHours(weekday, 13 * 60 + 30, 17 * 60 + 30) for weekday in range(6)
        ]

        created_doctors = 0
        updated_doctors = 0
        for item in DEMO_DOCTORS:
            spec = spec_by_code[str(item["specialty_code"])]
            room_code = str(item["room_code"])
            room = await session.scalar(select(Room).where(Room.code == room_code))
            if room is None:
                room = Room(
                    code=room_code,
                    name=str(item["room_name"]),
                    floor=int(item["floor"]),
                    specialty_id=spec.id,
                    is_active=True,
                )
                session.add(room)
                await session.flush()

            email = str(item["email"]).lower()
            doc_user = await AccountRepository(session).get_user_by_email(email)
            if doc_user is None:
                doc_user = await accounts.add_doctor_account(
                    email=email,
                    password="doctor12345",
                    full_name=str(item["full_name"]),
                )

            doctor = await clinic_repo.get_doctor_for_user(doc_user.id)
            if doctor is None:
                doctor = Doctor(
                    specialty_id=spec.id,
                    user_id=doc_user.id,
                    full_name=str(item["full_name"]),
                    title=str(item["title"]),
                    room=room.code,
                    room_id=room.id,
                    slot_minutes=int(item["slot_minutes"]),
                    consultation_fee=int(item["consultation_fee"]),
                    experience_years=int(item["experience_years"]),
                    bio=str(item["bio"]),
                    languages=str(item["languages"]),
                    accepts_insurance=bool(item["accepts_insurance"]),
                    is_active=True,
                )
                session.add(doctor)
                await session.flush()
                created_doctors += 1
            else:
                doctor.specialty_id = spec.id
                doctor.full_name = str(item["full_name"])
                doctor.title = str(item["title"])
                doctor.room = room.code
                doctor.room_id = room.id
                doctor.slot_minutes = int(item["slot_minutes"])
                doctor.consultation_fee = int(item["consultation_fee"])
                doctor.experience_years = int(item["experience_years"])
                doctor.bio = str(item["bio"])
                doctor.languages = str(item["languages"])
                doctor.accepts_insurance = bool(item["accepts_insurance"])
                doctor.is_active = True
                doctor.removed_at = None
                updated_doctors += 1

            # Ensure doctor has working hours across the week for live demo slots.
            existing_hours = await session.scalars(
                select(DoctorSchedule).where(DoctorSchedule.doctor_id == doctor.id)
            )
            if not list(existing_hours):
                await clinic_repo.replace_working_hours(
                    doctor.id,
                    [
                        DoctorSchedule(
                            doctor_id=doctor.id,
                            weekday=h.weekday,
                            start_minute=h.start_minute,
                            end_minute=h.end_minute,
                        )
                        for h in demo_hours
                    ],
                )

            # Seed sample verified reviews only if doctor has none yet.
            existing_review = await session.scalar(
                select(DoctorReview.id).where(DoctorReview.doctor_id == doctor.id).limit(1)
            )
            if existing_review is None and reviewer_patient is not None:
                raw_reviews = item["reviews"]
                assert isinstance(raw_reviews, list)
                base_past = datetime.now(UTC) - timedelta(days=5)
                for idx, (rating, tags, comment) in enumerate(raw_reviews):
                    past_start = base_past - timedelta(days=idx * 2, hours=idx + 1)
                    past_end = past_start + timedelta(minutes=doctor.slot_minutes)
                    appt = Appointment(
                        customer_name=reviewer_patient.full_name,
                        owner_id=account_owner_id(reviewer_user.id),
                        owner_access_enabled=True,
                        doctor_id=doctor.id,
                        patient_id=reviewer_patient.id,
                        starts_at=past_start,
                        ends_at=past_end,
                        reason="Khám chuyên khoa định kỳ",
                        booking_code=f"DM{str(doctor.id).replace('-', '').upper()[:4]}{idx:02d}",
                        status=AppointmentStatus.COMPLETED.value,
                        completed_at=past_end,
                    )
                    session.add(appt)
                    await session.flush()
                    session.add(
                        DoctorReview(
                            appointment_id=appt.id,
                            doctor_id=doctor.id,
                            patient_id=reviewer_patient.id,
                            rating=rating,
                            tags=tags,
                            comment=comment,
                        )
                    )

        await session.commit()
    print(
        f"Demo clinic seeded: {len(DEMO_SPECIALTIES)} specialties, "
        f"{created_doctors} doctors created, {updated_doctors} doctors updated."
    )
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)

    staff = commands.add_parser(
        "create-staff", help="create an administrator or receptionist account"
    )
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

    noshow = commands.add_parser("mark-no-show", help="mark overdue booked appointments as no_show")
    noshow.add_argument("--grace-minutes", type=int, default=30)

    commands.add_parser(
        "seed-clinic",
        help="idempotently seed realistic specialties, doctors, schedules and reviews",
    )

    args = parser.parse_args(argv)
    if args.command == "create-staff":
        if args.role == UserRole.ADMIN:
            return asyncio.run(create_admin(args.email, args.full_name))
        return asyncio.run(create_admin(args.email, args.full_name, args.role))
    if args.command == "mark-no-show":
        return asyncio.run(mark_no_show_cli(grace_minutes=args.grace_minutes))
    if args.command == "seed-clinic":
        return asyncio.run(seed_demo_clinic())
    return asyncio.run(remove_demo_doctors(apply=args.apply))


if __name__ == "__main__":
    raise SystemExit(main())
