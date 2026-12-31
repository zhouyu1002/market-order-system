from pydantic import BaseModel, Field, ConfigDict

class RegisterIn(BaseModel):
    phone: str = Field(min_length=8, max_length=20)
    password: str = Field(min_length=10, max_length=128)
    member_name: str = Field(min_length=1, max_length=100)

class LoginIn(BaseModel):
    phone: str
    password: str

class UserOut(BaseModel):
    id: int
    phone: str
    roles: list[str]
    model_config = ConfigDict(from_attributes=True)

class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"

class VendorApplicationIn(BaseModel):
    stall_id: int
    vendor_name: str = Field(min_length=1, max_length=100)
    contact_name: str = Field(min_length=1, max_length=50)
    contact_phone: str = Field(min_length=8, max_length=20)
    description: str | None = None

class ReviewIn(BaseModel):
    approved: bool
    note: str | None = None
