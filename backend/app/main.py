from fastapi import Depends, FastAPI, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import Base, engine, get_db
from app.core.security import hash_password, verify_password, create_access_token, decode_access_token
from app.models import User, UserRole, Member, Stall, Vendor, VendorApplication
from app.schemas import RegisterIn, LoginIn, TokenOut, VendorApplicationIn, ReviewIn

Base.metadata.create_all(bind=engine)
app = FastAPI(title=settings.app_name, version="1.1.0", docs_url="/docs")
bearer = HTTPBearer(auto_error=False)

def current_user(credentials: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)):
    if not credentials:
        raise HTTPException(status_code=401, detail="請先登入")
    try:
        user_id = decode_access_token(credentials.credentials)
    except Exception:
        raise HTTPException(status_code=401, detail="登入憑證無效或已過期")
    user = db.get(User, user_id)
    if not user or user.status != "active":
        raise HTTPException(status_code=401, detail="帳號不存在或已停用")
    return user

def require_role(role: str):
    def checker(user: User = Depends(current_user), db: Session = Depends(get_db)):
        roles = set(db.scalars(select(UserRole.role).where(UserRole.user_id == user.id)).all())
        if role not in roles:
            raise HTTPException(status_code=403, detail="沒有此功能的使用權限")
        return user
    return checker

@app.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}

@app.post(settings.api_prefix + "/auth/register", status_code=201)
def register(data: RegisterIn, db: Session = Depends(get_db)):
    phone = data.phone.strip().replace("-", "").replace(" ", "")
    if db.scalar(select(User).where(User.phone == phone)):
        raise HTTPException(status_code=409, detail="此手機號碼已註冊")
    user = User(phone=phone, password_hash=hash_password(data.password))
    db.add(user); db.flush()
    db.add(UserRole(user_id=user.id, role="member"))
    db.add(Member(user_id=user.id, member_name=data.member_name))
    db.commit()
    return {"id": user.id, "phone": user.phone, "roles": ["member"]}

@app.post(settings.api_prefix + "/auth/login", response_model=TokenOut)
def login(data: LoginIn, db: Session = Depends(get_db)):
    phone = data.phone.strip().replace("-", "").replace(" ", "")
    user = db.scalar(select(User).where(User.phone == phone))
    if not user or user.status != "active" or not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="手機號碼或密碼錯誤")
    return {"access_token": create_access_token(user.id)}

@app.get(settings.api_prefix + "/auth/me")
def me(user: User = Depends(current_user), db: Session = Depends(get_db)):
    roles = db.scalars(select(UserRole.role).where(UserRole.user_id == user.id)).all()
    return {"id": user.id, "phone": user.phone, "roles": roles}

@app.post(settings.api_prefix + "/vendor-applications", status_code=201)
def apply_vendor(data: VendorApplicationIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not db.get(Stall, data.stall_id):
        raise HTTPException(status_code=404, detail="找不到指定攤位")
    pending = db.scalar(select(VendorApplication).where(VendorApplication.user_id == user.id, VendorApplication.status == "pending"))
    if pending:
        raise HTTPException(status_code=409, detail="已有審核中的攤販申請")
    application = VendorApplication(user_id=user.id, **data.model_dump())
    db.add(application); db.commit(); db.refresh(application)
    return {"id": application.id, "status": application.status}

@app.get(settings.api_prefix + "/admin/vendor-applications")
def list_applications(user: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    rows = db.scalars(select(VendorApplication).order_by(VendorApplication.created_at.desc())).all()
    return [{"id": x.id, "user_id": x.user_id, "stall_id": x.stall_id, "vendor_name": x.vendor_name, "contact_name": x.contact_name, "contact_phone": x.contact_phone, "status": x.status, "created_at": x.created_at} for x in rows]

@app.post(settings.api_prefix + "/admin/vendor-applications/{application_id}/review")
def review_application(application_id: int, data: ReviewIn, admin: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    application = db.get(VendorApplication, application_id)
    if not application:
        raise HTTPException(status_code=404, detail="找不到申請資料")
    if application.status != "pending":
        raise HTTPException(status_code=409, detail="此申請已審核，不可重複處理")
    application.status = "approved" if data.approved else "rejected"
    application.reviewed_by = admin.id
    application.review_note = data.note
    if data.approved:
        db.add(Vendor(user_id=application.user_id, stall_id=application.stall_id, vendor_code=f"V{application.id:06d}", vendor_name=application.vendor_name, contact_name=application.contact_name, contact_phone=application.contact_phone))
        if not db.scalar(select(UserRole).where(UserRole.user_id == application.user_id, UserRole.role == "vendor")):
            db.add(UserRole(user_id=application.user_id, role="vendor"))
    db.commit()
    return {"id": application.id, "status": application.status, "review_note": application.review_note}

@app.get("/")
def root():
    return {"service": "market-order-system", "docs": "/docs"}
