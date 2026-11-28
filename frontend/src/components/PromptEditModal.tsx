"use client";

import React, { useState } from "react";
import { Loader2, Sparkles, Wand2, X, Clock } from "lucide-react";
import { ReelProject, aiEditReelApi } from "../lib/api";

interface PromptEditModalProps {
  reel: ReelProject;
  currentTimestampS: number;
  currentSceneIndex: number;
  onClose: () => void;
  onApplied: (updated: ReelProject, summary: string, editedScenes: number[]) => void;
}

function formatTs(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

const SUGGESTIONS = [
  "Replace this scene's visual with a vivid illustrated object instead",
  "Make the narration here punchier and add a bold stat badge",
  "Switch this beat's transition to a dramatic zoom through",
  "Change the whole reel to Midnight Neon theme with synth music",
];

export default function PromptEditModal({
  reel,
  currentTimestampS,
  currentSceneIndex,
  onClose,
  onApplied,
}: PromptEditModalProps) {
  const [prompt, setPrompt] = useState("");
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeScene = reel.scenes[currentSceneIndex] || reel.scenes[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = prompt.trim();
    if (!cleaned || applying) return;
    setApplying(true);
    setError(null);
    try {
      const res = await aiEditReelApi(reel.id, {
        prompt: cleaned,
        current_timestamp_s: Number(currentTimestampS.toFixed(2)),
        current_scene_index: activeScene?.index ?? currentSceneIndex,
      });
      onApplied(res.reel, res.summary, res.edited_scenes || []);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not apply edit");
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => {
        if (!applying) onClose();
      }}
    >
      <div
        className="w-full max-w-xl rounded-3xl bg-[#121620] border border-white/[0.12] shadow-[0_32px_90px_rgba(0,0,0,0.85)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-400/15 border border-amber-400/35 text-amber-400 flex items-center justify-center">
              <Wand2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">AI Prompt Editor</h3>
              <p className="text-[11px] text-zinc-400">
                Describe any change to visuals, captions, pacing, theme, or music.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={applying}
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 flex items-center justify-center cursor-pointer disabled:opacity-40"
            aria-label="Close AI editor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Subtle live playhead badge — exact timestamp is silently passed in background to the LLM */}
          <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-black/35 border border-white/[0.07] text-[11px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="font-mono text-zinc-200">{formatTs(currentTimestampS)}</span>
              {activeScene && (
                <span className="truncate">
                  · Beat 0{currentSceneIndex + 1} ({activeScene.headline})
                </span>
              )}
            </span>
            <span className="text-[10px] font-mono text-zinc-500 shrink-0">
              Auto-synced to playhead
            </span>
          </div>

          <div>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              autoFocus
              disabled={applying}
              placeholder='e.g. "Replace this visual with a dramatic Ottoman siege cannon" or "Make the ending punchier and switch music to Passage of Time"'
              className="w-full rounded-2xl bg-black/45 border border-white/[0.12] focus:border-amber-400/70 focus:outline-none px-4 py-3 text-sm text-white placeholder:text-zinc-500 resize-none"
            />
          </div>

          {/* 1-click example prompts */}
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                disabled={applying}
                onClick={() => setPrompt(s)}
                className="px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-[11px] text-zinc-300 transition cursor-pointer text-left"
              >
                {s}
              </button>
            ))}
          </div>

          {error && (
            <div className="px-3.5 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-200">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={applying}
              onClick={onClose}
              className="h-9 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-300 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={applying || !prompt.trim()}
              className="h-9 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
            >
              {applying ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Applying edit...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Apply AI Edit</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
