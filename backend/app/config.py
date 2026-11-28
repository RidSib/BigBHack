from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = BACKEND_DIR / "data" / "reels"
MUSIC_DIR = BACKEND_DIR / "assets" / "music"
DATA_DIR.mkdir(parents=True, exist_ok=True)
MUSIC_DIR.mkdir(parents=True, exist_ok=True)

load_dotenv(ROOT_DIR / ".env", override=True)


class Settings:
    espresso_api_key: str = os.environ.get("ESPRESSO_API_KEY", "").strip()
    espresso_base_url: str = os.environ.get(
        "ESPRESSO_BASE_URL",
        "https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1",
    ).rstrip("/")
    gemini_api_key: str = os.environ.get("GEMINI_API_KEY", "").strip()
    gemini_model: str = os.environ.get("GEMINI_MODEL", "gemini-4-hydrogen").strip()
    gradium_api_key: str = os.environ.get("GRADIUM_API_KEY", "").strip()
    gradium_voice_id: str = os.environ.get("GRADIUM_VOICE_ID", "YTpq7expH9539ERJ").strip()
    tavily_api_key: str = os.environ.get("TAVILY_API_KEY", "").strip()
    zernio_api_key: str = os.environ.get("ZERNIO_API_KEY", "").strip()
    clickhouse_host: str = os.environ.get("CLICKHOUSE_HOST", "").strip()
    clickhouse_port: int = int(os.environ.get("CLICKHOUSE_PORT", "8443").strip() or "8443")
    clickhouse_user: str = os.environ.get("CLICKHOUSE_USER", "default").strip() or "default"
    clickhouse_password: str = os.environ.get("CLICKHOUSE_PASSWORD", "").strip()
    clickhouse_database: str = os.environ.get("CLICKHOUSE_DATABASE", "default").strip() or "default"


settings = Settings()
