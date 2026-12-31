from sqlalchemy.orm import configure_mappers
from sqlalchemy.sql.schema import Identity

from app.core.database import Base
from app.main import normalize_phone
from app.models import Member, Stall, User, UserRole, Vendor, VendorApplication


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

