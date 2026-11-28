from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from pathlib import Path

from app.config import BACKEND_DIR
from app.fab16.models import BrandBrain

BRANDS_DIR = BACKEND_DIR / "data" / "brands"
BRANDS_DIR.mkdir(parents=True, exist_ok=True)

_BRANDS_CACHE: dict[str, BrandBrain] = {}
_BRAND_LOCKS: dict[str, asyncio.Lock] = {}
_SUBSCRIBERS: dict[str, list[asyncio.Queue[str]]] = {}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_brand_lock(brand_id: str) -> asyncio.Lock:
    lock = _BRAND_LOCKS.get(brand_id)
    if lock is None:
        lock = asyncio.Lock()
        _BRAND_LOCKS[brand_id] = lock
    return lock


def brand_dir_for(brand_id: str) -> Path:
    safe = Path(brand_id).name
    d = BRANDS_DIR / safe
    d.mkdir(parents=True, exist_ok=True)
    return d


def compile_skill_md(brand: BrandBrain) -> str:
    """Generate a ready-to-drop SKILL.md / BRAND.md context file for any coding or content agent."""
    colors_md = "\n".join(
        f"- **{c.name}** (`{c.role}`): `{c.hex}` — {c.usage}" for c in brand.tokens.colors
    )
    we_are = ", ".join(brand.tokens.we_are) or "Focused, unmistakable"
    we_never = ", ".join(brand.tokens.we_are_never) or "Generic AI fluff"
    banned = ", ".join(f"`{p}`" for p in brand.tokens.voice.banned_phrases) or "None specified"
    use_p = ", ".join(f"`{p}`" for p in brand.tokens.voice.use_phrases) or "Concrete specifics"
    anti_md = "\n".join(
        f"- **Avoid ({a.category}):** {a.what_not_to_do} → **Instead:** {a.do_instead}"
        for a in brand.tokens.anti_patterns
    )
    pillars_md = "\n".join(
        f"- **{p.name}** (`{p.id}`): {p.thesis}" for p in brand.pillars
    )
    channels_md = "\n".join(
        f"- **{c.label}** (`{c.channel}`, {c.cadence}): {c.posture}" for c in brand.channels
    )
    wiki_index = "\n".join(
        f"- `[[{p.id}]]` ({p.layer}): **{p.title}** — {p.summary}" for p in brand.wiki_pages
    )

    return f"""---
name: {brand.slug}-brand-brain
description: Living Brand & Strategy Brain for {brand.name} (powered by Fab16). Read before creating any UI, copy, video, or external artifact.
brand_id: {brand.id}
updated_at: {brand.updated_at}
---

# {brand.name} — Brand & Strategy Brain

> **{brand.tokens.tagline or brand.tokens.one_liner}**
> {brand.tokens.positioning}

## Identity Invariants
- **We are:** {we_are}
- **We are NEVER:** {we_never}
- **Voice Archetype:** {brand.tokens.voice.archetype}
- **Preferred Phrases / Signals:** {use_p}
- **Banned Phrases (Zero Tolerance):** {banned}

## Visual & Motion Tokens
{colors_md}

- **Typography:** Display `{brand.tokens.typography.display_font}` / Body `{brand.tokens.typography.body_font}` / Mono `{brand.tokens.typography.mono_font}`
- **Hierarchy:** {brand.tokens.typography.scale_notes}
- **Motion:** {brand.tokens.motion_sonic.motion_archetype} (`{brand.tokens.motion_sonic.easing_curve}`)
- **Sonic / Video Voice:** `{brand.tokens.motion_sonic.voice_name}` (mood: `{brand.tokens.motion_sonic.voice_mood}`, music: `{brand.tokens.motion_sonic.music_track}`)

## Anti-Patterns & Guardrails
{anti_md or "- Keep every claim concrete and grounded."}

## Strategy: Content Pillars
{pillars_md or "- Define core narrative pillars."}

## Strategy: Channel Postures
{channels_md or "- Adapt posture to each channel without diluting point of view."}

## LLM Wiki Index
{wiki_index}

## Live MCP Connection
Connect any MCP-compatible agent to `http://127.0.0.1:8000/mcp` and call:
- `get_brand_context(brand_id="{brand.id}", task="...", channel="...")`
- `read_wiki_page(brand_id="{brand.id}", wiki_id="wiki:voice-and-language")`
- `judge_brand_fit(brand_id="{brand.id}", content="...", channel="...")`
"""


def compile_wiki_index_md(brand: BrandBrain) -> str:
    lines = [
        f"# {brand.name} — LLM Wiki Index",
        "",
        f"> {brand.tokens.one_liner or brand.tokens.tagline}",
        f"> Updated: {brand.updated_at}",
        "",
    ]
    for layer in ("identity", "strategy", "memory", "sources"):
        layer_pages = [p for p in brand.wiki_pages if p.layer == layer]
        if not layer_pages:
            continue
        lines.append(f"## {layer.title()}")
        for p in layer_pages:
            tags = " ".join(f"#{t}" for t in p.tags)
            lines.append(f"- [[{p.id}]] **{p.title}** — {p.summary} {tags}".strip())
        lines.append("")
    if brand.schedule:
        lines.append("## Scheduled Content Queue")
        for item in brand.schedule:
            refs = " ".join(f"[[{w}]]" for w in item.wiki_links[:4])
            lines.append(
                f"- `{item.id}` (W{item.week} {item.day_label} · {item.channel}) **{item.title}** [{item.status}] {refs}"
            )
    return "\n".join(lines) + "\n"


def _write_compiled_files(brand: BrandBrain, bdir: Path) -> None:
    """Materialize real markdown LLM Wiki files, tokens.json, and SKILL.md on disk."""
    wiki_dir = bdir / "wiki"
    wiki_dir.mkdir(parents=True, exist_ok=True)
    (wiki_dir / "index.md").write_text(compile_wiki_index_md(brand), encoding="utf-8")

    for page in brand.wiki_pages:
        layer_dir = wiki_dir / page.layer
        layer_dir.mkdir(parents=True, exist_ok=True)
        frontmatter = [
            "---",
            f"id: {page.id}",
            f"layer: {page.layer}",
            f"title: {page.title}",
            f"tags: [{', '.join(page.tags)}]",
            f"links: [{', '.join(page.links)}]",
            f"updated_at: {page.updated_at}",
            f"updated_by: {page.updated_by}",
            "---",
            "",
        ]
        (layer_dir / f"{page.slug}.md").write_text(
            "\n".join(frontmatter) + page.content_md.strip() + "\n",
            encoding="utf-8",
        )

    # tokens.json
    tokens_export = {
        "brand_id": brand.id,
        "name": brand.name,
        "tagline": brand.tokens.tagline,
        "colors": [c.model_dump() for c in brand.tokens.colors],
        "typography": brand.tokens.typography.model_dump(),
        "motion_sonic": brand.tokens.motion_sonic.model_dump(),
        "voice": brand.tokens.voice.model_dump(),
    }
    (bdir / "tokens.json").write_text(json.dumps(tokens_export, indent=2), encoding="utf-8")
    (bdir / "SKILL.md").write_text(compile_skill_md(brand), encoding="utf-8")


def save_brand(brand: BrandBrain) -> None:
    brand.updated_at = now_iso()
    _BRANDS_CACHE[brand.id] = brand
    bdir = brand_dir_for(brand.id)
    (bdir / "brand.json").write_text(brand.model_dump_json(indent=2), encoding="utf-8")
    try:
        _write_compiled_files(brand, bdir)
    except Exception:
        pass
    broadcast_brand(brand)


def broadcast_brand(brand: BrandBrain) -> None:
    queues = _SUBSCRIBERS.get(brand.id, [])
    if not queues:
        return
    payload = brand.model_dump_json()
    for q in list(queues):
        try:
            q.put_nowait(payload)
        except asyncio.QueueFull:
            pass


def subscribe_brand(brand_id: str) -> asyncio.Queue[str]:
    q: asyncio.Queue[str] = asyncio.Queue(maxsize=60)
    _SUBSCRIBERS.setdefault(brand_id, []).append(q)
    return q


def unsubscribe_brand(brand_id: str, q: asyncio.Queue[str]) -> None:
    if brand_id in _SUBSCRIBERS and q in _SUBSCRIBERS[brand_id]:
        _SUBSCRIBERS[brand_id].remove(q)


def load_brand(brand_id: str) -> BrandBrain | None:
    if brand_id in _BRANDS_CACHE:
        return _BRANDS_CACHE[brand_id]
    path = BRANDS_DIR / Path(brand_id).name / "brand.json"
    if not path.exists():
        return None
    try:
        brand = BrandBrain.model_validate_json(path.read_text(encoding="utf-8"))
        _BRANDS_CACHE[brand.id] = brand
        return brand
    except Exception:
        return None


def list_brands(limit: int = 30) -> list[BrandBrain]:
    brands: list[BrandBrain] = []
    if BRANDS_DIR.exists():
        for p in BRANDS_DIR.glob("*/brand.json"):
            bid = p.parent.name
            b = load_brand(bid)
            if b is not None:
                brands.append(b)
    # Non-demo (user-created) first by updated_at desc, then demo brands
    brands.sort(key=lambda b: (not b.is_demo, b.updated_at), reverse=True)
    return brands[:limit]
