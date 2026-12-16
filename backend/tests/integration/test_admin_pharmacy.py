"""The clinic's pharmacy, on PostgreSQL: medicines, receiving and counting stock, and the
history of every movement.

Other tests add medicines to the same database, so each test uses names of its own.
"""

from __future__ import annotations

from uuid import uuid4

import pytest
from clinic_support import add_staff, sign_in

from app.models import UserRole

pytestmark = pytest.mark.integration


async def admin_client(make_client, factory):
    return await sign_in(make_client(), (await add_staff(factory, UserRole.ADMIN)).email)


def name(prefix: str = "Paracetamol") -> str:
    return f"{prefix} {uuid4().hex[:6]}"


async def new_medicine(admin, **fields) -> dict:
    payload = {"name": name(), "strength": "500 mg", "unit": "viên", "price": 1500} | fields
    response = await admin.post("/api/admin/medicines", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


async def test_medicines_are_added_with_no_stock_and_a_strength_counts_once(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    drug = name("Amoxicillin")

    created = await new_medicine(
        admin, name=f"  {drug} ", strength=" 250 mg ", unit="viên", price=2000
    )
    await new_medicine(admin, name=drug, strength="500 mg")

    assert created["name"] == drug and created["strength"] == "250 mg"
    assert created["stock"] == 0 and created["low_stock_at"] == 10
    # Out of stock is running low too.
    assert created["is_low"] is True and created["is_active"] is True
    listed = [
        (item["name"], item["strength"])
        for item in (await admin.get("/api/admin/medicines")).json()
    ]
    assert listed.index((drug, "250 mg")) < listed.index((drug, "500 mg"))

    taken = await admin.post(
        "/api/admin/medicines",
        json={"name": drug, "strength": "250 mg", "unit": "viên", "price": 1},
    )
    assert taken.status_code == 409 and taken.json()["code"] == "medicine_taken"
    plain = name("Oresol")
    await new_medicine(admin, name=plain, strength=None, unit="gói")
    again = await admin.post(
        "/api/admin/medicines", json={"name": plain, "unit": "gói", "price": 1}
    )
    assert again.status_code == 409
    for bad in (
        {"name": " ", "unit": "viên", "price": 1},
        {"name": name(), "unit": "viên", "price": -1},
        {"name": name(), "unit": "", "price": 1},
    ):
        assert (await admin.post("/api/admin/medicines", json=bad)).status_code == 422


async def test_receiving_and_counting_move_the_stock_and_say_who_and_why(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    medicine = await new_medicine(admin, low_stock_at=20)
    url = f"/api/admin/medicines/{medicine['id']}"

    received = await admin.post(f"{url}/import", json={"quantity": 50, "note": " Phiếu 01 "})
    assert received.status_code == 200, received.text
    assert received.json()["stock"] == 50 and received.json()["is_low"] is False

    counted = await admin.post(f"{url}/count", json={"stock": 18, "note": "Vỡ 32 viên"})
    assert counted.json()["stock"] == 18 and counted.json()["is_low"] is True
    # A count that agrees with the books records nothing.
    same = await admin.post(f"{url}/count", json={"stock": 18, "note": "Kiểm cuối ngày"})
    assert same.status_code == 200 and same.json()["stock"] == 18

    history = await admin.get("/api/admin/stock-movements", params={"medicine_id": medicine["id"]})
    body = history.json()
    assert body["total"] == 2
    adjusted, imported = body["items"]
    assert adjusted["kind"] == "adjust" and adjusted["quantity"] == -32
    assert adjusted["stock_after"] == 18 and adjusted["note"] == "Vỡ 32 viên"
    assert imported["kind"] == "import" and imported["quantity"] == 50
    assert imported["stock_after"] == 50 and imported["note"] == "Phiếu 01"
    assert imported["actor_name"] == "Admin Test"
    assert imported["medicine"]["name"] == medicine["name"]

    only_imports = await admin.get(
        "/api/admin/stock-movements", params={"medicine_id": medicine["id"], "kind": "import"}
    )
    assert only_imports.json()["total"] == 1
    for bad in ({"quantity": 0}, {"quantity": -5}):
        assert (await admin.post(f"{url}/import", json=bad)).status_code == 422
    assert (await admin.post(f"{url}/count", json={"stock": -1, "note": "x"})).status_code == 422
    assert (await admin.post(f"{url}/count", json={"stock": 5, "note": " "})).status_code == 422
    missing = await admin.post(f"/api/admin/medicines/{uuid4()}/import", json={"quantity": 1})
    assert missing.status_code == 404


async def test_a_medicine_is_changed_or_no_longer_kept_but_its_stock_only_moves(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    medicine = await new_medicine(admin)
    url = f"/api/admin/medicines/{medicine['id']}"
    await admin.post(f"{url}/import", json={"quantity": 5})

    changed = await admin.patch(url, json={"price": 1800, "low_stock_at": 2, "stock": 999})
    assert changed.status_code == 200
    assert changed.json()["price"] == 1800 and changed.json()["stock"] == 5
    assert changed.json()["is_low"] is False

    stopped = await admin.patch(url, json={"is_active": False})
    assert stopped.json()["is_active"] is False
    for null in ({"name": None}, {"price": None}, {"is_active": None}):
        assert (await admin.patch(url, json=null)).status_code == 422
    cleared = await admin.patch(url, json={"strength": None})
    assert cleared.json()["strength"] is None
    missing = await admin.patch(f"/api/admin/medicines/{uuid4()}", json={"price": 1})
    assert missing.status_code == 404


async def test_the_history_pages_newest_first(make_client, test_session_factory) -> None:
    admin = await admin_client(make_client, test_session_factory)
    medicine = await new_medicine(admin)
    url = f"/api/admin/medicines/{medicine['id']}"
    for quantity in (1, 2, 3):
        await admin.post(f"{url}/import", json={"quantity": quantity})

    page = await admin.get(
        "/api/admin/stock-movements",
        params={"medicine_id": medicine["id"], "limit": 2, "offset": 1},
    )
    assert page.json()["total"] == 3
    assert [item["quantity"] for item in page.json()["items"]] == [2, 1]
    assert (
        await admin.get("/api/admin/stock-movements", params={"kind": "stolen"})
    ).status_code == 422


async def test_the_pharmacy_is_for_administrators_only(make_client, test_session_factory) -> None:
    reception = await sign_in(
        make_client(), (await add_staff(test_session_factory, UserRole.RECEPTIONIST)).email
    )
    assert (await reception.get("/api/admin/medicines")).status_code == 403
    assert (await reception.get("/api/admin/stock-movements")).status_code == 403
    assert (
        await reception.post(
            "/api/admin/medicines", json={"name": name(), "unit": "viên", "price": 1}
        )
    ).status_code == 403
    assert (await make_client().get("/api/admin/medicines")).status_code == 401
