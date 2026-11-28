from __future__ import annotations

import asyncio
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse

from pydantic import BaseModel

from app.config import DATA_DIR, MUSIC_DIR, settings
from app.models import (
    AiEditRequest,
    CreateReelRequest,
    DesignVoiceRequest,
    GenerateThumbnailRequest,
    MOOD_PRESETS,
    PromoteVoiceRequest,
    PublishedPostRecord,
    RegenerateSceneRequest,
    RevoiceReelRequest,
    THEME_PRESETS,
    UpdateMusicRequest,
    ZernioConnectRequest,
    ZernioCreatePostRequest,
    ZernioPublishBrandItemRequest,
    ZernioPublishReelRequest,
)
from app.services.clickhouse_svc import (
    fire_and_forget,
    get_analytics_overview,
    is_clickhouse_configured,
    record_event,
)
from app.services.gradium_svc import (
    clone_voice_from_b64,
    design_custom_voice,
    list_voices,
    promote_designed_voice,
)
from app.services.music_svc import list_music_tracks, music_path_for
from app.services.pipeline import (
    ai_edit_reel,
    create_reel,
    export_reel_mp4_task,
    list_reels,
    load_reel,
    regenerate_reel_thumbnail,
    regenerate_scene,
    revoice_reel,
    run_review_task,
    save_reel,
    subscribe,
    unsubscribe,
)
from app.services.thumbnail_svc import (
    THUMBNAIL_BEST_PRACTICES,
    generate_standalone_thumbnail,
    thumbnail_file_for,
)
from app.services.zernio_svc import (
    build_reel_caption,
    create_social_post,
    delete_post as delete_zernio_post,
    get_connect_url as get_zernio_connect_url,
    get_zernio_status,
    list_accounts as list_zernio_accounts,
    list_posts as list_zernio_posts,
    now_iso as zernio_now_iso,
    upload_local_media as upload_zernio_media,
)

app = FastAPI(title="VectorReel API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health():
    return {
        "ok": True,
        "services": {
            "espresso": bool(settings.espresso_api_key),
            "gemini": bool(settings.gemini_api_key),
            "gradium": bool(settings.gradium_api_key),
            "tavily": bool(settings.tavily_api_key),
            "zernio": bool(settings.zernio_api_key),
            "clickhouse": is_clickhouse_configured(),
        },
        "gemini_model": settings.gemini_model,
    }


class AnalyticsEventPayload(BaseModel):
    event_type: str
    reel_id: str = ""
    session_id: str = ""
    theme: str = ""
    mood: str = ""
    mode: str = ""
    music_track: str = ""
    has_thumbnail: bool = False
    watch_sec: float = 0.0
    meta: dict | str | None = None


@app.post("/api/analytics/event")
async def post_analytics_event(req: AnalyticsEventPayload):
    # Enrich missing reel creative metadata automatically when reel_id is supplied
    theme, mood, mode, music_track, has_thumb = (
        req.theme,
        req.mood,
        req.mode,
        req.music_track,
        req.has_thumbnail,
    )
    if req.reel_id and (not theme or not mood):
        reel = load_reel(req.reel_id)
        if reel:
            theme = theme or reel.theme
            mood = mood or reel.mood
            mode = mode or reel.mode
            music_track = music_track or (reel.music_track or "")
            has_thumb = has_thumb or bool(reel.thumbnail_url)
    fire_and_forget(
        record_event(
            event_type=req.event_type,
            reel_id=req.reel_id,
            session_id=req.session_id,
            theme=theme,
            mood=mood,
            mode=mode,
            music_track=music_track,
            has_thumbnail=has_thumb,
            watch_sec=req.watch_sec,
            meta=req.meta,
        )
    )
    return {"ok": True}


@app.get("/api/analytics/overview")
async def api_analytics_overview(days: int = 30):
    return await get_analytics_overview(days=days, existing_reels=list_reels(limit=100))


@app.get("/api/themes")
async def get_themes():
    return {"themes": THEME_PRESETS}


@app.get("/api/music")
async def get_music():
    return {"tracks": list_music_tracks()}


@app.get("/media/music/{filename}")
async def serve_music(filename: str):
    target = music_path_for(filename)
    if not target:
        raise HTTPException(status_code=404, detail="Music track not found")
    return FileResponse(target, media_type="audio/mpeg", headers={"Cache-Control": "public, max-age=86400"})


class CloneVoicePayload(BaseModel):
    audio_b64: str
    filename: str = "recording.webm"
    language: str = "en"
    name: str
    description: str | None = None


@app.get("/api/voices")
async def get_voices(refresh: int = 0):
    voices = await list_voices(force_refresh=bool(refresh))
    return {
        "voices": voices,
        "default_voice_id": "2fVrabArxRdGtVgb",
        "moods": MOOD_PRESETS,
    }


@app.post("/api/voices/design")
async def post_design_voice(req: DesignVoiceRequest):
    try:
        return await design_custom_voice(
            prompt=req.prompt,
            language=req.language,
            preview_text=req.preview_text,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/voices/promote")
async def post_promote_voice(req: PromoteVoiceRequest):
    try:
        return await promote_designed_voice(
            embedding_id=req.embedding_id,
            name=req.name,
            description=req.description,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/voices/clone")
async def post_clone_voice(req: CloneVoicePayload):
    try:
        return await clone_voice_from_b64(
            audio_b64=req.audio_b64,
            filename=req.filename,
            language=req.language,
            name=req.name,
            description=req.description,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/reels")
async def get_reels(limit: int = 20):
    return {"reels": [r.model_dump() for r in list_reels(limit=limit)]}


@app.post("/api/reels")
async def post_reel(req: CreateReelRequest):
    reel = create_reel(req)
    return reel.model_dump()


@app.get("/api/reels/{reel_id}")
async def get_reel(reel_id: str):
    reel = load_reel(reel_id)
    if not reel:
        raise HTTPException(status_code=404, detail="Reel not found")
    return reel.model_dump()


@app.get("/api/reels/{reel_id}/events")
async def stream_reel_events(reel_id: str):
    reel = load_reel(reel_id)
    if not reel:
        raise HTTPException(status_code=404, detail="Reel not found")

    q = subscribe(reel_id)

    async def event_gen():
        try:
            # Send immediate snapshot
            current = load_reel(reel_id)
            if current:
                yield f"data: {current.model_dump_json()}\n\n"
            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=15.0)
                    yield f"data: {msg}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            unsubscribe(reel_id, q)

    return StreamingResponse(event_gen(), media_type="text/event-stream")


@app.patch("/api/reels/{reel_id}/music")
async def patch_reel_music(reel_id: str, req: UpdateMusicRequest):
    reel = load_reel(reel_id)
    if not reel:
        raise HTTPException(status_code=404, detail="Reel not found")
    changed = (reel.music_enabled != req.music_enabled) or (
        req.music_track is not None and reel.music_track != req.music_track
    )
    reel.music_enabled = req.music_enabled
    if req.music_track is not None:
        reel.music_track = req.music_track
    if changed:
        reel.mp4_status = "idle"
        reel.mp4_url = None
    save_reel(reel)
    return reel.model_dump()


@app.post("/api/reels/{reel_id}/export")
async def export_reel(
    reel_id: str,
    theme: str | None = None,
    music_enabled: bool | None = None,
    music_track: str | None = None,
):
    reel = load_reel(reel_id)
    if not reel:
        raise HTTPException(status_code=404, detail="Reel not found")
    dirty = False
    if theme and theme in THEME_PRESETS and theme != reel.theme:
        reel.theme = theme  # type: ignore[assignment]
        dirty = True
    if music_enabled is not None and music_enabled != reel.music_enabled:
        reel.music_enabled = music_enabled
        dirty = True
    if music_track and music_track != reel.music_track:
        reel.music_track = music_track
        dirty = True
    if dirty:
        reel.mp4_status = "idle"
        reel.mp4_url = None
        save_reel(reel)
    await export_reel_mp4_task(reel_id)
    updated = load_reel(reel_id)
    assert updated is not None
    return updated.model_dump()


@app.post("/api/reels/{reel_id}/review")
async def post_review_reel(reel_id: str):
    updated = await run_review_task(reel_id)
    if not updated:
        raise HTTPException(status_code=404, detail="Reel not found")
    return updated.model_dump()


@app.post("/api/reels/{reel_id}/revoice")
async def post_revoice_reel(reel_id: str, req: RevoiceReelRequest):
    try:
        updated = await revoice_reel(reel_id, req)
        return updated.model_dump()
    except KeyError:
        raise HTTPException(status_code=404, detail="Reel not found")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/reels/{reel_id}/ai-edit")
async def post_ai_edit_reel(reel_id: str, req: AiEditRequest):
    try:
        updated, summary, edited_scenes = await ai_edit_reel(reel_id, req)
        return {
            "reel": updated.model_dump(),
            "summary": summary,
            "edited_scenes": edited_scenes,
        }
    except KeyError:
        raise HTTPException(status_code=404, detail="Reel not found")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/thumbnails/guidelines")
async def get_thumbnail_guidelines():
    return THUMBNAIL_BEST_PRACTICES


@app.post("/api/thumbnails/generate")
async def post_generate_standalone_thumbnail(req: GenerateThumbnailRequest):
    try:
        return await generate_standalone_thumbnail(req)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/media/thumbnails/{filename}")
async def serve_standalone_thumbnail(filename: str, download: int = 0):
    target = thumbnail_file_for(filename)
    if not target:
        raise HTTPException(status_code=404, detail="Thumbnail not found")
    headers = {"Cache-Control": "no-cache"}
    if download:
        headers["Content-Disposition"] = f'attachment; filename="fab16-{target.name}"'
    return FileResponse(target, media_type="image/png", headers=headers)


@app.post("/api/reels/{reel_id}/thumbnail")
async def post_reel_thumbnail(reel_id: str, req: GenerateThumbnailRequest):
    try:
        updated = await regenerate_reel_thumbnail(reel_id, req)
        return updated.model_dump()
    except KeyError:
        raise HTTPException(status_code=404, detail="Reel not found")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/reels/{reel_id}/scenes/{scene_index}/regenerate")
async def post_regenerate_scene(reel_id: str, scene_index: int, req: RegenerateSceneRequest):
    try:
        updated = await regenerate_scene(reel_id, scene_index, req)
        return updated.model_dump()
    except KeyError:
        raise HTTPException(status_code=404, detail="Reel not found")
    except IndexError:
        raise HTTPException(status_code=400, detail="Invalid scene index")


@app.get("/media/{reel_id}/{filename}")
async def serve_media(reel_id: str, filename: str, download: int = 0):
    # Prevent path traversal
    safe_id = Path(reel_id).name
    safe_name = Path(filename).name
    target = (DATA_DIR / safe_id / safe_name).resolve()
    if not str(target).startswith(str(DATA_DIR.resolve())) or not target.exists():
        raise HTTPException(status_code=404, detail="Media file not found")

    media_types = {
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".wav": "audio/wav",
        ".mp4": "video/mp4",
    }
    mt = media_types.get(target.suffix.lower(), "application/octet-stream")
    headers = {"Cache-Control": "no-cache"}
    if download:
        headers["Content-Disposition"] = f'attachment; filename="vectorreel-{safe_id}{target.suffix}"'
    return FileResponse(target, media_type=mt, headers=headers)


# ─────────────────────────────────────────────────────────────────────────────
# Zernio Social Publishing (OAuth Connect, Media Upload, Publish & Schedule)
# ─────────────────────────────────────────────────────────────────────────────


@app.get("/api/zernio/status")
async def api_zernio_status():
    return await get_zernio_status()


@app.get("/api/zernio/accounts")
async def api_zernio_accounts(platform: str | None = None):
    try:
        accounts = await list_zernio_accounts(platform=platform)
        return {"accounts": accounts}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/zernio/connect")
async def api_zernio_connect(req: ZernioConnectRequest):
    try:
        return await get_zernio_connect_url(
            platform=req.platform.strip().lower(),
            redirect_url=req.redirect_url,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/zernio/posts")
async def api_zernio_list_posts(limit: int = 20, status: str | None = None):
    try:
        posts = await list_zernio_posts(limit=limit, status=status)
        return {"posts": posts}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/zernio/posts")
async def api_zernio_create_post(req: ZernioCreatePostRequest):
    try:
        targets = [
            {
                "platform": p.platform,
                "accountId": p.account_id,
                **({"customContent": p.custom_content} if p.custom_content else {}),
            }
            for p in req.platforms
        ]
        return await create_social_post(
            content=req.content,
            title=req.title,
            platforms=targets,
            publish_now=(req.mode == "publish_now"),
            scheduled_for=req.scheduled_for if req.mode == "schedule" else None,
            is_draft=(req.mode == "draft"),
            timezone_name=req.timezone,
            hashtags=req.hashtags,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/zernio/posts/{post_id}")
async def api_zernio_delete_post(post_id: str):
    try:
        return await delete_zernio_post(post_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/reels/{reel_id}/publish")
async def api_publish_reel_to_zernio(reel_id: str, req: ZernioPublishReelRequest):
    reel = load_reel(reel_id)
    if not reel:
        raise HTTPException(status_code=404, detail="Reel not found")

    try:
        rdir = DATA_DIR / reel.id
        media_items: list[dict] = []

        if req.media_mode == "video":
            mp4_path = rdir / "reel.mp4"
            if not mp4_path.exists() or reel.mp4_status != "ready":
                await export_reel_mp4_task(reel.id)
                reel = load_reel(reel.id) or reel
            if not mp4_path.exists():
                raise RuntimeError("MP4 render did not produce reel.mp4")
            uploaded = await upload_zernio_media(mp4_path, content_type="video/mp4")
            media_item: dict = {"type": "video", "url": uploaded["url"]}
            media_items.append(media_item)
        elif req.media_mode == "thumbnail":
            thumb_path = rdir / "thumbnail.png"
            if not thumb_path.exists():
                raise RuntimeError("No Nano Banana 2.1 thumbnail generated for this reel yet")
            uploaded = await upload_zernio_media(thumb_path, content_type="image/png")
            media_items.append({"type": "image", "url": uploaded["url"]})

        hashtags = req.hashtags if req.hashtags is not None else reel.hashtags
        final_content = build_reel_caption(
            caption=req.caption,
            fallback_caption=reel.social_caption or reel.viral_hook or reel.title or reel.topic,
            hashtags=hashtags,
            music_enabled=bool(reel.music_enabled),
            music_track=reel.music_track,
            include_music_credit=req.include_music_credit,
        )
        targets = [
            {
                "platform": p.platform,
                "accountId": p.account_id,
                **({"customContent": p.custom_content} if p.custom_content else {}),
            }
            for p in req.platforms
        ]
        result = await create_social_post(
            content=final_content,
            title=(req.title or reel.title or reel.topic)[:100],
            platforms=targets,
            media_items=media_items or None,
            publish_now=(req.mode == "publish_now"),
            scheduled_for=req.scheduled_for if req.mode == "schedule" else None,
            is_draft=(req.mode == "draft"),
            timezone_name=req.timezone,
            hashtags=[h.lstrip("#") for h in (hashtags or []) if h.strip()],
            tags=[h.lstrip("#") for h in (hashtags or []) if h.strip()][:10],
            metadata={"source": "vectorreel", "reel_id": reel.id},
        )
        post = result.get("post") or {}
        platform_urls = {
            p["platform"]: p["platform_post_url"]
            for p in (post.get("platforms") or [])
            if p.get("platform") and p.get("platform_post_url")
        }
        record = PublishedPostRecord(
            zernio_post_id=str(post.get("id") or ""),
            status=str(post.get("status") or req.mode),
            mode=req.mode,
            platforms=[p.platform for p in req.platforms],
            scheduled_for=post.get("scheduled_for") or req.scheduled_for,
            created_at=post.get("created_at") or zernio_now_iso(),
            platform_urls=platform_urls,
        )
        reel.published_posts = [record, *reel.published_posts[:19]]
        save_reel(reel)
        fire_and_forget(
            record_event(
                event_type="social_publish",
                reel_id=reel.id,
                theme=reel.theme,
                mood=reel.mood,
                mode=reel.mode,
                music_track=reel.music_track or "",
                has_thumbnail=bool(reel.thumbnail_url),
                meta={"mode": req.mode, "platforms": [p.platform for p in req.platforms]},
            )
        )
        return {
            "message": result.get("message") or "Published via Zernio",
            "post": post,
            "media_items": media_items,
            "reel": reel.model_dump(),
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/brands/{brand_id}/schedule/{item_id}/publish")
async def api_publish_brand_schedule_item(
    brand_id: str,
    item_id: str,
    req: ZernioPublishBrandItemRequest,
):
    from app.fab16.services import get_brand_or_raise

    try:
        brand = get_brand_or_raise(brand_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Brand not found")

    item = next((s for s in brand.schedule if s.id == item_id), None)
    if not item or not item.draft:
        raise HTTPException(status_code=404, detail="Generated schedule draft not found")

    try:
        draft = item.draft
        media_items: list[dict] = []
        if req.include_reel_video and draft.reel_id:
            reel = load_reel(draft.reel_id)
            if reel:
                mp4_path = DATA_DIR / reel.id / "reel.mp4"
                if not mp4_path.exists() or reel.mp4_status != "ready":
                    await export_reel_mp4_task(reel.id)
                if mp4_path.exists():
                    uploaded = await upload_zernio_media(mp4_path, content_type="video/mp4")
                    media_items.append({"type": "video", "url": uploaded["url"]})

        default_text = (
            "\n\n".join(draft.thread_posts)
            if draft.thread_posts
            else f"{draft.headline}\n\n{draft.body}".strip()
        )
        content = (req.content if req.content is not None else default_text).strip()
        targets: list[dict] = []
        for p in req.platforms:
            entry: dict = {"platform": p.platform, "accountId": p.account_id}
            if p.custom_content:
                entry["customContent"] = p.custom_content
            # Automatically attach X thread items when publishing an x_thread draft to twitter
            if p.platform == "twitter" and draft.thread_posts and len(draft.thread_posts) > 1:
                entry["platformSpecificData"] = {
                    "threadItems": [{"content": t} for t in draft.thread_posts]
                }
            targets.append(entry)

        result = await create_social_post(
            content=content,
            title=(req.title or draft.headline or item.title)[:100],
            platforms=targets,
            media_items=media_items or None,
            publish_now=(req.mode == "publish_now"),
            scheduled_for=req.scheduled_for if req.mode == "schedule" else None,
            is_draft=(req.mode == "draft"),
            timezone_name=req.timezone,
            hashtags=[h.lstrip("#") for h in (draft.hashtags or []) if h.strip()],
            metadata={"source": "fab16", "brand_id": brand.id, "schedule_item_id": item.id},
        )
        return {
            "message": result.get("message") or "Submitted to Zernio",
            "post": result.get("post"),
            "media_items": media_items,
            "brand_id": brand.id,
            "item_id": item.id,
        }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# Fab16 Brand Brain, LLM Wiki, Strategy & MCP Server (isolated package)
from app.fab16.routes import fab16_router  # noqa: E402
from app.fab16.mcp_server import fab16_mcp_router  # noqa: E402
from app.mcp_vectorreel import vectorreel_mcp_router  # noqa: E402

app.include_router(fab16_router)
app.include_router(fab16_mcp_router)
app.include_router(vectorreel_mcp_router)
