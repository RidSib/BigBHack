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
        "uid": "dME3IWyZBvmh1n1q",
        "name": "Toby · Sparky British",
        "language": "en",
        "description": "Sparky, attentive British storyteller who gets to the point with a smile",
    },
    {
        "uid": "vjFyp2BcCyTlUmYb",
        "name": "Everly · Warm Lift",
        "language": "en",
        "description": "Rounded, expressive voice with gentle melodic lift at phrase endings",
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
    """Warm, dynamics-preserving vocal mastering (keeps natural human inflection & breath alive!)."""
    try:
        # Gentle warmth (185Hz), subtle silky air (6.8kHz), and light 1.8:1 leveling so soft pauses
        # and stressed emphasis peaks stay expressive rather than getting squashed flat & metallic!
        af = (
            "highpass=f=70,"
            "equalizer=f=185:t=q:w=1.1:g=2.0,"
            "equalizer=f=2800:t=q:w=1.8:g=-0.6,"
            "equalizer=f=6800:t=q:w=1.2:g=1.4,"
            "acompressor=threshold=-15dB:ratio=1.85:attack=14:release=120:makeup=2.2,"
            "alimiter=limit=0.93:level=false"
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

    # Soulful human musicality: lower cfg_coef (~1.48-1.60) + higher sampling temp (~0.94-1.08)
    # + unhurried natural breath spacing unlocks pitch contour, warmth, and real inflection
    # instead of stiff, flat, rushed robotic reading!
    effective_padding = max(
        -1.35,
        min(1.6, (voice_pace * 0.55) + (mood_cfg["pace_bias"] * 0.45) + speed_offset + 0.15),
    )
    effective_temp = max(
        0.78,
        min(1.14, (voice_energy * 0.52 + mood_cfg["base_temp"] * 0.48) + energy_offset + 0.04),
    )
    effective_cfg = max(1.38, min(1.75, float(mood_cfg.get("cfg_coef", 1.54))))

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

    if last_err is not None:
        raise last_err
    raise RuntimeError("Gradium TTS failed without exception details")


def _slice_wav_bytes_sync(wav_bytes: bytes, start_s: float, end_s: float) -> bytes:
    """Losslessly slice a 48kHz mono 16-bit PCM WAV between exact timestamps."""
    fmt_idx = wav_bytes.find(b"fmt ")
    data_idx = wav_bytes.find(b"data")
    if fmt_idx < 0 or data_idx < 0 or len(wav_bytes) < data_idx + 8:
        return wav_bytes
    _af, channels, sample_rate, byte_rate, block_align, bits_per_sample = struct.unpack_from(
        "<HHIIHH", wav_bytes, fmt_idx + 8
    )
    pcm = wav_bytes[data_idx + 8 :]
    if byte_rate <= 0 or block_align <= 0:
        return wav_bytes
    b0 = max(0, int(round(start_s * byte_rate)) // block_align * block_align)
    b1 = min(len(pcm), int(round(end_s * byte_rate)) // block_align * block_align)
    if b1 <= b0 + block_align * 100:
        b1 = min(len(pcm), b0 + byte_rate)
    chunk = pcm[b0:b1]
    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        36 + len(chunk),
        b"WAVE",
        b"fmt ",
        16,
        1,
        channels,
        sample_rate,
        byte_rate,
        block_align,
        bits_per_sample,
        b"data",
        len(chunk),
    )
    return header + chunk


async def synthesize_reel_continuous(
    scene_texts: list[str],
    voice_id: str | None = None,
    language: str = "en",
    mood: str = "curious",
    speed_offset: float = 0.0,
    energy_offset: float = 0.0,
) -> list[tuple[bytes, float, list[WordTiming]]]:
    """
    Synthesize ALL scenes in ONE continuous human storytelling take via Gradium TTS,
    so pitch, breath, and conversational arc carry naturally across beats instead of
    resetting cold on every scene! Then slice into exact per-scene WAVs + word timings.
    """
    if len(scene_texts) <= 1:
        single = await synthesize_scene(
            text=scene_texts[0] if scene_texts else "",
            voice_id=voice_id,
            language=language,
            mood=mood,
            speed_offset=speed_offset,
            energy_offset=energy_offset,
        )
        return [single]

    mood_cfg = MOOD_PRESETS.get(mood, MOOD_PRESETS["curious"])
    vid = (voice_id or mood_cfg["default_voice_id"]).strip()

    effective_padding = max(
        -1.2,
        min(1.5, mood_cfg["pace_bias"] * 0.55 + speed_offset + 0.12),
    )
    effective_temp = max(
        0.84,
        min(1.12, mood_cfg["base_temp"] + energy_offset + 0.03),
    )
    effective_cfg = max(1.38, min(1.72, float(mood_cfg.get("cfg_coef", 1.52))))

    json_cfg: dict = {
        "padding_bonus": round(effective_padding, 2),
        "temp": round(effective_temp, 2),
        "cfg_coef": round(effective_cfg, 2),
    }
    if language in ("en", "de", "fr", "es", "pt"):
        json_cfg["rewrite_rules"] = language

    cleaned_beats = [t.strip() for t in scene_texts]
    full_text = " ".join(cleaned_beats)

    raw_data: bytes | None = None
    raw_segments: list | None = None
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
                    result = await client.tts(setup=setup, text=full_text)
                except Exception as inner_exc:
                    if "Concurrency" in str(inner_exc) or "1008" in str(inner_exc):
                        raise
                    fallback_cfg = {k: v for k, v in json_cfg.items() if k != "rewrite_rules"}
                    result = await client.tts(
                        setup={"voice_id": vid, "output_format": "wav", "json_config": fallback_cfg},
                        text=full_text,
                    )
                raw_data = result.raw_data
                raw_segments = result.text_with_timestamps
                break
            except Exception as exc:
                last_err = exc
                if attempt < 2:
                    await asyncio.sleep(1.2 * (attempt + 1))
                else:
                    raise

    if raw_data is None:
        if last_err is not None:
            raise last_err
        raise RuntimeError("Gradium continuous TTS produced no audio data")

    fixed_wav, total_dur = _fix_streaming_wav_and_duration(raw_data)
    mastered_wav = await asyncio.to_thread(_master_vocal_wav_sync, fixed_wav)
    all_words = _compute_word_timings(full_text, total_dur, raw_segments)

    # Align exact scene boundaries across the continuous word stream
    beat_word_counts = [max(1, len(b.split())) for b in cleaned_beats]
    total_expected_words = sum(beat_word_counts)

    # If Gradium expanded numbers/abbreviations slightly, map proportionally by word ratio
    out: list[tuple[bytes, float, list[WordTiming]]] = []
    word_cursor = 0
    prev_cut = 0.0
    for idx, (beat_text, exp_cnt) in enumerate(zip(cleaned_beats, beat_word_counts)):
        is_last = idx == len(cleaned_beats) - 1
        if all_words and len(all_words) >= len(cleaned_beats):
            if is_last:
                beat_words = all_words[word_cursor:]
            else:
                scaled_cnt = max(1, int(round(exp_cnt * (len(all_words) / max(total_expected_words, 1)))))
                end_idx = min(len(all_words) - (len(cleaned_beats) - 1 - idx), word_cursor + scaled_cnt)
                beat_words = all_words[word_cursor:end_idx]
                word_cursor = end_idx

            if beat_words:
                seg_start = prev_cut
                if is_last:
                    seg_end = total_dur
                else:
                    next_start = all_words[word_cursor].start_s if word_cursor < len(all_words) else total_dur
                    seg_end = min(total_dur, (beat_words[-1].end_s + next_start) * 0.5)
                    seg_end = max(seg_start + 0.6, seg_end)
                prev_cut = seg_end
                slice_wav = _slice_wav_bytes_sync(mastered_wav, seg_start, seg_end)
                slice_dur = round(max(0.5, seg_end - seg_start), 3)
                local_timings = [
                    WordTiming(
                        word=w.word,
                        start_s=round(max(0.0, w.start_s - seg_start), 3),
                        end_s=round(min(slice_dur, max(0.05, w.end_s - seg_start)), 3),
                    )
                    for w in beat_words
                ]
                out.append((slice_wav, slice_dur, local_timings))
                continue

        # Safe proportional fallback if timestamps were unavailable
        frac = exp_cnt / max(total_expected_words, 1)
        seg_start = prev_cut
        seg_end = total_dur if is_last else min(total_dur, prev_cut + total_dur * frac)
        prev_cut = seg_end
        slice_wav = _slice_wav_bytes_sync(mastered_wav, seg_start, seg_end)
        slice_dur = round(max(0.5, seg_end - seg_start), 3)
        out.append((slice_wav, slice_dur, _compute_word_timings(beat_text, slice_dur, None)))

    return out


_VOICE_PREVIEW_CACHE: dict[tuple[str, str, str], dict] = {}


async def preview_voice(
    voice_id: str,
    text: str,
    mood: str = "curious",
    language: str = "en",
) -> dict:
    """Synthesize a crisp short audition sample for any Gradium voice (cached in memory)."""
    clean_text = (text or "Stop scrolling. Here is the part almost nobody notices.").strip()[:300]
    cache_key = (voice_id.strip(), clean_text[:90], mood)
    if cache_key in _VOICE_PREVIEW_CACHE:
        return _VOICE_PREVIEW_CACHE[cache_key]

    wav_bytes, dur_s, _ = await synthesize_scene(
        text=clean_text,
        voice_id=voice_id.strip(),
        language=language,
        mood=mood,
    )
    b64_wav = base64.b64encode(wav_bytes).decode("ascii")
    result = {
        "voice_id": voice_id.strip(),
        "duration_s": round(dur_s, 2),
        "audio_data_url": f"data:audio/wav;base64,{b64_wav}",
    }
    if len(_VOICE_PREVIEW_CACHE) > 64:
        _VOICE_PREVIEW_CACHE.clear()
    _VOICE_PREVIEW_CACHE[cache_key] = result
    return result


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
