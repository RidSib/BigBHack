from __future__ import annotations

import asyncio
import json
import time
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from app.models import (
    AiEditRequest,
    CreateReelRequest,
    GenerateThumbnailRequest,
    MOOD_PRESETS,
    RevoiceReelRequest,
    THEME_PRESETS,
)
from app.services.clickhouse_svc import (
    fire_and_forget,
    get_analytics_overview,
    record_span,
)
from app.services.gradium_svc import list_voices
from app.services.music_svc import list_music_tracks, music_path_for
from app.services.pipeline import (
    ai_edit_reel,
    create_reel,
    export_reel_mp4_task,
    list_reels,
    load_reel,
    regenerate_reel_thumbnail,
    revoice_reel,
    run_review_task,
    save_reel,
)
from app.services.thumbnail_svc import (
    THUMBNAIL_BEST_PRACTICES,
    generate_standalone_thumbnail,
)
from app.services.zernio_svc import (
    build_reel_caption,
    create_social_post,
    get_connect_url as get_zernio_connect_url,
    get_zernio_status,
    list_posts as list_zernio_posts,
    upload_local_media as upload_zernio_media,
)
from app.config import DATA_DIR

vectorreel_mcp_router = APIRouter(tags=["vectorreel-mcp"])

MCP_PROTOCOL_VERSION = "2025-03-26"

VECTORREEL_MCP_TOOLS: list[dict[str, Any]] = [
    {
        "name": "generate_reel",
        "description": (
            "Generate a complete voiced animated 9:16 vector video reel (Tavily research + Gemini 4 Hydrogen "
            "multi-object kinetic choreography + F13 Espresso SVG + Gradium voice + music + optional Nano Banana 2.1 thumbnail). "
            "Supports inline thumbnail directives in topic like 'create video of X and use Y for thumbnail' or explicit thumbnail_prompt."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "topic": {"type": "string", "description": "Topic, question, URL, or prompt (may include 'and use Y for thumbnail')"},
                "mode": {"type": "string", "enum": ["auto", "explainer", "launch", "roast", "news"], "default": "auto"},
                "theme": {"type": "string", "enum": ["auto", "vox", "kurzgesagt", "swiss", "startup"], "default": "auto"},
                "mood": {"type": "string", "enum": ["auto", "curious", "cinematic", "witty", "conversational", "bold"], "default": "auto"},
                "language": {"type": "string", "default": "en"},
                "voice_id": {"type": "string", "description": "Optional Gradium voice UID; omit for auto-match to mood"},
                "num_scenes": {"type": "integer", "minimum": 3, "maximum": 5, "default": 4},
                "music_enabled": {"type": "boolean", "default": True},
                "music_track": {"type": "string", "description": "Optional music filename from catalog; omit for auto-match"},
                "generate_thumbnail": {"type": "boolean", "default": True, "description": "Auto-generate a 9:16 Nano Banana 2.1 cover thumbnail (default true)"},
                "thumbnail_prompt": {"type": "string", "description": "Optional custom visual direction for the thumbnail"},
                "wait_for_ready": {"type": "boolean", "default": False, "description": "If true, waits until assets & thumbnail are ready (up to 90s)"},
            },
            "required": ["topic"],
        },
    },
    {
        "name": "get_reel",
        "description": "Retrieve full metadata, scenes, playback URLs, thumbnail_url, mp4_url, and QA review for a reel.",
        "inputSchema": {
            "type": "object",
            "properties": {"reel_id": {"type": "string"}},
            "required": ["reel_id"],
        },
    },
    {
        "name": "list_reels",
        "description": "List recently generated VectorReel projects with their titles, themes, moods, thumbnail_urls, and MP4 statuses.",
        "inputSchema": {
            "type": "object",
            "properties": {"limit": {"type": "integer", "default": 12, "minimum": 1, "maximum": 50}},
        },
    },
    {
        "name": "generate_thumbnail",
        "description": (
            "Generate a standalone high-CTR cover thumbnail via Gemini Nano Banana 2.1 without creating a video. "
            "Follows 9:16 safe-zone bullseye rules (survives Instagram 1:1/3:4 grid crops and TikTok/Reels/Shorts UI)."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "prompt": {"type": "string", "description": "Visual subject / art direction for the thumbnail"},
                "topic": {"type": "string", "description": "Optional topic fallback if prompt is omitted"},
                "headline": {"type": "string", "description": "Short 2-4 word cover headline (optional)"},
                "theme": {"type": "string", "enum": ["auto", "vox", "kurzgesagt", "swiss", "startup"], "default": "auto"},
                "mood": {"type": "string", "enum": ["auto", "curious", "cinematic", "witty", "conversational", "bold"], "default": "auto"},
                "aspect_ratio": {"type": "string", "enum": ["9:16", "4:5", "1:1", "16:9"], "default": "9:16"},
                "include_text": {"type": "boolean", "default": True},
                "brand_context": {"type": "string", "description": "Optional Fab16 Brand Brain visual/voice DNA context"},
            },
        },
    },
    {
        "name": "update_reel_thumbnail",
        "description": "Generate, add, or customize a Nano Banana 2.1 thumbnail separately for an existing reel.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "reel_id": {"type": "string"},
                "prompt": {"type": "string", "description": "Custom thumbnail visual concept (omit to auto-generate from reel)"},
                "headline": {"type": "string", "description": "Short 2-4 word cover headline override"},
                "theme": {"type": "string", "enum": ["auto", "vox", "kurzgesagt", "swiss", "startup"], "default": "auto"},
                "mood": {"type": "string", "enum": ["auto", "curious", "cinematic", "witty", "conversational", "bold"], "default": "auto"},
                "aspect_ratio": {"type": "string", "enum": ["9:16", "4:5", "1:1", "16:9"], "default": "9:16"},
                "include_text": {"type": "boolean", "default": True},
                "brand_context": {"type": "string"},
            },
            "required": ["reel_id"],
        },
    },
    {
        "name": "ai_edit_reel",
        "description": "Apply a natural-language edit to a reel (visuals, motion physics, multi-object props, captions, theme, or music) with optional playhead timestamp context.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "reel_id": {"type": "string"},
                "prompt": {"type": "string", "description": "Natural-language edit instruction"},
                "current_timestamp_s": {"type": "number", "default": 0.0},
                "current_scene_index": {"type": "integer"},
            },
            "required": ["reel_id", "prompt"],
        },
    },
    {
        "name": "revoice_reel",
        "description": "Switch an existing reel's tone/mood and re-voice all scenes with Gradium TTS + matching background music.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "reel_id": {"type": "string"},
                "mood": {"type": "string", "enum": ["curious", "cinematic", "witty", "conversational", "bold"]},
                "voice_id": {"type": "string"},
                "rewrite_script": {"type": "boolean", "default": True},
            },
            "required": ["reel_id", "mood"],
        },
    },
    {
        "name": "update_reel_music",
        "description": "Toggle background music ON/OFF or swap the music track on a reel.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "reel_id": {"type": "string"},
                "music_enabled": {"type": "boolean", "default": True},
                "music_track": {"type": "string"},
            },
            "required": ["reel_id"],
        },
    },
    {
        "name": "export_reel_mp4",
        "description": "Render or re-export the clean 1080x1920 H.264/AAC MP4 video with synced captions and mixed music.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "reel_id": {"type": "string"},
                "theme": {"type": "string", "enum": ["vox", "kurzgesagt", "swiss", "startup"]},
                "music_enabled": {"type": "boolean"},
                "music_track": {"type": "string"},
            },
            "required": ["reel_id"],
        },
    },
    {
        "name": "review_reel",
        "description": "Run fast multimodal Vision QA + automatic self-healing on a reel's scenes and transitions.",
        "inputSchema": {
            "type": "object",
            "properties": {"reel_id": {"type": "string"}},
            "required": ["reel_id"],
        },
    },
    {
        "name": "list_creative_catalog",
        "description": "List available visual themes, tone/mood presets, background music tracks, Gradium narrator voices, and thumbnail guidelines.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "list_social_accounts",
        "description": "Check Zernio connection status and list all connected social media accounts (TikTok, Instagram, YouTube, LinkedIn, X, Threads, Bluesky, Facebook, Pinterest).",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "get_social_connect_url",
        "description": "Generate a Zernio OAuth connect URL so the user can link a social account (tiktok, instagram, youtube, linkedin, twitter, threads, bluesky, facebook, pinterest).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "platform": {
                    "type": "string",
                    "enum": ["tiktok", "instagram", "youtube", "linkedin", "twitter", "threads", "bluesky", "facebook", "pinterest"],
                },
                "redirect_url": {"type": "string", "description": "Optional URL to redirect back to after OAuth"},
            },
            "required": ["platform"],
        },
    },
    {
        "name": "publish_reel_to_socials",
        "description": "Upload a reel's 1080x1920 MP4 (or thumbnail) to Zernio and publish immediately, schedule, or save as a draft across connected social accounts.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "reel_id": {"type": "string"},
                "platforms": {
                    "type": "array",
                    "description": "Target connected accounts from list_social_accounts (omit or pass [] when mode='draft')",
                    "items": {
                        "type": "object",
                        "properties": {
                            "platform": {"type": "string"},
                            "account_id": {"type": "string"},
                        },
                        "required": ["platform", "account_id"],
                    },
                },
                "mode": {"type": "string", "enum": ["publish_now", "schedule", "draft"], "default": "draft"},
                "scheduled_for": {"type": "string", "description": "ISO 8601 UTC timestamp when mode='schedule'"},
                "caption": {"type": "string", "description": "Optional caption override (defaults to reel social_caption + hashtags)"},
                "media_mode": {"type": "string", "enum": ["video", "thumbnail", "none"], "default": "video"},
            },
            "required": ["reel_id"],
        },
    },
    {
        "name": "list_social_posts",
        "description": "List recent published, scheduled, and draft social posts in Zernio.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "limit": {"type": "integer", "default": 15, "minimum": 1, "maximum": 50},
                "status": {"type": "string", "enum": ["draft", "scheduled", "published", "failed"]},
            },
        },
    },
    {
        "name": "get_traction_analytics",
        "description": (
            "Query live ClickHouse Cloud analytics for VectorReel: real-time traction funnel (page views, plays, "
            "watch completion rate, MP4 & thumbnail downloads, shares, social publishes), A/B performance by tone/mood "
            "and visual theme, top-performing reels, and AI pipeline stage latency (avg & p95 ms)."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "days": {"type": "integer", "default": 30, "minimum": 1, "maximum": 365},
            },
        },
    },
]


async def dispatch_vectorreel_tool(name: str, args: dict[str, Any]) -> Any:
    if name == "generate_reel":
        req = CreateReelRequest(
            topic=args["topic"],
            mode=args.get("mode", "auto"),
            theme=args.get("theme", "auto"),
            mood=args.get("mood", "auto"),
            language=args.get("language", "en"),
            voice_id=args.get("voice_id"),
            num_scenes=int(args.get("num_scenes", 4)),
            music_enabled=bool(args.get("music_enabled", True)),
            music_track=args.get("music_track"),
            generate_thumbnail=bool(args.get("generate_thumbnail", True)),
            thumbnail_prompt=args.get("thumbnail_prompt"),
        )
        reel = create_reel(req)
        if args.get("wait_for_ready"):
            deadline = time.monotonic() + 95.0
            while time.monotonic() < deadline:
                cur = load_reel(reel.id)
                if cur and cur.status in ("ready", "error"):
                    reel = cur
                    break
                await asyncio.sleep(1.5)
        return reel.model_dump()

    if name == "get_reel":
        reel = load_reel(args["reel_id"])
        if not reel:
            raise KeyError(f"Reel '{args['reel_id']}' not found")
        return reel.model_dump()

    if name == "list_reels":
        limit = int(args.get("limit", 12))
        return [
            {
                "id": r.id,
                "title": r.title or r.topic,
                "status": r.status,
                "mode": r.mode,
                "theme": r.theme,
                "mood": r.mood,
                "music_track": r.music_track,
                "total_duration_s": r.total_duration_s,
                "thumbnail_url": r.thumbnail_url,
                "thumbnail_status": r.thumbnail_status,
                "mp4_url": r.mp4_url,
                "mp4_status": r.mp4_status,
                "review_score": r.review.score if r.review else None,
            }
            for r in list_reels(limit=limit)
        ]

    if name == "generate_thumbnail":
        req = GenerateThumbnailRequest(
            prompt=args.get("prompt"),
            topic=args.get("topic"),
            headline=args.get("headline"),
            theme=args.get("theme", "auto"),
            mood=args.get("mood", "auto"),
            aspect_ratio=args.get("aspect_ratio", "9:16"),
            include_text=bool(args.get("include_text", True)),
            brand_context=args.get("brand_context"),
        )
        return await generate_standalone_thumbnail(req)

    if name == "update_reel_thumbnail":
        req = GenerateThumbnailRequest(
            prompt=args.get("prompt"),
            headline=args.get("headline"),
            theme=args.get("theme", "auto"),
            mood=args.get("mood", "auto"),
            aspect_ratio=args.get("aspect_ratio", "9:16"),
            include_text=bool(args.get("include_text", True)),
            brand_context=args.get("brand_context"),
        )
        updated = await regenerate_reel_thumbnail(args["reel_id"], req)
        return {
            "reel_id": updated.id,
            "thumbnail_url": updated.thumbnail_url,
            "thumbnail_prompt": updated.thumbnail_prompt,
            "thumbnail_headline": updated.thumbnail_headline,
            "thumbnail_status": updated.thumbnail_status,
        }

    if name == "ai_edit_reel":
        req = AiEditRequest(
            prompt=args["prompt"],
            current_timestamp_s=float(args.get("current_timestamp_s", 0.0)),
            current_scene_index=args.get("current_scene_index"),
        )
        updated, summary, edited_scenes = await ai_edit_reel(args["reel_id"], req)
        return {
            "reel_id": updated.id,
            "summary": summary,
            "edited_scenes": edited_scenes,
            "reel": updated.model_dump(),
        }

    if name == "revoice_reel":
        req = RevoiceReelRequest(
            mood=args["mood"],
            voice_id=args.get("voice_id"),
            rewrite_script=bool(args.get("rewrite_script", True)),
        )
        updated = await revoice_reel(args["reel_id"], req)
        return updated.model_dump()

    if name == "update_reel_music":
        reel = load_reel(args["reel_id"])
        if not reel:
            raise KeyError(f"Reel '{args['reel_id']}' not found")
        reel.music_enabled = bool(args.get("music_enabled", True))
        if args.get("music_track"):
            if not music_path_for(args["music_track"]):
                raise ValueError(f"Unknown music track '{args['music_track']}'")
            reel.music_track = args["music_track"]
        reel.mp4_status = "idle"
        reel.mp4_url = None
        save_reel(reel)
        return {
            "reel_id": reel.id,
            "music_enabled": reel.music_enabled,
            "music_track": reel.music_track,
        }

    if name == "export_reel_mp4":
        reel = load_reel(args["reel_id"])
        if not reel:
            raise KeyError(f"Reel '{args['reel_id']}' not found")
        dirty = False
        if args.get("theme") and args["theme"] in THEME_PRESETS:
            reel.theme = args["theme"]
            dirty = True
        if args.get("music_enabled") is not None:
            reel.music_enabled = bool(args["music_enabled"])
            dirty = True
        if args.get("music_track") and music_path_for(args["music_track"]):
            reel.music_track = args["music_track"]
            dirty = True
        if dirty:
            reel.mp4_status = "idle"
            reel.mp4_url = None
            save_reel(reel)
        updated = await export_reel_mp4_task(args["reel_id"])
        if updated is None:
            raise ValueError(f"Reel '{args['reel_id']}' not found after export")
        return {
            "reel_id": updated.id,
            "mp4_url": updated.mp4_url,
            "mp4_status": updated.mp4_status,
            "thumbnail_url": updated.thumbnail_url,
        }

    if name == "review_reel":
        updated = await run_review_task(args["reel_id"])
        if not updated:
            raise KeyError(f"Reel '{args['reel_id']}' not found")
        return updated.review.model_dump() if updated.review else {}

    if name == "list_creative_catalog":
        voices = await list_voices()
        return {
            "themes": THEME_PRESETS,
            "moods": {k: {m: v for m, v in cfg.items() if m != "script_guidance"} for k, cfg in MOOD_PRESETS.items()},
            "music_tracks": list_music_tracks(),
            "voices": voices[:25],
            "thumbnail_best_practices": THUMBNAIL_BEST_PRACTICES,
        }

    if name == "list_social_accounts":
        return await get_zernio_status()

    if name == "get_social_connect_url":
        return await get_zernio_connect_url(
            platform=args["platform"],
            redirect_url=args.get("redirect_url"),
        )

    if name == "publish_reel_to_socials":
        reel = load_reel(args["reel_id"])
        if not reel:
            raise KeyError(f"Reel '{args['reel_id']}' not found")
        mode = args.get("mode", "draft")
        media_mode = args.get("media_mode", "video")
        media_items: list[dict[str, Any]] = []
        rdir = DATA_DIR / reel.id
        if media_mode == "video":
            mp4_path = rdir / "reel.mp4"
            if not mp4_path.exists() or reel.mp4_status != "ready":
                await export_reel_mp4_task(reel.id)
                reel = load_reel(reel.id) or reel
            uploaded = await upload_zernio_media(mp4_path, content_type="video/mp4")
            media_items.append({"type": "video", "url": uploaded["url"]})
        elif media_mode == "thumbnail":
            thumb_path = rdir / "thumbnail.png"
            uploaded = await upload_zernio_media(thumb_path, content_type="image/png")
            media_items.append({"type": "image", "url": uploaded["url"]})
        final_content = build_reel_caption(
            caption=args.get("caption"),
            fallback_caption=reel.social_caption or reel.viral_hook or reel.title or reel.topic,
            hashtags=reel.hashtags,
            music_enabled=bool(reel.music_enabled),
            music_track=reel.music_track,
        )
        targets = [
            {"platform": p["platform"], "accountId": p.get("account_id") or p.get("accountId")}
            for p in (args.get("platforms") or [])
        ]
        return await create_social_post(
            content=final_content,
            title=(reel.title or reel.topic)[:100],
            platforms=targets,
            media_items=media_items or None,
            publish_now=(mode == "publish_now"),
            scheduled_for=args.get("scheduled_for") if mode == "schedule" else None,
            is_draft=(mode == "draft"),
            hashtags=reel.hashtags,
            metadata={"source": "vectorreel-mcp", "reel_id": reel.id},
        )

    if name == "list_social_posts":
        return {"posts": await list_zernio_posts(limit=int(args.get("limit", 15)), status=args.get("status"))}

    if name == "get_traction_analytics":
        return await get_analytics_overview(
            days=int(args.get("days", 30)),
            existing_reels=list_reels(limit=100),
        )

    raise KeyError(f"Unknown VectorReel MCP tool '{name}'")


@vectorreel_mcp_router.get("/mcp/vectorreel")
async def vectorreel_mcp_info():
    return {
        "name": "fab16-vectorreel-mcp",
        "version": "1.0.0",
        "protocolVersion": MCP_PROTOCOL_VERSION,
        "transport": "streamable-http-jsonrpc",
        "endpoint": "/mcp/vectorreel",
        "tools": [t["name"] for t in VECTORREEL_MCP_TOOLS],
    }


@vectorreel_mcp_router.post("/mcp/vectorreel")
async def vectorreel_mcp_jsonrpc(request: Request):
    body = await request.json()
    req_id = body.get("id")
    method = body.get("method", "")
    params = body.get("params") or {}

    try:
        if method == "initialize":
            result = {
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "capabilities": {"tools": {"listChanged": False}, "resources": {"listChanged": False}},
                "serverInfo": {"name": "fab16-vectorreel", "version": "1.0.0"},
            }
        elif method in ("notifications/initialized", "ping"):
            result = {}
        elif method == "tools/list":
            result = {"tools": VECTORREEL_MCP_TOOLS}
        elif method == "tools/call":
            tname = params.get("name", "")
            targs = params.get("arguments") or {}
            t0 = time.perf_counter()
            try:
                data = await dispatch_vectorreel_tool(tname, targs)
                fire_and_forget(
                    record_span(
                        stage="mcp_call",
                        duration_ms=int((time.perf_counter() - t0) * 1000),
                        ok=True,
                        reel_id=str(targs.get("reel_id") or ""),
                        detail=tname,
                    )
                )
            except Exception as exc:
                fire_and_forget(
                    record_span(
                        stage="mcp_call",
                        duration_ms=int((time.perf_counter() - t0) * 1000),
                        ok=False,
                        reel_id=str(targs.get("reel_id") or ""),
                        detail=f"{tname}: {str(exc)[:100]}",
                    )
                )
                raise
            result = {
                "content": [{"type": "text", "text": json.dumps(data, indent=2)}],
                "structuredContent": data if isinstance(data, dict) else {"result": data},
                "isError": False,
            }
        elif method == "resources/list":
            resources: list[dict[str, Any]] = [
                {
                    "uri": "vectorreel://capabilities",
                    "name": "VectorReel Creative Catalog & Thumbnail Guidelines",
                    "mimeType": "application/json",
                    "description": "Themes, moods, music tracks, voices, and Nano Banana 2.1 thumbnail best practices.",
                },
                {
                    "uri": "vectorreel://analytics",
                    "name": "ClickHouse Live Traction & Creative Intelligence",
                    "mimeType": "application/json",
                    "description": "Real-time ClickHouse Cloud viewer funnel, A/B performance by mood/theme, top reels, and AI stage latency.",
                },
            ]
            for r in list_reels(limit=15):
                resources.append(
                    {
                        "uri": f"vectorreel://reel/{r.id}",
                        "name": f"{r.title or r.topic} — Reel JSON",
                        "mimeType": "application/json",
                        "description": f"Full VectorReel project metadata, scenes, thumbnail_url, and mp4_url ({r.status}).",
                    }
                )
            result = {"resources": resources}
        elif method == "resources/read":
            uri = str(params.get("uri", ""))
            if uri == "vectorreel://capabilities":
                cat = await dispatch_vectorreel_tool("list_creative_catalog", {})
                result = {
                    "contents": [{"uri": uri, "mimeType": "application/json", "text": json.dumps(cat, indent=2)}]
                }
            elif uri == "vectorreel://analytics":
                snap = await get_analytics_overview(days=30, existing_reels=list_reels(limit=100))
                result = {
                    "contents": [{"uri": uri, "mimeType": "application/json", "text": json.dumps(snap, indent=2)}]
                }
            elif uri.startswith("vectorreel://reel/"):
                rid = uri.replace("vectorreel://reel/", "").strip("/")
                reel = load_reel(rid)
                if not reel:
                    raise KeyError(f"Reel '{rid}' not found")
                result = {
                    "contents": [{"uri": uri, "mimeType": "application/json", "text": reel.model_dump_json(indent=2)}]
                }
            else:
                raise ValueError(f"Unknown resource URI: {uri}")
        else:
            return JSONResponse(
                {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Method not found: {method}"}},
                status_code=200,
            )

        return JSONResponse({"jsonrpc": "2.0", "id": req_id, "result": result})
    except Exception as exc:
        return JSONResponse(
            {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32000, "message": str(exc)},
            },
            status_code=200,
        )
