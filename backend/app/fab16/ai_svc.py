from __future__ import annotations

import asyncio
import json
import re
import subprocess
import sys
from collections import Counter
from typing import Any
from urllib.parse import urljoin

import httpx
from google import genai
from google.genai import types
from pydantic import BaseModel, Field
from tavily import TavilyClient

from app.config import settings
from app.fab16.models import (
    AntiPattern,
    AudienceSegment,
    BlueprintAnglePreview,
    BlueprintPillarPreview,
    BrandBrain,
    BrandBlueprint,
    BrandFitVerdict,
    BrandSource,
    BrandTokens,
    ChannelPlaybook,
    ColorRole,
    CompetitorAnalysisResponse,
    CompetitorProfile,
    ContentChannel,
    ContentPillar,
    DeterministicCheck,
    Exemplar,
    GeneratedDraft,
    IntakeAnalyzeResponse,
    IntakeQuestion,
    MotionSonicSpec,
    ScheduledContentItem,
    TriageFinding,
    TypographySpec,
    VoiceLanguageSpec,
    WikiPage,
    WikiPatchProposal,
)
from app.services.tavily_svc import research_topic

URL_RE = re.compile(r"https?://[^\s<>\"']+", re.IGNORECASE)
HEX_RE = re.compile(r"#(?:[0-9a-fA-F]{6})\b")
RGB_RE = re.compile(r"rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([0-9.]+))?\s*\)")

# Model routing: Gemini 4 Neon for deep taste/strategy synthesis & judging;
# Gemini 4 Hydrogen for fast interactive intake, single-item drafts & quick edits.
MODEL_COMPLEX = "gemini-4-neon"
MODEL_FAST = "gemini-4-hydrogen"


def _genai_client() -> genai.Client:
    return genai.Client(api_key=settings.gemini_api_key)


def _rgb_str_to_hex(rgb_str: str) -> str | None:
    m = RGB_RE.search(rgb_str or "")
    if not m:
        return None
    r, g, b = int(m.group(1)), int(m.group(2)), int(m.group(3))
    alpha = float(m.group(4)) if m.group(4) is not None else 1.0
    if alpha < 0.15:
        return None
    return f"#{min(255, r):02X}{min(255, g):02X}{min(255, b):02X}"


def _crawl_with_chrome_sync(url: str) -> dict[str, Any]:
    """Capture true rendered computed DOM colors, fonts & screenshot via system Chrome + Playwright."""
    script = r"""
import base64, json, sys
url = sys.argv[1]
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, channel="chrome")
    page = b.new_page(viewport={"width": 1280, "height": 800})
    page.goto(url, wait_until="domcontentloaded", timeout=11000)
    page.wait_for_timeout(1400)
    data = page.evaluate('''() => {
      const pick = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const cs = getComputedStyle(el);
        return { bg: cs.backgroundColor, color: cs.color, font: cs.fontFamily };
      };
      const buttons = Array.from(document.querySelectorAll('a, button')).slice(0, 40).map(el => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return { text: (el.textContent || '').trim().slice(0, 30), bg: cs.backgroundColor, color: cs.color, area: r.width * r.height };
      }).filter(x => x.area > 800 && x.bg && x.bg !== 'rgba(0, 0, 0, 0)' && x.bg !== 'transparent');
      const themeMeta = document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '';
      const rootVars = {};
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          for (const rule of Array.from(sheet.cssRules || [])) {
            if (rule.selectorText && rule.selectorText.includes(':root') && rule.style) {
              for (const prop of Array.from(rule.style)) {
                if (prop.startsWith('--') && /color|brand|accent|primary|bg|surface|ink/i.test(prop)) {
                  rootVars[prop] = rule.style.getPropertyValue(prop).trim();
                }
              }
            }
          }
        } catch {}
      }
      return {
        title: document.title || '',
        body: pick('body'),
        header: pick('header, nav'),
        h1: pick('h1'),
        buttons: buttons.slice(0, 10),
        themeMeta,
        rootVars,
      };
    }''')
    shot = page.screenshot(type="jpeg", quality=68)
    b.close()
    data["screenshot_b64"] = base64.b64encode(shot).decode("ascii")
    print(json.dumps(data))
"""
    for py_bin in ("python3", sys.executable):
        try:
            proc = subprocess.run(
                [py_bin, "-c", script, url],
                capture_output=True,
                text=True,
                timeout=18,
                check=True,
            )
            parsed = json.loads(proc.stdout.strip().splitlines()[-1])
            return parsed
        except Exception:
            continue
    return {}


def _extract_url_signals_sync(url: str) -> dict[str, Any]:
    """True computed-DOM + linked-CSS + screenshot brand extractor (fixes naive HTML regex drift!)."""
    out: dict[str, Any] = {
        "url": url,
        "title": "",
        "colors": [],
        "computed_roles": {},
        "fonts": [],
        "meta_desc": "",
        "screenshot_bytes": None,
    }

    # 1. Try real rendered DOM + screenshot via headless Chrome first
    chrome_data = _crawl_with_chrome_sync(url)
    role_colors: dict[str, str] = {}
    fonts_found: list[str] = []
    if chrome_data:
        out["title"] = (chrome_data.get("title") or "")[:120]
        if chrome_data.get("screenshot_b64"):
            import base64
            try:
                out["screenshot_bytes"] = base64.b64decode(chrome_data["screenshot_b64"])
            except Exception:
                pass
        body = chrome_data.get("body") or {}
        if body.get("bg"):
            hx = _rgb_str_to_hex(body["bg"])
            if hx:
                role_colors["body_canvas"] = hx
        if body.get("color"):
            hx = _rgb_str_to_hex(body["color"])
            if hx:
                role_colors["body_ink"] = hx
        if body.get("font"):
            fonts_found.append(body["font"].split(",")[0].strip().strip('"').strip("'"))

        h1 = chrome_data.get("h1") or {}
        if h1.get("color"):
            hx = _rgb_str_to_hex(h1["color"])
            if hx:
                role_colors["headline_ink"] = hx
        if h1.get("font"):
            fonts_found.append(h1["font"].split(",")[0].strip().strip('"').strip("'"))

        header = chrome_data.get("header") or {}
        if header.get("bg"):
            hx = _rgb_str_to_hex(header["bg"])
            if hx:
                role_colors["header_surface"] = hx

        # Pick strongest non-neutral button color as CTA accent
        btn_hexes: list[str] = []
        for btn in chrome_data.get("buttons") or []:
            hx = _rgb_str_to_hex(btn.get("bg", ""))
            if hx and hx not in btn_hexes:
                btn_hexes.append(hx)
        if btn_hexes:
            role_colors["cta_buttons"] = ", ".join(btn_hexes[:4])

        if chrome_data.get("themeMeta"):
            role_colors["meta_theme_color"] = chrome_data["themeMeta"]
        if chrome_data.get("rootVars"):
            out["css_vars"] = dict(list(chrome_data["rootVars"].items())[:14])

    # 2. Supplement with linked CSS stylesheet parsing (fast fallback & extra color vars)
    css_hexes: list[str] = []
    try:
        with httpx.Client(timeout=8.0, follow_redirects=True, headers={"User-Agent": "Fab16BrandBot/2.0"}) as client:
            r = client.get(url)
            html = r.text[:140_000]
            if not out["title"]:
                title_m = re.search(r"<title[^>]*>([^<]+)</title>", html, re.IGNORECASE)
                if title_m:
                    out["title"] = re.sub(r"\s+", " ", title_m.group(1)).strip()[:120]
            desc_m = re.search(
                r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']+)["\']',
                html,
                re.IGNORECASE,
            )
            if desc_m:
                out["meta_desc"] = desc_m.group(1).strip()[:280]
            css_links = re.findall(r'<link[^>]+rel=["\']stylesheet["\'][^>]+href=["\']([^"\']+)["\']', html, re.IGNORECASE)
            corpus = html
            for href in css_links[:3]:
                try:
                    cr = client.get(urljoin(url, href))
                    corpus += "\n" + cr.text[:90_000]
                except Exception:
                    continue
            css_hexes = [h.upper() for h in HEX_RE.findall(corpus)]
            for f in re.findall(r"family=([A-Za-z0-9+_-]+)", corpus):
                fonts_found.append(f.replace("+", " "))
    except Exception:
        pass

    merged_colors: list[str] = []
    for v in role_colors.values():
        for h in HEX_RE.findall(v):
            hu = h.upper()
            if hu not in merged_colors:
                merged_colors.append(hu)
    for h, _cnt in Counter(css_hexes).most_common(12):
        if h not in merged_colors:
            merged_colors.append(h)

    out["computed_roles"] = role_colors
    out["colors"] = merged_colors[:8]
    out["fonts"] = list(dict.fromkeys(f for f in fonts_found if f and len(f) < 40))[:6]
    return out


# ---------------------------------------------------------------------------
# 0b. Dedicated Tavily Competitor & Content-Opening Intelligence (Neon + Tavily)
# ---------------------------------------------------------------------------

class _CompetitorSynthOut(BaseModel):
    brand_name: str
    category: str
    whitespace_summary: str = Field(description="1-2 crisp sentences on the visual & content whitespace this brand can own.")
    top_demand_signals: list[str] = Field(description="3-4 short proven topics/formats earning attention in this category.")
    cliches_to_break: list[str] = Field(description="3-4 short overused competitor clichés to invert.")
    competitors: list[CompetitorProfile] = Field(description="3 real competitors with winning formats, best angles, clichés, and counter-angles.")


def _tavily_competitor_search_sync(query: str, url: str | None = None) -> tuple[str, list[BrandSource]]:
    from app.fab16.storage import now_iso

    if not settings.tavily_api_key:
        return f"Target: {query}", []

    client = TavilyClient(api_key=settings.tavily_api_key)
    ts = now_iso()
    clean_q = query.strip()[:180]
    sources: list[BrandSource] = []
    chunks: list[str] = []

    queries = [
        f"{clean_q} top competitors alternatives comparison",
        f"site:reddit.com {clean_q} review OR complaints OR best alternative",
        f"{clean_q} best content marketing viral posts blog teardowns",
    ]
    seen_urls: set[str] = set()
    for q_idx, q_str in enumerate(queries):
        try:
            res = client.search(query=q_str[:360], search_depth="basic", max_results=4, include_answer=True)
            ans = (res.get("answer") or "").strip()
            if ans:
                chunks.append(f"[Search {q_idx + 1} Summary: {q_str}]\n{ans}")
            for item in res.get("results", [])[:4]:
                u = (item.get("url") or "").strip()
                t = (item.get("title") or u).strip()
                c = (item.get("content") or "").strip()
                if c:
                    chunks.append(f"- {t} ({u}): {c[:420]}")
                if u and u not in seen_urls:
                    seen_urls.add(u)
                    sources.append(
                        BrandSource(
                            id=f"src:comp-{len(sources) + 1}",
                            kind="research",
                            title=t[:100],
                            url=u,
                            excerpt=c[:200],
                            captured_at=ts,
                        )
                    )
        except Exception:
            continue

    return "\n\n".join(chunks)[:7500], sources[:8]


def _analyze_competitors_sync(query: str, research_text: str, sources: list[BrandSource]) -> CompetitorAnalysisResponse:
    client = _genai_client()
    prompt = f"""You are Fab16's Competitive Brand & Content Strategist.
Analyze the real competitive landscape for this brand/topic using the live Tavily search results below.

Target Brand / Topic:
{query}

Live Tavily Competitor & Reddit/Content Research:
{research_text}

CORE RULE — "Steal the DEMAND SIGNAL, never the VOICE":
- Identify **3 real competitors** (`id`: `comp:1`, `comp:2`, `comp:3`) with their real URLs (if known), sharp 1-line positioning, 2 `winning_formats`, 2 `best_content_angles` that actually earn attention in this space, 1 `category_cliche` they overuse, and 1 crisp `our_counter_angle` showing how our brand wins differently.
- Keep EVERY field ultra-concise, scannable, and human-friendly (short punchy phrases, ZERO corporate bloat!).
- Include real `source_urls` from the Tavily results above."""

    resp = client.models.generate_content(
        model=MODEL_COMPLEX,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=_CompetitorSynthOut,
            temperature=0.45,
        ),
    )
    parsed = (
        _CompetitorSynthOut.model_validate(resp.parsed)
        if resp.parsed is not None
        else _CompetitorSynthOut.model_validate(json.loads(resp.text))
    )
    return CompetitorAnalysisResponse(
        query=query,
        brand_name=parsed.brand_name,
        category=parsed.category,
        whitespace_summary=parsed.whitespace_summary,
        top_demand_signals=parsed.top_demand_signals[:4],
        cliches_to_break=parsed.cliches_to_break[:4],
        competitors=parsed.competitors[:4],
        sources=sources[:6],
    )


async def analyze_competitors_ai(query: str, url: str | None = None) -> CompetitorAnalysisResponse:
    research_text, sources = await asyncio.to_thread(_tavily_competitor_search_sync, query, url)
    return await asyncio.to_thread(_analyze_competitors_sync, query, research_text, sources)


async def gather_brand_research(input_text: str, url: str | None = None) -> tuple[str, dict[str, Any], list[dict[str, str]]]:
    urls = URL_RE.findall(input_text)
    target_url = (url or (urls[0] if urls else "")).strip() or None

    tasks: list[Any] = [research_topic(target_url or input_text)]
    if target_url:
        tasks.append(asyncio.to_thread(_extract_url_signals_sync, target_url))
    else:
        tasks.append(asyncio.sleep(0))

    res = await asyncio.gather(*tasks, return_exceptions=True)
    research_text = f"User Brief: {input_text}"
    sources_meta: list[dict[str, str]] = []
    if not isinstance(res[0], Exception):
        rt, srcs = res[0]
        research_text = rt
        sources_meta = [{"title": s.title, "url": s.url, "snippet": s.snippet} for s in srcs]

    url_signals: dict[str, Any] = {}
    if target_url and len(res) > 1 and isinstance(res[1], dict):
        url_signals = res[1]

    return research_text, url_signals, sources_meta


# ---------------------------------------------------------------------------
# 1. Adaptive Onboarding Intake Analyzer (asks follow-ups ONLY when needed!)
# ---------------------------------------------------------------------------

def _analyze_intake_sync(input_text: str, url_signals: dict[str, Any], research_snippet: str) -> IntakeAnalyzeResponse:
    client = _genai_client()
    has_url = bool(url_signals.get("url"))
    prompt = f"""You are Fab16's proactive Brand Strategist & Taste Director onboarding a user into their living Brand Brain.

User Input:
{input_text}

Extracted URL Signals (if any):
{json.dumps(url_signals, indent=2)}

Quick Web Context:
{research_snippet[:1800]}

Decide if we need follow-up questions:
- If the user provided a rich website URL with clear brand identity OR a detailed multi-sentence brief specifying audience, tone, and aesthetic -> set `input_richness: "rich"`, `needs_followup: false`, `questions: []`.
- If the user gave a short from-scratch description (e.g., "AI tool for architects", "matcha shop in Berlin") where tone, visual taste, or target channels are NOT yet specified -> set `input_richness: "sparse"` (or `"partial"`), `needs_followup: true`, and generate **2 to 4 ultra-sharp, tactile follow-up questions** ONLY for what is actually missing!

CRITICAL RULES FOR FOLLOW-UP QUESTIONS (NEVER ask boring "What is your tone?"):
1. `kind: "voice_sample"` — Write **3 real, vivid sample opening headlines/hooks FOR THIS EXACT COMPANY** in 3 contrasting voices (e.g., Sharp/Dry, Warm Craft Editorial, Bold Manifesto). Put the actual sample line in `option.preview`!
2. `kind: "visual_gravity"` (only if no website colors detected) — Propose **3 to 4 distinct visual directions** tailored to this category, each with 3 hex codes in `option.swatches` (`[canvas, ink, accent]`) and a crisp 6-word aesthetic cue in `option.preview`.
3. `kind: "anti_cliche"` — Offer **4 specific clichés in THIS category** that the brand might want to ban (`multi_select: true`).
4. `kind: "channels"` — Offer 5 channel options (`vectorreel`, `x_thread`, `linkedin`, `reddit`, `article`) with `multi_select: true` so we tailor the Content Schedule.

Keep questions crisp, tasteful, and tailored 100% to the user's input."""

    resp = client.models.generate_content(
        model=MODEL_FAST,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=IntakeAnalyzeResponse,
            temperature=0.65,
        ),
    )
    if resp.parsed is not None:
        out = IntakeAnalyzeResponse.model_validate(resp.parsed)
    else:
        out = IntakeAnalyzeResponse.model_validate(json.loads(resp.text))
    if has_url and not out.detected_url:
        out.detected_url = url_signals.get("url")
    if url_signals.get("colors") and not out.detected_colors:
        out.detected_colors = url_signals["colors"][:6]
    return out


async def analyze_intake(input_text: str, url: str | None = None) -> IntakeAnalyzeResponse:
    urls = URL_RE.findall(input_text)
    target_url = (url or (urls[0] if urls else "")).strip() or None
    url_signals: dict[str, Any] = {}
    research_snippet = ""
    if target_url:
        rt, url_signals, _ = await gather_brand_research(input_text, target_url)
        research_snippet = rt[:1800]
    return await asyncio.to_thread(_analyze_intake_sync, input_text, url_signals, research_snippet)


# ---------------------------------------------------------------------------
# 1b. Pre-Wiki Brand Blueprint Summary & Interactive Refinement (Gemini 4 Neon)
# ---------------------------------------------------------------------------

class _BlueprintSynthOut(BaseModel):
    name: str
    category: str
    llm_take: str = Field(
        description="Candid, insightful 2-4 sentence Brand Director read explaining what the LLM sees in this brand, its sharpest creative tension, and why this visual/verbal direction gives it an unmistakable edge."
    )
    tokens: BrandTokens
    planned_pillars: list[BlueprintPillarPreview]
    preview_angles: list[BlueprintAnglePreview]


class _BlueprintRefineOut(BaseModel):
    name: str
    category: str
    llm_take: str
    tokens: BrandTokens
    planned_pillars: list[BlueprintPillarPreview]
    selected_channels: list[ContentChannel]
    preview_angles: list[BlueprintAnglePreview]
    adjustment_summary: str = Field(
        description="Crisp 1-2 sentence summary of exactly what was adjusted across identity, palette, voice, or strategy."
    )


def _draft_blueprint_sync(
    name_hint: str | None,
    input_text: str,
    answers: dict[str, Any],
    selected_channels: list[ContentChannel],
    url_signals: dict[str, Any],
    research_text: str,
    comp_res: CompetitorAnalysisResponse | None,
) -> _BlueprintSynthOut:
    client = _genai_client()
    clean_signals = {k: v for k, v in url_signals.items() if k != "screenshot_bytes"}
    comp_block = comp_res.model_dump_json(exclude={"sources"}, indent=2) if comp_res else "{}"

    prompt = f"""You are Fab16's Chief Brand & Strategy Director preparing a **crisp, visual-first Brand Blueprint Summary** BEFORE compiling the full LLM Wiki.

Company Name Hint: {name_hint or "Infer a crisp memorable brand name"}
User Brief / Input:
{input_text}

Onboarding Taste Choices:
{json.dumps(answers, indent=2)}

Target Channels: {selected_channels}

Live Rendered Website Signals (Computed DOM colors, CSS vars, fonts):
{json.dumps(clean_signals, indent=2)}

Live Tavily Competitor Intelligence:
{comp_block[:2400]}

Live Research Context:
{research_text[:2000]}

CRITICAL COLOR ACCURACY RULE:
- If a live website screenshot AND/OR `computed_roles` (`body_canvas`, `body_ink`, `header_surface`, `cta_buttons`) are provided, YOU MUST faithfully extract the **actual signature colors** visible on the rendered site (do NOT invent random colors!). Put any secondary/inconsistent color into `triage_findings`.

Produce a sharp, human-friendly, low-bloat Blueprint:
1. `llm_take`: 2 crisp sentences (no fluff!) explaining the brand's sharpest edge against competitors.
2. `tokens`:
   - 5-6 exact `ColorRole` entries (`canvas`, `surface`, `ink`, `muted`, `accent`, `border`) with real hex codes.
   - Cohesive `typography` + `motion_sonic` (match one Gradium voice: `2fVrabArxRdGtVgb` Marshall/curious, `POBHtemksfWQbng0` Garrett/cinematic, `m7fJRmVaJjG2TL1c` Thomas/witty, `ShNU5dzYbQnT1B5z` Nolan/conversational, `MZWrEHL2Fe_uc2Rv` James/bold; pick fitting `music_track` and `vectorreel_theme`).
   - Concise `voice` (`archetype`, `tone_axes`, 3 `signature_moves`, 4 `use_phrases`, 5 `banned_phrases`, punchy `sample_headline` & 2-sentence `sample_paragraph`).
   - 2-3 sharp `anti_patterns` and 2 `triage_findings` (`decision: "pending"`).
3. `planned_pillars`: 3 distinct Content Pillars (`name`, crisp 1-sentence `thesis`, `tags`) informed by competitor whitespace.
4. `preview_angles`: 3 concrete sample content pieces (from {selected_channels}) adapting winning competitor demand signals in THIS brand's unmistakable voice."""

    contents: Any = prompt
    shot_bytes = url_signals.get("screenshot_bytes")
    if isinstance(shot_bytes, (bytes, bytearray)) and len(shot_bytes) > 500:
        contents = [
            types.Part.from_bytes(data=bytes(shot_bytes), mime_type="image/jpeg"),
            prompt,
        ]

    resp = client.models.generate_content(
        model=MODEL_COMPLEX,
        contents=contents,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=_BlueprintSynthOut,
            temperature=0.68,
        ),
    )
    if resp.parsed is not None:
        return _BlueprintSynthOut.model_validate(resp.parsed)
    return _BlueprintSynthOut.model_validate(json.loads(resp.text))


async def draft_brand_blueprint(
    name_hint: str | None,
    input_text: str,
    url: str | None,
    answers: dict[str, Any],
    selected_channels: list[ContentChannel],
) -> BrandBlueprint:
    from app.fab16.storage import now_iso

    # Run site visual/DOM crawl + general research AND Tavily competitor analysis in parallel!
    res_gather, comp_res = await asyncio.gather(
        gather_brand_research(input_text, url),
        analyze_competitors_ai(name_hint or input_text, url),
        return_exceptions=True,
    )
    if isinstance(res_gather, Exception):
        research_text, url_signals, sources_meta = f"Brief: {input_text}", {}, []
    else:
        research_text, url_signals, sources_meta = res_gather

    comp_obj: CompetitorAnalysisResponse | None = (
        comp_res if isinstance(comp_res, CompetitorAnalysisResponse) else None
    )

    out = await asyncio.to_thread(
        _draft_blueprint_sync,
        name_hint,
        input_text,
        answers,
        selected_channels,
        url_signals,
        research_text,
        comp_obj,
    )
    ts = now_iso()
    detected_url = url_signals.get("url") or url or None
    sources = [
        BrandSource(
            id="src:brief",
            kind="url" if detected_url else "description",
            title=detected_url or "Founder onboarding brief",
            url=detected_url,
            excerpt=input_text[:320],
            captured_at=ts,
        )
    ] + [
        BrandSource(
            id=f"src:web-{idx + 1}",
            kind="research",
            title=s["title"][:100],
            url=s["url"],
            excerpt=s["snippet"][:220],
            captured_at=ts,
        )
        for idx, s in enumerate(sources_meta[:3])
    ] + (comp_obj.sources[:3] if comp_obj else [])

    return BrandBlueprint(
        name=out.name,
        category=out.category,
        domain_url=detected_url,
        llm_take=out.llm_take,
        tokens=out.tokens,
        planned_pillars=out.planned_pillars,
        selected_channels=selected_channels,
        preview_angles=out.preview_angles,
        competitors=comp_obj.competitors if comp_obj else [],
        whitespace_summary=comp_obj.whitespace_summary if comp_obj else "",
        extracted_live_colors=url_signals.get("colors", [])[:6],
        research_summary=research_text[:2800],
        sources=sources[:8],
        revision=1,
        adjustment_summary="",
    )


def _refine_blueprint_sync(blueprint: BrandBlueprint, adjustment_prompt: str) -> _BlueprintRefineOut:
    client = _genai_client()
    prompt = f"""You are Fab16's Chief Brand & Strategy Director refining a **Brand Blueprint Summary** based on direct user feedback BEFORE the LLM Wiki is compiled.

Current Brand Blueprint (Revision {blueprint.revision}):
{blueprint.model_dump_json(exclude={"research_summary", "sources"}, indent=2)}

User's Adjustment Request:
\"\"\"{adjustment_prompt}\"\"\"

RULES:
- Apply the user's adjustment **decisively and coherently** across every affected part:
  - If they ask to change vibe/palette (e.g. "warmer light paper", "more technical & dark", "bold Swiss red"), update `colors`, `vectorreel_theme`, `motion_sonic`, `sample_headline`, and `llm_take` so everything matches!
  - If they ask to change tone/voice (e.g. "more playful", "less witty, more serious", "ban X"), update `voice`, `motion_sonic.voice_id`/`voice_name`/`voice_mood`, `sample_headline`, `sample_paragraph`, `anti_patterns`, and `preview_angles`!
  - If they ask to change strategy/channels/audience (e.g. "focus on Reddit and TikTok, drop LinkedIn", "target enterprise CTOs"), update `selected_channels`, `planned_pillars`, and `preview_angles`!
  - Preserve everything the user did NOT ask to change.
- Write a crisp `adjustment_summary` telling the user exactly what changed."""

    resp = client.models.generate_content(
        model=MODEL_COMPLEX,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=_BlueprintRefineOut,
            temperature=0.65,
        ),
    )
    if resp.parsed is not None:
        return _BlueprintRefineOut.model_validate(resp.parsed)
    return _BlueprintRefineOut.model_validate(json.loads(resp.text))


async def refine_brand_blueprint(blueprint: BrandBlueprint, adjustment_prompt: str) -> BrandBlueprint:
    out = await asyncio.to_thread(_refine_blueprint_sync, blueprint, adjustment_prompt)
    return BrandBlueprint(
        name=out.name,
        category=out.category,
        domain_url=blueprint.domain_url,
        llm_take=out.llm_take,
        tokens=out.tokens,
        planned_pillars=out.planned_pillars,
        selected_channels=out.selected_channels or blueprint.selected_channels,
        preview_angles=out.preview_angles,
        competitors=blueprint.competitors,
        whitespace_summary=blueprint.whitespace_summary,
        extracted_live_colors=blueprint.extracted_live_colors,
        research_summary=blueprint.research_summary,
        sources=blueprint.sources,
        revision=blueprint.revision + 1,
        adjustment_summary=out.adjustment_summary,
    )


# ---------------------------------------------------------------------------
# 2. Multi-Stage Brand Brain Synthesis (Identity -> Wiki & Strategy -> Schedule)
# ---------------------------------------------------------------------------

class _IdentitySynthOut(BaseModel):
    brand_name: str
    category: str
    tokens: BrandTokens


class _WikiAndStrategyOut(BaseModel):
    wiki_pages: list[WikiPage]
    audiences: list[AudienceSegment]
    pillars: list[ContentPillar]
    channels: list[ChannelPlaybook]
    exemplars: list[Exemplar]


class _ScheduleSynthOut(BaseModel):
    items: list[ScheduledContentItem]


def _synthesize_identity_sync(
    name_hint: str | None,
    input_text: str,
    answers: dict[str, Any],
    url_signals: dict[str, Any],
    research_text: str,
) -> _IdentitySynthOut:
    client = _genai_client()
    prompt = f"""You are Fab16's Chief Brand & Design Systems Architect.
Build a razor-sharp, opinionated, unmistakable Brand Identity & Executable Token System.

Company Name Hint: {name_hint or "Infer a crisp memorable brand name"}
User Description / Brief:
{input_text}

Onboarding Taste Choices (if provided):
{json.dumps(answers, indent=2)}

Extracted Website Signals (if any):
{json.dumps(url_signals, indent=2)}

Market Research Context (Tavily):
{research_text[:2800]}

REQUIRED PRECISION:
- `colors`: Provide 5 to 6 exact `ColorRole` entries (`canvas`, `surface`, `ink`, `muted`, `accent`, `border`) with real high-contrast hex codes and specific usage instructions.
- `typography`: Choose cohesive fonts (`Oswald`/`Inter`/`JetBrains Mono` or classic web pairings) + real typographic hierarchy notes.
- `motion_sonic`: Match ONE Gradium voice from:
  - `2fVrabArxRdGtVgb` ("Marshall · Curious Natural", mood: `curious`)
  - `POBHtemksfWQbng0` ("Garrett · Cinematic Doc", mood: `cinematic`)
  - `m7fJRmVaJjG2TL1c` ("Thomas · British Wit", mood: `witty`)
  - `ShNU5dzYbQnT1B5z` ("Nolan · Warm Podcast", mood: `conversational`)
  - `MZWrEHL2Fe_uc2Rv` ("James · Bold Keynote", mood: `bold`)
  And pick a fitting `music_track` from: `investigations.mp3`, `passage_of_time.mp3`, `legionnaire.mp3`, `the_complex.mp3`, `cipher.mp3`, `neon_laser_horizon.mp3`, `chill_wave.mp3`, `chasing_daylight.mp3`, `ephemera.mp3`, `sneaky_snitch.mp3`, `lobby_time.mp3`.
  And pick the closest `vectorreel_theme`: `vox` (warm paper), `kurzgesagt` (midnight navy/cyan), `swiss` (editorial light/red), or `startup` (dark obsidian).
- `voice`: Specific archetype, 4 `tone_axes` (0-100), 3 `signature_moves`, 4-6 `use_phrases`, 5-7 `banned_phrases`, plus a killer `sample_headline` & `sample_paragraph`.
- `anti_patterns`: 3 concrete things this brand refuses to look or sound like (`id` like `anti:01`).
- `triage_findings`: 2 smart proactive Taste Triage observations (`id` like `tri:01`, `decision: "pending"`) — e.g. spotting intentional signal vs accidental shortcut or a strategic tension to confirm with the founder."""

    resp = client.models.generate_content(
        model=MODEL_COMPLEX,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=_IdentitySynthOut,
            temperature=0.7,
        ),
    )
    if resp.parsed is not None:
        return _IdentitySynthOut.model_validate(resp.parsed)
    return _IdentitySynthOut.model_validate(json.loads(resp.text))


async def synthesize_identity(
    name_hint: str | None,
    input_text: str,
    answers: dict[str, Any],
    url_signals: dict[str, Any],
    research_text: str,
) -> _IdentitySynthOut:
    return await asyncio.to_thread(
        _synthesize_identity_sync, name_hint, input_text, answers, url_signals, research_text
    )


def _synthesize_wiki_and_strategy_sync(
    brand: BrandBrain,
    selected_channels: list[ContentChannel],
    research_text: str,
) -> _WikiAndStrategyOut:
    client = _genai_client()
    identity_json = brand.tokens.model_dump_json(indent=2)
    prompt = f"""You are Fab16's LLM Wiki Compiler & Brand Strategist.
Compile an interlocking, cross-linked LLM Wiki AND Strategy system for **{brand.name}** ({brand.category}).

Canonical Brand Identity Tokens:
{identity_json}

Target Channels: {selected_channels}
Market Context:
{research_text[:2400]}

STRICT INTERLOCKING RULES:
1. Generate EXACTLY 7 crisp, rich, cross-linked `wiki_pages` using these exact IDs and layers:
   - `wiki:essence` (layer: `identity`, slug: `essence`)
   - `wiki:visual-system` (layer: `identity`, slug: `visual-system`)
   - `wiki:voice-and-language` (layer: `identity`, slug: `voice-and-language`)
   - `wiki:motion-and-sonic` (layer: `identity`, slug: `motion-and-sonic`)
   - `wiki:anti-patterns` (layer: `identity`, slug: `anti-patterns`)
   - `wiki:content-pillars` (layer: `strategy`, slug: `content-pillars`)
   - `wiki:channels` (layer: `strategy`, slug: `channels`)
   - `wiki:exemplars` (layer: `memory`, slug: `exemplars`)
   (Yes — 8 pages total!)
2. Inside every page's `content_md`, include real markdown headings, bullet rules, and `[[wiki:...]]` cross-links! Also populate `links` with linked `wiki:...` IDs and 2-4 crisp lowercase `tags` (reusing a consistent tag vocabulary across Identity, Pillars, Channels, and later Schedules!).
3. Generate 2 `audiences` (`id`: `aud:...`), 3 distinct `pillars` (`id`: `pillar:...`), and channel playbooks (`id`: `chan:<channel>`) for each channel in {selected_channels}.
   - For `reddit`: include real, relevant subreddits in `suggested_communities` (e.g. `r/...`) and enforce zero-hype peer tone in `avoid_rules`!
4. Generate 2 concrete `exemplars` (`id`: `ex:01`, `ex:02`) showing unmistakable on-brand writing/hooks.
5. Make every `pillar.wiki_links` and `channel.wiki_links` explicitly reference the governing `wiki:...` IDs."""

    resp = client.models.generate_content(
        model=MODEL_COMPLEX,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=_WikiAndStrategyOut,
            temperature=0.72,
        ),
    )
    if resp.parsed is not None:
        return _WikiAndStrategyOut.model_validate(resp.parsed)
    return _WikiAndStrategyOut.model_validate(json.loads(resp.text))


async def synthesize_wiki_and_strategy(
    brand: BrandBrain,
    selected_channels: list[ContentChannel],
    research_text: str,
) -> _WikiAndStrategyOut:
    return await asyncio.to_thread(
        _synthesize_wiki_and_strategy_sync, brand, selected_channels, research_text
    )


def _synthesize_schedule_sync(brand: BrandBrain, selected_channels: list[ContentChannel]) -> _ScheduleSynthOut:
    client = _genai_client()
    pillars_summary = "\n".join(f"- {p.id}: {p.name} ({p.thesis}) tags={p.tags}" for p in brand.pillars)
    aud_summary = "\n".join(f"- {a.id}: {a.name} ({a.role})" for a in brand.audiences)
    chan_summary = "\n".join(
        f"- {c.channel}: {c.posture} communities={c.suggested_communities} tags={c.tags}"
        for c in brand.channels
    )
    wiki_summary = "\n".join(f"- {w.id}: {w.title} tags={w.tags}" for w in brand.wiki_pages)

    comp_summary = "\n".join(
        f"- {c.name}: best angles={c.best_content_angles}, cliche={c.category_cliche}, counter={c.our_counter_angle}"
        for c in brand.competitors
    )

    prompt = f"""You are Fab16's Executive Content Scheduler for **{brand.name}**.
Create a ready-to-generate **4-Week (Month) Content Schedule (10 high-conviction items)** deeply tailored to {brand.name}'s Brand Identity, Voice, and Competitor Whitespace.

Brand Tagline: {brand.tokens.tagline}
Voice Archetype: {brand.tokens.voice.archetype}
Banned Phrases: {brand.tokens.voice.banned_phrases}
Default Video Mood: {brand.tokens.motion_sonic.voice_mood}

Content Pillars (use exact IDs):
{pillars_summary}

Audiences (use exact IDs):
{aud_summary}

Channels (use exact channels from {selected_channels}):
{chan_summary}

Competitor Intelligence (adapt winning demand signals, counter their clichés):
{comp_summary or "Counter generic category fluff with specific concrete proof."}

Wiki Pages (link 2-4 exact IDs in `wiki_links` on EVERY item!):
{wiki_summary}

RULES:
- IDs: `sched:01`, `sched:02`, ... `sched:10`.
- Spread cleanly across `week` 1, 2, 3, and 4 with `month_day` from 1 to 28 (e.g. Week 1: days 2, 4, 5; Week 2: days 9, 11, 12; Week 3: days 16, 18; Week 4: days 23, 25) and matching `day_label` (`Mon`..`Sun`) and `date_label` (`Week 1 · Tue`).
- Mix all selected channels from {selected_channels} — include at least 3 `vectorreel` items and crisp `reddit`, `x_thread`, `linkedin`, `article` items when selected.
- Every item MUST have:
  - Short punchy `title` (4 to 9 words so it reads cleanly on a calendar tile!)
  - `hook`: scroll-stopping opening line in {brand.name}'s EXACT voice.
  - `generation_prompt`: complete ready-to-run prompt.
  - `competitive_edge`: 1 short phrase noting how it adapts a winning format or counters a competitor cliché.
  - `tags`: 3-4 lowercase tags overlapping Pillar & Wiki tags.
  - `wiki_links`: 2-4 exact `wiki:...` IDs.
  - `status`: `"planned"`."""

    resp = client.models.generate_content(
        model=MODEL_COMPLEX,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=_ScheduleSynthOut,
            temperature=0.75,
        ),
    )
    if resp.parsed is not None:
        return _ScheduleSynthOut.model_validate(resp.parsed)
    return _ScheduleSynthOut.model_validate(json.loads(resp.text))


async def synthesize_schedule(brand: BrandBrain, selected_channels: list[ContentChannel]) -> _ScheduleSynthOut:
    return await asyncio.to_thread(_synthesize_schedule_sync, brand, selected_channels)


# ---------------------------------------------------------------------------
# 3. Channel-Native Brand Content Generation + Two-Layer Taste Judge
# ---------------------------------------------------------------------------

def _generate_text_draft_sync(brand: BrandBrain, item: ScheduledContentItem) -> GeneratedDraft:
    client = _genai_client()
    linked_wiki = "\n\n".join(
        f"### {w.id} ({w.title})\n{w.content_md[:900]}"
        for w in brand.wiki_pages
        if w.id in item.wiki_links or w.id in ("wiki:essence", "wiki:voice-and-language", "wiki:anti-patterns")
    )
    chan_pb = next((c for c in brand.channels if c.channel == item.channel), None)
    chan_rules = chan_pb.model_dump_json() if chan_pb else "{}"

    prompt = f"""You are writing an external piece for **{brand.name}** that MUST feel unmistakably like this company — never generic AI copy.

Target Channel: {item.channel}
Title: {item.title}
Target Subreddit (if reddit): {item.target_subreddit or "N/A"}
Tone Direction: {item.tone} (mood: {item.mood})
Opening Hook Direction: {item.hook}
Generation Prompt: {item.generation_prompt}

Channel Playbook:
{chan_rules}

Voice Rules:
- Archetype: {brand.tokens.voice.archetype}
- Signature Moves: {brand.tokens.voice.signature_moves}
- Preferred Signals: {brand.tokens.voice.use_phrases}
- STRICTLY BANNED PHRASES (ZERO TOLERANCE): {brand.tokens.voice.banned_phrases}

Governing LLM Wiki Excerpts:
{linked_wiki}

FORMAT REQUIREMENTS BY CHANNEL:
- If `x_thread`: Put 4 tight, punchy posts in `thread_posts` AND join them cleanly in `body`. Zero cringe emoji spam unless brand explicitly asks for it.
- If `reddit`: Write an authentic, zero-hype peer post tailored to `{item.target_subreddit or 'a relevant community'}` (set `subreddit`). Zero promotional pitches or affiliate vibes; end with a genuine discussion question.
- If `linkedin`: Write a crisp, substantive 140-220 word post with concrete specifics matching the brand's exact rhythm.
- If `article`: Write a compelling 320-480 word structured markdown article (headline + crisp sections + real insights).

ALSO populate `dna_trace` with 3 concise bullets explicitly naming which Brand Wiki pages, tone moves, and avoided anti-patterns steered this draft."""

    resp = client.models.generate_content(
        model=MODEL_FAST,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=GeneratedDraft,
            temperature=0.76,
        ),
    )
    if resp.parsed is not None:
        return GeneratedDraft.model_validate(resp.parsed)
    return GeneratedDraft.model_validate(json.loads(resp.text))


async def generate_text_draft(brand: BrandBrain, item: ScheduledContentItem) -> GeneratedDraft:
    return await asyncio.to_thread(_generate_text_draft_sync, brand, item)


class _JudgeLLMOut(BaseModel):
    score: float = Field(description="Brand fit score from 1.0 to 10.0")
    escalation: str = Field(description="auto_pass, auto_fixable, or needs_human_taste")
    escalation_reason: str
    verdict: str
    wiki_citations: list[str]
    strengths: list[str]
    drift_flags: list[str]
    suggested_rewrite: str | None = None
    proposed_learning: str | None = Field(
        default=None,
        description="Optional crisp 1-sentence taste rule that could be added to the Brand Wiki based on this evaluation.",
    )


def _judge_brand_fit_sync(
    brand: BrandBrain,
    content: str,
    channel: ContentChannel,
    include_rewrite: bool = True,
) -> BrandFitVerdict:
    # Layer 1: Deterministic exact checks
    low = content.lower()
    found_banned = [p for p in brand.tokens.voice.banned_phrases if p.strip() and p.lower() in low]
    used_signals = [p for p in brand.tokens.voice.use_phrases if p.strip() and p.lower() in low]
    det_checks: list[DeterministicCheck] = [
        DeterministicCheck(
            rule="Banned phrase scan",
            passed=len(found_banned) == 0,
            detail="Clean (0 banned phrases)" if not found_banned else f"Violations: {', '.join(found_banned)}",
        ),
        DeterministicCheck(
            rule="Brand signal vocabulary",
            passed=len(used_signals) > 0 or len(content) > 60,
            detail=f"Matched signals: {', '.join(used_signals)}" if used_signals else "No explicit signature terms detected (evaluate conceptually)",
        ),
    ]
    if channel == "reddit":
        promo_hits = [w for w in ("sign up now", "check out our", "book a demo", "limited time", "http://", "https://") if w in low]
        det_checks.append(
            DeterministicCheck(
                rule="Reddit anti-self-promo guardrail",
                passed=len(promo_hits) == 0,
                detail="Peer-safe (no promo pitch)" if not promo_hits else f"Risky promo signals: {', '.join(promo_hits)}",
            )
        )

    # Layer 2: Gemini Taste Judge grounded in Brand Wiki + Anti-Patterns + Exemplars
    wiki_ctx = "\n\n".join(
        f"[{w.id}] {w.title}: {w.summary}\n{w.content_md[:500]}" for w in brand.wiki_pages[:7]
    )
    exemplars_ctx = "\n".join(f"- {e.title}: \"{e.excerpt}\" (Why: {e.why_it_works})" for e in brand.exemplars[:3])

    prompt = f"""You are Fab16's Two-Layer Brand Taste Judge for **{brand.name}**.
Evaluate whether this {channel} piece feels unmistakably like {brand.name} or suffers from brand drift.

Content to Evaluate:
\"\"\"{content[:3500]}\"\"\"

Layer 1 Deterministic Check Results:
{json.dumps([c.model_dump() for c in det_checks], indent=2)}

Brand Wiki & Guardrails:
{wiki_ctx}

Gold-Standard Exemplars:
{exemplars_ctx}

Decide `escalation`:
- `auto_pass`: Score >= 8.3, zero deterministic violations, unmistakably on-brand.
- `auto_fixable`: Clear rule violation (banned phrase, wrong channel posture, generic phrasing) that can be cleanly rewritten automatically.
- `needs_human_taste`: Nuanced creative judgment call (e.g. intentionally edgy claim, strategic boundary, or undefined territory where a human Brand Lead should step in).

Cite exact `wiki:...` IDs in `wiki_citations`.
{"Provide a crisp on-brand `suggested_rewrite` if score < 8.8 or drift_flags exist." if include_rewrite else "Set suggested_rewrite to null."}"""

    client = _genai_client()
    resp = client.models.generate_content(
        model=MODEL_COMPLEX,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=_JudgeLLMOut,
            temperature=0.25,
        ),
    )
    parsed = (
        _JudgeLLMOut.model_validate(resp.parsed)
        if resp.parsed is not None
        else _JudgeLLMOut.model_validate(json.loads(resp.text))
    )
    esc = parsed.escalation if parsed.escalation in ("auto_pass", "auto_fixable", "needs_human_taste") else "auto_fixable"
    if found_banned and esc == "auto_pass":
        esc = "auto_fixable"

    return BrandFitVerdict(
        score=round(max(1.0, min(10.0, parsed.score)), 1),
        escalation=esc,  # type: ignore[arg-type]
        escalation_reason=parsed.escalation_reason,
        verdict=parsed.verdict,
        deterministic_checks=det_checks,
        wiki_citations=parsed.wiki_citations,
        strengths=parsed.strengths,
        drift_flags=parsed.drift_flags,
        suggested_rewrite=parsed.suggested_rewrite if include_rewrite else None,
        proposed_learning=parsed.proposed_learning,
    )


async def judge_brand_fit(
    brand: BrandBrain,
    content: str,
    channel: ContentChannel,
    include_rewrite: bool = True,
) -> BrandFitVerdict:
    return await asyncio.to_thread(_judge_brand_fit_sync, brand, content, channel, include_rewrite)


# ---------------------------------------------------------------------------
# 4. Wiki Agent Instruction, Cross-Page Linter, & Targeted Component Regen
# ---------------------------------------------------------------------------

class _WikiEditOut(BaseModel):
    target_wiki_id: str
    updated_title: str
    updated_summary: str
    updated_content_md: str
    updated_tags: list[str]
    addition_excerpt_md: str = Field(description="Concise diff/addition summary for proposal mode")
    change_summary: str


def _instruct_wiki_sync(brand: BrandBrain, instruction: str, target_wiki_id: str | None) -> _WikiEditOut:
    client = _genai_client()
    target = next((w for w in brand.wiki_pages if w.id == target_wiki_id), None)
    pages_brief = "\n".join(f"- {w.id} ({w.layer}): {w.title} — {w.summary}" for w in brand.wiki_pages)
    target_block = (
        f"Target Page ({target.id}):\nTitle: {target.title}\nTags: {target.tags}\n\n{target.content_md}"
        if target
        else "Pick the single most appropriate `target_wiki_id` from the list above."
    )

    prompt = f"""You are Fab16's LLM Wiki Maintainer for **{brand.name}**.
Apply the user's instruction to update the Brand Wiki cleanly while preserving `[[wiki:...]]` cross-links and crisp markdown formatting.

All Wiki Pages:
{pages_brief}

{target_block}

User Instruction:
{instruction}

Return the updated page fields and a crisp `addition_excerpt_md` showing what changed."""

    resp = client.models.generate_content(
        model=MODEL_FAST,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=_WikiEditOut,
            temperature=0.35,
        ),
    )
    if resp.parsed is not None:
        return _WikiEditOut.model_validate(resp.parsed)
    return _WikiEditOut.model_validate(json.loads(resp.text))


async def instruct_wiki(brand: BrandBrain, instruction: str, target_wiki_id: str | None) -> _WikiEditOut:
    return await asyncio.to_thread(_instruct_wiki_sync, brand, instruction, target_wiki_id)


class _LintProposalItem(BaseModel):
    target_wiki_id: str
    title: str
    reason: str
    proposed_addition_md: str
    proposed_tags: list[str] = Field(default_factory=list)


class _LintOut(BaseModel):
    proposals: list[_LintProposalItem]


def _lint_wiki_sync(brand: BrandBrain) -> list[_LintProposalItem]:
    client = _genai_client()
    corpus = "\n\n---\n\n".join(f"[{w.id}] {w.title}\n{w.content_md[:700]}" for w in brand.wiki_pages)
    sched_brief = "\n".join(
        f"- {s.id} ({s.channel}, mood={s.mood}): {s.title} | hook={s.hook}" for s in brand.schedule[:8]
    )
    prompt = f"""You are Fab16's Brand Brain Linter auditing **{brand.name}** for internal contradictions, missing edge-case rules, or tension between Identity and Strategy/Schedule.

Wiki Corpus:
{corpus}

Current Scheduled Content:
{sched_brief}

Find 1 to 3 high-signal contradictions, blind spots, or tightening opportunities and output actionable Wiki Patch Proposals (each targeting an exact `wiki:...` ID)."""

    resp = client.models.generate_content(
        model=MODEL_COMPLEX,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=_LintOut,
            temperature=0.35,
        ),
    )
    parsed = (
        _LintOut.model_validate(resp.parsed)
        if resp.parsed is not None
        else _LintOut.model_validate(json.loads(resp.text))
    )
    return parsed.proposals[:3]


async def lint_brand_wiki(brand: BrandBrain) -> list[_LintProposalItem]:
    return await asyncio.to_thread(_lint_wiki_sync, brand)


def _regen_schedule_item_sync(brand: BrandBrain, item: ScheduledContentItem, instruction: str) -> ScheduledContentItem:
    client = _genai_client()
    wiki_ids = [w.id for w in brand.wiki_pages]
    prompt = f"""Refresh this single scheduled content item for **{brand.name}** while keeping its ID (`{item.id}`), week ({item.week}), day ({item.day_label}), and channel (`{item.channel}`).

Brand Voice: {brand.tokens.voice.archetype}
Banned Phrases: {brand.tokens.voice.banned_phrases}
Available Wiki IDs: {wiki_ids}

Current Item:
{item.model_dump_json(indent=2)}

User Direction:
{instruction or "Make the angle sharper, more original, and more unmistakably tailored to the brand."}

Return the upgraded ScheduledContentItem with `status: "planned"` and `draft: null`."""

    resp = client.models.generate_content(
        model=MODEL_FAST,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=ScheduledContentItem,
            temperature=0.75,
        ),
    )
    out = (
        ScheduledContentItem.model_validate(resp.parsed)
        if resp.parsed is not None
        else ScheduledContentItem.model_validate(json.loads(resp.text))
    )
    out.id = item.id
    out.status = "planned"
    out.draft = None
    out.brand_fit = None
    out.stale_reason = None
    return out


async def regenerate_schedule_item_ai(
    brand: BrandBrain, item: ScheduledContentItem, instruction: str
) -> ScheduledContentItem:
    return await asyncio.to_thread(_regen_schedule_item_sync, brand, item, instruction)
