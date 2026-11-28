"use client";

import React, { useState } from "react";
import {
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import {
  ReelProject,
  THEMES,
  ThemeChoice,
  ThemeId,
  ThumbnailAspect,
  generateStandaloneThumbnailApi,
  mediaUrl,
  trackAnalyticsEvent,
  updateReelThumbnailApi,
} from "../lib/api";

interface ThumbnailModalProps {
  reel: ReelProject | null;
  initialMode?: "reel" | "standalone";
  onClose: () => void;
  onReelUpdated?: (updated: ReelProject) => void;
}

const ASPECTS: { id: ThumbnailAspect; label: string }[] = [
  { id: "9:16", label: "9:16 Vertical" },
  { id: "4:5", label: "4:5 Feed" },
  { id: "1:1", label: "1:1 Grid" },
  { id: "16:9", label: "16:9 Wide" },
];

export default function ThumbnailModal({
  reel,
  initialMode = "reel",
  onClose,
  onReelUpdated,
}: ThumbnailModalProps) {
  const [tab, setTab] = useState<"reel" | "standalone">(
    reel ? initialMode : "standalone"
  );
  const [prompt, setPrompt] = useState(
    reel?.thumbnail_prompt || reel?.scenes?.[0]?.espresso_prompt || ""
  );
  const [headline, setHeadline] = useState(
    reel?.thumbnail_headline || reel?.title?.split(" ").slice(0, 4).join(" ") || ""
  );
  const [theme, setTheme] = useState<ThemeChoice>("auto");
  const [aspect, setAspect] = useState<ThumbnailAspect>("9:16");
  const [includeText, setIncludeText] = useState(true);
  const [showSafeZones, setShowSafeZones] = useState(true);

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [standaloneUrl, setStandaloneUrl] = useState<string | null>(null);

  const activePreviewUrl =
    tab === "reel"
      ? mediaUrl(reel?.thumbnail_url)
      : mediaUrl(standaloneUrl);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (generating) return;
    setGenerating(true);
    setError(null);
    try {
      if (tab === "reel" && reel) {
        const updated = await updateReelThumbnailApi(reel.id, {
          prompt: prompt.trim() || null,
          headline: headline.trim() || null,
          theme,
          aspect_ratio: aspect,
          include_text: includeText,
        });
        onReelUpdated?.(updated);
      } else {
        const res = await generateStandaloneThumbnailApi({
          prompt: prompt.trim() || headline.trim() || "Bold viral editorial studio poster",
          headline: headline.trim() || null,
          theme,
          aspect_ratio: aspect,
          include_text: includeText,
        });
        setStandaloneUrl(res.thumbnail_url);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Thumbnail generation failed");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/78 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => {
        if (!generating) onClose();
      }}
    >
      <div
        className="w-full max-w-4xl rounded-3xl bg-[#121620] border border-white/[0.12] shadow-[0_32px_90px_rgba(0,0,0,0.88)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-400/15 border border-amber-400/35 text-amber-400 flex items-center justify-center">
              <ImageIcon className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">
                Thumbnail Studio · Nano Banana 2.1
              </h3>
              <p className="text-[11px] text-zinc-400">
                High-CTR safe-zone covers for TikTok, Reels &amp; Shorts (also exposed via MCP).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {reel && (
              <div className="inline-flex rounded-xl bg-black/40 border border-white/[0.08] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setTab("reel")}
                  className={`px-3 py-1 rounded-lg font-medium transition cursor-pointer ${
                    tab === "reel"
                      ? "bg-amber-400 text-zinc-950 font-semibold"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  This Reel
                </button>
                <button
                  type="button"
                  onClick={() => setTab("standalone")}
                  className={`px-3 py-1 rounded-lg font-medium transition cursor-pointer ${
                    tab === "standalone"
                      ? "bg-amber-400 text-zinc-950 font-semibold"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Standalone
                </button>
              </div>
            )}
            <button
              type="button"
              disabled={generating}
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 flex items-center justify-center cursor-pointer"
              aria-label="Close thumbnail studio"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 p-6">
          {/* Left: Live Preview with Safe-Zone Overlay */}
          <div className="md:col-span-5 flex flex-col items-center gap-3">
            <div className="relative w-full max-w-[270px] aspect-[9/16] rounded-2xl overflow-hidden bg-black/50 border border-white/[0.12] flex items-center justify-center">
              {activePreviewUrl ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activePreviewUrl}
                    alt="Generated thumbnail cover"
                    className="w-full h-full object-cover"
                  />
                  {/* Profile Grid & Platform UI Safe-Zone Guide */}
                  {showSafeZones && aspect === "9:16" && (
                    <div className="pointer-events-none absolute inset-0">
                      {/* Top 12% status bar zone */}
                      <div className="absolute inset-x-0 top-0 h-[12%] bg-rose-500/15 border-b border-dashed border-rose-400/50" />
                      {/* Bottom 24% caption/handle danger zone */}
                      <div className="absolute inset-x-0 bottom-0 h-[24%] bg-rose-500/18 border-t border-dashed border-rose-400/50 flex items-end justify-center pb-1.5">
                        <span className="text-[9px] font-mono text-rose-200 bg-black/60 px-1.5 py-0.5 rounded">
                          Caption / UI zone
                        </span>
                      </div>
                      {/* Center 1:1 / 3:4 Profile Grid Bullseye */}
                      <div className="absolute inset-x-[6%] top-[18%] bottom-[26%] border border-dashed border-amber-300/75 rounded-lg flex items-start justify-end p-1">
                        <span className="text-[9px] font-mono text-amber-200 bg-black/65 px-1.5 py-0.5 rounded">
                          Grid Safe Zone
                        </span>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="px-6 text-center text-zinc-500 space-y-2">
                  {generating || (tab === "reel" && reel?.thumbnail_status === "generating") ? (
                    <>
                      <Loader2 className="w-6 h-6 animate-spin text-amber-400 mx-auto" />
                      <p className="text-xs text-zinc-300">
                        Crafting cover with Nano Banana 2.1...
                      </p>
                    </>
                  ) : (
                    <>
                      <ImageIcon className="w-7 h-7 mx-auto opacity-45" />
                      <p className="text-xs">
                        No thumbnail yet. Describe a cover or leave blank to auto-design.
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              {aspect === "9:16" && activePreviewUrl && (
                <button
                  type="button"
                  onClick={() => setShowSafeZones((v) => !v)}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-[11px] font-medium border transition cursor-pointer ${
                    showSafeZones
                      ? "bg-amber-400/15 text-amber-300 border-amber-400/40"
                      : "bg-white/[0.04] text-zinc-400 border-white/[0.08]"
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  <span>{showSafeZones ? "Hide Safe Zones" : "Show Safe Zones"}</span>
                </button>
              )}

              {activePreviewUrl && (
                <a
                  href={`${activePreviewUrl}${activePreviewUrl.includes("?") ? "&" : "?"}download=1`}
                  download
                  onClick={() =>
                    trackAnalyticsEvent({
                      event_type: "thumbnail_download",
                      reel: tab === "reel" ? reel : null,
                      meta: { mode: tab, aspect },
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-[11px] font-semibold transition"
                >
                  <Download className="w-3 h-3" />
                  <span>Download PNG</span>
                </a>
              )}
            </div>
          </div>

          {/* Right: Prompt & Controls */}
          <form onSubmit={handleGenerate} className="md:col-span-7 space-y-4">
            <div>
              <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                Thumbnail Visual Concept (leave blank for Auto)
              </label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={3}
                disabled={generating}
                placeholder='e.g. "A glowing supersonic Concorde cockpit breaking the sound barrier" — or leave blank to match the reel automatically'
                className="w-full rounded-2xl bg-black/45 border border-white/[0.12] focus:border-amber-400/70 focus:outline-none px-4 py-3 text-sm text-white placeholder:text-zinc-500 resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                    Cover Hook (2–4 words)
                  </label>
                  <button
                    type="button"
                    onClick={() => setIncludeText((v) => !v)}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                      includeText
                        ? "bg-amber-400 text-zinc-950"
                        : "bg-white/10 text-zinc-400"
                    }`}
                  >
                    {includeText ? "Text ON" : "No Text"}
                  </button>
                </div>
                <input
                  type="text"
                  value={headline}
                  disabled={!includeText || generating}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="e.g. 2 SECONDS FLAT"
                  className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3 py-2 text-xs text-white placeholder:text-zinc-500 disabled:opacity-40"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                  Visual Palette
                </label>
                <select
                  value={theme}
                  disabled={generating}
                  onChange={(e) => setTheme(e.target.value as ThemeChoice)}
                  className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3 py-2 text-xs text-zinc-100"
                >
                  <option value="auto" className="bg-zinc-900">
                    ✨ Auto (match reel / topic)
                  </option>
                  {(Object.keys(THEMES) as ThemeId[]).map((tid) => (
                    <option key={tid} value={tid} className="bg-zinc-900">
                      {THEMES[tid].name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                Aspect Ratio
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {ASPECTS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    disabled={generating}
                    onClick={() => setAspect(a.id)}
                    className={`py-2 px-2 rounded-xl text-[11px] font-semibold border transition cursor-pointer ${
                      aspect === a.id
                        ? "bg-amber-400 text-zinc-950 border-amber-400"
                        : "bg-black/30 text-zinc-300 border-white/[0.08] hover:bg-white/[0.06]"
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3 text-[11px] text-zinc-400 leading-relaxed">
              <strong className="text-zinc-200">Pro tip:</strong> You can also write{" "}
              <span className="font-mono text-amber-300">
                &quot;create video of X and use Y for thumbnail&quot;
              </span>{" "}
              directly in the main prompt box, or call{" "}
              <span className="font-mono text-zinc-200">generate_thumbnail</span> via{" "}
              <span className="font-mono text-amber-300">/mcp/vectorreel</span>.
            </div>

            {error && (
              <div className="px-3.5 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-200">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={generating}
                onClick={onClose}
                className="h-9 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-300 transition cursor-pointer"
              >
                Done
              </button>
              <button
                type="submit"
                disabled={generating}
                className="h-9 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Generating Cover...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {activePreviewUrl ? "Regenerate Thumbnail" : "Generate Thumbnail"}
                    </span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
