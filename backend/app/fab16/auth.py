from __future__ import annotations

import base64
import hashlib
import json
import os
import secrets
from pathlib import Path
from typing import Any

import jwt
from fastapi import HTTPException, Request
from pydantic import BaseModel

from app.config import BACKEND_DIR

KEYS_FILE = BACKEND_DIR / "data" / "brands" / "_mcp_keys.json"
KEYS_FILE.parent.mkdir(parents=True, exist_ok=True)

_JWKS_CLIENT: jwt.PyJWKClient | None = None


class AuthIdentity(BaseModel):
    authenticated: bool = False
    method: str = "anonymous"  # "clerk_jwt" | "mcp_api_key" | "anonymous"
    user_id: str | None = None
    org_id: str | None = None
    email: str | None = None
    key_id: str | None = None


class McpApiKeyRecord(BaseModel):
    id: str
    name: str
    prefix: str
    key_hash: str
    owner_id: str | None = None
    org_id: str | None = None
    created_at: str


def _derive_clerk_jwks_url() -> str | None:
    explicit = os.environ.get("CLERK_JWKS_URL", "").strip()
    if explicit:
        return explicit
    pk = os.environ.get("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "").strip()
    if not pk or "_" not in pk:
        return None
    parts = pk.split("_")
    b64_part = parts[-1]
    pad = "=" * ((4 - len(b64_part) % 4) % 4)
    try:
        domain = base64.b64decode(b64_part + pad).decode("utf-8").rstrip("$")
        if domain and "." in domain:
            return f"https://{domain}/.well-known/jwks.json"
    except Exception:
        pass
    return None


def _get_jwks_client() -> jwt.PyJWKClient | None:
    global _JWKS_CLIENT
    if _JWKS_CLIENT is not None:
        return _JWKS_CLIENT
    url = _derive_clerk_jwks_url()
    if not url:
        return None
    _JWKS_CLIENT = jwt.PyJWKClient(url, cache_keys=True, lifespan=3600)
    return _JWKS_CLIENT


def _hash_key(raw_key: str) -> str:
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


def _load_keys() -> list[McpApiKeyRecord]:
    # Prefer Firestore when enabled, fallback to local file
    if os.environ.get("GCP_FIRESTORE_ENABLED", "").strip() in ("1", "true", "yes"):
        try:
            from app.fab16.storage import get_firestore_client

            db = get_firestore_client()
            if db is not None:
                docs = db.collection("fab16_api_keys").stream()
                return [McpApiKeyRecord.model_validate(d.to_dict()) for d in docs]
        except Exception:
            pass
    if not KEYS_FILE.exists():
        return []
    try:
        raw = json.loads(KEYS_FILE.read_text(encoding="utf-8"))
        return [McpApiKeyRecord.model_validate(x) for x in raw]
    except Exception:
        return []


def _save_keys(keys: list[McpApiKeyRecord]) -> None:
    KEYS_FILE.write_text(
        json.dumps([k.model_dump() for k in keys], indent=2),
        encoding="utf-8",
    )


def create_mcp_api_key(name: str, ident: AuthIdentity) -> dict[str, Any]:
    from app.fab16.storage import get_firestore_client, now_iso

    raw_secret = f"fab16_live_{secrets.token_urlsafe(24)}"
    rec = McpApiKeyRecord(
        id=f"key_{secrets.token_hex(6)}",
        name=(name or "MCP Agent Key").strip()[:60],
        prefix=raw_secret[:18] + "...",
        key_hash=_hash_key(raw_secret),
        owner_id=ident.user_id,
        org_id=ident.org_id,
        created_at=now_iso(),
    )
    keys = _load_keys()
    keys.insert(0, rec)
    _save_keys(keys)
    db = get_firestore_client()
    if db is not None:
        try:
            db.collection("fab16_api_keys").document(rec.id).set(rec.model_dump())
        except Exception:
            pass
    return {"key": raw_secret, "record": rec.model_dump(exclude={"key_hash"})}


def list_mcp_api_keys(ident: AuthIdentity) -> list[dict[str, Any]]:
    keys = _load_keys()
    if ident.authenticated and ident.user_id:
        keys = [
            k
            for k in keys
            if k.owner_id == ident.user_id or (ident.org_id and k.org_id == ident.org_id) or k.owner_id is None
        ]
    return [k.model_dump(exclude={"key_hash"}) for k in keys]


def revoke_mcp_api_key(key_id: str, ident: AuthIdentity) -> bool:
    from app.fab16.storage import get_firestore_client

    keys = _load_keys()
    remaining = [k for k in keys if k.id != key_id]
    if len(remaining) == len(keys):
        return False
    _save_keys(remaining)
    db = get_firestore_client()
    if db is not None:
        try:
            db.collection("fab16_api_keys").document(key_id).delete()
        except Exception:
            pass
    return True


def verify_token_string(token: str) -> AuthIdentity | None:
    token = (token or "").strip()
    if not token:
        return None

    # 1. Scoped Fab16 MCP API key
    if token.startswith("fab16_"):
        h = _hash_key(token)
        for rec in _load_keys():
            if secrets.compare_digest(rec.key_hash, h):
                return AuthIdentity(
                    authenticated=True,
                    method="mcp_api_key",
                    user_id=rec.owner_id,
                    org_id=rec.org_id,
                    key_id=rec.id,
                )
        return None

    # 2. Clerk Session JWT via JWKS
    jwks = _get_jwks_client()
    if jwks is None:
        return None
    try:
        signing_key = jwks.get_signing_key_from_jwt(token)
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],
            options={"verify_aud": False},
        )
        org_claim = claims.get("org_id") or (
            claims.get("o", {}).get("id") if isinstance(claims.get("o"), dict) else None
        )
        return AuthIdentity(
            authenticated=True,
            method="clerk_jwt",
            user_id=claims.get("sub"),
            org_id=org_claim,
            email=claims.get("email"),
        )
    except Exception:
        return None


def resolve_request_auth(request: Request) -> AuthIdentity:
    auth_header = request.headers.get("Authorization", "")
    token = ""
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
    elif request.headers.get("X-Fab16-Key"):
        token = request.headers.get("X-Fab16-Key", "").strip()
    elif request.query_params.get("token"):
        token = request.query_params.get("token", "").strip()

    if token:
        verified = verify_token_string(token)
        if verified:
            return verified
        if os.environ.get("FAB16_REQUIRE_AUTH", "").strip() in ("1", "true", "yes"):
            raise HTTPException(status_code=401, detail="Invalid or expired credentials")

    if os.environ.get("FAB16_REQUIRE_AUTH", "").strip() in ("1", "true", "yes"):
        raise HTTPException(status_code=401, detail="Authentication required")

    return AuthIdentity(authenticated=False, method="anonymous")
