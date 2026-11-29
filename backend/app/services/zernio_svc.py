from __future__ import annotations

import json
import mimetypes
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
from zernio import Zernio

from app.config import MUSIC_DIR, settings

SUPPORTED_SOCIAL_PLATFORMS: list[dict[str, Any]] = [
    {
        "id": "instagram",
        "name": "Instagram",
        "short": "IG",
        "color": "#E1306C",
        "supports_video": True,
        "supports_text": False,
        "available": True,
        "note": "Reels (9:16 MP4 default) & Carousels (images + music)",
    },
    {
        "id": "youtube",
        "name": "YouTube",
        "short": "YT",
        "color": "#FF0000",
        "supports_video": True,
        "supports_text": False,
        "available": True,
        "note": "YouTube Shorts (9:16 MP4)",
    },
    {
        "id": "tiktok",
        "name": "TikTok",
        "short": "TT",
        "color": "#FF0050",
        "supports_video": True,
        "supports_text": False,
        "available": True,
        "note": "9:16 short-form video",
    },
    {
        "id": "linkedin",
        "name": "LinkedIn",
        "short": "IN",
        "color": "#0A66C2",
        "supports_video": True,
        "supports_text": True,
        "available": True,
        "note": "Native video & editorial posts",
    },
    {
        "id": "twitter",
        "name": "X (Twitter)",
        "short": "X",
        "color": "#E4E4E7",
        "supports_video": True,
        "supports_text": True,
        "available": True,
        "note": "Videos, posts & threads (prepaid X API balance)",
    },
    {
        "id": "threads",
        "name": "Threads",
        "short": "TH",
        "color": "#D4D4D8",
        "supports_video": True,
        "supports_text": True,
        "available": True,
        "note": "Short video & text posts",
    },
    {
        "id": "bluesky",
        "name": "Bluesky",
        "short": "BS",
        "color": "#38BDF8",
        "supports_video": True,
        "supports_text": True,
        "available": True,
        "note": "Video & text posts",
    },
    {
        "id": "facebook",
        "name": "Facebook",
        "short": "FB",
        "color": "#1877F2",
        "supports_video": True,
        "supports_text": True,
        "available": True,
        "note": "Reels & Page posts",
    },
    {
        "id": "pinterest",
        "name": "Pinterest",
        "short": "PI",
        "color": "#E60023",
        "supports_video": True,
        "supports_text": False,
        "available": True,
        "note": "Video & cover pins",
    },
    {
        "id": "reddit",
        "name": "Reddit",
        "short": "RD",
        "color": "#FF4500",
        "supports_video": False,
        "supports_text": True,
        "available": False,
        "note": "Temporarily disabled upstream by Reddit third-party API restrictions",
    },
]

_MUSIC_ATTRIBUTIONS_CACHE: dict[str, str] | None = None


def is_configured() -> bool:
    return bool(settings.zernio_api_key)


def _get_client() -> Zernio:
    if not settings.zernio_api_key:
        raise RuntimeError("ZERNIO_API_KEY is not configured in .env")
    return Zernio(api_key=settings.zernio_api_key)


def _enum_val(v: Any) -> Any:
    if v is None:
        return None
    if hasattr(v, "value"):
        return v.value
    if isinstance(v, datetime):
        return v.isoformat()
    return v


def _music_attribution_for(track_filename: str | None) -> str | None:
    global _MUSIC_ATTRIBUTIONS_CACHE
    if not track_filename:
        return None
    if _MUSIC_ATTRIBUTIONS_CACHE is None:
        _MUSIC_ATTRIBUTIONS_CACHE = {}
        cat_path = MUSIC_DIR / "catalog.json"
        if cat_path.exists():
            try:
                items = json.loads(cat_path.read_text(encoding="utf-8"))
                for item in items:
                    fn = item.get("filename")
                    attr = item.get("attribution")
                    if fn and attr:
                        _MUSIC_ATTRIBUTIONS_CACHE[fn] = attr
            except Exception:
                pass
    return _MUSIC_ATTRIBUTIONS_CACHE.get(track_filename)


def _serialize_account(acc: Any) -> dict[str, Any]:
    if isinstance(acc, dict):
        return {
            "id": str(acc.get("_id") or acc.get("id") or ""),
            "platform": str(_enum_val(acc.get("platform")) or ""),
            "username": acc.get("username") or acc.get("handle") or "",
            "display_name": acc.get("displayName") or acc.get("name") or acc.get("username") or "",
            "profile_picture": acc.get("profilePicture") or acc.get("avatar") or None,
            "is_active": bool(acc.get("isActive", True)),
            "profile_id": str(acc.get("profileId") or ""),
        }
    acc_id = getattr(acc, "field_id", None) or getattr(acc, "id", None) or ""
    profile_id = getattr(acc, "profile_id", None) or getattr(acc, "profileId", None) or ""
    if hasattr(profile_id, "field_id"):
        profile_id = getattr(profile_id, "field_id", "")
    elif isinstance(profile_id, dict):
        profile_id = profile_id.get("_id") or profile_id.get("id") or ""
    return {
        "id": str(acc_id),
        "platform": str(_enum_val(getattr(acc, "platform", "")) or ""),
        "username": getattr(acc, "username", None) or "",
        "display_name": (
            getattr(acc, "display_name", None)
            or getattr(acc, "displayName", None)
            or getattr(acc, "username", None)
            or ""
        ),
        "profile_picture": (
            getattr(acc, "profile_picture", None)
            or getattr(acc, "profilePicture", None)
        ),
        "is_active": bool(getattr(acc, "is_active", True)),
        "profile_id": str(profile_id or ""),
    }


def _normalize_platform_post_url(platform: str, url: str | None) -> str | None:
    if not url or not isinstance(url, str):
        return url
    cleaned = url.strip()
    if not cleaned:
        return None
    if platform.lower() == "youtube" or "youtube.com" in cleaned.lower() or "youtu.be" in cleaned.lower():
        try:
            parsed = urlparse(cleaned)
            host = (parsed.netloc or "").lower()
            video_id: str | None = None
            if host in {"youtu.be", "www.youtu.be"}:
                video_id = parsed.path.strip("/").split("/")[0] or None
            elif host.endswith("youtube.com"):
                path = parsed.path.rstrip("/")
                if path == "/watch":
                    video_id = (parse_qs(parsed.query).get("v") or [None])[0]
                elif path.startswith("/shorts/"):
                    video_id = path[len("/shorts/") :].split("/")[0] or None
            if video_id:
                return f"https://www.youtube.com/shorts/{video_id}"
        except Exception:
            pass
    return cleaned


def _serialize_post(post: Any) -> dict[str, Any]:
    raw = post.model_dump(by_alias=True, mode="json") if hasattr(post, "model_dump") else dict(post)
    platforms_out: list[dict[str, Any]] = []
    for p in raw.get("platforms") or []:
        if not isinstance(p, dict):
            continue
        acc = p.get("accountId")
        acc_id = acc.get("_id") if isinstance(acc, dict) else acc
        acc_user = acc.get("username") if isinstance(acc, dict) else p.get("username")
        plat_name = str(_enum_val(p.get("platform")) or "")
        platforms_out.append(
            {
                "platform": plat_name,
                "account_id": str(acc_id or ""),
                "username": acc_user or "",
                "status": str(_enum_val(p.get("status")) or ""),
                "platform_post_id": p.get("platformPostId"),
                "platform_post_url": _normalize_platform_post_url(plat_name, p.get("platformPostUrl")),
                "error_message": p.get("errorMessage"),
                "published_at": p.get("publishedAt"),
            }
        )
    return {
        "id": str(raw.get("_id") or raw.get("id") or ""),
        "title": raw.get("title") or "",
        "content": raw.get("content") or "",
        "status": str(_enum_val(raw.get("status")) or ""),
        "scheduled_for": raw.get("scheduledFor"),
        "timezone": raw.get("timezone") or "UTC",
        "created_at": raw.get("createdAt"),
        "updated_at": raw.get("updatedAt"),
        "media_items": raw.get("mediaItems") or [],
        "hashtags": raw.get("hashtags") or [],
        "platforms": platforms_out,
    }


async def get_default_profile() -> dict[str, Any] | None:
    if not is_configured():
        return None
    client = _get_client()
    res = await client.profiles.alist()
    profiles = getattr(res, "profiles", None) or []
    if not profiles:
        return None
    chosen = next((p for p in profiles if getattr(p, "is_default", False)), profiles[0])
    raw = chosen.model_dump(by_alias=True, mode="json") if hasattr(chosen, "model_dump") else dict(chosen)
    return {
        "id": str(raw.get("_id") or raw.get("id") or ""),
        "name": raw.get("name") or "Default",
        "is_default": bool(raw.get("isDefault", True)),
        "account_count": int(raw.get("accountCount") or 0),
    }


async def list_accounts(platform: str | None = None) -> list[dict[str, Any]]:
    if not is_configured():
        return []
    client = _get_client()
    res = await client.accounts.alist(platform=platform)
    accounts = getattr(res, "accounts", None) or []
    return [_serialize_account(a) for a in accounts]


async def get_zernio_status() -> dict[str, Any]:
    if not is_configured():
        return {
            "configured": False,
            "profile": None,
            "accounts": [],
            "supported_platforms": SUPPORTED_SOCIAL_PLATFORMS,
            "dashboard_url": "https://zernio.com",
        }
    try:
        profile = await get_default_profile()
        accounts = await list_accounts()
        return {
            "configured": True,
            "profile": profile,
            "accounts": accounts,
            "supported_platforms": SUPPORTED_SOCIAL_PLATFORMS,
            "dashboard_url": "https://zernio.com",
        }
    except Exception as exc:
        return {
            "configured": True,
            "error": str(exc),
            "profile": None,
            "accounts": [],
            "supported_platforms": SUPPORTED_SOCIAL_PLATFORMS,
            "dashboard_url": "https://zernio.com",
        }


async def get_connect_url(
    platform: str,
    redirect_url: str | None = None,
    profile_id: str | None = None,
) -> dict[str, Any]:
    client = _get_client()
    pid = profile_id
    if not pid:
        prof = await get_default_profile()
        if not prof or not prof.get("id"):
            raise RuntimeError("No Zernio profile found for this API key")
        pid = prof["id"]

    kwargs: dict[str, Any] = {}
    if redirect_url:
        kwargs["redirect_url"] = redirect_url

    res = await client.connect.aget_connect_url(
        platform=platform,
        profile_id=pid,
        **kwargs,
    )
    auth_url = (
        res.get("authUrl")
        or res.get("url")
        or res.get("connectUrl")
        if isinstance(res, dict)
        else getattr(res, "auth_url", None)
    )
    if not auth_url:
        raise RuntimeError(f"Zernio did not return an authUrl for '{platform}'")
    return {
        "platform": platform,
        "profile_id": pid,
        "auth_url": auth_url,
    }


async def upload_local_media(
    file_path: Path,
    content_type: str | None = None,
) -> dict[str, Any]:
    if not file_path.exists():
        raise FileNotFoundError(f"Media file not found: {file_path.name}")

    ct = content_type or mimetypes.guess_type(str(file_path))[0] or "application/octet-stream"
    file_bytes = file_path.read_bytes()
    size = len(file_bytes)

    client = _get_client()
    presign = await client.media.aget_media_presigned_url(
        filename=file_path.name,
        content_type=ct,
        size=size,
    )
    upload_url = presign.get("uploadUrl")
    public_url = presign.get("publicUrl")
    if not upload_url or not public_url:
        raise RuntimeError("Zernio presigned upload did not return uploadUrl/publicUrl")

    async with httpx.AsyncClient(timeout=httpx.Timeout(240.0, connect=20.0)) as http:
        put_resp = await http.put(
            upload_url,
            content=file_bytes,
            headers={"Content-Type": ct},
        )
        put_resp.raise_for_status()

    media_type = "video" if ct.startswith("video/") else "image"
    return {
        "type": media_type,
        "url": public_url,
        "filename": file_path.name,
        "content_type": ct,
        "size": size,
    }


async def list_posts(limit: int = 20, status: str | None = None) -> list[dict[str, Any]]:
    if not is_configured():
        return []
    client = _get_client()
    kwargs: dict[str, Any] = {"limit": max(1, min(limit, 50))}
    if status:
        kwargs["status"] = status
    res = await client.posts.alist(**kwargs)
    posts = getattr(res, "posts", None) or []
    return [_serialize_post(p) for p in posts]


async def delete_post(post_id: str) -> dict[str, Any]:
    client = _get_client()
    res = await client.posts.adelete(post_id)
    if hasattr(res, "model_dump"):
        return res.model_dump(by_alias=True, mode="json")
    return {"deleted": True, "id": post_id}


async def create_social_post(
    *,
    content: str,
    platforms: list[dict[str, Any]],
    title: str | None = None,
    media_items: list[dict[str, Any]] | None = None,
    publish_now: bool = False,
    scheduled_for: str | None = None,
    is_draft: bool = False,
    timezone_name: str = "UTC",
    hashtags: list[str] | None = None,
    tags: list[str] | None = None,
    metadata: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if not is_draft and not platforms:
        raise ValueError(
            "Select at least one connected social account to publish or schedule (or save as a Zernio draft)."
        )

    client = _get_client()

    tiktok_settings: dict[str, Any] | None = None
    has_tiktok = any(str(p.get("platform", "")).lower() == "tiktok" for p in platforms)
    if has_tiktok:
        tiktok_settings = {
            "privacy_level": "PUBLIC_TO_EVERYONE",
            "allow_comment": True,
            "allow_duet": True,
            "allow_stitch": True,
            "content_preview_confirmed": True,
            "express_consent_given": True,
        }

    # Normalize platform target dicts to camelCase expected by Zernio API
    has_single_video = bool(
        media_items
        and len(media_items) == 1
        and str(media_items[0].get("type", "")).lower() == "video"
    )
    norm_platforms: list[dict[str, Any]] = []
    for p in platforms:
        plat_name = str(p["platform"]).lower()
        entry: dict[str, Any] = {
            "platform": plat_name,
            "accountId": p.get("accountId") or p.get("account_id"),
        }
        if p.get("customContent") or p.get("custom_content"):
            entry["customContent"] = p.get("customContent") or p.get("custom_content")
        spec = dict(p.get("platformSpecificData") or p.get("platform_specific_data") or {})
        if plat_name == "youtube":
            spec.setdefault("title", (title or content.splitlines()[0] or "VectorReel Short")[:100])
            spec.setdefault("visibility", "public")
            spec.setdefault("madeForKids", False)
        elif plat_name == "instagram":
            # Default video uploads to Instagram Reels (shared to main feed grid).
            # Note: Zernio/Late only accepts contentType="story"; leaving contentType unset
            # automatically publishes 1 video as an Instagram Reel and 2+ images as a Carousel.
            if spec.get("contentType") in ("reel", "reels", "carousel", "feed", ""):
                spec.pop("contentType", None)
            if has_single_video and spec.get("contentType") != "story":
                spec.setdefault("shareToFeed", True)
        if spec:
            entry["platformSpecificData"] = spec
        norm_platforms.append(entry)

    res = await client.posts.acreate(
        content=content,
        platforms=norm_platforms,
        title=title or None,
        media_items=media_items or None,
        scheduled_for=scheduled_for if (scheduled_for and not publish_now and not is_draft) else None,
        publish_now=bool(publish_now and not is_draft),
        is_draft=bool(is_draft),
        timezone=timezone_name or "UTC",
        hashtags=hashtags or None,
        tags=tags or None,
        metadata=metadata or None,
        tiktok_settings=tiktok_settings,
    )
    post_obj = getattr(res, "post", None)
    serialized = _serialize_post(post_obj) if post_obj is not None else {}
    return {
        "message": getattr(res, "message", None) or "Post created in Zernio",
        "post": serialized,
    }


def build_reel_caption(
    *,
    caption: str | None,
    fallback_caption: str,
    hashtags: list[str] | None = None,
    music_enabled: bool = False,
    music_track: str | None = None,
    include_music_credit: bool = True,
) -> str:
    base = (caption if caption is not None else fallback_caption).strip()
    parts: list[str] = [base] if base else []
    clean_tags = [h.lstrip("#").strip() for h in (hashtags or []) if h.strip()]
    if clean_tags:
        tag_line = " ".join(f"#{h}" for h in clean_tags)
        if tag_line.lower() not in base.lower():
            parts.append(tag_line)
    if include_music_credit and music_enabled and music_track:
        credit = _music_attribution_for(music_track)
        if credit and credit.lower() not in base.lower():
            parts.append(f"Music: {credit}")
    return "\n\n".join(parts).strip()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()
