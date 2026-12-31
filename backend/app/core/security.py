from datetime import datetime, timedelta, timezone
from hashlib import sha256
from jose import jwt
from passlib.context import CryptContext
from app.core.config import settings

pwd_context = CryptContext(schemes=["argon2"], deprecated="auto")
ALGORITHM = "HS256"

def hash_password(password: str) -> str:
    return pwd_context.hash(password)

def verify_password(password: str, password_hash: str) -> bool:
    return pwd_context.verify(password, password_hash)

def create_access_token(user_id: int) -> str:
    expires = datetime.now(timezone.utc) + timedelta(minutes=settings.access_token_minutes)
    return jwt.encode({"sub": str(user_id), "exp": expires}, settings.secret_key, algorithm=ALGORITHM)

def decode_access_token(token: str) -> int:
    payload = jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM])
    return int(payload["sub"])


def access_token_expiry(token: str) -> datetime:
    payload = jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM])
    return datetime.fromtimestamp(payload["exp"], tz=timezone.utc)


def hash_access_token(token: str) -> str:
    return sha256(token.encode("utf-8")).hexdigest()

