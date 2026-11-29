"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  Loader2,
  Sparkles,
  Wand2,
  X,
  Globe,
} from "lucide-react";
import {
  ContentChannel,
  IntakeAnalyzeResponse,
  IntakeQuestion,
  analyzeIntakeApi,
  createBrandApi,
} from "../../lib/fab16Api";

interface OnboardingModalProps {
  open: boolean;
  initialInput: string;
  onClose: () => void;
}

export default function OnboardingModal({
  open,
  initialInput,
  onClose,
}: OnboardingModalProps) {
  const router = useRouter();
  const [phase, setPhase] = useState<"analyzing" | "questions" | "launching" | "error">(
    "analyzing"
  );
  const [analysis, setAnalysis] = useState<IntakeAnalyzeResponse | null>(null);
  const [brandName, setBrandName] = useState("");
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !initialInput.trim()) return;
    let cancelled = false;
    setPhase("analyzing");
    setErrorMsg(null);
    setAnswers({});

    analyzeIntakeApi({ input_text: initialInput.trim() })
      .then((res) => {
        if (cancelled) return;
        setAnalysis(res);
        setBrandName(res.inferred_name || "");
        // Pre-select default channels if a channels question exists
        const defaults: Record<string, string | string[]> = {};
        for (const q of res.questions || []) {
          if (q.kind === "channels") {
            defaults[q.id] = ["vectorreel", "ig_carousel", "x_thread", "linkedin", "reddit"];
          }
        }
        setAnswers(defaults);

        if (!res.needs_followup || !res.questions?.length) {
          // Rich URL / brief -> skip follow-ups and launch right into live Brand Brain synthesis!
          launchBuild(res, res.inferred_name, defaults);
        } else {
          setPhase("questions");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : "Could not analyze input");
        setPhase("error");
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialInput]);

  const launchBuild = async (
    intake: IntakeAnalyzeResponse | null,
    chosenName: string,
    chosenAnswers: Record<string, string | string[]>
  ) => {
    setPhase("launching");
    setErrorMsg(null);
    try {
      const chanQ = intake?.questions.find((q) => q.kind === "channels");
      const rawChans = chanQ ? chosenAnswers[chanQ.id] : undefined;
      const validSet = new Set<ContentChannel>([
        "vectorreel",
        "ig_carousel",
        "x_thread",
        "linkedin",
        "reddit",
        "article",
      ]);
      const selectedChannels: ContentChannel[] =
        Array.isArray(rawChans) && rawChans.length > 0
          ? (rawChans.filter((c) => validSet.has(c as ContentChannel)) as ContentChannel[])
          : ["vectorreel", "ig_carousel", "x_thread", "linkedin", "reddit", "article"];

      const created = await createBrandApi({
        name: chosenName.trim() || intake?.inferred_name || undefined,
        input_text: initialInput.trim(),
        url: intake?.detected_url || undefined,
        answers: chosenAnswers,
        selected_channels: selectedChannels,
      });
      onClose();
      router.push(`/brand/${created.id}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to launch Brand Brain");
      setPhase("error");
    }
  };

  if (!open) return null;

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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
      <div className="w-full max-w-2xl rounded-3xl bg-[#10131B] border border-white/[0.12] shadow-[0_40px_120px_rgba(0,0,0,0.85)] overflow-hidden">
        {/* Top bar */}
        <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-amber-400 text-zinc-950 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-white tracking-tight">
                Fab16 Proactive Brand Onboarding
              </h3>
              <p className="text-[11px] font-mono text-zinc-400">
                {phase === "analyzing"
                  ? "Inspecting signals & deciding if taste calibration is needed..."
                  : phase === "launching"
                  ? "Spinning up Identity, LLM Wiki, Strategy & Schedule..."
                  : "Quick taste calibration — only asking what's missing"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 max-h-[75vh] overflow-y-auto space-y-6">
          {phase === "analyzing" && (
            <div className="py-12 flex flex-col items-center text-center gap-3">
              <Loader2 className="w-7 h-7 animate-spin text-amber-400" />
              <p className="text-sm font-medium text-white">
                Reading your brief &amp; scanning domain signals...
              </p>
              <p className="text-xs text-zinc-400 max-w-md">
                If you gave us a rich site or detailed brief, we skip follow-ups and go straight to Taste Triage. Otherwise, we&apos;ll show 2–3 tailored taste choices.
              </p>
            </div>
          )}

          {phase === "launching" && (
            <div className="py-12 flex flex-col items-center text-center gap-3">
              <Loader2 className="w-7 h-7 animate-spin text-amber-400" />
              <p className="text-sm font-medium text-white">
                Launching {brandName || "your"} Brand Brain...
              </p>
              <p className="text-xs text-zinc-400 max-w-md">
                Opening workspace now — you can watch Identity, LLM Wiki, Strategy, Schedule, and Knowledge Graph light up live.
              </p>
            </div>
          )}

          {phase === "error" && (
            <div className="py-8 text-center space-y-4">
              <p className="text-sm text-rose-300">{errorMsg}</p>
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-white/10 text-xs text-zinc-300 hover:bg-white/[0.06] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => launchBuild(analysis, brandName, answers)}
                  className="px-4 py-2 rounded-xl bg-amber-400 text-zinc-950 font-semibold text-xs hover:bg-amber-300 cursor-pointer"
                >
                  Build Brand Anyway
                </button>
              </div>
            </div>
          )}

          {phase === "questions" && analysis && (
            <>
              <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-amber-400">
                    <span>Detected Concept</span>
                    {analysis.detected_url && (
                      <span className="inline-flex items-center gap-1 text-zinc-400">
                        <Globe className="w-3 h-3" /> {analysis.detected_url}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-300 mt-1">{analysis.summary}</p>
                </div>
                <div className="w-48">
                  <label className="block text-[10px] font-mono uppercase text-zinc-500 mb-1">
                    Brand Name
                  </label>
                  <input
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                    placeholder="Company name"
                    className="w-full rounded-xl bg-black/50 border border-white/[0.12] px-3 py-1.5 text-xs font-semibold text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>

              {analysis.questions.map((q, qIdx) => (
                <div key={q.id} className="space-y-2.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-amber-400">
                        0{qIdx + 1}
                      </span>
                      <h4 className="text-sm font-semibold text-white">
                        {q.question}
                      </h4>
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
                                ? "bg-amber-400/12 border-amber-400/70"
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
                                ? "bg-amber-400/12 border-amber-400/70"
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
                                    style={{ backgroundColor: hex }}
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
            </>
          )}
        </div>

        {/* Footer */}
        {phase === "questions" && (
          <div className="px-6 py-4 border-t border-white/[0.07] bg-black/30 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => launchBuild(analysis, brandName, {})}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5 text-amber-400" />
              Skip &amp; Auto-Decide for Me
            </button>
            <button
              type="button"
              onClick={() => launchBuild(analysis, brandName, answers)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold shadow-[0_0_24px_rgba(245,197,24,0.28)] transition cursor-pointer"
            >
              <span>Compile Brand Brain &amp; Schedule</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
