from __future__ import annotations

import asyncio
import re
import uuid
from typing import Any

from app.fab16.ai_svc import (
    analyze_competitors_ai,
    analyze_intake,
    draft_brand_blueprint,
    gather_brand_research,
    generate_text_draft,
    instruct_wiki,
    judge_brand_fit,
    lint_brand_wiki,
    refine_brand_blueprint,
    regenerate_schedule_item_ai,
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
    GeneratedDraft,
    JudgeContentRequest,
    KnowledgeGraphPayload,
    PatchDecisionRequest,
    RegenerateComponentRequest,
    ScheduledContentItem,
    SectionState,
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


def get_all_brands(limit: int = 30) -> list[BrandBrain]:
    ensure_demo_brands()
    return list_brands(limit=limit)


def get_brand_or_raise(brand_id: str) -> BrandBrain:
    ensure_demo_brands()
    b = load_brand(brand_id)
    if not b:
        raise KeyError(f"Brand '{brand_id}' not found")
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
    for c in brand.competitors:
        formats = ", ".join(c.winning_formats) or "Editorial"
        angles = "; ".join(c.best_content_angles) or "Product positioning"
        blocks.append(
            f"## {c.name}\n"
            f"- **Positioning:** {c.positioning}\n"
            f"- **Winning Formats:** {formats}\n"
            f"- **Demand Signals:** {angles}\n"
            f"- **Cliché to Break:** {c.category_cliche}\n"
            f"- **Our Counter-Angle:** {c.our_counter_angle}"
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


async def refresh_brand_competitors(brand_id: str, query: str | None = None, actor: str = "human") -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
    q = (query or f"{brand.name} {brand.category}").strip()
    comp_res = await analyze_competitors_ai(q, brand.domain_url)
    async with get_brand_lock(brand.id):
        ts = now_iso()
        brand.competitors = comp_res.competitors
        comp_page = _build_competitor_wiki_page(brand, ts)
        idx = next((i for i, w in enumerate(brand.wiki_pages) if w.id == "wiki:competitor-intel"), None)
        if idx is not None:
            brand.wiki_pages[idx] = comp_page
        else:
            brand.wiki_pages.append(comp_page)
        for s in comp_res.sources[:4]:
            if not any(existing.url == s.url for existing in brand.sources):
                brand.sources.append(s)
        _append_log(brand, actor, "competitor_analysis", "wiki:competitor-intel", f"Analyzed {len(brand.competitors)} competitors via Tavily")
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


async def create_brand_brain(req: CreateBrandRequest) -> BrandBrain:
    ensure_demo_brands()
    raw_name = (req.name or req.input_text.split("\n")[0][:36]).strip()
    slug = _slugify(raw_name)
    ts = now_iso()
    brand = BrandBrain(
        id=slug,
        slug=slug,
        name=req.name or "New Brand",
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
        day_map = {"Mon": 1, "Tue": 2, "Wed": 3, "Thu": 4, "Fri": 5, "Sat": 6, "Sun": 7}
        computed_md = req.month_day if req.month_day is not None else ((max(1, min(4, req.week)) - 1) * 7 + day_map.get(req.day_label[:3], 1))
        if existing:
            existing.week = req.week
            existing.day_label = req.day_label
            existing.month_day = computed_md
            existing.date_label = req.date_label or f"Week {req.week} · {req.day_label}"
            existing.channel = req.channel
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
            if req.status:
                existing.status = req.status
                if req.status != "stale":
                    existing.stale_reason = None
        else:
            brand.schedule.append(
                ScheduledContentItem(
                    id=sid,
                    week=req.week,
                    day_label=req.day_label,
                    month_day=computed_md,
                    date_label=req.date_label or f"Week {req.week} · {req.day_label}",
                    channel=req.channel,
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
                    status=req.status or "planned",
                )
            )
        brand.sections.schedule.message = f"{len(brand.schedule)} items in content schedule"
        _append_log(brand, actor, "upsert_schedule", sid, f"Saved scheduled {req.channel}: {req.title[:60]}")
        save_brand(brand)
    return brand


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
            # Launch an actual VectorReel through the existing pipeline using Brand DNA!
            from app.models import CreateReelRequest
            from app.services.pipeline import create_reel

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
                mood=item.mood or brand.tokens.motion_sonic.voice_mood,
                language="en",
                voice_id=brand.tokens.motion_sonic.voice_id,
                num_scenes=4,
                music_enabled=True,
                music_track=brand.tokens.motion_sonic.music_track,
            )
            reel = create_reel(reel_req)
            async with get_brand_lock(brand.id):
                item.draft = GeneratedDraft(
                    headline=item.title,
                    body=f"VectorReel job launched with {brand.name}'s sonic & visual DNA.\n\nHook: {item.hook}\nPrompt: {item.generation_prompt}",
                    dna_trace=[
                        f"Theme: {brand.tokens.motion_sonic.vectorreel_theme} (from [[wiki:visual-system]])",
                        f"Gradium Voice: {brand.tokens.motion_sonic.voice_name} · mood={item.mood}",
                        f"Music Bed: {brand.tokens.motion_sonic.music_track}",
                    ],
                    reel_id=reel.id,
                    generated_at=now_iso(),
                )
                item.status = "ready"
                _append_log(brand, actor, "launch_vectorreel", item.id, f"Launched VectorReel {reel.id} for '{item.title[:50]}'")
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


async def regenerate_component(brand_id: str, req: RegenerateComponentRequest) -> BrandBrain:
    brand = get_brand_or_raise(brand_id)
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
        channels = [c.channel for c in brand.channels] or ["vectorreel", "x_thread", "linkedin", "reddit", "article"]
        sched_out = await synthesize_schedule(brand, channels)
        valid_wiki_ids = {w.id for w in brand.wiki_pages}
        async with get_brand_lock(brand.id):
            for idx, item in enumerate(sched_out.items):
                item.id = f"sched:{idx + 1:02d}"
                item.tags = sorted({normalize_tag(t) for t in item.tags if normalize_tag(t)})
                item.wiki_links = [w for w in item.wiki_links if w in valid_wiki_ids] or ["wiki:voice-and-language"]
                item.status = "planned"
            brand.schedule = sched_out.items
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
    if any(k in low_task for k in ("ui", "page", "design", "web", "css", "component", "visual", "slide", "video", "reel")):
        include_wiki_ids.add("wiki:visual-system")
    if any(k in low_task for k in ("video", "reel", "motion", "audio", "voice", "vectorreel")):
        include_wiki_ids.add("wiki:motion-and-sonic")
    if any(k in low_task for k in ("post", "thread", "reddit", "linkedin", "twitter", "x", "article", "strategy", "content", "schedule", "video", "reel")):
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
