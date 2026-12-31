from pydantic import BaseModel, ConfigDict, Field, model_validator
from decimal import Decimal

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


class CategoryCreateIn(BaseModel):
    category_name: str = Field(min_length=1, max_length=80, strip_whitespace=True)
    sort_order: int = Field(default=0, ge=0, le=10000)
    is_active: bool = True


class CategoryUpdateIn(BaseModel):
    category_name: str | None = Field(default=None, min_length=1, max_length=80, strip_whitespace=True)
    sort_order: int | None = Field(default=None, ge=0, le=10000)
    is_active: bool | None = None


class ProductCreateIn(BaseModel):
    category_id: int | None = None
    product_name: str = Field(min_length=1, max_length=150, strip_whitespace=True)
    description: str | None = Field(default=None, max_length=4000)
    price: Decimal = Field(ge=0, max_digits=10, decimal_places=2)
    unit: str = Field(min_length=1, max_length=20, strip_whitespace=True)
    min_quantity: Decimal = Field(default=Decimal("1"), gt=0, max_digits=10, decimal_places=3)
    quantity_step: Decimal = Field(default=Decimal("1"), gt=0, max_digits=10, decimal_places=3)
    is_available: bool = True
    sort_order: int = Field(default=0, ge=0, le=10000)


class ProductUpdateIn(BaseModel):
    category_id: int | None = None
    product_name: str | None = Field(default=None, min_length=1, max_length=150, strip_whitespace=True)
    description: str | None = Field(default=None, max_length=4000)
    price: Decimal | None = Field(default=None, ge=0, max_digits=10, decimal_places=2)
    unit: str | None = Field(default=None, min_length=1, max_length=20, strip_whitespace=True)
    min_quantity: Decimal | None = Field(default=None, gt=0, max_digits=10, decimal_places=3)
    quantity_step: Decimal | None = Field(default=None, gt=0, max_digits=10, decimal_places=3)
    sort_order: int | None = Field(default=None, ge=0, le=10000)


class ProductAvailabilityIn(BaseModel):
    is_available: bool

