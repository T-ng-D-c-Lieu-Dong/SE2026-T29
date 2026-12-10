import hashlib

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.cross_site import CrossSiteWriteGuard
from app.security import (
    hash_password,
    new_session_token,
    session_token_digest,
    spend_password_check,
    verify_password,
)


def test_passwords_are_hashed_with_argon2id_and_verified() -> None:
    hashed = hash_password("correct-horse-1")

    assert hashed.startswith("$argon2id$v=19$m=19456,t=2,p=1$")
    assert hash_password("correct-horse-1") != hashed
    assert verify_password(hashed, "correct-horse-1")
    assert not verify_password(hashed, "correct-horse-2")
    assert not verify_password("not a hash", "correct-horse-1")


def test_checking_an_unknown_account_costs_a_hash_and_says_nothing() -> None:
    assert spend_password_check("anything") is None


def test_session_tokens_are_random_and_stored_as_sha256() -> None:
    token = new_session_token()

    assert len(token) >= 43
    assert token != new_session_token()
    assert session_token_digest(token) == hashlib.sha256(token.encode()).hexdigest()


def guarded_client() -> TestClient:
    app = FastAPI()
    app.add_middleware(CrossSiteWriteGuard)

    @app.post("/write")
    def write() -> dict[str, bool]:
        return {"written": True}

    @app.get("/read")
    def read() -> dict[str, bool]:
        return {"read": True}

    return TestClient(app)


def test_writes_from_another_site_are_refused() -> None:
    client = guarded_client()

    for site in ("cross-site", "same-site", "CROSS-SITE"):
        response = client.post("/write", headers={"Sec-Fetch-Site": site})
        assert response.status_code == 403
        assert response.json()["code"] == "cross_site_request"


def test_same_origin_writes_tools_and_reads_pass() -> None:
    client = guarded_client()

    assert client.post("/write", headers={"Sec-Fetch-Site": "same-origin"}).status_code == 200
    assert client.post("/write", headers={"Sec-Fetch-Site": "none"}).status_code == 200
    # Smoke tests and k6 send no Sec-Fetch-Site at all.
    assert client.post("/write").status_code == 200
    assert client.get("/read", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 200
