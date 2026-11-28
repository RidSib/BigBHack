from __future__ import annotations

import asyncio
import base64
import re
import struct
import subprocess
import tempfile
from pathlib import Path
import gradium

from app.config import settings
from app.models import MOOD_PRESETS, WordTiming

_VOICES_CACHE: list[dict] | None = None
_TTS_SEMAPHORE = asyncio.Semaphore(2)

# Characterful, natural-sounding curated Gradium voices (never robotic or over-the-top)
DEFAULT_VOICES = [
    {
        "uid": "2fVrabArxRdGtVgb",
        "name": "Marshall · Curious Natural",
        "language": "en",
        "description": "Conversational rise-and-fall with unforced expressiveness",
    },
    {
        "uid": "POBHtemksfWQbng0",
        "name": "Garrett · Cinematic Doc",
        "language": "en",
        "description": "Smooth low-pitched documentary authority with quiet magnetism",
    },
    {
        "uid": "m7fJRmVaJjG2TL1c",
        "name": "Thomas · British Wit",
        "language": "en",
        "description": "Warm British actor's versatility with sharp comedic timing",
    },
    {
        "uid": "ShNU5dzYbQnT1B5z",
        "name": "Nolan · Warm Podcast",
        "language": "en",
        "description": "Friendly American storyteller ideal for relaxed research explainers",
    },
    {
        "uid": "MZWrEHL2Fe_uc2Rv",
        "name": "James · Bold Keynote",
        "language": "en",
        "description": "Resonant, persuasive storyteller for product launches",
    },
    {
        "uid": "gqn4ytOULe-TQfjl",
        "name": "Saoirse · Warm Irish",
        "language": "en",
        "description": "Natural, expressive Irish English with lively cadence",
    },
    {
        "uid": "NbpkqMVS3CJeq2j8",
        "name": "Zoey · Playful Creator",
        "language": "en",
        "description": "Upbeat, lively voice great for fast trends & roasts",
    },
    {
        "uid": "_6Aslh2DxfmnRLmP",
        "name": "Russell · High-Energy",
        "language": "en",
        "description": "High-intensity motivational punch",
    },
    {
        "uid": "-uP9MuGtBqAvEyaQ",
        "name": "Mia · Crisp German",
        "language": "de",
        "description": "Clear, modern German narrator",
    },
    {
        "uid": "b35yykvVppLXyw_l",
        "name": "Elise · Crisp French",
        "language": "fr",
        "description": "Clear, expressive French narrator",
    },
]


def invalidate_voices_cache() -> None:
    global _VOICES_CACHE
    _VOICES_CACHE = None


async def list_voices(force_refresh: bool = False) -> list[dict]:
    global _VOICES_CACHE
    if _VOICES_CACHE is not None and not force_refresh:
        return _VOICES_CACHE

    if not settings.gradium_api_key:
        return DEFAULT_VOICES

    try:
        client = gradium.GradiumClient(api_key=settings.gradium_api_key)
        custom_raw = await gradium.voices.get(client, include_catalog=False)
        catalog_raw = await gradium.voices.get(client, include_catalog=True)

        cleaned: list[dict] = []
        seen: set[str] = set()

        if isinstance(custom_raw, list):
            for v in custom_raw:
                uid = v.get("uid") or v.get("id")
                if not uid or uid in seen:
                    continue
                seen.add(uid)
                cleaned.append({
                    "uid": uid,
                    "name": f"★ {v.get('name') or uid[:8]}",
                    "language": (v.get("language") or "en").lower(),
                    "description": (v.get("description") or "Custom voice")[:120],
                    "custom": True,
                })

        for dv in DEFAULT_VOICES:
            if dv["uid"] not in seen:
                cleaned.append({**dv, "custom": False})
                seen.add(dv["uid"])

        if isinstance(catalog_raw, list):
            for v in catalog_raw:
                uid = v.get("uid") or v.get("id")
                if not uid or uid in seen:
                    continue
                seen.add(uid)
                cleaned.append({
                    "uid": uid,
                    "name": v.get("name") or uid[:8],
                    "language": (v.get("language") or "en").lower(),
                    "description": (v.get("description") or "")[:120],
                    "custom": False,
                })
                if len(cleaned) >= 85:
                    break

        if cleaned:
            _VOICES_CACHE = cleaned
            return cleaned
    except Exception:
        pass

    return DEFAULT_VOICES


def _fix_streaming_wav_and_duration(wav_bytes: bytes) -> tuple[bytes, float]:
    buf = bytearray(wav_bytes)
    fmt_idx = buf.find(b"fmt ")
    data_idx = buf.find(b"data")
    if fmt_idx < 0 or data_idx < 0 or len(buf) < data_idx + 8:
        return bytes(buf), max(1.0, len(buf) / 96000.0)

    _audio_fmt, _channels, _sr, byte_rate, _block_align, _bps = struct.unpack_from(
        "<HHIIHH", buf, fmt_idx + 8
    )
    actual_data_bytes = len(buf) - (data_idx + 8)
    struct.pack_into("<I", buf, 4, len(buf) - 8)
    struct.pack_into("<I", buf, data_idx + 4, actual_data_bytes)
    duration_s = actual_data_bytes / float(byte_rate) if byte_rate > 0 else 4.0
    return bytes(buf), max(0.5, duration_s)


def _master_vocal_wav_sync(wav_bytes: bytes) -> bytes:
    """Warm, studio-grade podcast/broadcast vocal mastering (preserves exact timing)."""
    try:
        af = (
            "highpass=f=75,"
            "equalizer=f=145:t=q:w=1.2:g=2.4,"
            "equalizer=f=3000:t=q:w=1.4:g=2.2,"
            "acompressor=threshold=-18dB:ratio=2.8:attack=8:release=85:makeup=3.0,"
            "alimiter=limit=0.92:level=false"
        )
        proc = subprocess.run(
            [
                "ffmpeg", "-y", "-i", "pipe:0",
                "-af", af, "-ar", "48000", "-ac", "1", "-f", "wav", "pipe:1",
            ],
            input=wav_bytes,
            capture_output=True,
            check=True,
        )
        if proc.stdout and len(proc.stdout) > 100:
            fixed, _ = _fix_streaming_wav_and_duration(proc.stdout)
            return fixed
    except Exception:
        pass
    return wav_bytes


def _compute_word_timings(
    text: str,
    duration_s: float,
    segments: list | None = None,
) -> list[WordTiming]:
    timings: list[WordTiming] = []

    if segments:
        for seg in segments:
            seg_text = (getattr(seg, "text", "") or "").strip()
            if not seg_text:
                continue
            start_s = float(getattr(seg, "start_s", 0.0) or 0.0)
            stop_s = float(getattr(seg, "stop_s", duration_s) or duration_s)
            stop_s = max(stop_s, start_s + 0.1)
            words = seg_text.split()
            if not words:
                continue
            weights = [
                max(len(re.sub(r"[^A-Za-z0-9]", "", w)), 2) + (2 if w[-1:] in ".,!?;:" else 0)
                for w in words
            ]
            total_w = sum(weights)
            cursor = start_s
            span = stop_s - start_s
            for w, wt in zip(words, weights):
                w_dur = span * (wt / total_w)
                timings.append(
                    WordTiming(word=w, start_s=round(cursor, 3), end_s=round(cursor + w_dur, 3))
                )
                cursor += w_dur

    if timings:
        for t in timings:
            t.start_s = min(t.start_s, max(0.0, duration_s - 0.05))
            t.end_s = min(max(t.end_s, t.start_s + 0.05), duration_s)
        return timings

    words = text.strip().split()
    if not words:
        return []
    weights = [
        max(len(re.sub(r"[^A-Za-z0-9]", "", w)), 2) + (2 if w[-1:] in ".,!?;:" else 0)
        for w in words
    ]
    total_w = sum(weights)
    cursor = 0.0
    usable = max(duration_s - 0.12, 0.5)
    for w, wt in zip(words, weights):
        w_dur = usable * (wt / total_w)
        timings.append(WordTiming(word=w, start_s=round(cursor, 3), end_s=round(cursor + w_dur, 3)))
        cursor += w_dur
    return timings


async def synthesize_scene(
    text: str,
    voice_id: str | None = None,
    language: str = "en",
    voice_pace: float = -0.45,
    voice_energy: float = 0.88,
    mood: str = "curious",
    speed_offset: float = 0.0,
    energy_offset: float = 0.0,
) -> tuple[bytes, float, list[WordTiming]]:
    """Synthesize natural, characterful, studio-mastered scene narration via Gradium TTS."""
    mood_cfg = MOOD_PRESETS.get(mood, MOOD_PRESETS["curious"])
    vid = (voice_id or mood_cfg["default_voice_id"]).strip()

    # Balanced musicality: slightly looser cfg_coef (~1.72-1.85) + elevated temp (~0.88-1.02)
    # gives genuine vocal inflection & human character without going over-the-top.
    effective_padding = max(
        -2.2,
        min(1.6, (voice_pace * 0.65) + (mood_cfg["pace_bias"] * 0.55) + speed_offset),
    )
    effective_temp = max(
        0.65,
        min(1.12, (voice_energy * 0.6 + mood_cfg["base_temp"] * 0.4) + energy_offset),
    )
    effective_cfg = float(mood_cfg.get("cfg_coef", 1.80))

    json_cfg: dict = {
        "padding_bonus": round(effective_padding, 2),
        "temp": round(effective_temp, 2),
        "cfg_coef": round(effective_cfg, 2),
    }
    if language in ("en", "de", "fr", "es", "pt"):
        json_cfg["rewrite_rules"] = language

    last_err: Exception | None = None
    for attempt in range(3):
        async with _TTS_SEMAPHORE:
            try:
                client = gradium.GradiumClient(api_key=settings.gradium_api_key)
                setup: dict = {
                    "voice_id": vid,
                    "output_format": "wav",
                    "json_config": json_cfg,
                }
                try:
                    result = await client.tts(setup=setup, text=text)
                except Exception as inner_exc:
                    if "Concurrency" in str(inner_exc) or "1008" in str(inner_exc):
                        raise
                    fallback_cfg = {k: v for k, v in json_cfg.items() if k != "rewrite_rules"}
                    result = await client.tts(
                        setup={"voice_id": vid, "output_format": "wav", "json_config": fallback_cfg},
                        text=text,
                    )

                fixed_wav, duration_s = _fix_streaming_wav_and_duration(result.raw_data)
                mastered_wav = await asyncio.to_thread(_master_vocal_wav_sync, fixed_wav)
                word_timings = _compute_word_timings(text, duration_s, result.text_with_timestamps)
                return mastered_wav, round(duration_s, 3), word_timings
            except Exception as exc:
                last_err = exc
                if attempt < 2:
                    await asyncio.sleep(1.2 * (attempt + 1))
                else:
                    raise

    assert last_err is not None
    raise last_err


async def design_custom_voice(
    prompt: str,
    language: str = "en",
    preview_text: str = "Here is the part almost nobody notices—until you look closer.",
) -> dict:
    client = gradium.GradiumClient(api_key=settings.gradium_api_key)
    lang = language.split("-")[0].lower() if language else "en"
    gen_res = await gradium.voices.generate(
        client, prompt=prompt, language=lang, n_samples=1, wait=True, timeout=90.0
    )

    embedding_id = None
    if isinstance(gen_res, dict):
        if gen_res.get("embedding_id"):
            embedding_id = gen_res["embedding_id"]
        elif isinstance(gen_res.get("samples"), list) and gen_res["samples"]:
            s0 = gen_res["samples"][0]
            embedding_id = s0.get("embedding_id") or s0.get("id") or s0.get("uid")
        elif isinstance(gen_res.get("embeddings"), list) and gen_res["embeddings"]:
            e0 = gen_res["embeddings"][0]
            embedding_id = e0 if isinstance(e0, str) else (e0.get("embedding_id") or e0.get("id"))
        elif gen_res.get("id"):
            embedding_id = gen_res["id"]

    if not embedding_id:
        raise RuntimeError(f"Gradium voice generation returned unexpected payload: {str(gen_res)[:240]}")

    tts_res = await gradium.voices.tts(
        client,
        embedding_id=embedding_id,
        text=preview_text,
        output_format="wav",
        json_config={"padding_bonus": -0.45, "temp": 0.92, "cfg_coef": 1.8},
    )
    fixed_wav, dur = _fix_streaming_wav_and_duration(tts_res.raw_data)
    mastered_wav = await asyncio.to_thread(_master_vocal_wav_sync, fixed_wav)
    b64_wav = base64.b64encode(mastered_wav).decode("ascii")
    return {
        "embedding_id": embedding_id,
        "duration_s": round(dur, 2),
        "audio_data_url": f"data:audio/wav;base64,{b64_wav}",
    }


async def promote_designed_voice(
    embedding_id: str,
    name: str,
    description: str | None = None,
) -> dict:
    client = gradium.GradiumClient(api_key=settings.gradium_api_key)
    created = await gradium.voices.from_embedding(
        client,
        embedding_id=embedding_id,
        name=name,
        description=description or "Custom designed VectorReel voice",
    )
    invalidate_voices_cache()
    uid = created.get("uid") or created.get("id") if isinstance(created, dict) else None
    return {"uid": uid, "name": name, "raw": created}


async def clone_voice_from_b64(
    audio_b64: str,
    filename: str,
    language: str,
    name: str,
    description: str | None = None,
) -> dict:
    raw_bytes = base64.b64decode(audio_b64)
    suffix = Path(filename or "clip.wav").suffix or ".wav"
    client = gradium.GradiumClient(api_key=settings.gradium_api_key)
    lang = language.split("-")[0].lower() if language else "en"

    with tempfile.TemporaryDirectory() as tmp:
        src_path = Path(tmp) / f"input{suffix}"
        src_path.write_bytes(raw_bytes)
        wav_path = Path(tmp) / "clean.wav"
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(src_path), "-ar", "48000", "-ac", "1", str(wav_path)],
            check=True,
            capture_output=True,
        )
        created = await gradium.voices.create(
            client,
            audio_file=wav_path,
            language=lang,
            name=name,
            description=description or "Cloned voice in VectorReel",
        )
    invalidate_voices_cache()
    uid = created.get("uid") or created.get("id") if isinstance(created, dict) else None
    return {"uid": uid, "name": name, "raw": created}
