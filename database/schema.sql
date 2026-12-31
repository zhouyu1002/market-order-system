-- market-order-system / PostgreSQL schema
-- PostgreSQL 15+
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    phone           VARCHAR(20) NOT NULL UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,
    status          VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled','pending')),
    last_login_at   TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A user may hold multiple roles (e.g. consumer member + approved vendor).
CREATE TABLE user_roles (
    user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role            VARCHAR(20) NOT NULL CHECK (role IN ('member','vendor','admin')),
    assigned_by     BIGINT REFERENCES users(id),
    assigned_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, role)
);

CREATE TABLE members (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id         BIGINT NOT NULL UNIQUE REFERENCES users(id),
    member_name     VARCHAR(100) NOT NULL,
    email           VARCHAR(150),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE stalls (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    stall_code      VARCHAR(30) NOT NULL UNIQUE,
    stall_name      VARCHAR(100),
    location_text   VARCHAR(200) NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE vendor_applications (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id         BIGINT NOT NULL REFERENCES users(id),
    stall_id        BIGINT NOT NULL REFERENCES stalls(id),
    vendor_name     VARCHAR(100) NOT NULL,
    contact_name    VARCHAR(50) NOT NULL,
    contact_phone   VARCHAR(20) NOT NULL,
    description     TEXT,
    status          VARCHAR(20) NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','approved','rejected')),
    reviewed_by     BIGINT REFERENCES users(id),
    reviewed_at     TIMESTAMPTZ,
    review_note     TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE vendors (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id         BIGINT NOT NULL UNIQUE REFERENCES users(id),
    stall_id        BIGINT NOT NULL REFERENCES stalls(id),
    vendor_code     VARCHAR(30) NOT NULL UNIQUE,
    vendor_name     VARCHAR(100) NOT NULL,
    contact_name    VARCHAR(50) NOT NULL,
    contact_phone   VARCHAR(20) NOT NULL,
    description     TEXT,
    status          VARCHAR(20) NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active','suspended')),
    approved_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE categories (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_name   VARCHAR(80) NOT NULL UNIQUE,
    sort_order      INTEGER NOT NULL DEFAULT 0,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    vendor_id       BIGINT NOT NULL REFERENCES vendors(id),
    category_id     BIGINT REFERENCES categories(id),
    product_name    VARCHAR(150) NOT NULL,
    description     TEXT,
    price           NUMERIC(10,2) NOT NULL CONSTRAINT ck_products_price_nonnegative CHECK (price >= 0),
    unit            VARCHAR(20) NOT NULL,
    min_quantity    NUMERIC(10,3) NOT NULL DEFAULT 1 CONSTRAINT ck_products_min_quantity_positive CHECK (min_quantity > 0),
    quantity_step   NUMERIC(10,3) NOT NULL DEFAULT 1 CONSTRAINT ck_products_quantity_step_positive CHECK (quantity_step > 0),
    is_available    BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order      INTEGER NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE product_images (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id      BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    image_path      TEXT NOT NULL,
    alt_text        VARCHAR(200),
    sort_order      INTEGER NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE carts (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_id       BIGINT NOT NULL UNIQUE REFERENCES members(id) ON DELETE CASCADE,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE cart_items (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cart_id         BIGINT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    product_id      BIGINT NOT NULL REFERENCES products(id),
    quantity        NUMERIC(10,3) NOT NULL CHECK (quantity > 0),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(cart_id, product_id)
);

CREATE TABLE orders (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_no        VARCHAR(40) NOT NULL UNIQUE,
    member_id       BIGINT NOT NULL REFERENCES members(id),
    total_amount    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    status          VARCHAR(30) NOT NULL DEFAULT 'processing'
                    CHECK (status IN ('processing','partially_completed','completed','partially_rejected','cancelled')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE vendor_orders (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    vendor_order_no     VARCHAR(40) NOT NULL UNIQUE,
    order_id            BIGINT NOT NULL REFERENCES orders(id),
    vendor_id           BIGINT NOT NULL REFERENCES vendors(id),
    subtotal            NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    actual_amount       NUMERIC(12,2) CHECK (actual_amount >= 0),
    status              VARCHAR(30) NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','accepted','preparing','ready','completed','rejected','cancelled','expired')),
    payment_status      VARCHAR(20) NOT NULL DEFAULT 'unpaid'
                        CHECK (payment_status IN ('unpaid','paid')),
    pickup_status       VARCHAR(20) NOT NULL DEFAULT 'not_picked_up'
                        CHECK (pickup_status IN ('not_picked_up','picked_up')),
    accepted_at         TIMESTAMPTZ,
    ready_at            TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(order_id, vendor_id)
);

CREATE TABLE order_items (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    vendor_order_id     BIGINT NOT NULL REFERENCES vendor_orders(id) ON DELETE CASCADE,
    product_id          BIGINT REFERENCES products(id) ON DELETE SET NULL,
    product_name        VARCHAR(150) NOT NULL,
    unit_price          NUMERIC(10,2) NOT NULL CHECK (unit_price >= 0),
    quantity            NUMERIC(10,3) NOT NULL CHECK (quantity > 0),
    actual_quantity     NUMERIC(10,3),
    unit                VARCHAR(20) NOT NULL,
    subtotal            NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One random master token per parent order. Store only its SHA-256 hash.
CREATE TABLE order_pickup_tokens (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id        BIGINT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    token_hash      CHAR(64) NOT NULL UNIQUE,
    expires_at      TIMESTAMPTZ NOT NULL,
    revoked_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pickup_records (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    vendor_order_id     BIGINT NOT NULL UNIQUE REFERENCES vendor_orders(id),
    confirmed_by_user_id BIGINT NOT NULL REFERENCES users(id),
    payment_status      VARCHAR(20) NOT NULL CHECK (payment_status = 'paid'),
    paid_amount         NUMERIC(12,2) NOT NULL CHECK (paid_amount >= 0),
    picked_up_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    note                TEXT
);

CREATE TABLE order_logs (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id            BIGINT REFERENCES orders(id),
    vendor_order_id     BIGINT REFERENCES vendor_orders(id),
    actor_user_id       BIGINT REFERENCES users(id),
    action              VARCHAR(60) NOT NULL,
    old_status          VARCHAR(30),
    new_status          VARCHAR(30),
    note                TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (order_id IS NOT NULL OR vendor_order_id IS NOT NULL)
);

CREATE TABLE audit_logs (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_user_id   BIGINT REFERENCES users(id),
    action          VARCHAR(100) NOT NULL,
    resource_type   VARCHAR(60) NOT NULL,
    resource_id     VARCHAR(80),
    ip_address      INET,
    details         JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Store only a hash of each bearer token so logout can revoke it server-side.
CREATE TABLE auth_sessions (
    token_hash      CHAR(64) PRIMARY KEY,
    user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at      TIMESTAMPTZ NOT NULL,
    revoked_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Phone numbers are hashed before storage. Failed passwords are never recorded.
CREATE TABLE auth_login_attempts (
    phone_hash          CHAR(64) PRIMARY KEY,
    failed_count        INTEGER NOT NULL CHECK (failed_count > 0),
    window_started_at   TIMESTAMPTZ NOT NULL,
    locked_until        TIMESTAMPTZ,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_auth_sessions_user ON auth_sessions(user_id);

CREATE INDEX idx_products_vendor_available ON products(vendor_id, is_available);
CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_vendor_orders_vendor_status ON vendor_orders(vendor_id, status, created_at DESC);
CREATE INDEX idx_vendor_orders_order ON vendor_orders(order_id);
CREATE INDEX idx_orders_member_created ON orders(member_id, created_at DESC);
CREATE INDEX idx_order_logs_vendor_order ON order_logs(vendor_order_id, created_at DESC);
CREATE INDEX idx_audit_logs_created ON audit_logs(created_at DESC);

COMMIT;

