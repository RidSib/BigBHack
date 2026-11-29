from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


ThemeId = Literal["vox", "kurzgesagt", "swiss", "startup"]
ThemeChoice = Literal["auto", "vox", "kurzgesagt", "swiss", "startup"]
VideoFormat = Literal["full_bleed", "split_poster", "kinetic_type", "spotlight_stage", "editorial_card"]
VideoFormatChoice = Literal["auto", "full_bleed", "split_poster", "kinetic_type", "spotlight_stage", "editorial_card"]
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
        "pace_bias": -0.15,
        "energy_bias": 0.14,
        "base_temp": 0.96,
        "cfg_coef": 1.56,
        "script_guidance": (
            "Write like a sharp, genuinely fascinated human leaning across a table to share a secret — "
            "NOT a narrator reading a textbook. Use contractions ('don't', 'here's', 'it's'), a short "
            "2-4 word micro-beat before the reveal ('Think about that.', 'Wait. Look closer.'), "
            "real rhetorical questions, and tactile everyday phrasing with warm curiosity."
        ),
    },
    "cinematic": {
        "name": "Cinematic",
        "tagline": "Deep, measured tension like a Netflix mini-doc",
        "default_voice_id": "POBHtemksfWQbng0",  # Garrett — smooth low-pitched magnetism
        "pace_bias": 0.35,
        "energy_bias": 0.10,
        "base_temp": 0.96,
        "cfg_coef": 1.54,
        "script_guidance": (
            "Write with quiet human gravity, tactile imagery, and dramatic pauses — like Johnny Harris "
            "or a prestige mini-doc. Alternate a crisp 3-word beat with a vivid, breath-filled follow-up. "
            "Feel the stakes in your chest; never read like a dry encyclopedia."
        ),
    },
    "witty": {
        "name": "Dry Wit",
        "tagline": "Clever, understated irony with crisp timing",
        "default_voice_id": "m7fJRmVaJjG2TL1c",  # Thomas — actor's versatility, British charm
        "pace_bias": -0.35,
        "energy_bias": 0.18,
        "base_temp": 1.02,
        "cfg_coef": 1.48,
        "script_guidance": (
            "Write with razor-sharp dry wit, raised-eyebrow charm, and comedic timing — like Fireship "
            "meets Tom Scott. Use contractions, playful turns ('Turns out...', 'Spoiler:'), and deadpan "
            "punchlines that sound genuinely spoken by a clever human, never corporate or loud."
        ),
    },
    "conversational": {
        "name": "Podcast",
        "tagline": "Warm, human storyteller chatting over coffee",
        "default_voice_id": "ShNU5dzYbQnT1B5z",  # Nolan — warm conversational research podcast
        "pace_bias": -0.05,
        "energy_bias": 0.16,
        "base_temp": 0.99,
        "cfg_coef": 1.50,
        "script_guidance": (
            "Write like your favorite podcast host telling one friend an unforgettable story — warm, "
            "unscripted, full of human rhythm, natural contractions, and honest emphasis. "
            "Zero corporate buzzwords, zero press-release stiff phrasing."
        ),
    },
    "bold": {
        "name": "Bold",
        "tagline": "Confident keynote energy with real human conviction",
        "default_voice_id": "MZWrEHL2Fe_uc2Rv",  # James — resonant persuasive storyteller
        "pace_bias": -0.25,
        "energy_bias": 0.16,
        "base_temp": 0.99,
        "cfg_coef": 1.52,
        "script_guidance": (
            "Write with real human conviction and punchy spoken cadence — like a passionate founder "
            "breaking down why the status quo is broken. Use short, striking setups ('Here's the truth.', "
            "'And it works.') paired with crisp concrete proof. NEVER sound like a stiff B2B brochure "
            "or read stacked corporate nouns!"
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
    suggested_visual_type: VisualType | None = None
    suggested_narration: str | None = None
    auto_applied: bool = False


class ReelReview(BaseModel):
    status: Literal["pending", "running", "ready", "error"] = "pending"
    score: float = 0.0
    initial_score: float | None = None
    iterations: int = 1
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
    visual_format: VideoFormat = "kinetic_type"
    requested_visual_format: VideoFormatChoice = "auto"
    brand_id: str | None = None
    brand_name: str | None = None
    brand_logo_url: str | None = None
    brand_tagline: str | None = None
    brand_palette: dict[str, str] | None = None
    outro_enabled: bool = False
    outro_cta: str = ""
    outro_duration_s: float = 2.6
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
    visual_format: VideoFormatChoice = "auto"
    brand_id: str | None = None
    brand_name: str | None = None
    brand_logo_url: str | None = None
    brand_tagline: str | None = None
    brand_palette: dict[str, str] | None = None
    outro_enabled: bool = False
    outro_cta: str | None = None


class UpdateReelOutroRequest(BaseModel):
    outro_enabled: bool
    outro_cta: str | None = None
    brand_name: str | None = None
    brand_logo_url: str | None = None
    brand_tagline: str | None = None


class UpdateReelFormatRequest(BaseModel):
    visual_format: VideoFormat


class PreviewVoiceRequest(BaseModel):
    voice_id: str = Field(..., min_length=2)
    text: str = Field(
        default="Stop scrolling. Here is the part almost nobody notices—until you look closer.",
        min_length=2,
        max_length=320,
    )
    mood: MoodId = "curious"
    language: str = "en"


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
    carousel_delivery_format: Literal["carousel", "music_reel"] = "carousel"
    include_music_credit: bool = False


CarouselFormat = Literal[
    "auto",
    "meme_remix",
    "comic_strip",
    "story_progression",
    "editorial_cards",
    "photo_essay",
]
CarouselAspect = Literal["4:5", "1:1", "9:16"]
CarouselPlatform = Literal["instagram", "linkedin"]
CarouselSlideRole = Literal["hook", "setup", "build", "twist", "punchline", "cta"]


class CarouselSlide(BaseModel):
    id: str
    index: int
    role: CarouselSlideRole = "build"
    headline: str = ""
    subtext: str = ""
    image_prompt: str = ""
    render_text_in_image: bool = True
    meme_reference: str | None = None
    image_url: str | None = None
    image_status: Literal["pending", "generating", "ready", "error"] = "pending"
    image_error: str | None = None
    duration_s: float = 3.2
    revision: int = 1


class CarouselProject(BaseModel):
    id: str
    brand_id: str | None = None
    schedule_item_id: str | None = None
    platform: CarouselPlatform = "instagram"
    created_at: str
    updated_at: str
    status: Literal["queued", "planning", "generating_images", "ready", "error"] = "queued"
    progress_pct: int = 0
    progress_message: str = "Queued..."
    error: str | None = None
    topic: str
    title: str = ""
    requested_format: CarouselFormat = "auto"
    format: CarouselFormat = "story_progression"
    format_rationale: str = ""
    aspect_ratio: CarouselAspect = "4:5"
    mood: MoodId = "curious"
    visual_style_guide: str = ""
    caption: str = ""
    hashtags: list[str] = Field(default_factory=list)
    music_enabled: bool = True
    music_track: str | None = None
    music_volume: float = 0.65
    slides: list[CarouselSlide] = Field(default_factory=list)
    mp4_url: str | None = None
    mp4_status: Literal["idle", "rendering", "ready", "error"] = "idle"
    mp4_error: str | None = None
    pdf_url: str | None = None
    pdf_status: Literal["idle", "rendering", "ready", "error"] = "idle"
    pdf_error: str | None = None
    outro_enabled: bool = False
    outro_cta: str = ""
    outro_slide_id: str | None = None
    archived_outro_slide: CarouselSlide | None = None
    published_posts: list[PublishedPostRecord] = Field(default_factory=list)


class CreateCarouselRequest(BaseModel):
    topic: str = Field(..., min_length=2, max_length=900)
    brand_id: str | None = None
    schedule_item_id: str | None = None
    platform: CarouselPlatform = "instagram"
    format: CarouselFormat = "auto"
    aspect_ratio: CarouselAspect = "4:5"
    slide_count: int = Field(default=5, ge=2, le=8)
    mood: MoodChoice = "auto"
    music_enabled: bool = True
    music_track: str | None = None
    outro_enabled: bool = False
    outro_cta: str | None = None


class UpdateCarouselOutroRequest(BaseModel):
    outro_enabled: bool
    outro_cta: str | None = None


class UpdateCarouselSlidePatch(BaseModel):
    id: str
    role: CarouselSlideRole | None = None
    headline: str | None = None
    subtext: str | None = None
    image_prompt: str | None = None
    render_text_in_image: bool | None = None
    meme_reference: str | None = None
    duration_s: float | None = Field(default=None, ge=1.2, le=12.0)


class UpdateCarouselRequest(BaseModel):
    title: str | None = None
    caption: str | None = None
    hashtags: list[str] | None = None
    format: CarouselFormat | None = None
    aspect_ratio: CarouselAspect | None = None
    mood: MoodId | None = None
    visual_style_guide: str | None = None
    music_enabled: bool | None = None
    music_track: str | None = None
    music_volume: float | None = Field(default=None, ge=0.0, le=1.0)
    slide_order: list[str] | None = None
    slides: list[UpdateCarouselSlidePatch] | None = None


class RegenerateCarouselSlideRequest(BaseModel):
    headline: str | None = None
    subtext: str | None = None
    image_prompt: str | None = None
    render_text_in_image: bool | None = None
    meme_reference: str | None = None
    instruction: str | None = None
    use_continuity_ref: bool = True


class AddCarouselSlideRequest(BaseModel):
    role: CarouselSlideRole = "build"
    headline: str = ""
    subtext: str = ""
    image_prompt: str = Field(..., min_length=3, max_length=900)
    render_text_in_image: bool = True
    meme_reference: str | None = None
    insert_at: int | None = None
    duration_s: float = Field(default=3.2, ge=1.2, le=12.0)


class AiEditCarouselRequest(BaseModel):
    prompt: str = Field(..., min_length=2, max_length=1200)
    selected_slide_index: int | None = None


class ZernioPublishCarouselRequest(BaseModel):
    platforms: list[ZernioPlatformTarget] = Field(default_factory=list)
    caption: str | None = None
    title: str | None = None
    hashtags: list[str] | None = None
    mode: Literal["publish_now", "schedule", "draft"] = "publish_now"
    scheduled_for: str | None = None
    timezone: str = "UTC"
    delivery_format: Literal["carousel", "music_reel"] = "carousel"
    include_music_credit: bool = False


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
