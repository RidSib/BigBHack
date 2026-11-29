"use client";

import React, { useState } from "react";
import {
  X,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Loader2,
  ExternalLink,
  Wand2,
} from "lucide-react";
import { ReelProject, regenerateSceneApi, reviewReelApi } from "../lib/api";

interface ReviewModalProps {
  open: boolean;
  reel: ReelProject | null;
  onClose: () => void;
  onUpdated: (reel: ReelProject) => void;
}

export default function ReviewModal({
  open,
  reel,
  onClose,
  onUpdated,
}: ReviewModalProps) {
  const [running, setRunning] = useState(false);
  const [fixingIdx, setFixingIdx] = useState<number | null>(null);

  if (!open || !reel) return null;

  const review = reel.review;

  const handleRerun = async () => {
    setRunning(true);
    try {
      const updated = await reviewReelApi(reel.id);
      onUpdated(updated);
    } finally {
      setRunning(false);
    }
  };

  const handleAutoFix = async (
    sceneIndex: number,
    prompt?: string | null,
    narration?: string | null
  ) => {
    setFixingIdx(sceneIndex);
    try {
      const payload: Record<string, string> = {};
      if (prompt) payload.espresso_prompt = prompt;
      if (narration) payload.narration = narration;
      const updated = await regenerateSceneApi(reel.id, sceneIndex, payload);
      onUpdated(updated);
    } finally {
      setFixingIdx(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-3xl bg-[#12151C] border border-white/[0.1] text-zinc-100 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.07]">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-amber-400/15 border border-amber-400/30 text-amber-400 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-white">AI Director Review</h3>
              <p className="text-[11px] text-zinc-400">
                Multimodal visual + continuity check via Gemini 4 Hydrogen
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.07] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          {!review || review.status === "pending" ? (
            <div className="py-8 text-center">
              <p className="text-sm text-zinc-400 mb-4">
                Run a fast visual & continuity check on all scenes.
              </p>
              <button
                type="button"
                onClick={handleRerun}
                disabled={running}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-amber-400 text-zinc-950 text-xs font-semibold hover:bg-amber-300 cursor-pointer"
              >
                {running ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                Run AI Review
              </button>
            </div>
          ) : review.status === "running" || running ? (
            <div className="py-10 flex flex-col items-center gap-3 text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
              <p className="text-xs font-medium">
                Inspecting rendered SVG frames & beat continuity...
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-2xl bg-black/40 border border-white/[0.08] p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      Director Score · {(review.duration_ms / 1000).toFixed(1)}s audit
                    </span>
                    {(review.iterations ?? 1) > 1 && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-400/15 border border-emerald-400/30 text-[10px] font-mono font-semibold text-emerald-300">
                        {review.iterations}-Pass Polish
                        {review.initial_score != null &&
                        review.initial_score !== review.score
                          ? ` · ${review.initial_score.toFixed(1)} → ${review.score.toFixed(1)}`
                          : ""}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-white mt-0.5">
                    {review.verdict}
                  </p>
                </div>
                <div className="shrink-0 w-14 h-14 rounded-2xl bg-amber-400 text-zinc-950 flex flex-col items-center justify-center">
                  <span className="text-lg font-bold leading-none">
                    {review.score.toFixed(1)}
                  </span>
                  <span className="text-[9px] font-mono font-semibold opacity-70">
                    /10
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 text-xs">
                {review.visual_cohesion && (
                  <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-3.5 py-2.5">
                    <span className="font-mono text-[10px] uppercase text-zinc-500 block mb-0.5">
                      Visual Cohesion
                    </span>
                    <p className="text-zinc-300">{review.visual_cohesion}</p>
                  </div>
                )}
                {review.transition_note && (
                  <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-3.5 py-2.5">
                    <span className="font-mono text-[10px] uppercase text-zinc-500 block mb-0.5">
                      Clip Connections
                    </span>
                    <p className="text-zinc-300">{review.transition_note}</p>
                  </div>
                )}
                {review.pacing_note && (
                  <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-3.5 py-2.5">
                    <span className="font-mono text-[10px] uppercase text-zinc-500 block mb-0.5">
                      Audio & Pacing
                    </span>
                    <p className="text-zinc-300">{review.pacing_note}</p>
                  </div>
                )}
              </div>

              {review.issues.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    Findings & Suggestions
                  </span>
                  {review.issues.map((it, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-white/[0.08] p-3 flex items-start justify-between gap-3 bg-black/30"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        {it.auto_applied ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        )}
                        <div className="text-xs min-w-0">
                          <p className="font-medium text-zinc-100">
                            {it.scene_index !== null ? `Scene ${it.scene_index + 1}: ` : ""}
                            {it.issue}
                          </p>
                          {it.suggestion && (
                            <p className="text-zinc-400 mt-0.5">{it.suggestion}</p>
                          )}
                          {it.auto_applied && (
                            <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-emerald-400/10 text-emerald-300 text-[10px] font-medium">
                              Auto-upgraded in Director Polish Pass
                            </span>
                          )}
                        </div>
                      </div>

                      {(it.suggested_espresso_prompt || it.suggested_narration) &&
                        it.scene_index !== null && (
                          <button
                            type="button"
                            disabled={fixingIdx !== null}
                            onClick={() =>
                              handleAutoFix(
                                it.scene_index!,
                                it.suggested_espresso_prompt,
                                it.suggested_narration
                              )
                            }
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-400 text-zinc-950 text-[11px] font-semibold hover:bg-amber-300 cursor-pointer disabled:opacity-40"
                          >
                            {fixingIdx === it.scene_index ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Wand2 className="w-3 h-3" />
                            )}
                            Fix
                          </button>
                        )}
                    </div>
                  ))}
                </div>
              )}

              {reel.sources.length > 0 && (
                <div className="pt-3 border-t border-white/[0.07]">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 block mb-2">
                    Tavily Research Sources
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {reel.sources.map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] text-[11px] text-zinc-300 max-w-[220px] truncate"
                      >
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">{src.title}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={handleRerun}
                  disabled={running}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/[0.1] hover:bg-white/[0.06] text-xs font-medium text-zinc-300 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Re-run Review
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
