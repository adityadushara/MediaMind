import base64
import hashlib
import hmac
import json
import logging
import math
import time
from typing import Any
from urllib.parse import urlsplit
from uuid import UUID

import httpx
from fastapi import Depends, Header, HTTPException, Query, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import settings

logger = logging.getLogger(__name__)
security_scheme = HTTPBearer(auto_error=False)


class AuthenticatedUser:
    def __init__(self, user_id: str, email: str | None = None, role: str = "authenticated"):
        self.id = user_id
        self.email = email
        self.role = role


def _decode_base64_segment(segment: str) -> bytes:
    return base64.urlsafe_b64decode(segment + "=" * (-len(segment) % 4))


def decode_jwt_token(token: str, secret: str) -> tuple[dict[str, Any], dict[str, Any]]:
    encoded_header, encoded_payload, signature = token.split(".")
    header = json.loads(_decode_base64_segment(encoded_header))
    if header.get("alg") != "HS256" or not secret:
        raise ValueError("Unsupported JWT authentication")

    signing_input = f"{encoded_header}.{encoded_payload}".encode()
    expected_sig = hmac.new(secret.encode(), signing_input, hashlib.sha256).digest()
    if not hmac.compare_digest(_decode_base64_segment(signature), expected_sig):
        raise ValueError("JWT signature verification failed")

    payload = json.loads(_decode_base64_segment(encoded_payload))
    exp = payload.get("exp")
    if type(exp) not in (int, float) or not math.isfinite(exp) or time.time() >= exp:
        raise ValueError("JWT token has expired or has no valid expiry")
    return header, payload


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(security_scheme),
    token: str | None = Query(None),
    x_dev_user_id: str | None = Header(None, alias="X-Dev-User-Id"),
) -> AuthenticatedUser:
    unauthorized = HTTPException(401, "Missing or invalid authentication credentials")
    legacy_media = request.method == "GET" and request.url.path.startswith("/api/v1/assets/media/")
    raw_token = credentials.credentials if credentials else (token if legacy_media else None)
    supabase_url = settings.SUPABASE_URL.rstrip("/")
    auth_key = settings.SUPABASE_ANON_KEY
    origin = urlsplit(supabase_url)
    loopback = {"localhost", "127.0.0.1", "::1"}
    supabase_configured = (
        origin.hostname
        and (origin.scheme == "https" or (
            settings.ENVIRONMENT == "development" and origin.scheme == "http" and origin.hostname in loopback
        ))
        and auth_key and "placeholder" not in auth_key
        and "placeholder" not in supabase_url and "your-project" not in supabase_url
    )
    local_fixture = (
        settings.ENABLE_LOCAL_DEV_AUTH and settings.ENVIRONMENT == "development"
        and settings.DATABASE_URL.startswith("sqlite:")
        and request.client and request.client.host in {"127.0.0.1", "::1"}
        and not supabase_configured
    )

    if raw_token:
        try:
            if supabase_configured:
                async with httpx.AsyncClient(timeout=5.0) as client:
                    response = await client.get(
                        f"{supabase_url}/auth/v1/user",
                        headers={"apikey": auth_key, "Authorization": f"Bearer {raw_token}"},
                    )
                if response.status_code in (400, 401, 403):
                    raise unauthorized
                response.raise_for_status()
                payload = response.json()
                subject = payload["id"]
            elif local_fixture and settings.SUPABASE_JWT_SECRET:
                _, payload = decode_jwt_token(raw_token, secret=settings.SUPABASE_JWT_SECRET)
                subject = payload["sub"]
            else:
                raise HTTPException(503, "Authentication is not configured")
            if payload.get("role") != "authenticated":
                raise unauthorized
            return AuthenticatedUser(user_id=str(UUID(subject)), email=payload.get("email"))
        except httpx.HTTPError:
            logger.warning("Supabase Auth verification is unavailable")
            raise HTTPException(503, "Authentication is temporarily unavailable") from None
        except (KeyError, ValueError, AttributeError, TypeError):
            raise unauthorized from None

    if local_fixture and "authorization" not in request.headers and token is None:
        try:
            dev_id = str(UUID(x_dev_user_id)) if x_dev_user_id else "00000000-0000-0000-0000-000000000001"
        except ValueError:
            raise unauthorized from None
        return AuthenticatedUser(user_id=dev_id, email="dev@mediamind.local")
    raise unauthorized
