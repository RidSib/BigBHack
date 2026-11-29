"use client";

import React, { useCallback, useEffect, useState } from "react";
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
} from "lucide-react";
import {
  BrandBrain,
  SocialAnalyticsReport,
  fetchSocialAnalyticsApi,
  proposeSocialLearningApi,
  syncSocialAnalyticsApi,
} from "../../lib/fab16Api";

interface AnalyticsSectionProps {
  brand: BrandBrain;
  onUpdated: (b: BrandBrain) => void;
  onJumpToWiki: (wikiId: string) => void;
}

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
      {isYt ? <Play className="w-3 h-3 fill-current" /> : <Camera className="w-3 h-3" />}
      {isYt ? "YouTube" : "Instagram"}
    </span>
  );
}

export default function AnalyticsSection({
  brand,
  onUpdated,
  onJumpToWiki,
}: AnalyticsSectionProps) {
  const [platform, setPlatform] = useState<"all" | "youtube" | "instagram">("all");
  const [scope, setScope] = useState<"all" | "brand">("all");
  const [days, setDays] = useState<number>(30);
  const [report, setReport] = useState<SocialAnalyticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [learning, setLearning] = useState(false);
  const [learned, setLearned] = useState(false);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchSocialAnalyticsApi({
        brand_id: scope === "brand" ? brand.id : null,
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
  }, [brand.id, scope, platform, days]);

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
          `Synced ${res.accounts_synced || 0} accounts & ${res.posts_synced || 0} posts to ClickHouse in ${res.duration_ms || 0}ms`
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
    setLearning(true);
    try {
      const res = await proposeSocialLearningApi(brand.id);
      onUpdated(res.brand);
      setLearned(true);
    } finally {
      setLearning(false);
    }
  };

  const kpis = report?.kpis;
  const accounts = report?.accounts || [];
  const posts = report?.posts || [];
  const activity = report?.fab16_activity || [];

  return (
    <div className="space-y-5">
      {/* Compact Header Controls */}
      <div className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center">
            <BarChart3 className="w-4 h-4 text-amber-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-white">
                YouTube &amp; Instagram Analytics
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[10px] font-mono text-emerald-300">
                <Database className="w-2.5 h-2.5" />
                ClickHouse Cloud
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">
              Time-series snapshots via Zernio → ClickHouse MergeTree, joined with {brand.name} DNA
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Platform Filter */}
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

          {/* Scope Toggle */}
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

          {/* Window */}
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
            {syncing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            Sync Now
          </button>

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
        </div>
      </div>

      {syncNotice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-4 py-2 text-xs text-emerald-200 flex items-center justify-between">
          <span>{syncNotice}</span>
          {learned && (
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
        <div className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-12 flex items-center justify-center gap-2 text-xs text-zinc-400">
          <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
          Querying ClickHouse Cloud...
        </div>
      ) : !report?.connected ? (
        <div className="rounded-2xl bg-[#10131B] border border-rose-500/25 p-6 text-xs text-rose-200">
          ClickHouse Cloud unavailable: {report?.error || "Not configured"}
        </div>
      ) : (
        <>
          {/* Connected YouTube & Instagram Channel Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {accounts.length === 0 ? (
              <div className="md:col-span-2 rounded-2xl bg-[#10131B] border border-white/[0.08] p-6 text-center space-y-2">
                <p className="text-sm font-semibold text-white">No channel snapshots in ClickHouse yet</p>
                <p className="text-xs text-zinc-400">
                  Click <strong>Sync Now</strong> to pull your connected YouTube &amp; Instagram channels into ClickHouse.
                </p>
              </div>
            ) : (
              accounts.map((acc) => {
                const isYt = acc.platform === "youtube";
                return (
                  <div
                    key={`${acc.platform}-${acc.account_id}`}
                    className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {acc.profile_picture ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={acc.profile_picture}
                            alt=""
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = "none";
                            }}
                            className="w-9 h-9 rounded-full object-cover ring-1 ring-white/15 shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center shrink-0">
                            {isYt ? <Play className="w-4 h-4 text-rose-400 fill-current" /> : <Camera className="w-4 h-4 text-pink-400" />}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-white truncate">
                              {acc.display_name}
                            </span>
                            <PlatformPill platform={acc.platform} />
                          </div>
                          <div className="text-[11px] font-mono text-zinc-400 truncate">
                            @{acc.username} · {acc.snapshot_count} ClickHouse snapshots
                          </div>
                        </div>
                      </div>
                      {acc.profile_url && (
                        <a
                          href={acc.profile_url}
                          target="_blank"
                          rel="noreferrer"
                          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-zinc-400 hover:text-white transition"
                          title="Open channel"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-xl bg-black/40 border border-white/[0.06] p-2.5">
                        <div className="text-[10px] font-mono uppercase text-zinc-500">
                          {isYt ? "Subscribers" : "Followers"}
                        </div>
                        <div className="text-base font-bold text-white mt-0.5">
                          {fmtNum(acc.followers)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-black/40 border border-white/[0.06] p-2.5">
                        <div className="text-[10px] font-mono uppercase text-zinc-500">
                          30d Views
                        </div>
                        <div className="text-base font-bold text-white mt-0.5">
                          {fmtNum(acc.views_30d)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-black/40 border border-white/[0.06] p-2.5">
                        <div className="text-[10px] font-mono uppercase text-zinc-500">
                          {isYt ? "Watch Min" : "30d Reach"}
                        </div>
                        <div className="text-base font-bold text-white mt-0.5">
                          {isYt ? fmtNum(acc.watch_minutes_30d) : fmtNum(acc.reach_30d)}
                        </div>
                      </div>
                    </div>

                    {acc.data_delay_note && (
                      <p className="text-[10px] text-zinc-500 leading-snug">
                        {acc.data_delay_note}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* 4-Card KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: "Total Views", value: fmtNum(kpis?.total_views), sub: `${fmtNum(kpis?.total_reach)} reach` },
              { label: "Tracked Posts", value: fmtNum(kpis?.tracked_posts), sub: `${fmtNum(kpis?.total_snapshots)} time-series snapshots` },
              {
                label: "Engagement",
                value: `${kpis?.avg_engagement_rate || 0}%`,
                sub: `${fmtNum(kpis?.total_likes)} likes · ${fmtNum(kpis?.total_saves)} saves`,
              },
              {
                label: "ClickHouse Engine",
                value: report.engine?.database || "default",
                sub: `v${(report.engine?.version || "").split(".").slice(0, 2).join(".")} · ${report.engine?.tables.length || 5} tables`,
              },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-4"
              >
                <div className="text-[10px] font-mono uppercase text-zinc-500">{card.label}</div>
                <div className="text-xl font-bold text-white mt-1">{card.value}</div>
                <div className="text-[11px] text-zinc-400 mt-0.5">{card.sub}</div>
              </div>
            ))}
          </div>

          {/* Tracked YouTube & Instagram Posts */}
          <div className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                Tracked Posts ({posts.length})
              </h3>
              <span className="text-[11px] text-zinc-500">
                Snapshots accumulate automatically via Cloud Scheduler or Sync Now
              </span>
            </div>

            {posts.length === 0 ? (
              <div className="rounded-xl bg-black/35 border border-white/[0.06] p-8 text-center text-xs text-zinc-400">
                No {platform === "all" ? "YouTube or Instagram" : platform} posts matched this filter yet.
                {scope === "brand" && " Try switching scope to All Channels or run Sync Now."}
              </div>
            ) : (
              <div className="space-y-2">
                {posts.map((post) => (
                  <div
                    key={`${post.platform}-${post.post_id}`}
                    className="rounded-xl bg-black/40 border border-white/[0.07] hover:border-white/[0.15] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {post.thumbnail_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={post.thumbnail_url}
                          alt={post.title}
                          className="w-16 h-10 rounded-lg object-cover bg-zinc-900 shrink-0 ring-1 ring-white/10"
                        />
                      ) : (
                        <div className="w-16 h-10 rounded-lg bg-zinc-900 flex items-center justify-center shrink-0">
                          {post.platform === "youtube" ? (
                            <Play className="w-4 h-4 text-rose-400 fill-current" />
                          ) : (
                            <Camera className="w-4 h-4 text-pink-400" />
                          )}
                        </div>
                      )}

                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <PlatformPill platform={post.platform} />
                          {post.brand_name && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/30 text-[10px] font-mono text-amber-300">
                              {post.brand_name}
                            </span>
                          )}
                          {post.mood && (
                            <span className="px-2 py-0.5 rounded-full bg-white/[0.06] text-[10px] font-mono text-zinc-400">
                              {post.mood}
                            </span>
                          )}
                          <span className="text-[10px] font-mono text-zinc-500">
                            {(post.published_at || "").slice(0, 10)}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-white truncate">
                          {post.title}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 text-[11px] font-mono text-zinc-300 shrink-0">
                      <span className="inline-flex items-center gap-1" title="Views">
                        <Eye className="w-3.5 h-3.5 text-zinc-500" />
                        {fmtNum(post.views)}
                        {post.views_delta > 0 && (
                          <span className="text-[10px] text-emerald-400">+{fmtNum(post.views_delta)}</span>
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1" title="Likes">
                        <Heart className="w-3.5 h-3.5 text-zinc-500" />
                        {fmtNum(post.likes)}
                      </span>
                      <span className="inline-flex items-center gap-1" title="Comments">
                        <MessageCircle className="w-3.5 h-3.5 text-zinc-500" />
                        {fmtNum(post.comments)}
                      </span>
                      <span className="inline-flex items-center gap-1" title="Saves">
                        <Bookmark className="w-3.5 h-3.5 text-zinc-500" />
                        {fmtNum(post.saves)}
                      </span>
                      {post.post_url && (
                        <a
                          href={post.post_url}
                          target="_blank"
                          rel="noreferrer"
                          className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300 hover:text-white transition"
                          title="Open post"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Fab16 Telemetry Strip */}
          {activity.length > 0 && (
            <div className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
                <Activity className="w-3.5 h-3.5 text-amber-400" />
                Fab16 ClickHouse Telemetry ({days}d)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activity.map((ev) => (
                  <span
                    key={ev.event_type}
                    className="px-2.5 py-1 rounded-lg bg-black/45 border border-white/[0.07] text-[11px] font-mono text-zinc-300"
                  >
                    {ev.event_type}: <strong className="text-white">{ev.total}</strong>
                    {ev.avg_score > 0 && (
                      <span className="text-amber-300 ml-1">({ev.avg_score}/10)</span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
