import pytest
from pydantic import ValidationError

from app.core.config import Settings


@pytest.mark.parametrize("source", ["env", "dotenv"])
@pytest.mark.parametrize(("raw", "expected"), [
    ("https://custom.example, https://app.example,", ["https://custom.example", "https://app.example"]),
    ('["https://custom.example", "http://localhost:3001"]', ["https://custom.example", "http://localhost:3001"]),
    ("", []),
])
def test_backend_cors_origins_settings_sources(source, raw, expected, monkeypatch, tmp_path):
    monkeypatch.delenv("BACKEND_CORS_ORIGINS", raising=False)
    env_file = None
    if source == "env":
        monkeypatch.setenv("BACKEND_CORS_ORIGINS", raw)
    else:
        env_file = tmp_path / ".env"
        env_file.write_text(f"BACKEND_CORS_ORIGINS='{raw}'\n", encoding="utf-8")

    assert Settings(_env_file=env_file).BACKEND_CORS_ORIGINS == expected


def test_backend_cors_rejects_malformed_json_from_environment(monkeypatch):
    monkeypatch.setenv("BACKEND_CORS_ORIGINS", '["https://custom.example",]')

    with pytest.raises(ValidationError, match="BACKEND_CORS_ORIGINS"):
        Settings(_env_file=None)
