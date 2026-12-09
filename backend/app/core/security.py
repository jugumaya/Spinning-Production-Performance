"""Supabase Auth JWT cryptographic verification for FastAPI.

Authentication Flow Context:
- Users sign in on the React frontend (`LoginPage.tsx`) directly with Supabase Auth.
- Every protected API request (`utils/api.ts:apiFetch`) sends that JWT in `Authorization: Bearer <token>`.
- This module validates tokens using either Supabase's rotating asymmetric JWKS public keys
  (`ES256` / `RS256` from `{SUPABASE_URL}/auth/v1/.well-known/jwks.json` with in-memory TTL caching)
  or the symmetric `SUPABASE_JWT_SECRET` (`HS256`), verifying expiration, audience, issuer, and role claims.
"""

# Logging, mutex locking, and monotonic clock for JWKS cache TTL checks
import logging
import threading
import time
# Type hints for decoded JWT claim payloads and JWK objects
from typing import Any, Dict, List, Optional

# Synchronous HTTP client fetching Supabase rotating public JWKS keys
import httpx
# python-jose JWT verifier handling ES256/RS256/HS256 signatures
from jose import JWTError, jwt

# Application settings holding SUPABASE_JWKS_URL, ISSUER, AUDIENCE, and JWT_SECRET
from backend.app.core.config import settings

# Security module logger used for key-fetch warnings and configuration hints
logger = logging.getLogger("eurobangla.security")

# Only allow standard Supabase asymmetric (JWKS) and symmetric (shared secret) algorithms.
ALLOWED_ASYMMETRIC_ALGS = {"ES256", "RS256"}
ALLOWED_SYMMETRIC_ALGS = {"HS256"}

# Thread-safe in-memory cache for Supabase JWKS public keys to avoid fetching keys on every API request.
_JWKS_LOCK = threading.Lock()
_JWKS_CACHE: Dict[str, Any] = {
    "url": "",
    "keys": [],
    "fetched_at": 0.0,
}


def clear_jwks_cache() -> None:
    """Clears the in-memory JWKS key cache (useful in tests or key rotation checks)."""
    with _JWKS_LOCK:
        _JWKS_CACHE["url"] = ""
        _JWKS_CACHE["keys"] = []
        _JWKS_CACHE["fetched_at"] = 0.0


def _fetch_jwks_keys(jwks_url: str, force_refresh: bool = False) -> List[Dict[str, Any]]:
    """Fetch Supabase JWKS public keys with TTL caching and stale-cache fallback on transient network failure."""
    if not jwks_url:
        return []

    now = time.monotonic()
    ttl = max(30, int(getattr(settings, "SUPABASE_JWKS_CACHE_TTL_SECONDS", 300) or 300))

    # Return cached keys when fresh and a forced key-rotation refresh was not requested.
    with _JWKS_LOCK:
        if (
            not force_refresh
            and _JWKS_CACHE["url"] == jwks_url
            and _JWKS_CACHE["keys"]
            and (now - float(_JWKS_CACHE["fetched_at"])) < ttl
        ):
            return list(_JWKS_CACHE["keys"])

    try:
        with httpx.Client(timeout=5.0) as client:
            resp = client.get(jwks_url)
            resp.raise_for_status()
            payload = resp.json()
    except Exception as exc:
        logger.warning("Failed to fetch Supabase JWKS from %s: %s", jwks_url, exc)
        # Fall back to the previously cached keys if Supabase's JWKS endpoint is briefly unreachable.
        with _JWKS_LOCK:
            if _JWKS_CACHE["url"] == jwks_url and _JWKS_CACHE["keys"]:
                return list(_JWKS_CACHE["keys"])
        return []

    keys = payload.get("keys") if isinstance(payload, dict) else None
    if not isinstance(keys, list):
        return []

    valid_keys = [k for k in keys if isinstance(k, dict)]
    with _JWKS_LOCK:
        _JWKS_CACHE["url"] = jwks_url
        _JWKS_CACHE["keys"] = valid_keys
        _JWKS_CACHE["fetched_at"] = now
    return valid_keys


def _select_jwk(keys: List[Dict[str, Any]], kid: Optional[str]) -> Optional[Dict[str, Any]]:
    """Match the JWT header's key ID (`kid`) against the downloaded JWK list."""
    if not keys:
        return None
    if kid:
        for key in keys:
            if key.get("kid") == kid:
                return key
        return None
    # When no `kid` header is provided, accept only if there is an unambiguous single key.
    if len(keys) == 1:
        return keys[0]
    return None


def _decode_options() -> Dict[str, Any]:
    """Build strict signature, expiration, audience, issuer, and subject validation flags."""
    return {
        "verify_signature": True,
        "verify_exp": True,
        "verify_aud": bool(settings.SUPABASE_JWT_AUDIENCE),
        "verify_iss": bool(settings.SUPABASE_JWT_ISSUER),
        "require_exp": True,
        "require_sub": True,
    }


def _validate_claims(payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Verify the decoded JWT belongs to an authenticated user (`sub` present and `role` == 'authenticated')."""
    sub = str(payload.get("sub") or "").strip()
    if not sub:
        return None

    # Never accept Supabase anon/service API keys as authenticated end-user tokens.
    jwt_role = str(payload.get("role") or "").strip().lower()
    if jwt_role and jwt_role != "authenticated":
        return None

    return payload


def verify_supabase_jwt(token: str) -> Optional[Dict[str, Any]]:
    """Cryptographically verifies a Supabase-issued JWT access token.

    Returns the verified claims dict if valid, or None if malformed, expired,
    untrusted, or signed with an invalid key/algorithm.
    """
    # Reject non-string, blank, or malformed tokens before touching cryptographic libs
    if not isinstance(token, str):
        return None
    clean_token = token.strip()
    if not clean_token or clean_token.count(".") != 2:
        return None

    # Read unverified JOSE header only to determine signing algorithm (`alg`) and key ID (`kid`)
    try:
        header = jwt.get_unverified_header(clean_token)
    except JWTError:
        return None

    alg = str(header.get("alg") or "").strip().upper()
    kid = str(header.get("kid") or "").strip() or None

    # Build strict verification options locking `algorithms` to the expected key family
    decode_kwargs: Dict[str, Any] = {
        "algorithms": [alg],
        "options": _decode_options(),
    }
    if settings.SUPABASE_JWT_AUDIENCE:
        decode_kwargs["audience"] = settings.SUPABASE_JWT_AUDIENCE
    if settings.SUPABASE_JWT_ISSUER:
        decode_kwargs["issuer"] = settings.SUPABASE_JWT_ISSUER

    # Asymmetric verification path (modern Supabase ES256/RS256 signing keys via JWKS).
    if alg in ALLOWED_ASYMMETRIC_ALGS:
        jwks_url = settings.SUPABASE_JWKS_URL
        if not jwks_url:
            logger.warning("Received %s token but SUPABASE_URL / SUPABASE_JWKS_URL is not configured.", alg)
            return None

        keys = _fetch_jwks_keys(jwks_url, force_refresh=False)
        matching_key = _select_jwk(keys, kid)
        if matching_key is None and kid is not None:
            # Key may have rotated; force a single JWKS refresh.
            keys = _fetch_jwks_keys(jwks_url, force_refresh=True)
            matching_key = _select_jwk(keys, kid)

        if matching_key is None:
            return None

        try:
            payload = jwt.decode(clean_token, matching_key, **decode_kwargs)
        except JWTError:
            return None
        return _validate_claims(payload)

    # Symmetric verification path (legacy Supabase HS256 shared JWT secret).
    if alg in ALLOWED_SYMMETRIC_ALGS:
        jwt_secret = settings.SUPABASE_JWT_SECRET
        if not jwt_secret:
            logger.warning("Received HS256 token but SUPABASE_JWT_SECRET is not configured.")
            return None
        try:
            payload = jwt.decode(clean_token, jwt_secret, **decode_kwargs)
        except JWTError:
            return None
        return _validate_claims(payload)

    # Reject unsupported algorithms such as `none`.
    return None
