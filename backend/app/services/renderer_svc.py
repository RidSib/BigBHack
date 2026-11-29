from __future__ import annotations

import asyncio
import io
import math
import re
import struct
import subprocess
import tempfile
from pathlib import Path

import defusedxml.ElementTree as DefusedET
import numpy as np
import resvg_py
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from app.models import MapMarker, ReelProject, Scene, THEME_PRESETS
from app.services.music_svc import music_path_for, pick_appropriate_track

VIDEO_W = 1080
VIDEO_H = 1920
FPS = 30
SCENE_BREATH_S = 0.12  # Crisp natural handoff between continuous vocal beats
TAIL_OUTRO_S = 0.55    # Gentle ambient ring-out at the end of the reel
TRANSITION_FRAMES = 12  # 0.40s smooth crossfade + slide dissolve in MP4


def _hex_to_rgb(hex_str: str) -> tuple[int, int, int]:
    h = (hex_str or "").strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    if len(h) != 6 or not all(c in "0123456789abcdefABCDEF" for c in h):
        return (20, 20, 19)
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _is_dark_rgb(rgb: tuple[int, int, int]) -> bool:
    r, g, b = rgb
    return (0.299 * r + 0.587 * g + 0.114 * b) < 138


def _contrast_ink(hex_str: str) -> str:
    return "#FFFFFF" if _is_dark_rgb(_hex_to_rgb(hex_str)) else "#141413"


def resolve_reel_theme(reel: ReelProject) -> dict[str, str]:
    """Merge brand's exact color palette over the base preset so every brand's reels look unmistakably theirs."""
    base = dict(THEME_PRESETS.get(reel.theme, THEME_PRESETS["vox"]))
    pal = reel.brand_palette or {}
    if not pal:
        return base
    for key in ("bg", "surface", "ink", "muted", "accent", "accent_ink", "border", "caption_bg", "caption_ink", "caption_highlight"):
        val = (pal.get(key) or "").strip()
        if re.match(r"^#[0-9A-Fa-f]{3}(?:[0-9A-Fa-f]{3})?$", val):
            base[key] = val
    if pal.get("accent") and not pal.get("accent_ink"):
        base["accent_ink"] = _contrast_ink(base["accent"])
    if pal.get("accent") and not pal.get("caption_highlight"):
        base["caption_highlight"] = base["accent"]
    return base


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = (
        [
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
            "/System/Library/Fonts/HelveticaNeue.ttc",
            "/System/Library/Fonts/Supplemental/Impact.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
        if bold
        else [
            "/System/Library/Fonts/Supplemental/Arial.ttf",
            "/System/Library/Fonts/HelveticaNeue.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    )
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size=size)
            except Exception:
                continue
    return ImageFont.load_default()


def _ease_out_cubic(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - t) ** 3


def _ease_in_out_cubic(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 4 * t * t * t if t < 0.5 else 1 - ((-2 * t + 2) ** 3) / 2


def _wav_duration_from_bytes(wav_bytes: bytes) -> float:
    fmt_idx = wav_bytes.find(b"fmt ")
    data_idx = wav_bytes.find(b"data")
    if fmt_idx < 0 or data_idx < 0 or len(wav_bytes) < data_idx + 8:
        return max(0.5, len(wav_bytes) / 96000.0)
    _af, _ch, _sr, byte_rate, _ba, _bps = struct.unpack_from("<HHIIHH", wav_bytes, fmt_idx + 8)
    actual_data = len(wav_bytes) - (data_idx + 8)
    return actual_data / float(byte_rate) if byte_rate > 0 else 4.0


def _parse_svg_matrix(svg_text: str) -> tuple[float, float, float, float, float, float]:
    """Parse outer map <g transform="matrix(a b c d e f)"> if present."""
    m = re.search(r'<g[^>]*transform="matrix\(([^)]+)\)"', svg_text)
    if m:
        parts = [float(x) for x in re.split(r"[\s,]+", m.group(1).strip())[:6]]
        if len(parts) == 6:
            return (parts[0], parts[1], parts[2], parts[3], parts[4], parts[5])
    return (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)


def _extract_raw_svg_markers(svg_text: str) -> tuple[list[tuple[float, float, str]], tuple[float, float, float, float]]:
    """Extract ONLY labeled geographic pin points in final outer viewBox coordinates."""
    vb_match = re.search(r'viewBox="([^"]+)"', svg_text)
    vx, vy, vw, vh = 0.0, 0.0, 100.0, 100.0
    if vb_match:
        parts = [float(x) for x in re.split(r"[\s,]+", vb_match.group(1).strip())[:4]]
        if len(parts) == 4 and parts[2] > 0 and parts[3] > 0:
            vx, vy, vw, vh = parts

    a, b, c, d, e, f = _parse_svg_matrix(svg_text)

    # 1. Collect all explicit <text> labels (these are the REAL labeled places on the map!)
    labels: list[tuple[float, float, str]] = []
    for tm in re.finditer(r"<text\b([^>]*)>([^<]+)</text>", svg_text):
        attrs, text_val = tm.group(1), tm.group(2).strip()
        xm = re.search(r'\bx="([^"]+)"', attrs)
        ym = re.search(r'\by="([^"]+)"', attrs)
        if xm and ym and text_val:
            labels.append((float(xm.group(1)), float(ym.group(1)), text_val))

    # 2. Collect candidate circles (plus optional preceding comment name)
    circles: list[tuple[float, float, str]] = []
    for cm in re.finditer(r"(?:<!--\s*([^>]+?)\s*-->\s*)?<circle\b([^>]*)>", svg_text):
        comment = (cm.group(1) or "").strip()
        attrs = cm.group(2)
        cx_m = re.search(r'\bcx="([^"]+)"', attrs)
        cy_m = re.search(r'\bcy="([^"]+)"', attrs)
        if not (cx_m and cy_m):
            continue
        cx, cy = float(cx_m.group(1)), float(cy_m.group(1))
        # Deduplicate circles stacked on the exact same pin (Espresso emits both a visible dot + r=0.0012 anchor)
        if any(math.hypot(cx - px, cy - py) < 1.8 for px, py, _ in circles):
            continue
        circles.append((cx, cy, comment))

    # 3. Match ONLY circles that correspond to an actual labeled place (eliminates random unlabeled centroid anchors!)
    matched: list[tuple[float, float, str]] = []
    used_circle_idx: set[int] = set()
    for lx, ly, lbl in labels:
        lbl_low = lbl.lower()
        best_idx = -1
        best_dist = 1e9
        for idx, (cx, cy, comment) in enumerate(circles):
            if idx in used_circle_idx:
                continue
            dist = math.hypot(cx - lx, cy - ly)
            # Prefer explicit comment match or tight geometric proximity to the label
            comment_match = lbl_low in comment.lower()
            if comment_match and dist < 18.0:
                best_idx = idx
                best_dist = dist
                break
            if dist < 9.5 and dist < best_dist:
                best_dist = dist
                best_idx = idx
        if best_idx >= 0:
            used_circle_idx.add(best_idx)
            cx, cy, _ = circles[best_idx]
            # Transform from inner <g> local coordinates into outer SVG viewBox space
            gx = a * cx + c * cy + e
            gy = b * cx + d * cy + f
            matched.append((gx, gy, lbl))

    # Fallback if map had circles with no <text> labels
    if not matched and circles:
        for cx, cy, comment in circles[:4]:
            gx = a * cx + c * cy + e
            gy = b * cx + d * cy + f
            matched.append((gx, gy, ""))

    return matched[:5], (vx, vy, vw, vh)


def extract_map_markers(svg_text: str) -> list[MapMarker]:
    matched, (vx, vy, vw, vh) = _extract_raw_svg_markers(svg_text)
    markers: list[MapMarker] = []
    for gx, gy, lbl in matched:
        xp = ((gx - vx) / vw) * 100.0
        yp = ((gy - vy) / vh) * 100.0
        if 2.0 <= xp <= 98.0 and 2.0 <= yp <= 98.0:
            markers.append(MapMarker(x_pct=round(xp, 2), y_pct=round(yp, 2), label=lbl))
    return markers


def rasterize_map_png_sync(
    svg_text: str,
    out_png: Path,
    width: int = 1400,
    transparent: bool = False,
) -> list[MapMarker]:
    """Rasterize heavy SVGs to HiDPI PNG: opaque crisp white for maps, full alpha transparency for drawings."""
    png_bytes = resvg_py.svg_to_bytes(svg_string=svg_text, width=width)
    raw = Image.open(io.BytesIO(png_bytes)).convert("RGBA")

    if transparent:
        # Preserve crisp alpha transparency for detailed non-map vector drawings (>120KB)!
        arr = np.array(raw)
        non_empty = arr[:, :, 3] > 12
        ys, xs = np.where(non_empty)
        rw, rh = raw.size
        x0, y0, x1, y1 = 0, 0, rw, rh
        if len(xs) > 40 and len(ys) > 40:
            pad_x = max(16, int((int(xs.max()) - int(xs.min())) * 0.04))
            pad_y = max(16, int((int(ys.max()) - int(ys.min())) * 0.04))
            x0 = max(0, int(xs.min()) - pad_x)
            y0 = max(0, int(ys.min()) - pad_y)
            x1 = min(rw, int(xs.max()) + pad_x)
            y1 = min(rh, int(ys.max()) + pad_y)
        cropped = raw.crop((x0, y0, x1, y1))
        cropped.save(out_png, format="PNG", optimize=True)
        return []

    # Flatten onto pure crisp white (#FFFFFF) so map cutouts & paper blend seamlessly with ZERO jagged edges
    white_bg = Image.new("RGBA", raw.size, (255, 255, 255, 255))
    white_bg.alpha_composite(raw)
    rgb = white_bg.convert("RGB")
    rw, rh = rgb.size

    matched, (vx, vy, vw, vh) = _extract_raw_svg_markers(svg_text)
    marker_px = [
        (((gx - vx) / vw) * rw, ((gy - vy) / vh) * rh, lbl)
        for gx, gy, lbl in matched
    ]

    # Tightly crop away unused white outer margins while preserving all map features + labels + markers
    arr = np.array(rgb)
    non_white = (arr[:, :, 0] < 245) | (arr[:, :, 1] < 245) | (arr[:, :, 2] < 245)
    ys, xs = np.where(non_white)
    x0, y0, x1, y1 = 0, 0, rw, rh
    if len(xs) > 40 and len(ys) > 40:
        min_x, max_x = int(xs.min()), int(xs.max())
        min_y, max_y = int(ys.min()), int(ys.max())
        # Ensure every matched marker is comfortably inside the crop box
        for mx, my, _ in marker_px:
            if 0 <= mx <= rw and 0 <= my <= rh:
                min_x = min(min_x, int(mx))
                max_x = max(max_x, int(mx))
                min_y = min(min_y, int(my))
                max_y = max(max_y, int(my))
        pad_x = max(24, int((max_x - min_x) * 0.05))
        pad_y = max(24, int((max_y - min_y) * 0.05))
        cx0 = max(0, min_x - pad_x)
        cy0 = max(0, min_y - pad_y)
        cx1 = min(rw, max_x + pad_x)
        cy1 = min(rh, max_y + pad_y)
        if (cx1 - cx0) > 120 and (cy1 - cy0) > 120:
            x0, y0, x1, y1 = cx0, cy0, cx1, cy1

    cropped = rgb.crop((x0, y0, x1, y1))
    cropped.save(out_png, format="PNG", optimize=True)

    cw, ch = cropped.size
    markers: list[MapMarker] = []
    for mx, my, lbl in marker_px:
        xp = ((mx - x0) / max(cw, 1)) * 100.0
        yp = ((my - y0) / max(ch, 1)) * 100.0
        if 2.0 <= xp <= 98.0 and 2.0 <= yp <= 98.0:
            markers.append(MapMarker(x_pct=round(xp, 2), y_pct=round(yp, 2), label=lbl))
    return markers


def _ambient_bed_expr(mood: str) -> str:
    """Warm, ultra-subtle mood-matched harmonic atmosphere that glues beats together cleanly."""
    if mood == "cinematic":
        # Deep warm D-minor documentary drone
        return (
            "0.24*sin(2*PI*73.42*t)+"
            "0.18*sin(2*PI*110.0*t)+"
            "0.11*sin(2*PI*174.61*t)*(0.65+0.35*sin(2*PI*0.18*t))+"
            "0.06*sin(2*PI*220.0*t)*(0.5+0.5*sin(2*PI*0.12*t))"
        )
    if mood == "bold":
        # Bright modern Cmaj9 keynote glow
        return (
            "0.20*sin(2*PI*130.81*t)+"
            "0.16*sin(2*PI*196.0*t)+"
            "0.11*sin(2*PI*246.94*t)*(0.65+0.35*sin(2*PI*0.35*t))+"
            "0.07*sin(2*PI*293.66*t)*(0.55+0.45*sin(2*PI*0.22*t))"
        )
    # Curious / Witty / Podcast — mellow Vox Am9 editorial pad
    return (
        "0.22*sin(2*PI*110.0*t)+"
        "0.15*sin(2*PI*164.81*t)+"
        "0.11*sin(2*PI*220.0*t)*(0.7+0.3*sin(2*PI*0.24*t))+"
        "0.08*sin(2*PI*261.63*t)*(0.6+0.4*sin(2*PI*0.16*t))"
    )


def build_master_audio_sync(reel: ReelProject, reel_dir: Path) -> Path:
    """
    Build ONE seamless continuous master audio file (`reel_audio.wav`) used by BOTH
    the browser player and the MP4 exporter:
      - Trims dead trailing silence on each beat + applies smooth edge micro-fades (zero clicks!)
      - Spaces beats by a natural 0.24s narrator breath and records exact scene start_s / end_s
      - Mixes a continuous subtle mood-matched ambient bed (-26 dB) so silence never feels jarring
      - Places a whisper-soft air-whoosh transition cue (-21 dB) right at each visual crossfade
    """
    ready_scenes = [s for s in reel.scenes if s.audio_url and (reel_dir / f"scene_{s.index}.wav").exists()]
    if not ready_scenes:
        raise RuntimeError("No ready scene audio files to stitch")

    out_wav = reel_dir / "reel_audio.wav"

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        trimmed_paths: list[Path] = []
        trimmed_durs: list[float] = []

        # 1. Clean trailing silence + apply silky 20ms in / 40ms out edge fades (preserves t=0 word sync!)
        for sc in ready_scenes:
            src_wav = reel_dir / f"scene_{sc.index}.wav"
            clean_wav = tmp / f"clean_{sc.index}.wav"
            subprocess.run(
                [
                    "ffmpeg", "-y", "-i", str(src_wav),
                    "-af", (
                        "aresample=48000,aformat=channel_layouts=mono,"
                        "areverse,silenceremove=start_periods=1:start_silence=0.06:start_threshold=-42dB,areverse,"
                        "afade=t=in:st=0:d=0.02"
                    ),
                    "-ar", "48000", "-ac", "1", str(clean_wav),
                ],
                check=True,
                capture_output=True,
            )
            dur = _wav_duration_from_bytes(clean_wav.read_bytes())
            # Add smooth 35ms fade-out at exact end
            faded_wav = tmp / f"faded_{sc.index}.wav"
            fade_st = max(0.0, dur - 0.04)
            subprocess.run(
                [
                    "ffmpeg", "-y", "-i", str(clean_wav),
                    "-af", f"afade=t=out:st={fade_st:.3f}:d=0.04",
                    "-ar", "48000", "-ac", "1", str(faded_wav),
                ],
                check=True,
                capture_output=True,
            )
            trimmed_paths.append(faded_wav)
            trimmed_durs.append(dur)

        # 2. Compute exact continuous timeline offsets (updates scene.start_s, end_s, duration_s!)
        cursor = 0.0
        transition_times: list[float] = []
        for idx, (sc, dur) in enumerate(zip(ready_scenes, trimmed_durs)):
            sc.start_s = round(cursor, 3)
            sc.duration_s = round(dur, 3)
            # Clamp any word timings cleanly within trimmed duration
            for wt in sc.word_timings:
                wt.start_s = min(wt.start_s, max(0.0, sc.duration_s - 0.04))
                wt.end_s = min(max(wt.end_s, wt.start_s + 0.04), sc.duration_s)
            if idx < len(ready_scenes) - 1:
                next_start = cursor + dur + SCENE_BREATH_S
                sc.end_s = round(next_start, 3)
                transition_times.append(cursor + dur + (SCENE_BREATH_S * 0.45))
                cursor = next_start
            else:
                sc.end_s = round(cursor + dur + TAIL_OUTRO_S, 3)
                cursor = cursor + dur + TAIL_OUTRO_S

        total_dur = max(1.0, cursor)
        reel.total_duration_s = round(total_dur, 2)

        # 3. Synthesize whisper-soft air-whoosh transition cues ONLY (real MP3 music plays dynamically in player & mixes on MP4 export!)
        whoosh_wav = tmp / "whoosh.wav"
        if transition_times:
            wfilt = (
                "anoisesrc=c=pink:r=48000:d=0.34,"
                "bandpass=f=580:t=q:w=1.1,"
                "afade=t=in:st=0:d=0.14,afade=t=out:st=0.14:d=0.20,"
                "volume=-21dB"
            )
            subprocess.run(
                ["ffmpeg", "-y", "-f", "lavfi", "-i", wfilt, "-ar", "48000", "-ac", "1", str(whoosh_wav)],
                check=True,
                capture_output=True,
            )

        # 4. Mix all delayed voice beats + soft transition whooshes into ONE crisp continuous voice track!
        cmd = ["ffmpeg", "-y"]
        for p in trimmed_paths:
            cmd.extend(["-i", str(p)])
        whoosh_idx = len(trimmed_paths)
        if transition_times:
            cmd.extend(["-i", str(whoosh_wav)])

        filters: list[str] = []
        voice_labels: list[str] = []
        for i, sc in enumerate(ready_scenes):
            ms = int(round(sc.start_s * 1000))
            filters.append(f"[{i}:a]adelay={ms}|{ms},apad=whole_dur={total_dur:.3f}[v{i}]")
            voice_labels.append(f"[v{i}]")

        if len(voice_labels) == 1:
            filters.append(f"{voice_labels[0]}loudnorm=I=-15:TP=-1.2:LRA=11[voices]")
        else:
            filters.append(
                f"{''.join(voice_labels)}amix=inputs={len(voice_labels)}:duration=first:normalize=0,"
                "loudnorm=I=-15:TP=-1.2:LRA=11[voices]"
            )

        mix_inputs = ["[voices]"]

        if transition_times:
            if len(transition_times) == 1:
                wms = max(0, int(round((transition_times[0] - 0.14) * 1000)))
                filters.append(f"[{whoosh_idx}:a]adelay={wms}|{wms},apad=whole_dur={total_dur:.3f}[w0]")
                mix_inputs.append("[w0]")
            else:
                split_outs = "".join(f"[ws{j}]" for j in range(len(transition_times)))
                filters.append(f"[{whoosh_idx}:a]asplit={len(transition_times)}{split_outs}")
                for j, tt in enumerate(transition_times):
                    wms = max(0, int(round((tt - 0.14) * 1000)))
                    filters.append(f"[ws{j}]adelay={wms}|{wms},apad=whole_dur={total_dur:.3f}[w{j}]")
                    mix_inputs.append(f"[w{j}]")

        if len(mix_inputs) == 1:
            filters.append(f"[voices]alimiter=limit=0.94:level=false,atrim=0:{total_dur:.3f}[master]")
        else:
            filters.append(
                f"{''.join(mix_inputs)}amix=inputs={len(mix_inputs)}:duration=first:normalize=0,"
                f"alimiter=limit=0.94:level=false,atrim=0:{total_dur:.3f}[master]"
            )

        cmd.extend([
            "-filter_complex", ";".join(filters),
            "-map", "[master]",
            "-ar", "48000", "-ac", "1",
            str(out_wav),
        ])
        subprocess.run(cmd, check=True, capture_output=True)

    return out_wav


async def build_master_audio(reel: ReelProject, reel_dir: Path) -> Path:
    return await asyncio.to_thread(build_master_audio_sync, reel, reel_dir)


def _build_progressive_svg_stages(svg_text: str, num_stages: int = 5) -> list[str]:
    if len(svg_text) > 180_000:
        return [svg_text]
    try:
        root = DefusedET.fromstring(svg_text)
        ignore_tags = {"defs", "title", "desc", "style", "metadata"}
        drawable_indices = [
            i for i, child in enumerate(list(root))
            if child.tag.split("}")[-1].lower() not in ignore_tags
        ]
        target_parent = root
        if len(drawable_indices) == 1 and list(root)[drawable_indices[0]].tag.split("}")[-1].lower() == "g":
            inner = list(root)[drawable_indices[0]]
            inner_draw = [
                i for i, child in enumerate(list(inner))
                if child.tag.split("}")[-1].lower() not in ignore_tags
            ]
            if len(inner_draw) >= 3:
                target_parent = inner
                drawable_indices = inner_draw

        if len(drawable_indices) < 3:
            return [svg_text]

        n = len(drawable_indices)
        actual_stages = min(num_stages, n)
        stages: list[str] = []
        children = list(target_parent)
        orig_styles = [c.attrib.get("opacity") for c in children]

        for s in range(1, actual_stages + 1):
            cutoff = max(1, int(math.ceil((s / float(actual_stages)) * n)))
            visible_set = set(drawable_indices[:cutoff])
            for idx in drawable_indices:
                if idx in visible_set:
                    if orig_styles[idx] is None:
                        children[idx].attrib.pop("opacity", None)
                    else:
                        children[idx].attrib["opacity"] = orig_styles[idx]  # type: ignore[index]
                else:
                    children[idx].attrib["opacity"] = "0"
            raw_stage = DefusedET.tostring(root, encoding="unicode")
            clean_stage = re.sub(r"(</?)ns0:", r"\1", raw_stage).replace("xmlns:ns0=", "xmlns=")
            stages.append(clean_stage)

        return stages
    except Exception:
        return [svg_text]


def _invert_dark_ink_for_dark_theme(img: Image.Image) -> Image.Image:
    """Turn pure neutral black/charcoal chart ink into luminous off-white on dark cards while preserving colored pill text!"""
    arr = np.array(img.convert("RGBA"))
    r = arr[:, :, 0].astype(np.int16)
    g = arr[:, :, 1].astype(np.int16)
    b = arr[:, :, 2].astype(np.int16)
    a = arr[:, :, 3]
    chroma = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    is_neutral_dark_ink = (a > 24) & (r < 115) & (g < 115) & (b < 115) & (chroma <= 18)
    arr[is_neutral_dark_ink, 0] = 240
    arr[is_neutral_dark_ink, 1] = 244
    arr[is_neutral_dark_ink, 2] = 250
    return Image.fromarray(arr, mode="RGBA")


def _theme_verticalized_svg(svg_text: str, theme: dict[str, str]) -> str:
    """Apply active theme accent & crisp non-bleaching dark badge ink to verticalized timelines/flowcharts."""
    is_vert = ('data-verticalized="1"' in svg_text) or ('id="component-2"' in svg_text and 'fill="#F5C518"' in svg_text)
    if not is_vert:
        return svg_text
    accent = theme.get("accent", "#F5C518")
    svg_text = svg_text.replace('fill="#F5C518"', f'fill="{accent}"')
    # Ensure badge label text uses #2B1E00 (warm dark ink) so neutral grayscale dark-mode inverter NEVER turns it white!
    svg_text = re.sub(
        r'(<text[^>]*font-size="(?:16|20)"[^>]*font-weight="800"[^>]*fill=")#141413(")',
        r"\g<1>#2B1E00\g<2>",
        svg_text,
    )
    svg_text = svg_text.replace('fill="#141413" data-badge-text="1"', 'fill="#2B1E00" data-badge-text="1"')
    return svg_text


def _remove_white_canvas_bg(img: Image.Image) -> Image.Image:
    """Turn stark white background rectangles on charts/timelines/maps into smooth alpha transparency."""
    arr = np.array(img.convert("RGBA"))
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    is_white = (r > 246) & (g > 246) & (b > 246)
    arr[is_white, 3] = 0
    return Image.fromarray(arr, mode="RGBA")


def _rasterize_svg_str(
    svg_text: str,
    target_box: int = 920,
    crop_box: tuple[int, int, int, int] | None = None,
    strip_white: bool = True,
) -> tuple[Image.Image, tuple[int, int, int, int] | None]:
    png_bytes = resvg_py.svg_to_bytes(svg_string=svg_text, width=target_box * 2)
    img = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
    used_crop = crop_box
    if used_crop is None:
        arr = np.array(img)
        non_empty = (arr[:, :, 3] > 12) & (
            (arr[:, :, 0] < 248) | (arr[:, :, 1] < 248) | (arr[:, :, 2] < 248)
        )
        ys, xs = np.where(non_empty)
        if len(xs) > 10 and len(ys) > 10:
            pad = 24
            x0 = max(0, int(xs.min()) - pad)
            y0 = max(0, int(ys.min()) - pad)
            x1 = min(img.width, int(xs.max()) + pad)
            y1 = min(img.height, int(ys.max()) + pad)
            if (x1 - x0) > 40 and (y1 - y0) > 40:
                used_crop = (x0, y0, x1, y1)
    if used_crop is not None:
        img = img.crop(used_crop)
    if strip_white:
        img = _remove_white_canvas_bg(img)
    w, h = img.size
    scale = min(target_box / max(w, 1), target_box / max(h, 1))
    if abs(scale - 1.0) > 0.02:
        img = img.resize(
            (max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS
        )
    return img, used_crop


def _fit_image(img: Image.Image, max_w: int, max_h: int) -> Image.Image:
    w, h = img.size
    scale = min(max_w / max(w, 1), max_h / max(h, 1))
    return img.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)


def _wrap_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont, max_w: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    cur = ""
    for w in words:
        test = f"{cur} {w}".strip()
        bbox = draw.textbbox((0, 0), test, font=font)
        if bbox[2] - bbox[0] <= max_w or not cur:
            cur = test
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def _build_scene_backdrop(
    theme: dict[str, str],
    scene: Scene,
    total_scenes: int,
    visual_format: str = "full_bleed",
) -> tuple[Image.Image, tuple[int, int, int, int]]:
    bg_rgb = _hex_to_rgb(theme["bg"])
    ink_rgb = _hex_to_rgb(theme["ink"])
    accent_rgb = _hex_to_rgb(theme["accent"])
    surface_rgb = _hex_to_rgb(theme["surface"])
    border_rgb = _hex_to_rgb(theme["border"])

    img = Image.new("RGB", (VIDEO_W, VIDEO_H), bg_rgb)
    draw = ImageDraw.Draw(img)
    is_dark = _is_dark_rgb(bg_rgb)

    def _mix(c1: tuple[int, int, int], c2: tuple[int, int, int], t: float) -> tuple[int, int, int]:
        return (
            int(round(c1[0] * (1 - t) + c2[0] * t)),
            int(round(c1[1] * (1 - t) + c2[1] * t)),
            int(round(c1[2] * (1 - t) + c2[2] * t)),
        )

    fmt = visual_format or "full_bleed"

    if fmt == "editorial_card":
        dot_rgb = _mix(bg_rgb, ink_rgb, 0.14)
        for gx in range(36, VIDEO_W, 48):
            for gy in range(36, VIDEO_H, 48):
                draw.ellipse((gx - 1, gy - 1, gx + 1, gy + 1), fill=dot_rgb)
        stage_x0, stage_y0, stage_x1, stage_y1 = 72, 196, VIDEO_W - 72, 1344
        card_fill = (255, 255, 255) if scene.visual_type == "map" else surface_rgb
        shadow_offset = 14
        shadow_col = accent_rgb if is_dark else border_rgb
        draw.rounded_rectangle(
            (stage_x0 + shadow_offset, stage_y0 + shadow_offset, stage_x1 + shadow_offset, stage_y1 + shadow_offset),
            radius=32,
            fill=shadow_col,
        )
        draw.rounded_rectangle(
            (stage_x0, stage_y0, stage_x1, stage_y1),
            radius=32,
            fill=card_fill,
            outline=border_rgb,
            width=5,
        )
        return img, (stage_x0, stage_y0, stage_x1, stage_y1)

    if fmt == "split_poster":
        # Asymmetric editorial color-blocked poster — bold top accent ribbon + side bar, open frameless canvas
        band_col = _mix(bg_rgb, accent_rgb, 0.14 if is_dark else 0.16)
        draw.rectangle((0, 0, VIDEO_W, 420), fill=band_col)
        draw.rectangle((0, 0, 26, VIDEO_H), fill=accent_rgb)
        draw.line((56, 420, VIDEO_W - 56, 420), fill=_mix(bg_rgb, accent_rgb, 0.45), width=3)
        # Subtle lower panel tint
        draw.rectangle((26, 1390, VIDEO_W, VIDEO_H), fill=_mix(bg_rgb, surface_rgb, 0.55))
        stage_x0, stage_y0, stage_x1, stage_y1 = 56, 156, VIDEO_W - 56, 1364
        if scene.visual_type == "map":
            draw.rounded_rectangle((stage_x0, stage_y0, stage_x1, stage_y1), radius=24, fill=(255, 255, 255))
        return img, (stage_x0, stage_y0, stage_x1, stage_y1)

    if fmt == "kinetic_type":
        # Bold magazine editorial canvas with giant subtle watermarked headline motif + precision corner ticks
        wm_col = _mix(bg_rgb, ink_rgb, 0.065 if is_dark else 0.055)
        wm_font = _load_font(168, bold=True)
        hl_words = (scene.headline or "").upper().split()[:3]
        for wi, w in enumerate(hl_words):
            draw.text((48, 120 + wi * 210), w, font=wm_font, fill=wm_col)
        # Editorial top & bottom accent rule
        draw.rectangle((64, 92, VIDEO_W - 64, 100), fill=accent_rgb)
        # Minimal architectural corner registration marks
        tk = _mix(bg_rgb, accent_rgb, 0.72)
        for cx, cy, sx, sy in [(64, 152, 1, 1), (VIDEO_W - 64, 152, -1, 1), (64, 1368, 1, -1), (VIDEO_W - 64, 1368, -1, -1)]:
            draw.line((cx, cy, cx + sx * 42, cy), fill=tk, width=5)
            draw.line((cx, cy, cx, cy + sy * 42), fill=tk, width=5)
        stage_x0, stage_y0, stage_x1, stage_y1 = 56, 156, VIDEO_W - 56, 1364
        if scene.visual_type == "map":
            draw.rounded_rectangle((stage_x0 + 14, stage_y0 + 14, stage_x1 - 14, stage_y1 - 14), radius=22, fill=(255, 255, 255))
        return img, (stage_x0, stage_y0, stage_x1, stage_y1)

    if fmt == "spotlight_stage":
        # Soft radial brand spotlight halo floating directly on seamless canvas
        halo = Image.new("RGBA", (VIDEO_W, VIDEO_H), (0, 0, 0, 0))
        hdraw = ImageDraw.Draw(halo)
        cx, cy = VIDEO_W // 2, 760
        ar, ag, ab = accent_rgb
        for r, alpha in [(520, 26), (400, 38), (290, 52), (185, 62)]:
            hdraw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(ar, ag, ab, alpha))
        halo = halo.filter(ImageFilter.GaussianBlur(radius=64))
        img = Image.alpha_composite(img.convert("RGBA"), halo).convert("RGB")
        draw = ImageDraw.Draw(img)
        # Subtle orbital ring
        ring_col = _mix(bg_rgb, accent_rgb, 0.25)
        draw.ellipse((cx - 430, cy - 430, cx + 430, cy + 430), outline=ring_col, width=2)
        stage_x0, stage_y0, stage_x1, stage_y1 = 44, 146, VIDEO_W - 44, 1374
        if scene.visual_type == "map":
            draw.rounded_rectangle((stage_x0 + 20, stage_y0 + 20, stage_x1 - 20, stage_y1 - 20), radius=28, fill=(255, 255, 255))
        return img, (stage_x0, stage_y0, stage_x1, stage_y1)

    # Default: `full_bleed` — clean modern borderless full-canvas stage with subtle accent ambient glow
    glow = Image.new("RGBA", (VIDEO_W, VIDEO_H), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    ar, ag, ab = accent_rgb
    gdraw.ellipse((-220, -180, 680, 720), fill=(ar, ag, ab, 38 if is_dark else 26))
    gdraw.ellipse((VIDEO_W - 620, VIDEO_H - 760, VIDEO_W + 240, VIDEO_H + 120), fill=(ar, ag, ab, 32 if is_dark else 22))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=90))
    img = Image.alpha_composite(img.convert("RGBA"), glow).convert("RGB")
    draw = ImageDraw.Draw(img)
    grid_col = _mix(bg_rgb, ink_rgb, 0.06)
    for gx in range(0, VIDEO_W, 90):
        draw.line((gx, 0, gx, VIDEO_H), fill=grid_col, width=1)
    for gy in range(0, VIDEO_H, 90):
        draw.line((0, gy, VIDEO_W, gy), fill=grid_col, width=1)
    stage_x0, stage_y0, stage_x1, stage_y1 = 36, 134, VIDEO_W - 36, 1384
    if scene.visual_type == "map":
        draw.rounded_rectangle((stage_x0 + 24, stage_y0 + 24, stage_x1 - 24, stage_y1 - 24), radius=26, fill=(255, 255, 255))
    return img, (stage_x0, stage_y0, stage_x1, stage_y1)


def _load_logo_rgba(logo_url: str | None, logo_svg: str | None = None, max_dim: int = 240) -> Image.Image | None:
    """Fetch or rasterize a brand logo into a crisp RGBA Pillow image (supports PNG/JPG/WebP/SVG URLs & inline SVG)."""
    import base64
    import urllib.request

    def _from_svg(svg_str: str) -> Image.Image | None:
        try:
            png_bytes = resvg_py.svg_to_bytes(svg_string=svg_str, width=max_dim * 2)
            im = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
            return _fit_image(im, max_dim, max_dim)
        except Exception:
            return None

    if logo_url:
        try:
            if logo_url.startswith("data:image/svg+xml"):
                if ";base64," in logo_url:
                    raw = base64.b64decode(logo_url.split(";base64,", 1)[1]).decode("utf-8", errors="ignore")
                    im = _from_svg(raw)
                    if im:
                        return im
            elif logo_url.startswith("data:image/"):
                if ";base64," in logo_url:
                    raw = base64.b64decode(logo_url.split(";base64,", 1)[1])
                    return _fit_image(Image.open(io.BytesIO(raw)).convert("RGBA"), max_dim, max_dim)
            elif logo_url.startswith(("http://", "https://")):
                req = urllib.request.Request(logo_url, headers={"User-Agent": "Fab16BrandStudio/1.0"})
                with urllib.request.urlopen(req, timeout=6) as resp:
                    ctype = (resp.headers.get("Content-Type") or "").lower()
                    raw = resp.read()
                if "svg" in ctype or logo_url.lower().split("?")[0].endswith(".svg") or raw.lstrip().startswith(b"<svg"):
                    im = _from_svg(raw.decode("utf-8", errors="ignore"))
                    if im:
                        return im
                else:
                    return _fit_image(Image.open(io.BytesIO(raw)).convert("RGBA"), max_dim, max_dim)
        except Exception:
            pass

    if logo_svg and "<svg" in logo_svg:
        return _from_svg(logo_svg)
    return None


def _pick_logo_pedestal_bg(
    logo_img: Image.Image | None,
    accent_rgb: tuple[int, int, int],
    surface_rgb: tuple[int, int, int],
) -> tuple[int, int, int]:
    """Choose a crisp high-contrast pedestal backing for any brand logo (white SVG cutouts OR dark logos)."""
    if logo_img is None:
        return accent_rgb if _is_dark_rgb(accent_rgb) else (21, 25, 36)
    arr = np.array(logo_img.convert("RGBA"))
    opaque = arr[:, :, 3] > 40
    if not np.any(opaque):
        return accent_rgb if _is_dark_rgb(accent_rgb) else (21, 25, 36)
    lum = (
        0.299 * arr[opaque, 0].astype(np.float32)
        + 0.587 * arr[opaque, 1].astype(np.float32)
        + 0.114 * arr[opaque, 2].astype(np.float32)
    )
    if float(np.mean(lum)) > 165.0:
        # Light / white logo (e.g. Allez-Hopp, Almedia): rich brand accent or deep obsidian backing
        return accent_rgb if _is_dark_rgb(accent_rgb) else (21, 25, 36)
    # Dark / vibrant opaque logo: crisp pure white backing
    return (255, 255, 255)


def _render_brand_outro_frame(
    reel: ReelProject,
    theme: dict[str, str],
    local_t: float,
    outro_dur: float,
    logo_img: Image.Image | None,
) -> Image.Image:
    """Render a clean, high-craft animated Brand Promo Outro cut (logo + brand name + tagline + CTA pill)."""
    bg_rgb = _hex_to_rgb(theme["bg"])
    ink_rgb = _hex_to_rgb(theme["ink"])
    muted_rgb = _hex_to_rgb(theme["muted"])
    accent_rgb = _hex_to_rgb(theme["accent"])
    accent_ink_rgb = _hex_to_rgb(theme["accent_ink"])
    surface_rgb = _hex_to_rgb(theme["surface"])
    is_dark = _is_dark_rgb(bg_rgb)

    img = Image.new("RGB", (VIDEO_W, VIDEO_H), bg_rgb)
    # Soft centered accent aura
    aura = Image.new("RGBA", (VIDEO_W, VIDEO_H), (0, 0, 0, 0))
    ad = ImageDraw.Draw(aura)
    ar, ag, ab = accent_rgb
    ad.ellipse((140, 420, VIDEO_W - 140, 1420), fill=(ar, ag, ab, 54 if is_dark else 38))
    aura = aura.filter(ImageFilter.GaussianBlur(radius=96))
    img = Image.alpha_composite(img.convert("RGBA"), aura).convert("RGB")
    draw = ImageDraw.Draw(img)

    enter = _ease_out_cubic(min(1.0, max(0.0, local_t) / 0.55))
    cta_enter = _ease_out_cubic(min(1.0, max(0.0, local_t - 0.25) / 0.55))
    shift_y = int(round((1.0 - enter) * 44))

    brand_name = (reel.brand_name or reel.title or "VectorReel").strip()
    tagline = (reel.brand_tagline or "").strip()
    cta_text = (reel.outro_cta or f"Discover {brand_name}").strip()

    cx = VIDEO_W // 2
    logo_cy = 670 + shift_y

    # Smart high-contrast logo pedestal badge so BOTH white SVG cutouts AND dark logos pop crisply!
    badge_r = 128
    badge_bg = _pick_logo_pedestal_bg(logo_img, accent_rgb, surface_rgb)
    draw.rounded_rectangle(
        (cx - badge_r, logo_cy - badge_r, cx + badge_r, logo_cy + badge_r),
        radius=54,
        fill=badge_bg,
        outline=accent_rgb,
        width=5,
    )
    if logo_img is not None:
        fitted = _fit_image(logo_img, 180, 180)
        img.paste(fitted, (cx - fitted.width // 2, logo_cy - fitted.height // 2), fitted)
    else:
        mono_font = _load_font(104, bold=True)
        initials = "".join(w[0] for w in brand_name.split()[:2]).upper() or "B"
        mb = draw.textbbox((0, 0), initials, font=mono_font)
        draw.text(
            (cx - (mb[2] - mb[0]) // 2, logo_cy - (mb[3] - mb[1]) // 2 - 10),
            initials,
            font=mono_font,
            fill=(255, 255, 255) if _is_dark_rgb(badge_bg) else accent_rgb,
        )

    # Brand Name
    name_font = _load_font(78, bold=True)
    name_lines = _wrap_text(draw, brand_name, name_font, VIDEO_W - 140)[:2]
    ny = logo_cy + badge_r + 64
    for line in name_lines:
        bb = draw.textbbox((0, 0), line, font=name_font)
        draw.text((cx - (bb[2] - bb[0]) // 2, ny), line, font=name_font, fill=ink_rgb)
        ny += (bb[3] - bb[1]) + 18

    # Optional Brand Tagline
    if tagline:
        tag_font = _load_font(38, bold=False)
        tlines = _wrap_text(draw, tagline, tag_font, VIDEO_W - 180)[:2]
        ny += 10
        for tl in tlines:
            bb = draw.textbbox((0, 0), tl, font=tag_font)
            draw.text((cx - (bb[2] - bb[0]) // 2, ny), tl, font=tag_font, fill=muted_rgb)
            ny += (bb[3] - bb[1]) + 14

    # High-contrast animated CTA pill
    if cta_enter > 0.02:
        cta_font = _load_font(44, bold=True)
        cta_label = cta_text[:44]
        cbb = draw.textbbox((0, 0), cta_label, font=cta_font)
        cw = min(VIDEO_W - 120, (cbb[2] - cbb[0]) + 96)
        ch = 104
        cy_pill = max(ny + 56, 1140) + int(round((1.0 - cta_enter) * 32))
        pulse = 1.0 + 0.015 * math.sin(local_t * 4.5)
        pw = int(round(cw * pulse))
        ph = int(round(ch * pulse))
        draw.rounded_rectangle(
            (cx - pw // 2, cy_pill, cx + pw // 2, cy_pill + ph),
            radius=52,
            fill=accent_rgb,
        )
        draw.text(
            (cx - (cbb[2] - cbb[0]) // 2, cy_pill + (ph - (cbb[3] - cbb[1])) // 2 - 4),
            cta_label,
            font=cta_font,
            fill=accent_ink_rgb,
        )

    return img


def _clean_caption_timings(timings: list) -> list[tuple[str, float, float]]:
    """Split em-dash-joined words and strip stray standalone dashes so captions stay razor-clean."""
    cleaned: list[tuple[str, float, float]] = []
    for wt in timings:
        raw = (wt.word or "").strip()
        if not raw:
            continue
        # Split tokens fused by em-dash/en-dash (e.g. "Columbia—splashing" -> "Columbia", "splashing")
        pieces = [p.strip("—–- ") for p in re.split(r"[—–]+", raw) if p.strip("—–- ")]
        if not pieces:
            continue
        dt = max(0.05, (wt.end_s - wt.start_s) / len(pieces))
        for k, piece in enumerate(pieces):
            cleaned.append((piece, wt.start_s + k * dt, wt.start_s + (k + 1) * dt))
    return cleaned


def _draw_captions(
    frame: Image.Image,
    scene: Scene,
    local_t: float,
    theme: dict[str, str],
) -> None:
    timings = _clean_caption_timings(scene.word_timings)
    if not timings:
        return

    active_idx = 0
    for i, (_w, st_s, _en_s) in enumerate(timings):
        if local_t >= st_s:
            active_idx = i
        else:
            break

    chunk_size = 4
    chunk_start = (active_idx // chunk_size) * chunk_size
    chunk = timings[chunk_start : chunk_start + chunk_size]
    if not chunk:
        return

    draw = ImageDraw.Draw(frame)
    font = _load_font(54, bold=True)
    cap_bg = _hex_to_rgb(theme["caption_bg"])
    cap_ink = _hex_to_rgb(theme["caption_ink"])
    cap_hi = _hex_to_rgb(theme["caption_highlight"])
    accent_ink = _hex_to_rgb(theme["accent_ink"])

    space_w, pad_x = 18, 18
    word_boxes = []
    total_w = 0
    for j, (word_str, _st_s, _en_s) in enumerate(chunk):
        txt = word_str.upper()
        bb = draw.textbbox((0, 0), txt, font=font)
        w, h = bb[2] - bb[0], bb[3] - bb[1]
        word_boxes.append((chunk_start + j, txt, w, h))
        total_w += w + (pad_x * 2 if (chunk_start + j) == active_idx else 6)
        if j < len(chunk) - 1:
            total_w += space_w

    rows = [word_boxes]
    if total_w > 940 and len(word_boxes) > 2:
        mid = len(word_boxes) // 2
        rows = [word_boxes[:mid], word_boxes[mid:]]

    base_y = 1480 if len(rows) == 1 else 1435
    for r_idx, row in enumerate(rows):
        row_w = (
            sum(wb[2] + (pad_x * 2 if wb[0] == active_idx else 10) for wb in row)
            + space_w * (len(row) - 1)
        )
        x = (VIDEO_W - row_w) // 2
        y = base_y + r_idx * 94

        draw.rounded_rectangle(
            (x - 24, y - 16, x + row_w + 24, y + 76),
            radius=20,
            fill=cap_bg,
        )

        for idx, txt, w, _h in row:
            is_active = idx == active_idx
            if is_active:
                box_w = w + pad_x * 2
                draw.rounded_rectangle((x, y - 6, x + box_w, y + 66), radius=14, fill=cap_hi)
                draw.text((x + pad_x, y + 2), txt, font=font, fill=accent_ink)
                x += box_w + space_w
            else:
                draw.text((x + 5, y + 2), txt, font=font, fill=cap_ink)
                x += w + 10 + space_w


def _paste_clipped_rgba(
    frame: Image.Image,
    overlay: Image.Image,
    px: int,
    py: int,
    clip_box: tuple[int, int, int, int],
    opacity: float = 1.0,
) -> None:
    clip_x0, clip_y0, clip_x1, clip_y1 = clip_box
    src_x0 = max(0, clip_x0 - px)
    src_y0 = max(0, clip_y0 - py)
    src_x1 = min(overlay.width, clip_x1 - px)
    src_y1 = min(overlay.height, clip_y1 - py)
    if src_x1 <= src_x0 or src_y1 <= src_y0:
        return
    cropped = overlay.crop((src_x0, src_y0, src_x1, src_y1))
    if opacity < 0.99:
        arr = np.array(cropped)
        arr[:, :, 3] = (arr[:, :, 3].astype(np.float32) * max(0.0, min(1.0, opacity))).astype(np.uint8)
        cropped = Image.fromarray(arr, mode="RGBA")
    frame.paste(cropped, (px + src_x0, py + src_y0), cropped)


def _draw_effect_overlay(
    frame: Image.Image,
    effect: str,
    local_t: float,
    burst_env: float,
    clip_box: tuple[int, int, int, int],
    accent_rgb: tuple[int, int, int],
) -> None:
    if effect == "none":
        return
    cx0, cy0, cx1, cy1 = clip_box
    cw, ch = cx1 - cx0, cy1 - cy0
    ov = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    ar, ag, ab = accent_rgb

    if effect == "speed_lines":
        for i in range(5):
            y = int(ch * (0.14 + i * 0.18))
            speed = 460 + (i % 3) * 160
            length = 140 + (i % 2) * 90
            x = cw + 60 - int((local_t * speed + i * 240) % (cw + 280))
            od.line((x, y, x + length, y), fill=(ar, ag, ab, 92), width=7 if i % 2 == 0 else 4)

    elif effect == "ring_waves" and burst_env > 0.04:
        alpha = int(min(220, burst_env * 210))
        mid_y = ch // 2 - 20
        for ring in range(2):
            sp = ring * 34 + int((local_t * 110) % 26)
            w_ring = 9 - ring * 2
            a_ring = int(alpha * (1.0 - ring * 0.35))
            od.arc((95 - sp, mid_y - 160 - sp, 280 - sp, mid_y + 160 + sp), start=142, end=218, fill=(ar, ag, ab, a_ring), width=w_ring)
            od.arc((cw - 280 + sp, mid_y - 160 - sp, cw - 95 + sp, mid_y + 160 + sp), start=322, end=38, fill=(ar, ag, ab, a_ring), width=w_ring)

    elif effect in ("shock_rings", "spark_pulse"):
        mid_x, mid_y = cw // 2, ch // 2
        for k in range(2):
            ph = (local_t * 0.85 + k * 0.5) % 1.0
            rad = int(95 + ph * 340)
            a_ring = int((1.0 - ph) * 125)
            od.ellipse(
                (mid_x - rad, mid_y - rad, mid_x + rad, mid_y + rad),
                outline=(ar, ag, ab, a_ring),
                width=7 if effect == "shock_rings" else 5,
            )

    elif effect == "orbit_stars":
        pts = [(0.13, 0.14, 0.2), (0.86, 0.17, 1.1), (0.17, 0.82, 2.3), (0.84, 0.78, 0.7), (0.52, 0.10, 1.8), (0.90, 0.50, 2.8), (0.11, 0.52, 1.4)]
        for rx, ry, ph in pts:
            tw = int((0.25 + 0.65 * abs(math.sin(local_t * 2.1 + ph))) * 210)
            sx, sy = int(cw * rx), int(ch * ry)
            od.line((sx - 12, sy, sx + 12, sy), fill=(ar, ag, ab, tw), width=3)
            od.line((sx, sy - 12, sx, sy + 12), fill=(ar, ag, ab, tw), width=3)

    frame.paste(ov, (cx0, cy0), ov)


_PROMPT_STOPWORDS = {
    "a", "an", "the", "of", "in", "on", "at", "to", "for", "with", "and", "or",
    "from", "by", "as", "is", "are", "small", "large", "big", "modern", "vintage",
    "sleek", "classic", "bright", "dark", "clean", "isolated", "minimal", "icon",
    "red", "blue", "yellow", "green", "white", "black", "gold", "golden", "silver",
}


def _prompts_share_subject(a: str | None, b: str | None) -> bool:
    if not a or not b:
        return False
    wa = {w for w in re.findall(r"[a-z0-9]{3,}", a.lower()) if w not in _PROMPT_STOPWORDS}
    wb = {w for w in re.findall(r"[a-z0-9]{3,}", b.lower()) if w not in _PROMPT_STOPWORDS}
    return bool(wa and wb and (wa & wb))


def _render_single_scene_frame(
    scene: Scene,
    local_t: float,
    scene_dur: float,
    backdrop: Image.Image,
    stage_box: tuple[int, int, int, int],
    stage_imgs: list[Image.Image],
    photo_img: Image.Image | None,
    secondary_img: Image.Image | None,
    theme: dict[str, str],
    font_stat: ImageFont.ImageFont,
) -> Image.Image:
    sx0, sy0, sx1, sy1 = stage_box
    stage_cx = (sx0 + sx1) // 2
    stage_cy = (sy0 + sy1) // 2
    clip_box = (sx0 + 18, sy0 + 18, sx1 - 18, sy1 - 18)
    clip_x0, clip_y0, clip_x1, clip_y1 = clip_box
    accent_rgb = _hex_to_rgb(theme["accent"])
    accent_ink_rgb = _hex_to_rgb(theme["accent_ink"])
    border_rgb = _hex_to_rgb(theme["border"])

    p = max(0.0, min(1.0, local_t / max(scene_dur, 0.5)))
    enter_p = _ease_out_cubic(min(1.0, max(0.0, local_t) / 0.5))
    frame = backdrop.copy()

    # Progressive SVG component-assembly over first 40%
    if len(stage_imgs) > 1 and p < 0.42:
        stage_f = (p / 0.42) * (len(stage_imgs) - 1)
        i0 = min(len(stage_imgs) - 1, int(math.floor(stage_f)))
        i1 = min(len(stage_imgs) - 1, i0 + 1)
        frac = stage_f - i0
        art = Image.blend(stage_imgs[i0], stage_imgs[i1], frac) if i0 != i1 else stage_imgs[i0]
    else:
        art = stage_imgs[-1]

    # Subject-aware kinetic choreography (identical physics to AnimatedVectorStage!)
    action = scene.motion_action or "gentle_breathe"
    amp = 0.55 if scene.motion_intensity == "subtle" else (1.4 if scene.motion_intensity == "energetic" else 1.0)
    rot_deg = 0.0
    burst_env = 0.0

    if scene.visual_type == "map":
        scale = 1.02 + 0.14 * _ease_in_out_cubic(p)
        dx = int(round((p - 0.5) * -36))
        dy = int(round((p - 0.5) * -20))
    elif action == "drive_glide":
        scale = 0.99 + 0.055 * _ease_out_cubic(p)
        dx = int(round((_ease_in_out_cubic(p) - 0.5) * 115 * amp))
        dy = int(round(math.sin(local_t * 9.5) * 5.5 * amp))
        rot_deg = math.sin(p * math.pi) * 1.4 * amp
        burst_env = 0.85
    elif action == "ring_vibrate":
        cycle = local_t % 2.1
        burst_env = math.sin((cycle / 0.78) * math.pi) if cycle < 0.78 else 0.0
        scale = 0.985 + 0.045 * _ease_out_cubic(p) + burst_env * 0.025 * amp
        dx = int(round(burst_env * math.sin(local_t * 56.0) * 11.5 * amp))
        dy = int(round(burst_env * (math.cos(local_t * 50.0) * 5.0 - 6.5) * amp))
        rot_deg = burst_env * math.sin(local_t * 52.0) * 3.8 * amp
    elif action == "float_bob":
        scale = 0.985 + 0.055 * _ease_out_cubic(p)
        dx = int(round(math.cos(local_t * 1.15) * 15.0 * amp))
        dy = int(round(math.sin(local_t * 1.9) * 28.0 * amp))
        rot_deg = math.sin(local_t * 1.3) * 2.4 * amp
        burst_env = 0.6
    elif action == "pulse_beat":
        beat = max(0.0, math.sin(local_t * 4.2)) ** 3
        scale = 0.98 + 0.045 * _ease_out_cubic(p) + beat * 0.055 * amp
        dx = 0
        dy = int(round(math.sin(local_t * 1.6) * 7.0 * amp))
        burst_env = beat
    elif action == "tilt_swing":
        scale = 0.985 + 0.05 * _ease_out_cubic(p)
        dx = int(round(math.sin(local_t * 2.4) * 9.5 * amp))
        dy = int(round(math.cos(local_t * 2.4) * 10.5 * amp))
        rot_deg = math.sin(local_t * 2.4) * 5.2 * amp
        burst_env = 0.5
    elif action == "launch_rise":
        thrust_env = max(0.0, min(1.0, 1.0 - p * 1.1))
        scale = 0.95 + 0.10 * _ease_out_cubic(p)
        dx = int(round(thrust_env * math.sin(local_t * 46.0) * 5.0 * amp))
        dy = int(round((0.5 - _ease_out_cubic(p)) * 105 * amp))
        burst_env = thrust_env
    elif scene.animation == "pop_in":
        scale = (0.88 + 0.14 * enter_p) if local_t < 0.5 else (1.0 + 0.06 * p)
        dx, dy = 0, int(round(math.sin(p * math.pi * 2) * 8))
    else:
        scale = 0.97 + 0.09 * p
        dx = int(round(math.sin(p * math.pi) * 10))
        dy = int(round((1.0 - enter_p) * 20 + math.sin(p * math.pi * 2) * 6))

    # Draw subject-aware vector FX layer behind objects
    if scene.visual_type != "map" and scene.effect_overlay and scene.effect_overlay != "none":
        _draw_effect_overlay(frame, scene.effect_overlay, local_t, burst_env, clip_box, accent_rgb)

    # Never render overlapping foreground_backdrop ghosts or near-identical duplicate props!
    allow_secondary = (
        secondary_img is not None
        and scene.visual_type == "drawing"
        and scene.composition in ("duet_versus", "orbit_companion")
        and not _prompts_share_subject(scene.espresso_prompt, scene.secondary_espresso_prompt)
    )
    composition = scene.composition if allow_secondary else "solo"
    sec_enter = _ease_out_cubic(max(0.0, min(1.0, (local_t - 0.28) / 0.55)))

    # Size & position primary hero in cleanly separated zones (zero overlap between primary & secondary!)
    comp_scale = 0.62 if composition == "duet_versus" else (0.74 if composition == "orbit_companion" else 1.0)
    nw = max(1, int(round(art.width * scale * comp_scale)))
    nh = max(1, int(round(art.height * scale * comp_scale)))
    scaled = art.resize((nw, nh), Image.Resampling.BILINEAR)
    if abs(rot_deg) > 0.15:
        scaled = scaled.rotate(-rot_deg, resample=Image.Resampling.BICUBIC, expand=True)

    off_cx = -175 if composition == "duet_versus" else (-85 if composition == "orbit_companion" else 0)
    off_cy = -210 if composition == "duet_versus" else (115 if composition == "orbit_companion" else 0)
    # Keep wide gliding vehicles (F1 cars, bullet trains) inside safe stage margins so noses never clip!
    if action == "drive_glide" and composition == "solo":
        max_safe_dx = max(24, ((clip_x1 - clip_x0) - scaled.width) // 2 + 24)
        dx = max(-max_safe_dx, min(max_safe_dx, dx))
    px = stage_cx + off_cx - (scaled.width // 2) + dx
    py = stage_cy + off_cy - (scaled.height // 2) + dy
    _paste_clipped_rgba(frame, scaled, px, py, clip_box)

    # 2. Cleanly separated secondary prop (bottom-right for duet_versus, top-right for orbit_companion)
    if allow_secondary and secondary_img is not None and sec_enter > 0.01:
        sec_scale = (0.56 if composition == "duet_versus" else 0.38) * (0.86 + 0.14 * sec_enter)
        sw = max(1, int(round(secondary_img.width * sec_scale)))
        sh = max(1, int(round(secondary_img.height * sec_scale)))
        sec_r = secondary_img.resize((sw, sh), Image.Resampling.BILINEAR)
        s_rot = math.sin(local_t * 1.5 + 0.8) * 2.2
        if abs(s_rot) > 0.15:
            sec_r = sec_r.rotate(-s_rot, resample=Image.Resampling.BICUBIC, expand=True)
        sec_bob_y = int(round(math.sin(local_t * 2.1 + 1.4) * 10 + (1.0 - sec_enter) * 32))
        if composition == "duet_versus":
            spx = stage_cx + 175 - sec_r.width // 2 - int(dx * 0.2)
            spy = stage_cy + 215 - sec_r.height // 2 + sec_bob_y
        else:
            spx = sx1 - 44 - sec_r.width - int(dx * 0.2)
            spy = sy0 + 48 + sec_bob_y
        _paste_clipped_rgba(frame, sec_r, spx, spy, clip_box, opacity=sec_enter)

    if scene.visual_type == "map" and scene.map_markers:
        mdraw = ImageDraw.Draw(frame)
        pts = []
        for m_idx, mk in enumerate(scene.map_markers[:5]):
            mx = px + int((mk.x_pct / 100.0) * nw)
            my = py + int((mk.y_pct / 100.0) * nh)
            if clip_x0 < mx < clip_x1 and clip_y0 < my < clip_y1:
                pts.append((mx, my))
        # Animated dashed flight/route arcs connecting map markers!
        for k in range(len(pts) - 1):
            x1, y1 = pts[k]
            x2, y2 = pts[k + 1]
            cx = (x1 + x2) * 0.5
            cy = (y1 + y2) * 0.5 - max(30, abs(x2 - x1) * 0.22)
            arc_p = max(0.0, min(1.0, (p - k * 0.14) / 0.35))
            steps = int(28 * arc_p)
            for s_i in range(0, steps, 2):
                u0 = s_i / 28.0
                u1 = min(1.0, (s_i + 1) / 28.0)
                ax0 = int((1 - u0) ** 2 * x1 + 2 * (1 - u0) * u0 * cx + u0 ** 2 * x2)
                ay0 = int((1 - u0) ** 2 * y1 + 2 * (1 - u0) * u0 * cy + u0 ** 2 * y2)
                ax1 = int((1 - u1) ** 2 * x1 + 2 * (1 - u1) * u1 * cx + u1 ** 2 * x2)
                ay1 = int((1 - u1) ** 2 * y1 + 2 * (1 - u1) * u1 * cy + u1 ** 2 * y2)
                mdraw.line((ax0, ay0, ax1, ay1), fill=accent_rgb, width=5)
        for m_idx, (mx, my) in enumerate(pts):
            pulse = (max(0.0, local_t) * 1.4 + m_idx * 0.25) % 1.0
            r = int(10 + pulse * 36)
            mdraw.ellipse((mx - r, my - r, mx + r, my + r), outline=accent_rgb, width=4)
            mdraw.ellipse((mx - 7, my - 7, mx + 7, my + 7), fill=accent_rgb, outline=border_rgb, width=2)

    if scene.stat_callout and local_t >= 0.12:
        stat_p = _ease_out_cubic(min(1.0, (local_t - 0.12) / 0.35))
        stat_draw = ImageDraw.Draw(frame)
        st = scene.stat_callout.strip()
        sbb = stat_draw.textbbox((0, 0), st, font=font_stat)
        sw = (sbb[2] - sbb[0]) + 46
        sh = 76
        bx1 = sx1 - 24
        bx0 = bx1 - sw
        by0 = sy0 - 34 + int((1.0 - stat_p) * 24)
        stat_draw.rounded_rectangle(
            (bx0, by0, bx1, by0 + sh), radius=18, fill=accent_rgb, outline=border_rgb, width=4
        )
        stat_draw.text((bx0 + 23, by0 + 13), st, font=font_stat, fill=accent_ink_rgb)

    _draw_captions(frame, scene, max(0.0, local_t), theme)
    return frame


def _blend_slide_transition(
    out_frame: Image.Image,
    in_frame: Image.Image,
    alpha: float,
    bg_rgb: tuple[int, int, int],
    accent_rgb: tuple[int, int, int],
    kind: str = "morph_lift",
) -> Image.Image:
    """Connected motion transitions matching the live player: zoom_through, pan_left, wipe_reveal, morph_lift."""
    e = _ease_in_out_cubic(alpha)

    if kind == "pan_left":
        # Shared horizontal continuous canvas pan
        canvas = Image.new("RGB", (VIDEO_W, VIDEO_H), bg_rgb)
        ox = int(round(-VIDEO_W * e))
        ix = int(round(VIDEO_W * (1.0 - e)))
        canvas.paste(out_frame, (ox, 0))
        canvas.paste(in_frame, (ix, 0))
        return canvas

    if kind == "wipe_reveal":
        # Crisp editorial accent curtain sweep
        split = max(0, min(VIDEO_W, int(round(VIDEO_W * e))))
        comp = out_frame.copy()
        if split > 0:
            comp.paste(in_frame.crop((0, 0, split, VIDEO_H)), (0, 0))
        if 8 < split < VIDEO_W - 8:
            draw = ImageDraw.Draw(comp)
            draw.rectangle((split - 7, 0, split + 7, VIDEO_H), fill=accent_rgb)
        return comp

    if kind == "zoom_through":
        # Outgoing zooms forward past camera while incoming scales smoothly into focus
        out_sc = 1.0 + 0.24 * e
        ow, oh = int(VIDEO_W * out_sc), int(VIDEO_H * out_sc)
        out_z = out_frame.resize((ow, oh), Image.Resampling.BILINEAR)
        ox0, oy0 = (ow - VIDEO_W) // 2, (oh - VIDEO_H) // 2
        out_crop = out_z.crop((ox0, oy0, ox0 + VIDEO_W, oy0 + VIDEO_H))

        in_sc = 0.86 + 0.14 * e
        iw, ih = int(VIDEO_W * in_sc), int(VIDEO_H * in_sc)
        in_z = in_frame.resize((iw, ih), Image.Resampling.BILINEAR)
        in_canvas = Image.new("RGB", (VIDEO_W, VIDEO_H), bg_rgb)
        in_canvas.paste(in_z, ((VIDEO_W - iw) // 2, (VIDEO_H - ih) // 2))
        return Image.blend(out_crop, in_canvas, e)

    # Default morph_lift / cross_glide: gentle overlapping vertical lift + dissolve
    shift = 36
    out_canvas = Image.new("RGB", (VIDEO_W, VIDEO_H), bg_rgb)
    out_canvas.paste(out_frame, (0, int(round(-shift * e))))
    in_canvas = Image.new("RGB", (VIDEO_W, VIDEO_H), bg_rgb)
    in_canvas.paste(in_frame, (0, int(round(shift * (1.0 - e)))))
    return Image.blend(out_canvas, in_canvas, e)


def _render_mp4_sync(reel: ReelProject, reel_dir: Path) -> Path:
    theme = resolve_reel_theme(reel)
    accent_rgb = _hex_to_rgb(theme["accent"])
    border_rgb = _hex_to_rgb(theme["border"])
    bg_rgb = _hex_to_rgb(theme["bg"])
    visual_format = reel.visual_format or "full_bleed"

    ready_scenes = [s for s in reel.scenes if s.svg_url and s.audio_url]
    if not ready_scenes:
        raise RuntimeError("No ready scenes to render")

    # Ensure master seamless audio exists and scene start_s/end_s are synced!
    master_wav = reel_dir / "reel_audio.wav"
    if not master_wav.exists() or ready_scenes[-1].end_s <= 0:
        build_master_audio_sync(reel, reel_dir)

    content_dur = max(1.0, ready_scenes[-1].end_s)
    outro_dur = float(reel.outro_duration_s or 2.6) if reel.outro_enabled else 0.0
    total_dur = content_dur + outro_dur
    total_frames = max(30, int(round(total_dur * FPS)))

    outro_logo_img: Image.Image | None = None
    if outro_dur > 0:
        brand_logo_svg = None
        if reel.brand_id and not reel.brand_logo_url:
            try:
                from app.fab16.storage import load_brand

                br = load_brand(reel.brand_id)
                if br:
                    brand_logo_svg = br.tokens.logo_svg
            except Exception:
                pass
        outro_logo_img = _load_logo_rgba(reel.brand_logo_url, brand_logo_svg, max_dim=220)

    # Pre-prepare clean per-scene raster layers (no overlapping ghosted previous-scene images!)
    prepared = []
    for s_idx, scene in enumerate(ready_scenes):
        backdrop, stage_box = _build_scene_backdrop(theme, scene, len(ready_scenes), visual_format=visual_format)
        sx0, sy0, sx1, sy1 = stage_box
        stage_w, stage_h = sx1 - sx0 - 64, sy1 - sy0 - 64

        svg_path = reel_dir / f"scene_{scene.index}.svg"
        svg_text = svg_path.read_text(encoding="utf-8")
        photo_path = reel_dir / f"scene_{scene.index}_photo.png"
        raster_path = reel_dir / f"scene_{scene.index}_raster.png"
        has_photo = photo_path.exists()

        if scene.visual_type == "map":
            # Always use the exact cleanly-cropped crisp white map raster so marker coordinates align 1:1!
            if not raster_path.exists():
                scene.map_markers = rasterize_map_png_sync(svg_text, raster_path, width=1400)
            map_img = Image.open(raster_path).convert("RGBA")
            final_img = _fit_image(map_img, stage_w, stage_h)
            stage_imgs = [final_img]
        elif has_photo:
            raw_png = resvg_py.svg_to_bytes(svg_string=svg_text, width=960)
            final_img = _fit_image(Image.open(io.BytesIO(raw_png)).convert("RGBA"), stage_w, stage_h)
            stage_imgs = [final_img]
        else:
            is_dark_theme = _is_dark_rgb(_hex_to_rgb(theme["bg"]))
            invert_ink = is_dark_theme and scene.visual_type in ("chart", "diagram")
            themed_svg = _theme_verticalized_svg(svg_text, theme)
            final_raw, crop_box = _rasterize_svg_str(
                themed_svg, target_box=960, crop_box=None, strip_white=True
            )
            if invert_ink:
                final_raw = _invert_dark_ink_for_dark_theme(final_raw)
            final_img = _fit_image(final_raw, stage_w, stage_h)
            svg_stages = _build_progressive_svg_stages(themed_svg, num_stages=5)
            if len(svg_stages) > 1:
                stage_imgs = []
                for st_svg in svg_stages[:-1]:
                    st_img, _ = _rasterize_svg_str(
                        st_svg, target_box=960, crop_box=crop_box, strip_white=True
                    )
                    if invert_ink:
                        st_img = _invert_dark_ink_for_dark_theme(st_img)
                    stage_imgs.append(_fit_image(st_img, stage_w, stage_h))
                stage_imgs.append(final_img)
            else:
                stage_imgs = [final_img]

        photo_img: Image.Image | None = None
        if has_photo:
            photo_img = Image.open(photo_path).convert("RGBA").resize(final_img.size, Image.Resampling.LANCZOS)

        secondary_img: Image.Image | None = None
        sec_svg_path = reel_dir / f"scene_{scene.index}_secondary.svg"
        if scene.composition != "solo" and not has_photo and sec_svg_path.exists():
            try:
                sec_raw, _ = _rasterize_svg_str(
                    sec_svg_path.read_text(encoding="utf-8"),
                    target_box=820,
                    crop_box=None,
                    strip_white=True,
                )
                secondary_img = _fit_image(sec_raw, stage_w, stage_h)
            except Exception:
                secondary_img = None

        prepared.append((scene, backdrop, stage_box, stage_imgs, photo_img, secondary_img))

    # Mix real background MP3 music underneath master voice if music_enabled!
    export_audio_wav = master_wav
    music_file = None
    if reel.music_enabled:
        track_id = reel.music_track or pick_appropriate_track(
            topic=reel.topic, mood=reel.mood, mode=reel.mode
        )
        music_file = music_path_for(track_id)

    if music_file is not None:
        mixed_wav = reel_dir / "reel_audio_with_music.wav"
        fade_out_st = max(0.3, total_dur - 1.4)
        subprocess.run(
            [
                "ffmpeg", "-y",
                "-i", str(master_wav),
                "-stream_loop", "-1", "-i", str(music_file),
                "-filter_complex", (
                    f"[0:a]apad=whole_dur={total_dur:.3f},atrim=0:{total_dur:.3f}[voicepad];"
                    f"[1:a]aresample=48000,aformat=channel_layouts=mono,atrim=0:{total_dur:.3f},"
                    f"afade=t=in:st=0:d=0.9,afade=t=out:st={fade_out_st:.3f}:d=1.4,volume=-18.5dB[bgm];"
                    "[voicepad][bgm]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:level=false[outa]"
                ),
                "-map", "[outa]", "-ar", "48000", "-ac", "1", str(mixed_wav),
            ],
            check=True,
            capture_output=True,
        )
        export_audio_wav = mixed_wav
    elif outro_dur > 0:
        padded_wav = reel_dir / "reel_audio_padded.wav"
        subprocess.run(
            [
                "ffmpeg", "-y",
                "-i", str(master_wav),
                "-af", f"apad=whole_dur={total_dur:.3f},atrim=0:{total_dur:.3f}",
                "-ar", "48000", "-ac", "1", str(padded_wav),
            ],
            check=True,
            capture_output=True,
        )
        export_audio_wav = padded_wav

    out_mp4 = reel_dir / "reel.mp4"
    ffmpeg_cmd = [
        "ffmpeg", "-y",
        "-f", "rawvideo", "-vcodec", "rawvideo",
        "-s", f"{VIDEO_W}x{VIDEO_H}", "-pix_fmt", "rgb24", "-r", str(FPS),
        "-i", "-", "-i", str(export_audio_wav),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
        str(out_mp4),
    ]

    proc = subprocess.Popen(
        ffmpeg_cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE
    )

    font_stat = _load_font(46, bold=True)
    half_trans = (TRANSITION_FRAMES / float(FPS)) / 2.0  # 0.20s on each side of cut!

    try:
        for gf in range(total_frames):
            t = gf / float(FPS)

            if outro_dur > 0 and t >= content_dur - half_trans:
                outro_local_t = max(0.0, t - content_dur)
                f_outro = _render_brand_outro_frame(reel, theme, outro_local_t, outro_dur, outro_logo_img)
                if t < content_dur + half_trans:
                    sc_last, bd_last, sb_last, si_last, pi_last, sec_last = prepared[-1]
                    last_dur = max(0.5, sc_last.end_s - sc_last.start_s)
                    alpha = (t - (content_dur - half_trans)) / (2.0 * half_trans)
                    f_last = _render_single_scene_frame(
                        sc_last, min(last_dur, t - sc_last.start_s), last_dur, bd_last, sb_last, si_last, pi_last, sec_last, theme, font_stat
                    )
                    frame = _blend_slide_transition(
                        f_last, f_outro, alpha, bg_rgb, accent_rgb, kind="morph_lift"
                    )
                else:
                    frame = f_outro
            else:
                # Determine active scene index on continuous timeline
                cur_idx = 0
                for idx, (sc, *_rest) in enumerate(prepared):
                    if t >= sc.start_s - half_trans:
                        cur_idx = idx
                sc_cur, bd_cur, sb_cur, si_cur, pi_cur, sec_cur = prepared[cur_idx]
                cur_dur = max(0.5, sc_cur.end_s - sc_cur.start_s)

                if cur_idx > 0 and abs(t - sc_cur.start_s) <= half_trans:
                    # Overlapping 0.40s smooth slide + crossfade dissolve!
                    sc_prev, bd_prev, sb_prev, si_prev, pi_prev, sec_prev = prepared[cur_idx - 1]
                    prev_dur = max(0.5, sc_prev.end_s - sc_prev.start_s)
                    alpha = (t - (sc_cur.start_s - half_trans)) / (2.0 * half_trans)
                    f_out = _render_single_scene_frame(
                        sc_prev, t - sc_prev.start_s, prev_dur, bd_prev, sb_prev, si_prev, pi_prev, sec_prev, theme, font_stat
                    )
                    f_in = _render_single_scene_frame(
                        sc_cur, max(0.0, t - sc_cur.start_s), cur_dur, bd_cur, sb_cur, si_cur, pi_cur, sec_cur, theme, font_stat
                    )
                    frame = _blend_slide_transition(
                        f_out,
                        f_in,
                        alpha,
                        bg_rgb,
                        accent_rgb,
                        kind=sc_prev.transition_to_next or "morph_lift",
                    )
                else:
                    frame = _render_single_scene_frame(
                        sc_cur, max(0.0, t - sc_cur.start_s), cur_dur, bd_cur, sb_cur, si_cur, pi_cur, sec_cur, theme, font_stat
                    )

            if proc.stdin is None:
                raise RuntimeError("ffmpeg stdin pipe unavailable")
            proc.stdin.write(frame.tobytes())
    finally:
        if proc.stdin:
            proc.stdin.close()

    stderr_out = proc.stderr.read().decode("utf-8", errors="replace") if proc.stderr else ""
    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"ffmpeg failed (code {ret}): {stderr_out[-600:]}")

    return out_mp4


async def render_reel_mp4(reel: ReelProject, reel_dir: Path) -> Path:
    return await asyncio.to_thread(_render_mp4_sync, reel, reel_dir)
