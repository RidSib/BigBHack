from __future__ import annotations

import re
from typing import Any, Literal
from pydantic import BaseModel, Field, field_validator


def _normalize_hex_color(value: Any, default: str = "#F5C518") -> str:
    if not isinstance(value, str):
        return default
    raw = value.strip().lstrip("#")
    if re.fullmatch(r"[0-9a-fA-F]{3}", raw):
        raw = "".join(ch * 2 for ch in raw)
    if re.fullmatch(r"[0-9a-fA-F]{6}", raw):
        return f"#{raw.upper()}"
    return default


SectionStatus = Literal["pending", "generating", "needs_review", "ready", "error"]
WikiLayer = Literal["identity", "strategy", "memory", "sources"]
ContentChannel = Literal["vectorreel", "ig_carousel", "linkedin_carousel", "x_thread", "linkedin", "reddit", "article"]
ContentStatus = Literal["planned", "generating", "drafted", "brand_checked", "ready", "stale"]
EscalationLevel = Literal["auto_pass", "auto_fixable", "needs_human_taste"]
MoodId = Literal["curious", "cinematic", "witty", "conversational", "bold"]
ThemeId = Literal["vox", "kurzgesagt", "swiss", "startup"]


class SectionState(BaseModel):
    status: SectionStatus = "pending"
    message: str = ""
    updated_at: str = ""


class BrandSections(BaseModel):
    identity: SectionState = Field(default_factory=SectionState)
    wiki: SectionState = Field(default_factory=SectionState)
    strategy: SectionState = Field(default_factory=SectionState)
    schedule: SectionState = Field(default_factory=SectionState)
    graph: SectionState = Field(default_factory=SectionState)


class ColorRole(BaseModel):
    id: str
    name: str
    role: Literal["canvas", "surface", "ink", "muted", "accent", "secondary", "border"] = "accent"
    hex: str
    usage: str = ""

    @field_validator("hex", mode="before")
    @classmethod
    def _ensure_hash_hex(cls, v: Any) -> str:
        return _normalize_hex_color(v)


class TypographySpec(BaseModel):
    display_font: str = "Oswald"
    body_font: str = "Inter"
    mono_font: str = "JetBrains Mono"
    scale_notes: str = "Tight editorial headlines (-0.03em), generous body rhythm."
    casing_rule: str = "Sentence case headlines with uppercase monospace eyebrows."


class MotionSonicSpec(BaseModel):
    motion_archetype: str = "Crisp editorial cuts with restrained ease-out deceleration"
    easing_curve: str = "cubic-bezier(0.22, 1, 0.36, 1)"
    preferred_transition: Literal["zoom_through", "pan_left", "morph_lift", "wipe_reveal", "cross_glide"] = "morph_lift"
    voice_mood: MoodId = "curious"
    voice_id: str = "2fVrabArxRdGtVgb"
    voice_name: str = "Marshall · Curious Natural"
    music_track: str = "investigations.mp3"
    music_vibe: str = "Inquisitive editorial pulse"
    vectorreel_theme: ThemeId = "vox"


class ToneAxes(BaseModel):
    formal_vs_casual: int = 62
    serious_vs_witty: int = 58
    quiet_vs_bold: int = 66
    abstract_vs_concrete: int = 85


class VoiceLanguageSpec(BaseModel):
    archetype: str = "Sharp, human, craft-obsessed"
    tone_axes: ToneAxes = Field(default_factory=ToneAxes)
    signature_moves: list[str] = Field(default_factory=list)
    use_phrases: list[str] = Field(default_factory=list)
    banned_phrases: list[str] = Field(default_factory=list)
    sample_headline: str = ""
    sample_paragraph: str = ""


class AntiPattern(BaseModel):
    id: str
    category: Literal["visual", "voice", "strategy", "channel"] = "voice"
    title: str
    what_not_to_do: str
    do_instead: str
    source_note: str = ""
    tags: list[str] = Field(default_factory=list)


class TriageFinding(BaseModel):
    id: str
    kind: Literal["color", "typography", "voice", "imagery", "strategy"] = "voice"
    finding: str
    verdict: Literal["intentional_signal", "accidental_shortcut", "tension"] = "accidental_shortcut"
    recommendation: str
    decision: Literal["pending", "keep", "quarantine"] = "pending"
    target_wiki_id: str = "wiki:anti-patterns"


class BrandTokens(BaseModel):
    logo_mark_text: str = ""
    logo_url: str | None = None
    logo_svg: str | None = None
    tagline: str = ""
    positioning: str = ""
    one_liner: str = ""
    we_are: list[str] = Field(default_factory=list)
    we_are_never: list[str] = Field(default_factory=list)
    colors: list[ColorRole] = Field(default_factory=list)
    typography: TypographySpec = Field(default_factory=TypographySpec)
    motion_sonic: MotionSonicSpec = Field(default_factory=MotionSonicSpec)
    voice: VoiceLanguageSpec = Field(default_factory=VoiceLanguageSpec)
    anti_patterns: list[AntiPattern] = Field(default_factory=list)
    triage_findings: list[TriageFinding] = Field(default_factory=list)


class WikiPage(BaseModel):
    id: str  # e.g. "wiki:essence", "wiki:visual-system", "wiki:voice-and-language"
    slug: str
    layer: WikiLayer
    title: str
    summary: str = ""
    content_md: str = ""
    tags: list[str] = Field(default_factory=list)
    links: list[str] = Field(default_factory=list)
    status: SectionStatus = "ready"
    updated_at: str = ""
    updated_by: str = "fab16-compiler"


class WikiPatchProposal(BaseModel):
    id: str
    target_wiki_id: str
    title: str
    reason: str
    proposed_addition_md: str
    proposed_tags: list[str] = Field(default_factory=list)
    source: Literal["lint", "judge", "human_edit", "mcp", "triage"] = "lint"
    status: Literal["pending", "approved", "rejected"] = "pending"
    created_at: str = ""


class AudienceSegment(BaseModel):
    id: str  # e.g. "aud:indie-builders"
    name: str
    role: str
    cares_about: list[str] = Field(default_factory=list)
    scroll_triggers: list[str] = Field(default_factory=list)
    where_they_hang_out: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    wiki_links: list[str] = Field(default_factory=lambda: ["wiki:audiences", "wiki:essence"])


class ContentPillar(BaseModel):
    id: str  # e.g. "pillar:hidden-craft"
    name: str
    thesis: str
    angle_examples: list[str] = Field(default_factory=list)
    proof_style: str = ""
    tags: list[str] = Field(default_factory=list)
    wiki_links: list[str] = Field(default_factory=lambda: ["wiki:content-pillars", "wiki:essence"])


class ChannelPlaybook(BaseModel):
    id: str  # e.g. "chan:reddit"
    channel: ContentChannel
    label: str
    cadence: str = "2x / week"
    posture: str = ""
    format_rules: list[str] = Field(default_factory=list)
    avoid_rules: list[str] = Field(default_factory=list)
    suggested_communities: list[str] = Field(default_factory=list)  # subreddits / hashtags / niches
    tags: list[str] = Field(default_factory=list)
    wiki_links: list[str] = Field(default_factory=lambda: ["wiki:channels", "wiki:voice-and-language"])


class DeterministicCheck(BaseModel):
    rule: str
    passed: bool
    detail: str = ""


class BrandFitVerdict(BaseModel):
    score: float = 0.0
    escalation: EscalationLevel = "auto_pass"
    escalation_reason: str = ""
    verdict: str = ""
    deterministic_checks: list[DeterministicCheck] = Field(default_factory=list)
    wiki_citations: list[str] = Field(default_factory=list)
    strengths: list[str] = Field(default_factory=list)
    drift_flags: list[str] = Field(default_factory=list)
    suggested_rewrite: str | None = None
    proposed_learning: str | None = None


class GeneratedDraft(BaseModel):
    headline: str = ""
    body: str = ""
    thread_posts: list[str] = Field(default_factory=list)  # for x_thread
    subreddit: str | None = None
    cta: str = ""
    hashtags: list[str] = Field(default_factory=list)
    dna_trace: list[str] = Field(default_factory=list)  # explicit rules/tokens applied
    reel_id: str | None = None  # linked VectorReel ID when channel == "vectorreel"
    carousel_id: str | None = None  # linked CarouselProject ID when channel == "ig_carousel"
    generated_at: str = ""


class ScheduledContentItem(BaseModel):
    id: str  # e.g. "sched:01"
    week: int = 1
    day_label: str = "Mon"
    month_day: int = 1  # 1..28 day slot (legacy fallback)
    date_label: str = "Day 1"
    scheduled_date: str | None = None  # YYYY-MM-DD real calendar date
    scheduled_time: str = ""  # HH:MM (24h local time)
    timezone: str = "Europe/Berlin"
    channel: ContentChannel = "x_thread"
    target_platform: str | None = None
    campaign_name: str | None = None
    title: str
    pillar_id: str = ""
    audience_id: str = ""
    tone: str = ""
    mood: MoodId = "curious"
    target_subreddit: str | None = None
    hook: str = ""
    generation_prompt: str = ""
    rationale: str = ""
    competitive_edge: str = ""
    tags: list[str] = Field(default_factory=list)
    wiki_links: list[str] = Field(default_factory=list)
    status: ContentStatus = "planned"
    stale_reason: str | None = None
    draft: GeneratedDraft | None = None
    brand_fit: BrandFitVerdict | None = None
    auto_posted_zernio_id: str | None = None
    auto_posted_at: str | None = None
    auto_posted_scheduled_for: str | None = None
    auto_posted_platforms: list[str] = Field(default_factory=list)
    include_outro: bool = False
    outro_cta: str = ""


class CompetitorPopularPost(BaseModel):
    title: str
    platform: str = "Web"
    url: str | None = None
    engagement_note: str = ""
    why_it_worked: str = ""
    our_spin: str = ""


class CompetitorProfile(BaseModel):
    id: str
    name: str
    url: str | None = None
    summary: str = ""
    positioning: str = ""
    winning_formats: list[str] = Field(default_factory=list)
    best_content_angles: list[str] = Field(default_factory=list)
    popular_posts: list[CompetitorPopularPost] = Field(default_factory=list)
    strengths: list[str] = Field(default_factory=list)
    weaknesses: list[str] = Field(default_factory=list)
    category_cliche: str = ""
    our_counter_angle: str = ""
    source_urls: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)


class CompetitorAnalysisResponse(BaseModel):
    query: str
    brand_name: str = ""
    category: str = ""
    whitespace_summary: str = ""
    top_demand_signals: list[str] = Field(default_factory=list)
    cliches_to_break: list[str] = Field(default_factory=list)
    competitors: list[CompetitorProfile] = Field(default_factory=list)
    sources: list[BrandSource] = Field(default_factory=list)


class Exemplar(BaseModel):
    id: str
    title: str
    channel: ContentChannel = "x_thread"
    excerpt: str
    why_it_works: str
    tags: list[str] = Field(default_factory=list)
    wiki_links: list[str] = Field(default_factory=lambda: ["wiki:exemplars"])


class BrandSource(BaseModel):
    id: str
    kind: Literal["url", "description", "notes", "research"] = "description"
    title: str
    url: str | None = None
    excerpt: str = ""
    captured_at: str = ""


class WikiLogEntry(BaseModel):
    id: str
    timestamp: str
    actor: str = "fab16-compiler"
    action: str
    target_id: str = ""
    summary: str


class BrandBrain(BaseModel):
    id: str
    slug: str
    name: str
    owner_id: str | None = None
    org_id: str | None = None
    domain_url: str | None = None
    category: str = ""
    created_at: str
    updated_at: str
    status: Literal["building", "ready", "error"] = "ready"
    progress_pct: int = 100
    progress_message: str = "Brand Brain ready"
    error: str | None = None
    is_demo: bool = False
    sections: BrandSections = Field(default_factory=BrandSections)
    tokens: BrandTokens = Field(default_factory=BrandTokens)
    wiki_pages: list[WikiPage] = Field(default_factory=list)
    pending_patches: list[WikiPatchProposal] = Field(default_factory=list)
    audiences: list[AudienceSegment] = Field(default_factory=list)
    pillars: list[ContentPillar] = Field(default_factory=list)
    channels: list[ChannelPlaybook] = Field(default_factory=list)
    competitors: list[CompetitorProfile] = Field(default_factory=list)
    competitor_summary: str = ""
    competitor_scanned_at: str | None = None
    competitor_sources_count: int = 0
    auto_post_enabled: bool = False
    schedule: list[ScheduledContentItem] = Field(default_factory=list)
    exemplars: list[Exemplar] = Field(default_factory=list)
    sources: list[BrandSource] = Field(default_factory=list)
    changelog: list[WikiLogEntry] = Field(default_factory=list)


# --- Knowledge Graph API Payload ---

class GraphNode(BaseModel):
    id: str
    label: str
    sublabel: str = ""
    kind: Literal["identity", "wiki", "pillar", "audience", "channel", "schedule", "memory"]
    column: int  # 0 = Identity/Wiki, 1 = Strategy, 2 = Schedule
    status: str = "ready"
    channel: str | None = None
    tags: list[str] = Field(default_factory=list)
    accent: str | None = None
    ref_id: str = ""


class GraphEdge(BaseModel):
    id: str
    source: str
    target: str
    relation: str = "guides"
    tags: list[str] = Field(default_factory=list)


class TagSummary(BaseModel):
    tag: str
    count: int
    schedule_count: int
    wiki_count: int


class KnowledgeGraphPayload(BaseModel):
    brand_id: str
    nodes: list[GraphNode] = Field(default_factory=list)
    edges: list[GraphEdge] = Field(default_factory=list)
    tags: list[TagSummary] = Field(default_factory=list)
    backlinks: dict[str, list[dict[str, str]]] = Field(default_factory=dict)


# --- Onboarding & API Request Schemas ---

class IntakeQuestionOption(BaseModel):
    id: str
    label: str
    preview: str = ""
    swatches: list[str] = Field(default_factory=list)
    hint: str = ""


class IntakeQuestion(BaseModel):
    id: str
    kind: Literal["voice_sample", "visual_gravity", "anti_cliche", "channels", "text"] = "voice_sample"
    question: str
    why_asking: str = ""
    multi_select: bool = False
    options: list[IntakeQuestionOption] = Field(default_factory=list)


class IntakeAnalyzeRequest(BaseModel):
    input_text: str = Field(..., min_length=2, max_length=2000)
    url: str | None = None


class IntakeAnalyzeResponse(BaseModel):
    inferred_name: str
    inferred_category: str
    input_richness: Literal["rich", "partial", "sparse"]
    needs_followup: bool
    summary: str
    detected_url: str | None = None
    detected_colors: list[str] = Field(default_factory=list)
    questions: list[IntakeQuestion] = Field(default_factory=list)


class BlueprintPillarPreview(BaseModel):
    name: str
    thesis: str
    tags: list[str] = Field(default_factory=list)


class BlueprintAnglePreview(BaseModel):
    channel: ContentChannel
    title: str
    hook: str


class BrandBlueprint(BaseModel):
    name: str
    category: str
    domain_url: str | None = None
    llm_take: str = Field(
        description="Concise 2-sentence Brand Director take on this brand's sharpest edge."
    )
    tokens: BrandTokens
    planned_pillars: list[BlueprintPillarPreview] = Field(default_factory=list)
    selected_channels: list[ContentChannel] = Field(
        default_factory=lambda: ["vectorreel", "ig_carousel", "x_thread", "linkedin", "reddit", "article"]
    )
    preview_angles: list[BlueprintAnglePreview] = Field(default_factory=list)
    competitors: list[CompetitorProfile] = Field(default_factory=list)
    whitespace_summary: str = ""
    extracted_live_colors: list[str] = Field(default_factory=list)
    research_summary: str = ""
    sources: list[BrandSource] = Field(default_factory=list)
    revision: int = 1
    adjustment_summary: str = ""


class CompetitorAnalyzeRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=1000)
    url: str | None = None


class BatchGenerateRequest(BaseModel):
    item_ids: list[str] = Field(..., min_length=1)


class BlueprintDraftRequest(BaseModel):
    name: str | None = None
    input_text: str = Field(..., min_length=2, max_length=3000)
    url: str | None = None
    answers: dict[str, Any] = Field(default_factory=dict)
    selected_channels: list[ContentChannel] = Field(
        default_factory=lambda: ["vectorreel", "ig_carousel", "x_thread", "linkedin", "reddit", "article"]
    )


class BlueprintRefineRequest(BaseModel):
    blueprint: BrandBlueprint
    adjustment_prompt: str = Field(..., min_length=2, max_length=1500)


class CreateBrandRequest(BaseModel):
    name: str | None = None
    input_text: str = Field(..., min_length=2, max_length=3000)
    url: str | None = None
    answers: dict[str, Any] = Field(default_factory=dict)
    selected_channels: list[ContentChannel] = Field(
        default_factory=lambda: ["vectorreel", "ig_carousel", "x_thread", "linkedin", "reddit", "article"]
    )
    approved_blueprint: BrandBlueprint | None = None


class UpdateIdentityRequest(BaseModel):
    name: str | None = None
    logo_url: str | None = None
    tagline: str | None = None
    positioning: str | None = None
    one_liner: str | None = None
    we_are: list[str] | None = None
    we_are_never: list[str] | None = None
    colors: list[ColorRole] | None = None
    typography: TypographySpec | None = None
    motion_sonic: MotionSonicSpec | None = None
    voice: VoiceLanguageSpec | None = None
    anti_patterns: list[AntiPattern] | None = None
    actor: str = "human"


class TriageDecisionRequest(BaseModel):
    decision: Literal["keep", "quarantine"]


class UpdateWikiPageRequest(BaseModel):
    title: str | None = None
    summary: str | None = None
    content_md: str | None = None
    tags: list[str] | None = None
    links: list[str] | None = None
    actor: str = "human"


class WikiInstructRequest(BaseModel):
    instruction: str = Field(..., min_length=3, max_length=1200)
    target_wiki_id: str | None = None
    mode: Literal["apply", "propose"] = "apply"
    actor: str = "human"


class PatchDecisionRequest(BaseModel):
    decision: Literal["approve", "reject"]


class UpsertPillarRequest(BaseModel):
    id: str | None = None
    name: str
    thesis: str
    angle_examples: list[str] = Field(default_factory=list)
    proof_style: str = ""
    tags: list[str] = Field(default_factory=list)


class UpsertChannelRequest(BaseModel):
    id: str | None = None
    channel: ContentChannel
    label: str
    cadence: str = "2x / week"
    posture: str = ""
    format_rules: list[str] = Field(default_factory=list)
    avoid_rules: list[str] = Field(default_factory=list)
    suggested_communities: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)


class UpsertScheduleItemRequest(BaseModel):
    id: str | None = None
    week: int = 1
    day_label: str = "Mon"
    month_day: int | None = None
    date_label: str = "Day 1"
    scheduled_date: str | None = None
    scheduled_time: str | None = None
    timezone: str | None = None
    channel: ContentChannel = "x_thread"
    target_platform: str | None = None
    campaign_name: str | None = None
    title: str
    pillar_id: str = ""
    audience_id: str = ""
    tone: str = ""
    mood: MoodId = "curious"
    target_subreddit: str | None = None
    hook: str = ""
    generation_prompt: str = ""
    rationale: str = ""
    competitive_edge: str = ""
    tags: list[str] = Field(default_factory=list)
    wiki_links: list[str] = Field(default_factory=list)
    status: ContentStatus | None = None
    include_outro: bool | None = None
    outro_cta: str | None = None


class CreateCampaignRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    goal: str = Field(default="", max_length=1200)
    start_date: str = Field(..., min_length=8, max_length=20)
    duration_days: int = Field(default=14, ge=2, le=60)
    channels: list[ContentChannel] = Field(default_factory=lambda: ["vectorreel", "ig_carousel", "linkedin_carousel"])
    target_platforms: list[str] = Field(default_factory=list)
    cadence: Literal["light", "balanced", "intensive"] = "balanced"
    posts_count: int | None = Field(default=None, ge=2, le=28)
    outro_mode: Literal["smart", "all", "none"] = "smart"
    outro_cta: str = ""
    clear_overlapping: bool = False
    timezone: str = "Europe/Berlin"


class ToggleItemOutroRequest(BaseModel):
    include_outro: bool
    outro_cta: str | None = None


class ToggleAutoPostRequest(BaseModel):
    enabled: bool
    timezone: str = "Europe/Berlin"


class JudgeContentRequest(BaseModel):
    content: str = Field(..., min_length=5, max_length=8000)
    channel: ContentChannel = "x_thread"
    include_rewrite: bool = True


class RegenerateComponentRequest(BaseModel):
    kind: Literal["identity", "wiki_page", "strategy", "schedule", "pillar", "schedule_item"]
    target_id: str | None = None
    instruction: str = ""
