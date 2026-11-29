"use client";

import React, { useMemo, useState } from "react";
import {
  Calendar as CalendarIcon,
  Check,
  FileText,
  Film,
  Images,
  Loader2,
  MessageSquare,
  Newspaper,
  Rocket,
  Sparkles,
  X,
} from "lucide-react";
import { ZernioAccount } from "../../lib/api";
import {
  BrandBrain,
  ContentChannel,
  CreateCampaignResponse,
  createBrandCampaignApi,
} from "../../lib/fab16Api";

interface CampaignPlannerModalProps {
  brand: BrandBrain;
  defaultStartDate: string;
  connectedAccounts: ZernioAccount[];
  onClose: () => void;
  onCreated: (res: CreateCampaignResponse) => void;
}

interface ChannelOption {
  id: string;
  channel: ContentChannel;
  platform: string;
  label: string;
  sublabel: string;
  dot: string;
  kind: "video" | "carousel" | "pdf" | "text";
}

const CAMPAIGN_CHANNEL_OPTIONS: ChannelOption[] = [
  {
    id: "ig_reel",
    channel: "vectorreel",
    platform: "instagram",
    label: "Instagram Reels",
    sublabel: "9:16 vector video + voice",
    dot: "#F5C518",
    kind: "video",
  },
  {
    id: "yt_short",
    channel: "vectorreel",
    platform: "youtube",
    label: "YouTube Shorts",
    sublabel: "9:16 vertical short video",
    dot: "#EF4444",
    kind: "video",
  },
  {
    id: "ig_carousel",
    channel: "ig_carousel",
    platform: "instagram",
    label: "Instagram Carousel",
    sublabel: "Nano Banana 2.1 + music",
    dot: "#F472B6",
    kind: "carousel",
  },
  {
    id: "li_pdf",
    channel: "linkedin_carousel",
    platform: "linkedin",
    label: "LinkedIn PDF Deck",
    sublabel: "Multi-page PDF + copy",
    dot: "#38BDF8",
    kind: "pdf",
  },
  {
    id: "li_post",
    channel: "linkedin",
    platform: "linkedin",
    label: "LinkedIn Post",
    sublabel: "Long-form authority post",
    dot: "#60A5FA",
    kind: "text",
  },
  {
    id: "x_thread",
    channel: "x_thread",
    platform: "twitter",
    label: "X Thread",
    sublabel: "Multi-tweet story arc",
    dot: "#E4E4E7",
    kind: "text",
  },
  {
    id: "reddit",
    channel: "reddit",
    platform: "reddit",
    label: "Reddit Post",
    sublabel: "Organic community value",
    dot: "#FB923C",
    kind: "text",
  },
  {
    id: "article",
    channel: "article",
    platform: "blog",
    label: "Editorial Article",
    sublabel: "Deep-dive essay / blog",
    dot: "#34D399",
    kind: "text",
  },
];

const DURATION_PRESETS = [
  { days: 7, label: "1 Week" },
  { days: 14, label: "2 Weeks" },
  { days: 21, label: "3 Weeks" },
  { days: 30, label: "1 Month" },
];

function computeEndIso(startIso: string, durationDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(startIso);
  if (!m) return startIso;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  d.setDate(d.getDate() + Math.max(1, durationDays) - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function formatShortDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default function CampaignPlannerModal({
  brand,
  defaultStartDate,
  connectedAccounts,
  onClose,
  onCreated,
}: CampaignPlannerModalProps) {
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [durationDays, setDurationDays] = useState<number>(14);
  const [cadence, setCadence] = useState<"light" | "balanced" | "intensive">("balanced");
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([
    "ig_reel",
    "ig_carousel",
    "li_pdf",
  ]);
  const [outroMode, setOutroMode] = useState<"smart" | "all" | "none">("smart");
  const [outroCta, setOutroCta] = useState(`Try ${brand.name} →`);
  const [clearOverlapping, setClearOverlapping] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connectedSet = useMemo(
    () => new Set(connectedAccounts.map((a) => (a.platform || "").toLowerCase())),
    [connectedAccounts]
  );

  const endDateIso = useMemo(
    () => computeEndIso(startDate, durationDays),
    [startDate, durationDays]
  );

  const selectedChannels = useMemo(() => {
    const chs = CAMPAIGN_CHANNEL_OPTIONS.filter((o) => selectedOptionIds.includes(o.id)).map(
      (o) => o.channel
    );
    return Array.from(new Set(chs));
  }, [selectedOptionIds]);

  const selectedPlatforms = useMemo(() => {
    const plats = CAMPAIGN_CHANNEL_OPTIONS.filter((o) => selectedOptionIds.includes(o.id)).map(
      (o) => o.platform
    );
    return Array.from(new Set(plats));
  }, [selectedOptionIds]);

  const estimatedPosts = useMemo(() => {
    const density = cadence === "light" ? 0.42 : cadence === "intensive" ? 0.95 : 0.65;
    const raw = Math.round(durationDays * density);
    return Math.max(Math.max(3, selectedChannels.length), Math.min(24, Math.min(raw, durationDays * 2)));
  }, [durationDays, cadence, selectedChannels.length]);

  const toggleOption = (id: string) => {
    setSelectedOptionIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev; // Keep at least 1 channel selected
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  };

  const quickTemplates = useMemo(() => {
    const pillar = brand.pillars[0]?.name || brand.category;
    const rival = brand.competitors[0]?.name || "legacy tools";
    return [
      {
        label: "Product Launch",
        name: `${brand.name} Spotlight Sprint`,
        goal: `Build launch momentum around ${brand.tokens.tagline || brand.name}: tease the core pain point, reveal the product workflow, share proof, and drive signups.`,
        days: 14,
      },
      {
        label: "Rival Counter",
        name: `Beyond ${rival}`,
        goal: `Contrast ${rival}'s category clichés with ${brand.name}'s distinct approach to ${pillar} across reels, swipeable carousels, and executive teardowns.`,
        days: 10,
      },
      {
        label: "30-Day Growth",
        name: `${brand.name} Growth Engine`,
        goal: `Full-funnel 30-day brand awareness and conversion campaign mixing entertainment, educational frameworks, and clear product CTAs.`,
        days: 30,
      },
    ];
  }, [brand]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || selectedChannels.length === 0 || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await createBrandCampaignApi(brand.id, {
        name: name.trim(),
        goal: goal.trim(),
        start_date: startDate,
        duration_days: durationDays,
        channels: selectedChannels,
        target_platforms: selectedPlatforms,
        cadence,
        posts_count: estimatedPosts,
        outro_mode: outroMode,
        outro_cta: outroMode === "none" ? "" : outroCta.trim(),
        clear_overlapping: clearOverlapping,
      });
      onCreated(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate campaign");
      setSubmitting(false);
    }
  };

  const renderKindIcon = (kind: ChannelOption["kind"]) => {
    if (kind === "video") return <Film className="w-3.5 h-3.5" />;
    if (kind === "carousel") return <Images className="w-3.5 h-3.5" />;
    if (kind === "pdf") return <FileText className="w-3.5 h-3.5" />;
    return kind === "text" ? <MessageSquare className="w-3.5 h-3.5" /> : <Newspaper className="w-3.5 h-3.5" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
      onClick={() => !submitting && onClose()}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] rounded-3xl bg-[#0F121A] border border-white/[0.12] shadow-[0_32px_100px_rgba(0,0,0,0.85)] overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] bg-[#131723] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/35 text-amber-300 flex items-center justify-center">
              <Rocket className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Plan Multi-Channel Campaign</h3>
              <p className="text-[11px] text-zinc-400">
                Choose your start date, duration &amp; channels — AI maps a cohesive campaign arc onto your calendar.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3.5 py-2.5 text-rose-200">
              {error}
            </div>
          )}

          {/* Quick Starters */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              Campaign Blueprint
            </span>
            <div className="flex flex-wrap gap-1.5">
              {quickTemplates.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => {
                    setName(tpl.name);
                    setGoal(tpl.goal);
                    setDurationDays(tpl.days);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.09] text-[11px] text-zinc-200 transition cursor-pointer"
                >
                  ✨ {tpl.label}
                </button>
              ))}
            </div>
          </div>

          {/* Name & Goal */}
          <div className="space-y-2.5">
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={`Campaign name (e.g. "${brand.name} Spring Launch" or "Product Teardown Week")`}
              className="w-full rounded-xl bg-black/50 border border-white/[0.1] focus:border-amber-400/60 focus:outline-none px-3.5 py-2.5 text-sm font-semibold text-white placeholder:text-zinc-500"
            />
            <textarea
              rows={2}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Campaign goal, key product/offer, or narrative arc (optional — uses Brand Brain DNA if left blank)"
              className="w-full rounded-xl bg-black/50 border border-white/[0.1] focus:border-amber-400/60 focus:outline-none px-3.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-500"
            />
          </div>

          {/* Date Range & Duration */}
          <div className="rounded-2xl bg-black/35 border border-white/[0.08] p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-amber-300 font-semibold">
                <CalendarIcon className="w-3.5 h-3.5" />
                Timeline &amp; Duration
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.08] text-[11px] font-mono text-zinc-200">
                {formatShortDate(startDate)} → {formatShortDate(endDateIso)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <label className="sm:col-span-5 space-y-1">
                <span className="text-[10px] font-mono uppercase text-zinc-400">Start Date</span>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-xl bg-black/55 border border-white/[0.12] px-3 py-2 text-white [color-scheme:dark]"
                />
              </label>

              <div className="sm:col-span-7 space-y-1">
                <span className="text-[10px] font-mono uppercase text-zinc-400 block">
                  Duration ({durationDays} days)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {DURATION_PRESETS.map((p) => {
                    const active = durationDays === p.days;
                    return (
                      <button
                        key={p.days}
                        type="button"
                        onClick={() => setDurationDays(p.days)}
                        className={`px-2.5 py-2 rounded-xl text-[11px] font-semibold border transition cursor-pointer ${
                          active
                            ? "bg-amber-400 text-zinc-950 border-amber-400"
                            : "bg-black/45 border-white/[0.1] text-zinc-300 hover:border-white/25"
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                  <div className="inline-flex items-center gap-1 rounded-xl bg-black/55 border border-white/[0.12] px-2 py-1.5">
                    <input
                      type="number"
                      min={2}
                      max={60}
                      value={durationDays}
                      onChange={(e) =>
                        setDurationDays(Math.max(2, Math.min(60, Number(e.target.value) || 7)))
                      }
                      className="w-10 bg-transparent text-center font-mono text-white focus:outline-none"
                    />
                    <span className="text-[10px] font-mono text-zinc-500">d</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Posting Cadence */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              {(
                [
                  { id: "light", label: "Light", hint: "~3 posts / wk" },
                  { id: "balanced", label: "Balanced", hint: "~4–5 posts / wk" },
                  { id: "intensive", label: "Intensive", hint: "Daily blitz" },
                ] as const
              ).map((c) => {
                const active = cadence === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCadence(c.id)}
                    className={`rounded-xl px-3 py-2 border text-left transition cursor-pointer ${
                      active
                        ? "bg-white/[0.1] border-amber-400/55 text-white"
                        : "bg-black/35 border-white/[0.07] text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <p className="text-xs font-bold">{c.label}</p>
                    <p className="text-[10px] text-zinc-400">{c.hint}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Channels & Content Formats Multi-Select */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                Channels &amp; Content Types ({selectedOptionIds.length} selected)
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSelectedOptionIds(CAMPAIGN_CHANNEL_OPTIONS.map((o) => o.id))}
                  className="text-zinc-400 hover:text-white cursor-pointer"
                >
                  Select All
                </button>
                <span className="text-zinc-700">·</span>
                <button
                  type="button"
                  onClick={() => setSelectedOptionIds(["ig_reel", "ig_carousel", "li_pdf"])}
                  className="text-amber-300 hover:underline cursor-pointer"
                >
                  Visual Core
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {CAMPAIGN_CHANNEL_OPTIONS.map((opt) => {
                const selected = selectedOptionIds.includes(opt.id);
                const isConnected = connectedSet.has(opt.platform);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleOption(opt.id)}
                    className={`relative rounded-xl p-2.5 border text-left transition cursor-pointer ${
                      selected
                        ? "bg-white/[0.09] border-amber-400/60 text-white shadow-[0_0_16px_rgba(245,197,24,0.12)]"
                        : "bg-black/35 border-white/[0.07] text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span
                        className="inline-flex items-center justify-center w-6 h-6 rounded-lg"
                        style={{
                          backgroundColor: `${opt.dot}22`,
                          color: opt.dot,
                        }}
                      >
                        {renderKindIcon(opt.kind)}
                      </span>
                      <div className="flex items-center gap-1">
                        {isConnected && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-emerald-400"
                            title="Connected via Zernio"
                          />
                        )}
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border ${
                            selected
                              ? "bg-amber-400 border-amber-400 text-zinc-950"
                              : "border-white/20 text-transparent"
                          }`}
                        >
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] font-bold leading-tight">{opt.label}</p>
                    <p className="text-[10px] text-zinc-400 mt-0.5 leading-snug line-clamp-1">
                      {opt.sublabel}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Outro Policy & Overlap Handling */}
          <div className="rounded-2xl bg-violet-500/[0.06] border border-violet-400/25 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-violet-300 font-bold">
                Brand Promo Outro Policy
              </span>
              <div className="inline-flex rounded-lg bg-black/50 border border-white/[0.08] p-0.5 text-[11px]">
                {(
                  [
                    { id: "smart", label: "Smart AI" },
                    { id: "all", label: "All Visuals" },
                    { id: "none", label: "Off" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setOutroMode(m.id)}
                    className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer ${
                      outroMode === m.id
                        ? "bg-violet-400 text-zinc-950"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {outroMode !== "none" && (
              <input
                value={outroCta}
                onChange={(e) => setOutroCta(e.target.value)}
                placeholder={`Campaign CTA (e.g. "Try ${brand.name} free →")`}
                className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-1.5 text-xs text-white"
              />
            )}

            <label className="flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={clearOverlapping}
                onChange={(e) => setClearOverlapping(e.target.checked)}
                className="accent-amber-400 cursor-pointer"
              />
              <span>
                Replace ungenerated planned posts inside these dates (already-generated assets are always preserved)
              </span>
            </label>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/[0.08] bg-[#111520] flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] font-mono text-zinc-400">
            Will schedule <strong className="text-white">{estimatedPosts} posts</strong> across{" "}
            <strong className="text-amber-300">{durationDays} days</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl text-xs text-zinc-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !name.trim() || selectedChannels.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs shadow-[0_0_24px_rgba(245,197,24,0.3)] transition cursor-pointer disabled:opacity-45"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Building Campaign Plan...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Generate Campaign ({estimatedPosts} Posts)</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
