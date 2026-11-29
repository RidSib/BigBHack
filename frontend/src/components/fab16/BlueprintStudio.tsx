"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Globe,
  Layers,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  Volume2,
  Wand2,
} from "lucide-react";
import {
  BrandBlueprint,
  CHANNEL_META,
  ContentChannel,
  IntakeAnalyzeResponse,
  IntakeQuestion,
  analyzeIntakeApi,
  createBrandApi,
  draftBlueprintApi,
  refineBlueprintApi,
} from "../../lib/fab16Api";
import { normalizeHex, relativeLuminance } from "../../lib/brandTheme";
import AuthHeaderControls from "./AuthHeaderControls";
import BrandLogo from "./BrandLogo";

interface BlueprintStudioProps {
  initialQuery: string;
}

const ALL_CHANNELS: ContentChannel[] = [
  "vectorreel",
  "ig_carousel",
  "x_thread",
  "linkedin",
  "reddit",
  "article",
];

const QUICK_ADJUSTMENTS = [
  "Make it warmer, tactile sunlit-paper editorial instead of dark tech",
  "Make the voice sharper, drier, and more technical — zero fluff",
  "Shift to bold high-contrast dark studio aesthetic with confident keynote energy",
  "Focus heavily on VectorReel & Reddit community posts; drop LinkedIn",
];

export default function BlueprintStudio({ initialQuery }: BlueprintStudioProps) {
  const router = useRouter();
  const [inputText, setInputText] = useState(initialQuery);
  const [phase, setPhase] = useState<
    "input" | "analyzing" | "questions" | "drafting" | "summary" | "compiling" | "error"
  >(initialQuery.trim() ? "analyzing" : "input");

  const [analysis, setAnalysis] = useState<IntakeAnalyzeResponse | null>(null);
  const [brandName, setBrandName] = useState("");
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [blueprint, setBlueprint] = useState<BrandBlueprint | null>(null);

  const [adjustmentPrompt, setAdjustmentPrompt] = useState("");
  const [refining, setRefining] = useState(false);
  const [adjustmentHistory, setAdjustmentHistory] = useState<
    { rev: number; prompt: string; summary: string }[]
  >([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const startIntake = async (raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned) return;
    setInputText(cleaned);
    setErrorMsg(null);
    setPhase("analyzing");
    setAnswers({});
    setBlueprint(null);
    setAdjustmentHistory([]);

    try {
      const res = await analyzeIntakeApi({ input_text: cleaned });
      setAnalysis(res);
      setBrandName(res.inferred_name || "");

      const defaults: Record<string, string | string[]> = {};
      for (const q of res.questions || []) {
        if (q.kind === "channels") {
          defaults[q.id] = ["vectorreel", "ig_carousel", "x_thread", "linkedin", "reddit"];
        }
      }
      setAnswers(defaults);

      if (!res.needs_followup || !res.questions?.length) {
        await generateBlueprintSummary(cleaned, res, res.inferred_name, defaults);
      } else {
        setPhase("questions");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Intake analysis failed");
      setPhase("error");
    }
  };

  useEffect(() => {
    if (initialQuery.trim()) {
      startIntake(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const generateBlueprintSummary = async (
    brief: string,
    intake: IntakeAnalyzeResponse | null,
    chosenName: string,
    chosenAnswers: Record<string, string | string[]>
  ) => {
    setPhase("drafting");
    setErrorMsg(null);
    try {
      const chanQ = intake?.questions.find((q) => q.kind === "channels");
      const rawChans = chanQ ? chosenAnswers[chanQ.id] : undefined;
      const validSet = new Set<ContentChannel>(ALL_CHANNELS);
      const selectedChannels: ContentChannel[] =
        Array.isArray(rawChans) && rawChans.length > 0
          ? (rawChans.filter((c) => validSet.has(c as ContentChannel)) as ContentChannel[])
          : ["vectorreel", "ig_carousel", "x_thread", "linkedin", "reddit", "article"];

      const bp = await draftBlueprintApi({
        name: chosenName.trim() || intake?.inferred_name || undefined,
        input_text: brief,
        url: intake?.detected_url || undefined,
        answers: chosenAnswers,
        selected_channels: selectedChannels,
      });
      setBlueprint(bp);
      setPhase("summary");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not synthesize Brand Blueprint");
      setPhase("error");
    }
  };

  const handleRefine = async (e?: React.FormEvent, overridePrompt?: string) => {
    if (e) e.preventDefault();
    if (!blueprint) return;
    const reqText = (overridePrompt ?? adjustmentPrompt).trim();
    if (!reqText) return;

    setRefining(true);
    setErrorMsg(null);
    try {
      const updated = await refineBlueprintApi({
        blueprint,
        adjustment_prompt: reqText,
      });
      setBlueprint(updated);
      setAdjustmentHistory((prev) => [
        {
          rev: updated.revision,
          prompt: reqText,
          summary: updated.adjustment_summary || "Updated Brand Blueprint",
        },
        ...prev,
      ]);
      setAdjustmentPrompt("");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Adjustment failed");
    } finally {
      setRefining(false);
    }
  };

  const toggleBlueprintChannel = (ch: ContentChannel) => {
    if (!blueprint) return;
    const cur = blueprint.selected_channels || [];
    const next = cur.includes(ch)
      ? cur.length > 1
        ? cur.filter((x) => x !== ch)
        : cur
      : [...cur, ch];
    setBlueprint({ ...blueprint, selected_channels: next });
  };

  const handleCompileBrandBrain = async () => {
    if (!blueprint) return;
    setPhase("compiling");
    setErrorMsg(null);
    try {
      const created = await createBrandApi({
        name: blueprint.name,
        input_text: inputText,
        url: blueprint.domain_url || undefined,
        answers,
        selected_channels: blueprint.selected_channels,
        approved_blueprint: blueprint,
      });
      router.push(`/brand/${created.id}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not compile Brand Brain");
      setPhase("summary");
    }
  };

  const toggleOption = (q: IntakeQuestion, optId: string) => {
    setAnswers((prev) => {
      if (q.multi_select) {
        const cur = Array.isArray(prev[q.id]) ? (prev[q.id] as string[]) : [];
        return {
          ...prev,
          [q.id]: cur.includes(optId)
            ? cur.filter((x) => x !== optId)
            : [...cur, optId],
        };
      }
      return { ...prev, [q.id]: optId };
    });
  };

  const isSelected = (q: IntakeQuestion, optId: string) => {
    const val = answers[q.id];
    return Array.isArray(val) ? val.includes(optId) : val === optId;
  };

  const plateColors = useMemo(() => {
    const cols = blueprint?.tokens.colors || [];
    const byRole = (r: string, fb: string) =>
      normalizeHex(cols.find((c) => c.role === r)?.hex, fb);
    return {
      canvas: byRole("canvas", "#0B0E14"),
      surface: byRole("surface", "#121620"),
      ink: byRole("ink", "#F4F5F7"),
      muted: byRole("muted", "#94A3B8"),
      accent: byRole("accent", "#F5C518"),
    };
  }, [blueprint]);

  const isLightPlate = relativeLuminance(plateColors.canvas) > 0.45;

  const activeStep =
    phase === "compiling"
      ? 3
      : phase === "summary" || phase === "drafting"
      ? 2
      : 1;

  return (
    <div className="min-h-screen bg-[#080A0F] text-zinc-100">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-[440px] bg-[radial-gradient(ellipse_at_50%_0%,rgba(245,197,24,0.085),transparent_65%)]" />

      {/* Top Header + Stepper */}
      <header className="sticky top-0 z-30 bg-[#080A0F]/90 backdrop-blur-xl border-b border-white/[0.07]">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-mono text-zinc-300 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="font-bold text-white">FAB16</span>
          </Link>

          {/* 3-Step Flow Indicator */}
          <div className="flex items-center gap-2 sm:gap-4 text-[11px] font-mono">
            {[
              { n: 1, label: "Brief & Taste" },
              { n: 2, label: "Brand Summary & Adjust" },
              { n: 3, label: "Compile LLM Wiki" },
            ].map((s, idx) => (
              <React.Fragment key={s.n}>
                <div
                  className={`inline-flex items-center gap-1.5 ${
                    activeStep === s.n
                      ? "text-amber-400 font-bold"
                      : activeStep > s.n
                      ? "text-emerald-400"
                      : "text-zinc-500"
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] border ${
                      activeStep === s.n
                        ? "bg-amber-400 text-zinc-950 border-amber-400"
                        : activeStep > s.n
                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                        : "border-white/15 text-zinc-500"
                    }`}
                  >
                    {activeStep > s.n ? <Check className="w-3 h-3" /> : s.n}
                  </span>
                  <span className="hidden sm:inline">{s.label}</span>
                </div>
                {idx < 2 && <span className="text-zinc-700">/</span>}
              </React.Fragment>
            ))}
          </div>

          <AuthHeaderControls />
        </div>
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-6 py-10 pb-24">
        {/* PHASE 0: Blank Input */}
        {phase === "input" && (
          <section className="max-w-2xl mx-auto pt-12 text-center space-y-6">
            <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-amber-400">
              New Living Brand Brain
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              Describe your brand or paste a URL
            </h1>
            <p className="text-sm text-zinc-400">
              Fab16 will synthesize a Brand Blueprint summary first so you can review and adjust
              its taste before compiling the full LLM Wiki &amp; Content Schedule.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                startIntake(inputText);
              }}
              className="rounded-2xl bg-[#10131B] border border-white/[0.12] p-3 space-y-3 text-left"
            >
              <textarea
                rows={4}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Paste a website URL, rough brand notes, or describe your new startup idea..."
                className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none p-2"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!inputText.trim()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs cursor-pointer disabled:opacity-45"
                >
                  <span>Analyze Brand Signals</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </section>
        )}

        {/* PHASE 1A / 1C / 3: Loading States */}
        {(phase === "analyzing" || phase === "drafting" || phase === "compiling") && (
          <section className="max-w-xl mx-auto py-20 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-400/15 border border-amber-400/35 text-amber-400 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
            <h2 className="text-xl font-bold text-white">
              {phase === "analyzing"
                ? "Inspecting your brief & domain signals..."
                : phase === "drafting"
                ? "Synthesizing your Brand Blueprint Summary..."
                : `Compiling ${blueprint?.name || "your"} LLM Wiki & Schedule...`}
            </h2>
            <p className="text-sm text-zinc-400 leading-relaxed">
              {phase === "analyzing"
                ? "Using Gemini 4 Hydrogen to check if any quick taste calibration questions are needed."
                : phase === "drafting"
                ? "Gemini 4 Neon is forming an opinionated point of view, color & voice tokens, and preview content angles for you to review and adjust before anything is generated."
                : "Locking your approved blueprint into Identity, compiling 8 interlinked LLM Wiki pages, building your 2-week Content Schedule, and indexing the Knowledge Graph."}
            </p>
          </section>
        )}

        {/* PHASE ERROR */}
        {phase === "error" && (
          <section className="max-w-xl mx-auto py-16 text-center space-y-4">
            <p className="text-sm text-rose-300">{errorMsg}</p>
            <div className="flex justify-center gap-3">
              <button
                type="button"
                onClick={() => setPhase("input")}
                className="px-4 py-2 rounded-xl border border-white/10 text-xs text-zinc-300 hover:bg-white/[0.06] cursor-pointer"
              >
                Edit Brief
              </button>
              <button
                type="button"
                onClick={() => startIntake(inputText)}
                className="px-4 py-2 rounded-xl bg-amber-400 text-zinc-950 font-bold text-xs cursor-pointer"
              >
                Retry
              </button>
            </div>
          </section>
        )}

        {/* PHASE 1B: Adaptive Follow-up Questions (ONLY when sparse!) */}
        {phase === "questions" && analysis && (
          <section className="max-w-3xl mx-auto space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-amber-400">
                  Step 01 · Taste Calibration
                </p>
                <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-white">
                  Quick taste check before we draft your Brand Summary
                </h1>
                <p className="mt-1.5 text-sm text-zinc-400">
                  {analysis.summary}
                </p>
              </div>
              <div className="w-full sm:w-56">
                <label className="block text-[10px] font-mono uppercase text-zinc-500 mb-1">
                  Proposed Brand Name
                </label>
                <input
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="Company name"
                  className="w-full rounded-xl bg-[#10131B] border border-white/[0.12] px-3 py-2 text-xs font-semibold text-white focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-6 rounded-3xl bg-[#10131B] border border-white/[0.09] p-6">
              {analysis.questions.map((q, qIdx) => (
                <div key={q.id} className="space-y-2.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-amber-400">
                        0{qIdx + 1}
                      </span>
                      <h3 className="text-sm font-semibold text-white">
                        {q.question}
                      </h3>
                      {q.multi_select && (
                        <span className="text-[10px] font-mono text-zinc-500">
                          (multi-select)
                        </span>
                      )}
                    </div>
                    {q.why_asking && (
                      <p className="text-[11px] text-zinc-400 mt-0.5 ml-6">
                        {q.why_asking}
                      </p>
                    )}
                  </div>

                  {q.kind === "voice_sample" ? (
                    <div className="grid gap-2">
                      {q.options.map((opt) => {
                        const active = isSelected(q, opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => toggleOption(q, opt.id)}
                            className={`text-left p-3.5 rounded-2xl border transition cursor-pointer ${
                              active
                                ? "bg-amber-400/12 border-amber-400/75"
                                : "bg-black/35 border-white/[0.08] hover:border-white/20"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-amber-300">
                                {opt.label}
                              </span>
                              {active && (
                                <span className="w-4 h-4 rounded-full bg-amber-400 text-zinc-950 flex items-center justify-center">
                                  <Check className="w-3 h-3" />
                                </span>
                              )}
                            </div>
                            {opt.preview && (
                              <p className="mt-1.5 text-[13px] text-white leading-snug font-medium">
                                &ldquo;{opt.preview}&rdquo;
                              </p>
                            )}
                            {opt.hint && (
                              <p className="mt-1 text-[11px] text-zinc-400">{opt.hint}</p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : q.kind === "visual_gravity" ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {q.options.map((opt) => {
                        const active = isSelected(q, opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => toggleOption(q, opt.id)}
                            className={`text-left p-3.5 rounded-2xl border transition cursor-pointer ${
                              active
                                ? "bg-amber-400/12 border-amber-400/75"
                                : "bg-black/35 border-white/[0.08] hover:border-white/20"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-white">
                                {opt.label}
                              </span>
                              <div className="flex items-center gap-1">
                                {(opt.swatches || []).slice(0, 3).map((hex, i) => (
                                  <span
                                    key={i}
                                    className="w-4 h-4 rounded-full border border-white/20"
                                    style={{ backgroundColor: normalizeHex(hex) }}
                                  />
                                ))}
                              </div>
                            </div>
                            {opt.preview && (
                              <p className="mt-1.5 text-[11px] text-zinc-400">
                                {opt.preview}
                              </p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {q.options.map((opt) => {
                        const active = isSelected(q, opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => toggleOption(q, opt.id)}
                            className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition cursor-pointer inline-flex items-center gap-1.5 ${
                              active
                                ? "bg-amber-400 text-zinc-950 border-amber-400 font-semibold"
                                : "bg-black/35 text-zinc-300 border-white/[0.08] hover:border-white/20"
                            }`}
                          >
                            {active && <Check className="w-3 h-3" />}
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}

              <div className="pt-4 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() =>
                    generateBlueprintSummary(inputText, analysis, brandName, {})
                  }
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white cursor-pointer"
                >
                  <Wand2 className="w-3.5 h-3.5 text-amber-400" />
                  Skip &amp; Let Fab16 Propose a Summary
                </button>
                <button
                  type="button"
                  onClick={() =>
                    generateBlueprintSummary(inputText, analysis, brandName, answers)
                  }
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs shadow-[0_0_24px_rgba(245,197,24,0.28)] cursor-pointer"
                >
                  <span>Preview Brand Summary</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </section>
        )}

        {/* PHASE 2: PRE-WIKI BRAND BLUEPRINT SUMMARY PAGE (REVIEW + ADJUST BEFORE COMPILING!) */}
        {phase === "summary" && blueprint && (
          <section className="space-y-6">
            {/* Top Summary Header */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-mono uppercase tracking-[0.2em] text-amber-400">
                    Step 02 · Pre-Wiki Brand Summary
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-[10px] font-mono text-zinc-300">
                    Blueprint v{blueprint.revision} · Not Compiled Yet
                  </span>
                  {blueprint.domain_url && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-400">
                      <Globe className="w-3 h-3" /> {blueprint.domain_url}
                    </span>
                  )}
                </div>
                <h1 className="mt-1.5 text-2xl sm:text-4xl font-bold tracking-tight text-white">
                  What Fab16 thinks about{" "}
                  <span style={{ color: plateColors.accent }}>{blueprint.name}</span>
                </h1>
              </div>

              <button
                type="button"
                onClick={() => setPhase("input")}
                className="px-3.5 py-2 rounded-xl border border-white/[0.1] hover:bg-white/[0.05] text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                Start Over
              </button>
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300">
                {errorMsg}
              </div>
            )}

            {/* Last Adjustment Diff Banner */}
            {blueprint.adjustment_summary && (
              <div className="rounded-2xl bg-emerald-500/[0.08] border border-emerald-500/30 px-4 py-3 flex items-start gap-2.5 text-xs text-emerald-200">
                <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-mono text-[10px] uppercase text-emerald-400 mr-2">
                    Blueprint v{blueprint.revision} Updated
                  </span>
                  <span>{blueprint.adjustment_summary}</span>
                </div>
              </div>
            )}

            {/* Main 2-Column Studio: Left = Blueprint Readout, Right = Adjust Prompt + Approve Gate */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* LEFT: What the LLM Thinks About the Brand */}
              <div className="lg:col-span-7 space-y-5">
                {/* 1. Concise Director Take + Competitor Edge */}
                <div className="rounded-2xl bg-[#10131B] border border-white/[0.09] p-5 space-y-3">
                  <p className="text-sm text-zinc-100 leading-relaxed">
                    {blueprint.llm_take}
                  </p>
                  {blueprint.competitors?.length > 0 && (
                    <div className="pt-3 border-t border-white/[0.06] grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {blueprint.competitors.slice(0, 3).map((c) => (
                        <div
                          key={c.id}
                          className="rounded-xl bg-black/35 border border-white/[0.06] p-2.5 text-[11px]"
                        >
                          <div className="font-bold text-white truncate">{c.name}</div>
                          <div className="text-emerald-300/90 line-clamp-2 mt-0.5">
                            {c.our_counter_angle}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 2. Live Rendered Visual + Voice Plate */}
                <div
                  className="rounded-3xl p-6 border border-white/[0.1] shadow-[0_24px_70px_rgba(0,0,0,0.5)] transition-colors duration-300"
                  style={{
                    backgroundColor: plateColors.canvas,
                    color: plateColors.ink,
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <BrandLogo
                        name={blueprint.name}
                        logoUrl={blueprint.tokens.logo_url}
                        logoSvg={blueprint.tokens.logo_svg}
                        domainUrl={blueprint.domain_url}
                        accentHex={plateColors.accent}
                        size="md"
                      />
                      <span
                        className="px-2.5 py-1 rounded-lg text-xs font-mono font-bold uppercase tracking-widest"
                        style={{
                          backgroundColor: plateColors.accent,
                          color: isLightPlate ? "#FFFFFF" : "#090A0D",
                        }}
                      >
                        {blueprint.tokens.logo_mark_text || blueprint.name}
                      </span>
                    </div>
                    <span
                      className="inline-flex items-center gap-1.5 text-[11px] font-mono"
                      style={{ color: plateColors.muted }}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      {blueprint.tokens.motion_sonic.voice_name} ({blueprint.tokens.motion_sonic.voice_mood}) ·{" "}
                      {blueprint.tokens.motion_sonic.music_track.replace(".mp3", "")}
                    </span>
                  </div>

                  <h2 className="mt-5 text-2xl sm:text-3xl font-display font-bold leading-[1.06] tracking-tight">
                    {blueprint.tokens.voice.sample_headline || blueprint.tokens.tagline}
                  </h2>
                  <p
                    className="mt-2.5 text-sm leading-relaxed"
                    style={{ color: plateColors.muted }}
                  >
                    {blueprint.tokens.voice.sample_paragraph || blueprint.tokens.one_liner}
                  </p>

                  {/* Palette Swatches */}
                  <div className="mt-6 grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {blueprint.tokens.colors.slice(0, 6).map((c) => {
                      const safeHex = normalizeHex(c.hex, "#F5C518");
                      return (
                        <div key={c.id}>
                          <div
                            className="h-8 rounded-lg border"
                            style={{
                              backgroundColor: safeHex,
                              borderColor: isLightPlate
                                ? "rgba(0,0,0,0.14)"
                                : "rgba(255,255,255,0.16)",
                            }}
                            title={`${c.name} (${c.role}) · ${safeHex}`}
                          />
                          <div
                            className="mt-1 text-[9px] font-mono truncate"
                            style={{ color: plateColors.muted }}
                          >
                            {c.role} · {safeHex}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div
                    className="mt-4 pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono"
                    style={{
                      borderColor: isLightPlate
                        ? "rgba(0,0,0,0.1)"
                        : "rgba(255,255,255,0.12)",
                      color: plateColors.muted,
                    }}
                  >
                    <span>
                      Type: {blueprint.tokens.typography.display_font} /{" "}
                      {blueprint.tokens.typography.body_font} /{" "}
                      {blueprint.tokens.typography.mono_font}
                    </span>
                    <span>VectorReel Theme: {blueprint.tokens.motion_sonic.vectorreel_theme}</span>
                  </div>
                </div>

                {/* 3. Voice Guardrails & We Are / Never */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-4 space-y-2.5">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-400">
                      Voice Archetype &amp; We Are
                    </span>
                    <p className="text-xs font-semibold text-white">
                      {blueprint.tokens.voice.archetype}
                    </p>
                    <ul className="space-y-1 text-xs text-zinc-300">
                      {blueprint.tokens.we_are.slice(0, 4).map((w, i) => (
                        <li key={i}>• {w}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-4 space-y-2.5">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-rose-400">
                      We Are Never &amp; Banned Phrases
                    </span>
                    <ul className="space-y-1 text-xs text-zinc-300">
                      {blueprint.tokens.we_are_never.slice(0, 3).map((w, i) => (
                        <li key={i}>× {w}</li>
                      ))}
                    </ul>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {blueprint.tokens.voice.banned_phrases.slice(0, 5).map((bp) => (
                        <span
                          key={bp}
                          className="px-2 py-0.5 rounded bg-rose-500/10 border border-rose-500/20 text-[10px] font-mono text-rose-300 line-through"
                        >
                          {bp}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 4. Planned Strategy & Content Preview */}
                <div className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-5 space-y-4">
                  <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                    <Layers className="w-3.5 h-3.5 text-amber-400" />
                    <span>Planned Pillars &amp; Sample Schedule Angles</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {blueprint.planned_pillars.map((p, i) => (
                      <div
                        key={i}
                        className="rounded-xl bg-black/35 border border-white/[0.07] p-3"
                      >
                        <p className="text-xs font-bold text-white">{p.name}</p>
                        <p className="text-[11px] text-zinc-400 mt-1">{p.thesis}</p>
                      </div>
                    ))}
                  </div>

                  {blueprint.preview_angles.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <span className="text-[10px] font-mono uppercase text-zinc-500">
                        Preview Hooks (Will Enter Schedule Upon Compile)
                      </span>
                      {blueprint.preview_angles.map((a, i) => {
                        const cm = CHANNEL_META[a.channel];
                        return (
                          <div
                            key={i}
                            className="rounded-xl bg-black/35 border border-white/[0.07] p-3"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className="px-2 py-0.5 rounded text-[10px] font-mono font-bold"
                                style={{ backgroundColor: cm.bg, color: cm.color }}
                              >
                                {cm.label}
                              </span>
                              <span className="text-xs font-semibold text-white">
                                {a.title}
                              </span>
                            </div>
                            <p className="text-[11px] text-amber-200/85 italic mt-1">
                              &ldquo;{a.hook}&rdquo;
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {blueprint.tokens.triage_findings.length > 0 && (
                    <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase text-amber-300">
                        <AlertTriangle className="w-3 h-3" /> Proactive Taste Observations
                      </span>
                      {blueprint.tokens.triage_findings.map((tf) => (
                        <p key={tf.id} className="text-[11px] text-zinc-400">
                          • <strong className="text-zinc-200">{tf.kind}:</strong> {tf.finding}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* RIGHT (STICKY): Adjustment Prompt Studio + Explicit Compile Button */}
              <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
                {/* Adjustment Prompt Card */}
                <div className="rounded-2xl bg-[#10131B] border border-white/[0.1] p-5 space-y-4 shadow-2xl">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-bold text-white">
                      <RefreshCw className="w-4 h-4 text-amber-400" />
                      <span>Adjust Before Generating LLM Wiki</span>
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                      Tell Fab16 what feels slightly off — palette, voice, target audience,
                      banned clichés, or channel focus. It will revise the blueprint live until
                      it feels unmistakable.
                    </p>
                  </div>

                  <form onSubmit={(e) => handleRefine(e)} className="space-y-3">
                    <textarea
                      rows={4}
                      value={adjustmentPrompt}
                      onChange={(e) => setAdjustmentPrompt(e.target.value)}
                      placeholder='e.g. "Make the voice warmer and less sarcastic, switch to a warm cream paper palette, and focus our schedule on Reddit + VectorReel."'
                      className="w-full rounded-xl bg-black/50 border border-white/[0.12] p-3 text-xs text-white placeholder:text-zinc-500 leading-relaxed focus:border-amber-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={refining || !adjustmentPrompt.trim()}
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-white hover:bg-amber-300 text-zinc-950 font-bold text-xs transition disabled:opacity-40 cursor-pointer"
                    >
                      {refining ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Refining Blueprint with Gemini 4 Neon...</span>
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" />
                          <span>Apply Adjustment to Blueprint</span>
                        </>
                      )}
                    </button>
                  </form>

                  {/* Quick Steer Chips */}
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-mono uppercase text-zinc-500">
                      Quick Steers
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_ADJUSTMENTS.map((qa) => (
                        <button
                          key={qa}
                          type="button"
                          disabled={refining}
                          onClick={() => handleRefine(undefined, qa)}
                          className="text-left px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] text-[11px] text-zinc-300 hover:text-white transition cursor-pointer disabled:opacity-40"
                        >
                          {qa}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Selectable Active Channels */}
                  <div className="pt-3 border-t border-white/[0.07] space-y-2">
                    <span className="text-[10px] font-mono uppercase text-zinc-500">
                      Channels to Include in Schedule
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_CHANNELS.map((ch) => {
                        const active = blueprint.selected_channels.includes(ch);
                        return (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => toggleBlueprintChannel(ch)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition cursor-pointer ${
                              active
                                ? "bg-amber-400/20 border-amber-400/60 text-amber-200 font-semibold"
                                : "bg-black/35 border-white/[0.07] text-zinc-500 hover:text-zinc-300"
                            }`}
                          >
                            {CHANNEL_META[ch].label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Adjustment History */}
                  {adjustmentHistory.length > 0 && (
                    <div className="pt-3 border-t border-white/[0.07] space-y-1.5">
                      <span className="text-[10px] font-mono uppercase text-zinc-500">
                        Revision History
                      </span>
                      <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                        {adjustmentHistory.map((h) => (
                          <div
                            key={h.rev}
                            className="rounded-lg bg-black/35 border border-white/[0.06] px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="font-mono text-amber-400 mr-1.5">
                              v{h.rev}
                            </span>
                            <span className="text-zinc-300">{h.summary}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Explicit Compilation Gate CTA */}
                <div className="rounded-2xl bg-amber-400/[0.08] border border-amber-400/35 p-5 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <BookOpen className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <h3 className="text-sm font-bold text-white">
                        Ready to lock this Brand Brain?
                      </h3>
                      <p className="text-[11px] text-zinc-300 mt-0.5 leading-relaxed">
                        Clicking below compiles your approved Blueprint v{blueprint.revision}{" "}
                        into an 8-page cross-linked LLM Wiki, 2-week Content Schedule,
                        Knowledge Graph, and live MCP tools.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={refining}
                    onClick={handleCompileBrandBrain}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-sm shadow-[0_0_30px_rgba(245,197,24,0.3)] transition disabled:opacity-45 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Approve &amp; Create Brand Wiki</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
