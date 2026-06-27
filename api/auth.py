"""Authentication helpers for API-key and JWT protected endpoints."""
import os
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import Depends, HTTPException, Security, status
from fastapi.security import APIKeyHeader, OAuth2PasswordBearer
from jose import JWTError, jwt


api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)


def _unauthorized(detail: str = "Invalid or missing credentials") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def _jwt_secret() -> str:
    secret = os.getenv("JWT_SECRET")
    if not secret:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="JWT_SECRET is not configured",
        )
    return secret


def _jwt_algorithm() -> str:
    return os.getenv("JWT_ALGORITHM", "HS256")


def _valid_api_key() -> str | None:
    return os.getenv("API_KEY_VALID")


def _check_api_key(api_key: str | None) -> str:
    expected = _valid_api_key()
    if not api_key or not expected or api_key != expected:
        raise _unauthorized()
    return api_key


def _decode_jwt(token: str | None) -> dict[str, Any]:
    if not token:
        raise _unauthorized()
    try:
        payload = jwt.decode(token, _jwt_secret(), algorithms=[_jwt_algorithm()])
    except JWTError:
        raise _unauthorized() from None
    return payload


def verify_api_key(api_key: str | None = Security(api_key_header)) -> str:
    """Validate X-API-Key against API_KEY_VALID."""
    return _check_api_key(api_key)


def verify_jwt(token: str | None = Depends(oauth2_scheme)) -> dict[str, Any]:
    """Decode and validate a JWT bearer token."""
    return _decode_jwt(token)


def create_access_token(subject: str, expires_minutes: int = 60) -> str:
    """Issue an HS256 JWT for a subject."""
    expires = datetime.now(timezone.utc) + timedelta(minutes=expires_minutes)
    payload = {"sub": subject, "exp": int(expires.timestamp())}
    return jwt.encode(payload, _jwt_secret(), algorithm=_jwt_algorithm())


async def verify_api_key_or_jwt(
    api_key: str | None = Security(api_key_header),
    token: str | None = Depends(oauth2_scheme),
) -> dict[str, Any]:
    """Accept either a valid service API key or a valid JWT."""
    if api_key:
        try:
            _check_api_key(api_key)
            return {"auth_type": "api_key"}
        except HTTPException:
            if not token:
                raise

    if token:
        return _decode_jwt(token)

    raise _unauthorized()


async def verify_admin_jwt(
    api_key: str | None = Security(api_key_header),
    token: str | None = Depends(oauth2_scheme),
) -> dict[str, Any]:
    """Require JWT for admin routes; valid API keys are the wrong scope."""
    if token:
        return _decode_jwt(token)

    expected = _valid_api_key()
    if api_key and expected and api_key == expected:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient scope",
        )

    raise _unauthorized()
