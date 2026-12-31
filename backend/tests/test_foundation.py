import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import configure_mappers
from sqlalchemy.sql.schema import Identity

from app.core.database import Base, SessionLocal, engine
from app.main import normalize_phone
from app.main import app
from app.models import AuthSession, LoginAttempt, Member, Stall, User, UserRole, Vendor, VendorApplication
from app.core.security import hash_password
from app.schemas import ReviewIn


@pytest.fixture(autouse=True)
def clean_account_tables():
    with engine.begin() as connection:
        connection.execute(
            text(
                "TRUNCATE auth_login_attempts, auth_sessions, vendor_applications, "
                "vendors, members, stalls, user_roles, users RESTART IDENTITY CASCADE"
            )
        )
    yield


@pytest.fixture
def client():
    return TestClient(app)


def test_orm_relationship_mappers_configure_without_ambiguity():
    configure_mappers()


def test_user_role_uses_composite_primary_key():
    primary_key_columns = {
        column.name for column in UserRole.__table__.primary_key.columns
    }
    assert primary_key_columns == {"user_id", "role"}
    assert "id" not in UserRole.__table__.columns


def test_identity_entities_have_autoincrementing_primary_keys():
    for model in (User, Member, Stall, Vendor, VendorApplication):
        primary_key = next(iter(model.__table__.primary_key.columns))
        assert primary_key.name == "id"
        assert isinstance(primary_key.identity, Identity)
        assert primary_key.identity.always is True


def test_models_match_schema_columns_for_account_and_vendor_flow():
    expected = {
        User: {"id", "phone", "password_hash", "status", "last_login_at", "created_at", "updated_at"},
        UserRole: {"user_id", "role", "assigned_by", "assigned_at"},
        Member: {"id", "user_id", "member_name", "email", "created_at", "updated_at"},
        Stall: {"id", "stall_code", "stall_name", "location_text", "is_active", "created_at"},
        VendorApplication: {"id", "user_id", "stall_id", "vendor_name", "contact_name", "contact_phone", "description", "status", "reviewed_by", "reviewed_at", "review_note", "created_at", "updated_at"},
        Vendor: {"id", "user_id", "stall_id", "vendor_code", "vendor_name", "contact_name", "contact_phone", "description", "status", "approved_at", "created_at", "updated_at"},
    }
    for model, columns in expected.items():
        assert set(model.__table__.columns.keys()) == columns


def test_phone_normalization_removes_common_separators():
    assert normalize_phone(" 0912-345-678 ") == "0912345678"


def test_models_are_registered_without_creating_tables_at_import():
    assert Base.metadata.tables


def test_account_models_preserve_schema_checks_defaults_and_foreign_key_types():
    expected_checks = {
        User: "status IN ('active','disabled','pending')",
        UserRole: "role IN ('member','vendor','admin')",
        VendorApplication: "status IN ('pending','approved','rejected')",
        Vendor: "status IN ('active','suspended')",
    }
    for model, expression in expected_checks.items():
        assert expression in {constraint.sqltext.text for constraint in model.__table__.constraints if hasattr(constraint, "sqltext")}

    assert User.__table__.c.status.server_default.arg.text == "'active'"
    assert VendorApplication.__table__.c.status.server_default.arg.text == "'pending'"
    assert Vendor.__table__.c.status.server_default.arg.text == "'active'"
    assert (
        UserRole.__table__.c.assigned_by.type._type_affinity
        is User.__table__.c.id.type._type_affinity
    )


def test_phone_has_only_the_schema_unique_constraint_without_duplicate_index():
    assert User.__table__.c.phone.unique is True
    assert not any("phone" in index.columns for index in User.__table__.indexes)


def test_auth_session_and_login_attempt_models_match_schema():
    assert set(AuthSession.__table__.columns.keys()) == {
        "token_hash", "user_id", "expires_at", "revoked_at", "created_at"
    }
    assert set(LoginAttempt.__table__.columns.keys()) == {
        "phone_hash", "failed_count", "window_started_at", "locked_until", "updated_at"
    }
    assert "failed_count > 0" in {
        constraint.sqltext.text
        for constraint in LoginAttempt.__table__.constraints
        if hasattr(constraint, "sqltext")
    }


def register_user(client: TestClient, phone: str = "0912345678") -> None:
    response = client.post(
        "/api/v1/auth/register",
        json={"phone": phone, "password": "safe-password-123", "member_name": "測試會員"},
    )
    assert response.status_code == 201


def login_user(client: TestClient, phone: str = "0912345678") -> str:
    response = client.post(
        "/api/v1/auth/login", json={"phone": phone, "password": "safe-password-123"}
    )
    assert response.status_code == 200
    return response.json()["access_token"]


def test_logout_revokes_access_token(client: TestClient):
    register_user(client)
    token = login_user(client)
    headers = {"Authorization": f"Bearer {token}"}

    assert client.get("/api/v1/auth/me", headers=headers).status_code == 200
    assert client.post("/api/v1/auth/logout", headers=headers).status_code == 204
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401


def test_login_throttles_repeated_bad_passwords_without_storing_phone(client: TestClient):
    register_user(client)
    for _ in range(5):
        response = client.post(
            "/api/v1/auth/login", json={"phone": "0912345678", "password": "wrong-password"}
        )
        assert response.status_code == 401

    assert client.post(
        "/api/v1/auth/login", json={"phone": "0912345678", "password": "safe-password-123"}
    ).status_code == 429
    with engine.connect() as connection:
        attempt = connection.execute(
            text("SELECT phone_hash, failed_count FROM auth_login_attempts")
        ).one()
    assert attempt.phone_hash != "0912345678"
    assert attempt.failed_count == 5


def test_admin_review_requires_admin_role_and_member_can_read_own_application(client: TestClient):
    register_user(client, "0912345678")
    own_token = login_user(client, "0912345678")
    assert client.get(
        "/api/v1/admin/vendor-applications",
        headers={"Authorization": f"Bearer {own_token}"},
    ).status_code == 403
    assert client.get(
        "/api/v1/vendor-applications/me",
        headers={"Authorization": f"Bearer {own_token}"},
    ).json() == []


def test_account_without_member_role_cannot_apply_for_vendor(client: TestClient):
    with SessionLocal() as db:
        user = User(phone="0999999999", password_hash=hash_password("safe-password-123"))
        db.add(user)
        db.flush()
        db.add(UserRole(user_id=user.id, role="admin"))
        db.commit()

    login = client.post(
        "/api/v1/auth/login", json={"phone": "0999999999", "password": "safe-password-123"}
    )
    assert login.status_code == 200
    application = client.post(
        "/api/v1/vendor-applications",
        headers={"Authorization": f"Bearer {login.json()['access_token']}"},
        json={
            "stall_id": 1,
            "vendor_name": "未授權攤位",
            "contact_name": "測試",
            "contact_phone": "0999999999",
        },
    )
    assert application.status_code == 403


def test_rejected_application_requires_a_review_reason():
    with pytest.raises(ValueError):
        ReviewIn(approved=False)
    assert ReviewIn(approved=False, note="資料不完整").note == "資料不完整"


def test_member_can_submit_application_and_only_read_their_own_status(client: TestClient):
    register_user(client, "0912345678")
    first_token = login_user(client, "0912345678")
    with SessionLocal() as db:
        db.add(Stall(stall_code="A-01", location_text="市場 A 區"))
        db.commit()

    response = client.post(
        "/api/v1/vendor-applications",
        headers={"Authorization": f"Bearer {first_token}"},
        json={
            "stall_id": 1,
            "vendor_name": "青菜攤",
            "contact_name": "測試聯絡人",
            "contact_phone": "0912345678",
        },
    )
    assert response.status_code == 201
    own = client.get(
        "/api/v1/vendor-applications/me",
        headers={"Authorization": f"Bearer {first_token}"},
    )
    assert [item["id"] for item in own.json()] == [response.json()["id"]]

    register_user(client, "0922222222")
    other_token = login_user(client, "0922222222")
    other = client.get(
        "/api/v1/vendor-applications/me",
        headers={"Authorization": f"Bearer {other_token}"},
    )
    assert other.status_code == 200
    assert other.json() == []


def test_approval_adds_vendor_role_and_preserves_member_role(client: TestClient):
    register_user(client)
    token = login_user(client)
    with SessionLocal() as db:
        user = db.query(User).filter_by(phone="0912345678").one()
        db.add(UserRole(user_id=user.id, role="admin", assigned_by=user.id))
        db.add(Stall(stall_code="A-01", location_text="市場 A 區"))
        db.commit()

    application = client.post(
        "/api/v1/vendor-applications",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "stall_id": 1,
            "vendor_name": "青菜攤",
            "contact_name": "測試聯絡人",
            "contact_phone": "0912345678",
        },
    ).json()
    reviewed = client.post(
        f"/api/v1/admin/vendor-applications/{application['id']}/review",
        headers={"Authorization": f"Bearer {token}"},
        json={"approved": True},
    )
    assert reviewed.status_code == 200
    assert set(client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"}).json()["roles"]) == {
        "member", "vendor", "admin"
    }
    assert client.post(
        f"/api/v1/admin/vendor-applications/{application['id']}/review",
        headers={"Authorization": f"Bearer {token}"},
        json={"approved": True},
    ).status_code == 409

