"""Create the initial market-order schema or baseline an initialized database."""

from pathlib import Path

from alembic import op
from sqlalchemy import inspect


revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None

SCHEMA_TABLES = {
    "users",
    "user_roles",
    "members",
    "stalls",
    "vendor_applications",
    "vendors",
    "categories",
    "products",
    "product_images",
    "carts",
    "cart_items",
    "orders",
    "vendor_orders",
    "order_items",
    "order_pickup_tokens",
    "pickup_records",
    "order_logs",
    "audit_logs",
}


def upgrade() -> None:
    connection = op.get_bind()
    existing_tables = set(inspect(connection).get_table_names())
    if SCHEMA_TABLES <= existing_tables:
        # Existing deployments initialized from database/schema.sql are baselined.
        return
    if existing_tables & SCHEMA_TABLES:
        raise RuntimeError("Database has a partial market schema; refusing to baseline or overwrite it")

    schema_path = Path(__file__).resolve().parents[3] / "database" / "schema.sql"
    statements = schema_path.read_text(encoding="utf-8").split(";")
    # The source schema wraps its statements in BEGIN/COMMIT, which Alembic owns.
    for statement in statements[1:-1]:
        if statement.strip():
            connection.exec_driver_sql(statement)


def downgrade() -> None:
    op.execute(
        "DROP TABLE IF EXISTS audit_logs, order_logs, pickup_records, "
        "order_pickup_tokens, order_items, vendor_orders, orders, cart_items, carts, "
        "product_images, products, categories, vendors, vendor_applications, stalls, "
        "members, user_roles, users CASCADE"
    )

