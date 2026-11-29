"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Film,
  Globe,
  Images,
  Loader2,
  Radar,
  RefreshCw,
  Search,
  Sparkles,
  Target,
} from "lucide-react";
import {
  BrandBrain,
  refreshBrandCompetitorsApi,
} from "../../lib/fab16Api";

interface CompetitorsSectionProps {
  brand: BrandBrain;
  onUpdated: (b: BrandBrain) => void;
  onJumpToWiki: (wikiId: string) => void;
  onJumpToCarousels?: () => void;
}

const PLATFORM_STYLE: Record<string, { dot: string; text: string; bg: string }> = {
  instagram: { dot: "#E1306C", text: "text-pink-300", bg: "bg-pink-500/12 border-pink-400/25" },
  tiktok: { dot: "#FF0050", text: "text-rose-300", bg: "bg-rose-500/12 border-rose-400/25" },
  youtube: { dot: "#FF0000", text: "text-red-300", bg: "bg-red-500/12 border-red-400/25" },
  reddit: { dot: "#FF4500", text: "text-orange-300", bg: "bg-orange-500/12 border-orange-400/25" },
  x: { dot: "#E4E4E7", text: "text-zinc-200", bg: "bg-white/[0.06] border-white/15" },
  twitter: { dot: "#E4E4E7", text: "text-zinc-200", bg: "bg-white/[0.06] border-white/15" },
  linkedin: { dot: "#0A66C2", text: "text-sky-300", bg: "bg-sky-500/12 border-sky-400/25" },
  blog: { dot: "#34D399", text: "text-emerald-300", bg: "bg-emerald-500/12 border-emerald-400/25" },
};

const COMP_ACCENTS = ["#38BDF8", "#A78BFA", "#F472B6", "#34D399", "#FBBF24", "#FB7185"];

function cleanDomain(url?: string | null): string {
  if (!url) return "";
  return url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0];
}

function firstSentence(text: string, maxLen = 150): { short: string; hasMore: boolean } {
  const clean = (text || "").trim();
  if (!clean) return { short: "", hasMore: false };
  const match = /^(.+?[.!?])(\s+|$)/.exec(clean);
  if (match && match[1].length >= 20 && match[1].length < clean.length - 8) {
    return { short: match[1], hasMore: true };
  }
  if (clean.length > maxLen) {
    return { short: clean.slice(0, maxLen - 3).trimEnd() + "…", hasMore: true };
  }
  return { short: clean, hasMore: false };
}

function dedupeConcise(items: (string | undefined | null)[], limit = 4): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const clean = (raw || "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase().slice(0, 46);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= limit) break;
  }
  return out;
}

export default function CompetitorsSection({
  brand,
  onUpdated,
  onJumpToWiki,
  onJumpToCarousels,
}: CompetitorsSectionProps) {
  const [selectedCompId, setSelectedCompId] = useState<string>(
    brand.competitors[0]?.id || ""
  );
  const [focusQuery, setFocusQuery] = useState("");
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Calm progressive disclosures
  const [expandPositioning, setExpandPositioning] = useState(false);
  const [expandedPosts, setExpandedPosts] = useState<Record<string, boolean>>({});
  const [showStrengths, setShowStrengths] = useState(false);
  const [footerDrawer, setFooterDrawer] = useState<"none" | "sources" | "whitespace">("none");

  useEffect(() => {
    if (
      brand.competitors.length > 0 &&
      !brand.competitors.some((c) => c.id === selectedCompId)
    ) {
      setSelectedCompId(brand.competitors[0].id);
    }
    setExpandPositioning(false);
    setExpandedPosts({});
    setShowStrengths(false);
  }, [brand.id, brand.competitors, selectedCompId]);

  const activeComp = useMemo(
    () =>
      brand.competitors.find((c) => c.id === selectedCompId) ||
      brand.competitors[0] ||
      null,
    [brand.competitors, selectedCompId]
  );

  const totalPopularPosts = useMemo(
    () =>
      brand.competitors.reduce(
        (sum, c) => sum + (c.popular_posts?.length || 0),
        0
      ),
    [brand.competitors]
  );

  const hasDeepScan = brand.competitors.length > 0 && totalPopularPosts > 0;

  const compSources = useMemo(
    () => brand.sources.filter((s) => s.kind === "research" && s.url),
    [brand.sources]
  );

  const handleRunScan = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (scanning) return;
    setScanning(true);
    setError(null);
    try {
      const updated = await refreshBrandCompetitorsApi(
        brand.id,
        focusQuery.trim() || undefined
      );
      onUpdated(updated);
      if (updated.competitors[0]) {
        setSelectedCompId(updated.competitors[0].id);
      }
      setFocusQuery("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Competitor analysis failed"
      );
    } finally {
      setScanning(false);
    }
  };

  const togglePostDetail = (key: string) => {
    setExpandedPosts((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-5">
      {/* Slim Flush Command Header (Inspired by Nano Banana 2.1 Linear/Vercel Mockup) */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-bold tracking-tight text-white">
            Competitor Intelligence
          </h2>
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#11151E] border border-white/[0.09] text-xs font-mono text-zinc-300">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
            <span>
              {brand.competitors.length} rival{brand.competitors.length === 1 ? "" : "s"}
              {compSources.length > 0 ? ` · ${compSources.length} sources` : ""}
              {totalPopularPosts > 0 ? ` · ${totalPopularPosts} posts` : ""}
            </span>
          </span>
        </div>

        <form onSubmit={handleRunScan} className="flex items-center gap-2">
          <div className="flex items-center gap-2 h-9 px-3 rounded-xl bg-[#0E1118] border border-white/[0.09] focus-within:border-white/25 transition w-56 sm:w-64">
            <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <input
              type="text"
              value={focusQuery}
              onChange={(e) => setFocusQuery(e.target.value)}
              disabled={scanning}
              placeholder="Focus rival or niche..."
              className="bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none w-full"
            />
          </div>
          <button
            type="submit"
            disabled={scanning}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#E8C86A] hover:bg-amber-300 text-zinc-950 font-bold text-xs transition cursor-pointer disabled:opacity-50 shrink-0"
          >
            {scanning ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Scanning...</span>
              </>
            ) : (
              <>
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{hasDeepScan ? "Rescan" : "Scan Rivals"}</span>
              </>
            )}
          </button>
        </form>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/12 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Sleek Segmented Competitor Switcher Rail */}
      {brand.competitors.length > 0 && activeComp && (
        <div
          role="tablist"
          aria-label="Competitors"
          className="rounded-2xl bg-[#0C0F16] border border-white/[0.08] p-1.5 flex items-center gap-1.5 overflow-x-auto"
        >
          {brand.competitors.map((c, idx) => {
            const isActive = c.id === activeComp.id;
            const dotColor = COMP_ACCENTS[idx % COMP_ACCENTS.length];
            const initial = (c.name || "?").trim().charAt(0).toUpperCase();
            return (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setSelectedCompId(c.id)}
                className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border transition cursor-pointer ${
                  isActive
                    ? "bg-[#181D29] text-white border-white/[0.16] shadow-[0_2px_12px_rgba(0,0,0,0.45)] font-semibold"
                    : "bg-transparent text-zinc-400 border-transparent hover:text-zinc-200 hover:bg-white/[0.04]"
                }`}
              >
                <span
                  className="w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0"
                  style={{
                    backgroundColor: isActive ? `${dotColor}24` : "rgba(255,255,255,0.05)",
                    color: isActive ? dotColor : "#71717A",
                    border: `1px solid ${isActive ? `${dotColor}55` : "rgba(255,255,255,0.08)"}`,
                  }}
                >
                  {initial}
                </span>
                <span>{c.name}</span>
                {isActive && (
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: dotColor }}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Empty / Needs Deep Scan Prompt */}
      {!hasDeepScan && (
        <div className="rounded-2xl bg-[#0D1017] border border-white/[0.09] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>
                {brand.competitors.length === 0
                  ? `No competitors scanned for ${brand.name} yet`
                  : `Pull live popular posts & sharper battlecards for ${brand.name}`}
              </span>
            </h3>
            <p className="text-xs text-zinc-400">
              Runs a live Tavily web scan to map competitor formats, real viral posts, and actionable counter-angles.
            </p>
          </div>
          <button
            type="button"
            disabled={scanning}
            onClick={() => handleRunScan()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#E8C86A] hover:bg-amber-300 text-zinc-950 font-bold text-xs transition cursor-pointer disabled:opacity-50 shrink-0"
          >
            {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Radar className="w-4 h-4" />}
            <span>{scanning ? "Scanning with Tavily..." : "Run Competitor Analysis"}</span>
          </button>
        </div>
      )}

      {/* Main 12-Column Asymmetric Bento Workspace */}
      {brand.competitors.length > 0 && activeComp && (() => {
        const compIntro = firstSentence(activeComp.summary || activeComp.positioning || "", 165);
        const fullIntro = (activeComp.summary || activeComp.positioning || "").trim();
        const slipBullets = dedupeConcise(
          [activeComp.category_cliche, ...(activeComp.weaknesses || [])],
          4
        );
        const winBullets = dedupeConcise(
          [activeComp.our_counter_angle, ...(activeComp.best_content_angles || [])],
          4
        );
        const posts = activeComp.popular_posts || [];
        const domain = cleanDomain(activeComp.url);

        return (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* LEFT 7 COLUMNS: Rival Identity Hero + 2-Col Battlecard Split */}
            <div className="xl:col-span-7 space-y-5">
              {/* 1. Competitor Identity Hero Card */}
              <div className="rounded-2xl bg-[#0D1017] border border-white/[0.08] p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <h3 className="text-2xl font-bold tracking-tight text-white">
                      {activeComp.name}
                    </h3>
                    {domain && activeComp.url && (
                      <a
                        href={activeComp.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-xs font-mono text-zinc-400 hover:text-white transition"
                      >
                        <span>{domain}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>

                {compIntro.short && (
                  <p className="text-sm text-zinc-200 leading-relaxed">
                    <span className="text-zinc-500 mr-2">Positioning:</span>
                    {expandPositioning ? fullIntro : compIntro.short}
                    {compIntro.hasMore && (
                      <button
                        type="button"
                        onClick={() => setExpandPositioning((v) => !v)}
                        className="ml-1.5 text-xs font-medium text-amber-300 hover:underline cursor-pointer"
                      >
                        {expandPositioning ? "Less" : "More"}
                      </button>
                    )}
                  </p>
                )}

                {activeComp.winning_formats?.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-xs text-zinc-500 mr-0.5">Winning Formats:</span>
                    {activeComp.winning_formats.slice(0, 4).map((wf) => (
                      <span
                        key={wf}
                        className="px-3 py-1 rounded-full bg-amber-400/[0.07] border border-amber-400/25 text-xs font-medium text-amber-200/95"
                      >
                        {wf}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* 2. Side-by-Side Battlecard Split */}
              <div className="space-y-2.5">
                <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-zinc-500 px-1">
                  Battlecard Split
                </span>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Where They Slip (Rose Top Edge Accent) */}
                  <div className="rounded-2xl bg-[#100D11] border border-rose-500/20 border-t-2 border-t-rose-400/80 p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-rose-300">
                        Where They Slip
                      </h4>
                      <span className="text-[10px] font-mono text-rose-400/70">
                        {slipBullets.length} gaps
                      </span>
                    </div>
                    <ul className="space-y-3">
                      {slipBullets.map((b, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-2.5 text-[13px] text-zinc-200 leading-snug"
                        >
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-400/90 mt-0.5 shrink-0" />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* How We Win (Emerald Top Edge Accent) */}
                  <div className="rounded-2xl bg-[#0B1210] border border-emerald-400/20 border-t-2 border-t-emerald-400/85 p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-emerald-300">
                        How {brand.name} Wins
                      </h4>
                      {activeComp.strengths && activeComp.strengths.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowStrengths((v) => !v)}
                          className="inline-flex items-center gap-1 text-[10px] font-mono text-zinc-400 hover:text-zinc-200 cursor-pointer"
                        >
                          <span>Their strengths</span>
                          {showStrengths ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </div>
                    <ul className="space-y-3">
                      {winBullets.map((b, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-2.5 text-[13px] text-zinc-100 leading-snug"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>

                    {showStrengths && activeComp.strengths && activeComp.strengths.length > 0 && (
                      <div className="pt-3 border-t border-white/[0.08] space-y-2">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 block">
                          What {activeComp.name} Does Well
                        </span>
                        <ul className="space-y-1.5">
                          {activeComp.strengths.slice(0, 3).map((s, i) => (
                            <li key={i} className="text-xs text-zinc-400 leading-snug flex items-start gap-2">
                              <span className="w-1 h-1 rounded-full bg-zinc-500 mt-1.5 shrink-0" />
                              <span>{s}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT 5 COLUMNS: Top Performing Posts Vertical Feed */}
            <div className="xl:col-span-5 space-y-3">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-zinc-400">
                  Top Performing Posts ({posts.length})
                </span>
                {onJumpToCarousels && (
                  <button
                    type="button"
                    onClick={onJumpToCarousels}
                    className="inline-flex items-center gap-1 text-[11px] font-mono text-pink-300/90 hover:text-pink-200 cursor-pointer"
                  >
                    <Images className="w-3 h-3" />
                    <span>Carousels</span>
                  </button>
                )}
              </div>

              {posts.length > 0 ? (
                <div className="space-y-3">
                  {posts.slice(0, 4).map((post, pIdx) => {
                    const postKey = `${activeComp.id}-pp-${pIdx}`;
                    const isExpanded = Boolean(expandedPosts[postKey]);
                    const pStyle = PLATFORM_STYLE[post.platform.toLowerCase()] || {
                      dot: "#A1A1AA",
                      text: "text-zinc-300",
                      bg: "bg-white/[0.05] border-white/[0.12]",
                    };

                    return (
                      <div
                        key={postKey}
                        className="rounded-2xl bg-[#0D1017] border border-white/[0.08] hover:border-white/[0.16] p-4 space-y-3 transition"
                      >
                        {/* Top row: Platform pill + Recreate CTA */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-medium ${pStyle.bg} ${pStyle.text}`}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ backgroundColor: pStyle.dot }}
                              />
                              <span>{post.platform}</span>
                            </span>
                            {post.url && (
                              <a
                                href={post.url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[11px] font-mono text-zinc-500 hover:text-zinc-200 inline-flex items-center gap-0.5"
                                title="Open source post"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>

                          <Link
                            href={`/vectorreel?brand=${encodeURIComponent(brand.id)}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-medium text-zinc-200 hover:text-white transition"
                          >
                            <Film className="w-3 h-3 text-amber-300" />
                            <span>Recreate as Reel</span>
                          </Link>
                        </div>

                        {/* Title + compact engagement line */}
                        <div className="space-y-1">
                          <h4 className="text-[13px] font-semibold text-white leading-snug">
                            {post.title}
                          </h4>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                            {post.engagement_note && (
                              <span className="font-mono text-zinc-400">
                                {post.engagement_note}
                              </span>
                            )}
                            {post.why_it_worked && (
                              <button
                                type="button"
                                onClick={() => togglePostDetail(postKey)}
                                className="inline-flex items-center gap-0.5 text-zinc-400 hover:text-white cursor-pointer"
                              >
                                <span>· {isExpanded ? "Hide why" : "Why it worked"}</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {isExpanded && post.why_it_worked && (
                          <p className="text-xs text-zinc-400 leading-relaxed pt-2 border-t border-white/[0.06]">
                            {post.why_it_worked}
                          </p>
                        )}

                        {/* Full-width Emerald Our Spin Action Strip */}
                        {post.our_spin && (
                          <Link
                            href={`/vectorreel?brand=${encodeURIComponent(brand.id)}`}
                            className="group/spin flex items-center justify-between gap-2.5 rounded-xl bg-emerald-500/[0.09] hover:bg-emerald-500/[0.15] border border-emerald-400/25 px-3 py-2 text-xs text-emerald-200 transition"
                          >
                            <span className="leading-snug line-clamp-2">
                              <strong className="text-emerald-300 font-semibold mr-1">
                                Our Spin:
                              </strong>
                              {post.our_spin}
                            </span>
                            <ChevronRight className="w-3.5 h-3.5 text-emerald-300 shrink-0 group-hover/spin:translate-x-0.5 transition-transform" />
                          </Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-2xl bg-[#0D1017] border border-dashed border-white/[0.1] p-6 text-center space-y-3">
                  <p className="text-xs text-zinc-400">
                    No top performing posts scanned for {activeComp.name} yet.
                  </p>
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={() => handleRunScan()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-zinc-200 cursor-pointer"
                  >
                    <Radar className="w-3.5 h-3.5 text-amber-300" />
                    <span>Scan Popular Posts</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Calm Collapsible Bottom Utility Bar (Sources + Category Whitespace) */}
      {(compSources.length > 0 || brand.competitor_summary) && (
        <div className="border-t border-white/[0.07] pt-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <button
              type="button"
              onClick={() =>
                setFooterDrawer((cur) => (cur === "sources" ? "none" : "sources"))
              }
              className={`inline-flex items-center gap-1.5 font-mono transition cursor-pointer ${
                footerDrawer === "sources"
                  ? "text-white"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {footerDrawer === "sources" ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span>Sources ({compSources.length})</span>
            </button>

            {brand.competitor_summary && (
              <button
                type="button"
                onClick={() =>
                  setFooterDrawer((cur) => (cur === "whitespace" ? "none" : "whitespace"))
                }
                className={`inline-flex items-center gap-1.5 transition cursor-pointer ${
                  footerDrawer === "whitespace"
                    ? "text-amber-300 font-medium"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Target className="w-3.5 h-3.5 text-amber-400/80" />
                <span>Category Whitespace</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onJumpToWiki("wiki:competitor-intel")}
              className="inline-flex items-center gap-1 font-mono text-zinc-400 hover:text-amber-300 transition cursor-pointer"
            >
              <span>Competitor Wiki</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {footerDrawer === "sources" && compSources.length > 0 && (
            <div className="rounded-2xl bg-[#0D1017] border border-white/[0.08] p-4 flex flex-wrap gap-2">
              {compSources.slice(0, 14).map((s, sIdx) => (
                <a
                  key={`${s.id}-${s.url || sIdx}-${sIdx}`}
                  href={s.url || "#"}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-xs text-zinc-300 hover:text-white transition max-w-[280px]"
                >
                  <Globe className="w-3 h-3 text-zinc-400 shrink-0" />
                  <span className="truncate">{s.title}</span>
                  <ExternalLink className="w-2.5 h-2.5 text-zinc-500 shrink-0" />
                </a>
              ))}
            </div>
          )}

          {footerDrawer === "whitespace" && brand.competitor_summary && (
            <div className="rounded-2xl bg-[#0D1017] border border-amber-400/20 p-4 flex items-start justify-between gap-4">
              <div className="space-y-1">
                <span className="text-[10px] font-mono uppercase tracking-wider text-amber-300">
                  Category Whitespace · {brand.name}
                </span>
                <p className="text-xs text-zinc-200 leading-relaxed">
                  {brand.competitor_summary}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
