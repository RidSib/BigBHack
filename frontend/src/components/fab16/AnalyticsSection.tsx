"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Bookmark,
  Camera,
  Check,
  Database,
  ExternalLink,
  Eye,
  Heart,
  Loader2,
  MessageCircle,
  Play,
  RefreshCw,
  Sparkles,
  Terminal,
  TrendingUp,
  Zap,
} from "lucide-react";
import {
  BrandBrain,
  ClickhouseSqlResult,
  SocialAnalyticsReport,
  fetchSocialAnalyticsApi,
  proposeSocialLearningApi,
  runClickhouseSqlApi,
  syncSocialAnalyticsApi,
} from "../../lib/fab16Api";

interface AnalyticsSectionProps {
  brand?: BrandBrain | null;
  onUpdated?: (b: BrandBrain) => void;
  onJumpToWiki?: (wikiId: string) => void;
}

const DONUT_COLORS = ["#F5C518", "#F43F5E", "#38BDF8", "#34D399", "#A78BFA", "#FB923C"];

const SQL_PRESETS = [
  {
    label: "Post Leaderboard",
    sql: "SELECT platform, title, brand_name, views, likes, engagement_rate FROM v_social_post_performance LIMIT 20",
  },
  {
    label: "Channel Overview",
    sql: "SELECT platform, username, followers, views_30d, reach_30d, snapshots FROM v_social_channel_overview",
  },
  {
    label: "Brand Rollup",
    sql: "SELECT brand_name, platform, posts, total_views, total_likes, avg_engagement_rate FROM v_brand_performance_rollup",
  },
  {
    label: "Top VectorReels",
    sql: "SELECT title, theme, mood, review_score, round(total_duration_s, 1) AS duration_s FROM vr_generations FINAL ORDER BY review_score DESC, ts DESC LIMIT 15",
  },
  {
    label: "Pipeline Latency",
    sql: "SELECT stage, count() AS calls, round(avg(duration_ms)/1000, 1) AS avg_s, round(quantile(0.95)(duration_ms)/1000, 1) AS p95_s FROM vr_pipeline_spans GROUP BY stage ORDER BY avg_s DESC",
  },
];

function fmtNum(n: number | undefined): string {
  const v = n || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  return String(v);
}

function PlatformPill({ platform }: { platform: string }) {
  const isYt = platform === "youtube";
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono uppercase font-bold ${
        isYt
          ? "bg-rose-500/15 text-rose-300 border border-rose-500/30"
          : "bg-pink-500/15 text-pink-300 border border-pink-500/30"
      }`}
    >
      {isYt ? <Play className="w-2.5 h-2.5 fill-current" /> : <Camera className="w-2.5 h-2.5" />}
      {isYt ? "YouTube" : "Instagram"}
    </span>
  );
}

export default function AnalyticsSection({
  brand = null,
  onUpdated,
  onJumpToWiki,
}: AnalyticsSectionProps) {
  const [platform, setPlatform] = useState<"all" | "youtube" | "instagram">("all");
  const [scope, setScope] = useState<"all" | "brand">("all");
  const [days, setDays] = useState<number>(30);
  const [dnaDim, setDnaDim] = useState<"mood" | "theme">("mood");

  const [report, setReport] = useState<SocialAnalyticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [learning, setLearning] = useState(false);
  const [learned, setLearned] = useState(false);

  const [hoveredPostId, setHoveredPostId] = useState<string | null>(null);
  const [hoveredBrandIdx, setHoveredBrandIdx] = useState<number | null>(null);

  // Live ClickHouse SQL Runner
  const [sqlOpen, setSqlOpen] = useState(false);
  const [sqlText, setSqlText] = useState(SQL_PRESETS[0].sql);
  const [sqlRunning, setSqlRunning] = useState(false);
  const [sqlResult, setSqlResult] = useState<ClickhouseSqlResult | null>(null);
  const [sqlErr, setSqlErr] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchSocialAnalyticsApi({
        brand_id: brand && scope === "brand" ? brand.id : null,
        platform: platform === "all" ? null : platform,
        days,
      });
      setReport(data);
    } catch (err) {
      setReport({
        connected: false,
        error: err instanceof Error ? err.message : "Failed to query ClickHouse",
      });
    } finally {
      setLoading(false);
    }
  }, [brand, scope, platform, days]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleSync = async () => {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const res = await syncSocialAnalyticsApi();
      if (res.ok) {
        setSyncNotice(
          `Snapshot written to ClickHouse Cloud (${res.accounts_synced || 0} channels, ${res.posts_synced || 0} posts · ${res.duration_ms || 0}ms)`
        );
        await loadReport();
      } else {
        setSyncNotice(res.error || "Sync failed");
      }
    } catch (err) {
      setSyncNotice(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const handlePushToWiki = async () => {
    if (!brand) return;
    setLearning(true);
    try {
      const res = await proposeSocialLearningApi(brand.id);
      onUpdated?.(res.brand);
      setLearned(true);
    } finally {
      setLearning(false);
    }
  };

  const handleRunSql = async (override?: string) => {
    const q = (override ?? sqlText).trim();
    if (!q) return;
    setSqlRunning(true);
    setSqlErr(null);
    try {
      const res = await runClickhouseSqlApi(q);
      setSqlResult(res);
    } catch (err) {
      setSqlErr(err instanceof Error ? err.message : "SQL query failed");
    } finally {
      setSqlRunning(false);
    }
  };

  const kpis = report?.kpis;
  const accounts = report?.accounts || [];
  const posts = useMemo(() => report?.posts || [], [report?.posts]);
  const byBrand = useMemo(() => report?.by_brand || [], [report?.by_brand]);
  const hourlyTrend = useMemo(() => report?.hourly_trend || [], [report?.hourly_trend]);
  const studio = report?.studio;
  const activity = report?.fab16_activity || [];

  const maxPostViews = useMemo(
    () => Math.max(1, ...posts.map((p) => p.views || 0)),
    [posts]
  );

  // Donut segments for Brand View Share
  const donutSegments = useMemo(() => {
    const total = byBrand.reduce((acc, b) => acc + Math.max(0, b.views), 0);
    if (total <= 0) return [];
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    return byBrand.map((b, idx) => {
      const pct = b.views / total;
      const len = pct * circumference;
      const seg = {
        ...b,
        pct: Math.round(pct * 100),
        color: DONUT_COLORS[idx % DONUT_COLORS.length],
        dasharray: `${Math.max(2, len - 3)} ${circumference}`,
        dashoffset: -offset,
      };
      offset += len;
      return seg;
    });
  }, [byBrand]);

  // Funnel stages from ClickHouse vr_events
  const funnelSteps = useMemo(() => {
    if (!studio) return [];
    const k = studio.kpis;
    const base = Math.max(1, k.plays || 1);
    return [
      { label: "Plays", count: k.plays, pct: 100, color: "#38BDF8" },
      { label: "25% Watch", count: k.watch_25, pct: Math.round((k.watch_25 / base) * 100), color: "#818CF8" },
      { label: "50% Watch", count: k.watch_50, pct: Math.round((k.watch_50 / base) * 100), color: "#F5C518" },
      { label: "100% Complete", count: k.completions, pct: Math.round((k.completions / base) * 100), color: "#34D399" },
      { label: "Published", count: k.social_publishes, pct: Math.round((k.social_publishes / base) * 100), color: "#F43F5E" },
    ];
  }, [studio]);

  // DNA Breakdown (Mood or Theme)
  const dnaRows = useMemo(() => {
    if (!studio) return [];
    return dnaDim === "mood" ? studio.by_mood : studio.by_theme;
  }, [studio, dnaDim]);

  const maxDnaPlays = useMemo(
    () => Math.max(1, ...dnaRows.map((r) => r.plays || 0)),
    [dnaRows]
  );

  // Pipeline Latency Waterfall
  const spans = useMemo(
    () => (studio?.pipeline_spans || []).slice(0, 6),
    [studio]
  );
  const maxSpanMs = useMemo(
    () => Math.max(1000, ...spans.map((s) => Math.max(s.p95_ms, s.avg_ms))),
    [spans]
  );

  // Timeline SVG points (falls back to published_at curve if only 1 snapshot bucket exists)
  const timelineSeries = useMemo(() => {
    if (hourlyTrend.length >= 2) {
      return hourlyTrend.map((h) => ({
        label: h.bucket.slice(5, 16),
        views: h.views,
        interactions: h.interactions,
      }));
    }
    // Build cumulative published views timeline across tracked posts
    const sorted = [...posts].sort((a, b) =>
      (a.published_at || "").localeCompare(b.published_at || "")
    );
    let running = 0;
    return sorted.map((p, i) => {
      running += p.views;
      return {
        label: p.title.slice(0, 14) + (p.title.length > 14 ? "…" : ""),
        sub: (p.published_at || "").slice(5, 16) || `#${i + 1}`,
        views: running,
        postViews: p.views,
      };
    });
  }, [hourlyTrend, posts]);

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/35 flex items-center justify-center">
            <BarChart3 className="w-4.5 h-4.5 text-amber-400" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-white">
                ClickHouse Live Analytics Dashboard
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[10px] font-mono text-emerald-300">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                ClickHouse Cloud v{(report?.engine?.version || "26.6").split(".").slice(0, 2).join(".")}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">
              YouTube &amp; Instagram snapshots + VectorReel retention funnel + AI pipeline telemetry · auto-synced every 4h
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-black/50 border border-white/[0.08] p-0.5 text-[11px]">
            {(["all", "youtube", "instagram"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPlatform(p)}
                className={`px-2.5 py-1 rounded-lg font-medium transition cursor-pointer ${
                  platform === p
                    ? "bg-white text-zinc-950 font-bold"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                {p === "all" ? "All" : p === "youtube" ? "YouTube" : "Instagram"}
              </button>
            ))}
          </div>

          {brand && (
            <div className="inline-flex rounded-xl bg-black/50 border border-white/[0.08] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setScope("all")}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  scope === "all"
                    ? "bg-white/15 text-white font-semibold"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                All Channels
              </button>
              <button
                type="button"
                onClick={() => setScope("brand")}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  scope === "brand"
                    ? "bg-white/15 text-white font-semibold"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                {brand.name} Only
              </button>
            </div>
          )}

          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="h-8 rounded-xl bg-black/50 border border-white/[0.1] px-2.5 text-[11px] font-mono text-zinc-200"
          >
            <option value={7} className="bg-zinc-900">7d</option>
            <option value={30} className="bg-zinc-900">30d</option>
            <option value={90} className="bg-zinc-900">90d</option>
          </select>

          <button
            type="button"
            disabled={syncing}
            onClick={handleSync}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold transition cursor-pointer disabled:opacity-50"
          >
            {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Sync Now
          </button>

          {brand && (
            <button
              type="button"
              disabled={learning || learned}
              onClick={handlePushToWiki}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-zinc-100 transition cursor-pointer disabled:opacity-50"
            >
              {learned ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Queued in Wiki
                </>
              ) : learning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  Send Signal → Wiki
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {syncNotice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-4 py-2 text-xs text-emerald-200 flex items-center justify-between">
          <span>{syncNotice}</span>
          {learned && onJumpToWiki && (
            <button
              type="button"
              onClick={() => onJumpToWiki("wiki:channel-playbooks")}
              className="underline font-semibold text-amber-300 cursor-pointer"
            >
              Review in Wiki →
            </button>
          )}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-16 flex items-center justify-center gap-2.5 text-xs text-zinc-400">
          <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
          Querying ClickHouse Cloud tables &amp; views...
        </div>
      ) : !report?.connected ? (
        <div className="rounded-2xl bg-[#10131B] border border-rose-500/25 p-6 text-xs text-rose-200">
          ClickHouse Cloud unavailable: {report?.error || "Not configured"}
        </div>
      ) : (
        <>
          {/* 5-Card Executive KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              {
                label: "Social Views",
                value: fmtNum(kpis?.total_views),
                sub: `${fmtNum(kpis?.tracked_posts)} tracked posts · ${fmtNum(kpis?.total_likes)} likes`,
                accent: "text-amber-400",
              },
              {
                label: "Engagement Rate",
                value: `${kpis?.avg_engagement_rate || 0}%`,
                sub: `${fmtNum(kpis?.total_comments)} comments · ${fmtNum(kpis?.total_saves)} saves`,
                accent: "text-rose-400",
              },
              {
                label: "Studio Completion",
                value: `${studio?.kpis.completion_rate_pct ?? 0}%`,
                sub: `${studio?.kpis.completions ?? 0} of ${studio?.kpis.plays ?? 0} plays finished`,
                accent: "text-emerald-400",
              },
              {
                label: "Reels Generated",
                value: fmtNum(studio?.kpis.reels_generated ?? 0),
                sub: `Avg QA ${studio?.kpis.avg_review_score ?? 0}/10 · ${studio?.kpis.avg_duration_s ?? 0}s`,
                accent: "text-sky-400",
              },
              {
                label: "ClickHouse Rows",
                value: fmtNum(
                  (kpis?.total_snapshots || 0) +
                    (studio?.kpis.total_events || 0) +
                    (studio?.kpis.reels_generated || 0) +
                    spans.reduce((a, b) => a + b.calls, 0)
                ),
                sub: `${report.engine?.database || "default"} · 8 MergeTree tables`,
                accent: "text-violet-400",
              },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-4 relative overflow-hidden"
              >
                <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  {card.label}
                </div>
                <div className={`text-2xl font-bold mt-1 ${card.accent}`}>{card.value}</div>
                <div className="text-[11px] text-zinc-400 mt-1 truncate">{card.sub}</div>
              </div>
            ))}
          </div>

          {/* CHART ROW 1: Views Race Bar Graph + Brand Share Donut & Connected Channels */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Views by Video Interactive Bar Graph */}
            <div className="xl:col-span-7 rounded-2xl bg-[#10131B] border border-white/[0.08] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
                    <TrendingUp className="w-3.5 h-3.5 text-amber-400" />
                    Views by Video / Post
                  </h3>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    ClickHouse `v_social_post_performance` · sorted by views
                  </p>
                </div>
                <span className="text-[11px] font-mono text-zinc-400">
                  Total: <strong className="text-white">{fmtNum(kpis?.total_views)}</strong>
                </span>
              </div>

              {posts.length === 0 ? (
                <div className="rounded-xl bg-black/35 border border-white/[0.06] p-10 text-center text-xs text-zinc-400">
                  No posts synced for this filter yet. Click <strong>Sync Now</strong> to snapshot YouTube &amp; Instagram.
                </div>
              ) : (
                <div className="space-y-3">
                  {posts.slice(0, 8).map((post) => {
                    const widthPct = Math.max(4, Math.round((post.views / maxPostViews) * 100));
                    const sharePct =
                      (kpis?.total_views || 0) > 0
                        ? Math.round((post.views / (kpis?.total_views || 1)) * 100)
                        : 0;
                    const isHovered = hoveredPostId === post.post_id;
                    const barGradient =
                      post.platform === "youtube"
                        ? "from-rose-500 via-amber-400 to-amber-300"
                        : "from-pink-500 via-fuchsia-400 to-purple-400";

                    return (
                      <div
                        key={`${post.platform}-${post.post_id}`}
                        onMouseEnter={() => setHoveredPostId(post.post_id)}
                        onMouseLeave={() => setHoveredPostId(null)}
                        className={`rounded-xl p-2.5 border transition ${
                          isHovered
                            ? "bg-white/[0.04] border-white/[0.16]"
                            : "bg-black/30 border-white/[0.06]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 mb-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {post.thumbnail_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={post.thumbnail_url}
                                alt=""
                                className="w-11 h-7 rounded-md object-cover shrink-0 ring-1 ring-white/10"
                              />
                            ) : (
                              <div className="w-11 h-7 rounded-md bg-zinc-900 flex items-center justify-center shrink-0">
                                <Play className="w-3 h-3 text-rose-400" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate">
                                {post.title}
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                <PlatformPill platform={post.platform} />
                                {post.brand_name && (
                                  <span className="px-1.5 py-0.2 rounded-md bg-amber-400/15 text-[10px] font-mono text-amber-300">
                                    {post.brand_name}
                                  </span>
                                )}
                                {post.mood && (
                                  <span className="text-[10px] font-mono text-zinc-500">
                                    {post.mood}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0 font-mono">
                            <div className="text-right">
                              <div className="text-sm font-bold text-white">
                                {fmtNum(post.views)}{" "}
                                <span className="text-[10px] font-normal text-zinc-500">
                                  ({sharePct}%)
                                </span>
                              </div>
                              <div className="text-[10px] text-zinc-400 flex items-center justify-end gap-2">
                                <span className="inline-flex items-center gap-0.5">
                                  <Heart className="w-2.5 h-2.5 text-rose-400" />
                                  {post.likes}
                                </span>
                                <span className="inline-flex items-center gap-0.5">
                                  <MessageCircle className="w-2.5 h-2.5 text-sky-400" />
                                  {post.comments}
                                </span>
                                <span className="inline-flex items-center gap-0.5">
                                  <Bookmark className="w-2.5 h-2.5 text-amber-400" />
                                  {post.saves}
                                </span>
                              </div>
                            </div>
                            {post.post_url && (
                              <a
                                href={post.post_url}
                                target="_blank"
                                rel="noreferrer"
                                className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300 hover:text-white transition"
                                title="Watch on platform"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        </div>

                        {/* Animated Proportional Bar */}
                        <div className="h-2.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                          <div
                            className={`h-full rounded-full bg-gradient-to-r ${barGradient} transition-all duration-500`}
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Column: Brand Attribution Donut Graph + Connected Channels */}
            <div className="xl:col-span-5 space-y-5">
              {/* Brand Attribution SVG Donut Chart */}
              <div className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-5 space-y-4">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                    View Share by Brand Attribution
                  </h3>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    ClickHouse `v_brand_performance_rollup`
                  </p>
                </div>

                {donutSegments.length === 0 ? (
                  <div className="py-8 text-center text-xs text-zinc-500">
                    Waiting for post views to populate attribution share.
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row items-center gap-5">
                    <div className="relative w-36 h-36 shrink-0">
                      <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
                        <circle
                          cx="70"
                          cy="70"
                          r="56"
                          fill="none"
                          stroke="rgba(255,255,255,0.06)"
                          strokeWidth="16"
                        />
                        {donutSegments.map((seg, i) => (
                          <circle
                            key={seg.brand_label}
                            cx="70"
                            cy="70"
                            r="56"
                            fill="none"
                            stroke={seg.color}
                            strokeWidth={hoveredBrandIdx === i ? "20" : "16"}
                            strokeDasharray={seg.dasharray}
                            strokeDashoffset={seg.dashoffset}
                            strokeLinecap="round"
                            className="transition-all duration-300 cursor-pointer"
                            onMouseEnter={() => setHoveredBrandIdx(i)}
                            onMouseLeave={() => setHoveredBrandIdx(null)}
                          />
                        ))}
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                        <span className="text-lg font-bold text-white">
                          {hoveredBrandIdx !== null
                            ? `${donutSegments[hoveredBrandIdx].pct}%`
                            : fmtNum(kpis?.total_views)}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-400">
                          {hoveredBrandIdx !== null
                            ? donutSegments[hoveredBrandIdx].brand_label.slice(0, 14)
                            : "views"}
                        </span>
                      </div>
                    </div>

                    <div className="flex-1 w-full space-y-2">
                      {donutSegments.map((seg, i) => (
                        <div
                          key={seg.brand_label}
                          onMouseEnter={() => setHoveredBrandIdx(i)}
                          onMouseLeave={() => setHoveredBrandIdx(null)}
                          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition cursor-pointer ${
                            hoveredBrandIdx === i
                              ? "bg-white/[0.06] border-white/[0.18]"
                              : "bg-black/35 border-white/[0.06]"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: seg.color }}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate">
                                {seg.brand_label}
                              </div>
                              <div className="text-[10px] font-mono text-zinc-500">
                                {seg.posts} posts · {seg.avg_engagement_rate}% ER
                              </div>
                            </div>
                          </div>
                          <div className="text-right font-mono shrink-0">
                            <div className="text-xs font-bold text-white">{fmtNum(seg.views)}</div>
                            <div className="text-[10px] text-zinc-400">{seg.pct}%</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Compact Connected Channels */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {accounts.map((acc) => {
                  const isYt = acc.platform === "youtube";
                  return (
                    <div
                      key={`${acc.platform}-${acc.account_id}`}
                      className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {acc.profile_picture && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={acc.profile_picture}
                              alt=""
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = "none";
                              }}
                              className="w-8 h-8 rounded-full object-cover ring-1 ring-white/15 shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              {acc.display_name}
                            </div>
                            <div className="text-[10px] font-mono text-zinc-400 truncate">
                              @{acc.username}
                            </div>
                          </div>
                        </div>
                        <PlatformPill platform={acc.platform} />
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-center">
                        <div className="rounded-lg bg-black/40 p-2">
                          <div className="text-[9px] font-mono uppercase text-zinc-500">
                            {isYt ? "Subs" : "Followers"}
                          </div>
                          <div className="text-sm font-bold text-white">{fmtNum(acc.followers)}</div>
                        </div>
                        <div className="rounded-lg bg-black/40 p-2">
                          <div className="text-[9px] font-mono uppercase text-zinc-500">30d Views</div>
                          <div className="text-sm font-bold text-amber-300">
                            {fmtNum(acc.views_30d)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* CHART ROW 2: Audience Watch Retention Funnel + Creative DNA Performance (Mood/Theme) */}
          {studio && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Watch Retention Funnel */}
              <div className="xl:col-span-5 rounded-2xl bg-[#10131B] border border-white/[0.08] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
                      <Eye className="w-3.5 h-3.5 text-emerald-400" />
                      Video Watch Retention Funnel
                    </h3>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      Live ClickHouse `vr_events` ({studio.kpis.total_events} events · {studio.kpis.unique_sessions} sessions)
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono font-bold text-emerald-300">
                    {studio.kpis.completion_rate_pct}% complete
                  </span>
                </div>

                <div className="space-y-3 pt-1">
                  {funnelSteps.map((st, idx) => (
                    <div key={st.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-zinc-200 flex items-center gap-2">
                          <span className="text-[10px] font-mono text-zinc-500">0{idx + 1}</span>
                          {st.label}
                        </span>
                        <span className="font-mono text-white font-bold">
                          {st.count}{" "}
                          <span className="text-[10px] font-normal text-zinc-400">
                            ({st.pct}%)
                          </span>
                        </span>
                      </div>
                      <div className="h-6 w-full rounded-lg bg-black/45 border border-white/[0.05] p-0.5 flex items-center">
                        <div
                          className="h-full rounded-md transition-all duration-500 flex items-center justify-end pr-2"
                          style={{
                            width: `${Math.max(8, st.pct)}%`,
                            background: `linear-gradient(90deg, ${st.color}44, ${st.color})`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Creative DNA Performance (Mood vs Visual Theme) */}
              <div className="xl:col-span-7 rounded-2xl bg-[#10131B] border border-white/[0.08] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                      Creative DNA Performance (Plays vs Completion %)
                    </h3>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      Joined `vr_generations × vr_events` — closed-loop winners feed Auto Director
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl bg-black/50 border border-white/[0.08] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setDnaDim("mood")}
                      className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                        dnaDim === "mood"
                          ? "bg-amber-400 text-zinc-950 font-bold"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      By Mood
                    </button>
                    <button
                      type="button"
                      onClick={() => setDnaDim("theme")}
                      className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                        dnaDim === "theme"
                          ? "bg-amber-400 text-zinc-950 font-bold"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      By Theme
                    </button>
                  </div>
                </div>

                {/* Vertical Grouped Bar Chart */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3 pt-2">
                  {dnaRows.map((row) => {
                    const playH = Math.max(8, Math.round((row.plays / maxDnaPlays) * 100));
                    const compH = Math.max(6, Math.round(row.completion_rate_pct));
                    return (
                      <div
                        key={row.key}
                        className="rounded-xl bg-black/40 border border-white/[0.07] p-3 flex flex-col justify-between gap-2"
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-zinc-400">{row.reels} reels</span>
                          <span className="text-amber-300">QA {row.avg_review_score}</span>
                        </div>

                        <div className="h-28 flex items-end justify-center gap-2.5 pt-2">
                          <div className="flex flex-col items-center gap-1 h-full justify-end w-7">
                            <span className="text-[10px] font-mono text-sky-300">{row.plays}</span>
                            <div
                              className="w-full rounded-t-md bg-gradient-to-t from-sky-600/70 to-sky-400 transition-all duration-500"
                              style={{ height: `${playH}%` }}
                              title={`${row.plays} plays`}
                            />
                          </div>
                          <div className="flex flex-col items-center gap-1 h-full justify-end w-7">
                            <span className="text-[10px] font-mono text-emerald-300">
                              {Math.round(row.completion_rate_pct)}%
                            </span>
                            <div
                              className="w-full rounded-t-md bg-gradient-to-t from-emerald-600/70 to-emerald-400 transition-all duration-500"
                              style={{ height: `${compH}%` }}
                              title={`${row.completion_rate_pct}% completion`}
                            />
                          </div>
                        </div>

                        <div className="text-center border-t border-white/[0.06] pt-2">
                          <div className="text-xs font-bold text-white capitalize truncate">
                            {row.key}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center gap-4 text-[10px] font-mono text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-sky-400" />
                    Plays
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" />
                    Watch Completion %
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* CHART ROW 3: Cumulative Views Curve + AI Pipeline Latency Waterfall */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* SVG Area Curve */}
            <div className="xl:col-span-6 rounded-2xl bg-[#10131B] border border-white/[0.08] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
                    <Activity className="w-3.5 h-3.5 text-rose-400" />
                    Cumulative Social Views Trajectory
                  </h3>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    {hourlyTrend.length >= 2
                      ? "Hourly ClickHouse snapshot velocity (`v_social_views_timeseries`)"
                      : "Cumulative YouTube views across published releases (hourly velocity unlocks after next 4h cron tick)"}
                  </p>
                </div>
                <span className="text-[10px] font-mono text-amber-300">
                  {fmtNum(kpis?.total_views)} total
                </span>
              </div>

              {timelineSeries.length > 0 ? (
                <div className="pt-1">
                  {(() => {
                    const W = 540;
                    const H = 175;
                    const padX = 28;
                    const padY = 22;
                    const maxV = Math.max(1, ...timelineSeries.map((d) => d.views));
                    const pts = timelineSeries.map((d, i) => {
                      const x =
                        timelineSeries.length === 1
                          ? W / 2
                          : padX + (i / (timelineSeries.length - 1)) * (W - padX * 2);
                      const y = H - padY - (d.views / maxV) * (H - padY * 2);
                      return { ...d, x, y };
                    });
                    const lineD = pts
                      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                      .join(" ");
                    const areaD = `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${(H - padY).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(H - padY).toFixed(1)} Z`;

                    return (
                      <svg viewBox={`0 0 ${W} ${H + 22}`} className="w-full h-48 overflow-visible">
                        <defs>
                          <linearGradient id="viewsAreaGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#F5C518" stopOpacity="0.42" />
                            <stop offset="100%" stopColor="#F5C518" stopOpacity="0.0" />
                          </linearGradient>
                        </defs>
                        {[0.25, 0.5, 0.75, 1].map((frac) => {
                          const gy = H - padY - frac * (H - padY * 2);
                          return (
                            <g key={frac}>
                              <line
                                x1={padX}
                                y1={gy}
                                x2={W - padX}
                                y2={gy}
                                stroke="rgba(255,255,255,0.06)"
                                strokeDasharray="3 4"
                              />
                              <text
                                x={padX - 6}
                                y={gy + 3}
                                textAnchor="end"
                                className="fill-zinc-500 text-[9px] font-mono"
                              >
                                {fmtNum(Math.round(maxV * frac))}
                              </text>
                            </g>
                          );
                        })}
                        <path d={areaD} fill="url(#viewsAreaGrad)" />
                        <path
                          d={lineD}
                          fill="none"
                          stroke="#F5C518"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {pts.map((p, idx) => (
                          <g key={idx}>
                            <circle
                              cx={p.x}
                              cy={p.y}
                              r="4.5"
                              fill="#0B0E14"
                              stroke="#F5C518"
                              strokeWidth="2.5"
                            />
                            <text
                              x={p.x}
                              y={p.y - 10}
                              textAnchor="middle"
                              className="fill-white text-[10px] font-mono font-bold"
                            >
                              {fmtNum(p.views)}
                            </text>
                            <text
                              x={p.x}
                              y={H + 8}
                              textAnchor="middle"
                              className="fill-zinc-400 text-[9px] font-mono"
                            >
                              {p.label}
                            </text>
                          </g>
                        ))}
                      </svg>
                    );
                  })()}
                </div>
              ) : (
                <div className="py-12 text-center text-xs text-zinc-500">
                  Run Sync Now to record your first time-series snapshot.
                </div>
              )}
            </div>

            {/* AI Pipeline Latency Waterfall */}
            <div className="xl:col-span-6 rounded-2xl bg-[#10131B] border border-white/[0.08] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
                    <Zap className="w-3.5 h-3.5 text-sky-400" />
                    AI Pipeline Latency Waterfall (Avg vs P95)
                  </h3>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    ClickHouse `vr_pipeline_spans` ({spans.reduce((a, b) => a + b.calls, 0)} measured calls)
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[10px] font-mono text-zinc-400">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-sm bg-amber-400" /> Avg
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-sm bg-sky-500/45" /> P95
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                {spans.map((sp) => {
                  const avgW = Math.max(3, Math.round((sp.avg_ms / maxSpanMs) * 100));
                  const p95W = Math.max(avgW, Math.round((sp.p95_ms / maxSpanMs) * 100));
                  return (
                    <div key={sp.stage} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <div className="flex items-center gap-2">
                          <span className="text-zinc-200 font-semibold">{sp.stage}</span>
                          <span className="text-[10px] text-zinc-500">{sp.calls}×</span>
                          <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-[9px] text-emerald-300">
                            {sp.success_rate_pct}% ok
                          </span>
                        </div>
                        <span className="text-zinc-300">
                          <strong className="text-amber-300">{(sp.avg_ms / 1000).toFixed(1)}s</strong>{" "}
                          <span className="text-zinc-500">/ p95 {(sp.p95_ms / 1000).toFixed(1)}s</span>
                        </span>
                      </div>
                      <div className="h-3 w-full rounded-full bg-black/50 border border-white/[0.05] relative overflow-hidden">
                        <div
                          className="absolute inset-y-0 left-0 rounded-full bg-sky-500/35"
                          style={{ width: `${p95W}%` }}
                        />
                        <div
                          className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-amber-500 to-amber-300"
                          style={{ width: `${avgW}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Live ClickHouse Read-Only SQL Explorer */}
          <div className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = !sqlOpen;
                  setSqlOpen(next);
                  if (next && !sqlResult) {
                    handleRunSql(sqlText);
                  }
                }}
                className="inline-flex items-center gap-2 text-xs font-bold text-white hover:text-amber-300 transition cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5 text-amber-400" />
                Live ClickHouse SQL Explorer
                <span className="text-[10px] font-mono text-zinc-500 font-normal">
                  ({sqlOpen ? "hide" : "run custom SELECT against ClickHouse Cloud"})
                </span>
              </button>

              {activity.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {activity.map((ev) => (
                    <span
                      key={ev.event_type}
                      className="px-2 py-0.5 rounded-lg bg-black/45 border border-white/[0.07] text-[10px] font-mono text-zinc-400"
                    >
                      {ev.event_type}: <strong className="text-white">{ev.total}</strong>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {sqlOpen && (
              <div className="space-y-3 pt-2 border-t border-white/[0.07]">
                <div className="flex flex-wrap gap-1.5">
                  {SQL_PRESETS.map((pr) => (
                    <button
                      key={pr.label}
                      type="button"
                      onClick={() => {
                        setSqlText(pr.sql);
                        handleRunSql(pr.sql);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-mono text-zinc-200 cursor-pointer"
                    >
                      {pr.label}
                    </button>
                  ))}
                </div>

                <div className="flex gap-2">
                  <textarea
                    rows={2}
                    value={sqlText}
                    onChange={(e) => setSqlText(e.target.value)}
                    className="flex-1 rounded-xl bg-black/55 border border-white/[0.1] p-2.5 text-xs font-mono text-emerald-300 focus:border-amber-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={sqlRunning}
                    onClick={() => handleRunSql()}
                    className="px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {sqlRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : "Run SQL"}
                  </button>
                </div>

                {sqlErr && (
                  <div className="text-xs text-rose-300 font-mono bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
                    {sqlErr}
                  </div>
                )}

                {sqlResult && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-mono text-zinc-400 flex items-center gap-3">
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <Database className="w-3 h-3" /> {sqlResult.row_count} rows
                      </span>
                      <span>{sqlResult.elapsed_ms} ms</span>
                    </div>
                    <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-black/45">
                      <table className="w-full text-left text-[11px] font-mono">
                        <thead>
                          <tr className="border-b border-white/[0.08] text-zinc-400">
                            {sqlResult.columns.map((c) => (
                              <th key={c} className="px-3 py-2 font-semibold">
                                {c}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {sqlResult.rows.map((r, i) => (
                            <tr
                              key={i}
                              className="border-b border-white/[0.04] hover:bg-white/[0.03] text-zinc-200"
                            >
                              {sqlResult.columns.map((c) => (
                                <td key={c} className="px-3 py-1.5 max-w-xs truncate">
                                  {String(r[c] ?? "")}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
