from __future__ import annotations

import asyncio
import json
import time
from datetime import datetime, timezone
from typing import Any

import httpx

from app.config import settings

_SCHEMA_LOCK = asyncio.Lock()
_SCHEMA_READY = False
_BACKFILL_DONE = False
_HINTS_CACHE: tuple[float, str] = (0.0, "")

_VALID_EVENTS = {
    "page_view",
    "reel_play",
    "watch_25",
    "watch_50",
    "watch_100",
    "mp4_download",
    "thumbnail_download",
    "share_click",
    "music_swap",
    "fullscreen_enter",
    "ai_edit_applied",
    "social_publish",
    "caption_copy",
}


def is_clickhouse_configured() -> bool:
    return bool(settings.clickhouse_host and settings.clickhouse_password)


def _base_url() -> str:
    host = settings.clickhouse_host.replace("https://", "").replace("http://", "").strip("/")
    return f"https://{host}:{settings.clickhouse_port}/"


def _auth() -> tuple[str, str]:
    return (settings.clickhouse_user, settings.clickhouse_password)


def _utc_now_str(iso_str: str | None = None) -> str:
    if iso_str:
        try:
            dt = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
            return dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
        except Exception:
            pass
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]


_INSERT_STATEMENTS: dict[str, str] = {
    "vr_events": "INSERT INTO vr_events FORMAT JSONEachRow",
    "vr_generations": "INSERT INTO vr_generations FORMAT JSONEachRow",
    "vr_pipeline_spans": "INSERT INTO vr_pipeline_spans FORMAT JSONEachRow",
}


async def _ch_execute(
    sql: str,
    body: str | None = None,
    query_params: dict[str, Any] | None = None,
    timeout: float = 12.0,
) -> str:
    if not is_clickhouse_configured():
        return ""
    params: dict[str, str] = {"database": settings.clickhouse_database}
    if query_params:
        for k, v in query_params.items():
            params[f"param_{k}"] = str(v)
    async with httpx.AsyncClient(timeout=timeout) as client:
        if body is not None:
            params["query"] = sql
            resp = await client.post(
                _base_url(),
                params=params,
                content=body.encode("utf-8"),
                auth=_auth(),
            )
        else:
            resp = await client.post(
                _base_url(),
                params=params,
                content=sql.encode("utf-8"),
                auth=_auth(),
            )
        resp.raise_for_status()
        return resp.text


async def _ch_query_rows(
    sql: str,
    query_params: dict[str, Any] | None = None,
    timeout: float = 12.0,
) -> list[dict[str, Any]]:
    formatted = sql.rstrip().rstrip(";") + " FORMAT JSONEachRow"
    raw = await _ch_execute(formatted, query_params=query_params, timeout=timeout)
    rows: list[dict[str, Any]] = []
    for line in raw.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            rows.append(json.loads(line))
        except Exception:
            pass
    return rows


async def ensure_schema() -> bool:
    """Idempotently initialize VectorReel's 3 ClickHouse Cloud MergeTree tables."""
    global _SCHEMA_READY
    if not is_clickhouse_configured():
        return False
    if _SCHEMA_READY:
        return True

    async with _SCHEMA_LOCK:
        if _SCHEMA_READY:
            return True
        ddls = [
            """
            CREATE TABLE IF NOT EXISTS vr_events (
                ts DateTime64(3) DEFAULT now64(3),
                event_type LowCardinality(String),
                reel_id String DEFAULT '',
                session_id String DEFAULT '',
                theme LowCardinality(String) DEFAULT '',
                mood LowCardinality(String) DEFAULT '',
                mode LowCardinality(String) DEFAULT '',
                music_track LowCardinality(String) DEFAULT '',
                has_thumbnail UInt8 DEFAULT 0,
                watch_sec Float32 DEFAULT 0,
                meta String DEFAULT ''
            ) ENGINE = MergeTree()
            ORDER BY (event_type, toDate(ts), reel_id, ts)
            """,
            """
            CREATE TABLE IF NOT EXISTS vr_generations (
                ts DateTime64(3) DEFAULT now64(3),
                reel_id String,
                topic String DEFAULT '',
                title String DEFAULT '',
                mode LowCardinality(String) DEFAULT '',
                theme LowCardinality(String) DEFAULT '',
                mood LowCardinality(String) DEFAULT '',
                voice_id String DEFAULT '',
                music_track LowCardinality(String) DEFAULT '',
                num_scenes UInt8 DEFAULT 0,
                has_thumbnail UInt8 DEFAULT 0,
                multi_object_scenes UInt8 DEFAULT 0,
                total_duration_s Float32 DEFAULT 0,
                generation_ms UInt32 DEFAULT 0,
                review_score Float32 DEFAULT 0,
                status LowCardinality(String) DEFAULT 'ready'
            ) ENGINE = ReplacingMergeTree(ts)
            ORDER BY (reel_id)
            """,
            """
            CREATE TABLE IF NOT EXISTS vr_pipeline_spans (
                ts DateTime64(3) DEFAULT now64(3),
                reel_id String DEFAULT '',
                stage LowCardinality(String),
                duration_ms UInt32 DEFAULT 0,
                ok UInt8 DEFAULT 1,
                detail String DEFAULT ''
            ) ENGINE = MergeTree()
            ORDER BY (stage, toDate(ts), ts)
            """,
        ]
        try:
            for ddl in ddls:
                await _ch_execute(ddl, timeout=30.0)
            _SCHEMA_READY = True
            return True
        except Exception:
            return False


async def _insert_rows(table: str, rows: list[dict[str, Any]]) -> bool:
    insert_sql = _INSERT_STATEMENTS.get(table)
    if not insert_sql or not rows or not is_clickhouse_configured():
        return False
    if not await ensure_schema():
        return False
    ndjson = "\n".join(json.dumps(r, ensure_ascii=False) for r in rows)
    try:
        await _ch_execute(insert_sql, body=ndjson, timeout=10.0)
        return True
    except Exception:
        return False


def fire_and_forget(coro: Any) -> None:
    """Schedule a ClickHouse write without ever blocking or crashing user requests."""
    try:
        loop = asyncio.get_running_loop()
        loop.create_task(coro)
    except RuntimeError:
        pass


async def record_event(
    *,
    event_type: str,
    reel_id: str = "",
    session_id: str = "",
    theme: str = "",
    mood: str = "",
    mode: str = "",
    music_track: str = "",
    has_thumbnail: bool = False,
    watch_sec: float = 0.0,
    meta: dict[str, Any] | str | None = None,
) -> bool:
    ev = event_type.strip().lower()
    if ev not in _VALID_EVENTS:
        ev = "page_view"
    meta_str = (
        json.dumps(meta, ensure_ascii=False)[:400]
        if isinstance(meta, dict)
        else str(meta or "")[:400]
    )
    row = {
        "ts": _utc_now_str(),
        "event_type": ev,
        "reel_id": (reel_id or "")[:64],
        "session_id": (session_id or "")[:64],
        "theme": (theme or "")[:32],
        "mood": (mood or "")[:32],
        "mode": (mode or "")[:32],
        "music_track": (music_track or "")[:80],
        "has_thumbnail": 1 if has_thumbnail else 0,
        "watch_sec": round(max(0.0, float(watch_sec or 0.0)), 2),
        "meta": meta_str,
    }
    return await _insert_rows("vr_events", [row])


def _reel_to_gen_row(reel: Any, generation_ms: int = 0, use_now: bool = True) -> dict[str, Any]:
    scenes = getattr(reel, "scenes", []) or []
    multi_obj = sum(
        1
        for s in scenes
        if getattr(s, "composition", "solo") != "solo" and getattr(s, "secondary_svg_url", None)
    )
    review = getattr(reel, "review", None)
    score = float(getattr(review, "score", 0.0) or 0.0) if review and getattr(review, "status", "") == "ready" else 0.0
    return {
        "ts": _utc_now_str(None if use_now else getattr(reel, "created_at", None)),
        "reel_id": str(getattr(reel, "id", "")),
        "topic": str(getattr(reel, "topic", ""))[:300],
        "title": str(getattr(reel, "title", "") or getattr(reel, "topic", ""))[:160],
        "mode": str(getattr(reel, "mode", "explainer")),
        "theme": str(getattr(reel, "theme", "vox")),
        "mood": str(getattr(reel, "mood", "curious")),
        "voice_id": str(getattr(reel, "voice_id", ""))[:64],
        "music_track": str(getattr(reel, "music_track", "") or "")[:80],
        "num_scenes": int(len(scenes) or getattr(reel, "num_scenes", 4)),
        "has_thumbnail": 1 if getattr(reel, "thumbnail_url", None) else 0,
        "multi_object_scenes": int(multi_obj),
        "total_duration_s": round(float(getattr(reel, "total_duration_s", 0.0) or 0.0), 2),
        "generation_ms": max(0, int(generation_ms)),
        "review_score": round(score, 2),
        "status": str(getattr(reel, "status", "ready")),
    }


async def record_generation(reel: Any, generation_ms: int = 0) -> bool:
    return await _insert_rows("vr_generations", [_reel_to_gen_row(reel, generation_ms=generation_ms, use_now=True)])


async def record_span(
    *,
    stage: str,
    duration_ms: int,
    ok: bool = True,
    reel_id: str = "",
    detail: str = "",
) -> bool:
    row = {
        "ts": _utc_now_str(),
        "reel_id": (reel_id or "")[:64],
        "stage": (stage or "unknown")[:48],
        "duration_ms": max(0, int(duration_ms)),
        "ok": 1 if ok else 0,
        "detail": (detail or "")[:240],
    }
    return await _insert_rows("vr_pipeline_spans", [row])


async def sync_existing_reels_once(reels: list[Any]) -> int:
    """Backfill saved disk reels into ClickHouse `vr_generations` once so analytics has full real history."""
    global _BACKFILL_DONE
    if _BACKFILL_DONE or not reels or not is_clickhouse_configured():
        return 0
    if not await ensure_schema():
        return 0
    try:
        existing_rows = await _ch_query_rows("SELECT DISTINCT reel_id FROM vr_generations FINAL")
        existing_ids = {str(r.get("reel_id", "")) for r in existing_rows}
        to_insert = [
            _reel_to_gen_row(r, generation_ms=0, use_now=False)
            for r in reels
            if getattr(r, "id", "") and str(getattr(r, "id", "")) not in existing_ids
        ]
        _BACKFILL_DONE = True
        if to_insert:
            await _insert_rows("vr_generations", to_insert)
        return len(to_insert)
    except Exception:
        return 0


async def get_winning_creative_hints() -> str:
    """Closed-loop creative intelligence from ClickHouse Cloud fed into Gemini's Auto director (60s cached)."""
    global _HINTS_CACHE
    if not is_clickhouse_configured():
        return ""
    now = time.monotonic()
    if now - _HINTS_CACHE[0] < 60.0:
        return _HINTS_CACHE[1]
    if not await ensure_schema():
        return ""

    try:
        rows = await _ch_query_rows(
            """
            SELECT
                g.mood AS mood,
                g.theme AS theme,
                count() AS reels,
                round(coalesce(avgOrNullIf(g.review_score, g.review_score > 0), 0), 1) AS avg_qa,
                sum(coalesce(e.plays, 0)) AS plays,
                sum(coalesce(e.completions, 0)) AS completions,
                sum(coalesce(e.downloads, 0)) AS downloads
            FROM (SELECT * FROM vr_generations FINAL WHERE status = 'ready') AS g
            LEFT JOIN (
                SELECT
                    reel_id,
                    countIf(event_type = 'reel_play') AS plays,
                    countIf(event_type = 'watch_100') AS completions,
                    countIf(event_type IN ('mp4_download', 'thumbnail_download')) AS downloads
                FROM vr_events
                WHERE ts >= now() - INTERVAL 30 DAY
                GROUP BY reel_id
            ) AS e ON g.reel_id = e.reel_id
            GROUP BY g.mood, g.theme
            ORDER BY (completions * 3 + downloads * 4 + plays) DESC, avg_qa DESC
            LIMIT 3
            """,
            timeout=5.0,
        )
        if not rows:
            _HINTS_CACHE = (now, "")
            return ""
        lines = []
        for r in rows:
            qa = float(r.get("avg_qa") or 0)
            plays = int(r.get("plays") or 0)
            comp = int(r.get("completions") or 0)
            dl = int(r.get("downloads") or 0)
            parts = [f"{r.get('mood')}/{r.get('theme')}"]
            if qa > 0:
                parts.append(f"QA {qa:.1f}/10")
            if plays > 0:
                pct = round(100 * comp / max(plays, 1))
                parts.append(f"{plays} plays ({pct}% completion)")
            if dl > 0:
                parts.append(f"{dl} downloads")
            lines.append(" · ".join(parts))
        hint = "Live ClickHouse audience performance leaders (use as tie-breaker when Auto-selecting, never override topic fit): " + "; ".join(lines)
        _HINTS_CACHE = (now, hint)
        return hint
    except Exception:
        return ""


async def get_analytics_overview(days: int = 30, existing_reels: list[Any] | None = None) -> dict[str, Any]:
    days = max(1, min(int(days or 30), 365))
    if not is_clickhouse_configured():
        return {
            "connected": False,
            "error": "ClickHouse Cloud is not configured in .env",
        }

    ok = await ensure_schema()
    if not ok:
        return {
            "connected": False,
            "error": "Unable to reach ClickHouse Cloud service",
        }

    if existing_reels:
        await sync_existing_reels_once(existing_reels)

    q_meta = "SELECT version() AS version, currentDatabase() AS db"
    q_events = """
        SELECT
            countIf(event_type = 'page_view') AS page_views,
            countIf(event_type = 'reel_play') AS plays,
            countIf(event_type = 'watch_25') AS watch_25,
            countIf(event_type = 'watch_50') AS watch_50,
            countIf(event_type = 'watch_100') AS completions,
            countIf(event_type = 'mp4_download') AS mp4_downloads,
            countIf(event_type = 'thumbnail_download') AS thumbnail_downloads,
            countIf(event_type = 'share_click') AS shares,
            countIf(event_type = 'social_publish') AS social_publishes,
            countIf(event_type = 'ai_edit_applied') AS ai_edits,
            countIf(event_type = 'music_swap') AS music_swaps,
            countIf(event_type = 'fullscreen_enter') AS fullscreens,
            uniqExactIf(session_id, session_id != '') AS unique_sessions,
            count() AS total_events
        FROM vr_events
        WHERE ts >= now() - INTERVAL {days:UInt32} DAY
    """
    q_gens = """
        SELECT
            count() AS total_reels,
            countIf(status = 'ready') AS ready_reels,
            countIf(has_thumbnail = 1) AS with_thumbnail,
            countIf(multi_object_scenes > 0) AS with_multi_object,
            round(coalesce(avgOrNullIf(review_score, review_score > 0), 0), 2) AS avg_review_score,
            round(coalesce(avgOrNullIf(generation_ms, generation_ms > 0), 0) / 1000.0, 1) AS avg_generation_s,
            round(coalesce(avgOrNullIf(total_duration_s, total_duration_s > 0), 0), 1) AS avg_duration_s
        FROM vr_generations FINAL
        WHERE ts >= now() - INTERVAL {days:UInt32} DAY
    """
    q_by_mood = """
        SELECT
            g.mood AS key,
            count() AS reels,
            round(coalesce(avgOrNullIf(g.review_score, g.review_score > 0), 0), 1) AS avg_review_score,
            sum(coalesce(e.plays, 0)) AS plays,
            sum(coalesce(e.completions, 0)) AS completions,
            sum(coalesce(e.downloads, 0)) AS downloads,
            sum(coalesce(e.shares, 0)) AS shares
        FROM (SELECT * FROM vr_generations FINAL WHERE ts >= now() - INTERVAL {days:UInt32} DAY) AS g
        LEFT JOIN (
            SELECT
                reel_id,
                countIf(event_type = 'reel_play') AS plays,
                countIf(event_type = 'watch_100') AS completions,
                countIf(event_type IN ('mp4_download', 'thumbnail_download')) AS downloads,
                countIf(event_type IN ('share_click', 'social_publish')) AS shares
            FROM vr_events
            WHERE ts >= now() - INTERVAL {days:UInt32} DAY
            GROUP BY reel_id
        ) AS e ON g.reel_id = e.reel_id
        WHERE g.mood != ''
        GROUP BY g.mood
        ORDER BY plays DESC, reels DESC
    """
    q_by_theme = """
        SELECT
            g.theme AS key,
            count() AS reels,
            round(coalesce(avgOrNullIf(g.review_score, g.review_score > 0), 0), 1) AS avg_review_score,
            sum(coalesce(e.plays, 0)) AS plays,
            sum(coalesce(e.completions, 0)) AS completions,
            sum(coalesce(e.downloads, 0)) AS downloads,
            sum(coalesce(e.shares, 0)) AS shares
        FROM (SELECT * FROM vr_generations FINAL WHERE ts >= now() - INTERVAL {days:UInt32} DAY) AS g
        LEFT JOIN (
            SELECT
                reel_id,
                countIf(event_type = 'reel_play') AS plays,
                countIf(event_type = 'watch_100') AS completions,
                countIf(event_type IN ('mp4_download', 'thumbnail_download')) AS downloads,
                countIf(event_type IN ('share_click', 'social_publish')) AS shares
            FROM vr_events
            WHERE ts >= now() - INTERVAL {days:UInt32} DAY
            GROUP BY reel_id
        ) AS e ON g.reel_id = e.reel_id
        WHERE g.theme != ''
        GROUP BY g.theme
        ORDER BY plays DESC, reels DESC
    """
    q_top_reels = """
        SELECT
            g.reel_id AS reel_id,
            g.title AS title,
            g.theme AS theme,
            g.mood AS mood,
            g.mode AS mode,
            g.has_thumbnail AS has_thumbnail,
            g.multi_object_scenes AS multi_object_scenes,
            round(g.review_score, 1) AS review_score,
            coalesce(e.plays, 0) AS plays,
            coalesce(e.completions, 0) AS completions,
            coalesce(e.downloads, 0) AS downloads,
            coalesce(e.shares, 0) AS shares
        FROM (SELECT * FROM vr_generations FINAL WHERE ts >= now() - INTERVAL {days:UInt32} DAY) AS g
        LEFT JOIN (
            SELECT
                reel_id,
                countIf(event_type = 'reel_play') AS plays,
                countIf(event_type = 'watch_100') AS completions,
                countIf(event_type IN ('mp4_download', 'thumbnail_download')) AS downloads,
                countIf(event_type IN ('share_click', 'social_publish')) AS shares
            FROM vr_events
            WHERE ts >= now() - INTERVAL {days:UInt32} DAY
            GROUP BY reel_id
        ) AS e ON g.reel_id = e.reel_id
        ORDER BY (coalesce(e.plays, 0) + coalesce(e.completions, 0) * 2 + coalesce(e.downloads, 0) * 3 + coalesce(e.shares, 0) * 2) DESC, g.review_score DESC, g.ts DESC
        LIMIT 8
    """
    q_spans = """
        SELECT
            stage,
            count() AS calls,
            round(100.0 * sum(ok) / greatest(count(), 1), 1) AS success_rate_pct,
            round(avg(duration_ms)) AS avg_ms,
            round(quantile(0.95)(duration_ms)) AS p95_ms
        FROM vr_pipeline_spans
        WHERE ts >= now() - INTERVAL {days:UInt32} DAY
        GROUP BY stage
        ORDER BY calls DESC
    """
    q_recent = """
        SELECT
            toString(ts) AS ts,
            event_type,
            reel_id,
            theme,
            mood,
            watch_sec,
            meta
        FROM vr_events
        ORDER BY ts DESC
        LIMIT 12
    """

    days_param = {"days": days}
    try:
        meta_r, ev_r, gen_r, mood_r, theme_r, top_r, span_r, recent_r = await asyncio.gather(
            _ch_query_rows(q_meta),
            _ch_query_rows(q_events, query_params=days_param),
            _ch_query_rows(q_gens, query_params=days_param),
            _ch_query_rows(q_by_mood, query_params=days_param),
            _ch_query_rows(q_by_theme, query_params=days_param),
            _ch_query_rows(q_top_reels, query_params=days_param),
            _ch_query_rows(q_spans, query_params=days_param),
            _ch_query_rows(q_recent),
        )
    except Exception as exc:
        return {"connected": False, "error": str(exc)[:220]}

    meta = meta_r[0] if meta_r else {}
    ev = ev_r[0] if ev_r else {}
    gen = gen_r[0] if gen_r else {}

    plays = int(ev.get("plays") or 0)
    completions = int(ev.get("completions") or 0)
    watch_25 = int(ev.get("watch_25") or 0)
    watch_50 = int(ev.get("watch_50") or 0)
    total_reels = int(gen.get("total_reels") or 0)
    with_multi = int(gen.get("with_multi_object") or 0)
    with_thumb = int(gen.get("with_thumbnail") or 0)

    def _clean_breakdown(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        out = []
        for r in rows:
            p = int(r.get("plays") or 0)
            c = int(r.get("completions") or 0)
            out.append(
                {
                    "key": str(r.get("key") or ""),
                    "reels": int(r.get("reels") or 0),
                    "avg_review_score": float(r.get("avg_review_score") or 0.0),
                    "plays": p,
                    "completions": c,
                    "completion_rate_pct": round(100.0 * c / p, 1) if p > 0 else 0.0,
                    "downloads": int(r.get("downloads") or 0),
                    "shares": int(r.get("shares") or 0),
                }
            )
        return out

    return {
        "connected": True,
        "engine": {
            "host": settings.clickhouse_host,
            "database": meta.get("db") or settings.clickhouse_database,
            "version": meta.get("version") or "",
            "tables": ["vr_events", "vr_generations", "vr_pipeline_spans"],
        },
        "window_days": days,
        "kpis": {
            "page_views": int(ev.get("page_views") or 0),
            "unique_sessions": int(ev.get("unique_sessions") or 0),
            "plays": plays,
            "watch_25": watch_25,
            "watch_50": watch_50,
            "completions": completions,
            "completion_rate_pct": round(100.0 * completions / plays, 1) if plays > 0 else 0.0,
            "mp4_downloads": int(ev.get("mp4_downloads") or 0),
            "thumbnail_downloads": int(ev.get("thumbnail_downloads") or 0),
            "shares": int(ev.get("shares") or 0),
            "social_publishes": int(ev.get("social_publishes") or 0),
            "ai_edits": int(ev.get("ai_edits") or 0),
            "music_swaps": int(ev.get("music_swaps") or 0),
            "fullscreens": int(ev.get("fullscreens") or 0),
            "total_events": int(ev.get("total_events") or 0),
            "reels_generated": total_reels,
            "ready_reels": int(gen.get("ready_reels") or 0),
            "thumbnails_generated": with_thumb,
            "multi_object_rate_pct": round(100.0 * with_multi / total_reels, 1) if total_reels > 0 else 0.0,
            "avg_review_score": float(gen.get("avg_review_score") or 0.0),
            "avg_generation_s": float(gen.get("avg_generation_s") or 0.0),
            "avg_duration_s": float(gen.get("avg_duration_s") or 0.0),
        },
        "by_mood": _clean_breakdown(mood_r),
        "by_theme": _clean_breakdown(theme_r),
        "top_reels": [
            {
                "reel_id": str(r.get("reel_id") or ""),
                "title": str(r.get("title") or ""),
                "theme": str(r.get("theme") or ""),
                "mood": str(r.get("mood") or ""),
                "mode": str(r.get("mode") or ""),
                "has_thumbnail": bool(int(r.get("has_thumbnail") or 0)),
                "multi_object_scenes": int(r.get("multi_object_scenes") or 0),
                "review_score": float(r.get("review_score") or 0.0),
                "plays": int(r.get("plays") or 0),
                "completions": int(r.get("completions") or 0),
                "downloads": int(r.get("downloads") or 0),
                "shares": int(r.get("shares") or 0),
            }
            for r in top_r
        ],
        "pipeline_spans": [
            {
                "stage": str(r.get("stage") or ""),
                "calls": int(r.get("calls") or 0),
                "success_rate_pct": float(r.get("success_rate_pct") or 0.0),
                "avg_ms": int(float(r.get("avg_ms") or 0)),
                "p95_ms": int(float(r.get("p95_ms") or 0)),
            }
            for r in span_r
        ],
        "recent_events": [
            {
                "ts": str(r.get("ts") or ""),
                "event_type": str(r.get("event_type") or ""),
                "reel_id": str(r.get("reel_id") or ""),
                "theme": str(r.get("theme") or ""),
                "mood": str(r.get("mood") or ""),
                "watch_sec": float(r.get("watch_sec") or 0.0),
                "meta": str(r.get("meta") or ""),
            }
            for r in recent_r
        ],
    }
