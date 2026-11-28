"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Calendar,
  Check,
  Copy,
  Download,
  Film,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import {
  ReelProject,
  THEMES,
  ThemeId,
  fetchReel,
  mediaUrl,
  trackAnalyticsEvent,
} from "../../lib/api";
import PublishSocialModal from "../PublishSocialModal";
import ReelPlayer from "../ReelPlayer";
import {
  BrandBrain,
  CHANNEL_META,
  ContentChannel,
  ScheduledContentItem,
  generateScheduleItemApi,
} from "../../lib/fab16Api";

interface GeneratedContentSectionProps {
  brand: BrandBrain;
  onUpdated: (b: BrandBrain) => void;
  onJumpToSchedule: () => void;
}

const FILTERS: { id: "all" | ContentChannel; label: string }[] = [
  { id: "all", label: "All" },
  { id: "vectorreel", label: "VectorReel" },
  { id: "x_thread", label: "X" },
  { id: "reddit", label: "Reddit" },
  { id: "linkedin", label: "LinkedIn" },
  { id: "article", label: "Articles" },
];

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

function getReelCoverMedia(reel: ReelProject | undefined): {
  url: string | null;
  kind: "thumbnail" | "photo" | "vector" | "none";
} {
  if (!reel) return { url: null, kind: "none" };
  const thumb = mediaUrl(reel.thumbnail_url);
  if (thumb) return { url: thumb, kind: "thumbnail" };
  const firstScene = reel.scenes?.find((s) => s.photo_url || s.raster_url || s.svg_url);
  if (firstScene?.photo_url) {
    return { url: mediaUrl(firstScene.photo_url), kind: "photo" };
  }
  const fallbackArt = mediaUrl(firstScene?.raster_url || firstScene?.svg_url);
  if (fallbackArt) return { url: fallbackArt, kind: "vector" };
  return { url: null, kind: "none" };
}

export default function GeneratedContentSection({
  brand,
  onUpdated,
  onJumpToSchedule,
}: GeneratedContentSectionProps) {
  const [filter, setFilter] = useState<"all" | ContentChannel>("all");
  const [query, setQuery] = useState("");
  const [readingItem, setReadingItem] = useState<ScheduledContentItem | null>(null);
  const [playingItem, setPlayingItem] = useState<ScheduledContentItem | null>(null);
  const [playNonce, setPlayNonce] = useState(0);
  const [publishingItem, setPublishingItem] = useState<ScheduledContentItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [regenId, setRegenId] = useState<string | null>(null);
  const [reelMap, setReelMap] = useState<Record<string, ReelProject>>({});
  const [loadingModalReel, setLoadingModalReel] = useState(false);

  const generatedItems = useMemo(() => {
    return brand.schedule.filter((s) => {
      if (!s.draft) return false;
      if (filter !== "all" && s.channel !== filter) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        const hay = `${s.title} ${s.draft.headline} ${s.draft.body} ${s.target_subreddit || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [brand.schedule, filter, query]);

  const reelIdsKey = useMemo(() => {
    const ids = Array.from(
      new Set(
        brand.schedule
          .map((s) => s.draft?.reel_id)
          .filter((id): id is string => Boolean(id))
      )
    );
    return ids.join(",");
  }, [brand.schedule]);

  // Fetch ReelProject payloads (thumbnails, initial scene images, audio/vectors) for all generated video items
  useEffect(() => {
    if (!reelIdsKey) return;
    const ids = reelIdsKey.split(",").filter(Boolean);
    let cancelled = false;

    const loadAll = async () => {
      const results = await Promise.allSettled(ids.map((id) => fetchReel(id)));
      if (cancelled) return;
      setReelMap((prev) => {
        const next = { ...prev };
        results.forEach((res) => {
          if (res.status === "fulfilled" && res.value?.id) {
            next[res.value.id] = res.value;
          }
        });
        return next;
      });
    };

    loadAll();
    return () => {
      cancelled = true;
    };
  }, [reelIdsKey]);

  // Lightly poll any reels still generating assets or Nano Banana thumbnails
  useEffect(() => {
    const inFlight = Object.values(reelMap).filter(
      (r) =>
        !["ready", "error"].includes(r.status) ||
        r.thumbnail_status === "generating" ||
        r.mp4_status === "rendering"
    );
    if (inFlight.length === 0) return;

    const timer = window.setInterval(async () => {
      const results = await Promise.allSettled(inFlight.map((r) => fetchReel(r.id)));
      setReelMap((prev) => {
        const next = { ...prev };
        results.forEach((res) => {
          if (res.status === "fulfilled" && res.value?.id) {
            next[res.value.id] = res.value;
          }
        });
        return next;
      });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [reelMap]);

  // Close video popup on Escape
  useEffect(() => {
    if (!playingItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPlayingItem(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playingItem]);

  const openVideoPopup = async (item: ScheduledContentItem) => {
    const rid = item.draft?.reel_id;
    if (!rid) {
      setReadingItem(item);
      return;
    }
    setPlayingItem(item);
    setPlayNonce((n) => n + 1);
    if (!reelMap[rid]) {
      setLoadingModalReel(true);
      try {
        const fetched = await fetchReel(rid);
        setReelMap((prev) => ({ ...prev, [fetched.id]: fetched }));
        setPlayNonce((n) => n + 1);
      } catch {
        // handled cleanly in modal fallback
      } finally {
        setLoadingModalReel(false);
      }
    }
  };

  const accent = brand.tokens.colors.find((c) => c.role === "accent")?.hex || "#F5C518";
  const canvas = brand.tokens.colors.find((c) => c.role === "canvas")?.hex || "#0B0D12";

  const copyContent = async (item: ScheduledContentItem) => {
    if (!item.draft) return;
    const text = item.draft.thread_posts?.length
      ? item.draft.thread_posts.map((t, i) => `${i + 1}/ ${t}`).join("\n\n")
      : `${item.draft.headline}\n\n${item.draft.body}`;
    await navigator.clipboard.writeText(text);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleRegen = async (item: ScheduledContentItem) => {
    setRegenId(item.id);
    try {
      const updated = await generateScheduleItemApi(brand.id, item.id);
      onUpdated(updated);
      const next = updated.schedule.find((x) => x.id === item.id) || null;
      if (readingItem?.id === item.id) setReadingItem(next);
      if (playingItem?.id === item.id) setPlayingItem(next);
    } finally {
      setRegenId(null);
    }
  };

  const activePopupReelId = playingItem?.draft?.reel_id || "";
  const activePopupReel = activePopupReelId ? reelMap[activePopupReelId] || null : null;
  const activePopupMusicUrl =
    activePopupReel && activePopupReel.music_enabled !== false && activePopupReel.music_track
      ? mediaUrl(`/media/music/${activePopupReel.music_track}`)
      : null;

  return (
    <div className="space-y-6">
      {/* Minimal Header + Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs border transition cursor-pointer ${
                filter === f.id
                  ? "bg-white/[0.12] border-white/25 text-white font-semibold"
                  : "bg-[#0E1118] border-white/[0.08] text-zinc-400 hover:text-white"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 rounded-xl bg-[#0E1118] border border-white/[0.08] px-3 py-1.5">
          <Search className="w-3.5 h-3.5 text-zinc-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search generated content..."
            className="bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none w-48"
          />
        </div>
      </div>

      {/* Bento Content Gallery */}
      {generatedItems.length === 0 ? (
        <div className="rounded-3xl bg-[#0D1016] border border-white/[0.08] py-20 px-6 text-center space-y-4">
          <Sparkles className="w-7 h-7 text-amber-400 mx-auto" />
          <h3 className="text-base font-bold text-white">No generated assets yet</h3>
          <p className="text-xs text-zinc-400 max-w-sm mx-auto">
            Select a week or month on the Schedule Calendar and run parallel generations to fill
            this gallery with on-brand posts and VectorReels.
          </p>
          <button
            type="button"
            onClick={onJumpToSchedule}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-400 text-zinc-950 font-bold text-xs cursor-pointer"
          >
            <Calendar className="w-3.5 h-3.5" /> Open Calendar Scheduler
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {generatedItems.map((item) => {
            const draft = item.draft!;
            const scorePct = item.brand_fit ? Math.round(item.brand_fit.score * 10) : 95;
            const cm = CHANNEL_META[item.channel];

            if (item.channel === "vectorreel") {
              const reel = draft.reel_id ? reelMap[draft.reel_id] : undefined;
              const cover = getReelCoverMedia(reel);
              const reelTheme = reel?.theme ? THEMES[reel.theme as ThemeId] : undefined;
              const isStillBuilding =
                Boolean(reel) && !["ready", "error"].includes(reel?.status || "");

              return (
                <div
                  key={item.id}
                  onClick={() => openVideoPopup(item)}
                  className="group rounded-3xl bg-[#0E1118] border border-white/[0.09] hover:border-amber-400/50 p-4 flex flex-col justify-between gap-3 cursor-pointer transition"
                >
                  <div
                    className="relative aspect-[9/12] rounded-2xl overflow-hidden p-4 flex flex-col justify-between border border-white/[0.08]"
                    style={{
                      background:
                        cover.kind === "vector" && reelTheme
                          ? reelTheme.bg
                          : `radial-gradient(circle at 30% 20%, ${accent}33, ${canvas} 72%)`,
                    }}
                  >
                    {/* Thumbnail cover OR initial scene image fallback */}
                    {cover.url && (cover.kind === "thumbnail" || cover.kind === "photo") && (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={cover.url}
                          alt={reel?.title || item.title}
                          className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                        />
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/65 via-black/15 to-black/80" />
                      </>
                    )}

                    {cover.url && cover.kind === "vector" && (
                      <>
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-7 pb-16 pt-12">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={cover.url}
                            alt={reel?.title || item.title}
                            className="max-w-full max-h-full object-contain drop-shadow-md transition-transform duration-500 group-hover:scale-[1.04]"
                          />
                        </div>
                        <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/55 to-transparent" />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/80 via-black/45 to-transparent" />
                      </>
                    )}

                    <div className="relative z-10 flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-black/60 backdrop-blur-sm text-[10px] font-mono text-amber-300 border border-white/10">
                        {isStillBuilding
                          ? `Rendering ${reel?.progress_pct ?? 0}%`
                          : cover.kind === "thumbnail"
                          ? "VectorReel · Cover"
                          : "VectorReel · 9:16"}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {reel && reel.total_duration_s > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-black/60 backdrop-blur-sm text-[10px] font-mono text-zinc-200 tabular-nums">
                            {formatDuration(reel.total_duration_s)}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/60 backdrop-blur-sm text-xs font-mono text-emerald-400">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          {scorePct}
                        </span>
                      </div>
                    </div>

                    <div className="relative z-10 mx-auto w-14 h-14 rounded-full bg-black/55 group-hover:bg-amber-400 text-white group-hover:text-zinc-950 backdrop-blur-md border border-white/25 flex items-center justify-center shadow-2xl group-hover:scale-105 transition">
                      {isStillBuilding ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      )}
                    </div>

                    <div className="relative z-10 space-y-1">
                      <h3 className="text-base font-display font-bold text-white leading-tight drop-shadow line-clamp-2">
                        {reel?.title || item.title}
                      </h3>
                      <p className="text-[11px] font-mono text-zinc-300/85">
                        Click to watch video
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between px-1 text-xs gap-2">
                    <span className="text-zinc-500 font-mono text-[11px]">
                      {item.date_label}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPublishingItem(item);
                        }}
                        className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 font-semibold cursor-pointer"
                      >
                        <Send className="w-3 h-3" /> Publish
                      </button>
                      {draft.reel_id && (
                        <Link
                          href={`/vectorreel/r/${draft.reel_id}?brand=${encodeURIComponent(brand.id)}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-amber-400 font-semibold hover:underline"
                        >
                          Open Studio <ArrowUpRight className="w-3.5 h-3.5" />
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={item.id}
                onClick={() => setReadingItem(item)}
                className="group rounded-3xl bg-[#0E1118] border border-white/[0.09] hover:border-white/25 p-6 flex flex-col justify-between gap-4 cursor-pointer transition"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-xs font-mono font-semibold"
                      style={{ color: cm.color }}
                    >
                      {draft.subreddit
                        ? `${draft.subreddit} · Reddit`
                        : item.channel === "x_thread"
                        ? `𝕏 @${brand.slug.split("-")[0]}`
                        : cm.label}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-400">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      {scorePct}
                    </span>
                  </div>

                  {draft.headline && (
                    <h3 className="text-base font-bold text-white leading-snug line-clamp-2">
                      {draft.headline}
                    </h3>
                  )}

                  <p className="text-[13px] text-zinc-400 leading-relaxed line-clamp-5 whitespace-pre-wrap">
                    {draft.thread_posts?.length ? draft.thread_posts[0] : draft.body}
                  </p>
                </div>

                <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between text-[11px] font-mono text-zinc-500">
                  <span>
                    {draft.thread_posts?.length
                      ? `${draft.thread_posts.length} posts`
                      : item.date_label}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      copyContent(item);
                    }}
                    className="inline-flex items-center gap-1 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {copiedId === item.id ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" /> Copy
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Video Player Popup Modal (Auto-plays clicked VectorReel + Open Studio CTA) */}
      {playingItem && playingItem.draft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-lg p-4"
          onClick={() => setPlayingItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[92vh] rounded-3xl bg-[#0F1219] border border-white/[0.12] shadow-[0_32px_100px_rgba(0,0,0,0.85)] overflow-hidden flex flex-col"
          >
            {/* Popup Top Bar */}
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3 bg-[#131722]">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/30 text-[10px] font-mono font-bold text-amber-300 shrink-0">
                  <Film className="w-3 h-3" />
                  VectorReel
                </span>
                <h3 className="text-sm font-bold text-white truncate">
                  {activePopupReel?.title || playingItem.title}
                </h3>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activePopupReelId && (
                  <Link
                    href={`/vectorreel/r/${activePopupReelId}?brand=${encodeURIComponent(brand.id)}`}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs transition"
                  >
                    <span>Open Studio</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setPlayingItem(null)}
                  className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-400 hover:text-white transition cursor-pointer"
                  aria-label="Close video player"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Popup Body: Interactive 9:16 Player + Details */}
            <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              <div className="md:col-span-6 flex items-center justify-center">
                {loadingModalReel && !activePopupReel ? (
                  <div className="w-[320px] aspect-[9/16] rounded-[26px] bg-black/50 border border-white/10 flex flex-col items-center justify-center gap-3 text-zinc-400">
                    <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
                    <span className="text-xs font-mono">Loading VectorReel...</span>
                  </div>
                ) : (
                  <ReelPlayer
                    reel={activePopupReel}
                    activeTheme={(activePopupReel?.theme as ThemeId) || "vox"}
                    selectedScenePos={0}
                    jumpNonce={activePopupReel?.status === "ready" ? playNonce : 0}
                    musicEnabled={activePopupReel?.music_enabled ?? true}
                    musicTrackUrl={activePopupMusicUrl}
                    autoPlay
                  />
                )}
              </div>

              <div className="md:col-span-6 flex flex-col justify-between gap-5 h-full">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                    <span className="px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-300">
                      {playingItem.date_label}
                    </span>
                    {activePopupReel?.mood && (
                      <span className="px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-300 capitalize">
                        {activePopupReel.mood} tone
                      </span>
                    )}
                    {activePopupReel?.theme && (
                      <span className="px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-300">
                        {THEMES[activePopupReel.theme as ThemeId]?.name || activePopupReel.theme}
                      </span>
                    )}
                    {activePopupReel?.review?.status === "ready" && (
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/25 text-emerald-300">
                        QA {activePopupReel.review.score.toFixed(1)}/10
                      </span>
                    )}
                  </div>

                  <div>
                    <h4 className="text-lg font-bold text-white leading-snug">
                      {playingItem.draft.headline || activePopupReel?.title || playingItem.title}
                    </h4>
                    {(activePopupReel?.social_caption || playingItem.draft.body) && (
                      <p className="mt-2 text-sm text-zinc-300 leading-relaxed whitespace-pre-wrap max-h-48 overflow-y-auto pr-1">
                        {activePopupReel?.social_caption || playingItem.draft.body}
                      </p>
                    )}
                  </div>

                  {activePopupReel?.hashtags && activePopupReel.hashtags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {activePopupReel.hashtags.map((h) => (
                        <span
                          key={h}
                          className="text-[11px] font-mono text-amber-300/85 bg-amber-400/10 px-2 py-0.5 rounded-md"
                        >
                          #{h}
                        </span>
                      ))}
                    </div>
                  )}

                  {playingItem.draft.dna_trace?.length > 0 && (
                    <div className="pt-3 border-t border-white/[0.07] flex flex-wrap gap-1.5">
                      {playingItem.draft.dna_trace.map((tr, i) => (
                        <span
                          key={i}
                          className="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/[0.07] text-[11px] font-mono text-zinc-300"
                        >
                          ✓ {tr}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Action Footer inside Video Popup */}
                <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center gap-2">
                  {activePopupReelId && (
                    <Link
                      href={`/vectorreel/r/${activePopupReelId}?brand=${encodeURIComponent(brand.id)}`}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs transition"
                    >
                      <Film className="w-3.5 h-3.5" />
                      <span>Open Studio</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </Link>
                  )}

                  <button
                    type="button"
                    onClick={() => setPublishingItem(playingItem)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/35 text-emerald-300 font-bold text-xs cursor-pointer transition"
                  >
                    <Send className="w-3.5 h-3.5" /> Publish
                  </button>

                  {activePopupReel?.mp4_url && activePopupReel.mp4_status === "ready" && (
                    <a
                      href={`${mediaUrl(activePopupReel.mp4_url)}&download=1`}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() =>
                        trackAnalyticsEvent({
                          event_type: "mp4_download",
                          reel: activePopupReel,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.1] text-white font-semibold text-xs transition"
                    >
                      <Download className="w-3.5 h-3.5" /> MP4
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => copyContent(playingItem)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 font-semibold text-xs cursor-pointer transition"
                  >
                    {copiedId === playingItem.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> Copy
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Clean Full Content Reader Modal (Text Posts & Threads) */}
      {readingItem && readingItem.draft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
          onClick={() => setReadingItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-3xl bg-[#10131B] border border-white/[0.12] shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold shrink-0"
                  style={{
                    backgroundColor: CHANNEL_META[readingItem.channel].bg,
                    color: CHANNEL_META[readingItem.channel].color,
                  }}
                >
                  {readingItem.draft.subreddit || CHANNEL_META[readingItem.channel].label}
                </span>
                <h3 className="text-sm font-bold text-white truncate">
                  {readingItem.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReadingItem(null)}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 max-h-[70vh] overflow-y-auto space-y-5">
              {readingItem.channel === "x_thread" && readingItem.draft.thread_posts?.length > 0 ? (
                <div className="space-y-3">
                  {readingItem.draft.thread_posts.map((post, i) => (
                    <div
                      key={i}
                      className="rounded-2xl bg-black/40 border border-white/[0.07] p-4 text-sm text-zinc-100 leading-relaxed whitespace-pre-wrap"
                    >
                      <span className="font-mono text-[11px] text-amber-400 mr-2">
                        {i + 1}/{readingItem.draft!.thread_posts.length}
                      </span>
                      {post}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  {readingItem.draft.headline && (
                    <h4 className="text-lg font-bold text-white">
                      {readingItem.draft.headline}
                    </h4>
                  )}
                  <div className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">
                    {readingItem.draft.body}
                  </div>
                </div>
              )}

              {readingItem.draft.dna_trace?.length > 0 && (
                <div className="pt-4 border-t border-white/[0.07] flex flex-wrap gap-1.5">
                  {readingItem.draft.dna_trace.map((tr, i) => (
                    <span
                      key={i}
                      className="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/[0.07] text-[11px] font-mono text-zinc-300"
                    >
                      ✓ {tr}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-white/[0.07] bg-black/30 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={regenId === readingItem.id}
                onClick={() => handleRegen(readingItem)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200 cursor-pointer"
              >
                {regenId === readingItem.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Regenerate
              </button>

              <div className="flex items-center gap-2">
                {readingItem.draft.reel_id && (
                  <Link
                    href={`/vectorreel/r/${readingItem.draft.reel_id}?brand=${encodeURIComponent(brand.id)}`}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 text-zinc-950 font-bold text-xs"
                  >
                    <Film className="w-3.5 h-3.5" /> Open Studio
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setPublishingItem(readingItem)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/35 text-emerald-300 font-bold text-xs cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" /> Publish via Zernio
                </button>
                <button
                  type="button"
                  onClick={() => copyContent(readingItem)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white text-zinc-950 font-bold text-xs cursor-pointer"
                >
                  {copiedId === readingItem.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copy Text
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {publishingItem && publishingItem.draft && (
        <PublishSocialModal
          brandDraft={{
            brandId: brand.id,
            itemId: publishingItem.id,
            channel: publishingItem.channel,
            title: publishingItem.draft.headline || publishingItem.title,
            content: publishingItem.draft.thread_posts?.length
              ? publishingItem.draft.thread_posts.join("\n\n")
              : `${publishingItem.draft.headline}\n\n${publishingItem.draft.body}`.trim(),
            reelId: publishingItem.draft.reel_id,
          }}
          initialTab="publish"
          onClose={() => setPublishingItem(null)}
        />
      )}
    </div>
  );
}
