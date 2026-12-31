from io import BytesIO
from datetime import datetime, timezone
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles
from PIL import Image, UnidentifiedImageError
from sqlalchemy import case, delete, or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.orm import selectinload
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.core.config import settings
from app.core.database import get_db
from app.core.security import (
    create_access_token,
    decode_access_token,
    access_token_expiry,
    hash_access_token,
    hash_password,
    verify_password,
)
from app.models import AuthSession, Category, LoginAttempt, Member, Product, ProductImage, Stall, User, UserRole, Vendor, VendorApplication
from app.schemas import (
    CategoryCreateIn,
    CategoryUpdateIn,
    LoginIn,
    ProductAvailabilityIn,
    ProductCreateIn,
    ProductUpdateIn,
    RegisterIn,
    ReviewIn,
    TokenOut,
    VendorApplicationIn,
)


app = FastAPI(title=settings.app_name, version="1.2.0", docs_url="/docs")
bearer = HTTPBearer(auto_error=False)
LOGIN_WINDOW = timedelta(minutes=15)
LOGIN_LOCKOUT = timedelta(minutes=15)
MAX_FAILED_LOGINS = 5
MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024
MAX_PRODUCT_IMAGES = 8
image_storage_dir = Path(settings.image_storage_dir).resolve()
(image_storage_dir / "products").mkdir(parents=True, exist_ok=True)
app.mount("/media", StaticFiles(directory=str(image_storage_dir)), name="media")


def normalize_phone(phone: str) -> str:
    return phone.strip().replace("-", "").replace(" ", "")


def current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    if not credentials:
        raise HTTPException(status_code=401, detail="請先登入")
    try:
        user_id = decode_access_token(credentials.credentials)
    except Exception:
        raise HTTPException(status_code=401, detail="登入憑證無效或已過期")
    session = db.get(AuthSession, hash_access_token(credentials.credentials))
    now = datetime.now(timezone.utc)
    if not session or session.revoked_at or session.expires_at <= now:
        raise HTTPException(status_code=401, detail="登入憑證已撤銷或已過期")
    user = db.get(User, user_id)
    if not user or user.status != "active":
        raise HTTPException(status_code=401, detail="帳號不存在或已停用")
    return user


def _phone_login_hash(phone: str) -> str:
    import hmac
    from hashlib import sha256

    return hmac.new(
        settings.secret_key.encode("utf-8"), phone.encode("utf-8"), sha256
    ).hexdigest()


def _check_login_lockout(db: Session, phone_hash: str, now: datetime) -> None:
    attempt = db.get(LoginAttempt, phone_hash)
    if attempt and attempt.locked_until and attempt.locked_until > now:
        raise HTTPException(status_code=429, detail="登入嘗試過多，請稍後再試")


def _record_login_failure(db: Session, phone_hash: str, now: datetime) -> None:
    within_window = LoginAttempt.window_started_at > now - LOGIN_WINDOW
    next_count = case(
        (within_window, LoginAttempt.failed_count + 1),
        else_=1,
    )
    statement = pg_insert(LoginAttempt).values(
        phone_hash=phone_hash,
        failed_count=1,
        window_started_at=now,
        locked_until=None,
        updated_at=now,
    )
    statement = statement.on_conflict_do_update(
        index_elements=[LoginAttempt.phone_hash],
        set_={
            "failed_count": next_count,
            "window_started_at": case(
                (within_window, LoginAttempt.window_started_at), else_=now
            ),
            "locked_until": case(
                (next_count >= MAX_FAILED_LOGINS, now + LOGIN_LOCKOUT), else_=None
            ),
            "updated_at": now,
        },
    )
    db.execute(statement)
    db.commit()


def require_role(role: str):
    def checker(
        user: User = Depends(current_user), db: Session = Depends(get_db)
    ) -> User:
        roles = set(
            db.scalars(select(UserRole.role).where(UserRole.user_id == user.id)).all()
        )
        if role not in roles:
            raise HTTPException(status_code=403, detail="沒有此功能的使用權限")
        return user

    return checker


def current_vendor(
    user: User = Depends(current_user), db: Session = Depends(get_db)
) -> Vendor:
    vendor = db.scalar(select(Vendor).where(Vendor.user_id == user.id))
    if not vendor or vendor.status != "active":
        raise HTTPException(status_code=403, detail="此帳號沒有可使用的攤販資料")
    return vendor


def category_payload(category: Category) -> dict:
    return {
        "id": category.id,
        "category_name": category.category_name,
        "sort_order": category.sort_order,
        "is_active": category.is_active,
    }


def product_payload(product: Product, vendor_name: str | None = None) -> dict:
    return {
        "id": product.id,
        "vendor_id": product.vendor_id,
        "vendor_name": vendor_name,
        "category_id": product.category_id,
        "product_name": product.product_name,
        "description": product.description,
        "price": str(product.price),
        "unit": product.unit,
        "min_quantity": str(product.min_quantity),
        "quantity_step": str(product.quantity_step),
        "is_available": product.is_available,
        "sort_order": product.sort_order,
        "images": [
            {
                "id": image.id,
                "image_path": image.image_path,
                "alt_text": image.alt_text,
                "sort_order": image.sort_order,
            }
            for image in product.images
        ],
    }


def validate_active_category(db: Session, category_id: int | None) -> None:
    if category_id is None:
        return
    category = db.get(Category, category_id)
    if not category or not category.is_active:
        raise HTTPException(status_code=422, detail="商品分類不存在或已停用")


@app.get(settings.api_prefix + "/stalls")
def list_active_stalls(db: Session = Depends(get_db)):
    rows = db.scalars(
        select(Stall).where(Stall.is_active.is_(True)).order_by(Stall.stall_code)
    ).all()
    return [
        {"id": row.id, "stall_code": row.stall_code, "stall_name": row.stall_name, "location_text": row.location_text}
        for row in rows
    ]


@app.get(settings.api_prefix + "/categories")
def list_active_categories(db: Session = Depends(get_db)):
    rows = db.scalars(
        select(Category)
        .where(Category.is_active.is_(True))
        .order_by(Category.sort_order, Category.category_name)
    ).all()
    return [category_payload(row) for row in rows]


@app.get(settings.api_prefix + "/admin/categories")
def list_categories(
    admin: User = Depends(require_role("admin")), db: Session = Depends(get_db)
):
    rows = db.scalars(
        select(Category).order_by(Category.sort_order, Category.category_name)
    ).all()
    return [category_payload(row) for row in rows]


@app.post(settings.api_prefix + "/admin/categories", status_code=201)
def create_category(
    data: CategoryCreateIn,
    admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    category = Category(**data.model_dump())
    db.add(category)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="此商品分類名稱已存在")
    db.refresh(category)
    return category_payload(category)


@app.patch(settings.api_prefix + "/admin/categories/{category_id}")
def update_category(
    category_id: int,
    data: CategoryUpdateIn,
    admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    category = db.scalar(
        select(Category).where(Category.id == category_id).with_for_update()
    )
    if not category:
        raise HTTPException(status_code=404, detail="找不到商品分類")
    changes = data.model_dump(exclude_unset=True)
    if any(value is None for value in changes.values()):
        raise HTTPException(status_code=422, detail="分類欄位不可設為空值")
    for key, value in changes.items():
        setattr(category, key, value)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="此商品分類名稱已存在")
    db.refresh(category)
    return category_payload(category)


@app.get(settings.api_prefix + "/products")
def list_public_products(
    category_id: int | None = None,
    vendor_id: int | None = None,
    q: str | None = Query(default=None, max_length=100),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
):
    query = (
        select(Product, Vendor.vendor_name)
        .join(Vendor, Vendor.id == Product.vendor_id)
        .outerjoin(Category, Category.id == Product.category_id)
        .options(selectinload(Product.images))
        .where(Product.is_available.is_(True), Vendor.status == "active")
        .where(or_(Product.category_id.is_(None), Category.is_active.is_(True)))
    )
    if category_id is not None:
        query = query.where(Product.category_id == category_id)
    if vendor_id is not None:
        query = query.where(Product.vendor_id == vendor_id)
    if q and q.strip():
        query = query.where(Product.product_name.ilike(f"%{q.strip()}%"))
    rows = db.execute(
        query.order_by(Product.sort_order, Product.product_name)
        .offset(offset)
        .limit(limit)
    ).all()
    return [product_payload(product, vendor_name) for product, vendor_name in rows]


@app.get(settings.api_prefix + "/products/{product_id}")
def get_public_product(product_id: int, db: Session = Depends(get_db)):
    row = db.execute(
        select(Product, Vendor.vendor_name)
        .join(Vendor, Vendor.id == Product.vendor_id)
        .outerjoin(Category, Category.id == Product.category_id)
        .options(selectinload(Product.images))
        .where(
            Product.id == product_id,
            Product.is_available.is_(True),
            Vendor.status == "active",
            or_(Product.category_id.is_(None), Category.is_active.is_(True)),
        )
    ).one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="找不到上架商品")
    product, vendor_name = row
    return product_payload(product, vendor_name)


@app.get(settings.api_prefix + "/vendor/products")
def list_vendor_products(
    vendor: Vendor = Depends(current_vendor), db: Session = Depends(get_db)
):
    rows = db.scalars(
        select(Product)
        .where(Product.vendor_id == vendor.id)
        .options(selectinload(Product.images))
        .order_by(Product.sort_order, Product.product_name)
    ).all()
    return [product_payload(row, vendor.vendor_name) for row in rows]


@app.post(settings.api_prefix + "/vendor/products", status_code=201)
def create_product(
    data: ProductCreateIn,
    vendor: Vendor = Depends(current_vendor),
    db: Session = Depends(get_db),
):
    validate_active_category(db, data.category_id)
    product = Product(vendor_id=vendor.id, **data.model_dump())
    db.add(product)
    db.commit()
    db.refresh(product)
    return product_payload(product, vendor.vendor_name)


@app.patch(settings.api_prefix + "/vendor/products/{product_id}")
def update_product(
    product_id: int,
    data: ProductUpdateIn,
    vendor: Vendor = Depends(current_vendor),
    db: Session = Depends(get_db),
):
    product = db.scalar(
        select(Product)
        .where(Product.id == product_id, Product.vendor_id == vendor.id)
        .options(selectinload(Product.images))
        .with_for_update()
    )
    if not product:
        raise HTTPException(status_code=404, detail="找不到自家商品")
    changes = data.model_dump(exclude_unset=True)
    nullable_fields = {"category_id", "description"}
    if any(value is None and key not in nullable_fields for key, value in changes.items()):
        raise HTTPException(status_code=422, detail="商品必填欄位不可設為空值")
    if "category_id" in changes:
        validate_active_category(db, changes["category_id"])
    for key, value in changes.items():
        setattr(product, key, value)
    db.commit()
    db.refresh(product)
    return product_payload(product, vendor.vendor_name)


@app.patch(settings.api_prefix + "/vendor/products/{product_id}/availability")
def set_product_availability(
    product_id: int,
    data: ProductAvailabilityIn,
    vendor: Vendor = Depends(current_vendor),
    db: Session = Depends(get_db),
):
    product = db.scalar(
        select(Product)
        .where(Product.id == product_id, Product.vendor_id == vendor.id)
        .with_for_update()
    )
    if not product:
        raise HTTPException(status_code=404, detail="找不到自家商品")
    product.is_available = data.is_available
    db.commit()
    return {"id": product.id, "is_available": product.is_available}


@app.post(settings.api_prefix + "/vendor/products/{product_id}/images", status_code=201)
async def upload_product_image(
    product_id: int,
    file: UploadFile = File(...),
    alt_text: str | None = Form(default=None, max_length=200),
    sort_order: int = Form(default=0, ge=0, le=10000),
    vendor: Vendor = Depends(current_vendor),
    db: Session = Depends(get_db),
):
    product = db.scalar(
        select(Product)
        .where(Product.id == product_id, Product.vendor_id == vendor.id)
        .options(selectinload(Product.images))
        .with_for_update()
    )
    if not product:
        raise HTTPException(status_code=404, detail="找不到自家商品")
    if len(product.images) >= MAX_PRODUCT_IMAGES:
        raise HTTPException(status_code=409, detail=f"每項商品最多上傳 {MAX_PRODUCT_IMAGES} 張圖片")

    raw = await file.read(MAX_PRODUCT_IMAGE_BYTES + 1)
    if len(raw) > MAX_PRODUCT_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="圖片大小不可超過 5 MB")
    try:
        with Image.open(BytesIO(raw)) as uploaded:
            image_format = uploaded.format
            if image_format not in {"JPEG", "PNG", "WEBP"}:
                raise HTTPException(status_code=415, detail="圖片僅支援 JPEG、PNG 或 WebP")
            if uploaded.width * uploaded.height > 20_000_000:
                raise HTTPException(status_code=413, detail="圖片尺寸過大")
            uploaded.load()
            normalized = uploaded.copy()
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise HTTPException(status_code=415, detail="無法辨識此圖片檔案")

    extension = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}[image_format]
    filename = f"{uuid4().hex}.{extension}"
    target = image_storage_dir / "products" / filename
    output = BytesIO()
    if image_format == "JPEG":
        if normalized.mode not in {"RGB", "L"}:
            normalized = normalized.convert("RGB")
        normalized.save(output, format=image_format, quality=90, optimize=True)
    else:
        normalized.save(output, format=image_format, optimize=True)
    target.write_bytes(output.getvalue())

    image = ProductImage(
        product_id=product.id,
        image_path=f"/media/products/{filename}",
        alt_text=alt_text.strip() if alt_text and alt_text.strip() else None,
        sort_order=sort_order,
    )
    db.add(image)
    try:
        db.commit()
    except Exception:
        db.rollback()
        target.unlink(missing_ok=True)
        raise
    db.refresh(image)
    return {
        "id": image.id,
        "image_path": image.image_path,
        "alt_text": image.alt_text,
        "sort_order": image.sort_order,
    }


@app.delete(settings.api_prefix + "/vendor/products/{product_id}/images/{image_id}", status_code=204)
def delete_product_image(
    product_id: int,
    image_id: int,
    vendor: Vendor = Depends(current_vendor),
    db: Session = Depends(get_db),
):
    image = db.scalar(
        select(ProductImage)
        .join(Product, Product.id == ProductImage.product_id)
        .where(
            ProductImage.id == image_id,
            Product.id == product_id,
            Product.vendor_id == vendor.id,
        )
        .with_for_update()
    )
    if not image:
        raise HTTPException(status_code=404, detail="找不到自家商品圖片")
    stored_file = image_storage_dir / "products" / Path(image.image_path).name
    db.delete(image)
    db.commit()
    stored_file.unlink(missing_ok=True)
    return Response(status_code=204)


@app.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}


@app.post(settings.api_prefix + "/auth/register", status_code=201)
def register(data: RegisterIn, db: Session = Depends(get_db)):
    phone = normalize_phone(data.phone)
    if db.scalar(select(User).where(User.phone == phone)):
        raise HTTPException(status_code=409, detail="此手機號碼已註冊")

    user = User(phone=phone, password_hash=hash_password(data.password))
    try:
        db.add(user)
        db.flush()
        db.add(UserRole(user_id=user.id, role="member"))
        db.add(Member(user_id=user.id, member_name=data.member_name.strip()))
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="此手機號碼已註冊")

    return {"id": user.id, "phone": user.phone, "roles": ["member"]}


@app.post(settings.api_prefix + "/auth/login", response_model=TokenOut)
def login(data: LoginIn, db: Session = Depends(get_db)):
    phone = normalize_phone(data.phone)
    now = datetime.now(timezone.utc)
    phone_hash = _phone_login_hash(phone)
    _check_login_lockout(db, phone_hash, now)
    user = db.scalar(select(User).where(User.phone == phone))
    if (
        not user
        or user.status != "active"
        or not verify_password(data.password, user.password_hash)
    ):
        _record_login_failure(db, phone_hash, now)
        raise HTTPException(status_code=401, detail="手機號碼或密碼錯誤")

    user.last_login_at = now
    db.execute(delete(LoginAttempt).where(LoginAttempt.phone_hash == phone_hash))
    access_token = create_access_token(user.id)
    db.add(
        AuthSession(
            token_hash=hash_access_token(access_token),
            user_id=user.id,
            expires_at=access_token_expiry(access_token),
        )
    )
    db.commit()
    return {"access_token": access_token}


@app.post(settings.api_prefix + "/auth/logout", status_code=204)
def logout(
    credentials: HTTPAuthorizationCredentials = Depends(bearer),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    session = db.get(AuthSession, hash_access_token(credentials.credentials))
    if session and session.user_id == user.id and session.revoked_at is None:
        session.revoked_at = datetime.now(timezone.utc)
        db.commit()
    return Response(status_code=204)


@app.get(settings.api_prefix + "/auth/me")
def me(user: User = Depends(current_user), db: Session = Depends(get_db)):
    roles = db.scalars(
        select(UserRole.role).where(UserRole.user_id == user.id)
    ).all()
    return {"id": user.id, "phone": user.phone, "roles": roles}


@app.post(settings.api_prefix + "/vendor-applications", status_code=201)
def apply_vendor(
    data: VendorApplicationIn,
    user: User = Depends(require_role("member")),
    db: Session = Depends(get_db),
):
    stall = db.get(Stall, data.stall_id)
    if not stall or not stall.is_active:
        raise HTTPException(status_code=404, detail="找不到可申請的營業攤位")
    existing_vendor = db.scalar(select(Vendor).where(Vendor.user_id == user.id))
    if existing_vendor:
        raise HTTPException(status_code=409, detail="此帳號已具有攤販資格")
    pending = db.scalar(
        select(VendorApplication).where(
            VendorApplication.user_id == user.id,
            VendorApplication.status == "pending",
        )
    )
    if pending:
        raise HTTPException(status_code=409, detail="已有審核中的攤販申請")

    application = VendorApplication(
        user_id=user.id,
        stall_id=data.stall_id,
        vendor_name=data.vendor_name.strip(),
        contact_name=data.contact_name.strip(),
        contact_phone=normalize_phone(data.contact_phone),
        description=data.description,
    )
    db.add(application)
    db.commit()
    db.refresh(application)
    return {"id": application.id, "status": application.status}


@app.get(settings.api_prefix + "/vendor-applications/me")
def my_vendor_applications(
    user: User = Depends(require_role("member")), db: Session = Depends(get_db)
):
    rows = db.scalars(
        select(VendorApplication)
        .where(VendorApplication.user_id == user.id)
        .order_by(VendorApplication.created_at.desc(), VendorApplication.id.desc())
    ).all()
    return [
        {
            "id": row.id,
            "stall_id": row.stall_id,
            "vendor_name": row.vendor_name,
            "status": row.status,
            "review_note": row.review_note,
            "created_at": row.created_at,
            "reviewed_at": row.reviewed_at,
        }
        for row in rows
    ]


@app.get(settings.api_prefix + "/admin/vendor-applications")
def list_applications(
    user: User = Depends(require_role("admin")), db: Session = Depends(get_db)
):
    rows = db.scalars(
        select(VendorApplication).order_by(VendorApplication.created_at.desc())
    ).all()
    return [
        {
            "id": row.id,
            "user_id": row.user_id,
            "stall_id": row.stall_id,
            "vendor_name": row.vendor_name,
            "contact_name": row.contact_name,
            "contact_phone": row.contact_phone,
            "description": row.description,
            "status": row.status,
            "review_note": row.review_note,
            "created_at": row.created_at,
            "reviewed_at": row.reviewed_at,
        }
        for row in rows
    ]


@app.post(settings.api_prefix + "/admin/vendor-applications/{application_id}/review")
def review_application(
    application_id: int,
    data: ReviewIn,
    admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    application = db.scalar(
        select(VendorApplication)
        .where(VendorApplication.id == application_id)
        .with_for_update()
    )
    if not application:
        raise HTTPException(status_code=404, detail="找不到申請資料")
    if application.status != "pending":
        raise HTTPException(status_code=409, detail="此申請已審核，不可重複處理")

    now = datetime.now(timezone.utc)
    application.status = "approved" if data.approved else "rejected"
    application.reviewed_by = admin.id
    application.reviewed_at = now
    application.review_note = data.note

    if data.approved:
        existing_vendor = db.scalar(
            select(Vendor).where(Vendor.user_id == application.user_id)
        )
        if existing_vendor:
            db.rollback()
            raise HTTPException(status_code=409, detail="此帳號已具有攤販資格")
        db.add(
            Vendor(
                user_id=application.user_id,
                stall_id=application.stall_id,
                vendor_code=f"V{application.id:06d}",
                vendor_name=application.vendor_name,
                contact_name=application.contact_name,
                contact_phone=application.contact_phone,
                description=application.description,
                approved_at=now,
            )
        )
        role = db.get(UserRole, (application.user_id, "vendor"))
        if not role:
            db.add(
                UserRole(
                    user_id=application.user_id,
                    role="vendor",
                    assigned_by=admin.id,
                )
            )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="攤販資料已存在，請重新整理後確認")

    return {
        "id": application.id,
        "status": application.status,
        "review_note": application.review_note,
    }


@app.get("/")
def root():
    return {"service": "market-order-system", "docs": "/docs"}

