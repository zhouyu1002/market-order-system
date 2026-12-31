from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    app_name: str = "Market Order System API"
    api_prefix: str = "/api/v1"
    database_url: str = "postgresql+psycopg://market_app:change-me@localhost:5432/market_order_system"
    secret_key: str = "CHANGE_THIS_SECRET_KEY_BEFORE_DEPLOYMENT"
    access_token_minutes: int = 60 * 8
    image_storage_dir: str = "media"
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

settings = Settings()

