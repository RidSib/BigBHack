from __future__ import annotations

import asyncio
import io
import json
import re
import shutil
import subprocess
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from google import genai
from google.genai import types
from PIL import Image, ImageDraw, ImageFilter
from pydantic import BaseModel, Field

from app.config import DATA_DIR, settings
from app.models import (
    AddCarouselSlideRequest,
    AiEditCarouselRequest,
    CarouselAspect,
    CarouselFormat,
    CarouselPlatform,
    CarouselProject,
    CarouselSlide,
    CarouselSlideRole,
    CreateCarouselRequest,
    MoodId,
    RegenerateCarouselSlideRequest,
    UpdateCarouselOutroRequest,
    UpdateCarouselRequest,
)
from app.services.music_svc import TRACK_CATALOG, list_music_tracks, music_path_for, pick_appropriate_track
from app.services.renderer_svc import (
    _contrast_ink,
    _fit_image,
    _hex_to_rgb,
    _is_dark_rgb,
    _load_font,
    _load_logo_rgba,
    _pick_logo_pedestal_bg,
    _wrap_text,
)
from app.services.thumbnail_svc import NANO_BANANA_MODEL

CAROUSELS_DIR = DATA_DIR.parent / "carousels"
CAROUSELS_DIR.mkdir(parents=True, exist_ok=True)

CAROUSEL_DIMENSIONS: dict[str, tuple[int, int]] = {
    "4:5": (1080, 1350),
    "1:1": (1080, 1080),
    "9:16": (1080, 1920),
}

FORMAT_DESCRIPTIONS: dict[str, str] = {
    "meme_remix": "Famous internet meme templates reimagined in fresh bespoke artwork tailored to the brand (e.g. Distracted Boyfriend, Galaxy Brain escalating tiers, Drake No/Yes, Two Buttons, This Is Fine, Starter Pack, Expectation vs Reality, IQ Bell Curve).",
    "comic_strip": "A cohesive multi-panel illustrated comic strip starring a consistent character or duo with expressive faces, clean speech bubbles or panel captions, escalating beat-by-beat to a sharp punchline or brand reveal.",
    "story_progression": "A progressing visual image story where the exact same scene, object, or character visibly transforms across slides — Before → Friction → Turning Point → Breakthrough → Brand Payoff.",
    "editorial_cards": "High-craft graphic editorial swipe deck (magazine typography, crisp visual metaphors, bold data/insight cards) built for high Instagram saves and future LinkedIn carousels.",
    "photo_essay": "Stylized editorial photography sequence with a unified lens, color grade, lighting mood, and narrative progression from slide 1 to final payoff.",
}

_CAROUSEL_LOCKS: dict[str, asyncio.Lock] = {}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _carousel_dir(carousel_id: str) -> Path:
    safe = Path(carousel_id).name
    d = CAROUSELS_DIR / safe
    d.mkdir(parents=True, exist_ok=True)
    return d


def _carousel_lock(carousel_id: str) -> asyncio.Lock:
    lock = _CAROUSEL_LOCKS.get(carousel_id)
    if lock is None:
        lock = asyncio.Lock()
        _CAROUSEL_LOCKS[carousel_id] = lock
    return lock


def save_carousel(project: CarouselProject) -> None:
    project.updated_at = _now_iso()
    cdir = _carousel_dir(project.id)
    tmp = cdir / "carousel.json.tmp"
    final = cdir / "carousel.json"
    tmp.write_text(project.model_dump_json(indent=2), encoding="utf-8")
    tmp.replace(final)


def load_carousel(carousel_id: str) -> CarouselProject | None:
    safe = Path(carousel_id).name
    p = CAROUSELS_DIR / safe / "carousel.json"
    if not p.exists():
        return None
    try:
        return CarouselProject.model_validate_json(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def list_carousels(brand_id: str | None = None, limit: int = 40) -> list[CarouselProject]:
    items: list[CarouselProject] = []
    if not CAROUSELS_DIR.exists():
        return items
    for d in CAROUSELS_DIR.iterdir():
        if not d.is_dir():
            continue
        c = load_carousel(d.name)
        if not c:
            continue
        if brand_id and c.brand_id != brand_id:
            continue
        items.append(c)
    items.sort(key=lambda x: x.updated_at or x.created_at, reverse=True)
    return items[: max(1, min(limit, 100))]


def delete_carousel(carousel_id: str) -> bool:
    safe = Path(carousel_id).name
    target = (CAROUSELS_DIR / safe).resolve()
    if not str(target).startswith(str(CAROUSELS_DIR.resolve())) or not target.exists():
        return False
    shutil.rmtree(target, ignore_errors=True)
    return True


def carousel_file_for(carousel_id: str, filename: str) -> Path | None:
    safe_id = Path(carousel_id).name
    safe_fn = Path(filename).name
    base = (CAROUSELS_DIR / safe_id).resolve()
    target = (base / safe_fn).resolve()
    if str(target).startswith(str(base)) and target.exists() and target.is_file():
        return target
    return None


def _brand_dna_block(brand_id: str | None) -> tuple[str, dict[str, Any]]:
    if not brand_id:
        return "", {}
    try:
        from app.fab16.storage import load_brand

        brand = load_brand(brand_id)
        if not brand:
            return "", {}
        palette_str = ", ".join(
            f"{c.role}={c.hex} ({c.name})" for c in brand.tokens.colors[:6]
        )
        comp_str = "; ".join(
            f"{c.name}: break '{c.category_cliche}' -> '{c.our_counter_angle}'"
            for c in brand.competitors[:3]
        )
        block = (
            f"BRAND IDENTITY DNA (FOLLOW STRICTLY):\n"
            f"- Brand: {brand.name} ({brand.category})\n"
            f"- Tagline: {brand.tokens.tagline}\n"
            f"- Positioning: {brand.tokens.positioning or brand.tokens.one_liner}\n"
            f"- Exact Palette: {palette_str}\n"
            f"- Typography: Display={brand.tokens.typography.display_font}, Body={brand.tokens.typography.body_font}\n"
            f"- Voice Archetype: {brand.tokens.voice.archetype}\n"
            f"- We Are: {', '.join(brand.tokens.we_are[:5])}\n"
            f"- We Are Never: {', '.join(brand.tokens.we_are_never[:5])}\n"
            f"- Banned Phrases (NEVER USE): {', '.join(brand.tokens.voice.banned_phrases[:8])}\n"
            f"- Signature Phrases / Moves: {', '.join(brand.tokens.voice.signature_moves[:4])}\n"
            f"- Default Mood & Music: mood={brand.tokens.motion_sonic.voice_mood}, music={brand.tokens.motion_sonic.music_track}\n"
            + (f"- Competitor Edge: {comp_str}\n" if comp_str else "")
        )
        meta = {
            "brand_name": brand.name,
            "palette": palette_str,
            "mood": brand.tokens.motion_sonic.voice_mood,
            "music_track": brand.tokens.motion_sonic.music_track,
            "banned_phrases": brand.tokens.voice.banned_phrases,
        }
        return block, meta
    except Exception:
        return "", {}


# ---------------------------------------------------------------------------
# Stage 1: LLM Carousel Director (Gemini 4 Hydrogen)
# ---------------------------------------------------------------------------

class _PlannedSlide(BaseModel):
    role: CarouselSlideRole
    headline: str = Field(
        description="Punchy 2 to 8 word on-slide headline, meme caption, or comic speech line. Crisp and mobile-readable."
    )
    subtext: str = Field(
        default="",
        description="Optional short supporting beat (0-14 words), comic reply bubble, or punchline subcaption.",
    )
    image_prompt: str = Field(
        description="Vivid, self-contained visual scene description for Nano Banana 2.1: subject, pose/expression, framing, props, background, lighting, exact palette accents, and layout spacing."
    )
    meme_reference: str | None = Field(
        default=None,
        description="If format is meme_remix, name the recognizable meme archetype (e.g. 'Distracted Boyfriend', 'Galaxy Brain Tier 1', 'Two Buttons', 'This Is Fine', 'Drake Reject/Approve'). Otherwise null.",
    )
    duration_s: float = Field(default=3.2, ge=2.0, le=6.0)


class _CarouselPlanOut(BaseModel):
    title: str = Field(description="Short internal/display title (4-9 words).")
    chosen_format: CarouselFormat = Field(
        description="Exact chosen format: meme_remix | comic_strip | story_progression | editorial_cards | photo_essay (NEVER 'auto')."
    )
    format_rationale: str = Field(
        description="1 crisp sentence explaining WHY this format (meme, comic strip, progressing story, editorial cards, or photo essay) fits this brand, product, and tone."
    )
    mood: MoodId
    visual_style_guide: str = Field(
        description="Locked shared visual art direction applied across ALL slides (art medium, character design if any, exact brand hex colors, lighting, framing, typography treatment) so the entire carousel looks like one cohesive series."
    )
    caption: str = Field(
        description="Scroll-stopping Instagram carousel caption (hook line + 2-3 tight human sentences + save/swipe CTA). Zero banned phrases."
    )
    hashtags: list[str] = Field(description="5 to 8 clean lowercase hashtags without leading #.")
    music_track: str = Field(
        description="Exact filename from the provided royalty-free music catalog that matches this carousel's vibe & format."
    )
    slides: list[_PlannedSlide]


def _pick_carousel_music(
    *,
    llm_pick: str | None,
    chosen_format: str,
    mood: str,
    topic: str,
    preferred: str | None = None,
) -> str | None:
    if preferred and music_path_for(preferred):
        return Path(preferred).name
    if llm_pick and music_path_for(llm_pick):
        return Path(llm_pick).name
    # Format-smart fallback
    avail = {t["id"] for t in list_music_tracks()}
    if not avail:
        return None
    if chosen_format == "meme_remix":
        for cand in ("sneaky_snitch.mp3", "local_forecast_elevator.mp3", "monkeys_spinning_monkeys.mp3", "lobby_time.mp3"):
            if cand in avail:
                return cand
    if chosen_format == "comic_strip":
        for cand in ("lobby_time.mp3", "sneaky_snitch.mp3", "investigations.mp3", "chill_wave.mp3"):
            if cand in avail:
                return cand
    if chosen_format == "story_progression":
        mode = "launch" if mood == "bold" else "explainer"
        return pick_appropriate_track(topic=topic, mood=mood, mode=mode)
    if chosen_format == "editorial_cards":
        for cand in ("cipher.mp3", "investigations.mp3", "chill_wave.mp3", "neon_laser_horizon.mp3"):
            if cand in avail:
                return cand
    return pick_appropriate_track(topic=topic, mood=mood)


def _plan_carousel_sync(
    *,
    topic: str,
    brand_block: str,
    requested_format: CarouselFormat,
    slide_count: int,
    aspect_ratio: CarouselAspect,
    requested_mood: str,
    platform: CarouselPlatform = "instagram",
) -> _CarouselPlanOut:
    client = genai.Client(api_key=settings.gemini_api_key)
    music_lines = "\n".join(
        f"- `{fname}` — {meta['name']}: {meta['vibe']} (moods: {meta['moods']})"
        for fname, meta in TRACK_CATALOG.items()
    )
    format_lines = "\n".join(f"- `{k}`: {v}" for k, v in FORMAT_DESCRIPTIONS.items())
    is_linkedin = platform == "linkedin"

    if requested_format != "auto":
        format_directive = f"USER REQUESTED FORMAT: `{requested_format}` — YOU MUST set `chosen_format` to `{requested_format}` and execute that style brilliantly."
    elif is_linkedin:
        format_directive = (
            "CHOOSE THE SMARTEST LINKEDIN PDF DECK FORMAT (`chosen_format`) from the 5 options below:\n"
            "- Frameworks, playbooks, teardowns, data benchmarks, contrarian founder takes → `editorial_cards` (MOST EFFECTIVE on LinkedIn PDF carousels!).\n"
            "- Before/after transformation, customer case study, architectural evolution → `story_progression`.\n"
            "- Witty industry truth / sharp work satire (if brand voice is playful) → `comic_strip` or `meme_remix`.\n"
            "- Human craft / behind-the-scenes culture → `photo_essay`."
        )
    else:
        format_directive = (
            "CHOOSE THE SMARTEST FORMAT (`chosen_format`) from the 5 options below based on the brand's product, audience, and tone:\n"
            "- Playful / consumer / social / relatable pain points → `meme_remix` (famous meme formats!) OR `comic_strip` (recurring characters, expressive comic story).\n"
            "- Transformation / customer journey / 'before -> after' / step-by-step reveal → `story_progression`.\n"
            "- Sharp B2B / data / retention / architecture / founder manifesto → `editorial_cards` (or witty `meme_remix` if tone is playful!).\n"
            "- Lifestyle / tactile craft / culinary / travel / aesthetic product → `photo_essay` or `story_progression`."
        )

    mood_line = (
        f"Requested Mood: `{requested_mood}`."
        if requested_mood and requested_mood != "auto"
        else "Pick the `mood` (`curious` | `cinematic` | `witty` | `conversational` | `bold`) that best matches the brand and format."
    )

    if is_linkedin:
        prompt = f"""You are Fab16's Executive Editorial Director designing a high-authority **LinkedIn Document Carousel (multi-page PDF swipe deck, NO background music)** illustrated slide-by-slide with **Gemini Nano Banana 2.1**.

TOPIC / BRIEF:
{topic}

{brand_block}

SLIDE COUNT: Generate EXACTLY {slide_count} PDF document pages.
ASPECT RATIO: {aspect_ratio} (4:5 vertical portrait or 1:1 square LinkedIn document pages).
{mood_line}

AVAILABLE VISUAL FORMATS:
{format_lines}

{format_directive}

CRAFT RULES FOR HIGH-PERFORMING LINKEDIN PDF CAROUSELS:
1. **Slide 1 (`hook` cover page) MUST earn the swipe on a busy LinkedIn feed**: bold, high-contrast executive cover title (3–7 words), unmistakable visual metaphor or sharp data visual, generous clean whitespace, and zero clutter.
2. **Information-dense yet effortless to scan**: Each slide (`hook` → `setup` → `build` → `twist` → `punchline`/`cta`) delivers ONE concrete insight, numbered framework step, comparison, or proof point — never fluffy motivational filler!
3. **Typography prominence**: Because LinkedIn carousels are read as silent PDF decks (no audio/music!), `headline` (3–9 crisp words) and `subtext` (5–16 concrete words — e.g. a real stat, takeaway, or contrast) carry the story. Keep spelling 100% crisp and leave clean layout zones in `image_prompt` so Nano Banana 2.1 renders crystal-clear magazine-grade slides.
4. **LINKEDIN POST COPY (`caption`) IS CRITICAL & PROMINENT**:
   - Line 1–2: Scroll-stopping hook ABOVE LinkedIn's "...see more" fold (short punchy statement or contrarian observation — NO "I'm excited to share" or "In today's fast-paced world"!).
   - Blank line, then 3–5 ultra-readable short paragraphs or `→` bullet takeaways expanding the insight so readers get real value even before opening the PDF.
   - Final line: A natural conversation-starting question inviting comments.
   - `hashtags`: 3 to 5 clean professional lowercase hashtags (without `#`).
5. **No fake platform UI**: Never ask for LinkedIn icons, page numbers, swipe arrows, or watermarks inside `image_prompt`.
6. **Music field**: LinkedIn PDFs have NO music — just return `""` in `music_track`."""
    else:
        prompt = f"""You are Fab16's Creative Director designing a scroll-stopping **Instagram Carousel (images + background music)** that will be illustrated slide-by-slide with **Gemini Nano Banana 2.1**.

TOPIC / BRIEF:
{topic}

{brand_block}

SLIDE COUNT: Generate EXACTLY {slide_count} slides.
ASPECT RATIO: {aspect_ratio} (design framing cleanly for vertical/square mobile swipe).
{mood_line}

AVAILABLE CAROUSEL FORMATS:
{format_lines}

{format_directive}

AVAILABLE BACKGROUND MUSIC TRACKS (pick exact filename in `music_track`):
{music_lines}

CRAFT RULES FOR UNFORGETTABLE CAROUSELS:
1. **Slide 1 (`hook`) MUST stop the thumb in 0.5 seconds** — bold visual curiosity gap, hilarious recognizable meme setup, or expressive comic panel 1 that makes people swipe!
2. **Every slide must advance the arc** — NEVER repeat the same composition! Give each slide a distinct beat (`hook` → `setup` → `build` → `twist` → `punchline` / `cta`).
3. **Format-specific mastery**:
   - If `meme_remix`: Explicitly structure recognizable meme grammar (e.g. Slide 1 hook + escalating Galaxy Brain levels, OR multi-slide relatable meme series using iconic setups like *Distracted Boyfriend*, *Two Buttons*, *This Is Fine*, *Drake No/Yes*, *Expectation vs Reality*, *Bell Curve*) with original high-craft art in the brand's palette — never generic stock clip art!
   - If `comic_strip`: Define ONE unmistakable recurring protagonist/duo in `visual_style_guide` (exact outfit, hair/features, color accent, crisp ink-and-wash or editorial graphic-novel style) and keep them consistent across all {slide_count} panels! Put concise punchy comic dialogue in `headline` and optional reply/caption in `subtext`.
   - If `story_progression`: Describe the concrete visual evolution across each slide (same world/lighting/protagonist visibly changing from tension to payoff).
   - If `editorial_cards`: Bold modern poster/magazine art direction — one vivid concrete metaphor per card, generous breathing room, crisp editorial typography, zero generic corporate clipart.
   - If `photo_essay`: Unified film look, cohesive camera/lighting palette, authentic human moments (never plastic AI stock smiles).
4. **Text brevity**: Keep `headline` ultra-punchy (2–8 words max) and `subtext` tight (0–12 words) so Nano Banana 2.1 renders crystal-clear, spelling-perfect typography with zero clutter!
5. **No fake platform UI**: Never ask for Instagram icons, swipe arrows, watermarks, or UI chrome inside `image_prompt`.
6. **Music matching**: Pick the exact `music_track` filename whose energy matches the visual format (e.g. `sneaky_snitch.mp3` / `local_forecast_elevator.mp3` / `monkeys_spinning_monkeys.mp3` for memes & witty comics; `chill_wave.mp3` / `chasing_daylight.mp3` for warm progressing stories; `cipher.mp3` / `neon_laser_horizon.mp3` for bold tech editorial decks)."""

    resp = client.models.generate_content(
        model=settings.gemini_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=_CarouselPlanOut,
            temperature=0.75 if is_linkedin else 0.78,
        ),
    )
    if resp.parsed is not None:
        out = _CarouselPlanOut.model_validate(resp.parsed)
    else:
        out = _CarouselPlanOut.model_validate(json.loads(resp.text))
    if out.chosen_format == "auto":
        out.chosen_format = requested_format if requested_format != "auto" else ("editorial_cards" if is_linkedin else "story_progression")
    return out


# ---------------------------------------------------------------------------
# Stage 2: Nano Banana 2.1 Slide Image Generation (with Slide-1 continuity!)
# ---------------------------------------------------------------------------

def _build_slide_art_prompt(
    project: CarouselProject,
    slide: CarouselSlide,
    brand_meta: dict[str, Any],
    total_slides: int,
    has_ref_image: bool = False,
) -> str:
    fmt_rules = {
        "meme_remix": (
            f"MEME FORMAT STYLE: Compose this slide as a crisp, instantly recognizable, hilarious internet meme"
            + (f" inspired by the '{slide.meme_reference}' meme composition" if slide.meme_reference else "")
            + ", freshly illustrated/staged with bold visual punch and clean readable classic meme / editorial poster typography."
        ),
        "comic_strip": (
            "COMIC STRIP PANEL STYLE: Illustrated graphic-novel / editorial comic panel with clean expressive ink linework, tactile color washes, crisp panel border margin, and clean hand-lettered comic speech bubble or caption box for the text."
        ),
        "story_progression": (
            "PROGRESSING IMAGE STORY STYLE: Rich cinematic editorial illustration or narrative photography frame showing clear visual progression within the story arc, cohesive color grading, and generous clean breathing space."
        ),
        "editorial_cards": (
            "EDITORIAL SWIPE DECK STYLE: Flagship magazine / Swiss editorial poster card with one striking visual centerpiece, refined grid balance, bold condensed display typography, and generous negative space (Instagram & LinkedIn ready)."
        ),
        "photo_essay": (
            "EDITORIAL PHOTO ESSAY STYLE: Authentic 35mm editorial photography with natural light, tactile film texture, cohesive color palette, and clean minimalist editorial headline overlay."
        ),
    }.get(project.format, "Bold cohesive Instagram carousel art direction.")

    if slide.render_text_in_image and (slide.headline.strip() or slide.subtext.strip()):
        hl = slide.headline.strip()
        sub = slide.subtext.strip()
        text_block = (
            f'ON-IMAGE TYPOGRAPHY (SPELLING MUST BE 100% EXACT): Render ONLY the crisp, high-contrast headline "{hl}"'
            + (f' and smaller supporting line "{sub}"' if sub else "")
            + ". Place text cleanly with high contrast against its background and generous safe margins from all four edges. Do NOT add random extra words, fake UI icons, watermarks, or gibberish text."
        )
    else:
        text_block = "ZERO TEXT: Do NOT render any words, letters, captions, logos, or watermarks anywhere in the image."

    continuity_block = (
        "\nCONTINUITY REFERENCE ATTACHED: Use the attached Slide 1 image strictly as your visual style, color palette, typography, and character consistency reference — draw THIS slide's NEW scene/beat while keeping the exact same art world and character look."
        if has_ref_image
        else ""
    )

    brand_line = (
        f"\nBRAND PALETTE & IDENTITY: {brand_meta.get('brand_name', '')} · {brand_meta.get('palette', '')}"
        if brand_meta.get("palette")
        else ""
    )

    platform_label = (
        "LinkedIn Document Carousel PDF page"
        if project.platform == "linkedin"
        else "Instagram Carousel slide"
    )
    linkedin_craft = (
        "\nLINKEDIN PDF READABILITY: Design as an ultra-crisp, scannable executive presentation/editorial slide readable on mobile & desktop PDF swipe — strong visual hierarchy, generous whitespace, high-contrast typography, ZERO fake LinkedIn UI chrome or page numbers."
        if project.platform == "linkedin"
        else ""
    )

    return (
        f"Create Slide {slide.index + 1} of {total_slides} ({slide.role.upper()} beat) for a {platform_label} ({project.aspect_ratio}).\n"
        f"{fmt_rules}\n"
        f"SHARED VISUAL STYLE GUIDE: {project.visual_style_guide}{brand_line}\n"
        f"SCENE & VISUAL SUBJECT FOR THIS SLIDE: {slide.image_prompt}\n"
        f"{text_block}{continuity_block}{linkedin_craft}\n"
        f"QUALITY BAR: High-craft social visual, zero fake social UI icons, zero pagination dots, zero watermarks, zero cropped faces or cut-off text near edges."
    )


def _generate_slide_jpg_sync(
    art_prompt: str,
    aspect_ratio: CarouselAspect,
    ref_image_bytes: bytes | None = None,
) -> bytes:
    client = genai.Client(api_key=settings.gemini_api_key)

    def _call(contents: Any) -> bytes:
        resp = client.models.generate_content(
            model=NANO_BANANA_MODEL,
            contents=contents,
            config=types.GenerateContentConfig(
                response_modalities=["IMAGE"],
                image_config=types.ImageConfig(aspect_ratio=aspect_ratio),
            ),
        )
        candidates = getattr(resp, "candidates", None) or []
        for cand in candidates:
            parts = getattr(getattr(cand, "content", None), "parts", None) or []
            for pt in parts:
                inline = getattr(pt, "inline_data", None)
                if inline and getattr(inline, "data", None):
                    return bytes(inline.data)
        raise RuntimeError("Nano Banana 2.1 did not return an image")

    raw_bytes: bytes
    if ref_image_bytes:
        try:
            raw_bytes = _call(
                [
                    types.Part.from_bytes(data=ref_image_bytes, mime_type="image/jpeg"),
                    art_prompt,
                ]
            )
        except Exception:
            raw_bytes = _call(art_prompt)
    else:
        raw_bytes = _call(art_prompt)

    target_w, target_h = CAROUSEL_DIMENSIONS.get(aspect_ratio, (1080, 1350))
    img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    if img.size != (target_w, target_h):
        src_w, src_h = img.size
        target_ar = target_w / target_h
        src_ar = src_w / max(src_h, 1)
        if abs(src_ar - target_ar) > 0.02:
            if src_ar > target_ar:
                new_w = int(round(src_h * target_ar))
                left = (src_w - new_w) // 2
                img = img.crop((left, 0, left + new_w, src_h))
            else:
                new_h = int(round(src_w / target_ar))
                top = (src_h - new_h) // 2
                img = img.crop((0, top, src_w, top + new_h))
        img = img.resize((target_w, target_h), Image.Resampling.LANCZOS)

    out = io.BytesIO()
    img.save(out, format="JPEG", quality=93, subsampling=0, optimize=True)
    return out.getvalue()


async def _render_single_slide(
    project: CarouselProject,
    slide: CarouselSlide,
    brand_meta: dict[str, Any],
    ref_bytes: bytes | None = None,
) -> bytes:
    art_prompt = _build_slide_art_prompt(
        project=project,
        slide=slide,
        brand_meta=brand_meta,
        total_slides=len(project.slides),
        has_ref_image=bool(ref_bytes),
    )
    jpg_bytes = await asyncio.to_thread(
        _generate_slide_jpg_sync,
        art_prompt,
        project.aspect_ratio,
        ref_bytes,
    )
    cdir = _carousel_dir(project.id)
    fname = f"slide_{slide.id}.jpg"
    (cdir / fname).write_bytes(jpg_bytes)
    slide.image_url = f"/media/carousels/{project.id}/{fname}?v={slide.revision}"
    slide.image_status = "ready"
    slide.image_error = None
    return jpg_bytes


def _resolve_carousel_brand_assets(project: CarouselProject) -> dict[str, Any]:
    """Load real brand colors, logo, name, tagline, and product-adapted CTA for promo outro slides."""
    res: dict[str, Any] = {
        "brand_name": "Fab16 Studio",
        "tagline": "",
        "logo_url": None,
        "logo_svg": None,
        "bg": "#11131A",
        "surface": "#1B1F2E",
        "ink": "#F8FAFC",
        "muted": "#94A3B8",
        "accent": "#6366F1",
        "accent_ink": "#FFFFFF",
        "cta": (project.outro_cta or "").strip(),
    }
    if project.brand_id:
        try:
            from app.fab16.storage import load_brand

            brand = load_brand(project.brand_id)
            if brand:
                res["brand_name"] = brand.name
                res["tagline"] = brand.tokens.tagline or brand.tokens.one_liner or ""
                res["logo_url"] = brand.tokens.logo_url
                res["logo_svg"] = brand.tokens.logo_svg
                by_role = {c.role: c.hex for c in brand.tokens.colors if c.hex}
                bg = by_role.get("canvas") or by_role.get("background") or (brand.tokens.colors[0].hex if brand.tokens.colors else "#11131A")
                accent = by_role.get("accent") or by_role.get("primary") or (brand.tokens.colors[-1].hex if len(brand.tokens.colors) > 1 else "#6366F1")
                surface = by_role.get("surface") or bg
                is_dark = _is_dark_rgb(_hex_to_rgb(bg))
                ink = by_role.get("ink") or ("#F8FAFC" if is_dark else "#141413")
                muted = by_role.get("muted") or ("#A1A1AA" if is_dark else "#52525B")
                res["bg"] = bg
                res["surface"] = surface
                res["ink"] = ink
                res["muted"] = muted
                res["accent"] = accent
                res["accent_ink"] = _contrast_ink(accent)
                if not res["cta"]:
                    res["cta"] = f"Try {brand.name} →"
        except Exception:
            pass
    if not res["cta"]:
        res["cta"] = f"Follow {res['brand_name']} →"
    return res


def _render_brand_outro_slide_jpg_sync(project: CarouselProject) -> bytes:
    """Render a crisp branded promo Outro slide (brand logo, name, tagline & tailored CTA) matching aspect_ratio."""
    meta = _resolve_carousel_brand_assets(project)
    w, h = CAROUSEL_DIMENSIONS.get(project.aspect_ratio, (1080, 1350))
    bg_rgb = _hex_to_rgb(meta["bg"])
    surface_rgb = _hex_to_rgb(meta["surface"])
    ink_rgb = _hex_to_rgb(meta["ink"])
    muted_rgb = _hex_to_rgb(meta["muted"])
    accent_rgb = _hex_to_rgb(meta["accent"])
    accent_ink_rgb = _hex_to_rgb(meta["accent_ink"])
    is_dark = _is_dark_rgb(bg_rgb)

    img = Image.new("RGB", (w, h), bg_rgb)
    # Atmospheric brand glow
    aura = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ad = ImageDraw.Draw(aura)
    ar, ag, ab = accent_rgb
    ad.ellipse((int(w * 0.08), int(h * 0.14), int(w * 0.92), int(h * 0.86)), fill=(ar, ag, ab, 48 if is_dark else 32))
    aura = aura.filter(ImageFilter.GaussianBlur(radius=90))
    img = Image.alpha_composite(img.convert("RGBA"), aura).convert("RGB")
    draw = ImageDraw.Draw(img)

    # Refined editorial framing border inside safe margin
    pad = 44
    border_col = tuple(
        int(round(bg_rgb[i] * 0.72 + accent_rgb[i] * 0.28)) for i in range(3)
    )
    draw.rounded_rectangle((pad, pad, w - pad, h - pad), radius=40, outline=border_col, width=3)

    cx = w // 2
    logo_cy = int(h * 0.34)
    badge_r = int(min(w, h) * 0.115)
    logo_rgba = _load_logo_rgba(meta["logo_url"], meta["logo_svg"], max_dim=int(badge_r * 1.5))
    badge_bg = _pick_logo_pedestal_bg(logo_rgba, accent_rgb, surface_rgb)
    draw.rounded_rectangle(
        (cx - badge_r, logo_cy - badge_r, cx + badge_r, logo_cy + badge_r),
        radius=int(badge_r * 0.42),
        fill=badge_bg,
        outline=accent_rgb,
        width=5,
    )

    if logo_rgba is not None:
        fitted = _fit_image(logo_rgba, int(badge_r * 1.48), int(badge_r * 1.48))
        img.paste(fitted, (cx - fitted.width // 2, logo_cy - fitted.height // 2), fitted)
    else:
        mono_font = _load_font(int(badge_r * 0.82), bold=True)
        initials = "".join(word[0] for word in meta["brand_name"].split()[:2]).upper() or "B"
        mb = draw.textbbox((0, 0), initials, font=mono_font)
        draw.text(
            (cx - (mb[2] - mb[0]) // 2, logo_cy - (mb[3] - mb[1]) // 2 - 8),
            initials,
            font=mono_font,
            fill=(255, 255, 255) if _is_dark_rgb(badge_bg) else accent_rgb,
        )

    # Brand Name
    name_font = _load_font(74 if h >= 1350 else 64, bold=True)
    name_lines = _wrap_text(draw, meta["brand_name"], name_font, w - 180)[:2]
    ny = logo_cy + badge_r + 54
    for line in name_lines:
        bb = draw.textbbox((0, 0), line, font=name_font)
        draw.text((cx - (bb[2] - bb[0]) // 2, ny), line, font=name_font, fill=ink_rgb)
        ny += (bb[3] - bb[1]) + 14

    # Tagline
    tagline = meta["tagline"].strip()
    if tagline:
        tag_font = _load_font(36 if h >= 1350 else 32, bold=False)
        tlines = _wrap_text(draw, tagline, tag_font, w - 200)[:2]
        ny += 10
        for tl in tlines:
            bb = draw.textbbox((0, 0), tl, font=tag_font)
            draw.text((cx - (bb[2] - bb[0]) // 2, ny), tl, font=tag_font, fill=muted_rgb)
            ny += (bb[3] - bb[1]) + 12

    # Product-tailored CTA pill
    cta_text = meta["cta"][:46]
    cta_font = _load_font(40 if h >= 1350 else 36, bold=True)
    cbb = draw.textbbox((0, 0), cta_text, font=cta_font)
    pw = min(w - 160, (cbb[2] - cbb[0]) + 96)
    ph = 94
    py = max(ny + 54, int(h * 0.71))
    draw.rounded_rectangle((cx - pw // 2, py, cx + pw // 2, py + ph), radius=47, fill=accent_rgb)
    draw.text(
        (cx - (cbb[2] - cbb[0]) // 2, py + (ph - (cbb[3] - cbb[1])) // 2 - 4),
        cta_text,
        font=cta_font,
        fill=accent_ink_rgb,
    )

    out = io.BytesIO()
    img.save(out, format="JPEG", quality=94, subsampling=0, optimize=True)
    return out.getvalue()


async def _build_outro_slide(project: CarouselProject) -> CarouselSlide:
    meta = _resolve_carousel_brand_assets(project)
    jpg_bytes = await asyncio.to_thread(_render_brand_outro_slide_jpg_sync, project)
    sid = f"outro_{uuid.uuid4().hex[:6]}"
    cdir = _carousel_dir(project.id)
    fname = f"slide_{sid}.jpg"
    (cdir / fname).write_bytes(jpg_bytes)
    return CarouselSlide(
        id=sid,
        index=len(project.slides),
        role="cta",
        headline=meta["brand_name"],
        subtext=meta["cta"],
        image_prompt=f"Branded promo outro slide for {meta['brand_name']}: {meta['cta']}",
        render_text_in_image=True,
        image_url=f"/media/carousels/{project.id}/{fname}?v=1",
        image_status="ready",
        duration_s=3.0,
        revision=1,
    )


async def toggle_carousel_outro(carousel_id: str, req: UpdateCarouselOutroRequest) -> CarouselProject:
    """Turn the Brand Promo Outro slide ON or OFF after generation (instant restore from archive when unchanged)."""
    project = load_carousel(carousel_id)
    if not project:
        raise KeyError("Carousel not found")

    async with _carousel_lock(carousel_id):
        project = load_carousel(carousel_id) or project
        cta_changed = req.outro_cta is not None and req.outro_cta.strip() != (project.outro_cta or "").strip()
        if req.outro_cta is not None:
            project.outro_cta = req.outro_cta.strip()

        def _find_outro_idx(slides: list[CarouselSlide]) -> int | None:
            if project.outro_slide_id:
                for i, s in enumerate(slides):
                    if s.id == project.outro_slide_id:
                        return i
            for i in range(len(slides) - 1, -1, -1):
                if slides[i].id.startswith("outro_"):
                    return i
            return None

        if not req.outro_enabled:
            idx = _find_outro_idx(project.slides)
            if idx is not None and len(project.slides) > 1:
                removed = project.slides.pop(idx)
                project.archived_outro_slide = removed
                project.outro_slide_id = removed.id
            project.outro_enabled = False
        else:
            project.outro_enabled = True
            existing_idx = _find_outro_idx(project.slides)
            if existing_idx is not None:
                if cta_changed:
                    fresh = await _build_outro_slide(project)
                    project.slides[existing_idx] = fresh
                    project.outro_slide_id = fresh.id
                    project.archived_outro_slide = None
            else:
                archived = project.archived_outro_slide
                archived_file = (
                    carousel_file_for(project.id, f"slide_{archived.id}.jpg")
                    if archived
                    else None
                )
                if archived and archived_file and not cta_changed:
                    project.slides.append(archived)
                    project.outro_slide_id = archived.id
                    project.archived_outro_slide = None
                else:
                    fresh = await _build_outro_slide(project)
                    project.slides.append(fresh)
                    project.outro_slide_id = fresh.id
                    project.archived_outro_slide = None

        for i, sl in enumerate(project.slides):
            sl.index = i
        project.mp4_status = "idle"
        project.mp4_url = None
        project.mp4_error = None
        project.pdf_status = "idle"
        project.pdf_url = None
        project.pdf_error = None
        if project.platform == "linkedin":
            try:
                await asyncio.to_thread(_export_carousel_pdf_sync, project)
                project.pdf_status = "ready"
                project.pdf_url = f"/media/carousels/{project.id}/carousel.pdf?v={int(datetime.now().timestamp())}"
            except Exception as exc:
                project.pdf_status = "error"
                project.pdf_error = str(exc)[:200]
        save_carousel(project)
        _sync_linked_schedule_item(project)
    return project


def _sync_linked_schedule_item(project: CarouselProject) -> None:
    """Keep linked Fab16 schedule item draft title/body/hashtags & true status in sync with this carousel."""
    if not project.brand_id or not project.schedule_item_id:
        return
    try:
        from app.fab16.storage import load_brand, save_brand

        brand = load_brand(project.brand_id)
        if not brand:
            return
        item = next((s for s in brand.schedule if s.id == project.schedule_item_id), None)
        if not item:
            return
        if project.status == "error":
            item.status = "planned"
            item.stale_reason = f"Carousel generation failed: {(project.error or 'error')[:120]}"
            item.draft = None
            save_brand(brand)
            return
        if not item.draft:
            return
        item.draft.headline = project.title or item.title
        item.draft.body = project.caption or item.draft.body
        item.draft.hashtags = list(project.hashtags or item.draft.hashtags)
        item.draft.carousel_id = project.id
        if project.status == "ready":
            item.status = "ready"
        else:
            item.status = "generating"
        save_brand(brand)
    except Exception:
        pass


async def _run_carousel_pipeline(carousel_id: str, slide_count: int, requested_mood: str, preferred_music: str | None) -> None:
    lock = _carousel_lock(carousel_id)
    project = load_carousel(carousel_id)
    if not project:
        return

    try:
        brand_block, brand_meta = _brand_dna_block(project.brand_id)
        async with lock:
            project.status = "planning"
            project.progress_pct = 12
            project.progress_message = "Directing carousel concept, visual arc & background music..."
            save_carousel(project)

        plan = await asyncio.to_thread(
            _plan_carousel_sync,
            topic=project.topic,
            brand_block=brand_block,
            requested_format=project.requested_format,
            slide_count=slide_count,
            aspect_ratio=project.aspect_ratio,
            requested_mood=requested_mood if requested_mood != "auto" else (brand_meta.get("mood") or "auto"),
            platform=project.platform,
        )

        is_linkedin = project.platform == "linkedin"
        chosen_track = (
            None
            if is_linkedin
            else _pick_carousel_music(
                llm_pick=plan.music_track,
                chosen_format=plan.chosen_format,
                mood=plan.mood,
                topic=f"{project.topic} {plan.title}",
                preferred=preferred_music,
            )
        )

        slides: list[CarouselSlide] = []
        for idx, ps in enumerate(plan.slides[: max(2, min(slide_count, 8))]):
            slides.append(
                CarouselSlide(
                    id=f"s{idx + 1}_{uuid.uuid4().hex[:5]}",
                    index=idx,
                    role=ps.role,
                    headline=ps.headline.strip(),
                    subtext=ps.subtext.strip(),
                    image_prompt=ps.image_prompt.strip(),
                    render_text_in_image=True,
                    meme_reference=ps.meme_reference,
                    image_status="pending",
                    duration_s=ps.duration_s,
                    revision=1,
                )
            )

        async with lock:
            project.title = plan.title.strip() or project.topic[:72]
            project.format = plan.chosen_format
            project.format_rationale = plan.format_rationale.strip()
            project.mood = plan.mood
            project.visual_style_guide = plan.visual_style_guide.strip()
            project.caption = plan.caption.strip()
            project.hashtags = [h.lstrip("#").strip() for h in plan.hashtags if h.strip()][:10]
            project.music_enabled = False if is_linkedin else project.music_enabled
            project.music_track = chosen_track
            project.slides = slides
            project.status = "generating_images"
            project.progress_pct = 32
            project.progress_message = f"Illustrating {len(slides)} slides with Nano Banana 2.1..."
            save_carousel(project)
            _sync_linked_schedule_item(project)

        if not project.slides:
            raise RuntimeError("Carousel planner returned zero slides")

        # Generate Slide 1 first so we can feed it as a style/character continuity anchor to Slides 2..N
        use_continuity = project.format in ("comic_strip", "story_progression", "editorial_cards")
        ref_bytes: bytes | None = None
        first_slide = project.slides[0]
        first_slide.image_status = "generating"
        save_carousel(project)
        try:
            ref_bytes = await _render_single_slide(project, first_slide, brand_meta, ref_bytes=None)
        except Exception as exc:
            first_slide.image_status = "error"
            first_slide.image_error = str(exc)[:180]
        async with lock:
            project.progress_pct = 50
            project.progress_message = f"Slide 1/{len(project.slides)} ready — illustrating remaining slides..."
            save_carousel(project)

        sem = asyncio.Semaphore(3)
        completed = 1

        async def _gen_rest(sl: CarouselSlide) -> None:
            nonlocal completed
            async with sem:
                sl.image_status = "generating"
                try:
                    await _render_single_slide(
                        project,
                        sl,
                        brand_meta,
                        ref_bytes=ref_bytes if use_continuity else None,
                    )
                except Exception as exc:
                    sl.image_status = "error"
                    sl.image_error = str(exc)[:180]
                completed += 1
                async with lock:
                    project.progress_pct = min(94, 48 + int((completed / max(len(project.slides), 1)) * 46))
                    project.progress_message = f"Nano Banana 2.1 illustrated {completed}/{len(project.slides)} slides..."
                    save_carousel(project)

        if len(project.slides) > 1:
            await asyncio.gather(*[_gen_rest(sl) for sl in project.slides[1:]])

        # Append branded promo outro slide if enabled on this carousel!
        if project.outro_enabled:
            try:
                outro_slide = await _build_outro_slide(project)
                async with lock:
                    outro_slide.index = len(project.slides)
                    project.slides.append(outro_slide)
                    project.outro_slide_id = outro_slide.id
                    save_carousel(project)
            except Exception:
                pass

        ready_count = sum(1 for sl in project.slides if sl.image_status == "ready")
        # Auto-compile multi-page PDF document for LinkedIn Carousels right away!
        if ready_count > 0 and project.platform == "linkedin":
            try:
                await asyncio.to_thread(_export_carousel_pdf_sync, project)
                async with lock:
                    project.pdf_status = "ready"
                    project.pdf_url = f"/media/carousels/{project.id}/carousel.pdf?v={int(datetime.now().timestamp())}"
                    project.pdf_error = None
            except Exception as pdf_exc:
                async with lock:
                    project.pdf_status = "error"
                    project.pdf_error = str(pdf_exc)[:200]

        async with lock:
            if ready_count == 0:
                project.status = "error"
                project.error = project.slides[0].image_error or "Failed to generate carousel images"
                project.progress_message = "Image generation failed"
            else:
                project.status = "ready"
                project.progress_pct = 100
                project.progress_message = (
                    f"{ready_count}/{len(project.slides)} LinkedIn PDF pages ready"
                    if project.platform == "linkedin"
                    else f"{ready_count}/{len(project.slides)} slides ready with Nano Banana 2.1"
                )
            save_carousel(project)
            _sync_linked_schedule_item(project)

    except Exception as exc:
        async with lock:
            project.status = "error"
            project.error = str(exc)[:300]
            project.progress_message = f"Carousel generation error: {str(exc)[:120]}"
            save_carousel(project)
            _sync_linked_schedule_item(project)


def create_carousel(req: CreateCarouselRequest) -> CarouselProject:
    cid = f"car_{uuid.uuid4().hex[:10]}"
    ts = _now_iso()
    is_linkedin = req.platform == "linkedin"
    project = CarouselProject(
        id=cid,
        brand_id=req.brand_id,
        schedule_item_id=req.schedule_item_id,
        platform=req.platform,
        created_at=ts,
        updated_at=ts,
        status="queued",
        progress_pct=5,
        progress_message=(
            "Starting LinkedIn PDF Carousel Director & Nano Banana 2.1..."
            if is_linkedin
            else "Starting Carousel Director & Nano Banana 2.1..."
        ),
        topic=req.topic.strip(),
        title=req.topic.strip()[:72],
        requested_format=req.format,
        format=req.format if req.format != "auto" else ("editorial_cards" if is_linkedin else "story_progression"),
        aspect_ratio=req.aspect_ratio,
        mood=req.mood if req.mood != "auto" else "curious",
        music_enabled=False if is_linkedin else req.music_enabled,
        music_track=None if is_linkedin else req.music_track,
        outro_enabled=req.outro_enabled,
        outro_cta=(req.outro_cta or "").strip(),
    )
    save_carousel(project)
    asyncio.create_task(
        _run_carousel_pipeline(
            cid,
            slide_count=req.slide_count,
            requested_mood=req.mood,
            preferred_music=req.music_track,
        )
    )
    return project


async def update_carousel(carousel_id: str, req: UpdateCarouselRequest) -> CarouselProject:
    project = load_carousel(carousel_id)
    if not project:
        raise KeyError("Carousel not found")

    async with _carousel_lock(carousel_id):
        project = load_carousel(carousel_id) or project
        invalidate_mp4 = False

        if req.title is not None:
            project.title = req.title.strip()
        if req.caption is not None:
            project.caption = req.caption
        if req.hashtags is not None:
            project.hashtags = [h.lstrip("#").strip() for h in req.hashtags if h.strip()][:15]
        if req.format is not None and req.format != "auto":
            project.format = req.format
        if req.aspect_ratio is not None and req.aspect_ratio != project.aspect_ratio:
            project.aspect_ratio = req.aspect_ratio
            invalidate_mp4 = True
        if req.mood is not None:
            project.mood = req.mood
        if req.visual_style_guide is not None:
            project.visual_style_guide = req.visual_style_guide
        if req.music_enabled is not None and req.music_enabled != project.music_enabled:
            project.music_enabled = req.music_enabled
            invalidate_mp4 = True
        if req.music_track is not None and req.music_track != project.music_track:
            project.music_track = req.music_track or None
            invalidate_mp4 = True
        if req.music_volume is not None and abs(req.music_volume - project.music_volume) > 0.01:
            project.music_volume = req.music_volume
            invalidate_mp4 = True

        if req.slides:
            by_id = {s.id: s for s in project.slides}
            for patch in req.slides:
                target = by_id.get(patch.id)
                if not target:
                    continue
                if patch.role is not None:
                    target.role = patch.role
                if patch.headline is not None:
                    target.headline = patch.headline
                if patch.subtext is not None:
                    target.subtext = patch.subtext
                if patch.image_prompt is not None:
                    target.image_prompt = patch.image_prompt
                if patch.render_text_in_image is not None:
                    target.render_text_in_image = patch.render_text_in_image
                if patch.meme_reference is not None:
                    target.meme_reference = patch.meme_reference or None
                if patch.duration_s is not None and abs(patch.duration_s - target.duration_s) > 0.05:
                    target.duration_s = patch.duration_s
                    invalidate_mp4 = True

        if req.slide_order:
            by_id = {s.id: s for s in project.slides}
            reordered = [by_id[sid] for sid in req.slide_order if sid in by_id]
            seen = {s.id for s in reordered}
            for s in project.slides:
                if s.id not in seen:
                    reordered.append(s)
            for idx, s in enumerate(reordered):
                s.index = idx
            project.slides = reordered
            invalidate_mp4 = True

        if invalidate_mp4:
            project.mp4_status = "idle"
            project.mp4_url = None
            project.mp4_error = None
            project.pdf_status = "idle"
            project.pdf_url = None
            project.pdf_error = None
            if project.platform == "linkedin":
                try:
                    await asyncio.to_thread(_export_carousel_pdf_sync, project)
                    project.pdf_status = "ready"
                    project.pdf_url = f"/media/carousels/{project.id}/carousel.pdf?v={int(datetime.now().timestamp())}"
                except Exception:
                    pass

        save_carousel(project)
        _sync_linked_schedule_item(project)
    return project


async def regenerate_carousel_slide(
    carousel_id: str,
    slide_id: str,
    req: RegenerateCarouselSlideRequest,
) -> CarouselProject:
    project = load_carousel(carousel_id)
    if not project:
        raise KeyError("Carousel not found")
    slide = next((s for s in project.slides if s.id == slide_id), None)
    if not slide:
        raise KeyError("Slide not found")

    _, brand_meta = _brand_dna_block(project.brand_id)
    async with _carousel_lock(carousel_id):
        project = load_carousel(carousel_id) or project
        slide = next((s for s in project.slides if s.id == slide_id), None)
        if not slide:
            raise KeyError("Slide not found")
        if req.headline is not None:
            slide.headline = req.headline
        if req.subtext is not None:
            slide.subtext = req.subtext
        if req.image_prompt is not None:
            slide.image_prompt = req.image_prompt
        if req.render_text_in_image is not None:
            slide.render_text_in_image = req.render_text_in_image
        if req.meme_reference is not None:
            slide.meme_reference = req.meme_reference or None
        if req.instruction and req.instruction.strip():
            slide.image_prompt = f"{slide.image_prompt.strip()}. Adjustment: {req.instruction.strip()}"
        slide.revision += 1
        slide.image_status = "generating"
        slide.image_error = None
        save_carousel(project)

    ref_bytes: bytes | None = None
    if req.use_continuity_ref and project.slides and project.slides[0].id != slide.id:
        ref_file = carousel_file_for(project.id, f"slide_{project.slides[0].id}.jpg")
        if ref_file:
            ref_bytes = ref_file.read_bytes()

    try:
        await _render_single_slide(project, slide, brand_meta, ref_bytes=ref_bytes)
        async with _carousel_lock(carousel_id):
            latest = load_carousel(carousel_id) or project
            target = next((s for s in latest.slides if s.id == slide_id), None)
            if target:
                target.headline = slide.headline
                target.subtext = slide.subtext
                target.image_prompt = slide.image_prompt
                target.render_text_in_image = slide.render_text_in_image
                target.meme_reference = slide.meme_reference
                target.revision = slide.revision
                target.image_url = slide.image_url
                target.image_status = "ready"
                target.image_error = None
            latest.mp4_status = "idle"
            latest.mp4_url = None
            save_carousel(latest)
            return latest
    except Exception as exc:
        async with _carousel_lock(carousel_id):
            latest = load_carousel(carousel_id) or project
            target = next((s for s in latest.slides if s.id == slide_id), None)
            if target:
                target.image_status = "error"
                target.image_error = str(exc)[:200]
            save_carousel(latest)
        raise


async def add_carousel_slide(carousel_id: str, req: AddCarouselSlideRequest) -> CarouselProject:
    project = load_carousel(carousel_id)
    if not project:
        raise KeyError("Carousel not found")
    if len(project.slides) >= 10:
        raise ValueError("Instagram carousels support up to 10 slides")

    _, brand_meta = _brand_dna_block(project.brand_id)
    new_slide = CarouselSlide(
        id=f"s{len(project.slides) + 1}_{uuid.uuid4().hex[:5]}",
        index=len(project.slides),
        role=req.role,
        headline=req.headline.strip(),
        subtext=req.subtext.strip(),
        image_prompt=req.image_prompt.strip(),
        render_text_in_image=req.render_text_in_image,
        meme_reference=req.meme_reference,
        image_status="generating",
        duration_s=req.duration_s,
        revision=1,
    )

    async with _carousel_lock(carousel_id):
        project = load_carousel(carousel_id) or project
        pos = req.insert_at if (req.insert_at is not None and 0 <= req.insert_at <= len(project.slides)) else len(project.slides)
        project.slides.insert(pos, new_slide)
        for i, sl in enumerate(project.slides):
            sl.index = i
        save_carousel(project)

    ref_bytes: bytes | None = None
    if project.slides and project.slides[0].id != new_slide.id:
        ref_file = carousel_file_for(project.id, f"slide_{project.slides[0].id}.jpg")
        if ref_file:
            ref_bytes = ref_file.read_bytes()

    try:
        await _render_single_slide(project, new_slide, brand_meta, ref_bytes=ref_bytes)
        async with _carousel_lock(carousel_id):
            latest = load_carousel(carousel_id) or project
            target = next((s for s in latest.slides if s.id == new_slide.id), None)
            if target:
                target.image_url = new_slide.image_url
                target.image_status = "ready"
                target.image_error = None
            latest.mp4_status = "idle"
            latest.mp4_url = None
            save_carousel(latest)
            return latest
    except Exception as exc:
        async with _carousel_lock(carousel_id):
            latest = load_carousel(carousel_id) or project
            target = next((s for s in latest.slides if s.id == new_slide.id), None)
            if target:
                target.image_status = "error"
                target.image_error = str(exc)[:200]
            save_carousel(latest)
        raise


async def delete_carousel_slide(carousel_id: str, slide_id: str) -> CarouselProject:
    project = load_carousel(carousel_id)
    if not project:
        raise KeyError("Carousel not found")
    if len(project.slides) <= 1:
        raise ValueError("A carousel needs at least 1 slide")
    async with _carousel_lock(carousel_id):
        project = load_carousel(carousel_id) or project
        before = len(project.slides)
        project.slides = [s for s in project.slides if s.id != slide_id]
        if len(project.slides) == before:
            raise KeyError("Slide not found")
        for idx, sl in enumerate(project.slides):
            sl.index = idx
        project.mp4_status = "idle"
        project.mp4_url = None
        save_carousel(project)
    return project


# ---------------------------------------------------------------------------
# Stage 3: Natural-Language AI Carousel Editor
# ---------------------------------------------------------------------------

class _AiCarouselSlideEdit(BaseModel):
    slide_id: str
    headline: str | None = None
    subtext: str | None = None
    image_prompt: str | None = None
    meme_reference: str | None = None
    regenerate_image: bool = True


class _AiCarouselEditPlan(BaseModel):
    summary: str
    title: str | None = None
    caption: str | None = None
    hashtags: list[str] | None = None
    format: CarouselFormat | None = None
    visual_style_guide: str | None = None
    music_track: str | None = None
    slide_edits: list[_AiCarouselSlideEdit] = Field(default_factory=list)


def _plan_ai_edit_sync(project: CarouselProject, req: AiEditCarouselRequest, brand_block: str) -> _AiCarouselEditPlan:
    client = genai.Client(api_key=settings.gemini_api_key)
    music_list = ", ".join(TRACK_CATALOG.keys())
    slides_json = json.dumps(
        [
            {
                "slide_id": s.id,
                "slide_number": s.index + 1,
                "role": s.role,
                "headline": s.headline,
                "subtext": s.subtext,
                "meme_reference": s.meme_reference,
                "image_prompt": s.image_prompt,
            }
            for s in project.slides
        ],
        indent=2,
    )
    focus_note = (
        f"The user currently has Slide {req.selected_slide_index + 1} selected in the editor."
        if req.selected_slide_index is not None
        else "No specific slide is locked; edit whichever slide(s) the instruction targets."
    )
    prompt = f"""You are Fab16's AI Carousel Director applying a user's edit instruction to an existing Instagram Carousel.

{brand_block}

CURRENT CAROUSEL:
- Title: {project.title}
- Format: {project.format}
- Visual Style Guide: {project.visual_style_guide}
- Music Track: {project.music_track}
- Caption: {project.caption}
- Slides:
{slides_json}

{focus_note}

USER EDIT INSTRUCTION:
\"\"\"{req.prompt}\"\"\"

AVAILABLE MUSIC TRACKS: {music_list}

RULES:
- Only include slides in `slide_edits` that actually need visual or text changes!
- If the user asks to change the style/format across the whole carousel (e.g. "turn this into a Galaxy Brain meme" or "make it a comic strip"), update `format`, `visual_style_guide`, and all slides with `regenerate_image=True`.
- If the user only asks to change caption, hashtags, or background music, return `slide_edits=[]` so we don't needlessly regenerate images."""

    resp = client.models.generate_content(
        model=settings.gemini_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=_AiCarouselEditPlan,
            temperature=0.6,
        ),
    )
    if resp.parsed is not None:
        return _AiCarouselEditPlan.model_validate(resp.parsed)
    return _AiCarouselEditPlan.model_validate(json.loads(resp.text))


async def ai_edit_carousel(carousel_id: str, req: AiEditCarouselRequest) -> dict[str, Any]:
    project = load_carousel(carousel_id)
    if not project:
        raise KeyError("Carousel not found")
    brand_block, brand_meta = _brand_dna_block(project.brand_id)
    plan = await asyncio.to_thread(_plan_ai_edit_sync, project, req, brand_block)

    slides_to_regen: list[CarouselSlide] = []
    async with _carousel_lock(carousel_id):
        project = load_carousel(carousel_id) or project
        if plan.title:
            project.title = plan.title.strip()
        if plan.caption:
            project.caption = plan.caption.strip()
        if plan.hashtags:
            project.hashtags = [h.lstrip("#").strip() for h in plan.hashtags if h.strip()][:12]
        if plan.format and plan.format != "auto":
            project.format = plan.format
        if plan.visual_style_guide:
            project.visual_style_guide = plan.visual_style_guide.strip()
        if plan.music_track and music_path_for(plan.music_track):
            project.music_track = Path(plan.music_track).name

        by_id = {s.id: s for s in project.slides}
        for edit in plan.slide_edits:
            sl = by_id.get(edit.slide_id)
            if not sl:
                continue
            if edit.headline is not None:
                sl.headline = edit.headline.strip()
            if edit.subtext is not None:
                sl.subtext = edit.subtext.strip()
            if edit.image_prompt is not None:
                sl.image_prompt = edit.image_prompt.strip()
            if edit.meme_reference is not None:
                sl.meme_reference = edit.meme_reference or None
            if edit.regenerate_image:
                sl.revision += 1
                sl.image_status = "generating"
                sl.image_error = None
                slides_to_regen.append(sl)

        project.mp4_status = "idle"
        project.mp4_url = None
        save_carousel(project)

    if slides_to_regen:
        ref_bytes: bytes | None = None
        if project.slides and project.slides[0].id not in {s.id for s in slides_to_regen}:
            ref_file = carousel_file_for(project.id, f"slide_{project.slides[0].id}.jpg")
            if ref_file:
                ref_bytes = ref_file.read_bytes()
        sem = asyncio.Semaphore(3)

        async def _regen(sl: CarouselSlide) -> None:
            async with sem:
                try:
                    await _render_single_slide(project, sl, brand_meta, ref_bytes=ref_bytes)
                except Exception as exc:
                    sl.image_status = "error"
                    sl.image_error = str(exc)[:180]

        await asyncio.gather(*[_regen(s) for s in slides_to_regen])
        async with _carousel_lock(carousel_id):
            save_carousel(project)
            _sync_linked_schedule_item(project)

    return {"summary": plan.summary, "carousel": project.model_dump()}


# ---------------------------------------------------------------------------
# Stage 4: FFmpeg Music Slideshow MP4 Export (for IG Reels / Download)
# ---------------------------------------------------------------------------

def _export_carousel_mp4_sync(project: CarouselProject) -> Path:
    cdir = _carousel_dir(project.id)
    ready_slides: list[tuple[CarouselSlide, Path]] = []
    for sl in project.slides:
        p = carousel_file_for(project.id, f"slide_{sl.id}.jpg")
        if p and p.exists():
            ready_slides.append((sl, p))
    if not ready_slides:
        raise RuntimeError("No ready slide images to export")

    target_w, target_h = CAROUSEL_DIMENSIONS.get(project.aspect_ratio, (1080, 1350))
    fps = 30
    fade_d = 0.45
    out_mp4 = cdir / "slideshow.mp4"

    cmd: list[str] = ["ffmpeg", "-y"]
    for sl, img_path in ready_slides:
        dur = max(1.5, float(sl.duration_s or 3.2))
        cmd.extend(["-loop", "1", "-t", f"{dur:.2f}", "-i", str(img_path)])

    music_file = music_path_for(project.music_track) if (project.music_enabled and project.music_track) else None
    has_audio = bool(music_file and music_file.exists())
    if has_audio and music_file:
        cmd.extend(["-stream_loop", "-1", "-i", str(music_file)])

    filters: list[str] = []
    n = len(ready_slides)
    total_dur = 0.0
    durations: list[float] = []

    for i, (sl, _) in enumerate(ready_slides):
        dur = max(1.5, float(sl.duration_s or 3.2))
        durations.append(dur)
        frames = max(1, int(round(dur * fps)))
        # Subtle smooth Ken Burns drift (zoom 1.00 -> 1.045) for crisp alive motion
        filters.append(
            f"[{i}:v]scale={target_w * 2}:{target_h * 2}:force_original_aspect_ratio=increase,"
            f"crop={target_w * 2}:{target_h * 2},"
            f"zoompan=z='min(zoom+0.0005,1.045)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={target_w}x{target_h}:fps={fps},"
            f"setsar=1,format=yuv420p[v{i}]"
        )

    if n == 1:
        total_dur = durations[0]
        v_out = "[v0]"
    else:
        prev = "[v0]"
        offset = durations[0] - fade_d
        for i in range(1, n):
            nxt = f"[v{i}]"
            lbl = f"[xf{i}]"
            actual_fade = min(fade_d, durations[i - 1] * 0.35, durations[i] * 0.35)
            filters.append(f"{prev}{nxt}xfade=transition=fade:duration={actual_fade:.2f}:offset={max(0.1, offset):.2f}{lbl}")
            prev = lbl
            offset += durations[i] - actual_fade
        total_dur = offset + fade_d
        v_out = prev

    if has_audio:
        a_idx = n
        vol = max(0.05, min(1.0, float(project.music_volume if project.music_volume is not None else 0.65)))
        fade_out_start = max(0.2, total_dur - 1.2)
        filters.append(
            f"[{a_idx}:a]atrim=0:{total_dur:.2f},asetpts=PTS-STARTPTS,"
            f"volume={vol:.2f},afade=t=in:st=0:d=0.6,afade=t=out:st={fade_out_start:.2f}:d=1.2[aout]"
        )

    cmd.extend(["-filter_complex", ";".join(filters), "-map", v_out])
    if has_audio:
        cmd.extend(["-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-ar", "44100"])
    else:
        cmd.extend(["-an"])

    cmd.extend(
        [
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            "-t",
            f"{total_dur:.2f}",
            str(out_mp4),
        ]
    )

    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=180)
    if proc.returncode != 0 or not out_mp4.exists():
        raise RuntimeError(f"Carousel MP4 export failed: {proc.stderr[-500:]}")
    return out_mp4


async def export_carousel_mp4(carousel_id: str) -> CarouselProject:
    project = load_carousel(carousel_id)
    if not project:
        raise KeyError("Carousel not found")

    async with _carousel_lock(carousel_id):
        project = load_carousel(carousel_id) or project
        project.mp4_status = "rendering"
        project.mp4_error = None
        save_carousel(project)

    try:
        await asyncio.to_thread(_export_carousel_mp4_sync, project)
        async with _carousel_lock(carousel_id):
            latest = load_carousel(carousel_id) or project
            latest.mp4_status = "ready"
            latest.mp4_url = f"/media/carousels/{latest.id}/slideshow.mp4?v={int(datetime.now().timestamp())}"
            latest.mp4_error = None
            save_carousel(latest)
            return latest
    except Exception as exc:
        async with _carousel_lock(carousel_id):
            latest = load_carousel(carousel_id) or project
            latest.mp4_status = "error"
            latest.mp4_error = str(exc)[:240]
            save_carousel(latest)
        raise


# ---------------------------------------------------------------------------
# Stage 5: High-Res Multi-Page PDF Document Export (for LinkedIn Carousels)
# ---------------------------------------------------------------------------

def _export_carousel_pdf_sync(project: CarouselProject) -> Path:
    """Compile all ready slides into ONE crisp multi-page PDF document ready for LinkedIn upload."""
    cdir = _carousel_dir(project.id)
    pages: list[Image.Image] = []
    for sl in project.slides:
        p = carousel_file_for(project.id, f"slide_{sl.id}.jpg")
        if p and p.exists():
            with Image.open(p) as im:
                pages.append(im.convert("RGB").copy())
    if not pages:
        raise RuntimeError("No ready slide images to export as PDF")

    out_pdf = cdir / "carousel.pdf"
    first, *rest = pages
    first.save(
        out_pdf,
        "PDF",
        resolution=150.0,
        save_all=True,
        append_images=rest,
    )
    return out_pdf


async def export_carousel_pdf(carousel_id: str) -> CarouselProject:
    project = load_carousel(carousel_id)
    if not project:
        raise KeyError("Carousel not found")

    async with _carousel_lock(carousel_id):
        project = load_carousel(carousel_id) or project
        project.pdf_status = "rendering"
        project.pdf_error = None
        save_carousel(project)

    try:
        await asyncio.to_thread(_export_carousel_pdf_sync, project)
        async with _carousel_lock(carousel_id):
            latest = load_carousel(carousel_id) or project
            latest.pdf_status = "ready"
            latest.pdf_url = f"/media/carousels/{latest.id}/carousel.pdf?v={int(datetime.now().timestamp())}"
            latest.pdf_error = None
            save_carousel(latest)
            return latest
    except Exception as exc:
        async with _carousel_lock(carousel_id):
            latest = load_carousel(carousel_id) or project
            latest.pdf_status = "error"
            latest.pdf_error = str(exc)[:240]
            save_carousel(latest)
        raise
