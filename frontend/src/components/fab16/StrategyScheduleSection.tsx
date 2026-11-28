"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  CheckSquare,
  Edit3,
  Film,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import PublishSocialModal from "../PublishSocialModal";
import {
  BrandBrain,
  CHANNEL_META,
  ContentChannel,
  MoodId,
  ScheduledContentItem,
  deleteScheduleItemApi,
  generateBatchApi,
  generateScheduleItemApi,
  regenerateComponentApi,
  upsertScheduleItemApi,
} from "../../lib/fab16Api";

interface StrategyScheduleSectionProps {
  brand: BrandBrain;
  focusedScheduleId: string | null;
  onUpdated: (b: BrandBrain) => void;
  onJumpToWiki: (wikiId: string) => void;
  onJumpToGraphTag: (tag: string) => void;
  onJumpToGenerated: () => void;
}

const WEEKDAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
const CHANNEL_PILLS: { id: "all" | ContentChannel; label: string; dot?: string }[] = [
  { id: "all", label: "All" },
  { id: "vectorreel", label: "Video", dot: "#F5C518" },
  { id: "x_thread", label: "X", dot: "#E4E4E7" },
  { id: "reddit", label: "Reddit", dot: "#FB923C" },
  { id: "linkedin", label: "LinkedIn", dot: "#60A5FA" },
  { id: "article", label: "Article", dot: "#34D399" },
];

export default function StrategyScheduleSection({
  brand,
  focusedScheduleId,
  onUpdated,
  onJumpToWiki,
  onJumpToGraphTag,
  onJumpToGenerated,
}: StrategyScheduleSectionProps) {
  const [calendarMode, setCalendarMode] = useState<"month" | "week">("month");
  const [activeWeek, setActiveWeek] = useState<number>(1);
  const [channelFilter, setChannelFilter] = useState<"all" | ContentChannel>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "planned" | "generated">("all");

  // Selection Mode & Parallel Batch State
  const [selectionMode, setSelectionMode] = useState<boolean>(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const [singleRunningId, setSingleRunningId] = useState<string | null>(null);
  const [regenBusy, setRegenBusy] = useState(false);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);

  // Slide-over Inspector / Editor for a single scheduled item
  const [activeItemId, setActiveItemId] = useState<string | null>(focusedScheduleId);
  const [publishingItem, setPublishingItem] = useState<ScheduledContentItem | null>(null);
  const [editingItem, setEditingItem] = useState<Partial<ScheduledContentItem> | null>(null);
  const [savingItem, setSavingItem] = useState(false);

  const filteredItems = useMemo(() => {
    return brand.schedule.filter((item) => {
      if (channelFilter !== "all" && item.channel !== channelFilter) return false;
      if (statusFilter === "planned" && item.draft) return false;
      if (statusFilter === "generated" && !item.draft) return false;
      return true;
    });
  }, [brand.schedule, channelFilter, statusFilter]);

  const visibleDays = useMemo(() => {
    if (calendarMode === "month") {
      return Array.from({ length: 28 }, (_, i) => i + 1);
    }
    const start = (activeWeek - 1) * 7 + 1;
    return Array.from({ length: 7 }, (_, i) => start + i);
  }, [calendarMode, activeWeek]);

  const itemsByDay = useMemo(() => {
    const map: Record<number, ScheduledContentItem[]> = {};
    for (const item of filteredItems) {
      const d = Math.max(1, Math.min(28, item.month_day || (item.week - 1) * 7 + 1));
      if (!map[d]) map[d] = [];
      map[d].push(item);
    }
    return map;
  }, [filteredItems]);

  const activeItem = useMemo(
    () => brand.schedule.find((s) => s.id === activeItemId) || null,
    [brand.schedule, activeItemId]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectScope = (scope: "week" | "month" | "all" | "clear") => {
    if (scope === "clear") {
      setSelectedIds([]);
      return;
    }
    setSelectionMode(true);
    if (scope === "week") {
      const wkItems = filteredItems.filter((i) => i.week === activeWeek).map((i) => i.id);
      setSelectedIds(wkItems);
    } else if (scope === "month") {
      setSelectedIds(filteredItems.filter((i) => i.month_day <= 28).map((i) => i.id));
    } else {
      setSelectedIds(brand.schedule.map((i) => i.id));
    }
  };

  const handleBatchGenerate = async () => {
    if (selectedIds.length === 0) return;
    setBatchRunning(true);
    setBatchNotice(null);
    try {
      const res = await generateBatchApi(brand.id, selectedIds);
      onUpdated(res.brand);
      setBatchNotice(
        `Generated ${res.succeeded.length} item${res.succeeded.length === 1 ? "" : "s"} in parallel`
      );
      setSelectedIds([]);
    } catch (err) {
      setBatchNotice(err instanceof Error ? err.message : "Batch failed");
    } finally {
      setBatchRunning(false);
    }
  };

  const handleGenerateOne = async (id: string) => {
    setSingleRunningId(id);
    try {
      const updated = await generateScheduleItemApi(brand.id, id);
      onUpdated(updated);
    } finally {
      setSingleRunningId(null);
    }
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem?.title?.trim()) return;
    setSavingItem(true);
    try {
      const updated = await upsertScheduleItemApi(brand.id, {
        ...editingItem,
        title: editingItem.title.trim(),
        channel: (editingItem.channel || "x_thread") as ContentChannel,
      });
      onUpdated(updated);
      setEditingItem(null);
    } finally {
      setSavingItem(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Crisp Single-Row Scheduler Toolbar (Nano Banana 02_calendar_schedule inspired) */}
      <div className="rounded-2xl bg-[#0E1118] border border-white/[0.08] p-3 flex flex-wrap items-center justify-between gap-3">
        {/* Left: Week/Month + Channel & Status Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-black/50 border border-white/[0.08] p-0.5 text-xs">
            {(["week", "month"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setCalendarMode(m)}
                className={`px-3 py-1.5 rounded-lg capitalize font-medium transition cursor-pointer ${
                  calendarMode === m
                    ? "bg-white/[0.12] text-white"
                    : "text-zinc-500 hover:text-zinc-200"
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          {calendarMode === "week" && (
            <div className="inline-flex rounded-xl bg-black/50 border border-white/[0.08] p-0.5 text-[11px] font-mono">
              {[1, 2, 3, 4].map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setActiveWeek(w)}
                  className={`px-2 py-1 rounded-lg cursor-pointer ${
                    activeWeek === w ? "bg-amber-400 text-zinc-950 font-bold" : "text-zinc-400"
                  }`}
                >
                  W{w}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1">
            {CHANNEL_PILLS.map((p) => {
              const active = channelFilter === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setChannelFilter(p.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs border transition cursor-pointer ${
                    active
                      ? "bg-white/[0.12] border-white/25 text-white font-semibold"
                      : "bg-black/35 border-white/[0.07] text-zinc-400 hover:text-white"
                  }`}
                >
                  {p.dot && (
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: p.dot }} />
                  )}
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "all" | "planned" | "generated")}
            className="rounded-xl bg-black/45 border border-white/[0.08] px-2.5 py-1.5 text-xs text-zinc-300"
          >
            <option value="all" className="bg-zinc-900">All Status</option>
            <option value="planned" className="bg-zinc-900">Planned Only</option>
            <option value="generated" className="bg-zinc-900">Generated Only</option>
          </select>
        </div>

        {/* Right: Selection Mode + Week/Month/All + Parallel Generate CTA */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectionMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs border transition cursor-pointer ${
              selectionMode
                ? "bg-amber-400/15 border-amber-400/40 text-amber-200 font-semibold"
                : "bg-black/35 border-white/[0.08] text-zinc-400 hover:text-white"
            }`}
          >
            {selectionMode ? (
              <CheckSquare className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Square className="w-3.5 h-3.5" />
            )}
            <span>Select Mode</span>
          </button>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => selectScope("week")}
              className="px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] text-zinc-300 cursor-pointer"
            >
              Week {activeWeek}
            </button>
            <button
              type="button"
              onClick={() => selectScope("month")}
              className="px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] text-zinc-300 cursor-pointer"
            >
              Month
            </button>
            <button
              type="button"
              onClick={() => selectScope("all")}
              className="px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] text-zinc-300 cursor-pointer"
            >
              All
            </button>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => selectScope("clear")}
                className="px-2 py-1.5 rounded-xl text-[11px] text-zinc-500 hover:text-white cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={batchRunning || selectedIds.length === 0}
            onClick={handleBatchGenerate}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs shadow-[0_0_22px_rgba(245,197,24,0.28)] transition disabled:opacity-35 cursor-pointer"
          >
            {batchRunning ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Generating {selectedIds.length}...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Generate {selectedIds.length || ""} in Parallel</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              setEditingItem({
                week: activeWeek,
                day_label: "Wed",
                month_day: (activeWeek - 1) * 7 + 3,
                channel: "reddit",
                title: "",
                hook: "",
                generation_prompt: "",
                mood: brand.tokens.motion_sonic.voice_mood,
                target_subreddit: "r/startups",
                tags: [brand.pillars[0]?.tags[0] || "craft"],
                wiki_links: ["wiki:voice-and-language", "wiki:channels"],
              })
            }
            className="p-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-300 cursor-pointer"
            title="Add scheduled item"
          >
            <Plus className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={regenBusy}
            onClick={async () => {
              setRegenBusy(true);
              try {
                onUpdated(await regenerateComponentApi(brand.id, { kind: "schedule" }));
              } finally {
                setRegenBusy(false);
              }
            }}
            className="p-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-400 hover:text-white cursor-pointer"
            title="Regenerate full 4-week schedule"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${regenBusy ? "animate-spin text-amber-400" : ""}`} />
          </button>
        </div>
      </div>

      {batchNotice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-2 flex items-center justify-between text-xs text-emerald-200">
          <span>{batchNotice}</span>
          <button
            type="button"
            onClick={onJumpToGenerated}
            className="font-semibold text-emerald-300 hover:underline cursor-pointer"
          >
            View in Generated Gallery →
          </button>
        </div>
      )}

      {/* Main Layout: Clean 7-Column Calendar Grid + Optional Slide-Over Drawer */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div
          className={`${
            activeItem ? "xl:col-span-8" : "xl:col-span-12"
          } rounded-2xl bg-[#0C0F15] border border-white/[0.08] overflow-hidden`}
        >
          {/* Weekday Headers */}
          <div className="grid grid-cols-7 border-b border-white/[0.07] bg-black/30">
            {WEEKDAYS.map((d) => (
              <div
                key={d}
                className="px-3 py-2.5 text-[10px] font-mono uppercase tracking-[0.16em] text-zinc-500 text-center border-r last:border-r-0 border-white/[0.05]"
              >
                {d}
              </div>
            ))}
          </div>

          {/* Calendar Cells */}
          <div className="grid grid-cols-7">
            {visibleDays.map((dayNum) => {
              const dayItems = itemsByDay[dayNum] || [];
              return (
                <div
                  key={dayNum}
                  className={`min-h-[126px] p-2 border-r border-b border-white/[0.05] flex flex-col gap-1.5 ${
                    calendarMode === "week" ? "min-h-[260px]" : ""
                  }`}
                >
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-mono text-zinc-600">
                      {String(dayNum).padStart(2, "0")}
                    </span>
                    {dayItems.length > 0 && (
                      <span className="text-[9px] font-mono text-zinc-600">
                        {dayItems.length}
                      </span>
                    )}
                  </div>

                  {dayItems.map((item) => {
                    const cm = CHANNEL_META[item.channel];
                    const isSel = selectedIds.includes(item.id);
                    const isOpen = activeItemId === item.id;
                    const isGen =
                      singleRunningId === item.id ||
                      item.status === "generating" ||
                      (batchRunning && isSel);

                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          if (selectionMode) toggleSelect(item.id);
                          else setActiveItemId(item.id);
                        }}
                        className={`group rounded-xl p-2 border transition cursor-pointer ${
                          isSel
                            ? "bg-amber-400/12 border-amber-400/70"
                            : isOpen
                            ? "bg-white/[0.09] border-white/30"
                            : "bg-[#121620] border-white/[0.07] hover:border-white/20"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSelect(item.id);
                              }}
                              className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 cursor-pointer ${
                                isSel
                                  ? "bg-amber-400 border-amber-400 text-zinc-950"
                                  : "border-white/25 text-transparent hover:border-white/50"
                              }`}
                            >
                              <Check className="w-2.5 h-2.5" />
                            </button>
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold truncate"
                              style={{ backgroundColor: cm.bg, color: cm.color }}
                            >
                              {item.target_subreddit || cm.short}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {isGen ? (
                              <Loader2 className="w-3 h-3 animate-spin text-amber-400" />
                            ) : item.draft ? (
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="Generated" />
                            ) : item.status === "stale" ? (
                              <span className="w-1.5 h-1.5 rounded-full bg-orange-400" title="Stale" />
                            ) : null}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveItemId(item.id);
                              }}
                              className="opacity-0 group-hover:opacity-100 text-zinc-400 hover:text-white cursor-pointer"
                              title="Inspect item"
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        <p className="mt-1.5 text-[11px] font-medium text-zinc-100 leading-snug line-clamp-2">
                          {item.title}
                        </p>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        {/* Clean Focused Right Inspector Drawer (Progressive Disclosure!) */}
        {activeItem && (
          <div className="xl:col-span-4 rounded-2xl bg-[#10131B] border border-white/[0.1] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-white/[0.07]">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className="px-2 py-0.5 rounded text-[10px] font-mono font-bold"
                    style={{
                      backgroundColor: CHANNEL_META[activeItem.channel].bg,
                      color: CHANNEL_META[activeItem.channel].color,
                    }}
                  >
                    {activeItem.target_subreddit || CHANNEL_META[activeItem.channel].label}
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">
                    Day {String(activeItem.month_day).padStart(2, "0")} · W{activeItem.week}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-white leading-snug">
                  {activeItem.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveItemId(null)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeItem.hook && (
              <p className="text-xs text-amber-200/90 italic">&ldquo;{activeItem.hook}&rdquo;</p>
            )}

            <div className="rounded-xl bg-black/40 border border-white/[0.06] p-3 text-xs text-zinc-300 leading-relaxed">
              {activeItem.generation_prompt}
            </div>

            {activeItem.competitive_edge && (
              <div className="text-[11px] text-emerald-300/90 bg-emerald-500/[0.07] border border-emerald-500/20 rounded-xl px-3 py-2">
                Edge: {activeItem.competitive_edge}
              </div>
            )}

            {/* Wiki Backlinks & Graph Tags */}
            <div className="flex flex-wrap gap-1.5">
              {activeItem.wiki_links.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => onJumpToWiki(w)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-400/12 border border-amber-400/25 text-[10px] font-mono text-amber-300 cursor-pointer"
                >
                  <BookOpen className="w-2.5 h-2.5" /> [[{w.replace("wiki:", "")}]]
                </button>
              ))}
              {activeItem.tags.slice(0, 4).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onJumpToGraphTag(t)}
                  className="px-2 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] text-[10px] font-mono text-zinc-400 hover:text-white cursor-pointer"
                >
                  #{t}
                </button>
              ))}
            </div>

            {/* Generated Preview Snippet */}
            {activeItem.draft && (
              <div className="rounded-xl bg-black/50 border border-emerald-500/25 p-3 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-emerald-400">Generated</span>
                  {activeItem.brand_fit && (
                    <span className="text-zinc-300">
                      Fit {activeItem.brand_fit.score.toFixed(1)}/10
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-200 line-clamp-4 whitespace-pre-wrap">
                  {activeItem.draft.body}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {activeItem.draft.reel_id ? (
                    <Link
                      href={`/vectorreel/r/${activeItem.draft.reel_id}?brand=${encodeURIComponent(brand.id)}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:underline"
                    >
                      Open in VectorReel <ArrowUpRight className="w-3 h-3" />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={onJumpToGenerated}
                      className="text-xs font-semibold text-amber-400 hover:underline cursor-pointer"
                    >
                      Read Full Draft in Gallery →
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setPublishingItem(activeItem)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/35 text-[11px] font-semibold text-emerald-300 transition cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>Publish</span>
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditingItem(activeItem)}
                  className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs text-zinc-200 cursor-pointer"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const updated = await deleteScheduleItemApi(brand.id, activeItem.id);
                    setActiveItemId(null);
                    onUpdated(updated);
                  }}
                  className="p-1.5 rounded-xl text-zinc-500 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                disabled={singleRunningId === activeItem.id}
                onClick={() => handleGenerateOne(activeItem.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs cursor-pointer disabled:opacity-45"
              >
                {singleRunningId === activeItem.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : activeItem.channel === "vectorreel" ? (
                  <Film className="w-3.5 h-3.5" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{activeItem.draft ? "Regenerate" : "Generate Now"}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Item Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveItem}
            className="w-full max-w-md rounded-2xl bg-[#10131B] border border-white/[0.12] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-white/[0.07] flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                {editingItem.id ? "Edit Scheduled Item" : "New Scheduled Item"}
              </h3>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={editingItem.channel || "x_thread"}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, channel: e.target.value as ContentChannel })
                  }
                  className="rounded-xl bg-black/50 border border-white/[0.1] px-2.5 py-2 text-white"
                >
                  <option value="vectorreel" className="bg-zinc-900">Video</option>
                  <option value="x_thread" className="bg-zinc-900">X</option>
                  <option value="linkedin" className="bg-zinc-900">LinkedIn</option>
                  <option value="reddit" className="bg-zinc-900">Reddit</option>
                  <option value="article" className="bg-zinc-900">Article</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={editingItem.month_day || 1}
                  onChange={(e) => {
                    const d = Math.max(1, Math.min(28, Number(e.target.value) || 1));
                    setEditingItem({
                      ...editingItem,
                      month_day: d,
                      week: Math.ceil(d / 7),
                    });
                  }}
                  placeholder="Day 1-28"
                  className="rounded-xl bg-black/50 border border-white/[0.1] px-2.5 py-2 text-white"
                />
                <select
                  value={editingItem.mood || "curious"}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, mood: e.target.value as MoodId })
                  }
                  className="rounded-xl bg-black/50 border border-white/[0.1] px-2.5 py-2 text-white"
                >
                  <option value="curious" className="bg-zinc-900">Curious</option>
                  <option value="witty" className="bg-zinc-900">Dry Wit</option>
                  <option value="cinematic" className="bg-zinc-900">Cinematic</option>
                  <option value="conversational" className="bg-zinc-900">Podcast</option>
                  <option value="bold" className="bg-zinc-900">Bold</option>
                </select>
              </div>
              <input
                required
                value={editingItem.title || ""}
                onChange={(e) => setEditingItem({ ...editingItem, title: e.target.value })}
                placeholder="Short crisp title"
                className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
              />
              {editingItem.channel === "reddit" && (
                <input
                  value={editingItem.target_subreddit || ""}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, target_subreddit: e.target.value })
                  }
                  placeholder="r/devops"
                  className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
                />
              )}
              <input
                value={editingItem.hook || ""}
                onChange={(e) => setEditingItem({ ...editingItem, hook: e.target.value })}
                placeholder="Opening hook"
                className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
              />
              <textarea
                rows={3}
                value={editingItem.generation_prompt || ""}
                onChange={(e) =>
                  setEditingItem({ ...editingItem, generation_prompt: e.target.value })
                }
                placeholder="Generation prompt"
                className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
              />
            </div>
            <div className="px-5 py-3.5 border-t border-white/[0.07] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="px-3 py-1.5 text-xs text-zinc-400 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingItem}
                className="px-4 py-1.5 rounded-xl bg-amber-400 text-zinc-950 font-bold text-xs cursor-pointer"
              >
                {savingItem ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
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
