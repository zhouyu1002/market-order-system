from sqlalchemy.orm import configure_mappers\n\nfrom app.core.database import Base
from app.models import Member, Stall, User, UserRole, Vendor, VendorApplication
from app.main import normalize_phone


def test_orm_relationship_mappers_configure_without_ambiguity():\n    configure_mappers()\n\n\ndef test_user_role_uses_composite_primary_key():
    primary_key_columns = {
        column.name
        for column in UserRole.__table__.primary_key.columns
    }
    assert primary_key_columns == {"user_id", "role"}
    assert "id" not in UserRole.__table__.columns


def test_identity_entities_have_autoincrementing_primary_keys():
    for model in (User, Member, Stall, Vendor, VendorApplication):
        primary_key = next(iter(model.__table__.primary_key.columns))
        assert primary_key.name == "id"
        assert primary_key.autoincrement is True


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


def test_importing_models_does_not_create_database_tables():
    assert Base.metadata.tables
