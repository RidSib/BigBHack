from __future__ import annotations

import asyncio
import re
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.config import DATA_DIR
from app.services.clickhouse_svc import (
    fire_and_forget,
    get_winning_creative_hints,
    record_event,
    record_generation,
    record_span,
)
from app.models import (
    AiEditRequest,
    CreateReelRequest,
    GenerateThumbnailRequest,
    MOOD_PRESETS,
    ReelProject,
    ReelReview,
    RegenerateSceneRequest,
    ReviewIssue,
    RevoiceReelRequest,
    Scene,
    THEME_PRESETS,
    UpdateReelFormatRequest,
    UpdateReelOutroRequest,
)
from app.services.espresso_svc import generate_vector_asset
from app.services.gemini_svc import (
    generate_storyboard,
    plan_ai_edit,
    rewrite_espresso_prompt,
    rewrite_narration_for_mood,
)
from app.services.gradium_svc import list_voices, synthesize_reel_continuous, synthesize_scene
from app.services.music_svc import music_path_for, pick_appropriate_track
from app.services.renderer_svc import (
    build_master_audio,
    build_master_audio_sync,
    rasterize_map_png_sync,
    render_reel_mp4,
)
from app.services.reviewer_svc import review_reel
from app.services.tavily_svc import research_topic
from app.services.thumbnail_svc import (
    generate_thumbnail_bytes,
    strip_thumbnail_directive,
)

_REELS: dict[str, ReelProject] = {}
_REEL_MTIMES: dict[str, float] = {}
_SUBSCRIBERS: dict[str, list[asyncio.Queue[str]]] = {}


_SAFE_REEL_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$")


def _safe_reel_path(reel_id: str, *parts: str) -> Path:
    cleaned = (reel_id or "").strip()
    if not cleaned or not _SAFE_REEL_ID_RE.fullmatch(cleaned):
        raise ValueError("Invalid reel_id")
    base = DATA_DIR.resolve()
    target = base / cleaned
    for part in parts:
        if ".." in part or "/" in part or "\\" in part:
            raise ValueError("Invalid file path")
        target = target / part
    resolved = target.resolve()
    if not resolved.is_relative_to(base):
        raise ValueError("Reel path escapes data root")
    return resolved


def reel_dir_for(reel_id: str) -> Path:
    d = _safe_reel_path(reel_id)
    d.mkdir(parents=True, exist_ok=True)
    return d


def save_reel(reel: ReelProject) -> None:
    _REELS[reel.id] = reel
    path = reel_dir_for(reel.id) / "project.json"
    path.write_text(reel.model_dump_json(indent=2), encoding="utf-8")
    _REEL_MTIMES[reel.id] = path.stat().st_mtime
    _broadcast(reel)


def _broadcast(reel: ReelProject) -> None:
    queues = _SUBSCRIBERS.get(reel.id, [])
    if not queues:
        return
    payload = reel.model_dump_json()
    for q in list(queues):
        try:
            q.put_nowait(payload)
        except asyncio.QueueFull:
            pass


def subscribe(reel_id: str) -> asyncio.Queue[str]:
    q: asyncio.Queue[str] = asyncio.Queue(maxsize=50)
    _SUBSCRIBERS.setdefault(reel_id, []).append(q)
    return q


def unsubscribe(reel_id: str, q: asyncio.Queue[str]) -> None:
    if reel_id in _SUBSCRIBERS and q in _SUBSCRIBERS[reel_id]:
        _SUBSCRIBERS[reel_id].remove(q)


def _ensure_assets_backfilled(reel: ReelProject) -> None:
    """Backfill flicker-free HiDPI map rasters and seamless master_audio_url for older saved reels."""
    rdir = reel_dir_for(reel.id)
    changed = False
    for sc in reel.scenes:
        if sc.visual_type == "map" and sc.svg_url and not sc.raster_url:
            svg_path = rdir / f"scene_{sc.index}.svg"
            png_path = rdir / f"scene_{sc.index}_raster.png"
            if svg_path.exists():
                try:
                    markers = rasterize_map_png_sync(svg_path.read_text(encoding="utf-8"), png_path, width=1400)
                    sc.raster_url = f"/media/{reel.id}/scene_{sc.index}_raster.png"
                    sc.map_markers = markers
                    changed = True
                except Exception:
                    pass
    if reel.status == "ready" and (not reel.master_audio_url or not (rdir / "reel_audio.wav").exists()):
        has_any_wav = any((rdir / f"scene_{s.index}.wav").exists() for s in reel.scenes)
        if has_any_wav:
            try:
                build_master_audio_sync(reel, rdir)
                reel.master_audio_url = f"/media/{reel.id}/reel_audio.wav?t={uuid.uuid4().hex[:6]}"
                changed = True
            except Exception:
                pass
    # Assign varied smart connected transitions if older reels all defaulted to morph_lift
    if len(reel.scenes) >= 2 and all(s.transition_to_next == "morph_lift" for s in reel.scenes):
        for i, sc in enumerate(reel.scenes[:-1]):
            nxt = reel.scenes[i + 1]
            if sc.visual_type == "drawing" and nxt.visual_type == "map":
                sc.transition_to_next = "zoom_through"
            elif sc.visual_type == "map":
                sc.transition_to_next = "pan_left"
            elif sc.visual_type == "chart" and nxt.visual_type == "chart":
                sc.transition_to_next = "wipe_reveal"
            else:
                sc.transition_to_next = "morph_lift"
        changed = True
    if not reel.music_track:
        reel.music_track = pick_appropriate_track(
            topic=reel.title or reel.topic, mood=reel.mood, mode=reel.mode
        )
        reel.music_enabled = True
        changed = True
    if changed:
        path = rdir / "project.json"
        path.write_text(reel.model_dump_json(indent=2), encoding="utf-8")


def load_reel(reel_id: str) -> ReelProject | None:
    try:
        safe_id = (reel_id or "").strip()
        path = _safe_reel_path(safe_id, "project.json")
    except ValueError:
        return None
    if not path.is_file():
        return _REELS.get(safe_id)
    mtime = path.stat().st_mtime
    if safe_id in _REELS and _REEL_MTIMES.get(safe_id) == mtime:
        return _REELS[safe_id]
    try:
        reel = ReelProject.model_validate_json(path.read_text(encoding="utf-8"))
        _ensure_assets_backfilled(reel)
        _REELS[reel.id] = reel
        _REEL_MTIMES[reel.id] = path.stat().st_mtime
        return reel
    except Exception:
        return None


def list_reels(limit: int = 20) -> list[ReelProject]:
    reels: list[ReelProject] = []
    if DATA_DIR.exists():
        for p in DATA_DIR.glob("*/project.json"):
            rid = p.parent.name
            r = load_reel(rid)
            if r is not None:
                reels.append(r)
    reels.sort(key=lambda r: r.created_at, reverse=True)
    return reels[:limit]


def _count_svg_primitives(svg_text: str) -> int:
    return len(re.findall(r"<(?:path|polygon|polyline|circle|ellipse|rect)\b", svg_text, re.IGNORECASE))


def _calibrate_scene_motion(scene: Scene, mood: str) -> None:
    """Context-aware post-asset choreography guard: match physics to subject & restrain intensity for serious tones."""
    # Maps and charts should stay steady and readable — never vibrate or fly off screen!
    if scene.visual_type in ("map", "chart", "diagram"):
        scene.motion_action = "gentle_breathe"
        scene.effect_overlay = "none"
        scene.composition = "solo"
        scene.secondary_espresso_prompt = None
        return

    # Photo-morph scenes stay solo so the SVG <-> photo wipe lines up pixel-perfectly
    if scene.espresso_photo or scene.photo_url:
        scene.composition = "solo"
        scene.secondary_espresso_prompt = None

    # Never overlap blurry foreground_backdrop images or near-identical duplicate objects!
    if scene.composition == "foreground_backdrop":
        scene.composition = "orbit_companion" if scene.secondary_espresso_prompt else "solo"
    if scene.composition != "solo" and scene.secondary_espresso_prompt:
        stop = {
            "a", "an", "the", "of", "in", "on", "at", "to", "for", "with", "and", "or",
            "small", "large", "big", "modern", "vintage", "sleek", "classic", "clean", "isolated",
            "red", "blue", "yellow", "green", "white", "black", "gold", "golden", "silver",
        }
        w1 = {w for w in re.findall(r"[a-z0-9]{3,}", (scene.espresso_prompt or "").lower()) if w not in stop}
        w2 = {w for w in re.findall(r"[a-z0-9]{3,}", (scene.secondary_espresso_prompt or "").lower()) if w not in stop}
        if not w2 or (w1 & w2):
            scene.composition = "solo"
            scene.secondary_espresso_prompt = None

    # If Gemini left a vehicle/clock/rocket/spacecraft on generic breathe, upgrade it intelligently!
    low = f"{scene.espresso_prompt} {scene.headline}".lower()
    if scene.motion_action == "gentle_breathe":
        if any(k in low for k in ("alarm clock", "bell", "ringing", "telephone", "siren", "jackhammer", "earthquake", "cannon")):
            scene.motion_action = "ring_vibrate"
            if scene.effect_overlay == "none":
                scene.effect_overlay = "ring_waves" if any(k in low for k in ("clock", "bell", "ring", "phone", "siren")) else "shock_rings"
        elif any(k in low for k in ("rocket", "saturn v", "liftoff", "launch")):
            scene.motion_action = "launch_rise"
            if scene.effect_overlay == "none":
                scene.effect_overlay = "speed_lines"
        elif any(k in low for k in ("train", "shinkansen", "concorde", "jet", "plane", "fighter", "spitfire", "formula 1", "race car", "car", "ship", "warship", "submarine", "u-bahn")):
            scene.motion_action = "drive_glide"
            if scene.effect_overlay == "none" and not any(k in low for k in ("ship", "warship", "boat")):
                scene.effect_overlay = "speed_lines"
        elif any(k in low for k in ("telescope", "satellite", "astronaut", "lunar", "space", "drone", "balloon")):
            scene.motion_action = "float_bob"
            if scene.effect_overlay == "none" and any(k in low for k in ("telescope", "satellite", "astronaut", "lunar", "space")):
                scene.effect_overlay = "orbit_stars"
        elif any(k in low for k in ("microchip", "processor", "chip", "heart", "brain", "radar", "sensor", "battery")):
            scene.motion_action = "pulse_beat"
            if scene.effect_overlay == "none":
                scene.effect_overlay = "spark_pulse"
        elif any(k in low for k in ("stopwatch", "pendulum", "scale", "coin", "wrench", "hammer", "metronome")):
            scene.motion_action = "tilt_swing"

    # Tone restraint: keep cinematic & conversational classy/subtle (never cartoonish!)
    if mood in ("cinematic", "conversational") and scene.motion_intensity == "energetic":
        scene.motion_intensity = "moderate"
    if mood == "cinematic" and scene.motion_action == "ring_vibrate":
        scene.motion_intensity = "subtle"


async def _generate_single_scene_assets(
    reel: ReelProject,
    scene: Scene,
    skip_voice: bool = False,
) -> None:
    rdir = reel_dir_for(reel.id)
    scene.asset_status = "generating"
    scene.asset_error = None
    save_reel(reel)

    _calibrate_scene_motion(scene, reel.mood)

    async def _do_vector():
        t_vec = time.perf_counter()
        svg, photo_bytes, final_prompt = await generate_vector_asset(
            prompt=scene.espresso_prompt,
            visual_type=scene.visual_type,
            topic=reel.topic,
            labels=scene.espresso_labels,
            language=reel.language,
            photo=scene.espresso_photo,
        )
        fire_and_forget(
            record_span(
                stage="espresso_svg",
                duration_ms=int((time.perf_counter() - t_vec) * 1000),
                ok=True,
                reel_id=reel.id,
                detail=f"{scene.visual_type}:{scene.composition}",
            )
        )
        # Context-aware geometry guard: if a drawing came back as a near-empty 1-2 shape blob, auto-retry once!
        if scene.visual_type == "drawing" and not photo_bytes and _count_svg_primitives(svg) <= 2 and len(svg) < 1800:
            try:
                better = await rewrite_espresso_prompt(
                    f"{final_prompt} (draw a detailed recognizable physical object with clear silhouette)",
                    "drawing",
                    reel.topic,
                )
                if better and better != final_prompt:
                    svg2, photo2, used2 = await generate_vector_asset(
                        prompt=better,
                        visual_type="drawing",
                        topic=reel.topic,
                        labels=False,
                        language=reel.language,
                        photo=scene.espresso_photo,
                    )
                    if _count_svg_primitives(svg2) > _count_svg_primitives(svg):
                        svg, photo_bytes, final_prompt = svg2, photo2, used2
            except Exception:
                pass

        scene.espresso_prompt = final_prompt
        svg_file = rdir / f"scene_{scene.index}.svg"
        svg_file.write_text(svg, encoding="utf-8")
        nonce = uuid.uuid4().hex[:6]
        scene.svg_url = f"/media/{reel.id}/scene_{scene.index}.svg?t={nonce}"

        # Pre-rasterize heavy maps (>120KB or visual_type=="map") to crisp HiDPI PNG for ZERO flicker!
        if scene.visual_type == "map" or len(svg) > 120_000:
            png_file = rdir / f"scene_{scene.index}_raster.png"
            markers = await asyncio.to_thread(
                rasterize_map_png_sync, svg, png_file, 1400, scene.visual_type != "map"
            )
            scene.raster_url = f"/media/{reel.id}/scene_{scene.index}_raster.png?t={nonce}"
            scene.map_markers = markers
        else:
            scene.raster_url = None
            scene.map_markers = []

        if photo_bytes:
            photo_file = rdir / f"scene_{scene.index}_photo.png"
            photo_file.write_bytes(photo_bytes)
            scene.photo_url = f"/media/{reel.id}/scene_{scene.index}_photo.png?t={nonce}"
            scene.composition = "solo"
            scene.secondary_espresso_prompt = None
            scene.secondary_svg_url = None
        else:
            scene.photo_url = None
            if scene.animation == "photo_morph":
                scene.animation = "draw_reveal"

        # Generate optional SECONDARY companion/duet prop for multi-object dynamic shots!
        if (
            scene.visual_type == "drawing"
            and scene.composition != "solo"
            and scene.secondary_espresso_prompt
            and not scene.photo_url
        ):
            try:
                sec_svg, _, sec_used = await generate_vector_asset(
                    prompt=scene.secondary_espresso_prompt,
                    visual_type="drawing",
                    topic=reel.topic,
                    labels=False,
                    language=reel.language,
                    photo=False,
                )
                if _count_svg_primitives(sec_svg) >= 2:
                    scene.secondary_espresso_prompt = sec_used
                    (rdir / f"scene_{scene.index}_secondary.svg").write_text(sec_svg, encoding="utf-8")
                    scene.secondary_svg_url = f"/media/{reel.id}/scene_{scene.index}_secondary.svg?t={nonce}"
                else:
                    scene.composition = "solo"
                    scene.secondary_svg_url = None
            except Exception:
                scene.composition = "solo"
                scene.secondary_svg_url = None
        else:
            scene.secondary_svg_url = None

        _calibrate_scene_motion(scene, reel.mood)

    async def _do_voice():
        t_tts = time.perf_counter()
        wav_bytes, dur_s, timings = await synthesize_scene(
            text=scene.narration,
            voice_id=reel.voice_id,
            language=reel.language,
            voice_pace=scene.voice_pace,
            voice_energy=scene.voice_energy,
            mood=reel.mood,
            speed_offset=reel.voice_speed_offset,
            energy_offset=reel.voice_energy_offset,
        )
        fire_and_forget(
            record_span(
                stage="gradium_tts",
                duration_ms=int((time.perf_counter() - t_tts) * 1000),
                ok=True,
                reel_id=reel.id,
                detail=f"{reel.mood}:{dur_s:.1f}s",
            )
        )
        wav_file = rdir / f"scene_{scene.index}.wav"
        wav_file.write_bytes(wav_bytes)
        scene.audio_url = f"/media/{reel.id}/scene_{scene.index}.wav?t={uuid.uuid4().hex[:6]}"
        scene.duration_s = dur_s
        scene.word_timings = timings

    try:
        if skip_voice:
            await _do_vector()
        else:
            await asyncio.gather(_do_vector(), _do_voice())
        scene.asset_status = "ready"
    except Exception as exc:
        scene.asset_status = "error"
        scene.asset_error = str(exc)

    reel.total_duration_s = round(sum(s.duration_s for s in reel.scenes), 2)
    ready_cnt = sum(1 for s in reel.scenes if s.asset_status == "ready")
    if reel.status == "generating_assets":
        reel.progress_pct = 35 + int(55 * (ready_cnt / max(len(reel.scenes), 1)))
        reel.progress_message = f"Generated {ready_cnt}/{len(reel.scenes)} scenes (F13 vectors + Gradium voice)..."
    save_reel(reel)


async def _enforce_visual_variety(scenes: list[Scene], topic: str) -> None:
    """Guarantee max 1 map AND max 1 chart/diagram/timeline per reel; convert extras into vivid illustrated drawings."""
    map_count = 0
    chart_like_count = 0
    tasks = []

    async def _convert_to_drawing(sc: Scene) -> None:
        try:
            new_prompt = await rewrite_espresso_prompt(
                f"{sc.headline}: {sc.narration}", "drawing", topic
            )
            if new_prompt:
                sc.espresso_prompt = new_prompt
        except Exception:
            pass
        sc.visual_type = "drawing"
        sc.espresso_labels = False
        if sc.animation == "pan_drift":
            sc.animation = "draw_reveal"

    for sc in scenes:
        is_timeline_or_chart = sc.visual_type in ("chart", "diagram") or any(
            k in sc.espresso_prompt.lower()
            for k in ("timeline of", "flowchart of", "bar chart", "line chart", "cycle diagram")
        )
        if sc.visual_type == "map":
            map_count += 1
            if map_count > 1:
                tasks.append(_convert_to_drawing(sc))
        elif is_timeline_or_chart:
            chart_like_count += 1
            if chart_like_count > 1:
                tasks.append(_convert_to_drawing(sc))

    if tasks:
        await asyncio.gather(*tasks)


async def run_reel_pipeline(reel: ReelProject) -> None:
    t_pipe = time.perf_counter()
    try:
        reel.status = "researching"
        reel.progress_pct = 10
        reel.progress_message = "Researching live facts & figures with Tavily..."
        save_reel(reel)

        # Strip inline thumbnail directives ("create video of X and use Y for thumbnail") before Tavily search!
        clean_topic, regex_thumb_prompt = strip_thumbnail_directive(reel.topic)
        t_tav = time.perf_counter()
        research_text, sources = await research_topic(clean_topic)
        fire_and_forget(
            record_span(
                stage="tavily",
                duration_ms=int((time.perf_counter() - t_tav) * 1000),
                ok=True,
                reel_id=reel.id,
                detail=f"{len(sources)} sources",
            )
        )
        reel.sources = sources

        reel.status = "scripting"
        reel.progress_pct = 25
        mood_label = (
            "Auto-matched"
            if reel.requested_mood == "auto"
            else MOOD_PRESETS[reel.mood]["name"]
        )
        reel.progress_message = f"Directing {mood_label} script & vector beats..."
        save_reel(reel)

        perf_hints = ""
        if "auto" in (reel.requested_mode, reel.requested_theme, reel.requested_mood):
            perf_hints = await get_winning_creative_hints()

        t_sb = time.perf_counter()
        sb = await generate_storyboard(
            topic=reel.topic,
            research_text=research_text,
            mode=reel.requested_mode,
            theme=reel.requested_theme,
            mood=reel.requested_mood,
            num_scenes=reel.num_scenes,
            language=reel.language,
            performance_hints=perf_hints,
            visual_format=reel.requested_visual_format,
            brand_palette=reel.brand_palette,
        )
        fire_and_forget(
            record_span(
                stage="gemini_storyboard",
                duration_ms=int((time.perf_counter() - t_sb) * 1000),
                ok=True,
                reel_id=reel.id,
                detail=f"{sb.suggested_mode}/{sb.suggested_theme}/{sb.suggested_mood}/{sb.suggested_visual_format}",
            )
        )
        reel.title = sb.title
        reel.viral_hook = sb.viral_hook
        reel.social_caption = sb.social_caption
        reel.hashtags = [h.lstrip("#") for h in sb.hashtags]

        # Resolve Auto Format, Auto Visual Style, Auto Layout Format, Auto Tone & Auto Narrator Voice!
        if reel.requested_mode == "auto":
            reel.mode = sb.suggested_mode
        if reel.requested_theme == "auto" and sb.suggested_theme in THEME_PRESETS:
            reel.theme = sb.suggested_theme
        if reel.requested_visual_format == "auto" and getattr(sb, "suggested_visual_format", None):
            reel.visual_format = sb.suggested_visual_format
        if reel.requested_mood == "auto" and sb.suggested_mood in MOOD_PRESETS:
            reel.mood = sb.suggested_mood
            reel.voice_preset = sb.suggested_mood

        if reel.requested_voice_auto:
            if reel.language.startswith("en"):
                reel.voice_id = MOOD_PRESETS[reel.mood]["default_voice_id"]
            else:
                try:
                    cat = await list_voices()
                    lang_match = next(
                        (v["uid"] for v in cat if str(v.get("language", "")).startswith(reel.language)),
                        None,
                    )
                    if lang_match:
                        reel.voice_id = lang_match
                except Exception:
                    pass

        if not reel.music_track:
            reel.music_track = pick_appropriate_track(
                topic=f"{clean_topic} {sb.title}",
                mood=reel.mood,
                mode=reel.mode,
                preferred=sb.suggested_music_track,
            )

        # Resolve thumbnail direction priority: explicit UI/API field -> Gemini inline extraction -> regex extraction -> Gemini auto-cover
        resolved_thumb_prompt = (
            (reel.thumbnail_prompt or "").strip()
            or (sb.extracted_thumbnail_prompt or "").strip()
            or (regex_thumb_prompt or "").strip()
            or (sb.suggested_thumbnail_prompt or "").strip()
            or sb.title
        )
        reel.thumbnail_prompt = resolved_thumb_prompt
        reel.thumbnail_headline = (sb.suggested_thumbnail_headline or sb.title).strip()

        reel.scenes = [
            Scene(
                index=i,
                role=s.role,
                headline=s.headline,
                narration=s.narration,
                visual_type=s.visual_type,
                espresso_prompt=s.espresso_prompt,
                espresso_labels=False,  # Keep 9:16 vertical illustrations crisp & uncluttered!
                espresso_photo=False,  # Avoid overlapping SVG-to-photo scan-wipe artifacts
                animation="draw_reveal" if s.animation == "photo_morph" else s.animation,
                motion_action=s.motion_action,
                motion_intensity=s.motion_intensity,
                effect_overlay=s.effect_overlay,
                composition=s.composition,
                secondary_espresso_prompt=s.secondary_espresso_prompt,
                transition_to_next=s.transition_to_next,
                visual_bridge=s.visual_bridge,
                stat_callout=s.stat_callout,
                voice_pace=s.voice_pace,
                voice_energy=s.voice_energy,
                voice_direction=s.voice_direction,
            )
            for i, s in enumerate(sb.scenes)
        ]

        # Programmatically guarantee <=1 map & <=1 chart/timeline per reel
        await _enforce_visual_variety(reel.scenes, reel.topic)

        reel.status = "generating_assets"
        reel.progress_pct = 35
        reel.progress_message = (
            f"Drawing {len(reel.scenes)} F13 SVG scenes, voicing in {MOOD_PRESETS[reel.mood]['name']} mood"
            + (" & crafting Nano Banana 2.1 cover..." if reel.generate_thumbnail else "...")
        )
        if reel.generate_thumbnail:
            reel.thumbnail_status = "generating"
            reel.thumbnail_error = None
        save_reel(reel)

        async def _do_thumbnail() -> None:
            if not reel.generate_thumbnail:
                return
            t_th = time.perf_counter()
            brand_ctx = None
            if reel.brand_name or reel.brand_palette:
                pal = reel.brand_palette or {}
                brand_ctx = (
                    f"Brand: {reel.brand_name or ''}. "
                    f"Exact Brand Palette (MUST match!): Background={pal.get('bg', '')}, Accent={pal.get('accent', '')}, Ink={pal.get('ink', '')}."
                ).strip()
            try:
                png_bytes, _ = await generate_thumbnail_bytes(
                    visual_subject=reel.thumbnail_prompt or reel.title or clean_topic,
                    headline=reel.thumbnail_headline,
                    theme=reel.theme,
                    mood=reel.mood,
                    aspect_ratio="9:16",
                    include_text=True,
                    brand_context=brand_ctx,
                )
                rdir = reel_dir_for(reel.id)
                (rdir / "thumbnail.png").write_bytes(png_bytes)
                reel.thumbnail_url = f"/media/{reel.id}/thumbnail.png?t={uuid.uuid4().hex[:6]}"
                reel.thumbnail_status = "ready"
                reel.thumbnail_error = None
                fire_and_forget(
                    record_span(
                        stage="nano_banana_thumb",
                        duration_ms=int((time.perf_counter() - t_th) * 1000),
                        ok=True,
                        reel_id=reel.id,
                        detail=reel.theme,
                    )
                )
            except Exception as exc:
                reel.thumbnail_status = "error"
                reel.thumbnail_error = str(exc)[:200]
                fire_and_forget(
                    record_span(
                        stage="nano_banana_thumb",
                        duration_ms=int((time.perf_counter() - t_th) * 1000),
                        ok=False,
                        reel_id=reel.id,
                        detail=str(exc)[:120],
                    )
                )
            save_reel(reel)

        async def _do_continuous_voice() -> None:
            """Synthesize ALL scenes in ONE continuous human storytelling take for natural prosody & flow!"""
            t_tts = time.perf_counter()
            rdir = reel_dir_for(reel.id)
            try:
                slices = await synthesize_reel_continuous(
                    scene_texts=[sc.narration for sc in reel.scenes],
                    voice_id=reel.voice_id,
                    language=reel.language,
                    mood=reel.mood,
                    speed_offset=reel.voice_speed_offset,
                    energy_offset=reel.voice_energy_offset,
                )
                for sc, (wav_bytes, dur_s, timings) in zip(reel.scenes, slices):
                    wav_file = rdir / f"scene_{sc.index}.wav"
                    wav_file.write_bytes(wav_bytes)
                    sc.audio_url = f"/media/{reel.id}/scene_{sc.index}.wav?t={uuid.uuid4().hex[:6]}"
                    sc.duration_s = dur_s
                    sc.word_timings = timings
                reel.total_duration_s = round(sum(s.duration_s for s in reel.scenes), 2)
                fire_and_forget(
                    record_span(
                        stage="gradium_tts_continuous",
                        duration_ms=int((time.perf_counter() - t_tts) * 1000),
                        ok=True,
                        reel_id=reel.id,
                        detail=f"{reel.mood}:{reel.total_duration_s:.1f}s",
                    )
                )
            except Exception:
                # Graceful fallback to per-scene TTS if continuous synthesis fails
                for sc in reel.scenes:
                    wav_bytes, dur_s, timings = await synthesize_scene(
                        text=sc.narration,
                        voice_id=reel.voice_id,
                        language=reel.language,
                        voice_pace=sc.voice_pace,
                        voice_energy=sc.voice_energy,
                        mood=reel.mood,
                        speed_offset=reel.voice_speed_offset,
                        energy_offset=reel.voice_energy_offset,
                    )
                    (rdir / f"scene_{sc.index}.wav").write_bytes(wav_bytes)
                    sc.audio_url = f"/media/{reel.id}/scene_{sc.index}.wav?t={uuid.uuid4().hex[:6]}"
                    sc.duration_s = dur_s
                    sc.word_timings = timings
                reel.total_duration_s = round(sum(s.duration_s for s in reel.scenes), 2)

        await asyncio.gather(
            *[_generate_single_scene_assets(reel, sc, skip_voice=True) for sc in reel.scenes],
            _do_continuous_voice(),
            _do_thumbnail(),
        )

        ready_scenes = [s for s in reel.scenes if s.asset_status == "ready"]
        if not ready_scenes:
            first_err = next((s.asset_error for s in reel.scenes if s.asset_error), "All scenes failed")
            raise RuntimeError(first_err)

        # Build ONE continuous seamless master audio track (voice + subtle bed + transition cues)
        reel.progress_pct = 84
        reel.progress_message = "Mixing seamless studio audio & transition cues..."
        save_reel(reel)
        await build_master_audio(reel, reel_dir_for(reel.id))
        reel.master_audio_url = f"/media/{reel.id}/reel_audio.wav?t={uuid.uuid4().hex[:6]}"

        # Default 2-Pass AI Director Review + Polish Iteration BEFORE final release!
        reel.progress_pct = 90
        reel.progress_message = "AI Director Pass 1/2: auditing visuals, voiceover soul & continuity..."
        save_reel(reel)
        await run_review_task(reel.id, allow_auto_heal=True, trigger_mp4=False)
        refreshed = load_reel(reel.id)
        if refreshed:
            reel = refreshed

        reel.status = "ready"
        reel.progress_pct = 100
        reel.progress_message = (
            f"Reel polished ({reel.review.score:.1f}/10 after {reel.review.iterations} pass{'es' if reel.review.iterations != 1 else ''})! Exporting HD MP4..."
            if reel.review and reel.review.status == "ready"
            else "Reel ready! Exporting HD MP4..."
        )
        save_reel(reel)
        try:
            from app.fab16.services import sync_brand_item_for_reel

            sync_brand_item_for_reel(reel.id)
        except Exception:
            pass
        fire_and_forget(
            record_generation(reel, generation_ms=int((time.perf_counter() - t_pipe) * 1000))
        )

        # Export final polished HD MP4 non-blocking
        asyncio.create_task(export_reel_mp4_task(reel.id))

    except Exception as exc:
        reel.status = "error"
        reel.error = str(exc)
        reel.progress_message = f"Error: {exc}"
        save_reel(reel)
        try:
            from app.fab16.services import sync_brand_item_for_reel

            sync_brand_item_for_reel(reel.id)
        except Exception:
            pass
        fire_and_forget(
            record_generation(reel, generation_ms=int((time.perf_counter() - t_pipe) * 1000))
        )


async def run_review_task(
    reel_id: str,
    allow_auto_heal: bool = True,
    trigger_mp4: bool = True,
) -> ReelProject | None:
    reel = load_reel(reel_id)
    if not reel:
        return None
    reel.review = ReelReview(status="running")
    save_reel(reel)
    t_rev = time.perf_counter()
    try:
        rdir = reel_dir_for(reel_id)
        res = await review_reel(reel, rdir)
        res.iterations = 1
        res.initial_score = res.score
        reel.review = res
        save_reel(reel)
        fire_and_forget(
            record_span(
                stage="vision_review",
                duration_ms=int((time.perf_counter() - t_rev) * 1000),
                ok=True,
                reel_id=reel.id,
                detail=f"pass1={res.score}",
            )
        )

        # Default Director Polish Iteration (Pass 2):
        # Whenever Pass 1 score < 8.4 OR there are actionable visual/narration repairs, automatically
        # upgrade up to 2 flagged scenes (both richer visuals AND more soulful human narration!) in parallel,
        # rebuild master audio if narration changed, and run Pass 2 final verification!
        if allow_auto_heal:
            actionable: list[tuple[int, Any]] = []
            seen_scenes: set[int] = set()
            # Prioritize severity="fix" first, then "warn", then "info" when score < 8.4
            priority = {"fix": 0, "warn": 1, "info": 2}
            sorted_issues = sorted(res.issues, key=lambda x: priority.get(x.severity, 3))
            for iss in sorted_issues:
                if iss.scene_index is None or not (0 <= iss.scene_index < len(reel.scenes)):
                    continue
                if iss.scene_index in seen_scenes:
                    continue
                has_visual_fix = bool(iss.suggested_espresso_prompt and iss.suggested_espresso_prompt.strip())
                has_voice_fix = bool(iss.suggested_narration and iss.suggested_narration.strip())
                should_apply = (
                    iss.severity in ("fix", "warn")
                    or (res.score < 8.4 and (has_visual_fix or has_voice_fix))
                )
                if should_apply and (has_visual_fix or has_voice_fix):
                    actionable.append((iss.scene_index, iss))
                    seen_scenes.add(iss.scene_index)
                if len(actionable) >= 2:
                    break

            if actionable:
                reel.progress_pct = max(reel.progress_pct, 94)
                reel.progress_message = (
                    f"AI Director Polish Pass (Iteration 2/2): upgrading {len(actionable)} scene"
                    f"{'s' if len(actionable) != 1 else ''} from {res.score:.1f}/10..."
                )
                save_reel(reel)

                audio_changed = False

                async def _apply_scene_polish(scene_idx: int, iss: Any) -> bool:
                    sc = reel.scenes[scene_idx]
                    did_audio = False

                    async def _fix_visual() -> None:
                        if not (iss.suggested_espresso_prompt and iss.suggested_espresso_prompt.strip()):
                            return
                        sc.espresso_prompt = iss.suggested_espresso_prompt.strip()
                        if iss.suggested_visual_type in ("drawing", "chart", "map", "diagram"):
                            sc.visual_type = iss.suggested_visual_type
                        elif sc.visual_type == "diagram":
                            sc.visual_type = "drawing"
                        sc.espresso_labels = False
                        sc.espresso_photo = False
                        svg, photo_bytes, used_prompt = await generate_vector_asset(
                            prompt=sc.espresso_prompt,
                            visual_type=sc.visual_type,
                            topic=reel.topic,
                            labels=False,
                            language=reel.language,
                            photo=False,
                        )
                        sc.espresso_prompt = used_prompt
                        (rdir / f"scene_{sc.index}.svg").write_text(svg, encoding="utf-8")
                        tag = uuid.uuid4().hex[:6]
                        sc.svg_url = f"/media/{reel.id}/scene_{sc.index}.svg?t={tag}"
                        if sc.visual_type == "map" or len(svg) > 120_000:
                            png_file = rdir / f"scene_{sc.index}_raster.png"
                            sc.map_markers = await asyncio.to_thread(
                                rasterize_map_png_sync, svg, png_file, 1400, sc.visual_type != "map"
                            )
                            sc.raster_url = f"/media/{reel.id}/scene_{sc.index}_raster.png?t={tag}"
                        else:
                            sc.raster_url = None
                            sc.map_markers = []
                        if sc.visual_type != "drawing":
                            sc.composition = "solo"
                            sc.secondary_espresso_prompt = None
                            sc.secondary_svg_url = None
                        sc.photo_url = None
                        _calibrate_scene_motion(sc, reel.mood)

                    async def _fix_narration() -> bool:
                        if not (iss.suggested_narration and iss.suggested_narration.strip()):
                            return False
                        new_line = iss.suggested_narration.strip()
                        if new_line == sc.narration:
                            return False
                        sc.narration = new_line
                        return True

                    _, did_audio = await asyncio.gather(_fix_visual(), _fix_narration())
                    iss.auto_applied = True
                    return did_audio

                polish_results = await asyncio.gather(
                    *[_apply_scene_polish(sidx, iss) for sidx, iss in actionable],
                    return_exceptions=True,
                )
                audio_changed = any(r is True for r in polish_results)

                if audio_changed:
                    # Re-synthesize all beats in ONE continuous human storytelling take so polished lines blend seamlessly!
                    slices = await synthesize_reel_continuous(
                        scene_texts=[sc.narration for sc in reel.scenes],
                        voice_id=reel.voice_id,
                        language=reel.language,
                        mood=reel.mood,
                        speed_offset=reel.voice_speed_offset,
                        energy_offset=reel.voice_energy_offset,
                    )
                    for sc, (wav_bytes, dur_s, timings) in zip(reel.scenes, slices):
                        (rdir / f"scene_{sc.index}.wav").write_bytes(wav_bytes)
                        sc.audio_url = f"/media/{reel.id}/scene_{sc.index}.wav?t={uuid.uuid4().hex[:6]}"
                        sc.duration_s = dur_s
                        sc.word_timings = timings
                    reel.total_duration_s = round(sum(s.duration_s for s in reel.scenes), 2)
                    await build_master_audio(reel, rdir)
                    reel.master_audio_url = f"/media/{reel.id}/reel_audio.wav?t={uuid.uuid4().hex[:6]}"

                reel.mp4_status = "idle"
                reel.mp4_url = None
                save_reel(reel)

                # Pass 2 final Director Verification!
                t_rev2 = time.perf_counter()
                res2 = await review_reel(reel, rdir)
                res2.iterations = 2
                res2.initial_score = res.score
                # Carry forward a concise record of Pass 1 auto-applied fixes so the user sees what improved!
                applied_from_p1 = [
                    ReviewIssue(
                        scene_index=iss.scene_index,
                        severity="info",
                        issue=f"Pass 1 upgraded: {iss.issue}",
                        suggestion=iss.suggestion,
                        auto_applied=True,
                    )
                    for _, iss in actionable
                    if iss.auto_applied
                ]
                res2.issues = [*applied_from_p1, *res2.issues[:3]]
                reel.review = res2
                save_reel(reel)
                fire_and_forget(
                    record_span(
                        stage="vision_review_pass2",
                        duration_ms=int((time.perf_counter() - t_rev2) * 1000),
                        ok=True,
                        reel_id=reel.id,
                        detail=f"{res.score}->{res2.score}",
                    )
                )
                if trigger_mp4:
                    asyncio.create_task(export_reel_mp4_task(reel.id))

        fire_and_forget(record_generation(reel))
    except Exception as exc:
        reel.review = ReelReview(status="error", verdict=str(exc)[:180])
        save_reel(reel)
    return reel


async def export_reel_mp4_task(reel_id: str) -> ReelProject | None:
    reel = load_reel(reel_id)
    if not reel:
        return None
    if reel.mp4_status == "rendering":
        return reel

    reel.mp4_status = "rendering"
    reel.mp4_error = None
    save_reel(reel)
    t_mp4 = time.perf_counter()

    try:
        rdir = reel_dir_for(reel_id)
        await render_reel_mp4(reel, rdir)
        reel.mp4_url = f"/media/{reel_id}/reel.mp4?t={uuid.uuid4().hex[:6]}"
        reel.mp4_status = "ready"
        reel.progress_message = "Reel & HD MP4 ready!"
        save_reel(reel)
        fire_and_forget(
            record_span(
                stage="mp4_export",
                duration_ms=int((time.perf_counter() - t_mp4) * 1000),
                ok=True,
                reel_id=reel.id,
                detail=f"{reel.theme}:{reel.total_duration_s:.1f}s",
            )
        )
    except Exception as exc:
        reel.mp4_status = "error"
        reel.mp4_error = str(exc)
        save_reel(reel)
        fire_and_forget(
            record_span(
                stage="mp4_export",
                duration_ms=int((time.perf_counter() - t_mp4) * 1000),
                ok=False,
                reel_id=reel.id,
                detail=str(exc)[:120],
            )
        )

    return reel


def create_reel(req: CreateReelRequest) -> ReelProject:
    rid = uuid.uuid4().hex[:10]
    initial_mode = "explainer" if req.mode == "auto" else req.mode
    initial_theme = "vox" if req.theme == "auto" else req.theme
    initial_visual_format = "full_bleed" if req.visual_format == "auto" else req.visual_format
    initial_mood = "curious" if req.mood == "auto" else req.mood
    mood_cfg = MOOD_PRESETS.get(initial_mood, MOOD_PRESETS["curious"])
    voice_is_auto = (not req.voice_id) or (req.voice_id.strip().lower() == "auto")
    reel = ReelProject(
        id=rid,
        created_at=datetime.now(timezone.utc).isoformat(),
        topic=req.topic.strip(),
        mode=initial_mode,  # type: ignore[arg-type]
        theme=initial_theme,  # type: ignore[arg-type]
        visual_format=initial_visual_format,  # type: ignore[arg-type]
        requested_mode=req.mode,
        requested_theme=req.theme,
        requested_visual_format=req.visual_format,
        requested_mood=req.mood,
        requested_voice_auto=voice_is_auto,
        mood=initial_mood,  # type: ignore[arg-type]
        language=req.language or "en",
        voice_id=(mood_cfg["default_voice_id"] if voice_is_auto else req.voice_id.strip()),
        voice_preset=initial_mood,
        voice_speed_offset=req.voice_speed_offset,
        voice_energy_offset=req.voice_energy_offset,
        num_scenes=req.num_scenes,
        music_enabled=req.music_enabled,
        music_track=req.music_track,
        generate_thumbnail=req.generate_thumbnail,
        thumbnail_prompt=(req.thumbnail_prompt.strip() if req.thumbnail_prompt else None),
        brand_id=req.brand_id,
        brand_name=req.brand_name,
        brand_logo_url=req.brand_logo_url,
        brand_tagline=req.brand_tagline,
        brand_palette=req.brand_palette,
        outro_enabled=req.outro_enabled,
        outro_cta=(req.outro_cta or "").strip(),
    )
    save_reel(reel)
    asyncio.create_task(run_reel_pipeline(reel))
    return reel


def toggle_reel_outro(reel_id: str, req: UpdateReelOutroRequest) -> ReelProject:
    """Turn the Brand Promo Outro cut ON or OFF after generation (instant live player update + MP4 invalidation)."""
    reel = load_reel(reel_id)
    if not reel:
        raise KeyError("Reel not found")
    changed = reel.outro_enabled != req.outro_enabled
    reel.outro_enabled = req.outro_enabled
    if req.outro_cta is not None and req.outro_cta.strip() != (reel.outro_cta or "").strip():
        reel.outro_cta = req.outro_cta.strip()
        changed = True
    if req.outro_duration_s is not None and abs(req.outro_duration_s - reel.outro_duration_s) > 0.05:
        reel.outro_duration_s = req.outro_duration_s
        changed = True
    if changed:
        reel.mp4_status = "idle"
        reel.mp4_url = None
        reel.mp4_error = None
    save_reel(reel)
    return reel


def update_reel_visual_format(reel_id: str, req: UpdateReelFormatRequest) -> ReelProject:
    """Switch a reel's visual layout format (full_bleed, split_poster, kinetic_type, spotlight_stage, editorial_card)."""
    reel = load_reel(reel_id)
    if not reel:
        raise KeyError("Reel not found")
    if reel.visual_format != req.visual_format:
        reel.visual_format = req.visual_format
        reel.mp4_status = "idle"
        reel.mp4_url = None
        reel.mp4_error = None
    save_reel(reel)
    return reel


async def revoice_reel(reel_id: str, req: RevoiceReelRequest) -> ReelProject:
    """Switch an existing reel's tone/mood in seconds (keeps F13 SVGs, rewrites & re-voices via Gradium)."""
    reel = load_reel(reel_id)
    if not reel:
        raise KeyError("Reel not found")

    mood_cfg = MOOD_PRESETS.get(req.mood, MOOD_PRESETS["curious"])
    reel.mood = req.mood
    reel.voice_preset = req.mood
    if req.voice_id:
        reel.voice_id = req.voice_id.strip()
    elif reel.language.startswith("en"):
        reel.voice_id = mood_cfg["default_voice_id"]

    # Also auto-match background music to the newly chosen tone so the whole reel vibe stays cohesive
    if reel.music_enabled:
        reel.music_track = pick_appropriate_track(
            topic=f"{reel.topic} {reel.title}",
            mood=reel.mood,
            mode=reel.mode,
        )

    reel.mp4_status = "idle"
    reel.mp4_url = None
    reel.progress_message = f"Switching tone to {mood_cfg['name']}..."
    save_reel(reel)

    # Optionally adapt script wording & acting cues to the new mood via Gemini 4 Hydrogen
    if req.rewrite_script and reel.scenes:
        rewritten = await rewrite_narration_for_mood(
            title=reel.title or reel.topic,
            scenes=reel.scenes,
            target_mood=req.mood,
            language=reel.language,
        )
        reel.viral_hook = rewritten.viral_hook
        reel.social_caption = rewritten.social_caption
        beat_map = {b.index: b for b in rewritten.beats}
        for sc in reel.scenes:
            if sc.index in beat_map:
                b = beat_map[sc.index]
                sc.narration = b.narration
                sc.voice_pace = b.voice_pace
                sc.voice_energy = b.voice_energy
                sc.voice_direction = b.voice_direction

    # Re-synthesize all scenes in parallel (concurrency semaphore = 2 inside gradium_svc)
    rdir = reel_dir_for(reel.id)

    async def _revoice_scene(sc: Scene):
        wav_bytes, dur_s, timings = await synthesize_scene(
            text=sc.narration,
            voice_id=reel.voice_id,
            language=reel.language,
            voice_pace=sc.voice_pace,
            voice_energy=sc.voice_energy,
            mood=reel.mood,
            speed_offset=reel.voice_speed_offset,
            energy_offset=reel.voice_energy_offset,
        )
        (rdir / f"scene_{sc.index}.wav").write_bytes(wav_bytes)
        sc.audio_url = f"/media/{reel.id}/scene_{sc.index}.wav?t={uuid.uuid4().hex[:6]}"
        sc.duration_s = dur_s
        sc.word_timings = timings

    await asyncio.gather(*[_revoice_scene(sc) for sc in reel.scenes])
    await build_master_audio(reel, rdir)
    reel.master_audio_url = f"/media/{reel.id}/reel_audio.wav?t={uuid.uuid4().hex[:6]}"
    reel.progress_message = f"Switched to {mood_cfg['name']} tone! Rendering MP4..."
    save_reel(reel)

    asyncio.create_task(export_reel_mp4_task(reel.id))
    return reel


async def regenerate_scene(reel_id: str, scene_index: int, req: RegenerateSceneRequest) -> ReelProject:
    reel = load_reel(reel_id)
    if not reel:
        raise KeyError("Reel not found")
    if scene_index < 0 or scene_index >= len(reel.scenes):
        raise IndexError("Scene index out of range")

    sc = reel.scenes[scene_index]
    if req.headline is not None:
        sc.headline = req.headline
    if req.narration is not None:
        sc.narration = req.narration
    if req.espresso_prompt is not None:
        sc.espresso_prompt = req.espresso_prompt
    if req.visual_type is not None:
        sc.visual_type = req.visual_type
    if req.espresso_labels is not None:
        sc.espresso_labels = req.espresso_labels
    if req.espresso_photo is not None:
        sc.espresso_photo = req.espresso_photo
    if req.animation is not None:
        sc.animation = req.animation
    if req.stat_callout is not None:
        sc.stat_callout = req.stat_callout or None
    if req.voice_pace is not None:
        sc.voice_pace = req.voice_pace
    if req.voice_energy is not None:
        sc.voice_energy = req.voice_energy
    if req.voice_direction is not None:
        sc.voice_direction = req.voice_direction

    reel.mp4_status = "idle"
    reel.mp4_url = None
    save_reel(reel)

    await _generate_single_scene_assets(reel, sc)
    await build_master_audio(reel, reel_dir_for(reel.id))
    reel.master_audio_url = f"/media/{reel.id}/reel_audio.wav?t={uuid.uuid4().hex[:6]}"
    save_reel(reel)
    asyncio.create_task(export_reel_mp4_task(reel.id))
    return reel


async def ai_edit_reel(reel_id: str, req: AiEditRequest) -> tuple[ReelProject, str, list[int]]:
    """Surgical natural-language AI edit mode using hidden background playback timestamp context."""
    t_ed = time.perf_counter()
    reel = load_reel(reel_id)
    if not reel:
        raise KeyError("Reel not found")

    plan = await plan_ai_edit(
        reel=reel,
        prompt=req.prompt.strip(),
        current_timestamp_s=req.current_timestamp_s,
        current_scene_index=req.current_scene_index,
    )

    # Apply global changes
    if plan.title:
        reel.title = plan.title.strip()
    if plan.theme and plan.theme in THEME_PRESETS:
        reel.theme = plan.theme
    if plan.mood and plan.mood in MOOD_PRESETS:
        reel.mood = plan.mood
        reel.voice_preset = plan.mood
        if reel.language.startswith("en"):
            reel.voice_id = MOOD_PRESETS[plan.mood]["default_voice_id"]
        if plan.music_track is None and reel.music_enabled:
            reel.music_track = pick_appropriate_track(
                topic=f"{reel.topic} {reel.title}",
                mood=reel.mood,
                mode=reel.mode,
            )
    if plan.music_enabled is not None:
        reel.music_enabled = plan.music_enabled
    if plan.music_track and music_path_for(plan.music_track):
        reel.music_track = Path(plan.music_track).name

    rdir = reel_dir_for(reel.id)
    edited_indices: list[int] = []
    any_audio_changed = False

    async def _apply_scene_patch(patch) -> None:
        nonlocal any_audio_changed
        if patch.scene_index < 0 or patch.scene_index >= len(reel.scenes):
            return
        sc = reel.scenes[patch.scene_index]
        edited_indices.append(sc.index)

        visual_changed = bool(patch.regenerate_visual)
        audio_changed = bool(patch.regenerate_audio)

        if patch.headline is not None:
            sc.headline = patch.headline.strip()
        if patch.narration is not None and patch.narration.strip() != sc.narration:
            sc.narration = patch.narration.strip()
            audio_changed = True
        if patch.visual_type is not None and patch.visual_type != sc.visual_type:
            sc.visual_type = patch.visual_type
            visual_changed = True
        if patch.espresso_prompt is not None and patch.espresso_prompt.strip() != sc.espresso_prompt:
            sc.espresso_prompt = patch.espresso_prompt.strip()
            visual_changed = True
        if patch.espresso_photo is not None and patch.espresso_photo != sc.espresso_photo:
            sc.espresso_photo = patch.espresso_photo
            visual_changed = True
        if patch.espresso_labels is not None and patch.espresso_labels != sc.espresso_labels:
            sc.espresso_labels = patch.espresso_labels
            visual_changed = True
        if patch.animation is not None:
            sc.animation = patch.animation
        if patch.motion_action is not None:
            sc.motion_action = patch.motion_action
        if patch.motion_intensity is not None:
            sc.motion_intensity = patch.motion_intensity
        if patch.effect_overlay is not None:
            sc.effect_overlay = patch.effect_overlay
        if patch.composition is not None:
            sc.composition = patch.composition
        if patch.secondary_espresso_prompt is not None and patch.secondary_espresso_prompt.strip() != (sc.secondary_espresso_prompt or ""):
            sc.secondary_espresso_prompt = patch.secondary_espresso_prompt.strip() or None
            visual_changed = True
        if patch.transition_to_next is not None:
            sc.transition_to_next = patch.transition_to_next
        if patch.stat_callout is not None:
            sc.stat_callout = patch.stat_callout.strip() or None
        if patch.voice_pace is not None:
            sc.voice_pace = patch.voice_pace
            audio_changed = True
        if patch.voice_energy is not None:
            sc.voice_energy = patch.voice_energy
            audio_changed = True
        if patch.voice_direction is not None:
            sc.voice_direction = patch.voice_direction
            audio_changed = True

        sub_tasks = []

        if visual_changed:
            async def _regen_visual():
                svg, photo_bytes, used_prompt = await generate_vector_asset(
                    prompt=sc.espresso_prompt,
                    visual_type=sc.visual_type,
                    topic=reel.topic,
                    labels=sc.espresso_labels,
                    language=reel.language,
                    photo=sc.espresso_photo,
                )
                sc.espresso_prompt = used_prompt
                (rdir / f"scene_{sc.index}.svg").write_text(svg, encoding="utf-8")
                tag = uuid.uuid4().hex[:6]
                sc.svg_url = f"/media/{reel.id}/scene_{sc.index}.svg?t={tag}"

                if sc.visual_type == "map" or len(svg) > 120_000:
                    png_file = rdir / f"scene_{sc.index}_raster.png"
                    markers = await asyncio.to_thread(
                        rasterize_map_png_sync, svg, png_file, 1400, sc.visual_type != "map"
                    )
                    sc.raster_url = f"/media/{reel.id}/scene_{sc.index}_raster.png?t={tag}"
                    sc.map_markers = markers
                else:
                    sc.raster_url = None
                    sc.map_markers = []

                if photo_bytes:
                    (rdir / f"scene_{sc.index}_photo.png").write_bytes(photo_bytes)
                    sc.photo_url = f"/media/{reel.id}/scene_{sc.index}_photo.png?t={tag}"
                else:
                    sc.photo_url = None

                if (
                    sc.visual_type == "drawing"
                    and sc.composition != "solo"
                    and sc.secondary_espresso_prompt
                    and not sc.photo_url
                ):
                    try:
                        sec_svg, _, sec_used = await generate_vector_asset(
                            prompt=sc.secondary_espresso_prompt,
                            visual_type="drawing",
                            topic=reel.topic,
                            labels=False,
                            language=reel.language,
                            photo=False,
                        )
                        sc.secondary_espresso_prompt = sec_used
                        (rdir / f"scene_{sc.index}_secondary.svg").write_text(sec_svg, encoding="utf-8")
                        sc.secondary_svg_url = f"/media/{reel.id}/scene_{sc.index}_secondary.svg?t={tag}"
                    except Exception:
                        sc.composition = "solo"
                        sc.secondary_svg_url = None
                elif sc.composition == "solo":
                    sc.secondary_svg_url = None
                _calibrate_scene_motion(sc, reel.mood)

            sub_tasks.append(_regen_visual())

        if audio_changed:
            any_audio_changed = True

            async def _regen_audio():
                wav_bytes, dur_s, timings = await synthesize_scene(
                    text=sc.narration,
                    voice_id=reel.voice_id,
                    language=reel.language,
                    voice_pace=sc.voice_pace,
                    voice_energy=sc.voice_energy,
                    mood=reel.mood,
                    speed_offset=reel.voice_speed_offset,
                    energy_offset=reel.voice_energy_offset,
                )
                (rdir / f"scene_{sc.index}.wav").write_bytes(wav_bytes)
                sc.audio_url = f"/media/{reel.id}/scene_{sc.index}.wav?t={uuid.uuid4().hex[:6]}"
                sc.duration_s = dur_s
                sc.word_timings = timings

            sub_tasks.append(_regen_audio())

        if sub_tasks:
            await asyncio.gather(*sub_tasks)

    if plan.scene_edits:
        await asyncio.gather(*[_apply_scene_patch(p) for p in plan.scene_edits])

    if any_audio_changed:
        await build_master_audio(reel, rdir)
        reel.master_audio_url = f"/media/{reel.id}/reel_audio.wav?t={uuid.uuid4().hex[:6]}"

    reel.mp4_status = "idle"
    reel.mp4_url = None
    save_reel(reel)
    fire_and_forget(
        record_span(
            stage="ai_edit",
            duration_ms=int((time.perf_counter() - t_ed) * 1000),
            ok=True,
            reel_id=reel.id,
            detail=plan.summary[:120],
        )
    )
    fire_and_forget(
        record_event(
            event_type="ai_edit_applied",
            reel_id=reel.id,
            theme=reel.theme,
            mood=reel.mood,
            mode=reel.mode,
            music_track=reel.music_track or "",
            has_thumbnail=bool(reel.thumbnail_url),
            meta={"summary": plan.summary[:140]},
        )
    )
    asyncio.create_task(export_reel_mp4_task(reel.id))
    return reel, plan.summary, sorted(set(edited_indices))


async def regenerate_reel_thumbnail(
    reel_id: str,
    req: GenerateThumbnailRequest,
) -> ReelProject:
    """Generate or customize a reel's Nano Banana 2.1 thumbnail separately at any time."""
    reel = load_reel(reel_id)
    if not reel:
        raise KeyError("Reel not found")

    subject = (
        (req.prompt or "").strip()
        or (req.topic or "").strip()
        or (reel.thumbnail_prompt or "").strip()
        or (reel.scenes[0].espresso_prompt if reel.scenes else "")
        or reel.title
        or reel.topic
    )
    headline = (
        req.headline.strip()
        if req.headline is not None
        else (reel.thumbnail_headline or reel.title or reel.topic)
    )
    resolved_theme = reel.theme if req.theme == "auto" else req.theme
    resolved_mood = reel.mood if req.mood == "auto" else req.mood

    reel.generate_thumbnail = True
    reel.thumbnail_prompt = subject
    reel.thumbnail_headline = headline if req.include_text else None
    reel.thumbnail_status = "generating"
    reel.thumbnail_error = None
    save_reel(reel)

    try:
        png_bytes, _ = await generate_thumbnail_bytes(
            visual_subject=subject,
            headline=headline if req.include_text else None,
            theme=resolved_theme,
            mood=resolved_mood,
            aspect_ratio=req.aspect_ratio,
            include_text=req.include_text,
            brand_context=req.brand_context,
        )
        rdir = reel_dir_for(reel.id)
        (rdir / "thumbnail.png").write_bytes(png_bytes)
        reel.thumbnail_url = f"/media/{reel.id}/thumbnail.png?t={uuid.uuid4().hex[:6]}"
        reel.thumbnail_status = "ready"
        reel.thumbnail_error = None
        save_reel(reel)
    except Exception as exc:
        reel.thumbnail_status = "error"
        reel.thumbnail_error = str(exc)[:200]
        save_reel(reel)
        raise

    return reel
