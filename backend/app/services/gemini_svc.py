from __future__ import annotations

import asyncio
import json
from pydantic import BaseModel, Field
from google import genai
from google.genai import types

from app.config import settings
from app.models import (
    AnimationStyle,
    EffectOverlay,
    MOOD_PRESETS,
    ModeChoice,
    ModeId,
    MoodChoice,
    MoodId,
    MotionAction,
    MotionIntensity,
    ReelProject,
    Scene,
    ShotComposition,
    ThemeChoice,
    ThemeId,
    TransitionType,
    VideoFormat,
    VideoFormatChoice,
    VisualType,
)


class StoryboardSceneSpec(BaseModel):
    role: str = Field(description="One of: hook, context, data, mechanism, payoff")
    headline: str = Field(description="Punchy 2 to 5 word on-screen banner title")
    narration: str = Field(
        description="Expressive, characterful spoken line (12 to 22 words) tailored to the chosen mood — natural human cadence, clear pauses, never robotic or over-the-top."
    )
    visual_type: VisualType = Field(description="One of: drawing, chart, map, diagram")
    espresso_prompt: str = Field(
        description="Exact prompt for F13 Espresso SVG generator following its strict format rules"
    )
    espresso_labels: bool = Field(
        default=False, description="Only true for drawings where calling out object parts adds value"
    )
    espresso_photo: bool = Field(
        default=False,
        description="True on ONE striking drawing scene (ideally scene 1) for SVG-to-photo morph",
    )
    animation: AnimationStyle = Field(
        default="draw_reveal",
        description="One of: photo_morph, draw_reveal, zoom_in, pan_drift, pop_in",
    )
    motion_action: MotionAction = Field(
        default="gentle_breathe",
        description=(
            "Subject-aware kinetic physics matching WHAT is on screen: "
            "'drive_glide' (vehicles, trains, planes, ships, cars cruising with momentum), "
            "'ring_vibrate' (alarm clocks, bells, phones, cannons, engines, earthquakes with realistic periodic vibration bursts), "
            "'float_bob' (satellites, telescopes, drones, submarines, space objects gently bobbing), "
            "'pulse_beat' (microchips, hearts, brains, radars, batteries pulsing rhythmically), "
            "'tilt_swing' (scales, pendulums, coins, tools, hammers rocking expressively), "
            "'launch_rise' (rockets, launches, rising towers thrusting upward), "
            "'gentle_breathe' (calm editorial subjects, maps, charts)."
        ),
    )
    motion_intensity: MotionIntensity = Field(
        default="moderate",
        description="Calibrated to video mood: 'subtle' for cinematic/conversational restraint, 'moderate' for curious/smart explainers, 'energetic' for punchy witty/bold moments. NEVER overdo motion!",
    )
    effect_overlay: EffectOverlay = Field(
        default="none",
        description=(
            "Minimal tasteful vector accent synced to motion_action: "
            "'speed_lines' (for fast vehicles/trains/jets/rockets), "
            "'ring_waves' (curved acoustic arcs beside ringing clocks/bells/phones), "
            "'shock_rings' (subtle impact/quake/cannon/radar ripples), "
            "'spark_pulse' (electric/energy glow behind chips/brains/power), "
            "'orbit_stars' (delicate twinkling micro-stars behind space objects), "
            "'none' (default for clean maps, charts, and calm subjects)."
        ),
    )
    composition: ShotComposition = Field(
        default="solo",
        description=(
            "Shot framing: 'solo' (single hero centerpiece; ALWAYS use for maps, charts, and Scene 1 photo_morph), "
            "'duet_versus' (2 contrasting/interacting concrete objects side-by-side or diagonal, e.g. alarm clock + coffee cup, race car + wrench), "
            "'orbit_companion' (main hero + smaller secondary prop floating nearby for visual storytelling, e.g. bullet train + brass stopwatch), "
            "'foreground_backdrop' (primary moving object crisply in front of a larger depth prop behind, e.g. Concorde jet in front of a control tower)."
        ),
    )
    secondary_espresso_prompt: str | None = Field(
        default=None,
        description="Optional concrete isolated physical object prompt (in English) ONLY when visual_type=='drawing' and composition!='solo'. Must be a clean, distinct secondary prop that enriches the shot visually! Null for solo shots, maps, charts, and photo_morph.",
    )
    transition_to_next: TransitionType = Field(
        default="morph_lift",
        description="Connected motion transition into the next scene: 'zoom_through' (dive deeper from object into map/mechanism), 'pan_left' (continuous horizontal progression along a timeline or process), 'morph_lift' (previous graphic floats as an overlapping ghost bridge while next chart/diagram unfolds), or 'wipe_reveal' (crisp editorial curtain reveal for a bold twist).",
    )
    visual_bridge: str = Field(
        default="",
        description="Short 4-8 word cue explaining how this beat visually flows into the next beat.",
    )
    stat_callout: str | None = Field(
        default=None, description="Optional short big stat badge like '2.4x', '€10B', '1940', or null"
    )
    voice_pace: float = Field(
        default=-0.45,
        description="Gradium padding_bonus from -1.4 (snappy) to +0.8 (measured dramatic beat). Keep natural and appropriate to mood.",
    )
    voice_energy: float = Field(
        default=0.88,
        description="Gradium sampling temp from 0.70 (measured) to 1.05 (characterful expressive). Vary across beats so the read feels alive.",
    )
    voice_direction: str = Field(
        default="curious lean-in",
        description="2 to 4 word performance cue (e.g. 'intrigued opening', 'wry deadpan beat', 'quiet dramatic reveal').",
    )


class StoryboardOutput(BaseModel):
    title: str = Field(description="Short catchy video title, max 60 chars")
    viral_hook: str = Field(description="Scroll-stopping opening hook line")
    social_caption: str = Field(
        description="Ready-to-post TikTok/Instagram/X caption (2-3 punchy lines)"
    )
    hashtags: list[str] = Field(description="5 to 7 relevant hashtags without # prefix")
    suggested_mode: ModeId = Field(
        default="explainer",
        description="Best matching video format for this topic: explainer, launch, roast, or news.",
    )
    suggested_theme: ThemeId = Field(
        default="vox",
        description="Best matching visual palette: vox (editorial warm cream/amber for history, culture, economics), kurzgesagt (midnight neon cyan for space, AI, tech, physics), swiss (crisp gallery red/white for design, architecture, politics, journalism), startup (launch dark indigo/emerald for products, startups, coding).",
    )
    suggested_visual_format: VideoFormat = Field(
        default="kinetic_type",
        description="Distinct visual frame layout (AVOID making every video a windowed card!): full_bleed (edge-to-edge borderless cinematic canvas), split_poster (bold top color-blocked masthead band + clean lower visual stage), kinetic_type (floating borderless hero art on open brand color canvas with bold architectural accent line), spotlight_stage (rich ambient spotlight backdrop with floating hero prop, no box), editorial_card (classic framed editorial box — use sparingly).",
    )
    suggested_mood: MoodId = Field(
        default="curious",
        description="Best matching voice & storytelling tone: cinematic (epic history, space, war, suspense, disasters), witty (absurd facts, roasts, scams, corporate irony, quirky mysteries), bold (product launches, AI breakthroughs, big records), conversational (health, psychology, habits, warm human stories), curious (science mechanisms, urban design, economics, smart explainers).",
    )
    suggested_music_track: str = Field(
        default="investigations.mp3",
        description="Best matching background track filename from the provided library list that matches the chosen MOOD/TONE first, then topic.",
    )
    extracted_thumbnail_prompt: str | None = Field(
        default=None,
        description="ONLY if the user explicitly mentioned a custom thumbnail idea inside their prompt (e.g. 'and use Y for thumbnail' or 'thumbnail should show Y'), extract ONLY that thumbnail concept Y here. Otherwise null.",
    )
    suggested_thumbnail_prompt: str = Field(
        default="",
        description="A scroll-stopping single-subject editorial poster scene for the video's 9:16 Nano Banana 2.1 thumbnail cover (vivid concrete focal subject, zero clutter, center-safe composition).",
    )
    suggested_thumbnail_headline: str = Field(
        default="",
        description="Ultra-punchy 2 to 4 word curiosity-gap cover title for the thumbnail (e.g. '2 SECONDS FLAT', 'BEAT THE SUN', 'WHY SNOOZE FAILS'). Never >4 words!",
    )
    scenes: list[StoryboardSceneSpec]


class AiEditScenePatch(BaseModel):
    scene_index: int = Field(description="0-based index of the scene to modify")
    headline: str | None = Field(default=None, description="Updated 2-5 word headline, or null to keep unchanged")
    narration: str | None = Field(default=None, description="Updated 12-22 word spoken narration, or null to keep unchanged")
    visual_type: VisualType | None = Field(default=None, description="Updated visual_type (drawing, chart, map, diagram), or null to keep unchanged")
    espresso_prompt: str | None = Field(default=None, description="Updated concrete F13 Espresso prompt following all category rules, or null to keep unchanged")
    espresso_photo: bool | None = Field(default=None, description="Optional photo morph flag for drawings")
    espresso_labels: bool | None = Field(default=None, description="Optional label callouts flag for drawings")
    animation: AnimationStyle | None = Field(default=None, description="Updated animation style, or null to keep unchanged")
    motion_action: MotionAction | None = Field(default=None, description="Updated kinetic physics (gentle_breathe, drive_glide, ring_vibrate, float_bob, pulse_beat, tilt_swing, launch_rise), or null")
    motion_intensity: MotionIntensity | None = Field(default=None, description="Updated motion intensity (subtle, moderate, energetic), or null")
    effect_overlay: EffectOverlay | None = Field(default=None, description="Updated vector effect overlay (none, speed_lines, ring_waves, spark_pulse, shock_rings, orbit_stars), or null")
    composition: ShotComposition | None = Field(default=None, description="Updated shot composition (solo, duet_versus, orbit_companion, foreground_backdrop), or null")
    secondary_espresso_prompt: str | None = Field(default=None, description="Optional second concrete object prompt for multi-object shots, or null")
    transition_to_next: TransitionType | None = Field(default=None, description="Updated transition into next beat, or null to keep unchanged")
    stat_callout: str | None = Field(default=None, description="Updated short stat badge, or null to keep unchanged")
    voice_pace: float | None = Field(default=None, description="Updated Gradium pace (-1.4 to +0.8), or null to keep unchanged")
    voice_energy: float | None = Field(default=None, description="Updated Gradium energy (0.72 to 1.05), or null to keep unchanged")
    voice_direction: str | None = Field(default=None, description="Updated 2-4 word acting cue, or null to keep unchanged")
    regenerate_visual: bool = Field(default=False, description="True ONLY if the scene's visual_type, espresso_prompt, espresso_photo, or espresso_labels changed")
    regenerate_audio: bool = Field(default=False, description="True ONLY if narration, voice_pace, voice_energy, or voice_direction changed")


class AiEditPlan(BaseModel):
    summary: str = Field(description="Short 1-sentence human summary of the changes made (e.g. 'Replaced Beat 02 map with an illustrated Ottoman warship and sharpened the narration.')")
    title: str | None = Field(default=None, description="Optional updated reel title, or null to keep unchanged")
    theme: ThemeId | None = Field(default=None, description="Optional updated visual theme (vox, kurzgesagt, swiss, startup), or null to keep unchanged")
    mood: MoodId | None = Field(default=None, description="Optional updated overall mood (curious, cinematic, witty, conversational, bold), or null to keep unchanged")
    music_enabled: bool | None = Field(default=None, description="Optional music on/off flag, or null to keep unchanged")
    music_track: str | None = Field(default=None, description="Optional music track filename from the catalog, or null to keep unchanged")
    scene_edits: list[AiEditScenePatch] = Field(default_factory=list, description="List of scene edits to apply (empty if only global settings changed)")


class RevoicedBeat(BaseModel):
    index: int
    narration: str = Field(description="Rewritten 12 to 22 word narration in the target mood")
    voice_pace: float = Field(description="Gradium padding_bonus (-1.4 to +0.8)")
    voice_energy: float = Field(description="Gradium temp (0.72 to 1.05)")
    voice_direction: str = Field(description="2 to 4 word acting cue")


class RevoiceOutput(BaseModel):
    viral_hook: str
    social_caption: str
    beats: list[RevoicedBeat]


MODE_GUIDANCE: dict[str, str] = {
    "explainer": "Vox / Kurzgesagt style: curious, smart, reveals a surprising mechanism or counterintuitive fact backed by real numbers.",
    "launch": "Crisp startup / product reveal: clear pain -> breakthrough -> how it works -> memorable closer.",
    "roast": "Witty, sharp-tongued viral breakdown: clever comedic observation grounded in real facts, memorable closer.",
    "news": "Sharp 30-second briefing: immediate hook, context, key data shift, what happens next.",
}

LANGUAGE_NAMES: dict[str, str] = {
    "en": "English",
    "de": "German",
    "fr": "French",
    "es": "Spanish",
    "it": "Italian",
    "pt-BR": "Portuguese",
    "ja": "Japanese",
    "tr": "Turkish",
}


def _build_storyboard_sync(
    topic: str,
    research_text: str,
    mode: ModeChoice,
    theme: ThemeChoice,
    mood: MoodChoice,
    num_scenes: int,
    language: str,
    performance_hints: str = "",
    visual_format: VideoFormatChoice = "auto",
    brand_palette: dict[str, str] | None = None,
) -> StoryboardOutput:
    client = genai.Client(api_key=settings.gemini_api_key)
    lang_name = LANGUAGE_NAMES.get(language, "English")
    mode_desc = (
        "AUTO-SELECT the best format (`explainer`, `launch`, `roast`, or `news`) for this topic and output it in `suggested_mode`."
        if mode == "auto"
        else MODE_GUIDANCE.get(mode, MODE_GUIDANCE["explainer"])
    )
    theme_desc = (
        "AUTO-SELECT the best `suggested_theme` for this topic (`vox` for history/economics/culture, `kurzgesagt` for space/AI/physics/futurism, `swiss` for design/architecture/journalism/politics, `startup` for products/software/launches)."
        if theme == "auto"
        else f"User selected theme `{theme}` (echo `{theme}` in `suggested_theme`)."
    )
    if mood == "auto":
        mood_header = "AUTO-SELECT THE BEST TONE FOR THIS TOPIC"
        mood_guidance_block = (
            "First choose the single most fitting `suggested_mood` for the topic's emotional register:\n"
            "  • `cinematic`: epic history, space missions, wars, disasters, mysteries, high-stakes breakthroughs.\n"
            "  • `witty`: absurd historical blunders, roasts, scams, corporate irony, quirky weird facts.\n"
            "  • `bold`: startup launches, tech/AI breakthroughs, records, persuasive manifestos.\n"
            "  • `conversational`: health, nutrition, psychology, habits, relatable everyday life stories.\n"
            "  • `curious`: smart Vox-style science, engineering, urban design, economics explainers.\n"
            "Then write EVERY scene's narration, pacing, and `suggested_music_track` to deeply match that chosen `suggested_mood`!"
        )
    else:
        mood_spec = MOOD_PRESETS.get(mood, MOOD_PRESETS["curious"])
        mood_header = f"{mood_spec['name'].upper()} (echo `{mood}` in `suggested_mood`)"
        mood_guidance_block = mood_spec["script_guidance"]

    system_prompt = f"""You are a master short-form video & voiceover director (Vox, Johnny Harris, Kurzgesagt, Fireship).
You create crisp 9:16 vertical animated vector videos powered by F13 Espresso (native SVG) and Gradium expressive TTS.

CRITICAL RULES FOR `espresso_prompt` (F13 Espresso ONLY succeeds on these 4 visual categories; abstract/vague prompts fail with HTTP 422):
1. `drawing`: Name ONE vivid, **ISOLATED, MULTI-COLORED concrete physical object** with rich internal detail and an unmistakable silhouette (vehicle, instrument, machine, landmark, creature, kitchenware, artifact).
   - **ANTI-SILHOUETTE RULE (MANDATORY!):** NEVER ask for "matte black", "all black", "dark silhouette", or plain flat cards/papers! ALWAYS specify **2–3 contrasting colors + concrete visible details** so F13 Espresso draws a gorgeous editorial illustration instead of a flat dark blob!
   - GOOD: "a brass and cream vintage mechanical stopwatch with crisp dial ticks and red second hand", "a gleaming red and chrome espresso machine with pressure gauge", "a yellow Berlin U-Bahn subway train with bright headlights", "a golden brass astronomical compass with ornate needle", "a steaming terracotta Dutch oven pot with copper lid".
   - BAD (DO NOT USE!): monochrome black objects ("a sleek matte black stopwatch"), paper/cards that vector generators confuse ("an embossed invitation card"), vague clouds/glows/abstract blobs ("glowing energy", "invisible waves"), ground/horizon scenery ("standing in a wheat field"), OR textbook trigger words ("anatomical", "labeled", "scientific diagram").
   - ALWAYS set `espresso_photo: false` and `espresso_labels: false` (crisp pure vector editorial art, zero clutter!).
2. `chart`: ALWAYS begin with the explicit chart kind + concrete figures/steps (3 to 4 items max, short 1–2 word labels, and ONE uniform numeric unit across all bars — NEVER mix days & minutes or thousands & billions, and AVOID trivial `0%` baseline bars when real non-zero benchmarks tell a stronger story!):
   - **EXACT NUMBER SYNC (MANDATORY!):** Every figure spoken in that scene's `narration` MUST match the exact label printed on the chart! (Example: if the narration says *"fifty percent and one hundred thirty-three percent gain"*, label the bars `Standard: 10%`, `Candivore: 50%`, `TREEPLLA: 133%` — NEVER print `233%` while saying `133%`!)
   - STRONGLY PREFER bold visual charts that fill 9:16 space well: `"bar chart of ..."`, `"donut chart of ..."`, `"line chart of ..."`, `"pie chart of ..."`.
   - Only use `"timeline of ..."` or `"flowchart of ..."` with 3-4 punchy items (2-4 words each) when chronological sequence is essential.
3. `map`: ALWAYS start with `"map of <region/country/city> with <2 to 3 key places> marked"` or `"highlighted"`. Keep labels to 2–3 iconic places so markers stay clean!
4. `diagram`: ONLY use for iconic physical cross-sections (`"cross-section of a volcano"`, `"cross-section of a jet engine"`). NEVER ask for text-heavy mockups (like nutrition labels, UI screens, or documents) because vector text distorts!

STRICT VISUAL VARIETY & MULTI-OBJECT DYNAMISM (MANDATORY!):
- NEVER include more than ONE `map` scene in the entire video!
- NEVER include more than ONE `chart` OR `timeline` OR `flowchart` OR `diagram` scene in the entire video!
- TEND STRONGLY TOWARDS VISUALLY EXCITING `drawing` SCENES: For a {num_scenes}-scene reel, at least {max(2, num_scenes - 2)} scenes MUST be vivid, iconic concrete `drawing` illustrations!
- **MULTI-OBJECT SHOTS (USE ON 1 TO 2 DRAWING SCENES — NEVER OVERLAPPING OR DUPLICATE!)**: Don't make every scene a lonely lone object, AND NEVER overlap two similar objects! On **1 or 2** non-photo `drawing` scenes (typically Scene 2, 3, or 4), set `composition` to `"duet_versus"` or `"orbit_companion"` (NEVER `"foreground_backdrop"`) and provide a **completely different, non-overlapping** concrete `secondary_espresso_prompt` (3–7 English words, ZERO shared subject nouns with `espresso_prompt`! e.g. primary `"a sleek Formula 1 race car"` + secondary `"a yellow pneumatic impact wrench"`, or primary `"a vintage twin bell alarm clock"` + secondary `"a steaming white espresso cup"`). Keep Scene 1 (`photo_morph`), maps, and charts strictly `composition: "solo"` with `secondary_espresso_prompt: null`!
- **SUBJECT-AWARE KINETIC CHOREOGRAPHY (BRING OBJECTS TO LIFE TASTEFULLY!)**:
  - Match `motion_action` & `effect_overlay` directly to the physical nature of the object on screen:
    • Vehicles / trains / jets / race cars / ships → `drive_glide` + `speed_lines` (for fast vehicles) or `none` (for calm boats).
    • Alarm clocks / bells / ringing phones / cannons / earthquakes / jackhammers → `ring_vibrate` + `ring_waves` (clocks/bells/phones) or `shock_rings` (cannons/quakes).
    • Satellites / telescopes / submarines / drones / hot-air balloons → `float_bob` + `orbit_stars` (if space).
    • Microchips / hearts / brains / power grids / radars → `pulse_beat` + `spark_pulse`.
    • Coins / scales / pendulums / tools / hammers → `tilt_swing`.
    • Rockets / launches / rising structures → `launch_rise` + `speed_lines` or `spark_pulse`.
    • Maps, charts, and calm documentary objects → `gentle_breathe` + `none`.
  - **TONE RESTRAINT**: Keep `motion_intensity` `"subtle"` for `cinematic`/`conversational` moods, `"moderate"` for `curious`, and `"moderate"`/`"energetic"` for `witty`/`bold` — dynamic and alive, NEVER chaotic or cartoonish!

SOULFUL, HUMAN VOICEOVER DIRECTION (MOOD: {mood_header}):
- {mood_guidance_block}
- **ZERO ROBOTIC / CORPORATE BROCHURE COPY (STRICT!):** Read every line aloud in your head! If a sentence sounds like a LinkedIn press release or PowerPoint bullet (e.g. *"Structured milestone ladders guide every player into organic in-app purchase conversion"*), REWRITE IT into warm, vivid, spoken human English!
  - BAD (soulless robot): *"Standard ad networks lose players at the tutorial wall, burning acquisition budgets in forty-eight hours."*
  - GOOD (alive, human): *"Most ad networks buy you clicks. Two days later? Those players vanish before the tutorial ends."*
- **TWO-BEAT SPOKEN RHYTHM (UNFORGETTABLE PROSODY):** Across each 12-18 word scene, use **rhythmic contrast** — pair a short punchy 2-5 word hook/question/pivot with a vivid, breath-filled payoff (using contractions like `don't`, `it's`, `here's`, natural `?`, `,`, `.` pauses so Gradium TTS lifts pitch and breathes like a real person!).
- **ANTI-AD-COPY CLOSER:** End Scene {num_scenes} with a sharp human takeaway, surprising contrast, or memorable truth — NEVER a stiff commercial tagline like *"Powered by X"* or *"That's how X turns Y into Z"*!
- **STRICTLY OBEY BANNED PHRASES:** If the topic includes `(Avoid: ...)` or brand voice rules, NEVER use any of those banned phrases or clichés!
- Vary `voice_pace` (`-0.8` snappy hook to `+0.5` weighted reveal/closer — NEVER rush all scenes fast!) and `voice_energy` (`0.84` grounded to `1.06` lively peak) across the 4 scenes so the vocal performance arcs like a real storyteller!
- Spell out spoken numbers/symbols cleanly in `narration` (e.g. "fifty percent", "forty-eight hours", putting "+133%" or "48h" in `stat_callout`).

PACING, VISUAL CONTINUITY & CONNECTED TRANSITIONS:
- Create EXACTLY {num_scenes} scenes that feel like ONE continuous connected visual story — never disconnected random clips!
- High-retention pacing: Keep each scene `narration` tight and punchy (**12 to 17 words** in {lang_name}, ~5–6 seconds per beat) with smooth conversational handoffs between beats. Beat 1 opens with an immediate curiosity gap; final beat lands a memorable takeaway or twist!
- Build deliberate visual bridges: e.g. Scene 1 iconic hero object (`drawing` + `espresso_photo: true`) → `zoom_through` into Scene 2 location or mechanism (`map` OR dramatic `drawing`) → `pan_left` into Scene 3 vivid illustrated object/data (`drawing` or single `chart`) → `morph_lift` into Scene 4 bold illustrated payoff (`drawing`).
- Pick a deliberate `transition_to_next` (`zoom_through`, `pan_left`, `morph_lift`, or `wipe_reveal`) for every scene so transitions reinforce the story!
- Headlines (2–4 punchy words), narration, social_caption, and chart labels in {lang_name}. (Keep `drawing` prompts in English.)
- Format guidance: {mode_desc}
- Visual theme guidance: {theme_desc}
- DIVERSE VISUAL LAYOUT FORMAT (`suggested_visual_format`): {"Echo `" + visual_format + "`." if visual_format != "auto" else "Pick the most fitting borderless/editorial format (`full_bleed`, `split_poster`, `kinetic_type`, `spotlight_stage`, or occasionally `editorial_card`) so videos feel visually diverse and NEVER all look like the same boxed window!"}
{f"- BRAND COLOR PALETTE HANDOVER (USE THESE EXACT COLORS IN YOUR ILLUSTRATION PROMPTS!): Canvas={brand_palette.get('bg')}, Accent={brand_palette.get('accent')}, Ink={brand_palette.get('ink')}, Surface={brand_palette.get('surface')}. Weave these exact brand colors naturally into your `espresso_prompt` subjects and thumbnail concept!" if brand_palette else ""}
- TONE-FIRST MUSIC SELECTION: Pick `suggested_music_track` to match your chosen `suggested_mood` FIRST, then the topic:
  - If `witty`/roast: lobby_time.mp3 (dry wit jazz), sneaky_snitch.mp3 (clever heist/irony), scheming_weasel.mp3 (mischievous scandal), local_forecast_elevator.mp3 (deadpan quirky), monkeys_spinning_monkeys.mp3 (playful chaos).
  - If `cinematic`: legionnaire.mp3 (epic war/empire/siege), passage_of_time.mp3 (prestige documentary/history/space), undertow.mp3 (deep suspense), the_complex.mp3 (tense investigation).
  - If `bold`/launch: cipher.mp3 (tech/startup drive), neon_laser_horizon.mp3 (AI/futuristic synth), chasing_daylight.mp3 (uplifting momentum).
  - If `conversational`: chill_wave.mp3 (warm modern podcast), chasing_daylight.mp3 (uplifting story), ephemera.mp3 (calm science/health).
  - If `curious`: investigations.mp3 (curious Vox mystery), chill_wave.mp3 (friendly science), cipher.mp3 (tech explainer), the_complex.mp3 (news/economy), sneaky_snitch.mp3 (clever surprise).
- HIGH-CTR THUMBNAIL DIRECTION (Nano Banana 2.1):
  - If the user's input contains a thumbnail instruction (like "create video of X and use Y for thumbnail" or "thumbnail: Y"), put Y in `extracted_thumbnail_prompt` and keep all video scenes focused strictly on topic X!
  - Always fill `suggested_thumbnail_prompt` with ONE dramatic, iconic visual cover concept (single unmistakable hero subject, strong contrast, honest to the video — no collages or random blur) and `suggested_thumbnail_headline` with **2 to 4 bold words** (curiosity gap, readable in 0.5s on mobile!).
{f"- CLOSED-LOOP AUDIENCE ANALYTICS (ClickHouse Cloud): {performance_hints}" if performance_hints else ""}
"""

    user_prompt = f"""Topic / Input:
{topic}

Live Web Research (Tavily):
{research_text}

Generate the {num_scenes}-scene viral vector video storyboard JSON now."""

    resp = client.models.generate_content(
        model=settings.gemini_model,
        contents=user_prompt,
        config=types.GenerateContentConfig(
            system_instruction=system_prompt,
            response_mime_type="application/json",
            response_schema=StoryboardOutput,
            temperature=0.78,
        ),
    )

    if resp.parsed is not None:
        return StoryboardOutput.model_validate(resp.parsed)
    return StoryboardOutput.model_validate(json.loads(resp.text))


async def generate_storyboard(
    topic: str,
    research_text: str,
    mode: ModeChoice,
    theme: ThemeChoice,
    mood: MoodChoice,
    num_scenes: int,
    language: str,
    performance_hints: str = "",
    visual_format: VideoFormatChoice = "auto",
    brand_palette: dict[str, str] | None = None,
) -> StoryboardOutput:
    return await asyncio.to_thread(
        _build_storyboard_sync,
        topic,
        research_text,
        mode,
        theme,
        mood,
        num_scenes,
        language,
        performance_hints,
        visual_format,
        brand_palette,
    )


def _plan_ai_edit_sync(
    reel: ReelProject,
    prompt: str,
    current_timestamp_s: float,
    current_scene_index: int | None,
) -> AiEditPlan:
    client = genai.Client(api_key=settings.gemini_api_key)

    # Resolve which scene corresponds to the viewer's current playback timestamp
    inferred_idx = current_scene_index if current_scene_index is not None else 0
    for sc in reel.scenes:
        if sc.start_s <= current_timestamp_s <= sc.end_s + 0.05:
            inferred_idx = sc.index
            break
    if reel.scenes:
        inferred_idx = max(0, min(inferred_idx, len(reel.scenes) - 1))

    scene_dump = "\n".join(
        f"- Beat {s.index + 1} (scene_index={s.index}, time={s.start_s:.1f}s–{s.end_s:.1f}s, "
        f"visual_type={s.visual_type}, transition_to_next={s.transition_to_next}, "
        f"stat_callout={s.stat_callout!r}):\n"
        f"    headline={s.headline!r}\n"
        f"    narration={s.narration!r}\n"
        f"    espresso_prompt={s.espresso_prompt!r}"
        for s in reel.scenes
    )

    system_prompt = f"""You are VectorReel's surgical AI Video Editor.
The user is watching their reel and typed a natural-language edit prompt.
In the background, you are given the viewer's EXACT current playback timestamp so references like "here", "this scene", "this visual", "this part", "right now", or "make this more dramatic" automatically target the beat currently on screen!

CURRENT REEL STATE:
- Title: {reel.title}
- Topic: {reel.topic}
- Theme: {reel.theme} (valid: vox, kurzgesagt, swiss, startup)
- Mood: {reel.mood} (valid: curious, cinematic, witty, conversational, bold)
- Language: {reel.language}
- Music: enabled={reel.music_enabled}, track={reel.music_track}
- Valid music tracks: investigations.mp3, passage_of_time.mp3, legionnaire.mp3, the_complex.mp3, undertow.mp3, cipher.mp3, neon_laser_horizon.mp3, chill_wave.mp3, chasing_daylight.mp3, ephemera.mp3, sneaky_snitch.mp3, scheming_weasel.mp3, lobby_time.mp3, local_forecast_elevator.mp3, monkeys_spinning_monkeys.mp3

CURRENT VIEWER PLAYBACK CONTEXT (sent silently in background):
- current_timestamp_s = {current_timestamp_s:.2f}s
- active beat at timestamp = Beat {inferred_idx + 1} (scene_index={inferred_idx})

TIMELINE BEATS:
{scene_dump}

RULES:
1. If the user says "here", "this scene", "this clip", "this map", "this text", or does not specify another beat number, target scene_index={inferred_idx}.
2. If the user explicitly names another section ("the intro", "scene 1", "the ending", "all scenes", "the timeline", "the map"), target the matching scene_index(es).
3. Only set `regenerate_visual: true` when visual_type, espresso_prompt, espresso_photo, or espresso_labels actually changes.
4. Only set `regenerate_audio: true` when narration or voice_pace/voice_energy/voice_direction actually changes.
5. Keep `espresso_prompt` strictly valid for F13 Espresso (concrete physical object for `drawing` in English; explicit chart kind for `chart`; `"map of ... with ... marked"` for `map`; clear textbook diagram for `diagram`).
6. Avoid creating >1 map or >1 chart/timeline across the whole reel — prefer rich illustrated `drawing` scenes!
7. Return ONLY fields that should change (leave unchanged fields as null) and write a crisp 1-sentence `summary`."""

    resp = client.models.generate_content(
        model=settings.gemini_model,
        contents=f"User edit prompt: {prompt}",
        config=types.GenerateContentConfig(
            system_instruction=system_prompt,
            response_mime_type="application/json",
            response_schema=AiEditPlan,
            temperature=0.45,
        ),
    )
    if resp.parsed is not None:
        return AiEditPlan.model_validate(resp.parsed)
    return AiEditPlan.model_validate(json.loads(resp.text))


async def plan_ai_edit(
    reel: ReelProject,
    prompt: str,
    current_timestamp_s: float,
    current_scene_index: int | None = None,
) -> AiEditPlan:
    return await asyncio.to_thread(
        _plan_ai_edit_sync, reel, prompt, current_timestamp_s, current_scene_index
    )


def _rewrite_for_mood_sync(
    title: str,
    scenes: list[Scene],
    target_mood: MoodId,
    language: str,
) -> RevoiceOutput:
    client = genai.Client(api_key=settings.gemini_api_key)
    lang_name = LANGUAGE_NAMES.get(language, "English")
    mood_spec = MOOD_PRESETS.get(target_mood, MOOD_PRESETS["curious"])

    scene_lines = "\n".join(
        f"Scene {s.index} ({s.role} | {s.headline} | visual={s.visual_type}): {s.narration}"
        for s in scenes
    )
    prompt = f"""Rewrite this video's spoken narration into a new mood while keeping the exact same facts, scene order, and visual alignment.

Target Mood: {mood_spec["name"]}
Direction: {mood_spec["script_guidance"]}
Language: {lang_name}
Title: {title}

Original scenes:
{scene_lines}

Rules:
- Keep every scene 12 to 22 words, spoken-first with natural character and appropriate emotional tone (never over-the-top).
- Use punctuation (short sentences, questions, em-dashes) so Gradium TTS reads with genuine inflection.
- Return exact scene indices 0..{len(scenes) - 1} with tuned voice_pace (-1.4 to +0.8), voice_energy (0.72 to 1.05), and a crisp 2-4 word voice_direction cue."""

    resp = client.models.generate_content(
        model=settings.gemini_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=RevoiceOutput,
            temperature=0.8,
        ),
    )
    if resp.parsed is not None:
        return RevoiceOutput.model_validate(resp.parsed)
    return RevoiceOutput.model_validate(json.loads(resp.text))


async def rewrite_narration_for_mood(
    title: str,
    scenes: list[Scene],
    target_mood: MoodId,
    language: str,
) -> RevoiceOutput:
    return await asyncio.to_thread(
        _rewrite_for_mood_sync, title, scenes, target_mood, language
    )


def _rewrite_prompt_sync(original_prompt: str, visual_type: str, topic: str) -> str:
    client = genai.Client(api_key=settings.gemini_api_key)
    prompt = f"""F13 Espresso returned 422 unsupported_request for this prompt: "{original_prompt}"
Visual type requested: {visual_type}
Video topic: {topic}

Rewrite it into ONE super clear, concrete, unmistakable F13 Espresso prompt that is guaranteed to work:
- If drawing: name one concrete physical object in 3-7 English words (e.g. "a sleek silver smartphone", "a cup of espresso on a saucer", "a red rocket ship").
- If chart: start with "bar chart of ..." or "flowchart of ..." with 3-4 short plain items.
- If map: start with "world map with ..." or "map of Europe with ... highlighted".
- If diagram: name a simple textbook diagram or flowchart.

Return ONLY the raw rewritten prompt string, no quotes, no explanation."""
    resp = client.models.generate_content(
        model=settings.gemini_model,
        contents=prompt,
        config=types.GenerateContentConfig(temperature=0.3),
    )
    return resp.text.strip().strip('"').strip("'")


async def rewrite_espresso_prompt(original_prompt: str, visual_type: str, topic: str) -> str:
    return await asyncio.to_thread(_rewrite_prompt_sync, original_prompt, visual_type, topic)
