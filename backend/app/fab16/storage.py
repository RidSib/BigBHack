from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.config import BACKEND_DIR
from app.fab16.models import BrandBrain

BRANDS_DIR = (BACKEND_DIR / "data" / "brands").resolve()
BRANDS_DIR.mkdir(parents=True, exist_ok=True)
DELETED_DEMOS_FILE = BRANDS_DIR / ".deleted_demos.json"

_SAFE_SEGMENT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$")


def _sanitize_segment(raw: str, label: str = "identifier") -> str:
    cleaned = (raw or "").strip()
    if not cleaned or ".." in cleaned or "/" in cleaned or "\\" in cleaned or not _SAFE_SEGMENT_RE.fullmatch(cleaned):
        raise ValueError(f"Invalid {label}")
    return cleaned


def _safe_under(base: Path, *segments: str) -> Path:
    base_resolved = base.resolve()
    target = base_resolved
    for seg in segments:
        target = target / _sanitize_segment(seg, "path segment")
    resolved = target.resolve()
    if not resolved.is_relative_to(base_resolved):
        raise ValueError("Path escapes storage root")
    return resolved

_BRANDS_CACHE: dict[str, BrandBrain] = {}
_BRAND_LOCKS: dict[str, asyncio.Lock] = {}
_SUBSCRIBERS: dict[str, list[asyncio.Queue[str]]] = {}
_FIRESTORE_CLIENT: Any = None
_GCS_BUCKET: Any = None


def _firestore_enabled() -> bool:
    return os.environ.get("GCP_FIRESTORE_ENABLED", "").strip().lower() in ("1", "true", "yes")


def get_firestore_client() -> Any:
    """Lazy-init Google Cloud Firestore client when GCP_FIRESTORE_ENABLED=1."""
    global _FIRESTORE_CLIENT
    if not _firestore_enabled():
        return None
    if _FIRESTORE_CLIENT is not None:
        return _FIRESTORE_CLIENT
    try:
        from google.cloud import firestore

        project = os.environ.get("GCP_PROJECT_ID") or None
        database = os.environ.get("GCP_FIRESTORE_DATABASE") or "(default)"
        _FIRESTORE_CLIENT = firestore.Client(project=project, database=database)
        return _FIRESTORE_CLIENT
    except Exception:
        return None


def get_gcs_bucket() -> Any:
    """Lazy-init Google Cloud Storage bucket when GCP_STORAGE_BUCKET is set."""
    global _GCS_BUCKET
    bucket_name = os.environ.get("GCP_STORAGE_BUCKET", "").strip()
    if not bucket_name:
        return None
    if _GCS_BUCKET is not None:
        return _GCS_BUCKET
    try:
        from google.cloud import storage

        project = os.environ.get("GCP_PROJECT_ID") or None
        client = storage.Client(project=project)
        _GCS_BUCKET = client.bucket(bucket_name)
        return _GCS_BUCKET
    except Exception:
        return None


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_brand_lock(brand_id: str) -> asyncio.Lock:
    lock = _BRAND_LOCKS.get(brand_id)
    if lock is None:
        lock = asyncio.Lock()
        _BRAND_LOCKS[brand_id] = lock
    return lock


def brand_dir_for(brand_id: str) -> Path:
    d = _safe_under(BRANDS_DIR, brand_id)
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
        safe_layer = re.sub(r"[^a-z0-9_-]+", "-", (page.layer or "identity").lower()).strip("-") or "identity"
        safe_slug = re.sub(r"[^a-z0-9_-]+", "-", (page.slug or "page").lower()).strip("-") or "page"
        layer_dir = _safe_under(wiki_dir, safe_layer)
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
        page_file = _safe_under(layer_dir, f"{safe_slug}.md")
        page_file.write_text(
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


def _sync_brand_to_gcp(brand: BrandBrain) -> None:
    """Persist BrandBrain JSON to Firestore and compiled SKILL.md/tokens.json to GCS when enabled."""
    db = get_firestore_client()
    if db is not None:
        try:
            db.collection("fab16_brands").document(brand.id).set(brand.model_dump())
        except Exception:
            pass
    bucket = get_gcs_bucket()
    if bucket is not None:
        try:
            prefix = f"brands/{brand.id}"
            bucket.blob(f"{prefix}/SKILL.md").upload_from_string(
                compile_skill_md(brand), content_type="text/markdown"
            )
            bucket.blob(f"{prefix}/tokens.json").upload_from_string(
                brand.tokens.model_dump_json(indent=2), content_type="application/json"
            )
            bucket.blob(f"{prefix}/wiki/index.md").upload_from_string(
                compile_wiki_index_md(brand), content_type="text/markdown"
            )
        except Exception:
            pass


def save_brand(brand: BrandBrain) -> None:
    brand.updated_at = now_iso()
    _BRANDS_CACHE[brand.id] = brand
    bdir = brand_dir_for(brand.id)
    (bdir / "brand.json").write_text(brand.model_dump_json(indent=2), encoding="utf-8")
    try:
        _write_compiled_files(brand, bdir)
    except Exception:
        pass
    _sync_brand_to_gcp(brand)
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
    try:
        safe = _sanitize_segment(brand_id, "brand_id")
    except ValueError:
        return None
    if safe in _BRANDS_CACHE:
        return _BRANDS_CACHE[safe]
    db = get_firestore_client()
    if db is not None:
        try:
            doc = db.collection("fab16_brands").document(safe).get()
            if doc.exists:
                brand = BrandBrain.model_validate(doc.to_dict())
                _BRANDS_CACHE[brand.id] = brand
                return brand
        except Exception:
            pass
    try:
        path = _safe_under(BRANDS_DIR, safe, "brand.json")
    except ValueError:
        return None
    if not path.is_file():
        return None
    try:
        brand = BrandBrain.model_validate_json(path.read_text(encoding="utf-8"))
        _BRANDS_CACHE[brand.id] = brand
        return brand
    except Exception:
        return None


def list_brands(limit: int = 30) -> list[BrandBrain]:
    by_id: dict[str, BrandBrain] = {}
    db = get_firestore_client()
    if db is not None:
        try:
            for doc in db.collection("fab16_brands").stream():
                try:
                    b = BrandBrain.model_validate(doc.to_dict())
                    _BRANDS_CACHE[b.id] = b
                    by_id[b.id] = b
                except Exception:
                    continue
        except Exception:
            pass
    if BRANDS_DIR.exists():
        for p in BRANDS_DIR.glob("*/brand.json"):
            bid = p.parent.name
            if bid not in by_id:
                b = load_brand(bid)
                if b is not None:
                    by_id[b.id] = b
    brands = list(by_id.values())
    brands.sort(key=lambda b: (not b.is_demo, b.updated_at), reverse=True)
    return brands[:limit]


def get_deleted_demo_ids() -> set[str]:
    if not DELETED_DEMOS_FILE.exists():
        return set()
    try:
        raw = json.loads(DELETED_DEMOS_FILE.read_text(encoding="utf-8"))
        return set(raw) if isinstance(raw, list) else set()
    except Exception:
        return set()


def _record_deleted_demo_id(brand_id: str) -> None:
    deleted = get_deleted_demo_ids()
    deleted.add(brand_id)
    try:
        DELETED_DEMOS_FILE.write_text(json.dumps(sorted(deleted), indent=2), encoding="utf-8")
    except Exception:
        pass


def delete_brand_storage(brand_id: str) -> bool:
    """Permanently delete a brand workspace from disk and memory cache."""
    try:
        safe = _sanitize_segment(brand_id, "brand_id")
        target = _safe_under(BRANDS_DIR, safe)
    except ValueError:
        return False

    existed = target.exists() or (safe in _BRANDS_CACHE)
    cached = _BRANDS_CACHE.pop(safe, None)
    _BRAND_LOCKS.pop(safe, None)
    _SUBSCRIBERS.pop(safe, None)

    is_demo = bool(cached.is_demo) if cached else safe in {"kestrel-lab", "solis-roast", "meridian-grid"}
    if target.exists():
        shutil.rmtree(target, ignore_errors=True)
    db = get_firestore_client()
    if db is not None:
        try:
            db.collection("fab16_brands").document(safe).delete()
            existed = True
        except Exception:
            pass
    if existed and is_demo:
        _record_deleted_demo_id(safe)
    return existed
