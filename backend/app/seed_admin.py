"""Create the first administrator from environment variables.

Run from the backend directory:
  ADMIN_PHONE=... ADMIN_PASSWORD=... ADMIN_NAME=... python -m app.seed_admin
"""
import os
import sys

from sqlalchemy import select

from app.core.database import SessionLocal
from app.core.security import hash_password
from app.models import User, UserRole


def main() -> int:
    phone = os.getenv("ADMIN_PHONE", "").strip().replace("-", "").replace(" ", "")
    password = os.getenv("ADMIN_PASSWORD", "")
    name = os.getenv("ADMIN_NAME", "系統管理員").strip()

    if len(phone) < 8 or len(phone) > 20:
        print("錯誤：請設定有效的 ADMIN_PHONE（8 至 20 碼）。", file=sys.stderr)
        return 2
    if len(password) < 12 or len(password) > 128:
        print("錯誤：ADMIN_PASSWORD 長度須為 12 至 128 字元。", file=sys.stderr)
        return 2

    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.phone == phone))
        if user and user.status != "active":
            print("錯誤：此帳號已停用，請先由管理程序確認。", file=sys.stderr)
            return 3
        if not user:
            user = User(phone=phone, password_hash=hash_password(password))
            db.add(user)
            db.flush()

        role = db.get(UserRole, (user.id, "admin"))
        if not role:
            db.add(UserRole(user_id=user.id, role="admin"))
        db.commit()

    print("管理員角色已設定。請使用指定手機號碼登入。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
