from __future__ import annotations

from app.fab16.models import (
    AntiPattern,
    AudienceSegment,
    BrandBrain,
    BrandSections,
    BrandSource,
    BrandTokens,
    ChannelPlaybook,
    ColorRole,
    CompetitorProfile,
    ContentPillar,
    Exemplar,
    BrandFitVerdict,
    GeneratedDraft,
    MotionSonicSpec,
    ScheduledContentItem,
    SectionState,
    TriageFinding,
    TypographySpec,
    VoiceLanguageSpec,
    WikiLogEntry,
    WikiPage,
    WikiPatchProposal,
)
from app.fab16.storage import BRANDS_DIR, load_brand, save_brand


def _ready_sections(ts: str, needs_triage: bool = False) -> BrandSections:
    return BrandSections(
        identity=SectionState(
            status="needs_review" if needs_triage else "ready",
            message="2 Taste Triage calls awaiting review" if needs_triage else "Tokens, voice DNA & guardrails locked",
            updated_at=ts,
        ),
        wiki=SectionState(status="ready", message="8 interlinked LLM Wiki pages compiled", updated_at=ts),
        strategy=SectionState(status="ready", message="Audiences, pillars & channel playbooks active", updated_at=ts),
        schedule=SectionState(status="ready", message="6 ready-to-generate pieces queued", updated_at=ts),
        graph=SectionState(status="ready", message="Knowledge Graph indexed & synced", updated_at=ts),
    )


def _make_kestrel() -> BrandBrain:
    ts = "2026-11-28T18:00:00+00:00"
    return BrandBrain(
        id="kestrel-lab",
        slug="kestrel-lab",
        name="Kestrel",
        domain_url="https://kestrel.dev",
        category="Developer Observability & Latency Telemetry",
        created_at=ts,
        updated_at=ts,
        status="ready",
        progress_pct=100,
        progress_message="Brand Brain compiled and verified",
        is_demo=True,
        sections=_ready_sections(ts, needs_triage=True),
        tokens=BrandTokens(
            logo_mark_text="KESTREL //",
            tagline="Find the 40ms bug before your pager does.",
            one_liner="Sub-millisecond production tracing for engineers who hate dashboard sprawl.",
            positioning="Built like an oscilloscope, not an enterprise sales deck. Kestrel speaks engineer-to-engineer with dry precision, concrete p99 numbers, and zero buzzwords.",
            we_are=[
                "Instrument-grade & razor sharp",
                "Obsessed with real p99 latency numbers",
                "Dryly witty about bad tooling",
                "Respectful of senior engineers' time",
            ],
            we_are_never=[
                "Enterprise cloud-synergy fluff",
                "Emoji-stuffed AI hype threads",
                "Generic purple SaaS gradients",
                "Vague claims without a benchmark",
            ],
            colors=[
                ColorRole(id="col:canvas", name="Obsidian Chassis", role="canvas", hex="#090A0D", usage="Primary app & video dark background"),
                ColorRole(id="col:surface", name="Carbon Rack", role="surface", hex="#12151C", usage="Elevated panels, trace cards, modals"),
                ColorRole(id="col:ink", name="Signal White", role="ink", hex="#F4F5F7", usage="Primary headlines and telemetry readouts"),
                ColorRole(id="col:muted", name="Graphite Hairline", role="muted", hex="#8A90A0", usage="Timestamps, metadata, secondary labels"),
                ColorRole(id="col:accent", name="Oscilloscope Lime", role="accent", hex="#B6F438", usage="Primary CTAs, active latency spikes, highlighted words"),
                ColorRole(id="col:border", name="Steel Edge", role="border", hex="#252A36", usage="1px structural hairlines & grid guides"),
            ],
            typography=TypographySpec(
                display_font="Oswald",
                body_font="Inter",
                mono_font="JetBrains Mono",
                scale_notes="Ultra-tight display headings (-0.03em), crisp tabular monospace for every millisecond, trace ID, and cost stat.",
                casing_rule="Sentence case prose, uppercase JetBrains Mono micro-labels (10px, tracking 0.14em).",
            ),
            motion_sonic=MotionSonicSpec(
                motion_archetype="Snap-to-grid oscilloscope deceleration — zero bouncy cartoons.",
                easing_curve="cubic-bezier(0.16, 1, 0.3, 1)",
                preferred_transition="wipe_reveal",
                voice_mood="witty",
                voice_id="m7fJRmVaJjG2TL1c",
                voice_name="Thomas · British Wit",
                music_track="cipher.mp3",
                music_vibe="Precision synth pulse with dry analytical momentum",
                vectorreel_theme="startup",
            ),
            voice=VoiceLanguageSpec(
                archetype="Dry British Staff Engineer — sharp, allergic to hype, deeply technical",
                tone_axes={
                    "formal_vs_casual": 58,
                    "serious_vs_witty": 76,
                    "quiet_vs_bold": 68,
                    "abstract_vs_concrete": 95,
                },
                signature_moves=[
                    "Open with a painfully specific production symptom (e.g. '412ms at 03:14 UTC').",
                    "Contrast bloated enterprise bills against raw hardware truth.",
                    "Deliver punchlines deadpan — never add exclamation marks.",
                ],
                use_phrases=["p99 tail", "zero-overhead", "cold path", "bill shock", "wire-level"],
                banned_phrases=["game-changer", "supercharge", "revolutionize", "unlock the power", "seamless synergy", "excited to announce"],
                sample_headline="Your observability bill shouldn't cost more than your database.",
                sample_paragraph="Most tracing suites burn 14% CPU just to tell you your app is slow. Kestrel samples at the kernel boundary in 90 nanoseconds—and skips the 40-tab dashboard.",
            ),
            anti_patterns=[
                AntiPattern(
                    id="anti:purple-ai-glow",
                    category="visual",
                    title="Generic Purple SaaS Gradients",
                    what_not_to_do="Never use violet-to-pink glowing blobs or 3D floating glass cubes.",
                    do_instead="Use matte obsidian surfaces, 1px hairline grids, and sharp Oscilloscope Lime data accents.",
                    source_note="Quarantined from old landing page draft",
                    tags=["visual", "anti-hype"],
                ),
                AntiPattern(
                    id="anti:hype-openers",
                    category="voice",
                    title="Clickbait & Engagement-Bait Hooks",
                    what_not_to_do="Never open posts with 'Stop scrolling!', 'Game-changer alert', or 'Agree? 👇'.",
                    do_instead="Lead with a verifiable metric, architecture diagram, or dry observation an engineer immediately recognizes.",
                    source_note="Core voice constitution",
                    tags=["dry-wit", "anti-hype", "reddit"],
                ),
                AntiPattern(
                    id="anti:reddit-pitch",
                    category="channel",
                    title="Astroturfed Product Pitches on Reddit",
                    what_not_to_do="Never drop promo links or 'Check out our tool!' in r/devops or r/ExperiencedDevs.",
                    do_instead="Share the raw postmortem, benchmark methodology, and FlameGraph numbers; mention Kestrel only if asked or transparently in 1 line.",
                    source_note="Community credibility rule",
                    tags=["reddit", "postmortem", "anti-hype"],
                ),
            ],
            triage_findings=[
                TriageFinding(
                    id="tri:k1",
                    kind="color",
                    finding="Detected default Tailwind blue (#3B82F6) on old /pricing toggle buttons alongside intentional Obsidian (#090A0D) & Lime (#B6F438).",
                    verdict="accidental_shortcut",
                    recommendation="Quarantine #3B82F6 as an accidental dev shortcut and enforce #B6F438 for active interactive states.",
                    decision="pending",
                    target_wiki_id="wiki:visual-system",
                ),
                TriageFinding(
                    id="tri:k2",
                    kind="voice",
                    finding="Homepage copy is dry and benchmark-driven, whereas 3 older blog intros use 'In today's fast-paced cloud landscape...'",
                    verdict="tension",
                    recommendation="Lock the dry Staff Engineer voice as canonical and ban generic cloud-landscape intros in anti-patterns.",
                    decision="pending",
                    target_wiki_id="wiki:anti-patterns",
                ),
            ],
        ),
        wiki_pages=[
            WikiPage(
                id="wiki:essence",
                slug="essence",
                layer="identity",
                title="Brand Essence & Taste Manifesto",
                summary="Oscilloscope-grade precision for engineers tired of bloated observability dashboards.",
                content_md="""# Brand Essence

Kestrel exists for the engineer staring at a 3:00 AM latency spike who wants **one sharp answer**, not seventeen dashboards.

## Core Thesis
Observability got hijacked by enterprise seat-pricing and pretty charts that hide root causes. We build instruments that feel like **Tektronix hardware meets Unix pipes**.

## Non-Negotiables
- Always ground claims in real telemetry (`p99`, `ns`, `MB/s`, `$ per TB`) — see [[wiki:voice-and-language]].
- Visual surfaces stay matte, gridded, and calm so the single anomaly in `#B6F438` pops — see [[wiki:visual-system]].
- Reject every AI-hype cliché listed in [[wiki:anti-patterns]].""",
                tags=["precision", "dry-wit", "anti-hype"],
                links=["wiki:voice-and-language", "wiki:visual-system", "wiki:anti-patterns"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:visual-system",
                slug="visual-system",
                layer="identity",
                title="Visual & Token System",
                summary="Obsidian chassis (#090A0D), hairline grids, tabular mono numbers, and Oscilloscope Lime (#B6F438) strictly for signal.",
                content_md="""# Visual & Token System

## Color Discipline (90 / 8 / 2 Rule)
- **90% Dark Neutrals:** `#090A0D` canvas and `#12151C` surfaces keep cognitive load low.
- **8% Crisp Typography & Hairlines:** `#F4F5F7` ink, `#8A90A0` metadata, `#252A36` 1px borders.
- **2% Signal Accent:** `#B6F438` (Oscilloscope Lime) is reserved **exclusively** for active anomalies, primary buttons, and highlighted caption words.

## Typography & Layout
- Use `Oswald` for bold video/poster callouts, `Inter` for clean UI copy, and `JetBrains Mono` with `tabular-nums` for all metrics.
- Reference [[wiki:motion-and-sonic]] for how visual reveals move in [[wiki:channels]].""",
                tags=["visual", "precision", "tokens"],
                links=["wiki:motion-and-sonic", "wiki:channels", "wiki:anti-patterns"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:voice-and-language",
                slug="voice-and-language",
                layer="identity",
                title="Voice & Language",
                summary="Dry British Staff Engineer tone: concrete numbers first, deadpan wit, zero corporate fluff.",
                content_md="""# Voice & Language

## How Kestrel Sounds
Think of the sharpest principal engineer on your team explaining a nasty kernel bug over espresso. Calm, specific, slightly amused by absurd legacy bills.

## Rhythm Rules
1. **Lead with proof, not adjective:** Say *"cut p99 from 480ms to 19ms"* instead of *"blazingly fast."*
2. **Short declarative punches:** Keep sentences tight; let numbers carry the drama.
3. **Zero exclamation marks in marketing copy.**
4. Check [[wiki:anti-patterns]] before publishing on [[wiki:channels]].""",
                tags=["dry-wit", "precision", "anti-hype"],
                links=["wiki:anti-patterns", "wiki:channels", "wiki:exemplars"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:motion-and-sonic",
                slug="motion-and-sonic",
                layer="identity",
                title="Motion & Sonic DNA",
                summary="Wipe-reveal transitions, snappy ease-out deceleration, Thomas British Wit voice, and Cipher synth bed.",
                content_md="""# Motion & Sonic DNA

## Motion Grammar
- Curve: `cubic-bezier(0.16, 1, 0.3, 1)` — fast lock-in, zero rubbery bounce.
- Preferred cut in VectorReel: `wipe_reveal` and `zoom_through` to feel like inspecting a deeper stack frame.

## Audio & Voice Identity
- **Gradium Voice:** `Thomas · British Wit` (`m7fJRmVaJjG2TL1c`) with `witty` mood pacing.
- **Music Bed:** `cipher.mp3` — understated electronic momentum that never competes with spoken numbers.""",
                tags=["vectorreel", "dry-wit", "visual"],
                links=["wiki:visual-system", "wiki:channels"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:anti-patterns",
                slug="anti-patterns",
                layer="identity",
                title="Anti-Patterns & Quarantined Drift",
                summary="Hard bans on purple AI gradients, clickbait openers, and promotional Reddit spam.",
                content_md="""# Anti-Patterns & Drift Guardrails

Every agent reading this brand brain MUST reject these patterns:
- **Purple/pink AI gradients** or glowing brain icons.
- **Banned words:** `game-changer`, `supercharge`, `revolutionize`, `unlock the power`, `seamless synergy`.
- **Reddit self-promo:** Never pitch Kestrel directly in technical subreddits — share benchmarks & postmortems first (see [[wiki:channels]]).""",
                tags=["anti-hype", "reddit", "visual"],
                links=["wiki:voice-and-language", "wiki:channels"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:content-pillars",
                slug="content-pillars",
                layer="strategy",
                title="Content Pillars",
                summary="Three repeatable narrative engines: Latency Forensics, Bill-Shock Teardowns, and Kernel Craft.",
                content_md="""# Strategic Content Pillars

1. **Latency Forensics (`pillar:latency-forensics`):** Dissect real production bottlenecks (DNS stalls, GC pauses, lock contention) with crisp diagrams and p99 math.
2. **Observability Bill Shock (`pillar:bill-shock`):** Expose why legacy APM vendors charge more than compute itself — deadpan, transparent cost comparisons.
3. **Kernel Craft (`pillar:kernel-craft`):** Behind-the-scenes eBPF and zero-copy engineering notes that earn respect from [[wiki:audiences]].""",
                tags=["postmortem", "benchmarks", "dry-wit", "precision"],
                links=["wiki:audiences", "wiki:channels", "wiki:essence"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:channels",
                slug="channels",
                layer="strategy",
                title="Channel Adaptation Playbook",
                summary="How Kestrel flexes across VectorReel, X threads, Reddit teardowns, LinkedIn, and deep articles.",
                content_md="""# Channel Playbooks

- **VectorReel (Short-Form Video):** 30-second visual mechanisms (`chart` + `diagram`) explaining one hidden latency culprit. Voiced by Thomas in `witty` mood.
- **X / Twitter:** Tight 4-tweet engineering threads with one uncomfortable benchmark in Tweet 1.
- **Reddit (`r/ExperiencedDevs`, `r/devops`):** Zero-marketing peer postmortems; ask genuine architecture questions.
- **LinkedIn:** CTO-readable cost & reliability breakdowns — zero cringe hustle formatting.
- **Articles:** Deep-dive reproducible engineering benchmarks.""",
                tags=["vectorreel", "reddit", "x_thread", "benchmarks"],
                links=["wiki:voice-and-language", "wiki:anti-patterns", "wiki:content-pillars"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:exemplars",
                slug="exemplars",
                layer="memory",
                title="Gold-Standard Exemplars",
                summary="Approved artifacts proving Kestrel's unmistakable technical restraint and dry wit.",
                content_md="""# Gold-Standard Exemplars

## Exemplar 1 — Pricing Page Hero
> *"Your observability bill shouldn't cost more than your database."*
**Why it works:** Hits a universal CTO/Staff pain in 9 words without a single buzzword.

## Exemplar 2 — r/devops Postmortem
> *"We burned $18k/month on cardinality explosions from one accidental trace tag — here's the 6-line eBPF filter we built to cap it."*
**Why it works:** Pure peer value, real dollar number, zero sales pitch.""",
                tags=["benchmarks", "postmortem", "dry-wit"],
                links=["wiki:voice-and-language", "wiki:essence"],
                status="ready",
                updated_at=ts,
            ),
        ],
        pending_patches=[
            WikiPatchProposal(
                id="patch:k1",
                target_wiki_id="wiki:voice-and-language",
                title="Codify concrete-number opener rule for X Threads",
                reason="Wiki Linter noticed LinkedIn & Reddit enforce concrete opening stats, while X threads only mention 'uncomfortable hook'. Aligning all channels prevents generic hooks.",
                proposed_addition_md="\n### X Thread Opener Rule\nEvery X thread MUST include a specific latency (`ms`/`ns`), cost (`$`), or CPU (`%`) figure in the first 12 words.",
                proposed_tags=["benchmarks", "x_thread"],
                source="lint",
                status="pending",
                created_at=ts,
            )
        ],
        audiences=[
            AudienceSegment(
                id="aud:staff-eng",
                name="Staff & Principal Engineers",
                role="Own production reliability & hate noisy agents",
                cares_about=["Low CPU overhead", "Sub-millisecond root cause", "Zero cardinality surprises"],
                scroll_triggers=["Real flamegraphs & p99 numbers", "Honest eBPF benchmarks"],
                where_they_hang_out=["X / Twitter", "r/ExperiencedDevs", "Hacker News"],
                tags=["precision", "postmortem", "reddit"],
                wiki_links=["wiki:essence", "wiki:channels"],
            ),
            AudienceSegment(
                id="aud:eng-leaders",
                name="VPs of Eng & Startup CTOs",
                role="Sign off on six-figure Datadog / APM renewals",
                cares_about=["Predictable telemetry bills", "Fast incident MTTR"],
                scroll_triggers=["Clear cost teardowns", "30-second visual explainers"],
                where_they_hang_out=["LinkedIn", "VectorReel / YouTube Shorts", "Engineering blogs"],
                tags=["benchmarks", "vectorreel"],
                wiki_links=["wiki:content-pillars", "wiki:channels"],
            ),
        ],
        pillars=[
            ContentPillar(
                id="pillar:latency-forensics",
                name="Latency Forensics",
                thesis="Every mysterious 400ms spike has a concrete, explainable physical culprit.",
                angle_examples=["Why DNS timeouts stall Go goroutines", "The hidden cost of TLS handshakes at p99"],
                proof_style="Diagram + p50 vs p99 comparison",
                tags=["postmortem", "precision", "vectorreel"],
                wiki_links=["wiki:content-pillars", "wiki:visual-system"],
            ),
            ContentPillar(
                id="pillar:bill-shock",
                name="Observability Bill Shock",
                thesis="Legacy APM pricing punishes engineers for measuring their own software.",
                angle_examples=["How 1 rogue user_id tag adds $14,000 to your monthly APM bill"],
                proof_style="Side-by-side invoice breakdown",
                tags=["benchmarks", "dry-wit", "anti-hype"],
                wiki_links=["wiki:content-pillars", "wiki:voice-and-language"],
            ),
            ContentPillar(
                id="pillar:kernel-craft",
                name="Kernel & eBPF Craft",
                thesis="Sampling at the kernel boundary eliminates the observer effect.",
                angle_examples=["Zero-copy ring buffers explained in 4 frames"],
                proof_style="Architectural flowchart + benchmark",
                tags=["precision", "reddit", "benchmarks"],
                wiki_links=["wiki:content-pillars", "wiki:essence"],
            ),
        ],
        channels=[
            ChannelPlaybook(
                id="chan:vectorreel",
                channel="vectorreel",
                label="VectorReel (9:16 Video)",
                cadence="2x / week",
                posture="Dry-witted 30s technical explainers with crisp charts & architecture diagrams.",
                format_rules=["Use dark Launch Dark palette + lime accents", "Thomas British Wit narrator", "Max 4 punchy visual beats"],
                avoid_rules=["No stock office b-roll", "No shouty hype intros"],
                suggested_communities=["YouTube Shorts", "TikTok Tech", "X Video"],
                tags=["vectorreel", "dry-wit", "visual"],
                wiki_links=["wiki:motion-and-sonic", "wiki:channels"],
            ),
            ChannelPlaybook(
                id="chan:x_thread",
                channel="x_thread",
                label="X / Twitter Threads",
                cadence="3x / week",
                posture="Compact 4-post technical teardowns anchored on one sharp benchmark.",
                format_rules=["Metric in first sentence", "Short line breaks", "No thread-emoji spam (🧵👇)"],
                avoid_rules=["No 'Wait until tweet 7!' cliffhangers"],
                suggested_communities=["#devops", "#observability", "#systems"],
                tags=["x_thread", "benchmarks", "dry-wit"],
                wiki_links=["wiki:voice-and-language", "wiki:channels"],
            ),
            ChannelPlaybook(
                id="chan:reddit",
                channel="reddit",
                label="Reddit Peer Teardowns",
                cadence="1x / week",
                posture="Zero-pitch engineering lessons shared strictly as a fellow practitioner.",
                format_rules=["Share exact config / numbers", "End with a genuine peer question", "Disclose affiliation cleanly if relevant"],
                avoid_rules=["No product links in body", "No marketing adjectives"],
                suggested_communities=["r/ExperiencedDevs", "r/devops", "r/sre"],
                tags=["reddit", "postmortem", "anti-hype"],
                wiki_links=["wiki:anti-patterns", "wiki:channels"],
            ),
            ChannelPlaybook(
                id="chan:linkedin",
                channel="linkedin",
                label="LinkedIn CTO Briefs",
                cadence="2x / week",
                posture="Measured, transparent cost & reliability math for engineering leaders.",
                format_rules=["Lead with real invoice/MTTR delta", "Dense paragraphs over single-line broetry"],
                avoid_rules=["No 'I'm humbled to announce'", "No 'Agree?'"],
                suggested_communities=["Engineering Leadership", "Platform Engineering"],
                tags=["benchmarks", "anti-hype"],
                wiki_links=["wiki:voice-and-language", "wiki:channels"],
            ),
            ChannelPlaybook(
                id="chan:article",
                channel="article",
                label="Engineering Articles",
                cadence="1x / week",
                posture="Reproducible deep-dive postmortems that engineers bookmark and send to Slack.",
                format_rules=["Include benchmark harness", "Clear architecture diagram", "Summary numbers upfront"],
                avoid_rules=["No SEO fluff intros"],
                suggested_communities=["Engineering Blog", "Hacker News"],
                tags=["postmortem", "precision", "benchmarks"],
                wiki_links=["wiki:essence", "wiki:channels"],
            ),
        ],
        schedule=[
            ScheduledContentItem(
                id="sched:01",
                week=1,
                day_label="Mon",
                date_label="Week 1 · Mon",
                channel="vectorreel",
                title="How One Rogue Tag Triggers a $14,000 APM Bill",
                pillar_id="pillar:bill-shock",
                audience_id="aud:eng-leaders",
                tone="Dry British wit with crisp invoice chart",
                mood="witty",
                hook="A single user_id tag in your logs just doubled your observability invoice.",
                generation_prompt="How a single high-cardinality user_id tag explodes cloud observability bills by 10x and how kernel-level filtering stops it",
                rationale="Pairs Kestrel's signature Bill Shock pillar with a visual bar chart + flowchart in VectorReel.",
                tags=["benchmarks", "dry-wit", "vectorreel"],
                wiki_links=["wiki:voice-and-language", "wiki:motion-and-sonic", "wiki:content-pillars"],
                status="planned",
            ),
            ScheduledContentItem(
                id="sched:02",
                week=1,
                day_label="Tue",
                date_label="Week 1 · Tue",
                channel="x_thread",
                title="Why Your Tracing Agent Uses 14% CPU Just to Watch Your App",
                pillar_id="pillar:kernel-craft",
                audience_id="aud:staff-eng",
                tone="Deadpan technical teardown",
                mood="witty",
                hook="Your APM agent shouldn't show up at #2 in your own flamegraph.",
                generation_prompt="Write a crisp 4-post X thread exposing the 14% CPU observer effect in userspace APM agents vs 90ns eBPF ring-buffer sampling.",
                rationale="Directly speaks to Staff Engineers using concrete CPU and nanosecond numbers.",
                tags=["precision", "benchmarks", "x_thread", "dry-wit"],
                wiki_links=["wiki:voice-and-language", "wiki:channels", "wiki:anti-patterns"],
                status="brand_checked",
                draft=GeneratedDraft(
                    headline="Your APM agent shouldn't show up at #2 in your own flamegraph.",
                    body="1/ Your APM agent shouldn't show up at #2 in your own flamegraph.\n\nWe benchmarked 3 popular userspace tracers under 40k req/s. Average overhead: 11.8% CPU and +19ms at p99—just to record spans nobody opens.\n\n2/ The culprit isn't storage. It's JSON serialization, heap allocations, and mutex contention happening synchronously on your hot request path.\n\n3/ Moving span capture to an eBPF ring buffer at the kernel boundary drops capture latency to 90 nanoseconds with zero app-thread allocations.\n\n4/ If your telemetry layer costs 12% of your fleet, you're not observing production—you're taxing it.",
                    thread_posts=[
                        "Your APM agent shouldn't show up at #2 in your own flamegraph.\n\nWe benchmarked 3 popular userspace tracers under 40k req/s. Average overhead: 11.8% CPU and +19ms at p99—just to record spans nobody opens.",
                        "The culprit isn't storage. It's JSON serialization, heap allocations, and mutex contention happening synchronously on your hot request path.",
                        "Moving span capture to an eBPF ring buffer at the kernel boundary drops capture latency to 90 nanoseconds with zero app-thread allocations.",
                        "If your telemetry layer costs 12% of your fleet, you're not observing production—you're taxing it.",
                    ],
                    hashtags=["observability", "ebpf", "sre"],
                    dna_trace=[
                        "Tone: Dry British Staff Engineer (zero exclamation marks)",
                        "Wiki applied: [[wiki:voice-and-language]] — opened with concrete 11.8% / +19ms benchmark",
                        "Anti-pattern avoided: zero thread-emoji spam or banned hype phrases",
                    ],
                    generated_at=ts,
                ),
                brand_fit=BrandFitVerdict(
                    score=9.4,
                    escalation="auto_pass",
                    escalation_reason="Passes all deterministic token/phrase rules and matches Staff Engineer exemplars.",
                    verdict="Unmistakably Kestrel — razor-sharp telemetry math with deadpan punch.",
                    deterministic_checks=[
                        {"rule": "Zero banned phrases", "passed": True, "detail": "0 violations"},
                        {"rule": "Concrete metric in opener", "passed": True, "detail": "Found 40k req/s, 11.8%, +19ms"},
                        {"rule": "No hype punctuation", "passed": True, "detail": "0 exclamation marks"},
                    ],
                    wiki_citations=["wiki:voice-and-language", "wiki:anti-patterns", "wiki:channels"],
                    strengths=["Immediate verifiable benchmark in tweet 1", "Clean hardware-level explanation"],
                    drift_flags=[],
                ),
            ),
            ScheduledContentItem(
                id="sched:03",
                week=1,
                day_label="Thu",
                date_label="Week 1 · Thu",
                channel="reddit",
                title="Postmortem: How One Unbounded Trace Label Blew Up Our Metrics Cardinality",
                pillar_id="pillar:latency-forensics",
                audience_id="aud:staff-eng",
                tone="Zero-pitch peer engineering breakdown",
                mood="conversational",
                target_subreddit="r/devops",
                hook="Sharing the exact PromQL query & cardinality cap that saved us $11k/mo after a sneaky deploy.",
                generation_prompt="Write a genuinely helpful, zero-self-promotion r/devops postmortem about catching an unbounded request_id label causing high cardinality, with concrete debugging steps and a peer question at the end.",
                rationale="Builds organic trust in r/devops strictly following [[wiki:anti-patterns]] zero-pitch rules.",
                tags=["reddit", "postmortem", "anti-hype", "precision"],
                wiki_links=["wiki:anti-patterns", "wiki:channels", "wiki:exemplars"],
                status="brand_checked",
                draft=GeneratedDraft(
                    headline="How we caught an unbounded label multiplying our metrics series by 40x overnight (and the guardrails we added)",
                    subreddit="r/devops",
                    body="Last Tuesday our metrics ingestion jumped from 1.2M active series to 48M in about four hours—no traffic spike, no new services.\n\n**What happened:**\nA middleware PR innocently attached `route_raw` instead of the normalized route template to HTTP histograms. Every UUID in `/v1/jobs/<uuid>` spawned a brand-new time series.\n\n**How we isolated it in 3 minutes:**\n1. Queried top label names by unique value count via TSDB status.\n2. Diffed label cardinality across the last 2 deploys.\n3. Dropped the offending label at the collector before ingest using a relabel rule.\n\n**The guardrail we kept:**\nCI now fails any instrumentation PR whose label key isn't in a static allowlist, and the collector hard-caps any single label at 500 distinct values per minute.\n\nCurious how other teams here prevent accidental high-cardinality labels before they hit billing—do you enforce it in lint/CI, at the collector, or both?",
                    dna_trace=[
                        "Channel rule: [[wiki:channels]] r/devops zero-promo practitioner tone",
                        "Anti-pattern avoided: zero product links or vendor pitching",
                        "Proof style: exact 1.2M → 48M numbers and 3-step mitigation",
                    ],
                    generated_at=ts,
                ),
                brand_fit=BrandFitVerdict(
                    score=9.2,
                    escalation="auto_pass",
                    escalation_reason="Respects subreddit norms while preserving Kestrel's telemetry rigor.",
                    verdict="Credible peer postmortem that earns upvotes without sounding like marketing.",
                    deterministic_checks=[
                        {"rule": "Zero promo links on Reddit", "passed": True, "detail": "Clean"},
                        {"rule": "Zero banned phrases", "passed": True, "detail": "0 violations"},
                    ],
                    wiki_citations=["wiki:anti-patterns", "wiki:channels", "wiki:exemplars"],
                    strengths=["Authentic debugging steps", "Strong open question for community discussion"],
                    drift_flags=[],
                ),
            ),
            ScheduledContentItem(
                id="sched:04",
                week=1,
                day_label="Fri",
                date_label="Week 1 · Fri",
                channel="linkedin",
                title="The Real Reason Observability Now Eats 22% of Cloud Spend",
                pillar_id="pillar:bill-shock",
                audience_id="aud:eng-leaders",
                tone="Measured CTO financial clarity",
                mood="bold",
                hook="Every engineering team I talk to has the same quiet spreadsheet problem.",
                generation_prompt="Write a crisp, dense, broetry-free LinkedIn brief for CTOs analyzing why observability reached 22% of cloud spend and 3 concrete architectural fixes.",
                rationale="Reaches VPs/CTOs with invoice-level pragmatism.",
                tags=["benchmarks", "anti-hype"],
                wiki_links=["wiki:voice-and-language", "wiki:content-pillars", "wiki:channels"],
                status="planned",
            ),
            ScheduledContentItem(
                id="sched:05",
                week=2,
                day_label="Tue",
                date_label="Week 2 · Tue",
                channel="vectorreel",
                title="Why Your p50 Looks Fine While 1 in 100 Users Waits 4 Seconds",
                pillar_id="pillar:latency-forensics",
                audience_id="aud:staff-eng",
                tone="Curious analytical breakdown with sharp payoff",
                mood="curious",
                hook="Averages lie. Your p50 says 42ms while checkout is silently timing out.",
                generation_prompt="Why p50 average latency hides catastrophic p99 tail latency spikes in microservices and how tail-based tracing catches them",
                rationale="Visual tail-latency distribution chart makes an instant scroll-stopping VectorReel.",
                tags=["precision", "postmortem", "vectorreel"],
                wiki_links=["wiki:visual-system", "wiki:motion-and-sonic", "wiki:content-pillars"],
                status="planned",
            ),
            ScheduledContentItem(
                id="sched:06",
                week=2,
                day_label="Thu",
                date_label="Week 2 · Thu",
                channel="article",
                title="Benchmarking eBPF vs Userspace Tracing at 100,000 Requests/Sec",
                pillar_id="pillar:kernel-craft",
                audience_id="aud:staff-eng",
                tone="Reproducible engineering benchmark report",
                mood="curious",
                hook="We ran 4 tracers against identical bare-metal hardware and published the raw harness.",
                generation_prompt="Write a structured technical engineering article outline & executive deep-dive comparing kernel eBPF ring buffers vs userspace SDK tracing at 100k RPS.",
                rationale="Anchor flagship technical piece for Hacker News and organic search.",
                tags=["precision", "benchmarks", "postmortem"],
                wiki_links=["wiki:essence", "wiki:voice-and-language", "wiki:content-pillars"],
                status="planned",
            ),
        ],
        exemplars=[
            Exemplar(
                id="ex:k1",
                title="Pricing Hero Line",
                channel="article",
                excerpt="Your observability bill shouldn't cost more than your database.",
                why_it_works="Nine concrete words, zero buzzwords, immediate emotional resonance with CTOs.",
                tags=["benchmarks", "dry-wit"],
            ),
            Exemplar(
                id="ex:k2",
                title="Flamegraph X Hook",
                channel="x_thread",
                excerpt="Your APM agent shouldn't show up at #2 in your own flamegraph.",
                why_it_works="Instantly signals insider Staff Engineer credibility.",
                tags=["precision", "x_thread"],
            ),
        ],
        sources=[
            BrandSource(
                id="src:k1",
                kind="url",
                title="kestrel.dev homepage & docs crawl",
                url="https://kestrel.dev",
                excerpt="Extracted dark obsidian surfaces (#090A0D), lime signal accents (#B6F438), and technical benchmark copy.",
                captured_at=ts,
            )
        ],
        changelog=[
            WikiLogEntry(id="log:k1", timestamp=ts, actor="fab16-compiler", action="compile", target_id="wiki:essence", summary="Compiled initial 8-page Brand Brain & 6-item schedule from kestrel.dev"),
            WikiLogEntry(id="log:k2", timestamp=ts, actor="fab16-linter", action="lint", target_id="wiki:voice-and-language", summary="Proposed X Thread concrete-metric opener rule to align cross-channel rigor"),
        ],
    )


def _make_solis() -> BrandBrain:
    ts = "2026-11-28T17:30:00+00:00"
    return BrandBrain(
        id="solis-roast",
        slug="solis-roast",
        name="Solis Botanical",
        domain_url="https://solisbotanical.de",
        category="Slow-Craft Micro-Roastery & Ceremonial Matcha · Berlin",
        created_at=ts,
        updated_at=ts,
        status="ready",
        progress_pct=100,
        progress_message="Brand Brain compiled and verified",
        is_demo=True,
        sections=_ready_sections(ts, needs_triage=False),
        tokens=BrandTokens(
            logo_mark_text="SOLIS ☀",
            tagline="Morning rituals, not caffeine emergencies.",
            one_liner="Single-origin Berlin micro-roasts and Uji shade-grown matcha crafted for calm focus.",
            positioning="Warm tactile editorial print meets honest agricultural craft. Never biohacker bro-science, never sterile minimalist beige — sun-warmed paper, vermilion stamps, and human storytelling.",
            we_are=[
                "Sun-warmed & tactile like indie print zines",
                "Curious about soil, roast curves & L-theanine",
                "Unhurried, sensory, and warm",
                "Transparent about farmer payouts",
            ],
            we_are_never=[
                "Hustle-culture '10x your focus' biohacking",
                "Cold monochrome luxury snobbery",
                "Generic stock wellness clichés",
                "Flashy 50%-OFF discount popups",
            ],
            colors=[
                ColorRole(id="col:canvas", name="Sunlit Paper", role="canvas", hex="#FBF3DC", usage="Warm editorial backdrop & packaging stock"),
                ColorRole(id="col:surface", name="Chalk Cream", role="surface", hex="#FFFFFF", usage="Clean illustration plates & tasting cards"),
                ColorRole(id="col:ink", name="Roast Espresso", role="ink", hex="#1A1512", usage="Primary ink, borders & headlines"),
                ColorRole(id="col:muted", name="Oat Hull", role="muted", hex="#6B6257", usage="Harvest dates, origin notes, captions"),
                ColorRole(id="col:accent", name="Vermilion Stamp", role="accent", hex="#DF4726", usage="Origin seals, highlight callouts & CTAs"),
                ColorRole(id="col:secondary", name="Uji Moss", role="secondary", hex="#4D7C46", usage="Matcha line tags & botanical accents"),
            ],
            typography=TypographySpec(
                display_font="Oswald",
                body_font="Inter",
                mono_font="JetBrains Mono",
                scale_notes="Bold poster-like display headers paired with warm readable body copy and stamped monospace harvest metadata.",
                casing_rule="Uppercase tasting stamps (ORIGIN · UJI 2026), warm sentence-case editorial narratives.",
            ),
            motion_sonic=MotionSonicSpec(
                motion_archetype="Gentle editorial drift and smooth morph-lifts like turning thick print pages.",
                easing_curve="cubic-bezier(0.25, 0.9, 0.3, 1)",
                preferred_transition="morph_lift",
                voice_mood="conversational",
                voice_id="ShNU5dzYbQnT1B5z",
                voice_name="Nolan · Warm Podcast",
                music_track="chill_wave.mp3",
                music_vibe="Sun-warmed lo-fi café groove",
                vectorreel_theme="vox",
            ),
            voice=VoiceLanguageSpec(
                archetype="Warm Indie Print Editor & Head Roaster chatting across a wooden counter",
                tone_axes={
                    "formal_vs_casual": 74,
                    "serious_vs_witty": 52,
                    "quiet_vs_bold": 48,
                    "abstract_vs_concrete": 88,
                },
                signature_moves=[
                    "Use tangible sensory details (water temp 78°C, cedar ash, morning fog in Uji).",
                    "Tell the human story behind the harvest before mentioning the tin.",
                    "Keep energy calm and inviting — never frantic.",
                ],
                use_phrases=["first harvest", "78°C pour", "calm alertness", "shade-grown", "small-lot"],
                banned_phrases=["biohack", "crush your morning", "beast mode", "miracle superfood", "LIMITED TIME ONLY"],
                sample_headline="Why rushing your pour ruins a €40 tin of Uji matcha.",
                sample_paragraph="Boiling water scorches delicate amino acids in under three seconds. Let the kettle breathe to 78°C, whisk slow, and taste sweetness you didn't know green tea had.",
            ),
            anti_patterns=[
                AntiPattern(
                    id="anti:biohack-bro",
                    category="voice",
                    title="Biohacker Productivity Hype",
                    what_not_to_do="Never position matcha as a 'nootropic hack to crush 14-hour workdays'.",
                    do_instead="Celebrate calm, sustained craft and sensory morning rituals.",
                    tags=["ritual", "anti-hype"],
                ),
                AntiPattern(
                    id="anti:neon-dark",
                    category="visual",
                    title="Harsh Neon Cyberpunk Visuals",
                    what_not_to_do="Never place products on cold neon-black tech gradients.",
                    do_instead="Anchor on sunlit paper (#FBF3DC), espresso ink, and tactile vermilion stamps.",
                    tags=["visual", "craft"],
                ),
            ],
            triage_findings=[],
        ),
        wiki_pages=[
            WikiPage(
                id="wiki:essence",
                slug="essence",
                layer="identity",
                title="Brand Essence & Craft Philosophy",
                summary="Warm Berlin micro-roastery celebrating slow morning rituals over caffeine emergencies.",
                content_md="""# Brand Essence

Solis Botanical sits at the intersection of **Berlin craft culture** and **Japanese/Ethiopian farm provenance**.

We believe your first cup sets the emotional tempo of your day. Every package, caption, and video should feel like an unhurried indie print magazine — see [[wiki:visual-system]] and [[wiki:voice-and-language]].""",
                tags=["ritual", "craft", "origin"],
                links=["wiki:visual-system", "wiki:voice-and-language", "wiki:anti-patterns"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:visual-system",
                slug="visual-system",
                layer="identity",
                title="Visual System — Sunlit Print",
                summary="Warm cream paper (#FBF3DC), espresso ink (#1A1512), vermilion stamps (#DF4726), and Uji Moss accents.",
                content_md="""# Sunlit Print Visual System

- **Canvas:** `#FBF3DC` warm uncoated stock.
- **Ink:** `#1A1512` crisp roast-black for hand-drawn vector illustrations and editorial headlines.
- **Accents:** `#DF4726` Vermilion Stamp for harvest seals; `#4D7C46` Uji Moss for botanical/matcha notes.
- Pairs with `vox` editorial theme in [[wiki:motion-and-sonic]].""",
                tags=["visual", "craft"],
                links=["wiki:motion-and-sonic", "wiki:essence"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:voice-and-language",
                slug="voice-and-language",
                layer="identity",
                title="Voice & Language",
                summary="Sensory, warm, concrete storytelling — zero hustle-bro biohacking.",
                content_md="""# Voice & Language

Speak like a knowledgeable friend behind the espresso bar: generous with craft details (`78°C`, `21 days under straw shade`), never snobby, never loud.

Strictly avoid phrases in [[wiki:anti-patterns]].""",
                tags=["ritual", "craft", "anti-hype"],
                links=["wiki:anti-patterns", "wiki:channels"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:motion-and-sonic",
                slug="motion-and-sonic",
                layer="identity",
                title="Motion & Sonic DNA",
                summary="Morph-lift editorial pacing, Nolan Warm Podcast voice, and Chill Wave café bed.",
                content_md="""# Motion & Sonic DNA

- **Voice:** `Nolan · Warm Podcast` (`ShNU5dzYbQnT1B5z`) in `conversational` mood.
- **Music:** `chill_wave.mp3` — soft, warm, unhurried groove.
- **Motion:** `morph_lift` transitions with gentle tactile drift.""",
                tags=["vectorreel", "ritual", "visual"],
                links=["wiki:visual-system", "wiki:channels"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:anti-patterns",
                slug="anti-patterns",
                layer="identity",
                title="Anti-Patterns",
                summary="Zero biohacker hustle copy, zero sterile corporate discounts.",
                content_md="""# Anti-Patterns

- Never use `biohack`, `crush your morning`, `beast mode`, or fake countdown urgency.
- Never talk down to home brewers in `r/espresso` or `r/tea`.""",
                tags=["anti-hype", "reddit"],
                links=["wiki:voice-and-language", "wiki:channels"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:content-pillars",
                slug="content-pillars",
                layer="strategy",
                title="Content Pillars",
                summary="Brew Science Made Human, Farm Provenance Maps, and Slow Ritual Stories.",
                content_md="""# Content Pillars

1. **Brew Science Made Human (`pillar:brew-science`):** Simple physics of water temp, grind, and L-theanine vs caffeine jitters.
2. **Farm Provenance (`pillar:provenance`):** Map-driven stories from Uji hills and Yirgacheffe washing stations straight to Kreuzberg.""",
                tags=["craft", "origin", "ritual"],
                links=["wiki:channels", "wiki:essence"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:channels",
                slug="channels",
                layer="strategy",
                title="Channel Playbooks",
                summary="Vox-style brew explainers on VectorReel, honest dial-in tips on Reddit, founder transparency on LinkedIn.",
                content_md="""# Channels

- **VectorReel:** Illustrated 30s Vox-style brew science & origin map stories.
- **Reddit (`r/espresso`, `r/Matcha`):** Practical water-chemistry and dial-in advice — zero store links.
- **LinkedIn:** Direct-trade transparency and building an independent Berlin brand.""",
                tags=["vectorreel", "reddit", "origin"],
                links=["wiki:voice-and-language", "wiki:content-pillars"],
                status="ready",
                updated_at=ts,
            ),
        ],
        audiences=[
            AudienceSegment(
                id="aud:ritual-creatives",
                name="Design-Minded Creatives & Home Brewers",
                role="Care about taste, calm focus & honest sourcing",
                cares_about=["No afternoon caffeine crash", "Water & brew craft", "Ethical direct trade"],
                scroll_triggers=["Satisfying visual explainers", "Sensory origin maps"],
                where_they_hang_out=["TikTok / Reels", "r/espresso", "r/Matcha"],
                tags=["ritual", "craft", "reddit"],
            ),
        ],
        pillars=[
            ContentPillar(
                id="pillar:brew-science",
                name="Brew Science Made Human",
                thesis="Tiny temperature and chemistry shifts transform your daily cup from bitter to sweet.",
                angle_examples=["Why 78°C vs 100°C changes matcha chemistry", "Why caffeine doesn't actually give you energy"],
                proof_style="Illustrated diagram + simple chart",
                tags=["craft", "ritual", "vectorreel"],
            ),
            ContentPillar(
                id="pillar:provenance",
                name="Farm-to-Cup Provenance",
                thesis="Great coffee and tea start in specific micro-climates and fair harvests.",
                angle_examples=["Inside Uji's 21-day straw-shading harvest"],
                proof_style="Map + direct-trade receipt",
                tags=["origin", "craft"],
            ),
        ],
        channels=[
            ChannelPlaybook(
                id="chan:vectorreel",
                channel="vectorreel",
                label="VectorReel (9:16 Video)",
                cadence="3x / week",
                posture="Warm Vox-editorial illustrated stories with Nolan Podcast voice.",
                format_rules=["Sunlit Paper vox theme", "Include concrete brew temp or map"],
                avoid_rules=["No biohacker buzzwords"],
                suggested_communities=["Instagram Reels", "TikTok"],
                tags=["vectorreel", "ritual"],
            ),
            ChannelPlaybook(
                id="chan:reddit",
                channel="reddit",
                label="Reddit Craft Notes",
                cadence="1x / week",
                posture="Generous dial-in chemistry notes for fellow brewers.",
                format_rules=["Share exact gram/temp/time recipes"],
                avoid_rules=["No discount codes or promo links"],
                suggested_communities=["r/espresso", "r/Matcha"],
                tags=["reddit", "craft"],
            ),
            ChannelPlaybook(
                id="chan:linkedin",
                channel="linkedin",
                label="LinkedIn Craft & Direct Trade",
                cadence="1x / week",
                posture="Transparent indie founder notes on farm pricing & packaging design.",
                format_rules=["Share real farmgate euro figures"],
                avoid_rules=["No hustle clichés"],
                suggested_communities=["Specialty Coffee", "Independent Brands"],
                tags=["origin", "anti-hype"],
            ),
        ],
        schedule=[
            ScheduledContentItem(
                id="sched:s1",
                week=1,
                day_label="Mon",
                date_label="Week 1 · Mon",
                channel="vectorreel",
                title="Why Boiling Water Scorches Your Matcha in 3 Seconds",
                pillar_id="pillar:brew-science",
                audience_id="aud:ritual-creatives",
                tone="Warm curious coffee-chat explainer",
                mood="conversational",
                hook="Boiling water burns sweet L-theanine before your whisk even touches the bowl.",
                generation_prompt="Why 78 degree Celsius water unlocks sweet umami matcha while boiling 100 degree water releases bitter catechins",
                rationale="Immediate practical value that showcases Solis's sunlit paper aesthetic.",
                tags=["craft", "ritual", "vectorreel"],
                wiki_links=["wiki:visual-system", "wiki:motion-and-sonic", "wiki:content-pillars"],
                status="planned",
            ),
            ScheduledContentItem(
                id="sched:s2",
                week=1,
                day_label="Wed",
                date_label="Week 1 · Wed",
                channel="reddit",
                title="Blind-Tasting Uji Matcha at 65°C, 78°C, and 95°C — Surprising Results",
                pillar_id="pillar:brew-science",
                audience_id="aud:ritual-creatives",
                tone="Curious home-brewer experiment log",
                mood="conversational",
                target_subreddit="r/Matcha",
                hook="We ran a 12-person blind cupping across three water temps with identical 2g / 60ml ratios.",
                generation_prompt="Write a warm, peer-to-peer r/Matcha tasting log comparing 65C, 78C, and 95C water temps with tasting notes and zero self-promotion.",
                rationale="Earns genuine community trust in r/Matcha.",
                tags=["reddit", "craft", "ritual"],
                wiki_links=["wiki:voice-and-language", "wiki:anti-patterns", "wiki:channels"],
                status="drafted",
                draft=GeneratedDraft(
                    headline="We blind-tested the same first-harvest Uji cultivar at 65°C, 78°C, and 95°C — here's where bitterness actually spiked",
                    subreddit="r/Matcha",
                    body="Whenever someone says they 'hate matcha because it tastes like bitter grass,' it's usually water temperature rather than the cultivar.\n\nWe did a quick blind tasting at our bar in Berlin using identical ratios (2g sifted, 60ml filtered soft water at 65 ppm TDS, bamboo chasen for 25 seconds):\n\n- **65°C:** Super creamy and sweet, almost white-chocolate finish, but muted aroma and slightly thinner crema.\n- **78°C:** Clear winner for 9 of 12 tasters—bright umami sweetness, fragrant green-almond nose, zero astringency.\n- **95°C:** Catechins extracted immediately; sharp drying bitterness dominated within 5 seconds.\n\nIf you don't have a variable-temp kettle, pouring boiling water into a cold ceramic cup first and waiting ~90 seconds lands right around 78–80°C.\n\nWhat temperature sweet spot have you landed on for daily usucha?",
                    dna_trace=[
                        "Tone: Warm roaster chatting over counter ([[wiki:voice-and-language]])",
                        "Concrete sensory metrics: 2g / 60ml / 65 ppm TDS / 78°C",
                        "Zero biohacker jargon or promo links ([[wiki:anti-patterns]])",
                    ],
                    generated_at=ts,
                ),
                brand_fit=BrandFitVerdict(
                    score=9.5,
                    escalation="auto_pass",
                    escalation_reason="Rich sensory specificity with zero promotional drift.",
                    verdict="Warm, human, unmistakably Solis.",
                    deterministic_checks=[{"rule": "Zero banned phrases", "passed": True, "detail": "0 violations"}],
                    wiki_citations=["wiki:voice-and-language", "wiki:anti-patterns"],
                    strengths=["Authentic tasting ratios", "Helpful no-kettle tip"],
                    drift_flags=[],
                ),
            ),
            ScheduledContentItem(
                id="sched:s3",
                week=1,
                day_label="Fri",
                date_label="Week 1 · Fri",
                channel="linkedin",
                title="Why We Print the Exact Farmgate Euro Price on Every Bag",
                pillar_id="pillar:provenance",
                audience_id="aud:ritual-creatives",
                tone="Honest independent founder reflection",
                mood="conversational",
                hook="'Fair trade' on a label rarely tells you what the grower actually kept.",
                generation_prompt="Write a warm, grounded LinkedIn essay on why Solis prints exact direct-trade farmgate prices per kilo on every Berlin roast bag.",
                rationale="Anchors Solis's ethical transparency pillar.",
                tags=["origin", "craft", "anti-hype"],
                wiki_links=["wiki:essence", "wiki:voice-and-language", "wiki:channels"],
                status="planned",
            ),
            ScheduledContentItem(
                id="sched:s4",
                week=2,
                day_label="Tue",
                date_label="Week 2 · Tue",
                channel="vectorreel",
                title="How 21 Days in the Dark Creates Kyoto's Sweetest Tea",
                pillar_id="pillar:provenance",
                audience_id="aud:ritual-creatives",
                tone="Inquisitive geographic & botanical mini-story",
                mood="curious",
                hook="Three weeks before harvest, farmers in Uji cover entire tea hills in shadow.",
                generation_prompt="How 21 days of straw shading in Uji Kyoto boosts chlorophyll and L-theanine to create sweet ceremonial matcha",
                rationale="Map of Kyoto + botanical diagram makes a stunning VectorReel.",
                tags=["origin", "vectorreel", "ritual"],
                wiki_links=["wiki:visual-system", "wiki:content-pillars", "wiki:motion-and-sonic"],
                status="planned",
            ),
        ],
        exemplars=[
            Exemplar(
                id="ex:s1",
                title="Hero Ritual Line",
                channel="article",
                excerpt="Morning rituals, not caffeine emergencies.",
                why_it_works="Contrasts calm craft against frantic energy-drink culture in five words.",
                tags=["ritual", "craft"],
            )
        ],
        sources=[
            BrandSource(
                id="src:s1",
                kind="description",
                title="Founder taste brief & Berlin tasting room notes",
                excerpt="Warm paper stock, vermilion stamps, direct trade Japanese matcha and slow-roasted single origin.",
                captured_at=ts,
            )
        ],
        changelog=[
            WikiLogEntry(id="log:s1", timestamp=ts, actor="fab16-compiler", action="compile", target_id="wiki:essence", summary="Synthesized Solis Botanical Brand Brain from founder notes"),
        ],
    )


def _make_meridian() -> BrandBrain:
    ts = "2026-11-28T17:00:00+00:00"
    return BrandBrain(
        id="meridian-grid",
        slug="meridian-grid",
        name="Meridian",
        domain_url="https://meridiangrid.energy",
        category="Autonomous Climate-Grid & Battery Dispatch Intelligence",
        created_at=ts,
        updated_at=ts,
        status="ready",
        progress_pct=100,
        progress_message="Brand Brain compiled and verified",
        is_demo=True,
        sections=_ready_sections(ts, needs_triage=False),
        tokens=BrandTokens(
            logo_mark_text="MERIDIAN",
            tagline="Balancing continents in milliseconds.",
            one_liner="Predictive AI dispatch software that turns intermittent wind and solar into rock-steady baseload power.",
            positioning="Prestige infrastructure documentary meets mission-control telemetry. Quiet authority, continental scale, zero greenwashing leaf icons.",
            we_are=[
                "Prestige infrastructure clarity (Johnny Harris meets SpaceX telemetry)",
                "Physics-first & macro-scale",
                "Calmly authoritative under high stakes",
            ],
            we_are_never=[
                "Cliché green leaves & smiling wind turbines",
                "Doom-scrolling climate guilt",
                "Startup bro jargon",
            ],
            colors=[
                ColorRole(id="col:canvas", name="Midnight Telemetry", role="canvas", hex="#0B1026", usage="Primary deep-space grid backdrop"),
                ColorRole(id="col:surface", name="Control Deck", role="surface", hex="#121A3A", usage="Data containers and schematic cards"),
                ColorRole(id="col:ink", name="Ice White", role="ink", hex="#F8FAFC", usage="Primary headlines and grid readouts"),
                ColorRole(id="col:muted", name="Slate Horizon", role="muted", hex="#94A3B8", usage="Coordinates, grid Hz metadata"),
                ColorRole(id="col:accent", name="Grid Cyan", role="accent", hex="#22D3EE", usage="Live transmission arcs, gigawatt callouts"),
                ColorRole(id="col:border", name="Vector Gridline", role="border", hex="#1E2D5F", usage="Map borders and schematic dividers"),
            ],
            typography=TypographySpec(
                display_font="Oswald",
                body_font="Inter",
                mono_font="JetBrains Mono",
                scale_notes="Cinematic uppercase data headlines with airy monospace gigawatt & frequency annotations.",
                casing_rule="Measured documentary sentences; uppercase coordinates and Hz stamps.",
            ),
            motion_sonic=MotionSonicSpec(
                motion_archetype="Slow orbital zoom-throughs and continental flight-arc sweeps.",
                easing_curve="cubic-bezier(0.22, 1, 0.36, 1)",
                preferred_transition="zoom_through",
                voice_mood="cinematic",
                voice_id="POBHtemksfWQbng0",
                voice_name="Garrett · Cinematic Doc",
                music_track="passage_of_time.mp3",
                music_vibe="Deep atmospheric documentary gravity",
                vectorreel_theme="kurzgesagt",
            ),
            voice=VoiceLanguageSpec(
                archetype="Prestige Science Documentary Narrator — calm gravity, high stakes, physics-grounded",
                tone_axes={
                    "formal_vs_casual": 30,
                    "serious_vs_witty": 18,
                    "quiet_vs_bold": 72,
                    "abstract_vs_concrete": 90,
                },
                signature_moves=[
                    "Zoom from a physical grid detail (50.00 Hz) out to continental scale.",
                    "Use deliberate short sentences with em-dashes for documentary weight.",
                    "Frame decarbonization as an engineering & physics triumph, not a guilt lecture.",
                ],
                use_phrases=["50.00 Hz", "gigawatt-scale", "curtailment", "grid inertia", "sub-second dispatch"],
                banned_phrases=["save the planet", "eco-friendly", "green revolution", "disruptive synergy", "net-zero buzzword"],
                sample_headline="Every second, Europe's power grid balances 400 million lives on a 0.2 Hz tightrope.",
                sample_paragraph="When a cloud bank crosses Bavaria, six gigawatts vanish in ninety seconds. Meridian predicts the drop four hours ahead—and dispatches grid-scale batteries before a single light flickers.",
            ),
            anti_patterns=[
                AntiPattern(
                    id="anti:greenwashing",
                    category="visual",
                    title="Cliché Green Leaf & Globe Stock Icons",
                    what_not_to_do="Never use bright eco-green leaves, cartoon earth globes, or guilt-driven climate messaging.",
                    do_instead="Use midnight telemetry navy, cyan transmission maps, and crisp physics schematics.",
                    tags=["visual", "anti-hype"],
                ),
            ],
            triage_findings=[],
        ),
        wiki_pages=[
            WikiPage(
                id="wiki:essence",
                slug="essence",
                layer="identity",
                title="Brand Essence — Physics Over Politics",
                summary="Continental-scale grid intelligence presented with documentary gravity and zero greenwashing.",
                content_md="""# Brand Essence

Meridian treats the energy transition as **the greatest real-time distributed systems problem on Earth**.

Every artifact pairs continental visual scale ([[wiki:visual-system]]) with calm documentary authority ([[wiki:voice-and-language]]).""",
                tags=["grid-physics", "cinematic", "anti-hype"],
                links=["wiki:visual-system", "wiki:voice-and-language"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:visual-system",
                slug="visual-system",
                layer="identity",
                title="Visual System — Midnight Telemetry",
                summary="Deep navy (#0B1026), crisp ice ink, and Grid Cyan (#22D3EE) transmission routes.",
                content_md="""# Midnight Telemetry

- Deep `#0B1026` backdrop with `#22D3EE` cyan route arcs and schematic highlights.
- Maps and energy flow diagrams are our signature visual medium (see [[wiki:motion-and-sonic]]).""",
                tags=["visual", "grid-physics"],
                links=["wiki:motion-and-sonic"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:voice-and-language",
                slug="voice-and-language",
                layer="identity",
                title="Voice & Language",
                summary="Quiet documentary gravity grounded in Hz, GW, and millisecond grid physics.",
                content_md="""# Voice & Language

Speak with calm authority. Let the physical scale of power grids carry the emotion — never preach or greenwash (see [[wiki:anti-patterns]]).""",
                tags=["cinematic", "grid-physics"],
                links=["wiki:anti-patterns", "wiki:channels"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:motion-and-sonic",
                slug="motion-and-sonic",
                layer="identity",
                title="Motion & Sonic DNA",
                summary="Zoom-through map transitions, Garrett Cinematic Doc voice, and Passage of Time orchestral bed.",
                content_md="""# Motion & Sonic DNA

- **Voice:** `Garrett · Cinematic Doc` (`POBHtemksfWQbng0`) in `cinematic` mood.
- **Music:** `passage_of_time.mp3` — swelling prestige documentary atmosphere.
- **Theme:** `kurzgesagt` Midnight Neon.""",
                tags=["vectorreel", "cinematic", "visual"],
                links=["wiki:visual-system", "wiki:channels"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:anti-patterns",
                slug="anti-patterns",
                layer="identity",
                title="Anti-Patterns",
                summary="Zero eco-leaf clichés, zero climate-guilt rhetoric.",
                content_md="""# Anti-Patterns

Avoid `eco-friendly`, `save the planet`, and stock green leaf illustrations.""",
                tags=["anti-hype", "visual"],
                links=["wiki:voice-and-language"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:content-pillars",
                slug="content-pillars",
                layer="strategy",
                title="Content Pillars",
                summary="The Invisible Machine (Grid Physics) and Economics of Negawatts.",
                content_md="""# Content Pillars

1. **The Invisible Machine (`pillar:grid-physics`):** Mini-documentaries explaining how continental grids survive sudden renewable swings.
2. **Storage Economics (`pillar:storage-econ`):** Why utility batteries now beat gas peakers on pure speed and margin.""",
                tags=["grid-physics", "cinematic"],
                links=["wiki:channels", "wiki:essence"],
                status="ready",
                updated_at=ts,
            ),
            WikiPage(
                id="wiki:channels",
                slug="channels",
                layer="strategy",
                title="Channel Playbooks",
                summary="Cinematic map explainers on VectorReel, grid briefings on LinkedIn, deep essays for energy executives.",
                content_md="""# Channels

- **VectorReel:** Map-heavy 30s mini-docs voiced by Garrett.
- **LinkedIn:** High-signal energy transition briefs for utility & climate-tech leaders.
- **Articles:** Executive technical essays with continental data.""",
                tags=["vectorreel", "cinematic"],
                links=["wiki:voice-and-language", "wiki:content-pillars"],
                status="ready",
                updated_at=ts,
            ),
        ],
        audiences=[
            AudienceSegment(
                id="aud:grid-execs",
                name="Utility Operators & Energy Investors",
                role="Deploy gigawatt-scale battery & grid software",
                cares_about=["Grid stability (50 Hz)", "Curtailment revenue recovery", "Forecast accuracy"],
                scroll_triggers=["Continental transmission maps", "Clear GW & €M figures"],
                where_they_hang_out=["LinkedIn", "Energy publications", "X"],
                tags=["grid-physics", "cinematic"],
            )
        ],
        pillars=[
            ContentPillar(
                id="pillar:grid-physics",
                name="The Invisible Machine",
                thesis="The electric grid is the largest synchronized machine humanity ever built—and it runs on a 0.2 Hz tightrope.",
                angle_examples=["Why Germany pays neighbors to take excess wind power", "What happens when 6 GW of solar vanishes behind clouds"],
                proof_style="Continental map + frequency chart",
                tags=["grid-physics", "cinematic", "vectorreel"],
            ),
            ContentPillar(
                id="pillar:storage-econ",
                name="Storage Economics",
                thesis="Grid-scale batteries win on physics and unit economics, not subsidies.",
                angle_examples=["Sub-second battery dispatch vs 15-minute gas peaker ramp"],
                proof_style="Response-time comparison chart",
                tags=["grid-physics", "anti-hype"],
            ),
        ],
        channels=[
            ChannelPlaybook(
                id="chan:vectorreel",
                channel="vectorreel",
                label="VectorReel (9:16 Mini-Docs)",
                cadence="2x / week",
                posture="Cinematic Midnight Neon map & chart stories voiced by Garrett.",
                format_rules=["Always include a geographic map or frequency chart", "Measured dramatic pacing"],
                avoid_rules=["No greenwashing clichés"],
                suggested_communities=["LinkedIn Video", "YouTube Shorts"],
                tags=["vectorreel", "cinematic"],
            ),
            ChannelPlaybook(
                id="chan:linkedin",
                channel="linkedin",
                label="LinkedIn Infrastructure Briefs",
                cadence="2x / week",
                posture="Authoritative macro-energy notes for utility & climate executives.",
                format_rules=["Open with one striking grid fact", "Include concrete GW or € figures"],
                avoid_rules=["No climate guilt language"],
                suggested_communities=["Energy Transition", "Grid Modernization"],
                tags=["grid-physics", "cinematic"],
            ),
            ChannelPlaybook(
                id="chan:article",
                channel="article",
                label="Executive Grid Briefings",
                cadence="1x / week",
                posture="Long-form engineering & economics essays.",
                format_rules=["Physics explanation + policy/market impact"],
                avoid_rules=["No vague eco buzzwords"],
                suggested_communities=["Substack", "Industry Press"],
                tags=["grid-physics"],
            ),
        ],
        schedule=[
            ScheduledContentItem(
                id="sched:m1",
                week=1,
                day_label="Tue",
                date_label="Week 1 · Tue",
                channel="vectorreel",
                title="Why Germany Literally Pays Neighbors to Take Excess Wind Power",
                pillar_id="pillar:grid-physics",
                audience_id="aud:grid-execs",
                tone="Cinematic documentary gravity",
                mood="cinematic",
                hook="On windy Sundays, electricity prices in Germany drop below zero.",
                generation_prompt="Why North Sea wind surges force negative electricity prices in Germany and how grid-scale AI battery dispatch stores wasted gigawatts",
                rationale="Showcases Meridian's signature continental map + Midnight Neon look.",
                tags=["grid-physics", "cinematic", "vectorreel"],
                wiki_links=["wiki:visual-system", "wiki:motion-and-sonic", "wiki:content-pillars"],
                status="planned",
            ),
            ScheduledContentItem(
                id="sched:m2",
                week=1,
                day_label="Thu",
                date_label="Week 1 · Thu",
                channel="linkedin",
                title="The 90-Second Cloud Problem Facing Europe's Power Grid",
                pillar_id="pillar:storage-econ",
                audience_id="aud:grid-execs",
                tone="Calm physics-first executive authority",
                mood="cinematic",
                hook="When a summer storm crosses southern Germany, 6 gigawatts can vanish in 90 seconds.",
                generation_prompt="Write a crisp, calm, documentary-style LinkedIn briefing explaining how 90-second cloud ramps test Europe's 50.00 Hz grid and why sub-second battery dispatch beats spinning gas turbines.",
                rationale="Demonstrates physics-over-politics brand voice for utility decision makers.",
                tags=["grid-physics", "cinematic", "anti-hype"],
                wiki_links=["wiki:voice-and-language", "wiki:essence", "wiki:channels"],
                status="drafted",
                draft=GeneratedDraft(
                    headline="When a storm front crosses Bavaria, six gigawatts vanish in ninety seconds.",
                    body="Europe's synchronous power grid balances 400 million people on a remarkably thin line: 50.00 Hz.\n\nDrift below 49.8 Hz and automated load shedding begins. For a century, massive spinning steam turbines gave the grid physical inertia—buying operators precious minutes to respond.\n\nSolar and wind invert that equation. When dense cloud cover rolls across southern Germany, six gigawatts of generation can drop off in under ninety seconds—faster than any gas peaker plant can warm up.\n\nThe solution isn't slowing down renewables. It's turning distributed utility batteries into synthetic inertia: predicting cloud ramps four hours out via satellite telemetry and dispatching megawatts in under 150 milliseconds.\n\nDecarbonization isn't a slogan problem anymore. It's a sub-second control-systems problem.",
                    dna_trace=[
                        "Voice: Prestige Documentary Authority ([[wiki:voice-and-language]])",
                        "Physics grounding: 50.00 Hz, 49.8 Hz, 6 GW, 150ms",
                        "Zero greenwashing clichés ([[wiki:anti-patterns]])",
                    ],
                    generated_at=ts,
                ),
                brand_fit=BrandFitVerdict(
                    score=9.6,
                    escalation="auto_pass",
                    escalation_reason="Spot-on physics-first gravity matching all Meridian invariants.",
                    verdict="Authoritative, memorable, zero greenwashing.",
                    deterministic_checks=[{"rule": "Zero banned phrases", "passed": True, "detail": "0 violations"}],
                    wiki_citations=["wiki:essence", "wiki:voice-and-language", "wiki:anti-patterns"],
                    strengths=["Immediate physical scale", "Memorable closing thesis"],
                    drift_flags=[],
                ),
            ),
            ScheduledContentItem(
                id="sched:m3",
                week=2,
                day_label="Mon",
                date_label="Week 2 · Mon",
                channel="article",
                title="Synthetic Inertia: How Software Replaces 500-Ton Spinning Turbines",
                pillar_id="pillar:grid-physics",
                audience_id="aud:grid-execs",
                tone="Executive engineering monograph",
                mood="cinematic",
                hook="How grid-forming inverters stabilize a continent with zero moving parts.",
                generation_prompt="Write an authoritative engineering briefing explaining synthetic inertia and grid-forming battery inverters for utility CTOs and energy investors.",
                rationale="Establishes deep technical authority.",
                tags=["grid-physics", "cinematic"],
                wiki_links=["wiki:essence", "wiki:content-pillars", "wiki:channels"],
                status="planned",
            ),
        ],
        exemplars=[
            Exemplar(
                id="ex:m1",
                title="Tightrope Opener",
                channel="linkedin",
                excerpt="Every second, Europe's power grid balances 400 million lives on a 0.2 Hz tightrope.",
                why_it_works="Makes invisible infrastructure feel visceral and cinematic in one sentence.",
                tags=["grid-physics", "cinematic"],
            )
        ],
        sources=[
            BrandSource(
                id="src:m1",
                kind="description",
                title="Meridian Series A brand brief",
                excerpt="Continental telemetry aesthetics, Garrett documentary voice, zero eco-leaf clichés.",
                captured_at=ts,
            )
        ],
        changelog=[
            WikiLogEntry(id="log:m1", timestamp=ts, actor="fab16-compiler", action="compile", target_id="wiki:essence", summary="Compiled Meridian Brand Brain & initial grid briefing schedule"),
        ],
    )


DEMO_COMPETITORS: dict[str, list[CompetitorProfile]] = {
    "kestrel-lab": [
        CompetitorProfile(
            id="comp:datadog",
            name="Datadog",
            url="https://www.datadoghq.com",
            positioning="All-in-one enterprise cloud monitoring suite",
            winning_formats=["State of Cloud reports", "Architecture diagrams"],
            best_content_angles=["Cloud cost benchmarks", "Incident response playbooks"],
            category_cliche="Enterprise buzzwords & 40-tab dashboard screenshots",
            our_counter_angle="Expose bill shock & show 1-screen p99 root cause",
            tags=["benchmarks", "anti-hype"],
        ),
        CompetitorProfile(
            id="comp:honeycomb",
            name="Honeycomb",
            url="https://www.honeycomb.io",
            positioning="Developer-first high-cardinality event observability",
            winning_formats=["Engineering blogs", "Candid X threads"],
            best_content_angles=["Production horror stories", "Wide-event tracing"],
            category_cliche="Long conceptual essays without quick visual takeaways",
            our_counter_angle="30-second visual VectorReel latency forensics + eBPF math",
            tags=["precision", "vectorreel"],
        ),
        CompetitorProfile(
            id="comp:grafana",
            name="Grafana Labs",
            url="https://grafana.com",
            positioning="Open-source dashboards & telemetry stack",
            winning_formats=["Community tutorials", "Reddit threads"],
            best_content_angles=["Self-hosted stack tuning", "PromQL tricks"],
            category_cliche="Complex YAML configuration walls",
            our_counter_angle="Zero-config 90ns kernel sampling out of the box",
            tags=["reddit", "postmortem"],
        ),
    ],
    "solis-roast": [
        CompetitorProfile(
            id="comp:bluebottle",
            name="Blue Bottle",
            url="https://bluebottlecoffee.com",
            positioning="Minimalist luxury specialty coffee chain",
            winning_formats=["Clean brew guides", "Origin journals"],
            best_content_angles=["Pour-over recipes", "Seasonal single-origin drops"],
            category_cliche="Sterile corporate minimalism",
            our_counter_angle="Warm Berlin print texture & transparent farmgate receipts",
            tags=["craft", "origin"],
        ),
        CompetitorProfile(
            id="comp:ippodo",
            name="Ippodo Tea",
            url="https://ippodotea.com",
            positioning="300-year Kyoto heritage matcha purveyor",
            winning_formats=["Short whisking reels", "Cultivar comparisons"],
            best_content_angles=["Water temp science", "Usucha vs koicha craft"],
            category_cliche="Formal museum-like tone",
            our_counter_angle="Warm friend-behind-the-bar storytelling & sensory maps",
            tags=["ritual", "vectorreel"],
        ),
        CompetitorProfile(
            id="comp:mudwtr",
            name="MUD\\WTR",
            url="https://mudwtr.com",
            positioning="Anti-coffee mushroom & focus ritual brand",
            winning_formats=["Founder TikToks", "Contrarian ads"],
            best_content_angles=["Quitting caffeine jitters", "Morning routine swaps"],
            category_cliche="Bro-science biohacking claims",
            our_counter_angle="Calm agricultural honesty & real L-theanine chemistry",
            tags=["anti-hype", "ritual"],
        ),
    ],
    "meridian-grid": [
        CompetitorProfile(
            id="comp:autobidder",
            name="Tesla Autobidder",
            url="https://www.tesla.com/support/energy/tesla-software/autobidder",
            positioning="Autonomous real-time utility energy trading",
            winning_formats=["Megapack case studies", "Grid event threads"],
            best_content_angles=["Sub-second frequency rescue", "Utility revenue proof"],
            category_cliche="Hardware-only hype",
            our_counter_angle="Hardware-agnostic continental grid intelligence",
            tags=["grid-physics", "cinematic"],
        ),
        CompetitorProfile(
            id="comp:enpal",
            name="1KOMMA5° / Heartbeat",
            url="https://1komma5.com",
            positioning="Consumer home energy & dynamic tariff AI",
            winning_formats=["Founder LinkedIn posts", "Price spike charts"],
            best_content_angles=["Negative electricity price alerts", "Solar + battery ROI"],
            category_cliche="Consumer gadget focus",
            our_counter_angle="Gigawatt utility-scale physics & synthetic inertia",
            tags=["grid-physics", "vectorreel"],
        ),
        CompetitorProfile(
            id="comp:fluenc",
            name="Fluence Mosaic",
            url="https://fluenceenergy.com",
            positioning="Enterprise storage bidding platform",
            winning_formats=["PDF whitepapers", "Conference panels"],
            best_content_angles=["Curtailment mitigation", "Wholesale market volatility"],
            category_cliche="Dense corporate whitepaper jargon",
            our_counter_angle="Cinematic 30-second continental map explainers",
            tags=["cinematic", "anti-hype"],
        ),
    ],
}

DAY_OFFSETS = {"Mon": 1, "Tue": 2, "Wed": 3, "Thu": 4, "Fri": 5, "Sat": 6, "Sun": 7}


def _enrich_demo_brand(brand: BrandBrain) -> bool:
    changed = False
    comps = DEMO_COMPETITORS.get(brand.id)
    if comps and not brand.competitors:
        brand.competitors = comps
        changed = True
    if comps and not any(w.id == "wiki:competitor-intel" for w in brand.wiki_pages):
        md_lines = ["# Competitor Intelligence\n"]
        for c in comps:
            md_lines.append(
                f"## {c.name}\n- **Winning:** {', '.join(c.best_content_angles)}\n- **Cliché:** {c.category_cliche}\n- **Counter:** {c.our_counter_angle}\n"
            )
        brand.wiki_pages.append(
            WikiPage(
                id="wiki:competitor-intel",
                slug="competitor-intel",
                layer="strategy",
                title="Competitor Intelligence",
                summary=f"Tavily analysis of {len(comps)} competitors: demand signals & counter-angles.",
                content_md="\n".join(md_lines) + "\nLinks: [[wiki:anti-patterns]] [[wiki:content-pillars]]",
                tags=["competitors", "benchmarks", "anti-hype"],
                links=["wiki:anti-patterns", "wiki:content-pillars"],
                status="ready",
                updated_at=brand.updated_at,
                updated_by="fab16-competitor-intel",
            )
        )
        changed = True

    # Spread items cleanly across Month calendar slots (days 1..28)
    used_days: set[int] = set()
    for idx, item in enumerate(brand.schedule):
        if item.month_day <= 1 and idx > 0:
            md = ((max(1, min(4, item.week)) - 1) * 7) + DAY_OFFSETS.get(item.day_label[:3], (idx % 5) + 1)
            while md in used_days and md < 28:
                md += 1
            item.month_day = md
            used_days.add(md)
            changed = True
        else:
            used_days.add(item.month_day)

    # Ensure Kestrel has Week 3 & 4 items too so Month Calendar feels full & actionable
    if brand.id == "kestrel-lab" and len(brand.schedule) < 8:
        brand.schedule.extend(
            [
                ScheduledContentItem(
                    id="sched:07",
                    week=3,
                    day_label="Tue",
                    month_day=16,
                    date_label="Week 3 · Tue",
                    channel="reddit",
                    title="Zero-Copy Ring Buffers vs Go Allocator Overhead",
                    pillar_id="pillar:kernel-craft",
                    audience_id="aud:staff-eng",
                    tone="Peer benchmark notes",
                    mood="curious",
                    target_subreddit="r/ExperiencedDevs",
                    hook="We moved telemetry out of Go's heap and dropped GC pauses by 34%.",
                    generation_prompt="Write a zero-promo r/ExperiencedDevs breakdown on moving trace serialization off the Go heap into an eBPF ring buffer.",
                    competitive_edge="Adapts Grafana community tuning format without YAML bloat",
                    tags=["precision", "reddit", "benchmarks"],
                    wiki_links=["wiki:channels", "wiki:anti-patterns", "wiki:competitor-intel"],
                    status="planned",
                ),
                ScheduledContentItem(
                    id="sched:08",
                    week=4,
                    day_label="Thu",
                    month_day=25,
                    date_label="Week 4 · Thu",
                    channel="vectorreel",
                    title="Datadog Invoice Anatomy in 30 Seconds",
                    pillar_id="pillar:bill-shock",
                    audience_id="aud:eng-leaders",
                    tone="Deadpan British cost teardown",
                    mood="witty",
                    hook="Custom metrics are only 4% of your data—and 61% of your bill.",
                    generation_prompt="How custom metrics cardinality makes up 61 percent of enterprise APM cloud monitoring bills shown as a crisp donut and bar chart",
                    competitive_edge="Directly counters Datadog's enterprise suite positioning",
                    tags=["benchmarks", "dry-wit", "vectorreel", "competitors"],
                    wiki_links=["wiki:competitor-intel", "wiki:motion-and-sonic", "wiki:content-pillars"],
                    status="planned",
                ),
            ]
        )
        changed = True
    return changed


def ensure_demo_brands() -> None:
    """Seed and backfill the 3 vivid contrasting demo Brand Brains (respecting user deletions)."""
    from app.fab16.storage import get_deleted_demo_ids

    deleted_demos = get_deleted_demo_ids()
    for builder in (_make_kestrel, _make_solis, _make_meridian):
        demo = builder()
        if demo.id in deleted_demos:
            continue
        path = BRANDS_DIR / demo.id / "brand.json"
        if not path.exists():
            _enrich_demo_brand(demo)
            save_brand(demo)
        else:
            existing = load_brand(demo.id)
            if existing and _enrich_demo_brand(existing):
                save_brand(existing)
