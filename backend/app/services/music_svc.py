from __future__ import annotations

from pathlib import Path
from app.config import MUSIC_DIR

TRACK_CATALOG: dict[str, dict[str, str]] = {
    "investigations.mp3": {
        "name": "Investigations",
        "vibe": "Curious mystery · Vox explainer",
        "moods": "curious,news",
    },
    "passage_of_time.mp3": {
        "name": "Passage of Time",
        "vibe": "Cinematic history · Documentary",
        "moods": "cinematic",
    },
    "legionnaire.mp3": {
        "name": "Legionnaire",
        "vibe": "Epic war · Empire & history",
        "moods": "cinematic,bold",
    },
    "the_complex.mp3": {
        "name": "The Complex",
        "vibe": "Tense modern thriller · Investigation",
        "moods": "cinematic,news",
    },
    "undertow.mp3": {
        "name": "Undertow",
        "vibe": "Deep suspense · Moody doc",
        "moods": "cinematic",
    },
    "cipher.mp3": {
        "name": "Cipher",
        "vibe": "Tech startup · Innovation",
        "moods": "bold,curious",
    },
    "neon_laser_horizon.mp3": {
        "name": "Neon Laser Horizon",
        "vibe": "Synthwave · AI & futuristic",
        "moods": "bold,curious",
    },
    "chill_wave.mp3": {
        "name": "Chill Wave",
        "vibe": "Warm modern · Podcast & science",
        "moods": "conversational,curious",
    },
    "chasing_daylight.mp3": {
        "name": "Chasing Daylight",
        "vibe": "Uplifting story · Inspirational",
        "moods": "conversational,bold",
    },
    "ephemera.mp3": {
        "name": "Ephemera",
        "vibe": "Soft ambient · Quiet science",
        "moods": "conversational,cinematic",
    },
    "sneaky_snitch.mp3": {
        "name": "Sneaky Snitch",
        "vibe": "Playful heist · Clever twist",
        "moods": "witty,curious",
    },
    "scheming_weasel.mp3": {
        "name": "Scheming Weasel",
        "vibe": "Mischievous · Scandal & irony",
        "moods": "witty",
    },
    "lobby_time.mp3": {
        "name": "Lobby Time",
        "vibe": "Deadpan jazz lounge · Dry wit",
        "moods": "witty,conversational",
    },
    "local_forecast_elevator.mp3": {
        "name": "Local Forecast",
        "vibe": "Quirky retro · Deadpan roast",
        "moods": "witty",
    },
    "monkeys_spinning_monkeys.mp3": {
        "name": "Monkeys Spinning",
        "vibe": "Chaotic comedy · Playful roast",
        "moods": "witty",
    },
}


def list_music_tracks() -> list[dict[str, str]]:
    tracks: list[dict[str, str]] = []
    if not MUSIC_DIR.exists():
        return tracks

    files = sorted(
        p for p in MUSIC_DIR.iterdir()
        if p.is_file() and p.suffix.lower() in (".mp3", ".wav", ".m4a", ".ogg")
    )
    # Show catalog-ordered tracks first, then any additional dropped-in files
    file_map = {p.name: p for p in files}
    ordered_names = [k for k in TRACK_CATALOG if k in file_map] + [
        p.name for p in files if p.name not in TRACK_CATALOG
    ]
    for fname in ordered_names:
        meta = TRACK_CATALOG.get(fname)
        pretty = meta["name"] if meta else Path(fname).stem.replace("_", " ").title()
        vibe = meta["vibe"] if meta else "Background track"
        tracks.append({
            "id": fname,
            "name": pretty,
            "vibe": vibe,
            "url": f"/media/music/{fname}",
        })
    return tracks


def music_path_for(track_id: str | None) -> Path | None:
    if not track_id:
        return None
    safe = Path(track_id).name
    p = (MUSIC_DIR / safe).resolve()
    if str(p).startswith(str(MUSIC_DIR.resolve())) and p.exists():
        return p
    return None


def _track_matches_mood(track_id: str, mood: str, mode: str) -> bool:
    meta = TRACK_CATALOG.get(track_id)
    if not meta:
        return True
    allowed = {m.strip() for m in meta.get("moods", "").split(",") if m.strip()}
    if mode == "roast":
        return "witty" in allowed
    return mood in allowed


def pick_appropriate_track(
    topic: str = "",
    mood: str = "curious",
    mode: str = "explainer",
    preferred: str | None = None,
) -> str | None:
    """Pick a music track that strongly matches the video's TONE/MOOD first, then topic nuance."""
    available = {t["id"] for t in list_music_tracks()}
    if not available:
        return None

    # Honor LLM suggestion when it genuinely matches the video's tone/mood
    if preferred and music_path_for(preferred):
        clean_pref = Path(preferred).name
        if _track_matches_mood(clean_pref, mood, mode):
            return clean_pref

    low = topic.lower()

    def choose(*candidates: str) -> str | None:
        for c in candidates:
            if c in available:
                return c
        return None

    # 1. WITTY / ROAST — ALWAYS playful, deadpan, or ironic (never heavy war drums!)
    if mode == "roast" or mood == "witty":
        if any(k in low for k in ("scam", "trick", "hack", "steal", "secret", "caffeine", "coffee", "money")):
            return choose("sneaky_snitch.mp3", "scheming_weasel.mp3", "lobby_time.mp3") or next(iter(available))
        if any(k in low for k in ("chaos", "fail", "worst", "crazy", "weird", "meme", "funny", "roast")):
            return choose("monkeys_spinning_monkeys.mp3", "local_forecast_elevator.mp3", "scheming_weasel.mp3") or next(iter(available))
        if any(k in low for k in ("office", "corporate", "startup", "meeting", "design", "tech")):
            return choose("lobby_time.mp3", "local_forecast_elevator.mp3", "sneaky_snitch.mp3") or next(iter(available))
        return choose("lobby_time.mp3", "sneaky_snitch.mp3", "scheming_weasel.mp3") or next(iter(available))

    # 2. CINEMATIC — epic history, suspense, or prestige documentary
    if mood == "cinematic":
        if any(k in low for k in ("rome", "roman", "war", "battle", "empire", "ottoman", "constantinople", "siege", "army", "king", "revolution", "spitfire", "wwii")):
            return choose("legionnaire.mp3", "passage_of_time.mp3", "undertow.mp3") or next(iter(available))
        if any(k in low for k in ("crisis", "crash", "mystery", "spy", "cyber", "crime", "hidden", "dark", "secret")):
            return choose("the_complex.mp3", "undertow.mp3", "passage_of_time.mp3") or next(iter(available))
        if any(k in low for k in ("nature", "ocean", "space", "quiet", "time", "earth", "ancient")):
            return choose("passage_of_time.mp3", "ephemera.mp3", "undertow.mp3") or next(iter(available))
        return choose("passage_of_time.mp3", "undertow.mp3", "the_complex.mp3") or next(iter(available))

    # 3. BOLD / LAUNCH — punchy momentum, futuristic synth, uplifting drive
    if mood == "bold" or mode == "launch":
        if any(k in low for k in ("ai", "gpu", "nvidia", "chip", "neon", "cyber", "future", "space", "rocket", "robot")):
            return choose("neon_laser_horizon.mp3", "cipher.mp3", "chasing_daylight.mp3") or next(iter(available))
        if any(k in low for k in ("war", "empire", "battle", "conquer", "rome", "history")):
            return choose("legionnaire.mp3", "cipher.mp3") or next(iter(available))
        if any(k in low for k in ("win", "breakthrough", "success", "dream", "future", "launch", "build")):
            return choose("chasing_daylight.mp3", "cipher.mp3", "neon_laser_horizon.mp3") or next(iter(available))
        return choose("cipher.mp3", "neon_laser_horizon.mp3", "chasing_daylight.mp3") or next(iter(available))

    # 4. CONVERSATIONAL / PODCAST — warm, human, calm, easy listening
    if mood == "conversational":
        if any(k in low for k in ("sleep", "eat", "food", "health", "quiet", "mind", "brain", "calm", "nature", "science")):
            return choose("ephemera.mp3", "chill_wave.mp3", "chasing_daylight.mp3") or next(iter(available))
        if any(k in low for k in ("story", "life", "journey", "morning", "inspire", "habit")):
            return choose("chasing_daylight.mp3", "chill_wave.mp3", "ephemera.mp3") or next(iter(available))
        return choose("chill_wave.mp3", "chasing_daylight.mp3", "ephemera.mp3") or next(iter(available))

    # 5. CURIOUS (default Vox / Johnny Harris / News explainer)
    if mode == "news" or any(k in low for k in ("rent", "crisis", "economy", "market", "war", "election", "policy")):
        return choose("the_complex.mp3", "investigations.mp3", "cipher.mp3") or next(iter(available))
    if any(k in low for k in ("ai", "tech", "chip", "nvidia", "code", "algorithm", "space", "future")):
        return choose("cipher.mp3", "neon_laser_horizon.mp3", "investigations.mp3") or next(iter(available))
    if any(k in low for k in ("caffeine", "coffee", "trick", "secret", "hack", "illusion", "weird")):
        return choose("sneaky_snitch.mp3", "investigations.mp3", "chill_wave.mp3") or next(iter(available))
    if any(k in low for k in ("food", "health", "sleep", "brain", "biology", "science", "nature")):
        return choose("chill_wave.mp3", "ephemera.mp3", "investigations.mp3") or next(iter(available))
    return choose("investigations.mp3", "chill_wave.mp3", "cipher.mp3") or next(iter(available))
