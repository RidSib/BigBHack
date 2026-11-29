from __future__ import annotations

import asyncio
import base64
import html
import re
import time
import httpx

from app.config import settings
from app.services.gemini_svc import rewrite_espresso_prompt

# Global rate limiter: F13 Espresso allows at most 2 requests/second per email.
# Space request launches by 0.65s so concurrent calls never trip 429.
_RATE_LOCK = asyncio.Lock()
_LAST_LAUNCH_TS = 0.0
_MIN_INTERVAL_S = 0.65


async def _wait_rate_slot() -> None:
    global _LAST_LAUNCH_TS
    async with _RATE_LOCK:
        now = time.monotonic()
        wait = _MIN_INTERVAL_S - (now - _LAST_LAUNCH_TS)
        if wait > 0:
            await asyncio.sleep(wait)
        _LAST_LAUNCH_TS = time.monotonic()


def _wrap_svg_lines(text: str, max_chars: int = 24) -> list[str]:
    words = text.strip().split()
    lines: list[str] = []
    cur = ""
    for w in words:
        test = f"{cur} {w}".strip()
        if len(test) <= max_chars or not cur:
            cur = test
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines[:3]


def _verticalize_strip_svg(svg: str) -> str:
    """Convert Espresso's skinny 640x160 horizontal timelines & flowcharts into bold 9:16-native vertical SVGs!"""
    vb_m = re.search(r'viewBox="([^"]+)"', svg)
    if not vb_m:
        return svg
    try:
        vx, vy, vw, vh = [float(x) for x in re.split(r"[\s,]+", vb_m.group(1).strip())[:4]]
    except Exception:
        return svg
    if vh <= 0 or (vw / vh) < 2.6:
        return svg

    desc_m = re.search(r"<desc[^>]*>([\s\S]*?)</desc>", svg, re.IGNORECASE)
    title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", svg, re.IGNORECASE)
    if not desc_m:
        return svg

    desc = html.unescape(desc_m.group(1)).strip()
    title = html.unescape(title_m.group(1)).strip() if title_m else ""
    subtitle_m = re.search(
        r'data-role="caption"[^>]*>([^<]+)</text>', svg, re.IGNORECASE
    )
    subtitle = html.unescape(subtitle_m.group(1)).strip() if subtitle_m else ""

    items: list[tuple[str, str]] = []
    kind = ""

    # Case A: Timeline: "Timeline: Title. N events from ...: 1988: Clashing shades; 1990: City reunifies."
    if desc.lower().startswith("timeline:"):
        kind = "timeline"
        # Take text after the second colon (after "N events ...:")
        ev_match = re.search(r"events[^:]*:\s*(.+)$", desc, re.IGNORECASE)
        body = (ev_match.group(1) if ev_match else desc.split(":", 1)[1]).strip().rstrip(".")
        for seg in body.split(";"):
            seg = seg.strip()
            if not seg:
                continue
            if ":" in seg:
                badge, label = seg.split(":", 1)
                items.append((badge.strip(), label.strip()))
            else:
                items.append((f"0{len(items) + 1}", seg))

    # Case B: Flowchart: "Flowchart: Title. 3 steps. Orbit Moon → Eagle Undocks; Eagle Undocks → Dock Return."
    elif desc.lower().startswith("flowchart:"):
        kind = "flowchart"
        st_match = re.search(r"steps?\.\s*(.+)$", desc, re.IGNORECASE)
        body = (st_match.group(1) if st_match else desc).strip().rstrip(".")
        seen: list[str] = []
        for edge in body.split(";"):
            parts = [p.strip() for p in re.split(r"→|->|⇒", edge) if p.strip()]
            for p in parts:
                if p not in seen:
                    seen.append(p)
        for idx, step in enumerate(seen[:5]):
            items.append((f"0{idx + 1}", step))

    if len(items) < 2:
        return svg

    items = items[:5]
    W = 560
    n = len(items)
    header_h = 112 if subtitle else 86
    card_h = 112 if n <= 4 else 94
    gap = 34 if n <= 4 else 26
    H = header_h + n * card_h + (n - 1) * gap + 36

    parts_svg: list[str] = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" '
        f'data-verticalized="1" font-family="Saans, \'Helvetica Neue\', Helvetica, Arial, sans-serif">',
        f"<title>{html.escape(title)}</title>",
        f"<desc>{html.escape(desc)}</desc>",
    ]

    # Header (component 1)
    title_lines = _wrap_svg_lines(title or ("TIMELINE" if kind == "timeline" else "PROCESS"), 28)
    parts_svg.append('<g id="component-1" data-component-id="1">')
    ty = 40
    for tl in title_lines[:2]:
        parts_svg.append(
            f'<text x="{W // 2}" y="{ty}" text-anchor="middle" font-size="28" font-weight="800" fill="#141413">{html.escape(tl)}</text>'
        )
        ty += 32
    if subtitle:
        parts_svg.append(
            f'<text x="{W // 2}" y="{ty + 4}" text-anchor="middle" font-size="18" font-weight="600" fill="#5C584F">{html.escape(subtitle)}</text>'
        )
    parts_svg.append("</g>")

    if kind == "timeline":
        spine_x = 92
        first_cy = header_h + card_h // 2
        last_cy = header_h + (n - 1) * (card_h + gap) + card_h // 2
        # Vertical timeline spine
        parts_svg.append('<g id="component-2" data-component-id="2">')
        parts_svg.append(
            f'<line x1="{spine_x}" y1="{first_cy}" x2="{spine_x}" y2="{last_cy}" stroke="#141413" stroke-width="4" stroke-linecap="round" opacity="0.35"/>'
        )
        parts_svg.append("</g>")

        for idx, (badge, label) in enumerate(items):
            cid = idx + 3
            y0 = header_h + idx * (card_h + gap)
            cy = y0 + card_h // 2
            lines = _wrap_svg_lines(label, 22)
            parts_svg.append(f'<g id="component-{cid}" data-component-id="{cid}">')
            # Timeline node circle
            parts_svg.append(
                f'<circle cx="{spine_x}" cy="{cy}" r="14" fill="#F5C518" stroke="#141413" stroke-width="3.5"/>'
            )
            # Horizontal tick
            parts_svg.append(
                f'<line x1="{spine_x + 14}" y1="{cy}" x2="{spine_x + 42}" y2="{cy}" stroke="#141413" stroke-width="3" opacity="0.45"/>'
            )
            # Card container
            cx0, cw = spine_x + 42, W - (spine_x + 42) - 24
            parts_svg.append(
                f'<rect x="{cx0}" y="{y0}" width="{cw}" height="{card_h}" rx="18" fill="#141413" fill-opacity="0.06" stroke="#141413" stroke-width="2.5"/>'
            )
            # Year / milestone pill (use #1A1405 badge-text so dark-theme grayscale inverter NEVER bleaches it white!)
            badge_w = max(84, min(168, len(badge) * 12 + 30))
            parts_svg.append(
                f'<rect x="{cx0 + 18}" y="{y0 + 14}" width="{badge_w}" height="32" rx="9" fill="#F5C518" stroke="#141413" stroke-width="2" data-badge-bg="1"/>'
            )
            parts_svg.append(
                f'<text x="{cx0 + 18 + badge_w / 2:.1f}" y="{y0 + 36}" text-anchor="middle" font-size="16" font-weight="800" fill="#2B1E00" data-badge-text="1">{html.escape(badge)}</text>'
            )
            # Milestone text
            ly = y0 + (74 if len(lines) == 1 else 67)
            for ln in lines[:2]:
                parts_svg.append(
                    f'<text x="{cx0 + 20}" y="{ly}" font-size="22" font-weight="700" fill="#141413">{html.escape(ln)}</text>'
                )
                ly += 26
            parts_svg.append("</g>")
    else:
        # Bold vertical stacked flowchart!
        card_x, card_w = 34, W - 68
        for idx, (badge, label) in enumerate(items):
            cid = idx + 2
            y0 = header_h + idx * (card_h + gap)
            lines = _wrap_svg_lines(label, 24)
            parts_svg.append(f'<g id="component-{cid}" data-component-id="{cid}">')
            # Card drop accent + rounded box
            parts_svg.append(
                f'<rect x="{card_x + 5}" y="{y0 + 5}" width="{card_w}" height="{card_h}" rx="20" fill="#141413" fill-opacity="0.16"/>'
            )
            parts_svg.append(
                f'<rect x="{card_x}" y="{y0}" width="{card_w}" height="{card_h}" rx="20" fill="#141413" fill-opacity="0.05" stroke="#141413" stroke-width="3"/>'
            )
            # Number badge
            parts_svg.append(
                f'<rect x="{card_x + 18}" y="{y0 + (card_h - 46) // 2}" width="48" height="46" rx="13" fill="#F5C518" stroke="#141413" stroke-width="2.5" data-badge-bg="1"/>'
            )
            parts_svg.append(
                f'<text x="{card_x + 42}" y="{y0 + card_h // 2 + 7}" text-anchor="middle" font-size="20" font-weight="800" fill="#2B1E00" data-badge-text="1">{html.escape(badge)}</text>'
            )
            # Step label
            start_y = y0 + (card_h // 2 + 8 if len(lines) == 1 else card_h // 2 - 4)
            for ln in lines[:2]:
                parts_svg.append(
                    f'<text x="{card_x + 84}" y="{start_y}" font-size="23" font-weight="700" fill="#141413">{html.escape(ln)}</text>'
                )
                start_y += 28
            # Downward arrow connector to next step
            if idx < n - 1:
                ax = W // 2
                ay0 = y0 + card_h + 2
                ay1 = y0 + card_h + gap - 4
                parts_svg.append(
                    f'<line x1="{ax}" y1="{ay0}" x2="{ax}" y2="{ay1 - 8}" stroke="#141413" stroke-width="3.5" stroke-linecap="round"/>'
                )
                parts_svg.append(
                    f'<polygon points="{ax},{ay1} {ax - 9},{ay1 - 12} {ax + 9},{ay1 - 12}" fill="#141413"/>'
                )
            parts_svg.append("</g>")

    parts_svg.append("</svg>")
    return "\n".join(parts_svg)


def _verticalize_bar_chart_svg(svg: str) -> str:
    """Upgrade cramped Espresso bar charts into bold 9:16-native stacked horizontal bar infographic cards!"""
    desc_m = re.search(r"<desc[^>]*>([\s\S]*?)</desc>", svg, re.IGNORECASE)
    if not desc_m or not desc_m.group(1).strip().lower().startswith("bar chart:"):
        return svg

    title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", svg, re.IGNORECASE)
    title = html.unescape(title_m.group(1)).strip() if title_m else ""
    subtitle_m = re.search(r'data-role="caption"[^>]*>([^<]+)</text>', svg, re.IGNORECASE)
    subtitle = html.unescape(subtitle_m.group(1)).strip() if subtitle_m else ""

    # Parse every <g ... data-role="series"> bar group (works for both horizontal & vertical Espresso bar charts!)
    bars: list[tuple[str, str, float]] = []
    for gm in re.finditer(
        r'<g\b[^>]*data-role="series"[^>]*>([\s\S]*?)</g>', svg, re.IGNORECASE
    ):
        inner = gm.group(1)
        t_m = re.search(r"<title[^>]*>([^<]+)</title>", inner)
        if not t_m:
            continue
        raw_t = html.unescape(t_m.group(1)).strip()
        if ":" in raw_t:
            lbl, val_txt = raw_t.split(":", 1)
            lbl, val_txt = lbl.strip(), val_txt.strip()
        else:
            lbl, val_txt = raw_t, ""

        # Measure exact numeric bar magnitude (NEVER overwrite explicit 0 / 0% with SVG pixel dimensions!)
        num_m = re.search(r"(-?[0-9][0-9,\.]*)", val_txt)
        mag = 0.0
        has_explicit_num = False
        if num_m:
            try:
                mag = max(0.0, float(num_m.group(1).replace(",", "")))
                has_explicit_num = True
            except Exception:
                mag = 0.0
        if not has_explicit_num:
            rm = re.search(r'<rect\b[^>]*width="([^"]+)"[^>]*height="([^"]+)"', inner)
            if rm:
                mag = max(0.0, max(float(rm.group(1)), float(rm.group(2))))
        if lbl and (val_txt or has_explicit_num or mag > 0):
            bars.append((lbl, val_txt or f"{mag:g}", mag))

    if len(bars) < 2 or len(bars) > 6:
        return svg

    raw_max = max(b[2] for b in bars) or 1.0
    # If all values are percentages <= 100%, anchor full track at 100% so 50% sits cleanly at exact midpoint!
    all_pct = all("%" in b[1] for b in bars)
    max_val = 100.0 if (all_pct and raw_max <= 100.0) else raw_max
    W = 560
    n = len(bars)
    header_h = 114 if subtitle else 88
    row_h = 122 if n <= 4 else 102
    gap = 26 if n <= 4 else 20
    H = header_h + n * row_h + (n - 1) * gap + 42

    parts: list[str] = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" '
        f'data-verticalized="1" font-family="Saans, \'Helvetica Neue\', Helvetica, Arial, sans-serif">',
        f"<title>{html.escape(title)}</title>",
        f"<desc>{html.escape(desc_m.group(1).strip())}</desc>",
    ]

    # Header
    title_lines = _wrap_svg_lines(title or "KEY NUMBERS", 26)
    parts.append('<g id="component-1" data-component-id="1">')
    ty = 42
    for tl in title_lines[:2]:
        parts.append(
            f'<text x="{W // 2}" y="{ty}" text-anchor="middle" font-size="29" font-weight="800" fill="#141413">{html.escape(tl)}</text>'
        )
        ty += 34
    if subtitle:
        parts.append(
            f'<text x="{W // 2}" y="{ty + 2}" text-anchor="middle" font-size="18" font-weight="600" fill="#5C584F">{html.escape(subtitle[:48])}</text>'
        )
    parts.append("</g>")

    pad_x = 32
    track_w = W - pad_x * 2
    bar_h = 44 if n <= 4 else 36

    for idx, (lbl, val_txt, mag) in enumerate(bars):
        cid = idx + 2
        y0 = header_h + idx * (row_h + gap)
        ratio = 0.0 if mag <= 0.0 else min(1.0, mag / max_val)
        fill_w = 0.0 if ratio <= 0.0 else max(14.0, track_w * ratio)
        is_top = mag > 0.0 and mag >= raw_max * 0.999

        parts.append(f'<g id="component-{cid}" data-component-id="{cid}">')
        # Label on left + Value badge on right
        parts.append(
            f'<text x="{pad_x}" y="{y0 + 28}" font-size="23" font-weight="800" fill="#141413">{html.escape(lbl[:24])}</text>'
        )
        val_w = max(78, min(176, len(val_txt) * 13 + 28))
        vx0 = W - pad_x - val_w
        parts.append(
            f'<rect x="{vx0}" y="{y0 + 3}" width="{val_w}" height="34" rx="10" fill="#F5C518" stroke="#141413" stroke-width="2" data-badge-bg="1"/>'
        )
        parts.append(
            f'<text x="{vx0 + val_w / 2:.1f}" y="{y0 + 26}" text-anchor="middle" font-size="17" font-weight="800" fill="#2B1E00" data-badge-text="1">{html.escape(val_txt[:16])}</text>'
        )
        # Track background
        by0 = y0 + 48
        parts.append(
            f'<rect x="{pad_x}" y="{by0}" width="{track_w}" height="{bar_h}" rx="14" fill="#141413" fill-opacity="0.09" stroke="#141413" stroke-width="2.2" stroke-opacity="0.28"/>'
        )
        # Accurate proportional progress bar (ZERO fill when value == 0!)
        if fill_w > 0.0:
            parts.append(
                f'<rect x="{pad_x}" y="{by0}" width="{fill_w:.1f}" height="{bar_h}" rx="14" fill="#F5C518" fill-opacity="{"1.0" if is_top else "0.82"}" stroke="#141413" stroke-width="2.5" data-badge-bg="1"/>'
            )
        parts.append("</g>")

    parts.append("</svg>")
    return "\n".join(parts)


def _boost_chart_typography(svg: str) -> str:
    """Enlarge petite Espresso bar/line/donut chart text cleanly AND expand viewBox margin so left labels NEVER clip!"""
    if 'data-verticalized="1"' in svg or 'data-role="title"' not in svg:
        return svg

    def _bump(m: re.Match) -> str:
        val = float(m.group(1))
        if val <= 16.5:
            bumped = round(min(21.0, val * 1.24), 1)
            return f'font-size="{bumped}"'
        return m.group(0)

    svg = re.sub(r'font-size="([0-9]+(?:\.[0-9]+)?)"', _bump, svg)

    # Expand viewBox horizontally by 44px on each side so widened horizontal-bar y-axis labels never clip at x=0!
    def _pad_vb(m: re.Match) -> str:
        parts = [float(x) for x in re.split(r"[\s,]+", m.group(1).strip())[:4]]
        if len(parts) == 4:
            vx, vy, vw, vh = parts
            pad_x = 44.0
            pad_y = 14.0
            return f'viewBox="{vx - pad_x:.1f} {vy - pad_y:.1f} {vw + pad_x * 2:.1f} {vh + pad_y * 2:.1f}"'
        return m.group(0)

    svg = re.sub(r'viewBox="([^"]+)"', _pad_vb, svg, count=1)
    return svg


def _sanitize_svg(svg: str) -> str:
    svg = svg.strip()
    # Extract <svg ...>...</svg> in case of surrounding whitespace/fences
    m = re.search(r"<svg\b[\s\S]*</svg>", svg, re.IGNORECASE)
    if m:
        svg = m.group(0)
    # Strip any script tags defensively
    svg = re.sub(r"<script\b[^>]*>[\s\S]*?</script>", "", svg, flags=re.IGNORECASE)
    # Upgrade skinny 4:1 horizontal timelines/flowcharts AND cramped bar charts into bold 9:16-native vertical graphics!
    svg = _verticalize_strip_svg(svg)
    svg = _verticalize_bar_chart_svg(svg)
    # Enlarge petite line/donut chart labels cleanly with expanded viewBox margins
    svg = _boost_chart_typography(svg)
    # Strip stark opaque white chart background rects (`data-role="background"`) for seamless theming
    svg = re.sub(
        r'<rect\b[^>]*data-role="background"[^>]*/>',
        "",
        svg,
        flags=re.IGNORECASE,
    )
    return svg


async def _call_espresso_once(
    prompt: str,
    labels: bool = False,
    language: str = "en",
    photo: bool = False,
) -> tuple[str, bytes | None]:
    payload: dict = {
        "model": "espresso",
        "messages": [{"role": "user", "content": prompt}],
    }
    if labels:
        payload["labels"] = True
        payload["language"] = language
    if photo:
        payload["photo"] = True

    headers = {
        "Authorization": f"Bearer {settings.espresso_api_key}",
        "Content-Type": "application/json",
    }

    async with httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=20.0)) as client:
        for attempt in range(3):
            await _wait_rate_slot()
            resp = await client.post(
                f"{settings.espresso_base_url}/chat/completions",
                headers=headers,
                json=payload,
            )
            if resp.status_code == 429:
                retry_after = float(resp.headers.get("Retry-After", "1.5"))
                await asyncio.sleep(min(max(retry_after, 1.0), 5.0))
                continue
            if resp.status_code in (502, 504) and attempt < 2:
                await asyncio.sleep(1.5)
                continue
            if resp.status_code == 422:
                err_msg = resp.text[:300]
                raise UnsupportedEspressoPromptError(err_msg)
            resp.raise_for_status()
            data = resp.json()
            svg_raw = data["choices"][0]["message"]["content"]
            svg = _sanitize_svg(svg_raw)

            photo_bytes: bytes | None = None
            gen_img = data.get("generated_image")
            if isinstance(gen_img, dict):
                img_obj = gen_img.get("image")
                if isinstance(img_obj, dict) and img_obj.get("b64_json"):
                    photo_bytes = base64.b64decode(img_obj["b64_json"])
            return svg, photo_bytes

    raise RuntimeError("F13 Espresso request failed after retries")


class UnsupportedEspressoPromptError(Exception):
    pass


async def generate_vector_asset(
    prompt: str,
    visual_type: str,
    topic: str,
    labels: bool = False,
    language: str = "en",
    photo: bool = False,
) -> tuple[str, bytes | None, str]:
    """Returns (svg_string, optional_photo_png_bytes, final_prompt_used)."""
    try:
        svg, photo_bytes = await _call_espresso_once(
            prompt=prompt,
            labels=labels and visual_type == "drawing",
            language=language,
            photo=photo and visual_type in ("drawing", "diagram"),
        )
        return svg, photo_bytes, prompt
    except UnsupportedEspressoPromptError:
        rewritten = await rewrite_espresso_prompt(prompt, visual_type, topic)
        svg, photo_bytes = await _call_espresso_once(
            prompt=rewritten,
            labels=False,
            language=language,
            photo=photo and visual_type in ("drawing", "diagram"),
        )
        return svg, photo_bytes, rewritten
