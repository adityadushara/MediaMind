import base64
import hashlib
import hmac
import json
import time
import pytest
import httpx
from fastapi.testclient import TestClient
from app.core.config import settings
from app.core import security
from app.core.security import decode_jwt_token
from app.main import app


def create_signed_token(payload: dict, secret: str) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    h_bytes = base64.urlsafe_b64encode(json.dumps(header).encode()).decode().rstrip("=")
    p_bytes = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
    signing_input = f"{h_bytes}.{p_bytes}".encode("utf-8")
    sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    sig_bytes = base64.urlsafe_b64encode(sig).decode().rstrip("=")
    return f"{h_bytes}.{p_bytes}.{sig_bytes}"


def test_auth_me_endpoint_dev_mode(client):
    # In development mode, request without token uses dev user fallback
    response = client.get("/api/v1/auth/me")
    assert response.status_code == 200
    data = response.json()
    assert "id" in data
    assert data["role"] == "authenticated"


def test_auth_me_with_custom_dev_header(client):
    custom_id = "11111111-2222-3333-4444-555555555555"
    response = client.get("/api/v1/auth/me", headers={"X-Dev-User-Id": custom_id})
    assert response.status_code == 200
    data = response.json()
    assert data["id"] == custom_id


def test_jwt_signature_verification():
    secret = "test-supabase-jwt-secret-key-12345"
    payload = {
        "sub": "user-valid-123",
        "email": "user@test.com",
        "exp": time.time() + 3600
    }
    token = create_signed_token(payload, secret)

    # Valid token & secret
    _, verified_payload = decode_jwt_token(token, secret=secret)
    assert verified_payload["sub"] == "user-valid-123"

    # Forged token (wrong secret)
    with pytest.raises(ValueError, match="JWT signature verification failed"):
        decode_jwt_token(token, secret="wrong-secret-key")

    # Expired token
    expired_payload = {
        "sub": "user-expired",
        "exp": time.time() - 100
    }
    expired_token = create_signed_token(expired_payload, secret)
    with pytest.raises(ValueError, match="JWT token has expired"):
        decode_jwt_token(expired_token, secret=secret)


def test_production_mode_rejects_unauthenticated_and_dev_header(client):
    # Temporarily simulate production environment
    original_env = settings.ENVIRONMENT
    settings.ENVIRONMENT = "production"
    try:
        # Request with dev header must fail with 401 in production
        res = client.get("/api/v1/auth/me", headers={"X-Dev-User-Id": "attacker-id"})
        assert res.status_code == 401
        data = res.json()
        assert "error" in data or "detail" in data
    finally:
        settings.ENVIRONMENT = original_env


def test_cors_origin_validator_supports_csv_and_json():
    from app.core.config import Settings
    s1 = Settings(BACKEND_CORS_ORIGINS="https://app.vercel.app, https://custom.com")
    assert s1.BACKEND_CORS_ORIGINS == ["https://app.vercel.app", "https://custom.com"]

    s2 = Settings(BACKEND_CORS_ORIGINS='["https://json-origin.vercel.app"]')
    assert s2.BACKEND_CORS_ORIGINS == ["https://json-origin.vercel.app"]


def test_database_url_normalizes_postgres_scheme():
    from app.core.config import Settings
    s = Settings(DATABASE_URL="postgres://user:pass@host:5432/dbname")
    assert s.DATABASE_URL == "postgresql://user:pass@host:5432/dbname"


def test_local_identity_requires_opt_in_and_loopback(client, monkeypatch):
    monkeypatch.setattr(settings, "ENABLE_LOCAL_DEV_AUTH", False)
    assert client.get("/api/v1/auth/me").status_code == 401

    monkeypatch.setattr(settings, "ENABLE_LOCAL_DEV_AUTH", True)
    with TestClient(app, client=("192.0.2.10", 50000)) as remote:
        assert remote.get("/api/v1/auth/me").status_code == 401
    assert client.get("/api/v1/auth/me", headers={"Authorization": "Basic fixture"}).status_code == 401
    assert client.get("/api/v1/auth/me", params={"token": "fixture"}).status_code == 401


def test_supabase_auth_controls_identity_in_every_environment(client, monkeypatch):
    owner = "11111111-2222-3333-4444-555555555555"
    monkeypatch.setattr(settings, "SUPABASE_URL", "https://auth.example.test")
    monkeypatch.setattr(settings, "SUPABASE_ANON_KEY", "fixture-publishable-key")
    async_client = httpx.AsyncClient
    calls = []

    def verify(request):
        calls.append(request.headers["Authorization"])
        assert request.url == "https://auth.example.test/auth/v1/user"
        assert request.headers["apikey"] == "fixture-publishable-key"
        if calls[-1] == "Bearer denied":
            return httpx.Response(401)
        if calls[-1] == "Bearer unavailable":
            return httpx.Response(503)
        return httpx.Response(200, json={"id": owner, "role": "authenticated"})

    monkeypatch.setattr(security.httpx, "AsyncClient", lambda **kwargs: async_client(
        transport=httpx.MockTransport(verify), **kwargs
    ))
    for environment in ("development", "production"):
        monkeypatch.setattr(settings, "ENVIRONMENT", environment)
        assert client.get("/api/v1/auth/me", headers={"X-Dev-User-Id": owner}).status_code == 401
        accepted = client.get("/api/v1/auth/me", headers={"Authorization": "Bearer fixture"})
        assert accepted.status_code == 200
        assert accepted.json()["id"] == owner
        assert client.get("/api/v1/auth/me", headers={"Authorization": "Bearer denied"}).status_code == 401
        assert client.get("/api/v1/auth/me", headers={"Authorization": "Bearer unavailable"}).status_code == 503
