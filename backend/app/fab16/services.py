from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta, timezone
import re
import uuid
from typing import Any
from zoneinfo import ZoneInfo

from app.fab16.ai_svc import (
    analyze_competitors_ai,
    analyze_intake,
    draft_brand_blueprint,
    fetch_brand_logo,
    gather_brand_research,
    generate_text_draft,
    instruct_wiki,
    judge_brand_fit,
    lint_brand_wiki,
    refine_brand_blueprint,
    regenerate_schedule_item_ai,
    synthesize_campaign,
    synthesize_identity,
    synthesize_schedule,
    synthesize_wiki_and_strategy,
)
from app.fab16.graph_svc import (
    build_knowledge_graph,
    extract_wikilinks,
    mark_dependent_schedules_stale,
    normalize_tag,
)
from app.fab16.models import (
    AntiPattern,
    BatchGenerateRequest,
    BlueprintDraftRequest,
    BlueprintRefineRequest,
    BrandBrain,
    BrandBlueprint,
    BrandSections,
    BrandSource,
    ChannelPlaybook,
    CompetitorAnalysisResponse,
    CompetitorAnalyzeRequest,
    ContentChannel,
    ContentPillar,
    CreateBrandRequest,
    CreateCampaignRequest,
    GeneratedDraft,
    JudgeContentRequest,
    KnowledgeGraphPayload,
    PatchDecisionRequest,
    RegenerateComponentRequest,
    ScheduledContentItem,
    SectionState,
    ToggleAutoPostRequest,
    ToggleItemOutroRequest,
    TriageDecisionRequest,
    UpdateIdentityRequest,
    UpdateWikiPageRequest,
    UpsertChannelRequest,
    UpsertPillarRequest,
    UpsertScheduleItemRequest,
    WikiInstructRequest,
    WikiLogEntry,
    WikiPage,
    WikiPatchProposal,
)
from app.fab16.seeds import ensure_demo_brands
from app.fab16.storage import (
    compile_skill_md,
    compile_wiki_index_md,
    delete_brand_storage,
    get_brand_lock,
    list_brands,
    load_brand,
    now_iso,
    save_brand,
)


def _slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower().strip()).strip("-")
    return (s[:28] or "brand") + "-" + uuid.uuid4().hex[:5]


def _append_log(brand: BrandBrain, actor: str, action: str, target_id: str, summary: str) -> None:
    brand.changelog.insert(
        0,
        WikiLogEntry(
            id=f"log:{uuid.uuid4().hex[:8]}",
            timestamp=now_iso(),
            actor=actor,
            action=action,
            target_id=target_id,
            summary=summary,
        ),
    )
    brand.changelog = brand.changelog[:60]


CHANNEL_BEST_PRACTICES: dict[str, dict[str, Any]] = {
    "vectorreel": {
        "cadence": "3-5x / week",
        "peak_times": ["18:00", "12:00", "19:30"],
        "best_weekdays": [1, 3, 5, 6],  # Tue, Thu, Sat, Sun
        "rationale": "Short-form video (Instagram Reels & YouTube Shorts) peaks during lunch scroll (12:00) and evening wind-down (18:00-19:30).",
    },
    "ig_carousel": {
        "cadence": "3-4x / week",
        "peak_times": ["11:30", "17:30", "20:00"],
        "best_weekdays": [0, 2, 4, 6],  # Mon, Wed, Fri, Sun
        "rationale": "Swipeable Instagram carousels (memes, comics, image stories + music) earn highest saves mid-morning (11:30) and early evening (17:30).",
    },
    "linkedin_carousel": {
        "cadence": "2-3x / week",
        "peak_times": ["08:30", "10:30", "12:00"],
        "best_weekdays": [1, 2, 3],  # Tue, Wed, Thu
        "rationale": "LinkedIn PDF document carousels earn peak saves and comments Tue-Thu morning (08:30-10:30) with strong hook copy.",
    },
    "x_thread": {
        "cadence": "3-5x / week",
        "peak_times": ["09:00", "12:30", "17:00"],
        "best_weekdays": [1, 2, 3],  # Tue, Wed, Thu
        "rationale": "Threads outperform during morning news checks (09:00) and midday breaks (12:30).",
    },
    "linkedin": {
        "cadence": "2-3x / week",
        "peak_times": ["08:30", "10:30", "12:00"],
        "best_weekdays": [1, 2, 3],  # Tue, Wed, Thu (avoid weekends)
        "rationale": "Professional feeds peak Tue-Thu at workday start (08:30) and mid-morning (10:30).",
    },
    "reddit": {
        "cadence": "1-2x / week",
        "peak_times": ["10:00", "14:00", "18:00"],
        "best_weekdays": [3, 4, 6],  # Thu, Fri, Sun
        "rationale": "Community threads rise fastest in late morning or EU afternoon / US East morning overlap.",
    },
    "article": {
        "cadence": "1-2x / week",
        "peak_times": ["09:30", "11:00"],
        "best_weekdays": [1, 2],  # Tue, Wed
        "rationale": "Deep-read essays earn highest saves and newsletter opens mid-morning Tue-Wed.",
    },
}

CHANNEL_ZERNIO_PLATFORMS: dict[str, list[str]] = {
    "vectorreel": [
        "instagram",
        "youtube",
        "tiktok",
        "linkedin",
        "twitter",
        "facebook",
        "threads",
        "bluesky",
        "pinterest",
    ],
    "ig_carousel": [
        "instagram",
        "facebook",
        "threads",
        "linkedin",
    ],
    "linkedin_carousel": ["linkedin"],
    "x_thread": ["twitter"],
    "linkedin": ["linkedin"],
    "reddit": ["reddit"],
    "article": ["linkedin", "twitter", "bluesky", "threads"],
}

_WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
_DAY_OFFSET_MAP = {"Mon": 0, "Tue": 1, "Wed": 2, "Thu": 3, "Fri": 4, "Sat": 5, "Sun": 6}
_TIME_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


def _parse_iso_date(val: str | None) -> date | None:
    if not val:
        return None
    try:
        return date.fromisoformat(val.strip()[:10])
    except ValueError:
        return None


def _default_peak_time(channel: str, index: int = 0) -> str:
    bp = CHANNEL_BEST_PRACTICES.get(channel) or CHANNEL_BEST_PRACTICES["x_thread"]
    times = bp["peak_times"]
    return times[index % len(times)]


def _format_schedule_date_label(d: date, time_str: str) -> str:
    return f"{d.strftime('%b')} {d.day} · {time_str}"


def ensure_schedule_dates_and_times(
    brand: BrandBrain,
    reference_date: date | None = None,
) -> bool:
    """Guarantee every scheduled item has a real YYYY-MM-DD date and best-practice HH:MM time."""
    if not brand.schedule:
        return False
    today = reference_date or date.today()
    monday_this_week = today - timedelta(days=today.weekday())
    changed = False
    used_day_counts: dict[str, int] = {}
    channel_seen_counts: dict[str, int] = {}

    # Seed counts from items that already have valid real dates
    for item in brand.schedule:
        parsed = _parse_iso_date(item.scheduled_date)
        if parsed:
            k = parsed.isoformat()
            used_day_counts[k] = used_day_counts.get(k, 0) + 1

    for idx, item in enumerate(brand.schedule):
        ch = item.channel
        ch_idx = channel_seen_counts.get(ch, 0)
        channel_seen_counts[ch] = ch_idx + 1
        bp = CHANNEL_BEST_PRACTICES.get(ch) or CHANNEL_BEST_PRACTICES["x_thread"]

        parsed = _parse_iso_date(item.scheduled_date)
        if parsed is None:
            # Map legacy week/month_day slots cleanly onto real upcoming calendar dates following best-practice days
            wk = max(1, min(6, item.week or 1)) - 1
            best_wds: list[int] = bp["best_weekdays"]
            pref_wd = _DAY_OFFSET_MAP.get((item.day_label or "")[:3].title(), best_wds[ch_idx % len(best_wds)])
            # For LinkedIn avoid weekends automatically when backfilling
            if ch == "linkedin" and pref_wd >= 5:
                pref_wd = best_wds[ch_idx % len(best_wds)]
            candidate = monday_this_week + timedelta(days=wk * 7 + pref_wd)
            # Push past dates forward into today/upcoming weeks so legacy schedules appear cleanly ahead
            while candidate < today:
                candidate += timedelta(days=7)
            # Avoid crowding >2 items on a single calendar day
            guard = 0
            while used_day_counts.get(candidate.isoformat(), 0) >= 2 and guard < 28:
                candidate += timedelta(days=1)
                if ch == "linkedin" and candidate.weekday() >= 5:
                    candidate += timedelta(days=7 - candidate.weekday())
                guard += 1
            parsed = candidate
            item.scheduled_date = parsed.isoformat()
            used_day_counts[item.scheduled_date] = used_day_counts.get(item.scheduled_date, 0) + 1
            changed = True

        if not item.scheduled_time or not _TIME_RE.match(item.scheduled_time.strip()):
            item.scheduled_time = _default_peak_time(ch, ch_idx)
            changed = True

        if not item.timezone:
            item.timezone = "Europe/Berlin"
            changed = True

        expected_day_label = _WEEKDAY_NAMES[parsed.weekday()]
        expected_date_label = _format_schedule_date_label(parsed, item.scheduled_time)
        expected_week = max(1, min(6, ((parsed - monday_this_week).days // 7) + 1))
        if item.day_label != expected_day_label:
            item.day_label = expected_day_label
            changed = True
        if item.month_day != parsed.day:
            item.month_day = parsed.day
            changed = True
        if item.date_label != expected_date_label:
            item.date_label = expected_date_label
            changed = True
        if item.week != expected_week:
            item.week = expected_week
            changed = True

    return changed


def reconcile_schedule_generation_states(brand: BrandBrain) -> bool:
    """Sync schedule item statuses against live ReelProject / CarouselProject state on disk."""
    from app.services.carousel_svc import load_carousel
    from app.services.pipeline import load_reel

    changed = False
    for item in brand.schedule:
        draft = item.draft
        if not draft:
            continue
        if draft.reel_id:
            reel = load_reel(draft.reel_id)
            if not reel:
                continue
            if reel.status == "ready":
                if item.status != "ready":
                    item.status = "ready"
                    changed = True
                if reel.title and draft.headline != reel.title:
                    draft.headline = reel.title
                    changed = True
                real_body = (reel.social_caption or reel.viral_hook or reel.title or "").strip()
                if real_body and draft.body != real_body:
                    draft.body = real_body
                    changed = True
                if reel.hashtags and draft.hashtags != list(reel.hashtags):
                    draft.hashtags = list(reel.hashtags)
                    changed = True
            elif reel.status == "error":
                item.status = "planned"
                item.stale_reason = f"Video generation failed: {(reel.error or 'error')[:120]}"
                item.draft = None
                changed = True
            else:
                if item.status != "generating":
                    item.status = "generating"
                    changed = True
        elif draft.carousel_id:
            car = load_carousel(draft.carousel_id)
            if not car:
                continue
            if car.status == "ready":
                if item.status != "ready":
                    item.status = "ready"
                    changed = True
                if car.title and draft.headline != car.title:
                    draft.headline = car.title
                    changed = True
                if car.caption and draft.body != car.caption:
                    draft.body = car.caption
                    changed = True
                if car.hashtags and draft.hashtags != list(car.hashtags):
                    draft.hashtags = list(car.hashtags)
                    changed = True
            elif car.status == "error":
                item.status = "planned"
                item.stale_reason = f"Carousel generation failed: {(car.error or 'error')[:120]}"
                item.draft = None
                changed = True
            else:
                if item.status != "generating":
                    item.status = "generating"
                    changed = True
    return changed


def sync_brand_item_for_reel(reel_id: str) -> None:
    """When a VectorReel finishes (ready or error), update any linked Fab16 schedule item & broadcast SSE."""
    if not reel_id:
        return
    try:
        for b in list_brands(limit=100):
            if any(s.draft and s.draft.reel_id == reel_id for s in b.schedule):
                if reconcile_schedule_generation_states(b):
                    save_brand(b)
    except Exception:
        pass


def get_all_brands(limit: int = 30) -> list[BrandBrain]:
    ensure_demo_brands()
    brands = list_brands(limit=limit)
    for b in brands:
        c1 = ensure_schedule_dates_and_times(b)
        c2 = reconcile_schedule_generation_states(b)
        if c1 or c2:
            save_brand(b)
    return brands


def get_brand_or_raise(brand_id: str) -> BrandBrain:
    ensure_demo_brands()
    b = load_brand(brand_id)
    if not b:
        raise KeyError(f"Brand '{brand_id}' not found")
    c1 = ensure_schedule_dates_and_times(b)
    c2 = reconcile_schedule_generation_states(b)
    if c1 or c2:
        save_brand(b)
    return b


async def run_intake_analysis(input_text: str, url: str | None = None):
    return await analyze_intake(input_text=input_text, url=url)


async def run_blueprint_draft(req: BlueprintDraftRequest) -> BrandBlueprint:
    return await draft_brand_blueprint(
        name_hint=req.name,
        input_text=req.input_text,
        url=req.url,
        answers=req.answers,
        selected_channels=req.selected_channels,
    )


async def run_blueprint_refine(req: BlueprintRefineRequest) -> BrandBlueprint:
    return await refine_brand_blueprint(
        blueprint=req.blueprint,
        adjustment_prompt=req.adjustment_prompt,
    )


async def run_competitor_analysis(req: CompetitorAnalyzeRequest) -> CompetitorAnalysisResponse:
    return await analyze_competitors_ai(query=req.query, url=req.url)


def _build_competitor_wiki_page(brand: BrandBrain, ts: str) -> WikiPage:
    blocks = []
    if brand.competitor_summary:
        blocks.append(f"> **Market Whitespace (Scanned with Tavily):** {brand.competitor_summary}")
    for c in brand.competitors:
        formats = ", ".join(c.winning_formats) or "Editorial"
        angles = "; ".join(c.best_content_angles) or "Product positioning"
        posts_md = ""
        if c.popular_posts:
            posts_lines = "\n".join(
                f"  - **{pp.platform}:** {pp.title}" + (f" — *{pp.why_it_worked}*" if pp.why_it_worked else "")
                for pp in c.popular_posts[:3]
            )
            posts_md = f"\n- **Popular Posts:**\n{posts_lines}"
        blocks.append(
            f"## {c.name}\n"
            + (f"{c.summary}\n" if c.summary else "")
            + f"- **Positioning:** {c.positioning}\n"
            + f"- **Winning Formats:** {formats}\n"
            + f"- **Demand Signals:** {angles}{posts_md}\n"
            + f"- **Cliché to Break:** {c.category_cliche}\n"
            + f"- **Our Counter-Angle:** {c.our_counter_angle}"
        )
    body = "# Competitor & Content Intelligence\n\n" + ("\n\n".join(blocks) if blocks else "Run Competitor Analysis to populate.")
    body += "\n\nCross-references: [[wiki:anti-patterns]] · [[wiki:content-pillars]] · [[wiki:channels]]"
    return WikiPage(
        id="wiki:competitor-intel",
        slug="competitor-intel",
        layer="strategy",
        title="Competitor Intelligence",
        summary=f"Analyzed {len(brand.competitors)} competitors via Tavily to adapt winning formats and counter clichés.",
        content_md=body,
        tags=["competitors", "benchmarks", "anti-hype"],
        links=["wiki:anti-patterns", "wiki:content-pillars", "wiki:channels"],
        status="ready",
        updated_at=ts,
        updated_by="fab16-competitor-intel",
    )


async def refresh_brand_logo(brand_id: str, url: str | None = None, actor: str = "human") -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    target_url = (url or brand.domain_url or "").strip()
    if not target_url:
        raise ValueError("Provide a website URL to pull the brand logo")
    logo_url, logo_svg = await fetch_brand_logo(target_url)
    async with get_brand_lock(brand.id):
        if url and url.strip():
            brand.domain_url = target_url if target_url.startswith(("http://", "https://")) else f"https://{target_url}"
        if logo_url:
            brand.tokens.logo_url = logo_url
        if logo_svg:
            brand.tokens.logo_svg = logo_svg
        _append_log(brand, actor, "pull_logo", "identity", f"Pulled brand logo from {target_url}")
        save_brand(brand)
    return brand


async def refresh_brand_competitors(brand_id: str, query: str | None = None, actor: str = "human") -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    if query and query.strip():
        q = query.strip()
    else:
        one_liner = brand.tokens.one_liner or brand.tokens.tagline or ""
        q = f"{brand.name} — {brand.category}. {one_liner}".strip()
    comp_res = await analyze_competitors_ai(q, brand.domain_url)
    async with get_brand_lock(brand.id):
        ts = now_iso()
        brand.competitors = comp_res.competitors
        brand.competitor_summary = comp_res.whitespace_summary
        brand.competitor_scanned_at = ts
        brand.competitor_sources_count = len(comp_res.sources)
        comp_page = _build_competitor_wiki_page(brand, ts)
        idx = next((i for i, w in enumerate(brand.wiki_pages) if w.id == "wiki:competitor-intel"), None)
        if idx is not None:
            brand.wiki_pages[idx] = comp_page
        else:
            brand.wiki_pages.append(comp_page)
        for s in comp_res.sources[:8]:
            if not any(existing.url == s.url for existing in brand.sources):
                brand.sources.append(s)
        _append_log(
            brand,
            actor,
            "competitor_analysis",
            "wiki:competitor-intel",
            f"Deep-scanned {len(brand.competitors)} competitors & popular posts via Tavily ({len(comp_res.sources)} sources)",
        )
        save_brand(brand)
    return brand


async def _run_brand_build_pipeline(brand: BrandBrain, req: CreateBrandRequest) -> None:
    lock = get_brand_lock(brand.id)
    try:
        bp = req.approved_blueprint
        if bp is not None:
            # Fast-track Stage 1 directly from the user-approved Blueprint Summary!
            research_text = bp.research_summary or f"Brand brief: {req.input_text}"
            if bp.planned_pillars:
                pillars_hint = "\n".join(
                    f"- Planned Pillar: {p.name} — {p.thesis} (tags: {p.tags})"
                    for p in bp.planned_pillars
                )
                research_text = (
                    f"[User-Approved Director Take]\n{bp.llm_take}\n\n"
                    f"[User-Approved Content Pillars]\n{pillars_hint}\n\n"
                    f"{research_text}"
                )
            async with lock:
                ts = now_iso()
                brand.name = bp.name or brand.name
                brand.category = bp.category or brand.category
                brand.domain_url = bp.domain_url or brand.domain_url
                brand.tokens = bp.tokens
                brand.competitors = bp.competitors or []
                brand.sources = bp.sources or brand.sources
                has_triage = any(t.decision == "pending" for t in brand.tokens.triage_findings)
                brand.sections.identity = SectionState(
                    status="needs_review" if has_triage else "ready",
                    message=(
                        f"Locked from approved Blueprint v{bp.revision} ({len(brand.tokens.triage_findings)} triage items)"
                        if has_triage
                        else f"Locked from approved Blueprint v{bp.revision}"
                    ),
                    updated_at=ts,
                )
                brand.sections.wiki = SectionState(
                    status="generating", message="Compiling cross-linked LLM Wiki pages...", updated_at=ts
                )
                brand.sections.strategy = SectionState(
                    status="generating", message="Designing audiences, pillars & channel playbooks...", updated_at=ts
                )
                brand.sections.schedule = SectionState(status="pending", message="Queued...", updated_at=ts)
                brand.sections.graph = SectionState(status="pending", message="Queued...", updated_at=ts)
                brand.progress_pct = 48
                brand.progress_message = f"Blueprint v{bp.revision} locked — compiling LLM Wiki & Brand Strategy..."
                _append_log(
                    brand,
                    "human-approved-blueprint",
                    "lock_identity",
                    "identity",
                    f"Locked Identity from approved Blueprint v{bp.revision} for {brand.name}",
                )
                save_brand(brand)
        else:
            # Stage 1: Research + Brand Identity & Tokens (direct creation fallback)
            async with lock:
                brand.sections.identity = SectionState(
                    status="generating", message="Extracting signals & codifying brand taste...", updated_at=now_iso()
                )
                brand.sections.wiki = SectionState(status="pending", message="Waiting for identity tokens...", updated_at=now_iso())
                brand.sections.strategy = SectionState(status="pending", message="Queued...", updated_at=now_iso())
                brand.sections.schedule = SectionState(status="pending", message="Queued...", updated_at=now_iso())
                brand.sections.graph = SectionState(status="pending", message="Queued...", updated_at=now_iso())
                brand.progress_pct = 15
                brand.progress_message = "Researching domain & codifying Brand Identity..."
                save_brand(brand)

            research_text, url_signals, sources_meta = await gather_brand_research(req.input_text, req.url)
            id_out = await synthesize_identity(
                name_hint=req.name,
                input_text=req.input_text,
                answers=req.answers,
                url_signals=url_signals,
                research_text=research_text,
            )

            async with lock:
                brand.name = id_out.brand_name or brand.name
                brand.category = id_out.category or brand.category
                brand.tokens = id_out.tokens
            if url_signals.get("logo_url") and not brand.tokens.logo_url:
                brand.tokens.logo_url = str(url_signals["logo_url"])
            if url_signals.get("logo_svg") and not brand.tokens.logo_svg:
                brand.tokens.logo_svg = str(url_signals["logo_svg"])
                if url_signals.get("url") and not brand.domain_url:
                    brand.domain_url = url_signals["url"]
                brand.sources = [
                    BrandSource(
                        id=f"src:{uuid.uuid4().hex[:6]}",
                        kind="url" if brand.domain_url else "description",
                        title=brand.domain_url or "Founder onboarding brief",
                        url=brand.domain_url,
                        excerpt=req.input_text[:320],
                        captured_at=now_iso(),
                    )
                ] + [
                    BrandSource(
                        id=f"src:{uuid.uuid4().hex[:6]}",
                        kind="research",
                        title=s["title"][:100],
                        url=s["url"],
                        excerpt=s["snippet"][:220],
                        captured_at=now_iso(),
                    )
                    for s in sources_meta[:3]
                ]
                has_triage = any(t.decision == "pending" for t in brand.tokens.triage_findings)
                brand.sections.identity = SectionState(
                    status="needs_review" if has_triage else "ready",
                    message=(
                        f"{len(brand.tokens.triage_findings)} Taste Triage calls ready for review"
                        if has_triage
                        else "Identity tokens & voice DNA locked"
                    ),
                    updated_at=now_iso(),
                )
                brand.sections.wiki = SectionState(
                    status="generating", message="Compiling cross-linked LLM Wiki pages...", updated_at=now_iso()
                )
                brand.sections.strategy = SectionState(
                    status="generating", message="Designing audiences, pillars & channel playbooks...", updated_at=now_iso()
                )
                brand.progress_pct = 52
                brand.progress_message = "Compiling LLM Wiki & Brand Strategy..."
                _append_log(brand, "fab16-compiler", "synthesize_identity", "identity", f"Codified tokens & voice DNA for {brand.name}")
                save_brand(brand)

        # Stage 2: Interlinked LLM Wiki + Strategy
        channels = (bp.selected_channels if bp and bp.selected_channels else req.selected_channels) or [
            "vectorreel",
            "ig_carousel",
            "x_thread",
            "linkedin",
            "reddit",
            "article",
        ]
        ws_out = await synthesize_wiki_and_strategy(brand, channels, research_text)

        async with lock:
            ts = now_iso()
            for p in ws_out.wiki_pages:
                p.updated_at = ts
                p.updated_by = "fab16-compiler"
                p.status = "ready"
                p.tags = sorted({normalize_tag(t) for t in p.tags if normalize_tag(t)})
            brand.wiki_pages = ws_out.wiki_pages
            if brand.competitors and not any(w.id == "wiki:competitor-intel" for w in brand.wiki_pages):
                brand.wiki_pages.append(_build_competitor_wiki_page(brand, ts))
            brand.audiences = ws_out.audiences
            brand.pillars = ws_out.pillars
            brand.channels = ws_out.channels
            brand.exemplars = ws_out.exemplars

            brand.sections.wiki = SectionState(
                status="ready", message=f"{len(brand.wiki_pages)} interlinked LLM Wiki pages compiled", updated_at=ts
            )
            brand.sections.strategy = SectionState(
                status="ready",
                message=f"{len(brand.pillars)} pillars & {len(brand.channels)} channel playbooks active",
                updated_at=ts,
            )
            brand.sections.schedule = SectionState(
                status="generating", message="Building 2-week ready-to-generate schedule...", updated_at=ts
            )
            brand.sections.graph = SectionState(
                status="generating", message="Indexing interlocking nodes & tags...", updated_at=ts
            )
            brand.progress_pct = 78
            brand.progress_message = "Preparing Content Schedule & Knowledge Graph..."
            _append_log(brand, "fab16-compiler", "compile_wiki", "wiki", f"Compiled {len(brand.wiki_pages)} wiki pages and {len(brand.pillars)} strategy pillars")
            save_brand(brand)

        # Stage 3: Ready-to-Generate Content Schedule
        sched_out = await synthesize_schedule(brand, channels)
        valid_wiki_ids = {w.id for w in brand.wiki_pages}

        async with lock:
            ts = now_iso()
            for idx, item in enumerate(sched_out.items):
                if not item.id:
                    item.id = f"sched:{idx + 1:02d}"
                item.tags = sorted({normalize_tag(t) for t in item.tags if normalize_tag(t)})
                item.wiki_links = [w for w in item.wiki_links if w in valid_wiki_ids] or [
                    w for w in ("wiki:voice-and-language", "wiki:content-pillars", "wiki:channels") if w in valid_wiki_ids
                ]
                item.status = "planned"
            brand.schedule = sched_out.items
            ensure_schedule_dates_and_times(brand)
            brand.sections.schedule = SectionState(
                status="ready", message=f"{len(brand.schedule)} ready-to-generate items scheduled", updated_at=ts
            )
            brand.sections.graph = SectionState(
                status="ready", message="Knowledge Graph live & synced", updated_at=ts
            )
            brand.status = "ready"
            brand.progress_pct = 100
            brand.progress_message = "Brand Brain compiled and ready to deploy"
            _append_log(brand, "fab16-scheduler", "create_schedule", "schedule", f"Scheduled {len(brand.schedule)} multi-channel items linked to Brand Wiki")
            save_brand(brand)

    except Exception as exc:
        async with lock:
            brand.status = "error"
            brand.error = str(exc)
            brand.progress_message = f"Build error: {exc}"
            for sec_name in ("identity", "wiki", "strategy", "schedule", "graph"):
                sec: SectionState = getattr(brand.sections, sec_name)
                if sec.status == "generating":
                    sec.status = "error"
                    sec.message = str(exc)[:140]
            save_brand(brand)


async def create_brand_brain(
    req: CreateBrandRequest,
    owner_id: str | None = None,
    org_id: str | None = None,
) -> BrandBrain:
    ensure_demo_brands()
    raw_name = (req.name or req.input_text.split("\n")[0][:36]).strip()
    slug = _slugify(raw_name)
    ts = now_iso()
    brand = BrandBrain(
        id=slug,
        slug=slug,
        name=req.name or "New Brand",
        owner_id=owner_id,
        org_id=org_id,
        domain_url=req.url,
        category="Synthesizing...",
        created_at=ts,
        updated_at=ts,
        status="building",
        progress_pct=8,
        progress_message="Initializing Fab16 Brand Brain...",
        sections=BrandSections(
            identity=SectionState(status="generating", message="Analyzing input signals...", updated_at=ts),
            wiki=SectionState(status="pending", message="Queued...", updated_at=ts),
            strategy=SectionState(status="pending", message="Queued...", updated_at=ts),
            schedule=SectionState(status="pending", message="Queued...", updated_at=ts),
            graph=SectionState(status="pending", message="Queued...", updated_at=ts),
        ),
    )
    save_brand(brand)
    asyncio.create_task(_run_brand_build_pipeline(brand, req))
    return brand


# ---------------------------------------------------------------------------
# Independent Component Mutations (Used identically by REST API & MCP!)
# ---------------------------------------------------------------------------

async def update_brand_identity(brand_id: str, req: UpdateIdentityRequest) -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    async with get_brand_lock(brand.id):
        changed_ids: set[str] = set()
        if req.name is not None:
            brand.name = req.name
            changed_ids.add("wiki:essence")
        if req.logo_url is not None:
            brand.tokens.logo_url = req.logo_url.strip() or None
            changed_ids.add("wiki:visual-system")
        if req.tagline is not None:
            brand.tokens.tagline = req.tagline
            changed_ids.add("wiki:essence")
        if req.positioning is not None:
            brand.tokens.positioning = req.positioning
            changed_ids.add("wiki:essence")
        if req.one_liner is not None:
            brand.tokens.one_liner = req.one_liner
            changed_ids.add("wiki:essence")
        if req.we_are is not None:
            brand.tokens.we_are = req.we_are
            changed_ids.add("wiki:essence")
        if req.we_are_never is not None:
            brand.tokens.we_are_never = req.we_are_never
            changed_ids.add("wiki:anti-patterns")
        if req.colors is not None:
            brand.tokens.colors = req.colors
            changed_ids.add("wiki:visual-system")
        if req.typography is not None:
            brand.tokens.typography = req.typography
            changed_ids.add("wiki:visual-system")
        if req.motion_sonic is not None:
            brand.tokens.motion_sonic = req.motion_sonic
            changed_ids.add("wiki:motion-and-sonic")
        if req.voice is not None:
            brand.tokens.voice = req.voice
            changed_ids.add("wiki:voice-and-language")
        if req.anti_patterns is not None:
            brand.tokens.anti_patterns = req.anti_patterns
            changed_ids.add("wiki:anti-patterns")

        stale = mark_dependent_schedules_stale(
            brand, changed_ids, f"Identity updated by {req.actor}"
        )
        brand.sections.identity.updated_at = now_iso()
        _append_log(
            brand,
            req.actor,
            "update_identity",
            ",".join(sorted(changed_ids)) or "identity",
            f"Updated identity tokens ({len(stale)} scheduled drafts marked for refresh)",
        )
        save_brand(brand)
    return brand


async def resolve_triage_finding(brand_id: str, triage_id: str, req: TriageDecisionRequest) -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    async with get_brand_lock(brand.id):
        tf = next((t for t in brand.tokens.triage_findings if t.id == triage_id), None)
        if not tf:
            raise KeyError(f"Triage finding '{triage_id}' not found")
        tf.decision = req.decision

        if req.decision == "quarantine":
            brand.tokens.anti_patterns.append(
                AntiPattern(
                    id=f"anti:{uuid.uuid4().hex[:6]}",
                    category="visual" if tf.kind in ("color", "typography", "imagery") else "voice",
                    title=f"Quarantined: {tf.kind.title()} Shortcut",
                    what_not_to_do=tf.finding,
                    do_instead=tf.recommendation,
                    source_note="Confirmed via Taste Triage",
                    tags=["triage", "anti-hype"],
                )
            )
            anti_page = next((w for w in brand.wiki_pages if w.id == "wiki:anti-patterns"), None)
            if anti_page:
                anti_page.content_md += f"\n\n### Quarantined via Taste Triage\n- **Reject:** {tf.finding}\n- **Enforce:** {tf.recommendation}"
                anti_page.updated_at = now_iso()
                anti_page.updated_by = "human-triage"

        pending_left = sum(1 for t in brand.tokens.triage_findings if t.decision == "pending")
        brand.sections.identity.status = "needs_review" if pending_left > 0 else "ready"
        brand.sections.identity.message = (
            f"{pending_left} Taste Triage calls remaining" if pending_left > 0 else "All Taste Triage calls resolved"
        )
        _append_log(brand, "human", "triage_decision", tf.id, f"Marked triage finding '{tf.kind}' as {req.decision}")
        save_brand(brand)
    return brand


async def update_wiki_page(brand_id: str, wiki_id: str, req: UpdateWikiPageRequest) -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    async with get_brand_lock(brand.id):
        page = next((w for w in brand.wiki_pages if w.id == wiki_id or w.slug == wiki_id), None)
        if not page:
            raise KeyError(f"Wiki page '{wiki_id}' not found")
        if req.title is not None:
            page.title = req.title
        if req.summary is not None:
            page.summary = req.summary
        if req.content_md is not None:
            page.content_md = req.content_md
            valid_ids = {w.id for w in brand.wiki_pages}
            inferred = extract_wikilinks(req.content_md, valid_ids)
            if req.links is None:
                page.links = sorted(set(page.links) | set(inferred))
        if req.tags is not None:
            page.tags = sorted({normalize_tag(t) for t in req.tags if normalize_tag(t)})
        if req.links is not None:
            page.links = req.links
        page.updated_at = now_iso()
        page.updated_by = req.actor

        stale = mark_dependent_schedules_stale(
            brand, {page.id}, f"Linked wiki entry '{page.title}' was updated"
        )
        brand.sections.wiki.updated_at = now_iso()
        _append_log(
            brand,
            req.actor,
            "edit_wiki",
            page.id,
            f"Updated {page.id} ({len(stale)} dependent schedules flagged)",
        )
        save_brand(brand)
    return brand


async def run_wiki_instruction(brand_id: str, req: WikiInstructRequest) -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    edit_out = await instruct_wiki(brand, req.instruction, req.target_wiki_id)
    async with get_brand_lock(brand.id):
        page = next((w for w in brand.wiki_pages if w.id == edit_out.target_wiki_id), None)
        if not page:
            page = brand.wiki_pages[0]

        if req.mode == "propose":
            prop = WikiPatchProposal(
                id=f"patch:{uuid.uuid4().hex[:6]}",
                target_wiki_id=page.id,
                title=edit_out.change_summary[:90],
                reason=f"Requested by {req.actor}: {req.instruction[:140]}",
                proposed_addition_md=edit_out.addition_excerpt_md,
                proposed_tags=[normalize_tag(t) for t in edit_out.updated_tags if normalize_tag(t)],
                source="mcp" if req.actor.startswith("mcp") else "human_edit",
                status="pending",
                created_at=now_iso(),
            )
            brand.pending_patches.insert(0, prop)
            brand.sections.wiki.status = "needs_review"
            brand.sections.wiki.message = "Pending wiki patch awaiting approval"
            _append_log(brand, req.actor, "propose_patch", page.id, prop.title)
        else:
            page.title = edit_out.updated_title or page.title
            page.summary = edit_out.updated_summary or page.summary
            page.content_md = edit_out.updated_content_md
            page.tags = sorted({normalize_tag(t) for t in edit_out.updated_tags if normalize_tag(t)})
            page.updated_at = now_iso()
            page.updated_by = req.actor
            stale = mark_dependent_schedules_stale(
                brand, {page.id}, f"Wiki updated via instruction: {edit_out.change_summary[:60]}"
            )
            _append_log(
                brand,
                req.actor,
                "agent_edit_wiki",
                page.id,
                f"{edit_out.change_summary} ({len(stale)} schedules marked stale)",
            )
        save_brand(brand)
    return brand


async def run_wiki_lint(brand_id: str) -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    proposals = await lint_brand_wiki(brand)
    async with get_brand_lock(brand.id):
        ts = now_iso()
        valid_ids = {w.id for w in brand.wiki_pages}
        added = 0
        for p in proposals:
            target = p.target_wiki_id if p.target_wiki_id in valid_ids else "wiki:voice-and-language"
            brand.pending_patches.insert(
                0,
                WikiPatchProposal(
                    id=f"patch:{uuid.uuid4().hex[:6]}",
                    target_wiki_id=target,
                    title=p.title,
                    reason=p.reason,
                    proposed_addition_md=p.proposed_addition_md,
                    proposed_tags=[normalize_tag(t) for t in p.proposed_tags if normalize_tag(t)],
                    source="lint",
                    status="pending",
                    created_at=ts,
                ),
            )
            added += 1
        if added > 0:
            brand.sections.wiki.status = "needs_review"
            brand.sections.wiki.message = f"Linter proposed {added} wiki refinements"
        _append_log(brand, "fab16-linter", "lint_wiki", "wiki", f"Wiki Linter surfaced {added} coherence proposals")
        save_brand(brand)
    return brand


async def resolve_wiki_patch(brand_id: str, patch_id: str, req: PatchDecisionRequest) -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    async with get_brand_lock(brand.id):
        patch = next((p for p in brand.pending_patches if p.id == patch_id), None)
        if not patch:
            raise KeyError(f"Patch '{patch_id}' not found")
        patch.status = "approved" if req.decision == "approve" else "rejected"
        if patch.status == "approved":
            page = next((w for w in brand.wiki_pages if w.id == patch.target_wiki_id), None)
            if page:
                page.content_md = page.content_md.rstrip() + "\n\n" + patch.proposed_addition_md.strip()
                page.tags = sorted(set(page.tags) | {normalize_tag(t) for t in patch.proposed_tags if normalize_tag(t)})
                page.updated_at = now_iso()
                page.updated_by = "human-approved-patch"
                mark_dependent_schedules_stale(brand, {page.id}, f"Approved patch: {patch.title}")
        pending_cnt = sum(1 for p in brand.pending_patches if p.status == "pending")
        brand.sections.wiki.status = "needs_review" if pending_cnt > 0 else "ready"
        brand.sections.wiki.message = (
            f"{pending_cnt} pending patches" if pending_cnt > 0 else f"{len(brand.wiki_pages)} LLM Wiki pages synced"
        )
        _append_log(brand, "human", f"patch_{patch.status}", patch.target_wiki_id, f"{patch.status.title()} patch: {patch.title}")
        save_brand(brand)
    return brand


async def propose_learning_patch(
    brand_id: str,
    title: str,
    addition_md: str,
    target_wiki_id: str = "wiki:voice-and-language",
    reason: str = "Captured from Brand Taste Judge learning",
    source: str = "judge",
    tags: list[str] | None = None,
) -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    async with get_brand_lock(brand.id):
        valid_ids = {w.id for w in brand.wiki_pages}
        target = target_wiki_id if target_wiki_id in valid_ids else (brand.wiki_pages[0].id if brand.wiki_pages else "wiki:essence")
        prop = WikiPatchProposal(
            id=f"patch:{uuid.uuid4().hex[:6]}",
            target_wiki_id=target,
            title=title[:100],
            reason=reason,
            proposed_addition_md=addition_md,
            proposed_tags=[normalize_tag(t) for t in (tags or ["taste-learning"]) if normalize_tag(t)],
            source=source if source in ("lint", "judge", "human_edit", "mcp", "triage") else "judge",  # type: ignore[arg-type]
            status="pending",
            created_at=now_iso(),
        )
        brand.pending_patches.insert(0, prop)
        brand.sections.wiki.status = "needs_review"
        brand.sections.wiki.message = "New taste learning awaiting approval"
        _append_log(brand, source, "propose_learning", target, title)
        save_brand(brand)
    return brand


async def upsert_pillar(brand_id: str, req: UpsertPillarRequest) -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    async with get_brand_lock(brand.id):
        pid = req.id or f"pillar:{re.sub(r'[^a-z0-9]+', '-', req.name.lower()).strip('-')[:24]}"
        existing = next((p for p in brand.pillars if p.id == pid), None)
        tags = sorted({normalize_tag(t) for t in req.tags if normalize_tag(t)})
        if existing:
            existing.name = req.name
            existing.thesis = req.thesis
            existing.angle_examples = req.angle_examples
            existing.proof_style = req.proof_style
            existing.tags = tags
            mark_dependent_schedules_stale(brand, {pid}, f"Content pillar '{req.name}' updated")
        else:
            brand.pillars.append(
                ContentPillar(
                    id=pid,
                    name=req.name,
                    thesis=req.thesis,
                    angle_examples=req.angle_examples,
                    proof_style=req.proof_style,
                    tags=tags,
                )
            )
        _append_log(brand, "human", "upsert_pillar", pid, f"Saved pillar '{req.name}'")
        save_brand(brand)
    return brand


async def upsert_channel(brand_id: str, req: UpsertChannelRequest) -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    async with get_brand_lock(brand.id):
        cid = req.id or f"chan:{req.channel}"
        existing = next((c for c in brand.channels if c.id == cid or c.channel == req.channel), None)
        tags = sorted({normalize_tag(t) for t in req.tags if normalize_tag(t)})
        if existing:
            existing.label = req.label
            existing.cadence = req.cadence
            existing.posture = req.posture
            existing.format_rules = req.format_rules
            existing.avoid_rules = req.avoid_rules
            existing.suggested_communities = req.suggested_communities
            existing.tags = tags
        else:
            brand.channels.append(
                ChannelPlaybook(
                    id=cid,
                    channel=req.channel,
                    label=req.label,
                    cadence=req.cadence,
                    posture=req.posture,
                    format_rules=req.format_rules,
                    avoid_rules=req.avoid_rules,
                    suggested_communities=req.suggested_communities,
                    tags=tags,
                )
            )
        _append_log(brand, "human", "upsert_channel", cid, f"Updated channel playbook '{req.label}'")
        save_brand(brand)
    return brand


async def upsert_schedule_item(brand_id: str, req: UpsertScheduleItemRequest, actor: str = "human") -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    async with get_brand_lock(brand.id):
        sid = req.id or f"sched:{len(brand.schedule) + 1:02d}-{uuid.uuid4().hex[:3]}"
        existing = next((s for s in brand.schedule if s.id == sid), None)
        tags = sorted({normalize_tag(t) for t in req.tags if normalize_tag(t)})
        valid_wiki_ids = {w.id for w in brand.wiki_pages}
        wlinks = [w for w in req.wiki_links if w in valid_wiki_ids] or [
            w for w in ("wiki:voice-and-language", "wiki:content-pillars", "wiki:channels") if w in valid_wiki_ids
        ]

        parsed_date = _parse_iso_date(req.scheduled_date) or (
            _parse_iso_date(existing.scheduled_date) if existing else None
        )
        if parsed_date is None:
            parsed_date = date.today() + timedelta(days=1)

        raw_time = (req.scheduled_time or "").strip()
        if _TIME_RE.match(raw_time):
            scheduled_time = raw_time
        elif existing and existing.scheduled_time and _TIME_RE.match(existing.scheduled_time):
            scheduled_time = existing.scheduled_time
        else:
            scheduled_time = _default_peak_time(req.channel, len(brand.schedule))

        tz_name = (req.timezone or (existing.timezone if existing else "") or "Europe/Berlin").strip()
        monday_this_week = date.today() - timedelta(days=date.today().weekday())
        computed_week = max(1, min(6, ((parsed_date - monday_this_week).days // 7) + 1))
        computed_day_label = _WEEKDAY_NAMES[parsed_date.weekday()]
        computed_md = parsed_date.day
        computed_date_label = _format_schedule_date_label(parsed_date, scheduled_time)
        iso_date = parsed_date.isoformat()

        if existing:
            existing.week = computed_week
            existing.day_label = computed_day_label
            existing.month_day = computed_md
            existing.date_label = computed_date_label
            existing.scheduled_date = iso_date
            existing.scheduled_time = scheduled_time
            existing.timezone = tz_name
            existing.channel = req.channel
            existing.target_platform = req.target_platform
            if req.campaign_name is not None:
                existing.campaign_name = req.campaign_name.strip() or None
            existing.title = req.title
            existing.pillar_id = req.pillar_id
            existing.audience_id = req.audience_id
            existing.tone = req.tone
            existing.mood = req.mood
            existing.target_subreddit = req.target_subreddit
            existing.hook = req.hook
            existing.generation_prompt = req.generation_prompt
            existing.rationale = req.rationale
            existing.competitive_edge = req.competitive_edge
            existing.tags = tags
            existing.wiki_links = wlinks
            existing.include_outro = bool(req.include_outro)
            existing.outro_cta = (req.outro_cta or "").strip()
            if req.status:
                existing.status = req.status
                if req.status != "stale":
                    existing.stale_reason = None
        else:
            brand.schedule.append(
                ScheduledContentItem(
                    id=sid,
                    week=computed_week,
                    day_label=computed_day_label,
                    month_day=computed_md,
                    date_label=computed_date_label,
                    scheduled_date=iso_date,
                    scheduled_time=scheduled_time,
                    timezone=tz_name,
                    channel=req.channel,
                    target_platform=req.target_platform,
                    campaign_name=(req.campaign_name.strip() if req.campaign_name else None),
                    title=req.title,
                    pillar_id=req.pillar_id,
                    audience_id=req.audience_id,
                    tone=req.tone,
                    mood=req.mood,
                    target_subreddit=req.target_subreddit,
                    hook=req.hook,
                    generation_prompt=req.generation_prompt,
                    rationale=req.rationale,
                    competitive_edge=req.competitive_edge,
                    tags=tags,
                    wiki_links=wlinks,
                    include_outro=bool(req.include_outro),
                    outro_cta=(req.outro_cta or "").strip(),
                    status=req.status or "planned",
                )
            )
        brand.sections.schedule.message = f"{len(brand.schedule)} items in content schedule"
        _append_log(brand, actor, "upsert_schedule", sid, f"Scheduled {req.channel} on {iso_date} {scheduled_time}: {req.title[:50]}")
        save_brand(brand)
    return brand


async def create_brand_campaign(
    brand_id: str,
    req: CreateCampaignRequest,
    actor: str = "human",
) -> dict[str, Any]:
    """Generate and schedule a cohesive multi-day, multi-channel campaign directly onto the brand calendar."""
    brand = get_brand_or_raise(brand_id)
    start_d = _parse_iso_date(req.start_date) or date.today()
    dur = max(2, min(int(req.duration_days), 60))
    end_d = start_d + timedelta(days=dur - 1)
    channels: list[ContentChannel] = list(dict.fromkeys(req.channels)) or ["vectorreel", "ig_carousel"]

    # Determine sensible post volume from duration & cadence unless explicitly overridden
    if req.posts_count is not None:
        post_count = max(2, min(req.posts_count, 28))
    else:
        density = 0.42 if req.cadence == "light" else (0.95 if req.cadence == "intensive" else 0.65)
        post_count = max(len(channels), min(24, int(round(dur * density))))
        post_count = max(3, min(post_count, dur * 2))

    synth = await synthesize_campaign(
        brand,
        name=req.name.strip(),
        goal=req.goal.strip(),
        start_iso=start_d.isoformat(),
        end_iso=end_d.isoformat(),
        duration_days=dur,
        channels=channels,
        target_platforms=req.target_platforms,
        post_count=post_count,
        outro_mode=req.outro_mode,
        outro_cta=req.outro_cta.strip(),
    )

    camp_slug = re.sub(r"[^a-z0-9]+", "-", req.name.lower().strip()).strip("-")[:20] or "campaign"
    camp_tag = f"campaign-{camp_slug}"
    valid_wiki_ids = {w.id for w in brand.wiki_pages}
    monday_this_week = date.today() - timedelta(days=date.today().weekday())
    tz_name = (req.timezone or "Europe/Berlin").strip()
    visual_channels = {"vectorreel", "ig_carousel", "linkedin_carousel"}

    # Build clean validated items strictly inside [start_d, end_d] & allowed channels
    raw_items = (synth.items or [])[:post_count]
    new_items: list[ScheduledContentItem] = []
    for idx, it in enumerate(raw_items):
        ch: ContentChannel = it.channel if it.channel in channels else channels[idx % len(channels)]
        parsed = _parse_iso_date(it.scheduled_date)
        if parsed is None or parsed < start_d or parsed > end_d:
            # Evenly distribute across [start_d, end_d]
            step = (dur - 1) * (idx / max(len(raw_items) - 1, 1)) if len(raw_items) > 1 else 0
            parsed = start_d + timedelta(days=int(round(step)))

        raw_t = (it.scheduled_time or "").strip()
        sched_time = raw_t if _TIME_RE.match(raw_t) else _default_peak_time(ch, idx)
        computed_week = max(1, min(6, ((parsed - monday_this_week).days // 7) + 1))
        day_label = _WEEKDAY_NAMES[parsed.weekday()]
        date_label = _format_schedule_date_label(parsed, sched_time)

        if ch in visual_channels:
            if req.outro_mode == "all":
                inc_outro = True
            elif req.outro_mode == "none":
                inc_outro = False
            else:
                inc_outro = bool(it.include_outro)
        else:
            inc_outro = False
        cta = (req.outro_cta.strip() or (it.outro_cta or "").strip() or f"Explore {brand.name}") if inc_outro else ""

        # Assign target_platform hint cleanly
        t_plat = it.target_platform
        if not t_plat:
            if ch == "ig_carousel":
                t_plat = "instagram"
            elif ch in ("linkedin_carousel", "linkedin"):
                t_plat = "linkedin"
            elif ch == "x_thread":
                t_plat = "twitter"
            elif ch == "reddit":
                t_plat = "reddit"
            elif ch == "vectorreel":
                vid_plats = [p for p in req.target_platforms if p in ("instagram", "youtube")]
                if vid_plats:
                    t_plat = vid_plats[idx % len(vid_plats)]

        tags = sorted({normalize_tag(t) for t in ([camp_tag, *(it.tags or [])]) if normalize_tag(t)})
        wlinks = [w for w in (it.wiki_links or []) if w in valid_wiki_ids] or [
            w for w in ("wiki:voice-and-language", "wiki:content-pillars", "wiki:channels") if w in valid_wiki_ids
        ]

        new_items.append(
            ScheduledContentItem(
                id=f"camp:{camp_slug[:10]}-{idx + 1:02d}-{uuid.uuid4().hex[:4]}",
                week=computed_week,
                day_label=day_label,
                month_day=parsed.day,
                date_label=date_label,
                scheduled_date=parsed.isoformat(),
                scheduled_time=sched_time,
                timezone=tz_name,
                channel=ch,
                target_platform=t_plat,
                campaign_name=req.name.strip(),
                title=(it.title or f"{req.name.strip()} #{idx + 1}").strip()[:110],
                pillar_id=it.pillar_id or (brand.pillars[0].id if brand.pillars else ""),
                audience_id=it.audience_id or (brand.audiences[0].id if brand.audiences else ""),
                tone=it.tone or brand.tokens.voice.archetype,
                mood=it.mood or brand.tokens.motion_sonic.voice_mood,
                target_subreddit=it.target_subreddit,
                hook=(it.hook or "").strip(),
                generation_prompt=(it.generation_prompt or it.title or req.goal).strip(),
                rationale=(it.rationale or f"Campaign: {req.name.strip()}").strip(),
                competitive_edge=(it.competitive_edge or "").strip(),
                tags=tags,
                wiki_links=wlinks,
                include_outro=inc_outro,
                outro_cta=cta,
                status="planned",
            )
        )

    async with get_brand_lock(brand.id):
        if req.clear_overlapping:
            start_s, end_s = start_d.isoformat(), end_d.isoformat()
            brand.schedule = [
                s
                for s in brand.schedule
                if s.draft is not None
                or not s.scheduled_date
                or not (start_s <= s.scheduled_date[:10] <= end_s)
            ]
        brand.schedule.extend(new_items)
        brand.sections.schedule.message = f"{len(brand.schedule)} items in content schedule"
        _append_log(
            brand,
            actor,
            "create_campaign",
            camp_tag,
            f"Planned campaign '{req.name.strip()}' ({len(new_items)} posts, {start_d.isoformat()} to {end_d.isoformat()})",
        )
        save_brand(brand)

    return {
        "brand": brand.model_dump(),
        "campaign_name": req.name.strip(),
        "start_date": start_d.isoformat(),
        "end_date": end_d.isoformat(),
        "added_count": len(new_items),
        "item_ids": [x.id for x in new_items],
    }


_AUTOPOST_LOCKS: dict[str, asyncio.Lock] = {}


def _get_autopost_lock(brand_id: str) -> asyncio.Lock:
    lock = _AUTOPOST_LOCKS.get(brand_id)
    if lock is None:
        lock = asyncio.Lock()
        _AUTOPOST_LOCKS[brand_id] = lock
    return lock


async def sync_brand_autopost(brand_id: str, timezone_name: str = "Europe/Berlin") -> dict[str, Any]:
    """Schedule/publish every generated, postable item that has not yet been queued to Zernio."""
    async with _get_autopost_lock(brand_id):
        return await _sync_brand_autopost_locked(brand_id, timezone_name=timezone_name)


async def _sync_brand_autopost_locked(brand_id: str, timezone_name: str = "Europe/Berlin") -> dict[str, Any]:
    from app.config import DATA_DIR
    from app.services.pipeline import export_reel_mp4_task, load_reel
    from app.services.zernio_svc import (
        build_reel_caption,
        create_social_post,
        is_configured as zernio_is_configured,
        list_accounts as list_zernio_accounts,
        list_posts as list_zernio_posts,
        upload_local_media as upload_zernio_media,
    )

    brand = get_brand_or_raise(brand_id)
    if not zernio_is_configured():
        return {
            "brand": brand.model_dump(),
            "auto_post_enabled": brand.auto_post_enabled,
            "scheduled_count": 0,
            "already_queued": 0,
            "skipped_not_generated": 0,
            "skipped_unconnected": 0,
            "queued_items": [],
            "errors": ["ZERNIO_API_KEY is not configured"],
        }

    accounts = await list_zernio_accounts()
    active_accounts = [a for a in accounts if a.get("is_active", True) and a.get("id")]
    by_platform: dict[str, list[dict[str, Any]]] = {}
    for acc in active_accounts:
        plat = str(acc.get("platform") or "").lower()
        if plat:
            by_platform.setdefault(plat, []).append(acc)

    # Guard against duplicates already sitting in Zernio
    existing_zernio_keys: set[tuple[str, str]] = set()
    try:
        recent_posts = await list_zernio_posts(limit=40)
        for zp in recent_posts:
            z_title = str(zp.get("title") or "").strip().lower()
            z_sched = str(zp.get("scheduled_for") or "").strip()[:16]
            if z_title and z_sched and str(zp.get("status") or "").lower() in ("scheduled", "publishing", "published"):
                existing_zernio_keys.add((z_title, z_sched))
    except Exception:
        pass

    scheduled_count = 0
    already_queued = 0
    skipped_not_generated = 0
    skipped_unconnected = 0
    queued_items: list[dict[str, Any]] = []
    errors: list[str] = []

    for item in brand.schedule:
        allowed_platforms = CHANNEL_ZERNIO_PLATFORMS.get(item.channel, [])
        targets: list[dict[str, str]] = []
        seen_plats: set[str] = set()
        for plat in allowed_platforms:
            for acc in by_platform.get(plat, []):
                if plat not in seen_plats:
                    targets.append({"platform": plat, "accountId": str(acc["id"])})
                    seen_plats.add(plat)

        if not targets:
            skipped_unconnected += 1
            continue

        if item.auto_posted_zernio_id:
            already_queued += 1
            continue

        if not item.draft:
            skipped_not_generated += 1
            continue

        try:
            tz_str = item.timezone or timezone_name or "Europe/Berlin"
            try:
                tz_obj = ZoneInfo(tz_str)
            except Exception:
                tz_obj = timezone.utc
                tz_str = "UTC"

            d_obj = _parse_iso_date(item.scheduled_date) or date.today()
            t_str = item.scheduled_time if _TIME_RE.match(item.scheduled_time or "") else _default_peak_time(item.channel)
            hh, mm = (int(x) for x in t_str.split(":"))
            local_dt = datetime(d_obj.year, d_obj.month, d_obj.day, hh, mm, tzinfo=tz_obj)
            utc_dt = local_dt.astimezone(timezone.utc)
            now_utc = datetime.now(timezone.utc)
            publish_now = utc_dt <= (now_utc + timedelta(minutes=2))
            scheduled_for_iso = None if publish_now else utc_dt.isoformat().replace("+00:00", "Z")

            draft = item.draft
            media_items: list[dict[str, Any]] = []
            content_text = ""
            title_text = (draft.headline or item.title)[:100]
            hashtags = list(draft.hashtags or [])

            if item.channel == "vectorreel":
                if not draft.reel_id:
                    skipped_not_generated += 1
                    continue
                reel = load_reel(draft.reel_id)
                if not reel or reel.status != "ready":
                    skipped_not_generated += 1
                    continue
                mp4_path = DATA_DIR / reel.id / "reel.mp4"
                if not mp4_path.exists() or reel.mp4_status != "ready":
                    await export_reel_mp4_task(reel.id)
                if not mp4_path.exists():
                    errors.append(f"{item.title}: MP4 export unavailable")
                    continue
                uploaded = await upload_zernio_media(mp4_path, content_type="video/mp4")
                media_items.append({"type": "video", "url": uploaded["url"]})
                hashtags = list(reel.hashtags or hashtags)
                content_text = build_reel_caption(
                    caption=None,
                    fallback_caption=reel.social_caption or reel.viral_hook or reel.title or item.hook or item.title,
                    hashtags=hashtags,
                    music_enabled=bool(reel.music_enabled),
                    music_track=reel.music_track,
                    include_music_credit=False,
                )
                title_text = (reel.title or item.title)[:100]
            elif item.channel == "ig_carousel":
                from app.services.carousel_svc import carousel_file_for, load_carousel

                if not draft.carousel_id:
                    skipped_not_generated += 1
                    continue
                carousel = load_carousel(draft.carousel_id)
                if not carousel or carousel.status != "ready":
                    skipped_not_generated += 1
                    continue
                for sl in carousel.slides:
                    sl_path = carousel_file_for(carousel.id, f"slide_{sl.id}.jpg")
                    if sl_path and sl_path.exists():
                        uploaded = await upload_zernio_media(sl_path, content_type="image/jpeg")
                        media_items.append({"type": "image", "url": uploaded["url"]})
                if not media_items:
                    errors.append(f"{item.title}: Carousel slide images unavailable")
                    continue
                hashtags = list(carousel.hashtags or hashtags)
                content_text = build_reel_caption(
                    caption=None,
                    fallback_caption=carousel.caption or carousel.title or item.hook or item.title,
                    hashtags=hashtags,
                    music_enabled=bool(carousel.music_enabled),
                    music_track=carousel.music_track,
                    include_music_credit=False,
                )
                title_text = (carousel.title or item.title)[:100]
            else:
                if draft.thread_posts:
                    content_text = "\n\n".join(draft.thread_posts)
                else:
                    content_text = f"{draft.headline}\n\n{draft.body}".strip()
                if draft.cta:
                    content_text = f"{content_text}\n\n{draft.cta}".strip()

            # Dedup check: skip if an identical scheduled post already exists in Zernio
            dedup_key = (title_text.strip().lower(), (scheduled_for_iso or "")[:16])
            if scheduled_for_iso and dedup_key in existing_zernio_keys:
                already_queued += 1
                continue

            result = await create_social_post(
                content=content_text,
                title=title_text,
                platforms=targets,
                media_items=media_items or None,
                publish_now=publish_now,
                scheduled_for=scheduled_for_iso,
                is_draft=False,
                timezone_name=tz_str,
                hashtags=[h.lstrip("#") for h in hashtags if h.strip()][:10],
                tags=[h.lstrip("#") for h in hashtags if h.strip()][:10],
                metadata={
                    "source": "fab16_autopost",
                    "brand_id": brand.id,
                    "schedule_item_id": item.id,
                    "channel": item.channel,
                },
            )
            post = result.get("post") or {}
            zernio_id = str(post.get("id") or post.get("_id") or f"ap-{uuid.uuid4().hex[:8]}")
            async with get_brand_lock(brand.id):
                latest = load_brand(brand.id) or brand
                target_item = next((s for s in latest.schedule if s.id == item.id), None)
                if target_item:
                    target_item.auto_posted_zernio_id = zernio_id
                    target_item.auto_posted_at = now_iso()
                    target_item.auto_posted_scheduled_for = scheduled_for_iso or now_iso()
                    target_item.auto_posted_platforms = [t["platform"] for t in targets]
                    _append_log(
                        latest,
                        "fab16-autopost",
                        "auto_post_scheduled",
                        item.id,
                        f"Auto-Post {'published' if publish_now else 'scheduled'} '{item.title[:45]}' to {', '.join(t['platform'] for t in targets)}",
                    )
                    save_brand(latest)
            scheduled_count += 1
            queued_items.append(
                {
                    "item_id": item.id,
                    "title": item.title,
                    "zernio_post_id": zernio_id,
                    "platforms": [t["platform"] for t in targets],
                    "mode": "publish_now" if publish_now else "scheduled",
                    "scheduled_for": scheduled_for_iso or now_iso(),
                }
            )
        except Exception as exc:
            errors.append(f"{item.title}: {str(exc)[:140]}")

    latest_brand = get_brand_or_raise(brand_id)
    return {
        "brand": latest_brand.model_dump(),
        "auto_post_enabled": latest_brand.auto_post_enabled,
        "scheduled_count": scheduled_count,
        "already_queued": already_queued,
        "skipped_not_generated": skipped_not_generated,
        "skipped_unconnected": skipped_unconnected,
        "queued_items": queued_items,
        "errors": errors,
    }


async def toggle_brand_auto_post(brand_id: str, req: ToggleAutoPostRequest, actor: str = "human") -> dict[str, Any]:
    brand = get_brand_or_raise(brand_id)
    async with get_brand_lock(brand.id):
        brand.auto_post_enabled = bool(req.enabled)
        _append_log(
            brand,
            actor,
            "toggle_auto_post",
            "schedule",
            f"Turned Auto-Post {'ON' if req.enabled else 'OFF'}",
        )
        save_brand(brand)

    if req.enabled:
        return await sync_brand_autopost(brand.id, timezone_name=req.timezone)

    return {
        "brand": brand.model_dump(),
        "auto_post_enabled": False,
        "scheduled_count": 0,
        "already_queued": sum(1 for s in brand.schedule if s.auto_posted_zernio_id),
        "skipped_not_generated": 0,
        "skipped_unconnected": 0,
        "queued_items": [],
        "errors": [],
    }


async def delete_schedule_item(brand_id: str, item_id: str, actor: str = "human") -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    async with get_brand_lock(brand.id):
        before = len(brand.schedule)
        brand.schedule = [s for s in brand.schedule if s.id != item_id]
        if len(brand.schedule) == before:
            raise KeyError(f"Schedule item '{item_id}' not found")
        _append_log(brand, actor, "delete_schedule", item_id, f"Removed schedule item {item_id}")
        save_brand(brand)
    return brand


def _build_brand_reel_palette(brand: BrandBrain) -> dict[str, str]:
    """Translate a brand's exact visual color tokens into a balanced, contrast-safe VectorReel palette."""
    from app.services.renderer_svc import _contrast_ink, _hex_to_rgb, _is_dark_rgb

    def _valid_hex(v: str | None) -> str | None:
        s = (v or "").strip()
        if re.match(r"^#[0-9A-Fa-f]{6}$", s):
            return s.upper()
        if re.match(r"^#[0-9A-Fa-f]{3}$", s):
            return "#" + "".join(c * 2 for c in s[1:]).upper()
        return None

    colors = [(c.role.lower(), _valid_hex(c.hex)) for c in brand.tokens.colors]
    by_role = {r: h for r, h in colors if h}
    all_hex = [h for _, h in colors if h]

    bg = by_role.get("canvas") or by_role.get("background") or (all_hex[0] if all_hex else "#11131A")
    accent = (
        by_role.get("accent")
        or by_role.get("primary")
        or by_role.get("secondary")
        or (all_hex[1] if len(all_hex) > 1 else "#6366F1")
    )
    if accent.upper() == bg.upper() and len(all_hex) > 2:
        accent = next((h for h in all_hex if h.upper() != bg.upper()), accent)

    bg_rgb = _hex_to_rgb(bg)
    is_dark = _is_dark_rgb(bg_rgb)

    def _shift(rgb: tuple[int, int, int], delta: int) -> str:
        return "#{:02X}{:02X}{:02X}".format(
            max(0, min(255, rgb[0] + delta)),
            max(0, min(255, rgb[1] + delta)),
            max(0, min(255, rgb[2] + delta)),
        )

    surface = by_role.get("surface") or (_shift(bg_rgb, 18) if is_dark else _shift(bg_rgb, -10))
    ink = by_role.get("ink") or ("#F8FAFC" if is_dark else "#141413")
    # Guarantee legibility if stored ink matches canvas luminance
    if _is_dark_rgb(_hex_to_rgb(ink)) == is_dark:
        ink = "#F8FAFC" if is_dark else "#141413"
    muted = by_role.get("muted") or ("#94A3B8" if is_dark else "#52525B")
    border = by_role.get("border") or (accent if is_dark else "#141413")
    accent_ink = _contrast_ink(accent)

    return {
        "bg": bg,
        "surface": surface,
        "ink": ink,
        "muted": muted,
        "accent": accent,
        "accent_ink": accent_ink,
        "border": border,
        "caption_bg": "#0B0D14" if is_dark else "#141413",
        "caption_ink": "#FFFFFF",
        "caption_highlight": accent,
    }


def _pick_diverse_visual_format(brand: BrandBrain, item: ScheduledContentItem) -> str:
    """Guarantee visual format variety across a brand's reels instead of repeating one boxed template."""
    formats = ("full_bleed", "split_poster", "kinetic_type", "spotlight_stage", "editorial_card")
    reel_items = [s for s in brand.schedule if s.channel == "vectorreel"]
    try:
        idx = next(i for i, s in enumerate(reel_items) if s.id == item.id)
    except StopIteration:
        idx = abs(hash(item.id))
    return formats[idx % len(formats)]


async def toggle_schedule_item_outro(
    brand_id: str,
    item_id: str,
    req: ToggleItemOutroRequest,
    actor: str = "human",
) -> BrandBrain:
    """Toggle promo brand outro ON/OFF on a scheduled item AND immediately update its generated Reel or Carousel!"""
    brand = get_brand_or_raise(brand_id)
    item = next((s for s in brand.schedule if s.id == item_id), None)
    if not item:
        raise KeyError(f"Schedule item '{item_id}' not found")

    reel_id = item.draft.reel_id if item.draft else None
    carousel_id = getattr(item.draft, "carousel_id", None) if item.draft else None
    new_cta = (req.outro_cta if req.outro_cta is not None else item.outro_cta or f"Explore {brand.name}").strip()

    async with get_brand_lock(brand.id):
        item.include_outro = bool(req.include_outro)
        if req.outro_cta is not None or (req.include_outro and not item.outro_cta):
            item.outro_cta = new_cta
        _append_log(
            brand,
            actor,
            "toggle_outro",
            item.id,
            f"Brand Outro {'enabled' if item.include_outro else 'disabled'} on '{item.title[:48]}'",
        )
        save_brand(brand)

    if reel_id:
        from app.models import UpdateReelOutroRequest
        from app.services.pipeline import load_reel, save_reel, toggle_reel_outro

        try:
            reel = load_reel(reel_id)
            if reel:
                # Ensure older reels also inherit real brand metadata so the promo outro has logo + palette!
                if not reel.brand_id:
                    reel.brand_id = brand.id
                if not reel.brand_name:
                    reel.brand_name = brand.name
                if not reel.brand_logo_url and brand.tokens.logo_url:
                    reel.brand_logo_url = brand.tokens.logo_url
                if not reel.brand_tagline:
                    reel.brand_tagline = brand.tokens.tagline or brand.tokens.one_liner
                if not reel.brand_palette:
                    reel.brand_palette = _build_brand_reel_palette(brand)
                save_reel(reel)
                toggle_reel_outro(
                    reel_id,
                    UpdateReelOutroRequest(outro_enabled=req.include_outro, outro_cta=new_cta),
                )
        except Exception:
            pass

    if carousel_id:
        from app.models import UpdateCarouselOutroRequest
        from app.services.carousel_svc import toggle_carousel_outro

        try:
            await toggle_carousel_outro(
                carousel_id,
                UpdateCarouselOutroRequest(outro_enabled=req.include_outro, outro_cta=new_cta),
            )
        except Exception:
            pass

    return get_brand_or_raise(brand_id)


async def generate_scheduled_content(brand_id: str, item_id: str, actor: str = "human") -> BrandBrain:
    """Generate channel-native text draft + Brand Fit Judge OR launch a real VectorReel!"""
    brand = get_brand_or_raise(brand_id)
    item = next((s for s in brand.schedule if s.id == item_id), None)
    if not item:
        raise KeyError(f"Schedule item '{item_id}' not found")

    async with get_brand_lock(brand.id):
        item.status = "generating"
        item.stale_reason = None
        save_brand(brand)

    try:
        if item.channel == "vectorreel":
            # Launch an actual VectorReel through the existing pipeline using full Brand Palette + Diverse Format!
            from app.models import CreateReelRequest
            from app.services.pipeline import create_reel

            brand_palette = _build_brand_reel_palette(brand)
            chosen_vfmt = _pick_diverse_visual_format(brand, item)
            outro_cta = (item.outro_cta or f"Try {brand.name} →").strip()

            brand_topic = (
                f"{item.generation_prompt or item.title} "
                f"(Brand context for {brand.name}: {brand.tokens.tagline}. "
                f"Voice: {brand.tokens.voice.archetype}. Avoid: {', '.join(brand.tokens.voice.banned_phrases[:4])})"
            )[:590]
            mode_map = {"witty": "roast", "bold": "launch", "cinematic": "explainer"}
            reel_req = CreateReelRequest(
                topic=brand_topic,
                mode=mode_map.get(item.mood, "explainer"),  # type: ignore[arg-type]
                theme=brand.tokens.motion_sonic.vectorreel_theme,
                visual_format=chosen_vfmt,  # type: ignore[arg-type]
                mood=item.mood or brand.tokens.motion_sonic.voice_mood,
                language="en",
                voice_id=brand.tokens.motion_sonic.voice_id,
                num_scenes=4,
                music_enabled=True,
                music_track=brand.tokens.motion_sonic.music_track,
                brand_id=brand.id,
                brand_name=brand.name,
                brand_logo_url=brand.tokens.logo_url,
                brand_tagline=brand.tokens.tagline or brand.tokens.one_liner,
                brand_palette=brand_palette,
                outro_enabled=bool(item.include_outro),
                outro_cta=outro_cta if item.include_outro else "",
            )
            reel = create_reel(reel_req)
            async with get_brand_lock(brand.id):
                item.draft = GeneratedDraft(
                    headline=item.title,
                    body=f"VectorReel job launched with {brand.name}'s sonic & visual DNA.\n\nHook: {item.hook}\nPrompt: {item.generation_prompt}",
                    dna_trace=[
                        f"Palette: {brand_palette['bg']} / {brand_palette['accent']} · Format: {chosen_vfmt.replace('_', ' ')}",
                        f"Gradium Voice: {brand.tokens.motion_sonic.voice_name} · mood={item.mood}",
                        f"Music Bed: {brand.tokens.motion_sonic.music_track}" + (f" · Brand Outro ON ({outro_cta})" if item.include_outro else ""),
                    ],
                    reel_id=reel.id,
                    generated_at=now_iso(),
                )
                # Stay in "generating" until the background VectorReel pipeline actually finishes!
                item.status = "generating"
                _append_log(brand, actor, "launch_vectorreel", item.id, f"Started VectorReel {reel.id} ({chosen_vfmt}) for '{item.title[:50]}'")
                save_brand(brand)
            return brand

        if item.channel in ("ig_carousel", "linkedin_carousel"):
            from app.models import CreateCarouselRequest
            from app.services.carousel_svc import create_carousel

            is_li = item.channel == "linkedin_carousel"
            carousel_topic = (
                f"{item.title}: {item.generation_prompt or item.hook}"
                + (f" (Hook: {item.hook})" if item.hook else "")
            )[:850]
            outro_cta = (item.outro_cta or f"Explore {brand.name} →").strip()
            car_req = CreateCarouselRequest(
                topic=carousel_topic,
                brand_id=brand.id,
                schedule_item_id=item.id,
                platform="linkedin" if is_li else "instagram",
                format="editorial_cards" if is_li else "auto",
                aspect_ratio="4:5",
                slide_count=5,
                mood=item.mood or brand.tokens.motion_sonic.voice_mood,
                music_enabled=not is_li,
                music_track=None,
                outro_enabled=bool(item.include_outro),
                outro_cta=outro_cta if item.include_outro else "",
            )
            carousel = create_carousel(car_req)
            async with get_brand_lock(brand.id):
                item.draft = GeneratedDraft(
                    headline=item.title,
                    body=(
                        f"LinkedIn PDF Carousel launched with {brand.name}'s visual & executive voice DNA.\n\nHook: {item.hook}\nBrief: {item.generation_prompt}"
                        if is_li
                        else f"Nano Banana 2.1 Instagram Carousel launched with {brand.name}'s visual & sonic DNA.\n\nHook: {item.hook}\nBrief: {item.generation_prompt}"
                    ),
                    hashtags=list(item.tags[:6]),
                    dna_trace=[
                        (
                            "Nano Banana 2.1 LinkedIn PDF Deck (4:5 · No Music · Ready-to-download PDF)"
                            if is_li
                            else "Nano Banana 2.1 multi-slide generator (4:5 IG Carousel)"
                        ),
                        f"Brand Palette & Voice from [[wiki:visual-system]] · mood={item.mood}",
                        "Long-form copy + PDF export" if is_li else "Auto-selected background music bed",
                    ],
                    carousel_id=carousel.id,
                    generated_at=now_iso(),
                )
                # Stay in "generating" until all Nano Banana 2.1 slides actually finish!
                item.status = "generating"
                _append_log(
                    brand,
                    actor,
                    "launch_linkedin_carousel" if is_li else "launch_ig_carousel",
                    item.id,
                    f"Started {'LinkedIn PDF' if is_li else 'Instagram'} Carousel {carousel.id} for '{item.title[:50]}'",
                )
                save_brand(brand)
            return brand

        # Multi-format text content (x_thread, linkedin, reddit, article)
        draft = await generate_text_draft(brand, item)
        draft.generated_at = now_iso()
        body_for_judge = f"{draft.headline}\n\n{draft.body}".strip()
        verdict = await judge_brand_fit(brand, body_for_judge, item.channel, include_rewrite=True)

        async with get_brand_lock(brand.id):
            item.draft = draft
            item.brand_fit = verdict
            item.status = "brand_checked" if verdict.escalation == "auto_pass" else "drafted"
            _append_log(
                brand,
                actor,
                "generate_content",
                item.id,
                f"Generated {item.channel} draft (Brand Fit {verdict.score}/10 · {verdict.escalation})",
            )
            save_brand(brand)
        if brand.auto_post_enabled:
            try:
                await sync_brand_autopost(brand.id)
                brand = get_brand_or_raise(brand.id)
            except Exception:
                pass
        return brand
    except Exception as exc:
        async with get_brand_lock(brand.id):
            item.status = "planned"
            item.stale_reason = f"Generation failed: {str(exc)[:120]}"
            save_brand(brand)
        raise


async def generate_scheduled_batch(brand_id: str, item_ids: list[str], actor: str = "human") -> dict[str, Any]:
    """Run all selected scheduled content items in parallel via asyncio.gather!"""
    brand = get_brand_or_raise(brand_id)
    valid_ids = [iid for iid in item_ids if any(s.id == iid for s in brand.schedule)]
    if not valid_ids:
        raise KeyError("No matching scheduled items found")

    results = await asyncio.gather(
        *[generate_scheduled_content(brand_id, iid, actor=actor) for iid in valid_ids],
        return_exceptions=True,
    )
    succeeded: list[str] = []
    failed: dict[str, str] = {}
    for iid, res in zip(valid_ids, results):
        if isinstance(res, Exception):
            failed[iid] = str(res)
        else:
            succeeded.append(iid)

    latest = get_brand_or_raise(brand_id)
    return {
        "brand": latest.model_dump(),
        "succeeded": succeeded,
        "failed": failed,
    }


def list_generated_content(brand_id: str, channel: str | None = None) -> list[dict[str, Any]]:
    """Return every generated content artifact (text drafts + VectorReels) for a brand."""
    brand = get_brand_or_raise(brand_id)
    out: list[dict[str, Any]] = []
    for item in brand.schedule:
        if not item.draft:
            continue
        if channel and channel != "all" and item.channel != channel:
            continue
        out.append(
            {
                "item_id": item.id,
                "channel": item.channel,
                "title": item.title,
                "date_label": item.date_label,
                "week": item.week,
                "month_day": item.month_day,
                "mood": item.mood,
                "status": item.status,
                "tags": item.tags,
                "wiki_links": item.wiki_links,
                "target_subreddit": item.target_subreddit,
                "competitive_edge": item.competitive_edge,
                "include_outro": bool(item.include_outro),
                "outro_cta": item.outro_cta or "",
                "draft": item.draft.model_dump(),
                "brand_fit": item.brand_fit.model_dump() if item.brand_fit else None,
            }
        )
    out.sort(key=lambda x: x["draft"].get("generated_at", ""), reverse=True)
    return out


async def run_brand_judge(brand_id: str, req: JudgeContentRequest):
    brand = get_brand_or_raise(brand_id)
    return await judge_brand_fit(
        brand=brand,
        content=req.content,
        channel=req.channel,
        include_rewrite=req.include_rewrite,
    )


async def delete_brand_brain(brand_id: str) -> dict[str, Any]:
    """Delete a brand identity & workspace completely from disk and memory."""
    # Check existence without triggering re-seeding of already deleted demos
    if not load_brand(brand_id):
        raise KeyError(f"Brand '{brand_id}' not found")
    deleted = delete_brand_storage(brand_id)
    if not deleted:
        raise KeyError(f"Brand '{brand_id}' not found")
    return {"deleted": True, "id": brand_id}


async def recreate_brand_brain(
    brand_id: str,
    *,
    scope: str = "identity",
    instruction: str | None = None,
) -> BrandBrain:
    """Recreate either a brand's Identity tokens/voice DNA or rebuild the entire Brand Center in-place."""
    brand = get_brand_or_raise(brand_id)
    brief_parts = [
        f"Brand: {brand.name}",
        f"Category: {brand.category}",
        f"Current positioning: {brand.tokens.positioning or brand.tokens.one_liner or brand.tokens.tagline}",
    ]
    if brand.sources:
        src_excerpt = " | ".join(s.excerpt for s in brand.sources[:2] if s.excerpt)
        if src_excerpt:
            brief_parts.append(f"Original brief & sources: {src_excerpt}")
    if instruction and instruction.strip():
        brief_parts.append(f"USER RECREATE DIRECTION (PRIORITIZE THIS): {instruction.strip()}")
    else:
        brief_parts.append(
            "USER RECREATE DIRECTION: Re-imagine this brand identity with a fresh, bolder, unmistakable color palette, sharper tagline, and distinct voice archetype."
        )
    combined_input = "\n".join(brief_parts)

    if scope == "full":
        lock = get_brand_lock(brand.id)
        ts = now_iso()
        async with lock:
            brand.status = "building"
            brand.error = None
            brand.progress_pct = 10
            brand.progress_message = "Recreating full Brand Center from scratch..."
            brand.sections = BrandSections(
                identity=SectionState(status="generating", message="Re-synthesizing identity tokens...", updated_at=ts),
                wiki=SectionState(status="pending", message="Queued for rebuild...", updated_at=ts),
                strategy=SectionState(status="pending", message="Queued for rebuild...", updated_at=ts),
                schedule=SectionState(status="pending", message="Queued for rebuild...", updated_at=ts),
                graph=SectionState(status="pending", message="Queued for rebuild...", updated_at=ts),
            )
            _append_log(
                brand,
                "founder",
                "recreate_full",
                brand.id,
                f"Started full Brand Center rebuild{f': {instruction.strip()[:60]}' if instruction else ''}",
            )
            save_brand(brand)

        channels = [c.channel for c in brand.channels] or [
            "vectorreel",
            "ig_carousel",
            "x_thread",
            "linkedin",
            "reddit",
            "article",
        ]
        req = CreateBrandRequest(
            name=brand.name,
            input_text=combined_input,
            url=brand.domain_url,
            selected_channels=channels,
        )
        asyncio.create_task(_run_brand_build_pipeline(brand, req))
        return brand

    # Default scope == "identity": fast in-place Identity regeneration keeping existing schedule & generated assets
    lock = get_brand_lock(brand.id)
    async with lock:
        brand.sections.identity = SectionState(
            status="generating",
            message="Re-synthesizing colors, typography & voice DNA...",
            updated_at=now_iso(),
        )
        save_brand(brand)

    try:
        research_text, url_signals, _ = await gather_brand_research(combined_input, brand.domain_url)
        id_out = await synthesize_identity(
            name_hint=brand.name,
            input_text=combined_input,
            answers={"recreate_direction": instruction.strip()} if instruction and instruction.strip() else {},
            url_signals=url_signals,
            research_text=research_text,
        )
        async with lock:
            ts = now_iso()
            if id_out.category:
                brand.category = id_out.category
            brand.tokens = id_out.tokens
            if url_signals.get("logo_url") and not brand.tokens.logo_url:
                brand.tokens.logo_url = str(url_signals["logo_url"])
            if url_signals.get("logo_svg") and not brand.tokens.logo_svg:
                brand.tokens.logo_svg = str(url_signals["logo_svg"])
            has_triage = any(t.decision == "pending" for t in brand.tokens.triage_findings)
            brand.sections.identity = SectionState(
                status="needs_review" if has_triage else "ready",
                message="Recreated fresh brand identity & voice DNA",
                updated_at=ts,
            )
            _append_log(
                brand,
                "founder",
                "recreate_identity",
                "identity",
                f"Recreated identity tokens & voice DNA{f' ({instruction.strip()[:60]})' if instruction else ''}",
            )
            save_brand(brand)
        return brand
    except Exception as exc:
        async with lock:
            brand.sections.identity = SectionState(
                status="error", message=str(exc)[:140], updated_at=now_iso()
            )
            save_brand(brand)
        raise


async def regenerate_component(brand_id: str, req: RegenerateComponentRequest) -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    if req.kind == "identity":
        return await recreate_brand_brain(brand_id, scope="identity", instruction=req.instruction)
    if req.kind == "schedule_item" and req.target_id:
        item = next((s for s in brand.schedule if s.id == req.target_id), None)
        if not item:
            raise KeyError(f"Schedule item '{req.target_id}' not found")
        async with get_brand_lock(brand.id):
            item.status = "generating"
            save_brand(brand)
        refreshed = await regenerate_schedule_item_ai(brand, item, req.instruction)
        async with get_brand_lock(brand.id):
            idx = next(i for i, s in enumerate(brand.schedule) if s.id == item.id)
            brand.schedule[idx] = refreshed
            _append_log(brand, "fab16-agent", "regen_schedule_item", item.id, f"Regenerated scheduled brief '{refreshed.title[:50]}'")
            save_brand(brand)
        return brand

    if req.kind == "wiki_page" and req.target_id:
        return await run_wiki_instruction(
            brand_id,
            WikiInstructRequest(
                instruction=req.instruction or "Tighten, sharpen, and enrich this wiki page with concrete brand rules and [[wiki:...]] cross-links.",
                target_wiki_id=req.target_id,
                mode="apply",
                actor="fab16-agent",
            ),
        )

    if req.kind == "schedule":
        async with get_brand_lock(brand.id):
            brand.sections.schedule = SectionState(
                status="generating", message="Regenerating 2-week Content Schedule...", updated_at=now_iso()
            )
            save_brand(brand)
        channels = [c.channel for c in brand.channels] or ["vectorreel", "ig_carousel", "x_thread", "linkedin", "reddit", "article"]
        sched_out = await synthesize_schedule(brand, channels)
        valid_wiki_ids = {w.id for w in brand.wiki_pages}
        async with get_brand_lock(brand.id):
            for idx, item in enumerate(sched_out.items):
                item.id = f"sched:{idx + 1:02d}"
                item.tags = sorted({normalize_tag(t) for t in item.tags if normalize_tag(t)})
                item.wiki_links = [w for w in item.wiki_links if w in valid_wiki_ids] or ["wiki:voice-and-language"]
                item.status = "planned"
            brand.schedule = sched_out.items
            ensure_schedule_dates_and_times(brand)
            brand.sections.schedule = SectionState(
                status="ready", message=f"Refreshed {len(brand.schedule)} scheduled items", updated_at=now_iso()
            )
            _append_log(brand, "fab16-scheduler", "regen_schedule", "schedule", "Regenerated full 2-week Content Schedule")
            save_brand(brand)
        return brand

    raise ValueError(f"Unsupported regeneration target: {req.kind}")


def query_knowledge_graph(brand_id: str, tag: str | None = None, node_id: str | None = None) -> dict[str, Any]:
    brand = get_brand_or_raise(brand_id)
    graph: KnowledgeGraphPayload = build_knowledge_graph(brand)
    payload = graph.model_dump()
    if tag:
        nt = normalize_tag(tag)
        matched_nodes = [n for n in graph.nodes if nt in n.tags]
        matched_ids = {n.id for n in matched_nodes}
        # Include 1-hop neighbors connected to matched schedules or wiki pages
        connected_edges = [
            e for e in graph.edges if e.source in matched_ids or e.target in matched_ids or nt in e.tags
        ]
        payload["filter"] = {
            "tag": nt,
            "matched_node_ids": sorted(matched_ids),
            "matched_schedule_ids": [n.id for n in matched_nodes if n.kind == "schedule"],
            "matched_edge_ids": [e.id for e in connected_edges],
        }
    elif node_id:
        connected_edges = [e for e in graph.edges if e.source == node_id or e.target == node_id]
        nbr_ids = {node_id} | {e.source for e in connected_edges} | {e.target for e in connected_edges}
        payload["filter"] = {
            "node_id": node_id,
            "matched_node_ids": sorted(nbr_ids),
            "matched_schedule_ids": [n.id for n in graph.nodes if n.id in nbr_ids and n.kind == "schedule"],
            "matched_edge_ids": [e.id for e in connected_edges],
        }
    return payload


def compile_brand_context(brand_id: str, task: str = "general", channel: str | None = None) -> dict[str, Any]:
    """Task-scoped Context Router for MCP & external agents (returns high-signal subset, zero noise)."""
    brand = get_brand_or_raise(brand_id)
    low_task = f"{task} {channel or ''}".lower()

    include_wiki_ids = {"wiki:essence", "wiki:voice-and-language", "wiki:anti-patterns"}
    if any(k in low_task for k in ("ui", "page", "design", "web", "css", "component", "visual", "slide", "video", "reel", "carousel", "instagram")):
        include_wiki_ids.add("wiki:visual-system")
    if any(k in low_task for k in ("video", "reel", "motion", "audio", "voice", "vectorreel", "carousel", "ig_carousel", "music")):
        include_wiki_ids.add("wiki:motion-and-sonic")
    if any(k in low_task for k in ("post", "thread", "reddit", "linkedin", "twitter", "x", "article", "strategy", "content", "schedule", "video", "reel", "carousel", "instagram")):
        include_wiki_ids.update({"wiki:content-pillars", "wiki:channels", "wiki:exemplars"})

    selected_wiki = [
        {"id": w.id, "layer": w.layer, "title": w.title, "tags": w.tags, "content_md": w.content_md}
        for w in brand.wiki_pages
        if w.id in include_wiki_ids
    ]
    chan_pb = next((c.model_dump() for c in brand.channels if channel and c.channel == channel), None)

    return {
        "brand_id": brand.id,
        "name": brand.name,
        "tagline": brand.tokens.tagline,
        "positioning": brand.tokens.positioning,
        "we_are": brand.tokens.we_are,
        "we_are_never": brand.tokens.we_are_never,
        "colors": [c.model_dump() for c in brand.tokens.colors],
        "typography": brand.tokens.typography.model_dump(),
        "motion_sonic": brand.tokens.motion_sonic.model_dump(),
        "voice": brand.tokens.voice.model_dump(),
        "anti_patterns": [a.model_dump() for a in brand.tokens.anti_patterns],
        "channel_playbook": chan_pb,
        "pillars": [p.model_dump() for p in brand.pillars],
        "wiki_pages": selected_wiki,
        "exemplars": [e.model_dump() for e in brand.exemplars[:3]],
    }


def export_brand_artifact(brand_id: str, fmt: str) -> tuple[str, str]:
    brand = get_brand_or_raise(brand_id)
    if fmt == "skill":
        return compile_skill_md(brand), "text/markdown"
    if fmt == "wiki":
        return compile_wiki_index_md(brand), "text/markdown"
    if fmt == "tokens":
        return brand.tokens.model_dump_json(indent=2), "application/json"
    raise ValueError(f"Unknown export format: {fmt}")
