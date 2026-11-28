from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


ThemeId = Literal["vox", "kurzgesagt", "swiss", "startup"]
ThemeChoice = Literal["auto", "vox", "kurzgesagt", "swiss", "startup"]
ModeId = Literal["explainer", "launch", "roast", "news"]
ModeChoice = Literal["auto", "explainer", "launch", "roast", "news"]
MoodId = Literal["curious", "cinematic", "witty", "conversational", "bold"]
MoodChoice = Literal["auto", "curious", "cinematic", "witty", "conversational", "bold"]
VisualType = Literal["drawing", "chart", "map", "diagram"]
AnimationStyle = Literal["photo_morph", "draw_reveal", "zoom_in", "pan_drift", "pop_in"]
TransitionType = Literal["zoom_through", "pan_left", "morph_lift", "wipe_reveal", "cross_glide"]
MotionAction = Literal[
    "gentle_breathe",
    "drive_glide",
    "ring_vibrate",
    "float_bob",
    "pulse_beat",
    "tilt_swing",
    "launch_rise",
]
MotionIntensity = Literal["subtle", "moderate", "energetic"]
EffectOverlay = Literal[
    "none",
    "speed_lines",
    "ring_waves",
    "spark_pulse",
    "shock_rings",
    "orbit_stars",
]
ShotComposition = Literal[
    "solo",
    "duet_versus",
    "orbit_companion",
    "foreground_backdrop",
]
ThumbnailAspect = Literal["9:16", "4:5", "1:1", "16:9"]


MOOD_PRESETS: dict[str, dict] = {
    "curious": {
        "name": "Curious",
        "tagline": "Inquisitive Vox-style wonder with natural rise-and-fall",
        "default_voice_id": "2fVrabArxRdGtVgb",  # Marshall — unforced natural expressiveness
        "pace_bias": -0.35,
        "energy_bias": 0.08,
        "base_temp": 0.88,
        "cfg_coef": 1.82,
        "script_guidance": (
            "Write with genuine curiosity and natural conversational wonder — like a smart friend "
            "revealing a hidden mechanism. Use rhythmic contrasts, brief rhetorical questions, and "
            "crisp phrasing. Expressive and engaging, never shouty or melodramatic."
        ),
    },
    "cinematic": {
        "name": "Cinematic",
        "tagline": "Deep, measured tension like a Netflix mini-doc",
        "default_voice_id": "POBHtemksfWQbng0",  # Garrett — smooth low-pitched magnetism
        "pace_bias": 0.25,
        "energy_bias": 0.04,
        "base_temp": 0.90,
        "cfg_coef": 1.78,
        "script_guidance": (
            "Write with quiet authority, atmospheric weight, and dramatic tension — like Johnny Harris "
            "or a prestige documentary. Use deliberate short sentences and occasional em-dashes for "
            "meaningful pauses. Let the stakes breathe without overacting."
        ),
    },
    "witty": {
        "name": "Dry Wit",
        "tagline": "Clever, understated irony with crisp timing",
        "default_voice_id": "m7fJRmVaJjG2TL1c",  # Thomas — actor's versatility, British charm
        "pace_bias": -0.65,
        "energy_bias": 0.14,
        "base_temp": 0.96,
        "cfg_coef": 1.72,
        "script_guidance": (
            "Write with sharp, dry wit and playful irony — like Fireship meets Tom Scott. "
            "Deliver absurd facts with a raised-eyebrow deadpan charm and tight punchlines. "
            "Clever and characterful, never loud or cartoonish."
        ),
    },
    "conversational": {
        "name": "Podcast",
        "tagline": "Warm, human storyteller chatting over coffee",
        "default_voice_id": "ShNU5dzYbQnT1B5z",  # Nolan — warm conversational research podcast
        "pace_bias": -0.15,
        "energy_bias": 0.10,
        "base_temp": 0.92,
        "cfg_coef": 1.76,
        "script_guidance": (
            "Write like an engaging podcast host speaking directly to one listener — warm, natural, "
            "human phrasing with contractions and organic emphasis. Feels completely unscripted and alive."
        ),
    },
    "bold": {
        "name": "Bold",
        "tagline": "Confident keynote energy with persuasive punch",
        "default_voice_id": "MZWrEHL2Fe_uc2Rv",  # James — resonant persuasive storyteller
        "pace_bias": -0.75,
        "energy_bias": 0.12,
        "base_temp": 0.93,
        "cfg_coef": 1.80,
        "script_guidance": (
            "Write with crisp, confident momentum and clear conviction — like a great founder keynote "
            "or breakout tech reveal. Punchy, decisive sentences with clean impact, never screaming."
        ),
    },
}


class WordTiming(BaseModel):
    word: str
    start_s: float
    end_s: float


class MapMarker(BaseModel):
    x_pct: float
    y_pct: float
    label: str = ""


class ResearchSource(BaseModel):
    title: str
    url: str
    snippet: str = ""


class ReviewIssue(BaseModel):
    scene_index: int | None = None
    severity: Literal["info", "warn", "fix"] = "info"
    issue: str
    suggestion: str = ""
    suggested_espresso_prompt: str | None = None
    auto_applied: bool = False


class ReelReview(BaseModel):
    status: Literal["pending", "running", "ready", "error"] = "pending"
    score: float = 0.0
    verdict: str = ""
    visual_cohesion: str = ""
    pacing_note: str = ""
    transition_note: str = ""
    duration_ms: int = 0
    issues: list[ReviewIssue] = Field(default_factory=list)


class Scene(BaseModel):
    index: int
    role: str = "context"
    headline: str
    narration: str
    visual_type: VisualType = "drawing"
    espresso_prompt: str
    espresso_labels: bool = False
    espresso_photo: bool = False
    animation: AnimationStyle = "zoom_in"
    motion_action: MotionAction = "gentle_breathe"
    motion_intensity: MotionIntensity = "moderate"
    effect_overlay: EffectOverlay = "none"
    composition: ShotComposition = "solo"
    secondary_espresso_prompt: str | None = None
    transition_to_next: TransitionType = "morph_lift"
    visual_bridge: str = ""
    stat_callout: str | None = None
    # Per-scene Gradium voice direction
    voice_pace: float = -0.45
    voice_energy: float = 0.88
    voice_direction: str = "natural expressive read"
    # Populated during asset generation
    svg_url: str | None = None
    secondary_svg_url: str | None = None
    raster_url: str | None = None  # Pre-rasterized HiDPI PNG for large maps (zero flicker!)
    map_markers: list[MapMarker] = Field(default_factory=list)
    photo_url: str | None = None
    audio_url: str | None = None
    duration_s: float = 5.0
    start_s: float = 0.0  # Exact voice start offset on continuous master reel_audio.wav
    end_s: float = 5.0  # Exact scene end timestamp on master timeline
    word_timings: list[WordTiming] = Field(default_factory=list)
    asset_status: Literal["pending", "generating", "ready", "error"] = "pending"
    asset_error: str | None = None


class PublishedPostRecord(BaseModel):
    zernio_post_id: str
    status: str = "draft"
    mode: Literal["publish_now", "schedule", "draft"] = "draft"
    platforms: list[str] = Field(default_factory=list)
    scheduled_for: str | None = None
    created_at: str = ""
    platform_urls: dict[str, str] = Field(default_factory=dict)


class ReelProject(BaseModel):
    id: str
    created_at: str
    topic: str
    mode: ModeId = "explainer"
    theme: ThemeId = "vox"
    requested_mode: ModeChoice = "auto"
    requested_theme: ThemeChoice = "auto"
    requested_mood: MoodChoice = "auto"
    requested_voice_auto: bool = True
    mood: MoodId = "curious"
    language: str = "en"
    voice_id: str = "2fVrabArxRdGtVgb"
    voice_preset: str = "curious"  # backwards-compatible alias for older saved reels
    voice_speed_offset: float = 0.0
    voice_energy_offset: float = 0.0
    num_scenes: int = 4
    status: Literal[
        "queued",
        "researching",
        "scripting",
        "generating_assets",
        "rendering_mp4",
        "ready",
        "error",
    ] = "queued"
    progress_pct: int = 0
    progress_message: str = "Queued..."
    error: str | None = None
    title: str = ""
    viral_hook: str = ""
    social_caption: str = ""
    hashtags: list[str] = Field(default_factory=list)
    sources: list[ResearchSource] = Field(default_factory=list)
    scenes: list[Scene] = Field(default_factory=list)
    total_duration_s: float = 0.0
    master_audio_url: str | None = None  # Seamless continuous voice + soft transition cues
    music_enabled: bool = True
    music_track: str | None = None
    generate_thumbnail: bool = True
    thumbnail_prompt: str | None = None
    thumbnail_headline: str | None = None
    thumbnail_url: str | None = None
    thumbnail_status: Literal["idle", "generating", "ready", "error"] = "idle"
    thumbnail_error: str | None = None
    mp4_url: str | None = None
    mp4_status: Literal["idle", "rendering", "ready", "error"] = "idle"
    mp4_error: str | None = None
    review: ReelReview | None = None
    published_posts: list[PublishedPostRecord] = Field(default_factory=list)


class CreateReelRequest(BaseModel):
    topic: str = Field(..., min_length=2, max_length=600)
    mode: ModeChoice = "auto"
    theme: ThemeChoice = "auto"
    mood: MoodChoice = "auto"
    language: str = "en"
    voice_id: str | None = None
    voice_speed_offset: float = Field(default=0.0, ge=-2.0, le=2.0)
    voice_energy_offset: float = Field(default=0.0, ge=-0.4, le=0.4)
    num_scenes: int = Field(default=4, ge=3, le=5)
    music_enabled: bool = True
    music_track: str | None = None
    generate_thumbnail: bool = True
    thumbnail_prompt: str | None = None


class GenerateThumbnailRequest(BaseModel):
    prompt: str | None = Field(default=None, max_length=600)
    topic: str | None = Field(default=None, max_length=400)
    headline: str | None = Field(default=None, max_length=80)
    theme: ThemeChoice = "auto"
    mood: MoodChoice = "auto"
    aspect_ratio: ThumbnailAspect = "9:16"
    include_text: bool = True
    brand_context: str | None = Field(default=None, max_length=500)


class UpdateMusicRequest(BaseModel):
    music_enabled: bool = True
    music_track: str | None = None


class AiEditRequest(BaseModel):
    prompt: str = Field(..., min_length=2, max_length=1000)
    current_timestamp_s: float = Field(default=0.0, ge=0.0)
    current_scene_index: int | None = None


class RevoiceReelRequest(BaseModel):
    mood: MoodId
    voice_id: str | None = None
    rewrite_script: bool = True


class RegenerateSceneRequest(BaseModel):
    headline: str | None = None
    narration: str | None = None
    espresso_prompt: str | None = None
    visual_type: VisualType | None = None
    espresso_labels: bool | None = None
    espresso_photo: bool | None = None
    animation: AnimationStyle | None = None
    stat_callout: str | None = None
    voice_pace: float | None = Field(default=None, ge=-3.5, le=3.5)
    voice_energy: float | None = Field(default=None, ge=0.1, le=1.35)
    voice_direction: str | None = None


class DesignVoiceRequest(BaseModel):
    prompt: str = Field(..., min_length=6, max_length=400)
    language: str = "en"
    preview_text: str = "Here is the part almost nobody notices—until you look closer."
    name: str | None = None


class PromoteVoiceRequest(BaseModel):
    embedding_id: str = Field(..., min_length=4)
    name: str = Field(..., min_length=2, max_length=60)
    description: str | None = None


class ZernioPlatformTarget(BaseModel):
    platform: str
    account_id: str
    custom_content: str | None = None


class ZernioConnectRequest(BaseModel):
    platform: str = Field(..., min_length=2, max_length=40)
    redirect_url: str | None = None


class ZernioPublishReelRequest(BaseModel):
    platforms: list[ZernioPlatformTarget] = Field(default_factory=list)
    caption: str | None = None
    title: str | None = None
    hashtags: list[str] | None = None
    mode: Literal["publish_now", "schedule", "draft"] = "publish_now"
    scheduled_for: str | None = None
    timezone: str = "UTC"
    media_mode: Literal["video", "thumbnail", "none"] = "video"
    include_music_credit: bool = True


class ZernioCreatePostRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=10000)
    title: str | None = None
    platforms: list[ZernioPlatformTarget] = Field(default_factory=list)
    mode: Literal["publish_now", "schedule", "draft"] = "draft"
    scheduled_for: str | None = None
    timezone: str = "UTC"
    hashtags: list[str] | None = None


class ZernioPublishBrandItemRequest(BaseModel):
    platforms: list[ZernioPlatformTarget] = Field(default_factory=list)
    content: str | None = None
    title: str | None = None
    mode: Literal["publish_now", "schedule", "draft"] = "publish_now"
    scheduled_for: str | None = None
    timezone: str = "UTC"
    include_reel_video: bool = True


THEME_PRESETS: dict[str, dict[str, str]] = {
    "vox": {
        "name": "Vox Editorial",
        "bg": "#FBF3DC",
        "surface": "#FFFFFF",
        "ink": "#141413",
        "muted": "#5C584F",
        "accent": "#F5C518",
        "accent_ink": "#141413",
        "border": "#141413",
        "caption_bg": "#141413",
        "caption_ink": "#FFFFFF",
        "caption_highlight": "#F5C518",
    },
    "kurzgesagt": {
        "name": "Midnight Neon",
        "bg": "#0B1026",
        "surface": "#F8FAFC",
        "ink": "#F8FAFC",
        "muted": "#94A3B8",
        "accent": "#22D3EE",
        "accent_ink": "#0B1026",
        "border": "#38BDF8",
        "caption_bg": "#11183A",
        "caption_ink": "#F8FAFC",
        "caption_highlight": "#22D3EE",
    },
    "swiss": {
        "name": "Swiss Red",
        "bg": "#F4F3EE",
        "surface": "#FFFFFF",
        "ink": "#0A0A0A",
        "muted": "#525252",
        "accent": "#E63946",
        "accent_ink": "#FFFFFF",
        "border": "#0A0A0A",
        "caption_bg": "#0A0A0A",
        "caption_ink": "#FFFFFF",
        "caption_highlight": "#E63946",
    },
    "startup": {
        "name": "Launch Dark",
        "bg": "#09090B",
        "surface": "#FFFFFF",
        "ink": "#FAFAFA",
        "muted": "#A1A1AA",
        "accent": "#818CF8",
        "accent_ink": "#09090B",
        "border": "#27272A",
        "caption_bg": "#18181B",
        "caption_ink": "#FAFAFA",
        "caption_highlight": "#34D399",
    },
}
