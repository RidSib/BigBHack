from __future__ import annotations

import asyncio
import io
import json
import time
from pathlib import Path

import resvg_py
from PIL import Image, ImageDraw
from pydantic import BaseModel, Field
from google import genai
from google.genai import types

from app.config import settings
from app.models import ReelProject, ReelReview, ReviewIssue, THEME_PRESETS, TransitionType, VisualType
from app.services.renderer_svc import (
    _hex_to_rgb,
    _invert_dark_ink_for_dark_theme,
    _remove_white_canvas_bg,
    _theme_verticalized_svg,
)


class _VisionIssue(BaseModel):
    scene_index: int | None = None
    severity: str = "info"
    issue: str
    suggestion: str = ""
    suggested_espresso_prompt: str | None = None
    suggested_visual_type: VisualType | None = None
    suggested_narration: str | None = None
    suggested_transition: TransitionType | None = None


class _VisionReviewOut(BaseModel):
    visual_craft: float = Field(description="1.0 to 10.0: crispness, rich color contrast, zero silhouettes/white-boxes/overlaps/clipping")
    data_alignment: float = Field(description="1.0 to 10.0: chart/map accuracy, exact spoken-to-printed number sync, visual relevance to narration")
    voice_soul: float = Field(description="1.0 to 10.0: natural human storytelling rhythm, warmth, contractions, zero corporate brochure stiffness")
    flow_cohesion: float = Field(description="1.0 to 10.0: palette consistency across all scenes and logical beat-to-beat visual transitions")
    verdict: str = Field(description="Crisp 6 to 12 word director summary")
    visual_cohesion: str = Field(description="1 short sentence on how well the scenes visually connect")
    pacing_note: str = Field(description="1 short sentence on script rhythm and voiceover soul")
    transition_note: str = Field(description="1 short sentence on beat-to-beat continuity")
    issues: list[_VisionIssue] = Field(default_factory=list)


def _build_contact_sheet_png(reel: ReelProject, reel_dir: Path) -> bytes:
    """Build ONE theme-accurate 2x2 contact sheet (720x720 PNG) matching real rendered cards for honest vision QA."""
    scenes = reel.scenes[:4]
    cols = 2
    rows = 2 if len(scenes) > 2 else 1
    tile = 360
    theme = THEME_PRESETS.get(reel.theme, THEME_PRESETS["vox"])
    bg_rgb = _hex_to_rgb(theme["bg"])
    accent_rgb = _hex_to_rgb(theme["accent"])
    accent_ink_rgb = _hex_to_rgb(theme["accent_ink"])
    is_dark = sum(bg_rgb) < 300
    card_bg = tuple(min(255, c + 16) for c in bg_rgb) if is_dark else (244, 236, 214)

    sheet = Image.new("RGB", (cols * tile, rows * tile), bg_rgb)
    draw = ImageDraw.Draw(sheet)

    for idx, sc in enumerate(scenes):
        r = idx // cols
        c = idx % cols
        x0, y0 = c * tile, r * tile

        tile_fill = (255, 255, 255) if sc.visual_type == "map" else card_bg
        draw.rectangle((x0 + 6, y0 + 36, x0 + tile - 6, y0 + tile - 6), fill=tile_fill)

        img: Image.Image | None = None
        raster_path = reel_dir / f"scene_{sc.index}_raster.png"
        svg_path = reel_dir / f"scene_{sc.index}.svg"
        try:
            if raster_path.exists():
                img = Image.open(raster_path).convert("RGBA")
            elif svg_path.exists():
                svg_raw = _theme_verticalized_svg(svg_path.read_text(encoding="utf-8"), theme)
                png = resvg_py.svg_to_bytes(svg_string=svg_raw, width=340)
                img = _remove_white_canvas_bg(Image.open(io.BytesIO(png)).convert("RGBA"))
                if is_dark and sc.visual_type in ("chart", "diagram"):
                    img = _invert_dark_ink_for_dark_theme(img)
        except Exception:
            img = None

        if img is not None:
            sec_path = reel_dir / f"scene_{sc.index}_secondary.svg"
            sec_img: Image.Image | None = None
            if sc.composition != "solo" and sec_path.exists():
                try:
                    spng = resvg_py.svg_to_bytes(svg_string=sec_path.read_text(encoding="utf-8"), width=240)
                    sec_img = _remove_white_canvas_bg(Image.open(io.BytesIO(spng)).convert("RGBA"))
                except Exception:
                    sec_img = None

            if sec_img is not None and sc.composition == "duet_versus":
                # Render crisp, bold side-by-side diagonal pair in contact sheet!
                for idx_p, (im_p, off_x, off_y) in enumerate([(img, -66, -24), (sec_img, 70, 32)]):
                    w, h = im_p.size
                    sc_f = min(182 / max(w, 1), 182 / max(h, 1))
                    r_im = im_p.resize((max(1, int(w * sc_f)), max(1, int(h * sc_f))), Image.Resampling.BILINEAR)
                    px = x0 + tile // 2 + off_x - r_im.width // 2
                    py = y0 + 42 + (tile - 52) // 2 + off_y - r_im.height // 2
                    sheet.paste(r_im, (px, py), r_im)
            else:
                if sec_img is not None and sc.composition == "foreground_backdrop":
                    sw, sh = sec_img.size
                    sf = min((tile - 44) / max(sw, 1), (tile - 64) / max(sh, 1))
                    r_sec = sec_img.resize((max(1, int(sw * sf)), max(1, int(sh * sf))), Image.Resampling.BILINEAR)
                    sheet.paste(r_sec, (x0 + (tile - r_sec.width) // 2, y0 + 42 + ((tile - 52) - r_sec.height) // 2), r_sec)
                w, h = img.size
                scale = min((tile - 36) / max(w, 1), (tile - 56) / max(h, 1))
                nw, nh = max(1, int(w * scale)), max(1, int(h * scale))
                resized = img.resize((nw, nh), Image.Resampling.BILINEAR)
                sheet.paste(resized, (x0 + (tile - nw) // 2, y0 + 42 + ((tile - 52) - nh) // 2), resized)
                if sec_img is not None and sc.composition == "orbit_companion":
                    sw, sh = sec_img.size
                    sf = min(108 / max(sw, 1), 108 / max(sh, 1))
                    r_sec = sec_img.resize((max(1, int(sw * sf)), max(1, int(sh * sf))), Image.Resampling.BILINEAR)
                    sheet.paste(r_sec, (x0 + tile - r_sec.width - 18, y0 + 48), r_sec)

        draw.rectangle((x0, y0, x0 + tile - 1, y0 + tile - 1), outline=accent_rgb if is_dark else (20, 20, 19), width=2)
        draw.rectangle((x0 + 8, y0 + 8, x0 + 130, y0 + 30), fill=accent_rgb)
        draw.text((x0 + 14, y0 + 13), f"SCENE {sc.index + 1} ({sc.visual_type})", fill=accent_ink_rgb)

    buf = io.BytesIO()
    sheet.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def _review_reel_sync(reel: ReelProject, reel_dir: Path) -> ReelReview:
    t0 = time.monotonic()
    deterministic_issues: list[ReviewIssue] = []

    # 1. Instant deterministic checks (0.01s)
    for sc in reel.scenes:
        svg_path = reel_dir / f"scene_{sc.index}.svg"
        if not svg_path.exists() or svg_path.stat().st_size < 250:
            deterministic_issues.append(
                ReviewIssue(
                    scene_index=sc.index,
                    severity="fix",
                    issue=f"Scene {sc.index + 1} vector graphic is missing or empty.",
                    suggestion="Regenerate this scene with a concrete single-object or chart prompt.",
                )
            )
        if sc.duration_s > 9.8:
            deterministic_issues.append(
                ReviewIssue(
                    scene_index=sc.index,
                    severity="warn",
                    issue=f"Scene {sc.index + 1} runs {sc.duration_s:.1f}s (slightly long for short-form).",
                    suggestion="Trim narration to ~16 words for tighter viral pacing.",
                )
            )

    # 2. Fast single-shot Gemini 4 Hydrogen Vision + Continuity Audit (~1.5 - 2.2s)
    contact_png = _build_contact_sheet_png(reel, reel_dir)
    scenes_summary = "\n".join(
        f"Scene {s.index} [{s.visual_type}, {s.duration_s:.1f}s, comp={s.composition}, "
        f"motion={s.motion_action}:{s.motion_intensity}, fx={s.effect_overlay}, transition_to_next={s.transition_to_next}]: "
        f"headline={s.headline!r} | narration={s.narration!r} | primary={s.espresso_prompt!r}"
        + (f" | secondary_prop={s.secondary_espresso_prompt!r}" if s.secondary_espresso_prompt else "")
        for s in reel.scenes
    )

    prompt = f"""You are a senior motion graphics director (Hera.video / Vox) doing a fast post-generation quality review of a 9:16 vector reel.
Inspect the attached 2x2 contact sheet of the actual rendered F13 Espresso SVG frames alongside the script and transitions.

Reel Title: {reel.title or reel.topic}
Mood: {reel.mood}
Scenes:
{scenes_summary}

Evaluate honestly and concisely using this calibrated 1–10 editorial rubric, AND provide concrete repair instructions when any fixable defect lowers quality:

SCORING CALIBRATION (FOLLOW STRICTLY):
- **9.0–10.0:** Broadcast-grade editorial craft — crisp colorful multi-detail visuals, zero overlaps/misfires, exact spoken-to-chart number alignment, soulful human narration, cohesive palette & transitions.
- **8.0–8.9:** Strong, publish-ready Short — clear cohesive vector art, accurate chart/map data, lively human narration with real rhythm, at most minor stylistic tweaks.
- **7.0–7.9:** Good draft with 1–2 concrete visual, orientation, or script-tone opportunities worth polishing in Pass 2.
- **5.0–6.9:** Noticeable visual defects (plain dark silhouettes, inaccurate chart bars, cluttered/overlapping props, off-topic misfires) OR stiff corporate brochure narration.
- **< 5.0:** Blank, broken, unreadable, or completely off-topic frames.

CHECKLIST:
1. Visual clarity, illustration detail & data accuracy of the rendered SVGs (flag flat dark silhouettes lacking contrast/details, inaccurate chart bars, spoken-vs-printed number mismatches, off-topic/misfired props, tiny/cramped text, or overlapping/occluded objects).
2. Narrative & visual continuity between consecutive scenes (suggest a better `suggested_transition` from zoom_through, pan_left, morph_lift, wipe_reveal if a cut feels disconnected).
3. Voiceover soul & human rhythm: check whether any `narration` sounds like stiff B2B brochure copy or flat corporate prose. If a line feels robotic/soulless OR disagrees with a chart number, provide a warmer, punchier 12-17 word spoken rewrite in `suggested_narration` (with contractions & natural 2-beat cadence)!
4. Keep `issues` focused (0 to 3 highest-impact actionable items max; if the reel already looks crisp and soulful at 8.5+, it's fine to return 0-1 minor `info` notes!).
5. **ACTIONABLE AUTO-REPAIRS:** Whenever a scene lowers the score (`severity: "fix"` or `"warn"`), ALWAYS populate:
   - `suggested_espresso_prompt`: a vivid, **multi-colored**, concrete isolated SINGLE physical object prompt (2-3 contrasting colors + explicit visible details, NEVER "matte black" silhouettes, flat cards, or two objects in one prompt!) OR an improved clean chart prompt (and set `suggested_visual_type` if switching type helps).
   - `suggested_narration`: whenever a line sounds dry, corporate, soulless, or mismatches a chart figure.
   - `suggested_transition`: whenever a cut lacks visual continuity."""

    client = genai.Client(api_key=settings.gemini_api_key)
    resp = client.models.generate_content(
        model=settings.gemini_model,
        contents=[
            types.Part.from_bytes(data=contact_png, mime_type="image/png"),
            prompt,
        ],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=_VisionReviewOut,
            temperature=0.2,
        ),
    )

    parsed = (
        _VisionReviewOut.model_validate(resp.parsed)
        if resp.parsed is not None
        else _VisionReviewOut.model_validate(json.loads(resp.text))
    )

    merged_issues = list(deterministic_issues)
    for it in parsed.issues[:4]:
        auto_applied = False
        # Zero-latency auto-improvement: apply recommended connected transition immediately!
        if (
            it.suggested_transition
            and it.scene_index is not None
            and 0 <= it.scene_index < len(reel.scenes)
        ):
            reel.scenes[it.scene_index].transition_to_next = it.suggested_transition
            auto_applied = True

        sev = it.severity if it.severity in ("info", "warn", "fix") else "info"
        merged_issues.append(
            ReviewIssue(
                scene_index=it.scene_index,
                severity=sev,  # type: ignore[arg-type]
                issue=it.issue,
                suggestion=it.suggestion,
                suggested_espresso_prompt=it.suggested_espresso_prompt,
                suggested_visual_type=it.suggested_visual_type,
                suggested_narration=it.suggested_narration,
                auto_applied=auto_applied,
            )
        )

    elapsed_ms = int(round((time.monotonic() - t0) * 1000))
    # Weighted 4-axis composite score prevents flat single-number anchoring and honestly rewards real fixes!
    def _clamp(v: float) -> float:
        return max(1.0, min(10.0, float(v)))

    composite = (
        0.35 * _clamp(parsed.visual_craft)
        + 0.25 * _clamp(parsed.data_alignment)
        + 0.25 * _clamp(parsed.voice_soul)
        + 0.15 * _clamp(parsed.flow_cohesion)
    )
    unfixed_critical = sum(1 for i in merged_issues if i.severity == "fix" and not i.auto_applied)
    composite = max(1.0, min(10.0, composite - 0.8 * unfixed_critical))

    return ReelReview(
        status="ready",
        score=round(composite, 1),
        verdict=parsed.verdict,
        visual_cohesion=parsed.visual_cohesion,
        pacing_note=parsed.pacing_note,
        transition_note=parsed.transition_note,
        duration_ms=elapsed_ms,
        issues=merged_issues,
    )


async def review_reel(reel: ReelProject, reel_dir: Path) -> ReelReview:
    return await asyncio.to_thread(_review_reel_sync, reel, reel_dir)
