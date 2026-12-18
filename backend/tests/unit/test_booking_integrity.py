"""Unit tests for booking integrity checker (TASK-007 / C136)."""

import urllib.error
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import MagicMock, patch

from scripts.booking_integrity import (
    BookingRecord,
    IntegritySnapshot,
    create_snapshot,
    fetch_bookings,
    fetch_visits,
    has_valid_clinic_status,
    verify_integrity,
)

T0 = datetime(2026, 11, 2, 12, 0, 0, tzinfo=UTC)


def test_booking_record_matching():
    r1 = BookingRecord(
        id="1", customer_name="Alice", starts_at="2026-11-03T10:00:00", status="CONFIRMED"
    )
    r2 = BookingRecord(
        id="1", customer_name="Alice", starts_at="2026-11-03T10:00:00", status="CONFIRMED"
    )
    r3 = BookingRecord(
        id="1", customer_name="Alice", starts_at="2026-11-03T10:00:00", status="CANCELLED"
    )

    assert r1.matches(r2) is True
    assert r1.matches(r3) is False


def test_integrity_snapshot_persistence(tmp_path):
    target = tmp_path / "snapshot.json"
    snapshot = IntegritySnapshot(
        captured_at=T0.isoformat(),
        base_url="http://localhost:8000",
        count=2,
        bookings={
            "b-1": {
                "id": "b-1",
                "customer_name": "Bob",
                "starts_at": "2026-11-03T09:00:00",
                "status": "CONFIRMED",
            },
            "b-2": {
                "id": "b-2",
                "customer_name": "Carol",
                "starts_at": "2026-11-03T10:00:00",
                "status": "CONFIRMED",
            },
        },
    )
    snapshot.save(target)
    assert target.is_file()

    loaded = IntegritySnapshot.load(target)
    assert loaded.count == 2
    assert "b-1" in loaded.bookings
    assert loaded.bookings["b-1"]["customer_name"] == "Bob"


def test_verify_integrity_all_intact():
    baseline = IntegritySnapshot(
        captured_at=T0.isoformat(),
        base_url="http://localhost:8000",
        count=2,
        bookings={
            "b-1": {
                "id": "b-1",
                "customer_name": "Bob",
                "starts_at": "2026-11-03T09:00:00",
                "status": "CONFIRMED",
            },
            "b-2": {
                "id": "b-2",
                "customer_name": "Carol",
                "starts_at": "2026-11-03T10:00:00",
                "status": "CONFIRMED",
            },
        },
    )
    current = [
        BookingRecord(
            id="b-1", customer_name="Bob", starts_at="2026-11-03T09:00:00", status="CONFIRMED"
        ),
        BookingRecord(
            id="b-2", customer_name="Carol", starts_at="2026-11-03T10:00:00", status="CONFIRMED"
        ),
        BookingRecord(
            id="b-3", customer_name="New Guy", starts_at="2026-11-03T11:00:00", status="CONFIRMED"
        ),
    ]
    report = verify_integrity(baseline, current, now=T0)
    assert report.is_valid is True
    assert report.baseline_count == 2
    assert report.current_count == 3
    assert report.intact_count == 2
    assert len(report.missing_ids) == 0
    assert len(report.corrupted_ids) == 0
    assert report.new_ids == ["b-3"]


def test_verify_integrity_missing_booking():
    baseline = IntegritySnapshot(
        captured_at=T0.isoformat(),
        base_url="http://localhost:8000",
        count=2,
        bookings={
            "b-1": {
                "id": "b-1",
                "customer_name": "Bob",
                "starts_at": "2026-11-03T09:00:00",
                "status": "CONFIRMED",
            },
            "b-2": {
                "id": "b-2",
                "customer_name": "Carol",
                "starts_at": "2026-11-03T10:00:00",
                "status": "CONFIRMED",
            },
        },
    )
    current = [
        BookingRecord(
            id="b-1", customer_name="Bob", starts_at="2026-11-03T09:00:00", status="CONFIRMED"
        ),
    ]
    report = verify_integrity(baseline, current, now=T0)
    assert report.is_valid is False
    assert report.intact_count == 1
    assert report.missing_ids == ["b-2"]


def test_verify_integrity_corrupted_booking():
    baseline = IntegritySnapshot(
        captured_at=T0.isoformat(),
        base_url="http://localhost:8000",
        count=1,
        bookings={
            "b-1": {
                "id": "b-1",
                "customer_name": "Bob",
                "starts_at": "2026-11-03T09:00:00",
                "status": "CONFIRMED",
            },
        },
    )
    current = [
        BookingRecord(
            id="b-1", customer_name="Bob", starts_at="2026-11-03T09:00:00", status="CANCELLED"
        ),
    ]
    report = verify_integrity(baseline, current, now=T0)
    assert report.is_valid is False
    assert report.intact_count == 0
    assert "b-1" in report.corrupted_ids
    assert report.corrupted_ids["b-1"]["expected"]["status"] == "CONFIRMED"
    assert report.corrupted_ids["b-1"]["actual"]["status"] == "CANCELLED"


def test_fetch_bookings_retry_on_network_glitch():
    mock_resp = MagicMock()
    mock_resp.status = 200
    mock_resp.read.return_value = (
        b'[{"id":"b-1","customer_name":"Bob","starts_at":"2026-11-03T09:00:00",'
        b'"status":"CONFIRMED"}]'
    )
    mock_resp.__enter__.return_value = mock_resp

    with patch(
        "urllib.request.urlopen",
        side_effect=[urllib.error.URLError("Connection reset"), mock_resp],
    ) as mock_urlopen:
        records = fetch_bookings("http://localhost:8000", max_retries=2, retry_delay=0.01)
        assert len(records) == 1
        assert records[0].id == "b-1"
        assert mock_urlopen.call_count == 2


def test_integrity_report_to_dict_and_empty_baseline():
    baseline = IntegritySnapshot(
        captured_at=T0.isoformat(),
        base_url="http://localhost:8000",
        count=0,
        bookings={},
    )
    current = [
        BookingRecord(
            id="b-new", customer_name="Alice", starts_at="2026-11-03T11:00:00", status="CONFIRMED"
        )
    ]
    report = verify_integrity(baseline, current, now=T0)
    data = report.to_dict()
    assert data["is_valid"] is True
    assert data["baseline_count"] == 0
    assert data["new_ids"] == ["b-new"]


def test_cli_verify_json_output_and_exit_code(tmp_path: Path, monkeypatch, capsys):
    import json

    from scripts.booking_integrity import main

    baseline_path = tmp_path / "baseline.json"
    IntegritySnapshot(
        captured_at=T0.isoformat(),
        base_url="http://localhost:8000",
        count=1,
        bookings={
            "b-1": {
                "id": "b-1",
                "customer_name": "Bob",
                "starts_at": "2026-11-03T09:00:00",
                "status": "CONFIRMED",
            }
        },
    ).save(baseline_path)

    current = [
        BookingRecord(
            id="b-1", customer_name="Bob", starts_at="2026-11-03T09:00:00", status="CONFIRMED"
        )
    ]
    monkeypatch.setattr("scripts.booking_integrity.fetch_bookings", lambda _url: current)
    monkeypatch.setattr(
        "sys.argv",
        ["booking_integrity.py", "verify", "--baseline", str(baseline_path), "--json"],
    )
    main()
    payload = json.loads(capsys.readouterr().out)
    assert payload["is_valid"] is True
    assert payload["intact_count"] == 1


def test_fetch_bookings_with_caller_id_and_clinic_fields():
    import json

    mock_resp = MagicMock()
    mock_resp.status = 200
    mock_resp.read.return_value = json.dumps(
        {
            "items": [
                {
                    "id": "b-clinic-1",
                    "customer_name": "Lan",
                    "starts_at": "2026-12-10T09:00:00Z",
                    "status": "checked_in",
                    "doctor_id": "doc-1",
                    "booking_code": "BK-001",
                    "is_deleted": False,
                }
            ]
        }
    ).encode()
    mock_resp.__enter__.return_value = mock_resp

    with patch("urllib.request.urlopen", return_value=mock_resp) as mock_open:
        records = fetch_bookings("http://localhost:8000", caller_id="probe-user-1")

    req = mock_open.call_args.args[0]
    assert req.get_header("X-user-id") == "probe-user-1"
    assert len(records) == 1
    assert records[0].doctor_id == "doc-1"
    assert records[0].booking_code == "BK-001"
    assert records[0].is_deleted is False
    assert has_valid_clinic_status(records[0]) is True


def test_verify_integrity_detects_clinic_field_corruption():
    baseline = IntegritySnapshot(
        captured_at=T0.isoformat(),
        base_url="http://localhost:8000",
        count=1,
        bookings={
            "b-1": {
                "id": "b-1",
                "customer_name": "Lan",
                "starts_at": "2026-12-10T09:00:00Z",
                "status": "checked_in",
                "doctor_id": "doc-1",
                "booking_code": "BK-001",
                "is_deleted": False,
            }
        },
    )
    drifted = [
        BookingRecord(
            id="b-1",
            customer_name="Lan",
            starts_at="2026-12-10T09:00:00Z",
            status="no_show",
            doctor_id="doc-1",
            booking_code="BK-001",
            is_deleted=False,
        )
    ]
    report = verify_integrity(baseline, drifted, now=T0)
    assert report.is_valid is False
    assert "b-1" in report.corrupted_ids
    assert has_valid_clinic_status(drifted[0]) is True


def test_fetch_visits_signs_in_and_parses_doctor_fields():
    import json

    login_resp = MagicMock()
    login_resp.status = 200
    login_resp.__enter__.return_value = login_resp

    visits_resp = MagicMock()
    visits_resp.status = 200
    visits_resp.read.return_value = json.dumps(
        {
            "items": [
                {
                    "id": "v-1",
                    "booking_code": "VN-001",
                    "starts_at": "2026-12-19T09:00:00Z",
                    "status": "booked",
                    "doctor": {"id": "doc-9", "full_name": "BS Binh"},
                }
            ],
            "total": 1,
        }
    ).encode()
    visits_resp.__enter__.return_value = visits_resp

    logout_resp = MagicMock()
    logout_resp.status = 204

    opener = MagicMock()
    opener.open.side_effect = [login_resp, visits_resp, logout_resp]

    with patch("urllib.request.build_opener", return_value=opener):
        records = fetch_visits("http://localhost:8000", "pat@example.com", "pw123")

    assert len(records) == 1
    assert records[0].id == "v-1"
    assert records[0].booking_code == "VN-001"
    assert records[0].doctor_id == "doc-9"
    assert records[0].status == "booked"


def test_create_snapshot_combines_appointments_and_visits():
    appt = BookingRecord(
        id="a-1", customer_name="A", starts_at="2026-12-19T08:00:00Z", status="booked"
    )
    visit = BookingRecord(
        id="v-1",
        customer_name="",
        starts_at="2026-12-19T09:00:00Z",
        status="booked",
        doctor_id="doc-9",
        booking_code="VN-001",
    )
    with (
        patch("scripts.booking_integrity.fetch_bookings", return_value=[appt]),
        patch("scripts.booking_integrity.fetch_visits", return_value=[visit]),
    ):
        snap = create_snapshot(
            "http://localhost:8000",
            now=T0,
            caller_id="probe-1",
            patient_email="pat@example.com",
            patient_password="pw",
        )
    assert snap.count == 2
    assert "a-1" in snap.bookings
    assert "v-1" in snap.bookings
