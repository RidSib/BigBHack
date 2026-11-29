from __future__ import annotations

import asyncio
import json
import re
from datetime import datetime, timezone
from typing import Any

from app.config import settings
from app.fab16.models import WikiPatchProposal
from app.fab16.storage import list_brands, load_brand, now_iso, save_brand
from app.services.clickhouse_svc import (
    _ch_execute,
    _ch_query_rows,
    _utc_now_str,
    fire_and_forget,
    get_analytics_overview,
    is_clickhouse_configured,
)

_SOCIAL_SCHEMA_LOCK = asyncio.Lock()
_SOCIAL_SCHEMA_READY = False
TRACKED_PLATFORMS = ("youtube", "instagram")


async def ensure_social_schema() -> bool:
    """Idempotently create ClickHouse Cloud tables for YouTube + Instagram + Fab16 telemetry."""
    global _SOCIAL_SCHEMA_READY
    if not is_clickhouse_configured():
        return False
    if _SOCIAL_SCHEMA_READY:
        return True

    async with _SOCIAL_SCHEMA_LOCK:
        if _SOCIAL_SCHEMA_READY:
            return True
        ddls = [
            """
            CREATE TABLE IF NOT EXISTS social_content_map (
                updated_at DateTime64(3) DEFAULT now64(3),
                platform LowCardinality(String),
                post_id String,
                zernio_post_id String DEFAULT '',
                account_id String DEFAULT '',
                account_handle String DEFAULT '',
                post_url String DEFAULT '',
                title String DEFAULT '',
                caption String DEFAULT '',
                thumbnail_url String DEFAULT '',
                media_type LowCardinality(String) DEFAULT 'video',
                published_at DateTime64(3) DEFAULT now64(3),
                brand_id String DEFAULT '',
                brand_name String DEFAULT '',
                schedule_item_id String DEFAULT '',
                pillar_id String DEFAULT '',
                channel LowCardinality(String) DEFAULT '',
                theme LowCardinality(String) DEFAULT '',
                mood LowCardinality(String) DEFAULT '',
                brand_fit_score Float32 DEFAULT 0
            ) ENGINE = ReplacingMergeTree(updated_at)
            ORDER BY (platform, post_id)
            """,
            """
            CREATE TABLE IF NOT EXISTS social_post_snapshots (
                ts DateTime64(3) DEFAULT now64(3),
                platform LowCardinality(String),
                post_id String,
                account_id String DEFAULT '',
                brand_id String DEFAULT '',
                views UInt64 DEFAULT 0,
                impressions UInt64 DEFAULT 0,
                reach UInt64 DEFAULT 0,
                likes UInt64 DEFAULT 0,
                comments UInt64 DEFAULT 0,
                shares UInt64 DEFAULT 0,
                saves UInt64 DEFAULT 0,
                clicks UInt64 DEFAULT 0,
                watch_time_s Float32 DEFAULT 0,
                avg_view_pct Float32 DEFAULT 0,
                engagement_rate Float32 DEFAULT 0
            ) ENGINE = MergeTree()
            ORDER BY (platform, post_id, ts)
            """,
            """
            CREATE TABLE IF NOT EXISTS social_account_snapshots (
                ts DateTime64(3) DEFAULT now64(3),
                platform LowCardinality(String),
                account_id String,
                username String DEFAULT '',
                display_name String DEFAULT '',
                profile_url String DEFAULT '',
                profile_picture String DEFAULT '',
                followers UInt64 DEFAULT 0,
                views_30d UInt64 DEFAULT 0,
                reach_30d UInt64 DEFAULT 0,
                watch_minutes_30d Float32 DEFAULT 0,
                accounts_engaged_30d UInt64 DEFAULT 0,
                total_interactions_30d UInt64 DEFAULT 0,
                subscribers_gained_30d Int64 DEFAULT 0,
                subscribers_lost_30d Int64 DEFAULT 0,
                data_delay_note String DEFAULT ''
            ) ENGINE = MergeTree()
            ORDER BY (platform, account_id, ts)
            """,
            """
            CREATE TABLE IF NOT EXISTS yt_retention_points (
                ts DateTime64(3) DEFAULT now64(3),
                video_id String,
                account_id String DEFAULT '',
                brand_id String DEFAULT '',
                elapsed_pct Float32 DEFAULT 0,
                audience_watch_ratio Float32 DEFAULT 0,
                relative_retention Float32 DEFAULT 0
            ) ENGINE = ReplacingMergeTree(ts)
            ORDER BY (video_id, elapsed_pct)
            """,
            """
            CREATE TABLE IF NOT EXISTS fab16_events (
                ts DateTime64(3) DEFAULT now64(3),
                brand_id String DEFAULT '',
                event_type LowCardinality(String),
                channel LowCardinality(String) DEFAULT '',
                score Float32 DEFAULT 0,
                duration_ms UInt32 DEFAULT 0,
                ok UInt8 DEFAULT 1,
                meta String DEFAULT ''
            ) ENGINE = MergeTree()
            ORDER BY (event_type, toDate(ts), brand_id, ts)
            """,
        ]
        try:
            for ddl in ddls:
                await _ch_execute(ddl, timeout=30.0)
            _SOCIAL_SCHEMA_READY = True
            return True
        except Exception:
            return False


_SOCIAL_INSERT_STATEMENTS: dict[str, str] = {
    "social_content_map": "INSERT INTO social_content_map FORMAT JSONEachRow",
    "social_post_snapshots": "INSERT INTO social_post_snapshots FORMAT JSONEachRow",
    "social_account_snapshots": "INSERT INTO social_account_snapshots FORMAT JSONEachRow",
    "yt_retention_points": "INSERT INTO yt_retention_points FORMAT JSONEachRow",
    "fab16_events": "INSERT INTO fab16_events FORMAT JSONEachRow",
}


async def _insert_social_rows(table: str, rows: list[dict[str, Any]]) -> bool:
    insert_sql = _SOCIAL_INSERT_STATEMENTS.get(table)
    if not insert_sql or not rows or not is_clickhouse_configured():
        return False
    if not await ensure_social_schema():
        return False
    ndjson = "\n".join(json.dumps(r, ensure_ascii=False) for r in rows)
    try:
        await _ch_execute(insert_sql, body=ndjson, timeout=12.0)
        return True
    except Exception:
        return False


async def record_fab16_event(
    *,
    event_type: str,
    brand_id: str = "",
    channel: str = "",
    score: float = 0.0,
    duration_ms: int = 0,
    ok: bool = True,
    meta: dict[str, Any] | str | None = None,
) -> bool:
    """Record a Fab16 Brand Center event into ClickHouse `fab16_events`."""
    meta_str = (
        json.dumps(meta, ensure_ascii=False)[:400]
        if isinstance(meta, dict)
        else str(meta or "")[:400]
    )
    return await _insert_social_rows(
        "fab16_events",
        [
            {
                "ts": _utc_now_str(),
                "brand_id": (brand_id or "")[:64],
                "event_type": (event_type or "unknown")[:48],
                "channel": (channel or "")[:32],
                "score": round(float(score or 0.0), 2),
                "duration_ms": max(0, int(duration_ms or 0)),
                "ok": 1 if ok else 0,
                "meta": meta_str,
            }
        ],
    )


def log_fab16_event(
    *,
    event_type: str,
    brand_id: str = "",
    channel: str = "",
    score: float = 0.0,
    duration_ms: int = 0,
    ok: bool = True,
    meta: dict[str, Any] | str | None = None,
) -> None:
    """Non-blocking fire-and-forget ClickHouse logger for Fab16 actions."""
    if not is_clickhouse_configured():
        return
    fire_and_forget(
        record_fab16_event(
            event_type=event_type,
            brand_id=brand_id,
            channel=channel,
            score=score,
            duration_ms=duration_ms,
            ok=ok,
            meta=meta,
        )
    )


def _dump(obj: Any) -> Any:
    if hasattr(obj, "model_dump"):
        return obj.model_dump(mode="json")
    return obj


def _safe_int(val: Any) -> int:
    try:
        if val is None or isinstance(val, bool):
            return 0
        return max(0, int(float(val)))
    except Exception:
        return 0


def _safe_signed_int(val: Any) -> int:
    try:
        if val is None or isinstance(val, bool):
            return 0
        return int(float(val))
    except Exception:
        return 0


def _safe_float(val: Any) -> float:
    try:
        if val is None or isinstance(val, bool):
            return 0.0
        return float(val)
    except Exception:
        return 0.0


def _metric_total(metrics: dict[str, Any], key: str) -> float:
    entry = metrics.get(key)
    if isinstance(entry, dict):
        return _safe_float(entry.get("total", entry.get("value", 0)))
    return _safe_float(entry)


def _extract_title_and_caption(content: str) -> tuple[str, str]:
    text = (content or "").strip()
    if not text:
        return ("Untitled Post", "")
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    title = (lines[0] if lines else text)[:160]
    return (title, text[:1200])


def _normalize_slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (text or "").lower())


def _attribute_post_to_brand(
    *,
    zernio_post_id: str,
    title: str,
    caption: str,
    brands: list[Any],
    fallback_brand_id: str | None = None,
) -> dict[str, Any]:
    """Match a YouTube or Instagram post back to its Fab16 Brand Brain & creative DNA."""
    title_low = (title or "").lower()
    cap_low = (caption or "").lower()
    cap_norm = _normalize_slug(caption)
    title_norm = _normalize_slug(title)

    # 1. Exact Zernio post ID or schedule title/headline match
    for b in brands:
        theme = getattr(b.tokens.motion_sonic, "vectorreel_theme", "") or ""
        mood = getattr(b.tokens.motion_sonic, "voice_mood", "") or ""
        for item in getattr(b, "schedule", []) or []:
            if zernio_post_id and getattr(item, "auto_posted_zernio_id", None) == zernio_post_id:
                score = float(item.brand_fit.score) if getattr(item, "brand_fit", None) else 0.0
                return {
                    "brand_id": b.id,
                    "brand_name": b.name,
                    "schedule_item_id": item.id,
                    "pillar_id": item.pillar_id or "",
                    "channel": item.channel or "",
                    "theme": theme,
                    "mood": item.mood or mood,
                    "brand_fit_score": score,
                }
            item_title = (getattr(item, "title", "") or "").lower().strip()
            draft_hl = (getattr(getattr(item, "draft", None), "headline", "") or "").lower().strip()
            if item_title and len(item_title) >= 8 and (item_title in title_low or title_low in item_title or item_title in cap_low):
                score = float(item.brand_fit.score) if getattr(item, "brand_fit", None) else 0.0
                return {
                    "brand_id": b.id,
                    "brand_name": b.name,
                    "schedule_item_id": item.id,
                    "pillar_id": item.pillar_id or "",
                    "channel": item.channel or "",
                    "theme": theme,
                    "mood": item.mood or mood,
                    "brand_fit_score": score,
                }
            if draft_hl and len(draft_hl) >= 8 and (draft_hl in title_low or draft_hl in cap_low):
                score = float(item.brand_fit.score) if getattr(item, "brand_fit", None) else 0.0
                return {
                    "brand_id": b.id,
                    "brand_name": b.name,
                    "schedule_item_id": item.id,
                    "pillar_id": item.pillar_id or "",
                    "channel": item.channel or "",
                    "theme": theme,
                    "mood": item.mood or mood,
                    "brand_fit_score": score,
                }

    # 2. Brand name / slug / hashtag match (e.g. #AllezHopp or "Allez-Hopp")
    for b in brands:
        b_name_norm = _normalize_slug(b.name)
        b_slug_norm = _normalize_slug(b.slug)
        if b_name_norm and len(b_name_norm) >= 4 and (b_name_norm in title_norm or b_name_norm in cap_norm):
            return {
                "brand_id": b.id,
                "brand_name": b.name,
                "schedule_item_id": "",
                "pillar_id": "",
                "channel": "",
                "theme": getattr(b.tokens.motion_sonic, "vectorreel_theme", "") or "",
                "mood": getattr(b.tokens.motion_sonic, "voice_mood", "") or "",
                "brand_fit_score": 0.0,
            }
        if b_slug_norm and len(b_slug_norm) >= 4 and (b_slug_norm in title_norm or b_slug_norm in cap_norm):
            return {
                "brand_id": b.id,
                "brand_name": b.name,
                "schedule_item_id": "",
                "pillar_id": "",
                "channel": "",
                "theme": getattr(b.tokens.motion_sonic, "vectorreel_theme", "") or "",
                "mood": getattr(b.tokens.motion_sonic, "voice_mood", "") or "",
                "brand_fit_score": 0.0,
            }

    if fallback_brand_id:
        fb = load_brand(fallback_brand_id)
        if fb:
            return {
                "brand_id": fb.id,
                "brand_name": fb.name,
                "schedule_item_id": "",
                "pillar_id": "",
                "channel": "",
                "theme": getattr(fb.tokens.motion_sonic, "vectorreel_theme", "") or "",
                "mood": getattr(fb.tokens.motion_sonic, "voice_mood", "") or "",
                "brand_fit_score": 0.0,
            }

    return {
        "brand_id": "",
        "brand_name": "",
        "schedule_item_id": "",
        "pillar_id": "",
        "channel": "",
        "theme": "",
        "mood": "",
        "brand_fit_score": 0.0,
    }


def _canonical_post_id(platform: str, p: dict[str, Any], by_zernio_id: dict[str, str]) -> str:
    """Derive a stable platform-native post ID so external sync & Zernio analytics merge cleanly."""
    url = str(p.get("platformPostUrl") or "")
    if platform == "youtube" and url:
        m = re.search(r"(?:[?&]v=|/shorts/|youtu\.be/)([A-Za-z0-9_-]{8,16})", url)
        if m:
            return m.group(1)
    if platform == "instagram" and url:
        m = re.search(r"/(?:reel|p)/([A-Za-z0-9_-]+)", url)
        if m:
            return m.group(1)
    ppid = str(p.get("platformPostId") or "").strip()
    if ppid:
        return ppid
    zid = str(p.get("_id") or p.get("postId") or "").strip()
    if zid and zid in by_zernio_id:
        return by_zernio_id[zid]
    return zid


def _fetch_zernio_youtube_instagram_snapshot_sync() -> dict[str, Any]:
    """Synchronous Zernio SDK collector (run inside asyncio.to_thread)."""
    if not settings.zernio_api_key:
        return {"error": "ZERNIO_API_KEY is not configured", "accounts": [], "posts": [], "retention": []}

    from zernio import Zernio

    z = Zernio(api_key=settings.zernio_api_key)
    raw_accounts_resp = _dump(z.accounts.list()) or {}
    raw_accounts = raw_accounts_resp.get("accounts", []) if isinstance(raw_accounts_resp, dict) else []

    accounts_out: list[dict[str, Any]] = []
    posts_by_key: dict[tuple[str, str], dict[str, Any]] = {}
    by_zernio_id: dict[str, str] = {}
    retention_rows: list[dict[str, Any]] = []
    errors: list[str] = []

    for acct in raw_accounts:
        platform = str(acct.get("platform") or "").lower().strip()
        if platform not in TRACKED_PLATFORMS:
            continue
        account_id = str(acct.get("field_id") or acct.get("_id") or acct.get("id") or "")
        if not account_id:
            continue
        username = str(acct.get("username") or "")
        display_name = str(acct.get("displayName") or username or platform.title())
        profile_url = str(acct.get("profileUrl") or "")
        profile_picture = str(acct.get("profilePicture") or "")
        followers = _safe_int(acct.get("followersCount"))

        # 1. Sync external posts on YouTube / Instagram
        try:
            sync_res = _dump(z.analytics.sync_external_posts(account_id)) or {}
            for p in sync_res.get("posts") or []:
                if not isinstance(p, dict):
                    continue
                pid = _canonical_post_id(platform, p, by_zernio_id)
                if not pid:
                    continue
                zid = str(p.get("_id") or "")
                if zid:
                    by_zernio_id[zid] = pid
                posts_by_key[(platform, pid)] = {
                    "platform": platform,
                    "post_id": pid,
                    "zernio_post_id": zid,
                    "account_id": account_id,
                    "account_handle": username or display_name,
                    "post_url": str(p.get("platformPostUrl") or ""),
                    "content": str(p.get("content") or p.get("title") or ""),
                    "thumbnail_url": str(p.get("thumbnailUrl") or ""),
                    "media_type": str(p.get("mediaType") or ("video" if platform == "youtube" else "reel")),
                    "published_at": str(p.get("publishedAt") or ""),
                    "analytics": p.get("analytics") if isinstance(p.get("analytics"), dict) else {},
                }
        except Exception as exc:
            errors.append(f"{platform} external sync ({username}): {str(exc)[:140]}")

        # 2. Fetch Zernio post analytics (published via Fab16/Zernio + external)
        try:
            ana_res = _dump(
                z.analytics.get_analytics(
                    account_id=account_id,
                    platform=platform,
                    source="all",
                    limit=100,
                )
            ) or {}
            for p in ana_res.get("posts") or []:
                if not isinstance(p, dict):
                    continue
                pid = _canonical_post_id(platform, p, by_zernio_id)
                if not pid:
                    continue
                existing = posts_by_key.get((platform, pid), {})
                analytics_blob = p.get("analytics") if isinstance(p.get("analytics"), dict) else {}
                if not analytics_blob:
                    analytics_blob = {
                        k: p.get(k)
                        for k in ("views", "impressions", "reach", "likes", "comments", "shares", "saves", "clicks", "engagementRate", "watchTimeSeconds", "averageViewPercentage")
                        if k in p
                    }
                merged_analytics = {**(existing.get("analytics") or {}), **{k: v for k, v in analytics_blob.items() if v is not None}}
                posts_by_key[(platform, pid)] = {
                    "platform": platform,
                    "post_id": pid,
                    "zernio_post_id": str(p.get("_id") or p.get("postId") or existing.get("zernio_post_id") or ""),
                    "account_id": account_id,
                    "account_handle": username or display_name,
                    "post_url": str(p.get("platformPostUrl") or existing.get("post_url") or ""),
                    "content": str(p.get("content") or p.get("title") or existing.get("content") or ""),
                    "thumbnail_url": str(p.get("thumbnailUrl") or existing.get("thumbnail_url") or ""),
                    "media_type": str(p.get("mediaType") or existing.get("media_type") or "video"),
                    "published_at": str(p.get("publishedAt") or existing.get("published_at") or ""),
                    "analytics": merged_analytics,
                }
        except Exception as exc:
            errors.append(f"{platform} post analytics ({username}): {str(exc)[:140]}")

        # 3. Fetch Channel / Account Insights (YouTube or Instagram)
        acct_row: dict[str, Any] = {
            "platform": platform,
            "account_id": account_id,
            "username": username,
            "display_name": display_name,
            "profile_url": profile_url,
            "profile_picture": profile_picture,
            "followers": followers,
            "views_30d": 0,
            "reach_30d": 0,
            "watch_minutes_30d": 0.0,
            "accounts_engaged_30d": 0,
            "total_interactions_30d": 0,
            "subscribers_gained_30d": 0,
            "subscribers_lost_30d": 0,
            "data_delay_note": "",
        }
        try:
            if platform == "youtube":
                ins = _dump(z.analytics.get_you_tube_channel_insights(account_id)) or {}
                m = ins.get("metrics") if isinstance(ins.get("metrics"), dict) else {}
                acct_row["views_30d"] = _safe_int(_metric_total(m, "views"))
                acct_row["watch_minutes_30d"] = round(_metric_total(m, "estimatedMinutesWatched"), 2)
                acct_row["subscribers_gained_30d"] = _safe_signed_int(_metric_total(m, "subscribersGained"))
                acct_row["subscribers_lost_30d"] = _safe_signed_int(_metric_total(m, "subscribersLost"))
                acct_row["data_delay_note"] = str(ins.get("dataDelay") or "")[:240]
            elif platform == "instagram":
                ins = _dump(z.analytics.get_instagram_account_insights(account_id)) or {}
                m = ins.get("metrics") if isinstance(ins.get("metrics"), dict) else {}
                acct_row["views_30d"] = _safe_int(_metric_total(m, "views"))
                acct_row["reach_30d"] = _safe_int(_metric_total(m, "reach"))
                acct_row["accounts_engaged_30d"] = _safe_int(_metric_total(m, "accounts_engaged"))
                acct_row["total_interactions_30d"] = _safe_int(_metric_total(m, "total_interactions"))
                acct_row["data_delay_note"] = str(ins.get("dataDelay") or "")[:240]
        except Exception as exc:
            errors.append(f"{platform} channel insights ({username}): {str(exc)[:140]}")

        # Backfill live post view sum if channel-level API is still in its 48-72h delay window
        acct_post_views = sum(
            _safe_int((v.get("analytics") or {}).get("views"))
            for (pl, _), v in posts_by_key.items()
            if pl == platform and v.get("account_id") == account_id
        )
        if acct_post_views > acct_row["views_30d"]:
            acct_row["views_30d"] = acct_post_views

        accounts_out.append(acct_row)

        # 4. Pull YouTube retention curves for up to 10 recent videos
        if platform == "youtube":
            yt_posts = [v for (pl, _), v in posts_by_key.items() if pl == "youtube" and v.get("account_id") == account_id]
            for vp in yt_posts[:10]:
                vid = vp["post_id"]
                try:
                    ret = _dump(z.analytics.get_you_tube_video_retention(vid, account_id)) or {}
                    pts = ret.get("points") or ret.get("data") or ret.get("retention") or []
                    if isinstance(pts, list):
                        for pt in pts:
                            if not isinstance(pt, dict):
                                continue
                            retention_rows.append(
                                {
                                    "video_id": vid,
                                    "account_id": account_id,
                                    "elapsed_pct": round(_safe_float(pt.get("elapsedVideoTimeRatio", pt.get("elapsed_pct", 0))) * (100.0 if _safe_float(pt.get("elapsedVideoTimeRatio", 0)) <= 1.0 else 1.0), 2),
                                    "audience_watch_ratio": round(_safe_float(pt.get("audienceWatchRatio", pt.get("watch_ratio", 0))), 4),
                                    "relative_retention": round(_safe_float(pt.get("relativeRetentionPerformance", pt.get("relative_retention", 0))), 4),
                                }
                            )
                except Exception:
                    # Retention API returns 404/empty for brand-new videos within 48h window
                    pass

    return {
        "accounts": accounts_out,
        "posts": list(posts_by_key.values()),
        "retention": retention_rows,
        "errors": errors,
    }


async def sync_social_analytics_to_clickhouse(fallback_brand_id: str | None = None) -> dict[str, Any]:
    """Pull live YouTube & Instagram accounts/posts/retention from Zernio and snapshot into ClickHouse."""
    if not is_clickhouse_configured():
        return {"ok": False, "error": "ClickHouse Cloud is not configured"}

    ok_schema = await ensure_social_schema()
    if not ok_schema:
        return {"ok": False, "error": "Unable to initialize ClickHouse social tables"}

    t0 = asyncio.get_running_loop().time()
    collected = await asyncio.to_thread(_fetch_zernio_youtube_instagram_snapshot_sync)
    if collected.get("error"):
        return {"ok": False, "error": collected["error"]}

    brands = list_brands(limit=50)
    ts_now = _utc_now_str()

    account_rows: list[dict[str, Any]] = []
    for a in collected.get("accounts") or []:
        account_rows.append({"ts": ts_now, **a})

    content_map_rows: list[dict[str, Any]] = []
    snapshot_rows: list[dict[str, Any]] = []
    brand_by_vid: dict[str, str] = {}

    for p in collected.get("posts") or []:
        title, caption = _extract_title_and_caption(p.get("content") or "")
        attr = _attribute_post_to_brand(
            zernio_post_id=p.get("zernio_post_id") or "",
            title=title,
            caption=caption,
            brands=brands,
            fallback_brand_id=fallback_brand_id,
        )
        brand_by_vid[p["post_id"]] = attr["brand_id"]

        content_map_rows.append(
            {
                "updated_at": ts_now,
                "platform": p["platform"],
                "post_id": p["post_id"][:80],
                "zernio_post_id": (p.get("zernio_post_id") or "")[:80],
                "account_id": (p.get("account_id") or "")[:80],
                "account_handle": (p.get("account_handle") or "")[:80],
                "post_url": (p.get("post_url") or "")[:300],
                "title": title[:160],
                "caption": caption[:1000],
                "thumbnail_url": (p.get("thumbnail_url") or "")[:400],
                "media_type": (p.get("media_type") or "video")[:32],
                "published_at": _utc_now_str(p.get("published_at") or None),
                "brand_id": attr["brand_id"][:64],
                "brand_name": attr["brand_name"][:80],
                "schedule_item_id": attr["schedule_item_id"][:64],
                "pillar_id": attr["pillar_id"][:64],
                "channel": attr["channel"][:32],
                "theme": attr["theme"][:32],
                "mood": attr["mood"][:32],
                "brand_fit_score": round(float(attr["brand_fit_score"] or 0.0), 2),
            }
        )

        ana = p.get("analytics") if isinstance(p.get("analytics"), dict) else {}
        views = _safe_int(ana.get("views"))
        impressions = _safe_int(ana.get("impressions"))
        reach = _safe_int(ana.get("reach"))
        likes = _safe_int(ana.get("likes"))
        comments = _safe_int(ana.get("comments"))
        shares = _safe_int(ana.get("shares"))
        saves = _safe_int(ana.get("saves"))
        clicks = _safe_int(ana.get("clicks"))
        denom = max(views, reach, impressions, 0)
        er = _safe_float(ana.get("engagementRate"))
        if er == 0.0 and denom > 0:
            er = round(100.0 * (likes + comments + shares + saves) / denom, 2)

        snapshot_rows.append(
            {
                "ts": ts_now,
                "platform": p["platform"],
                "post_id": p["post_id"][:80],
                "account_id": (p.get("account_id") or "")[:80],
                "brand_id": attr["brand_id"][:64],
                "views": views,
                "impressions": impressions,
                "reach": reach,
                "likes": likes,
                "comments": comments,
                "shares": shares,
                "saves": saves,
                "clicks": clicks,
                "watch_time_s": round(_safe_float(ana.get("watchTimeSeconds", ana.get("watch_time_s", 0))), 2),
                "avg_view_pct": round(_safe_float(ana.get("averageViewPercentage", ana.get("avg_view_pct", 0))), 2),
                "engagement_rate": round(er, 2),
            }
        )

    retention_rows = [
        {
            "ts": ts_now,
            "video_id": r["video_id"][:80],
            "account_id": r["account_id"][:80],
            "brand_id": brand_by_vid.get(r["video_id"], "")[:64],
            "elapsed_pct": r["elapsed_pct"],
            "audience_watch_ratio": r["audience_watch_ratio"],
            "relative_retention": r["relative_retention"],
        }
        for r in (collected.get("retention") or [])
    ]

    await asyncio.gather(
        _insert_social_rows("social_account_snapshots", account_rows),
        _insert_social_rows("social_content_map", content_map_rows),
        _insert_social_rows("social_post_snapshots", snapshot_rows),
        _insert_social_rows("yt_retention_points", retention_rows),
    )

    elapsed_ms = int((asyncio.get_running_loop().time() - t0) * 1000)
    await record_fab16_event(
        event_type="social_sync",
        brand_id=fallback_brand_id or "",
        duration_ms=elapsed_ms,
        ok=True,
        meta={
            "accounts": len(account_rows),
            "posts": len(snapshot_rows),
            "retention_points": len(retention_rows),
        },
    )

    return {
        "ok": True,
        "synced_at": now_iso(),
        "duration_ms": elapsed_ms,
        "accounts_synced": len(account_rows),
        "posts_synced": len(snapshot_rows),
        "retention_points_synced": len(retention_rows),
        "platforms": sorted({a["platform"] for a in account_rows}),
        "errors": collected.get("errors") or [],
    }


def _sql_str(val: str) -> str:
    return (val or "").replace("\\", "\\\\").replace("'", "\\'")


async def get_social_analytics_report(
    *,
    brand_id: str | None = None,
    platform: str | None = None,
    days: int = 30,
) -> dict[str, Any]:
    """Query ClickHouse Cloud for YouTube + Instagram performance + Fab16 creative attribution."""
    days = max(1, min(int(days or 30), 365))
    if not is_clickhouse_configured():
        return {"connected": False, "error": "ClickHouse Cloud is not configured"}

    if not await ensure_social_schema():
        return {"connected": False, "error": "Unable to reach ClickHouse Cloud"}

    plat_clean = (platform or "").strip().lower()
    if plat_clean not in TRACKED_PLATFORMS:
        plat_clean = ""

    brand_clean = (brand_id or "").strip()

    q_meta = "SELECT version() AS version, currentDatabase() AS db"
    q_accounts = """
        SELECT
            platform,
            account_id,
            argMax(username, ts) AS username,
            argMax(display_name, ts) AS display_name,
            argMax(profile_url, ts) AS profile_url,
            argMax(profile_picture, ts) AS profile_picture,
            argMax(followers, ts) AS followers,
            argMax(views_30d, ts) AS views_30d,
            argMax(reach_30d, ts) AS reach_30d,
            argMax(watch_minutes_30d, ts) AS watch_minutes_30d,
            argMax(accounts_engaged_30d, ts) AS accounts_engaged_30d,
            argMax(total_interactions_30d, ts) AS total_interactions_30d,
            argMax(subscribers_gained_30d, ts) AS subscribers_gained_30d,
            argMax(subscribers_lost_30d, ts) AS subscribers_lost_30d,
            argMax(data_delay_note, ts) AS data_delay_note,
            toString(max(ts)) AS last_synced_at,
            count() AS snapshot_count
        FROM social_account_snapshots
        WHERE (({platform:String} != '' AND platform = {platform:String})
               OR ({platform:String} = '' AND platform IN ('youtube', 'instagram')))
        GROUP BY platform, account_id
        ORDER BY platform ASC
    """
    q_posts = """
        SELECT
            m.platform AS platform,
            m.post_id AS post_id,
            m.account_handle AS account_handle,
            m.post_url AS post_url,
            m.title AS title,
            m.thumbnail_url AS thumbnail_url,
            m.media_type AS media_type,
            toString(m.published_at) AS published_at,
            m.brand_id AS brand_id,
            m.brand_name AS brand_name,
            m.pillar_id AS pillar_id,
            m.theme AS theme,
            m.mood AS mood,
            round(m.brand_fit_score, 1) AS brand_fit_score,
            coalesce(s.latest_views, 0) AS views,
            coalesce(s.latest_reach, 0) AS reach,
            coalesce(s.latest_impressions, 0) AS impressions,
            coalesce(s.latest_likes, 0) AS likes,
            coalesce(s.latest_comments, 0) AS comments,
            coalesce(s.latest_shares, 0) AS shares,
            coalesce(s.latest_saves, 0) AS saves,
            round(coalesce(s.latest_watch_time_s, 0), 1) AS watch_time_s,
            round(coalesce(s.latest_avg_view_pct, 0), 1) AS avg_view_pct,
            round(coalesce(s.latest_engagement_rate, 0), 2) AS engagement_rate,
            coalesce(s.views_delta, 0) AS views_delta,
            coalesce(s.snapshots, 0) AS snapshots,
            toString(s.last_ts) AS last_snapshot_at
        FROM (SELECT * FROM social_content_map FINAL) AS m
        LEFT JOIN (
            SELECT
                platform,
                post_id,
                argMax(views, ts) AS latest_views,
                argMax(reach, ts) AS latest_reach,
                argMax(impressions, ts) AS latest_impressions,
                argMax(likes, ts) AS latest_likes,
                argMax(comments, ts) AS latest_comments,
                argMax(shares, ts) AS latest_shares,
                argMax(saves, ts) AS latest_saves,
                argMax(watch_time_s, ts) AS latest_watch_time_s,
                argMax(avg_view_pct, ts) AS latest_avg_view_pct,
                argMax(engagement_rate, ts) AS latest_engagement_rate,
                toInt64(argMax(views, ts)) - toInt64(argMin(views, ts)) AS views_delta,
                count() AS snapshots,
                max(ts) AS last_ts
            FROM social_post_snapshots
            WHERE ts >= now() - INTERVAL {days:UInt32} DAY
            GROUP BY platform, post_id
        ) AS s ON m.platform = s.platform AND m.post_id = s.post_id
        WHERE ({platform:String} = '' OR m.platform = {platform:String})
          AND ({brand_id:String} = '' OR m.brand_id = {brand_id:String})
        ORDER BY views DESC, likes DESC, m.published_at DESC
        LIMIT 50
    """
    q_by_platform = """
        SELECT
            m.platform AS platform,
            count() AS posts,
            sum(coalesce(s.views, 0)) AS views,
            sum(coalesce(s.reach, 0)) AS reach,
            sum(coalesce(s.likes, 0)) AS likes,
            sum(coalesce(s.comments, 0)) AS comments,
            sum(coalesce(s.shares, 0)) AS shares,
            sum(coalesce(s.saves, 0)) AS saves,
            round(avg(coalesce(s.engagement_rate, 0)), 2) AS avg_engagement_rate
        FROM (SELECT * FROM social_content_map FINAL) AS m
        LEFT JOIN (
            SELECT
                platform,
                post_id,
                argMax(views, ts) AS views,
                argMax(reach, ts) AS reach,
                argMax(likes, ts) AS likes,
                argMax(comments, ts) AS comments,
                argMax(shares, ts) AS shares,
                argMax(saves, ts) AS saves,
                argMax(engagement_rate, ts) AS engagement_rate
            FROM social_post_snapshots
            WHERE ts >= now() - INTERVAL {days:UInt32} DAY
            GROUP BY platform, post_id
        ) AS s ON m.platform = s.platform AND m.post_id = s.post_id
        WHERE ({platform:String} = '' OR m.platform = {platform:String})
          AND ({brand_id:String} = '' OR m.brand_id = {brand_id:String})
        GROUP BY m.platform
        ORDER BY views DESC, posts DESC
    """
    q_by_brand = """
        SELECT
            if(m.brand_name != '', m.brand_name, 'Unattributed Channel') AS brand_label,
            m.brand_id AS brand_id,
            count() AS posts,
            sum(coalesce(s.views, 0)) AS views,
            sum(coalesce(s.likes, 0) + coalesce(s.comments, 0) + coalesce(s.shares, 0) + coalesce(s.saves, 0)) AS interactions,
            round(avg(coalesce(s.engagement_rate, 0)), 2) AS avg_engagement_rate
        FROM (SELECT * FROM social_content_map FINAL) AS m
        LEFT JOIN (
            SELECT
                platform,
                post_id,
                argMax(views, ts) AS views,
                argMax(likes, ts) AS likes,
                argMax(comments, ts) AS comments,
                argMax(shares, ts) AS shares,
                argMax(saves, ts) AS saves,
                argMax(engagement_rate, ts) AS engagement_rate
            FROM social_post_snapshots
            WHERE ts >= now() - INTERVAL {days:UInt32} DAY
            GROUP BY platform, post_id
        ) AS s ON m.platform = s.platform AND m.post_id = s.post_id
        WHERE ({platform:String} = '' OR m.platform = {platform:String})
          AND ({brand_id:String} = '' OR m.brand_id = {brand_id:String})
        GROUP BY brand_label, m.brand_id
        ORDER BY views DESC, posts DESC
        LIMIT 10
    """
    q_daily = """
        SELECT
            toString(toDate(ts)) AS day,
            platform,
            max(views) AS views,
            max(likes + comments + shares + saves) AS interactions,
            count() AS snapshots
        FROM social_post_snapshots
        WHERE ts >= now() - INTERVAL {days:UInt32} DAY
          AND ({platform:String} = '' OR platform = {platform:String})
          AND ({brand_id:String} = '' OR brand_id = {brand_id:String})
        GROUP BY day, platform
        ORDER BY day ASC
    """
    q_retention = """
        SELECT
            video_id,
            elapsed_pct,
            audience_watch_ratio,
            relative_retention
        FROM yt_retention_points FINAL
        WHERE ({brand_id:String} = '' OR brand_id = {brand_id:String})
        ORDER BY video_id ASC, elapsed_pct ASC
        LIMIT 200
    """
    q_fab16 = """
        SELECT
            event_type,
            count() AS total,
            round(coalesce(avgOrNullIf(score, score > 0), 0), 2) AS avg_score,
            round(avg(duration_ms)) AS avg_ms
        FROM fab16_events
        WHERE ts >= now() - INTERVAL {days:UInt32} DAY
          AND ({brand_id:String} = '' OR brand_id = {brand_id:String})
        GROUP BY event_type
        ORDER BY total DESC
    """

    q_hourly = """
        SELECT
            toString(toStartOfHour(ts)) AS bucket,
            platform,
            sum(views) AS views,
            sum(likes + comments + shares + saves) AS interactions,
            count() AS snapshots
        FROM social_post_snapshots
        WHERE ts >= now() - INTERVAL {days:UInt32} DAY
          AND ({platform:String} = '' OR platform = {platform:String})
          AND ({brand_id:String} = '' OR brand_id = {brand_id:String})
        GROUP BY bucket, platform
        ORDER BY bucket ASC
    """

    q_params = {"days": days, "platform": plat_clean, "brand_id": brand_clean}
    try:
        meta_r, accts_r, posts_r, plat_r, brand_r, daily_r, hourly_r, ret_r, fab16_r, studio_overview = await asyncio.gather(
            _ch_query_rows(q_meta),
            _ch_query_rows(q_accounts, query_params=q_params),
            _ch_query_rows(q_posts, query_params=q_params),
            _ch_query_rows(q_by_platform, query_params=q_params),
            _ch_query_rows(q_by_brand, query_params=q_params),
            _ch_query_rows(q_daily, query_params=q_params),
            _ch_query_rows(q_hourly, query_params=q_params),
            _ch_query_rows(q_retention, query_params=q_params),
            _ch_query_rows(q_fab16, query_params=q_params),
            get_analytics_overview(days=days),
        )
    except Exception as exc:
        return {"connected": False, "error": str(exc)[:220]}

    meta = meta_r[0] if meta_r else {}
    total_views = sum(_safe_int(p.get("views")) for p in posts_r)
    total_reach = sum(_safe_int(p.get("reach")) for p in posts_r)
    total_likes = sum(_safe_int(p.get("likes")) for p in posts_r)
    total_comments = sum(_safe_int(p.get("comments")) for p in posts_r)
    total_shares = sum(_safe_int(p.get("shares")) for p in posts_r)
    total_saves = sum(_safe_int(p.get("saves")) for p in posts_r)
    total_snapshots = sum(_safe_int(p.get("snapshots")) for p in posts_r)
    acct_views_30d = sum(_safe_int(a.get("views_30d")) for a in accts_r)
    acct_reach_30d = sum(_safe_int(a.get("reach_30d")) for a in accts_r)
    total_followers = sum(_safe_int(a.get("followers")) for a in accts_r)
    avg_er = (
        round(sum(_safe_float(p.get("engagement_rate")) for p in posts_r) / len(posts_r), 2)
        if posts_r
        else 0.0
    )

    return {
        "connected": True,
        "engine": {
            "host": settings.clickhouse_host,
            "database": meta.get("db") or settings.clickhouse_database,
            "version": meta.get("version") or "",
            "tables": [
                "social_content_map",
                "social_post_snapshots",
                "social_account_snapshots",
                "yt_retention_points",
                "fab16_events",
            ],
        },
        "filters": {
            "brand_id": brand_clean or None,
            "platform": plat_clean or "all",
            "window_days": days,
        },
        "kpis": {
            "connected_accounts": len(accts_r),
            "tracked_posts": len(posts_r),
            "total_snapshots": total_snapshots,
            "total_followers": total_followers,
            "total_views": max(total_views, acct_views_30d),
            "total_reach": max(total_reach, acct_reach_30d),
            "total_likes": total_likes,
            "total_comments": total_comments,
            "total_shares": total_shares,
            "total_saves": total_saves,
            "avg_engagement_rate": avg_er,
        },
        "accounts": [
            {
                "platform": str(a.get("platform") or ""),
                "account_id": str(a.get("account_id") or ""),
                "username": str(a.get("username") or ""),
                "display_name": str(a.get("display_name") or ""),
                "profile_url": str(a.get("profile_url") or ""),
                "profile_picture": str(a.get("profile_picture") or ""),
                "followers": _safe_int(a.get("followers")),
                "views_30d": _safe_int(a.get("views_30d")),
                "reach_30d": _safe_int(a.get("reach_30d")),
                "watch_minutes_30d": round(_safe_float(a.get("watch_minutes_30d")), 1),
                "accounts_engaged_30d": _safe_int(a.get("accounts_engaged_30d")),
                "total_interactions_30d": _safe_int(a.get("total_interactions_30d")),
                "subscribers_gained_30d": _safe_signed_int(a.get("subscribers_gained_30d")),
                "subscribers_lost_30d": _safe_signed_int(a.get("subscribers_lost_30d")),
                "data_delay_note": str(a.get("data_delay_note") or ""),
                "last_synced_at": str(a.get("last_synced_at") or ""),
                "snapshot_count": _safe_int(a.get("snapshot_count")),
            }
            for a in accts_r
        ],
        "posts": [
            {
                "platform": str(p.get("platform") or ""),
                "post_id": str(p.get("post_id") or ""),
                "account_handle": str(p.get("account_handle") or ""),
                "post_url": str(p.get("post_url") or ""),
                "title": str(p.get("title") or ""),
                "thumbnail_url": str(p.get("thumbnail_url") or ""),
                "media_type": str(p.get("media_type") or ""),
                "published_at": str(p.get("published_at") or ""),
                "brand_id": str(p.get("brand_id") or ""),
                "brand_name": str(p.get("brand_name") or ""),
                "pillar_id": str(p.get("pillar_id") or ""),
                "theme": str(p.get("theme") or ""),
                "mood": str(p.get("mood") or ""),
                "brand_fit_score": _safe_float(p.get("brand_fit_score")),
                "views": _safe_int(p.get("views")),
                "reach": _safe_int(p.get("reach")),
                "impressions": _safe_int(p.get("impressions")),
                "likes": _safe_int(p.get("likes")),
                "comments": _safe_int(p.get("comments")),
                "shares": _safe_int(p.get("shares")),
                "saves": _safe_int(p.get("saves")),
                "watch_time_s": _safe_float(p.get("watch_time_s")),
                "avg_view_pct": _safe_float(p.get("avg_view_pct")),
                "engagement_rate": _safe_float(p.get("engagement_rate")),
                "views_delta": _safe_signed_int(p.get("views_delta")),
                "snapshots": _safe_int(p.get("snapshots")),
                "last_snapshot_at": str(p.get("last_snapshot_at") or ""),
            }
            for p in posts_r
        ],
        "by_platform": [
            {
                "platform": str(r.get("platform") or ""),
                "posts": _safe_int(r.get("posts")),
                "views": _safe_int(r.get("views")),
                "reach": _safe_int(r.get("reach")),
                "likes": _safe_int(r.get("likes")),
                "comments": _safe_int(r.get("comments")),
                "shares": _safe_int(r.get("shares")),
                "saves": _safe_int(r.get("saves")),
                "avg_engagement_rate": _safe_float(r.get("avg_engagement_rate")),
            }
            for r in plat_r
        ],
        "by_brand": [
            {
                "brand_label": str(r.get("brand_label") or ""),
                "brand_id": str(r.get("brand_id") or ""),
                "posts": _safe_int(r.get("posts")),
                "views": _safe_int(r.get("views")),
                "interactions": _safe_int(r.get("interactions")),
                "avg_engagement_rate": _safe_float(r.get("avg_engagement_rate")),
            }
            for r in brand_r
        ],
        "daily_trend": [
            {
                "day": str(r.get("day") or ""),
                "platform": str(r.get("platform") or ""),
                "views": _safe_int(r.get("views")),
                "interactions": _safe_int(r.get("interactions")),
                "snapshots": _safe_int(r.get("snapshots")),
            }
            for r in daily_r
        ],
        "hourly_trend": [
            {
                "bucket": str(r.get("bucket") or ""),
                "platform": str(r.get("platform") or ""),
                "views": _safe_int(r.get("views")),
                "interactions": _safe_int(r.get("interactions")),
                "snapshots": _safe_int(r.get("snapshots")),
            }
            for r in hourly_r
        ],
        "retention_curves": ret_r,
        "fab16_activity": [
            {
                "event_type": str(r.get("event_type") or ""),
                "total": _safe_int(r.get("total")),
                "avg_score": _safe_float(r.get("avg_score")),
                "avg_ms": _safe_int(r.get("avg_ms")),
            }
            for r in fab16_r
        ],
        "studio": studio_overview if isinstance(studio_overview, dict) and studio_overview.get("connected") else None,
    }


_FORBIDDEN_SQL_RE = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE|REPLACE|ATTACH|DETACH|RENAME|GRANT|REVOKE|SYSTEM|KILL|OPTIMIZE)\b",
    re.IGNORECASE,
)


async def run_readonly_clickhouse_sql(query: str) -> dict[str, Any]:
    """Execute a safe read-only SELECT/SHOW/DESCRIBE query against ClickHouse Cloud."""
    if not is_clickhouse_configured():
        raise ValueError("ClickHouse Cloud is not configured")
    cleaned = (query or "").strip().rstrip(";")
    if not cleaned:
        raise ValueError("SQL query is empty")
    if ";" in cleaned:
        raise ValueError("Only a single read-only SQL statement is allowed")
    first_word = cleaned.split()[0].upper()
    if first_word not in ("SELECT", "SHOW", "DESCRIBE", "DESC", "WITH"):
        raise ValueError("Only read-only SELECT / WITH / SHOW / DESCRIBE queries are permitted")
    if _FORBIDDEN_SQL_RE.search(cleaned):
        raise ValueError("Mutating SQL statements are blocked in the live explorer")

    t0 = asyncio.get_running_loop().time()
    rows = await _ch_query_rows(cleaned, timeout=15.0)
    elapsed_ms = int((asyncio.get_running_loop().time() - t0) * 1000)
    capped = rows[:100]
    cols = list(capped[0].keys()) if capped else []
    return {
        "ok": True,
        "columns": cols,
        "rows": capped,
        "row_count": len(rows),
        "elapsed_ms": elapsed_ms,
    }


async def propose_social_learning_patch(brand_id: str) -> dict[str, Any]:
    """Turn ClickHouse YouTube + Instagram analytics into a reviewable LLM Wiki Patch Proposal."""
    brand = load_brand(brand_id)
    if brand is None:
        raise KeyError(f"Brand '{brand_id}' not found")

    report = await get_social_analytics_report(brand_id=None, days=30)
    posts = report.get("posts") or []
    brand_posts = [p for p in posts if p.get("brand_id") == brand_id] or posts
    accounts = report.get("accounts") or []

    yt_posts = [p for p in brand_posts if p.get("platform") == "youtube"]
    ig_posts = [p for p in brand_posts if p.get("platform") == "instagram"]
    top_post = brand_posts[0] if brand_posts else None

    lines = [
        f"### ClickHouse YouTube & Instagram Signal ({now_iso()[:10]})",
        f"- **Tracked channels:** {', '.join(f'{a['platform'].title()} (@{a['username']})' for a in accounts) or 'None connected'}",
        f"- **Tracked posts in window:** {len(yt_posts)} YouTube · {len(ig_posts)} Instagram",
    ]
    if top_post:
        lines.append(
            f"- **Top tracked piece:** [{top_post['platform'].upper()}] \"{top_post['title']}\" "
            f"({top_post['views']} views, {top_post['likes']} likes, {top_post['saves']} saves, {top_post['engagement_rate']}% ER)"
        )
    if len(ig_posts) == 0:
        lines.append("- **Channel gap detected:** Instagram (@ovpoints) has 0 synced posts yet — prioritize 5-slide carousels or cross-posted 9:16 reels to build baseline retention data.")
    if len(yt_posts) > 0:
        lines.append("- **YouTube cadence note:** Keep Shorts hooks under 2.5s and re-sync after 48–72h once YouTube Analytics retention curves settle in ClickHouse.")

    patch = WikiPatchProposal(
        id=f"patch-ch-{int(datetime.now(timezone.utc).timestamp())}",
        target_wiki_id="wiki:channel-playbooks",
        title="YouTube & Instagram ClickHouse Performance Snapshot",
        reason="Auto-synthesized from ClickHouse Cloud social snapshots (YouTube + Instagram).",
        proposed_addition_md="\n".join(lines),
        proposed_tags=["clickhouse", "youtube", "instagram", "performance"],
        source="judge",
        status="pending",
        created_at=now_iso(),
    )
    brand.pending_patches.insert(0, patch)
    brand.updated_at = now_iso()
    save_brand(brand)
    log_fab16_event(event_type="wiki_learning_from_clickhouse", brand_id=brand.id, meta={"patch_id": patch.id})
    return {"brand": brand.model_dump(), "patch": patch.model_dump()}
