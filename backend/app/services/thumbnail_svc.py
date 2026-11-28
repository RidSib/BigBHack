from __future__ import annotations

import asyncio
import io
import re
import uuid
from pathlib import Path
from typing import Any

from google import genai
from google.genai import types
from PIL import Image

from app.config import DATA_DIR, settings
from app.models import GenerateThumbnailRequest, THEME_PRESETS, ThumbnailAspect

NANO_BANANA_MODEL = "gemini-nano-banana-2.1"

THUMBNAILS_DIR = DATA_DIR.parent / "thumbnails"
THUMBNAILS_DIR.mkdir(parents=True, exist_ok=True)

ASPECT_DIMENSIONS: dict[str, tuple[int, int]] = {
    "9:16": (1080, 1920),
    "4:5": (1080, 1350),
    "1:1": (1080, 1080),
    "16:9": (1920, 1080),
}

THEME_ART_DIRECTION: dict[str, str] = {
    "vox": "warm editorial cream paper studio background (#FBF3DC), bold golden amber (#F5C518) graphic geometric accents, crisp charcoal ink linework (#141413), Vox / magazine poster aesthetic",
    "kurzgesagt": "deep midnight space navy background (#0B1026), luminous electric cyan (#22D3EE) rim lighting and neon graphic accents, crisp vibrant vector-editorial illustration aesthetic",
    "swiss": "crisp gallery off-white studio background (#F4F3EE), iconic Swiss red (#E63946) bold geometric accent shape, razor-sharp modernist editorial poster aesthetic",
    "startup": "sleek matte obsidian dark background (#09090B), luminous indigo (#818CF8) and subtle emerald (#34D399) rim glow, modern flagship product launch poster aesthetic",
}

MOOD_ART_DIRECTION: dict[str, str] = {
    "cinematic": "dramatic chiaroscuro studio lighting, prestige documentary atmosphere, high emotional tension",
    "witty": "clever editorial poster punch, playful sharp visual contrast, expressive storytelling charm",
    "bold": "high-energy kinetic impact, crisp confident lighting, scroll-stopping graphic momentum",
    "conversational": "warm inviting studio clarity, clean approachable modern editorial feel",
    "curious": "intriguing visual mystery, crisp Vox-style focal spotlight that sparks instant curiosity",
}

THUMBNAIL_BEST_PRACTICES: dict[str, Any] = {
    "model": NANO_BANANA_MODEL,
    "rules_applied": [
        "Master 9:16 vertical canvas (1080x1920) with Bullseye center-60% safe-zone layout so Instagram 1:1 / 3:4 profile grids never slice off the subject or headline.",
        "Clears platform UI danger zones: top 12% status bar, bottom 25% captions/handle, and right 12% like/comment/share buttons.",
        "Single unmistakable focal point readable in under 0.5 seconds (no cluttered collages or blurry motion frames).",
        "Short 2-4 word high-contrast condensed sans-serif curiosity-gap hook (no paragraphs, thin scripts, handles, or fake platform icons).",
        "Theme-matched palette & boosted studio contrast so thumbnails survive heavy social JPEG compression and unify profile grids.",
    ],
}

_THUMB_PATTERNS = [
    re.compile(r"\b(?:and\s+)?use\s+(.+?)\s+(?:for|as)\s+(?:the\s+)?thumbnail\b", re.IGNORECASE),
    re.compile(r"\b(?:with|make)\s+(?:the\s+)?thumbnail(?:\s+(?:be|show|showing|as|of|:))?\s+(.+)$", re.IGNORECASE),
    re.compile(r"\bthumbnail\s*[:=-]\s*(.+)$", re.IGNORECASE),
]


def strip_thumbnail_directive(raw_topic: str) -> tuple[str, str | None]:
    """Extract inline user thumbnail directions like 'create video of X and use Y for thumbnail'."""
    text = raw_topic.strip()
    extracted: str | None = None
    cleaned = text
    for pat in _THUMB_PATTERNS:
        m = pat.search(cleaned)
        if m:
            candidate = m.group(1).strip().strip(".,;:\"'")
            if candidate:
                extracted = candidate
                cleaned = (cleaned[: m.start()] + " " + cleaned[m.end() :]).strip()
                cleaned = re.sub(r"[\s,;:-]+$", "", cleaned).strip()
                break
    # Strip common leading filler like "create a video of " / "make a video about "
    cleaned = re.sub(
        r"^(?:please\s+)?(?:create|make|generate)\s+(?:a\s+)?(?:short\s+)?(?:video|reel)\s+(?:of|about|on)\s+",
        "",
        cleaned,
        flags=re.IGNORECASE,
    ).strip()
    return (cleaned or text), extracted


def _resolve_theme_for_prompt(theme: str, topic_hint: str) -> str:
    if theme in THEME_PRESETS:
        return theme
    low = topic_hint.lower()
    if any(k in low for k in ("space", "galaxy", "ai", "quantum", "cyber", "neon", "rocket", "webb", "planet", "cosmos")):
        return "kurzgesagt"
    if any(k in low for k in ("stripe", "startup", "saas", "code", "launch", "app", "iphone", "chip", "gpu", "nvidia")):
        return "startup"
    if any(k in low for k in ("formula 1", "f1", "train", "shinkansen", "swiss", "design", "architecture", "crash", "crisis")):
        return "swiss"
    return "vox"


def _build_nano_banana_prompt(
    visual_subject: str,
    headline: str | None,
    theme: str,
    mood: str,
    aspect_ratio: ThumbnailAspect,
    include_text: bool,
    brand_context: str | None = None,
) -> str:
    theme_dir = THEME_ART_DIRECTION.get(theme, THEME_ART_DIRECTION["vox"])
    mood_dir = MOOD_ART_DIRECTION.get(mood, MOOD_ART_DIRECTION["curious"])

    safe_zone_guide = (
        "CRITICAL SAFE-ZONE COMPOSITION (9:16 VERTICAL COVER): Frame the single hero focal subject and any title text STRICTLY inside the central 60% bullseye area (leaving the top 15%, bottom 25%, and right 12% edges as clean atmospheric background padding so Instagram 3:4 / 1:1 profile grid crops and TikTok/Reels/Shorts UI buttons NEVER overlap or cut off the subject or text)."
        if aspect_ratio == "9:16"
        else f"Clean centered hero composition optimized for {aspect_ratio} cover display with generous breathing margins around the edges."
    )

    clean_hl = " ".join((headline or "").strip().split()[:4]).upper()
    if include_text and clean_hl:
        text_guide = (
            f'TYPOGRAPHY: Render ONLY the short bold condensed sans-serif cover headline "{clean_hl}" cleanly centered in the upper-middle safe zone (around 22%-34% from top), ultra-legible high-contrast thick lettering with crisp backdrop/shadow contrast. Do NOT add any extra subtitles, logos, handles, dates, paragraphs, or small text.'
        )
    else:
        text_guide = "ZERO TEXT: Do NOT render any words, letters, numbers, logos, watermarks, or labels anywhere in the image."

    brand_line = f"\nBRAND DNA DIRECTION: {brand_context.strip()}" if brand_context else ""

    return (
        f"Design a scroll-stopping, high-CTR editorial short-form video thumbnail cover.\n"
        f"HERO SUBJECT (single unmistakable 0.5-second visual read): {visual_subject.strip()}.\n"
        f"VISUAL STYLE & PALETTE: {theme_dir}. Bold editorial graphic illustration / stylized studio poster look with crisp silhouettes and elevated contrast so it survives mobile compression.\n"
        f"MOOD & LIGHTING: {mood_dir}.\n"
        f"{safe_zone_guide}\n"
        f"{text_guide}{brand_line}\n"
        f"STRICT AVOID: No cluttered collages, no random blurry frames, no thin script fonts, no fake TikTok/YouTube/Instagram UI icons, no play buttons, no watermarks."
    )


def _generate_thumbnail_sync(
    visual_subject: str,
    headline: str | None = None,
    theme: str = "vox",
    mood: str = "curious",
    aspect_ratio: ThumbnailAspect = "9:16",
    include_text: bool = True,
    brand_context: str | None = None,
) -> tuple[bytes, str]:
    resolved_theme = _resolve_theme_for_prompt(theme, f"{visual_subject} {headline or ''}")
    resolved_mood = mood if mood in MOOD_ART_DIRECTION else "curious"
    art_prompt = _build_nano_banana_prompt(
        visual_subject=visual_subject,
        headline=headline,
        theme=resolved_theme,
        mood=resolved_mood,
        aspect_ratio=aspect_ratio,
        include_text=include_text,
        brand_context=brand_context,
    )

    client = genai.Client(api_key=settings.gemini_api_key)
    resp = client.models.generate_content(
        model=NANO_BANANA_MODEL,
        contents=art_prompt,
        config=types.GenerateContentConfig(
            response_modalities=["IMAGE"],
            image_config=types.ImageConfig(aspect_ratio=aspect_ratio),
        ),
    )

    raw_bytes: bytes | None = None
    candidates = getattr(resp, "candidates", None) or []
    for cand in candidates:
        parts = getattr(getattr(cand, "content", None), "parts", None) or []
        for pt in parts:
            inline = getattr(pt, "inline_data", None)
            if inline and getattr(inline, "data", None):
                raw_bytes = inline.data
                break
        if raw_bytes:
            break

    if not raw_bytes:
        raise RuntimeError("Nano Banana 2.1 did not return an image")

    # Normalize crisp target dimensions & export as clean PNG
    target_w, target_h = ASPECT_DIMENSIONS.get(aspect_ratio, (1080, 1920))
    img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    if img.size != (target_w, target_h):
        # Center-crop to exact target aspect before high-quality resize (never stretches!)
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
    img.save(out, format="PNG", optimize=True)
    return out.getvalue(), art_prompt


async def generate_thumbnail_bytes(
    visual_subject: str,
    headline: str | None = None,
    theme: str = "vox",
    mood: str = "curious",
    aspect_ratio: ThumbnailAspect = "9:16",
    include_text: bool = True,
    brand_context: str | None = None,
) -> tuple[bytes, str]:
    return await asyncio.to_thread(
        _generate_thumbnail_sync,
        visual_subject,
        headline,
        theme,
        mood,
        aspect_ratio,
        include_text,
        brand_context,
    )


async def generate_standalone_thumbnail(req: GenerateThumbnailRequest) -> dict[str, Any]:
    """Generate a standalone thumbnail via Nano Banana 2.1 without needing an existing reel."""
    subject = (req.prompt or req.topic or req.headline or "Bold editorial motion graphic studio poster").strip()
    resolved_theme = _resolve_theme_for_prompt(req.theme, f"{subject} {req.headline or ''}")
    resolved_mood = req.mood if req.mood != "auto" else "curious"

    png_bytes, art_prompt = await generate_thumbnail_bytes(
        visual_subject=subject,
        headline=req.headline,
        theme=resolved_theme,
        mood=resolved_mood,
        aspect_ratio=req.aspect_ratio,
        include_text=req.include_text,
        brand_context=req.brand_context,
    )

    tid = f"thumb_{uuid.uuid4().hex[:10]}"
    filename = f"{tid}.png"
    THUMBNAILS_DIR.mkdir(parents=True, exist_ok=True)
    (THUMBNAILS_DIR / filename).write_bytes(png_bytes)
    w, h = ASPECT_DIMENSIONS.get(req.aspect_ratio, (1080, 1920))

    return {
        "id": tid,
        "thumbnail_url": f"/media/thumbnails/{filename}",
        "model": NANO_BANANA_MODEL,
        "subject": subject,
        "headline": req.headline,
        "theme": resolved_theme,
        "mood": resolved_mood,
        "aspect_ratio": req.aspect_ratio,
        "width": w,
        "height": h,
        "art_prompt": art_prompt,
    }


def thumbnail_file_for(filename: str) -> Path | None:
    safe = Path(filename).name
    target = (THUMBNAILS_DIR / safe).resolve()
    if str(target).startswith(str(THUMBNAILS_DIR.resolve())) and target.exists():
        return target
    return None
