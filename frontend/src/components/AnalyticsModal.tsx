"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Clock,
  Database,
  Download,
  Eye,
  Film,
  Loader2,
  Play,
  RefreshCw,
  Share2,
  Sparkles,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import {
  AnalyticsBreakdownRow,
  AnalyticsOverview,
  THEMES,
  ThemeId,
  fetchAnalyticsOverview,
} from "../lib/api";

interface AnalyticsModalProps {
  open: boolean;
  onClose: () => void;
  onSelectReelId?: (reelId: string) => void;
}

const STAGE_LABELS: Record<string, string> = {
  tavily: "Tavily Web Research",
  gemini_storyboard: "Gemini 4 Storyboard",
  espresso_svg: "F13 Espresso SVG",
  gradium_tts: "Gradium Expressive TTS",
  nano_banana_thumb: "Nano Banana 2.1 Cover",
  mp4_export: "1080×1920 MP4 Render",
  vision_review: "Multimodal Vision QA",
  ai_edit: "AI Prompt Edit",
  revoice: "Tone / Voice Switch",
  mcp_call: "MCP Tool Call",
};

const EVENT_COLORS: Record<string, string> = {
  page_view: "text-zinc-300 bg-white/[0.06]",
  reel_play: "text-amber-300 bg-amber-400/15",
  watch_25: "text-sky-300 bg-sky-400/15",
  watch_50: "text-cyan-300 bg-cyan-400/15",
  watch_100: "text-emerald-300 bg-emerald-400/15",
  mp4_download: "text-violet-300 bg-violet-400/15",
  thumbnail_download: "text-fuchsia-300 bg-fuchsia-400/15",
  share_click: "text-emerald-300 bg-emerald-400/15",
  social_publish: "text-emerald-200 bg-emerald-500/20",
  music_swap: "text-amber-200 bg-amber-400/10",
  fullscreen_enter: "text-indigo-300 bg-indigo-400/15",
  ai_edit_applied: "text-amber-300 bg-amber-400/20",
  caption_copy: "text-zinc-300 bg-white/[0.06]",
};

function BreakdownCard({
  title,
  subtitle,
  rows,
  isTheme = false,
}: {
  title: string;
  subtitle: string;
  rows: AnalyticsBreakdownRow[];
  isTheme?: boolean;
}) {
  const maxReels = Math.max(1, ...rows.map((r) => Math.max(r.plays, r.reels)));
  return (
    <div className="rounded-2xl bg-white/[0.025] border border-white/[0.07] p-4">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
            {title}
          </h4>
          <p className="text-[11px] text-zinc-500 mt-0.5">{subtitle}</p>
        </div>
        <Sparkles className="w-3.5 h-3.5 text-amber-400/80" />
      </div>

      {rows.length === 0 ? (
        <p className="text-xs text-zinc-500 py-4 text-center">No data in window yet.</p>
      ) : (
        <div className="space-y-2.5">
          {rows.map((r) => {
            const themeSpec = isTheme ? THEMES[r.key as ThemeId] : undefined;
            const barPct = Math.max(
              10,
              Math.round((Math.max(r.plays, r.reels) / maxReels) * 100)
            );
            return (
              <div key={r.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {themeSpec && (
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-white/20"
                        style={{ backgroundColor: themeSpec.accent }}
                      />
                    )}
                    <span className="font-semibold text-zinc-100 capitalize truncate">
                      {themeSpec ? themeSpec.name : r.key}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-500">
                      {r.reels} {r.reels === 1 ? "reel" : "reels"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums shrink-0">
                    <span className="text-amber-300">{r.plays} plays</span>
                    {r.plays > 0 && (
                      <span className="text-emerald-400">{r.completion_rate_pct}% end</span>
                    )}
                    {r.downloads > 0 && (
                      <span className="text-violet-300">{r.downloads} dl</span>
                    )}
                    {r.avg_review_score > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-zinc-200">
                        {r.avg_review_score.toFixed(1)}/10
                      </span>
                    )}
                  </div>
                </div>
                <div className="h-1.5 rounded-full bg-white/[0.05] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${barPct}%`,
                      backgroundColor: themeSpec?.accent || "#F5C518",
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AnalyticsModal({
  open,
  onClose,
  onSelectReelId,
}: AnalyticsModalProps) {
  const [days, setDays] = useState<number>(30);
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async (windowDays: number) => {
    setLoading(true);
    setErr(null);
    try {
      const res = await fetchAnalyticsOverview(windowDays);
      setData(res);
      if (!res.connected && res.error) setErr(res.error);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to query ClickHouse Cloud");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) load(days);
  }, [open, days, load]);

  if (!open) return null;

  const kpis = data?.kpis;
  const funnelBase = Math.max(1, kpis?.page_views || 0, kpis?.plays || 0);
  const funnelSteps = kpis
    ? [
        { label: "Studio Views", value: kpis.page_views, color: "#94A3B8" },
        { label: "Reel Plays", value: kpis.plays, color: "#F5C518" },
        { label: "25% Watched", value: kpis.watch_25, color: "#38BDF8" },
        { label: "50% Watched", value: kpis.watch_50, color: "#22D3EE" },
        { label: "100% Completed", value: kpis.completions, color: "#34D399" },
        {
          label: "Downloads & Shares",
          value: kpis.mp4_downloads + kpis.thumbnail_downloads + kpis.shares + kpis.social_publishes,
          color: "#A78BFA",
        },
      ]
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl max-h-[88vh] flex flex-col rounded-3xl bg-[#10131A] border border-white/[0.1] shadow-[0_32px_100px_rgba(0,0,0,0.85)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 bg-[#131722]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/35 flex items-center justify-center text-amber-300">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-white">
                  Traction & Creative Intelligence
                </h3>
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono border ${
                    data?.connected
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-400/30"
                      : "bg-zinc-800 text-zinc-400 border-white/10"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      data?.connected ? "bg-emerald-400 animate-pulse" : "bg-zinc-500"
                    }`}
                  />
                  ClickHouse Cloud{data?.engine?.version ? ` v${data.engine.version.split(".").slice(0, 2).join(".")}` : ""}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 mt-0.5 flex items-center gap-1.5 font-mono">
                <Database className="w-3 h-3 text-amber-400/80" />
                <span>
                  {data?.engine?.tables?.join(" · ") || "vr_events · vr_generations · vr_pipeline_spans"}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl bg-black/40 border border-white/[0.08] p-0.5 text-[11px] font-mono">
              {[7, 30, 90].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                    days === d
                      ? "bg-amber-400 text-zinc-950 font-bold"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => load(days)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs text-zinc-200 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] flex items-center justify-center text-zinc-400 hover:text-white transition cursor-pointer"
              aria-label="Close analytics"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {loading && !data ? (
            <div className="py-16 flex flex-col items-center justify-center text-zinc-400 gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
              <p className="text-xs font-mono">Querying ClickHouse Cloud MergeTree tables...</p>
            </div>
          ) : err && !data?.connected ? (
            <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 p-5 text-center">
              <p className="text-sm font-semibold text-rose-200">ClickHouse Cloud unavailable</p>
              <p className="text-xs text-rose-300/80 mt-1 font-mono">{err}</p>
            </div>
          ) : kpis ? (
            <>
              {/* 4 Headline KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4">
                  <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                    <span>REELS CREATED</span>
                    <Film className="w-3.5 h-3.5 text-amber-400" />
                  </div>
                  <p className="mt-2 text-2xl font-bold text-white tabular-nums">
                    {kpis.reels_generated}
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-400">
                    {kpis.thumbnails_generated} covers · {kpis.multi_object_rate_pct}% multi-obj
                  </p>
                </div>

                <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4">
                  <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                    <span>PLAYS & RETENTION</span>
                    <Play className="w-3.5 h-3.5 text-emerald-400" />
                  </div>
                  <p className="mt-2 text-2xl font-bold text-white tabular-nums">
                    {kpis.plays}
                    <span className="ml-2 text-xs font-mono font-semibold text-emerald-400">
                      {kpis.completion_rate_pct}% finish
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-400">
                    {kpis.page_views} views · {kpis.unique_sessions} sessions
                  </p>
                </div>

                <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4">
                  <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                    <span>EXPORTS & SHARES</span>
                    <Download className="w-3.5 h-3.5 text-violet-400" />
                  </div>
                  <p className="mt-2 text-2xl font-bold text-white tabular-nums">
                    {kpis.mp4_downloads + kpis.thumbnail_downloads}
                    <span className="ml-2 text-xs font-mono font-semibold text-violet-300">
                      {kpis.shares + kpis.social_publishes} shared
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-400">
                    {kpis.mp4_downloads} MP4 · {kpis.ai_edits} AI edits · {kpis.music_swaps} swaps
                  </p>
                </div>

                <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4">
                  <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                    <span>VISION QA SCORE</span>
                    <TrendingUp className="w-3.5 h-3.5 text-cyan-400" />
                  </div>
                  <p className="mt-2 text-2xl font-bold text-white tabular-nums">
                    {kpis.avg_review_score > 0 ? `${kpis.avg_review_score.toFixed(1)}/10` : "—"}
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-400">
                    avg clip {kpis.avg_duration_s}s{kpis.avg_generation_s > 0 ? ` · gen ${kpis.avg_generation_s}s` : ""}
                  </p>
                </div>
              </div>

              {/* Traction Funnel */}
              <div className="rounded-2xl bg-white/[0.025] border border-white/[0.07] p-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Eye className="w-3.5 h-3.5 text-amber-400" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                      Real-Time Viewer Traction Funnel
                    </h4>
                  </div>
                  <span className="text-[11px] font-mono text-zinc-400">
                    {kpis.total_events} tracked events ({days}d)
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                  {funnelSteps.map((st) => {
                    const hPct = Math.max(12, Math.min(100, Math.round((st.value / funnelBase) * 100)));
                    return (
                      <div
                        key={st.label}
                        className="rounded-xl bg-black/30 border border-white/[0.06] p-3 flex flex-col justify-between"
                      >
                        <span className="text-[10px] font-mono text-zinc-400 leading-tight">
                          {st.label}
                        </span>
                        <div className="mt-2 flex items-end justify-between gap-2">
                          <span className="text-lg font-bold text-white tabular-nums">
                            {st.value}
                          </span>
                          <div className="w-10 h-1.5 rounded-full bg-white/[0.06] overflow-hidden mb-1.5">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${hPct}%`, backgroundColor: st.color }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* A/B Creative Breakdown by Tone & Visual Theme */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <BreakdownCard
                  title="A/B Performance by Tone / Mood"
                  subtitle="Which voice & pacing hooks viewers longest"
                  rows={data?.by_mood || []}
                />
                <BreakdownCard
                  title="A/B Performance by Visual Theme"
                  subtitle="Engagement & Vision QA score per art direction"
                  rows={data?.by_theme || []}
                  isTheme
                />
              </div>

              <div className="rounded-xl bg-amber-400/[0.07] border border-amber-400/20 px-4 py-2.5 flex items-center gap-2.5 text-xs text-amber-200/90">
                <Zap className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  <strong>Closed-Loop Auto Mode Active:</strong> Top ClickHouse tone/style signals automatically guide Gemini 4&apos;s tie-breaker whenever <code className="px-1 py-0.5 rounded bg-black/30 font-mono text-[11px]">Auto</code> mode creates a new reel.
                </span>
              </div>

              {/* Top Performing Reels + AI Pipeline Latency */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Top Reels */}
                <div className="rounded-2xl bg-white/[0.025] border border-white/[0.07] p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                      Top Performing Reels
                    </h4>
                    <Share2 className="w-3.5 h-3.5 text-zinc-500" />
                  </div>
                  <div className="space-y-2">
                    {(data?.top_reels || []).slice(0, 6).map((r, i) => (
                      <button
                        key={r.reel_id}
                        type="button"
                        onClick={() => {
                          onSelectReelId?.(r.reel_id);
                          onClose();
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl bg-black/25 hover:bg-white/[0.06] border border-white/[0.05] flex items-center justify-between gap-2 transition cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-zinc-100 truncate">
                            <span className="text-zinc-500 font-mono mr-1.5">#{i + 1}</span>
                            {r.title || r.reel_id}
                          </p>
                          <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
                            {r.mood} · {THEMES[r.theme as ThemeId]?.name || r.theme}
                            {r.has_thumbnail ? " · Cover" : ""}
                            {r.multi_object_scenes > 0 ? ` · ${r.multi_object_scenes} multi-obj` : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] font-mono shrink-0">
                          <span className="text-amber-300">{r.plays}▶</span>
                          {r.downloads > 0 && (
                            <span className="text-violet-300">{r.downloads}↓</span>
                          )}
                          {r.review_score > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                              {r.review_score.toFixed(1)}
                            </span>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* AI Pipeline & MCP Latency (ClickHouse quantile(0.95)) */}
                <div className="rounded-2xl bg-white/[0.025] border border-white/[0.07] p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                        AI Pipeline & MCP Observability
                      </h4>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        ClickHouse native <code className="font-mono">quantile(0.95)</code> latency
                      </p>
                    </div>
                    <Clock className="w-3.5 h-3.5 text-cyan-400" />
                  </div>

                  {(data?.pipeline_spans || []).length === 0 ? (
                    <p className="text-xs text-zinc-500 py-6 text-center">
                      Generate a reel, run Vision QA, or invoke an MCP tool to record live stage spans.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[11px] font-mono">
                        <thead>
                          <tr className="text-zinc-500 border-b border-white/[0.06]">
                            <th className="pb-2 font-medium">Stage</th>
                            <th className="pb-2 font-medium text-right">Calls</th>
                            <th className="pb-2 font-medium text-right">OK</th>
                            <th className="pb-2 font-medium text-right">Avg</th>
                            <th className="pb-2 font-medium text-right">P95</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.04]">
                          {(data?.pipeline_spans || []).map((sp) => (
                            <tr key={sp.stage} className="text-zinc-200">
                              <td className="py-2 pr-2 font-sans font-medium text-xs">
                                {STAGE_LABELS[sp.stage] || sp.stage}
                              </td>
                              <td className="py-2 text-right tabular-nums text-zinc-400">
                                {sp.calls}
                              </td>
                              <td className="py-2 text-right tabular-nums text-emerald-400">
                                {sp.success_rate_pct}%
                              </td>
                              <td className="py-2 text-right tabular-nums">
                                {sp.avg_ms >= 1000
                                  ? `${(sp.avg_ms / 1000).toFixed(1)}s`
                                  : `${sp.avg_ms}ms`}
                              </td>
                              <td className="py-2 text-right tabular-nums text-amber-300">
                                {sp.p95_ms >= 1000
                                  ? `${(sp.p95_ms / 1000).toFixed(1)}s`
                                  : `${sp.p95_ms}ms`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Recent Live ClickHouse Events Stream */}
              <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] p-4">
                <div className="flex items-center justify-between mb-2.5">
                  <div className="flex items-center gap-2">
                    <Activity className="w-3.5 h-3.5 text-emerald-400" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                      Live Event Stream (<code className="font-mono text-zinc-400">vr_events</code>)
                    </h4>
                  </div>
                  <span className="text-[10px] font-mono text-zinc-500">
                    MCP tool: get_traction_analytics
                  </span>
                </div>
                {(data?.recent_events || []).length === 0 ? (
                  <p className="text-xs text-zinc-500 py-3 text-center">
                    Play a reel or download an MP4 to see real-time events stream into ClickHouse Cloud.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {(data?.recent_events || []).slice(0, 10).map((ev, idx) => (
                      <div
                        key={`${ev.ts}-${idx}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/35 border border-white/[0.06] text-[11px] font-mono"
                      >
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            EVENT_COLORS[ev.event_type] || "text-zinc-300 bg-white/[0.06]"
                          }`}
                        >
                          {ev.event_type}
                        </span>
                        {ev.reel_id && (
                          <span className="text-zinc-400">{ev.reel_id.slice(0, 8)}</span>
                        )}
                        <span className="text-zinc-600">
                          {ev.ts.slice(11, 19)}Z
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
