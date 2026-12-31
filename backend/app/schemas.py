from pydantic import BaseModel, ConfigDict, Field, model_validator

class RegisterIn(BaseModel):
    phone: str = Field(min_length=8, max_length=20)
    password: str = Field(min_length=10, max_length=128)
    member_name: str = Field(min_length=1, max_length=100)

class LoginIn(BaseModel):
    phone: str = Field(min_length=8, max_length=20)
    password: str = Field(min_length=1, max_length=128)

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
    vendor_name: str = Field(min_length=1, max_length=100, strip_whitespace=True)
    contact_name: str = Field(min_length=1, max_length=50, strip_whitespace=True)
    contact_phone: str = Field(min_length=8, max_length=20)
    description: str | None = Field(default=None, max_length=1000)

class ReviewIn(BaseModel):
    approved: bool
    note: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def require_reason_for_rejection(self):
        if not self.approved and not (self.note and self.note.strip()):
            raise ValueError("退回申請時必須填寫原因")
        return self

