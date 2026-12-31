from datetime import datetime, timezone
from datetime import timedelta

from fastapi import Depends, FastAPI, HTTPException, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import case, delete, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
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
from app.models import AuthSession, LoginAttempt, Member, Stall, User, UserRole, Vendor, VendorApplication
from app.schemas import LoginIn, RegisterIn, ReviewIn, TokenOut, VendorApplicationIn


app = FastAPI(title=settings.app_name, version="1.2.0", docs_url="/docs")
bearer = HTTPBearer(auto_error=False)
LOGIN_WINDOW = timedelta(minutes=15)
LOGIN_LOCKOUT = timedelta(minutes=15)
MAX_FAILED_LOGINS = 5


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


@app.get(settings.api_prefix + "/stalls")
def list_active_stalls(db: Session = Depends(get_db)):
    rows = db.scalars(
        select(Stall).where(Stall.is_active.is_(True)).order_by(Stall.stall_code)
    ).all()
    return [
        {"id": row.id, "stall_code": row.stall_code, "stall_name": row.stall_name, "location_text": row.location_text}
        for row in rows
    ]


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

