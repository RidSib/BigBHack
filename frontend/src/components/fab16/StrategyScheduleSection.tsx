"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  Calendar as CalendarIcon,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Film,
  GripVertical,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  Rocket,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import PublishSocialModal from "../PublishSocialModal";
import CampaignPlannerModal from "./CampaignPlannerModal";
import { notifyZernioPublishStarted } from "../PublishInboxBell";
import {
  CarouselProject,
  ReelProject,
  ZernioAccount,
  fetchCarouselApi,
  fetchReel,
  fetchZernioStatus,
} from "../../lib/api";
import {
  BrandBrain,
  CHANNEL_META,
  ContentChannel,
  MoodId,
  ScheduledContentItem,
  deleteScheduleItemApi,
  fetchBrand,
  generateBatchApi,
  generateScheduleItemApi,
  regenerateComponentApi,
  syncBrandAutoPostApi,
  toggleBrandAutoPostApi,
  toggleScheduleItemOutroApi,
  upsertScheduleItemApi,
} from "../../lib/fab16Api";

interface StrategyScheduleSectionProps {
  brand: BrandBrain;
  focusedScheduleId: string | null;
  onUpdated: (b: BrandBrain) => void;
  onJumpToWiki: (wikiId: string) => void;
  onJumpToGraphTag: (tag: string) => void;
  onJumpToGenerated: () => void;
  onOpenCarousel?: (carouselId: string) => void;
}

const WEEKDAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];

const CHANNEL_PILLS: { id: "all" | ContentChannel; label: string; dot?: string }[] = [
  { id: "all", label: "All" },
  { id: "vectorreel", label: "Reels & Shorts", dot: "#F5C518" },
  { id: "ig_carousel", label: "IG Carousels", dot: "#F472B6" },
  { id: "linkedin_carousel", label: "LI PDF Decks", dot: "#38BDF8" },
  { id: "x_thread", label: "X", dot: "#E4E4E7" },
  { id: "reddit", label: "Reddit", dot: "#FB923C" },
  { id: "linkedin", label: "LinkedIn", dot: "#60A5FA" },
  { id: "article", label: "Article", dot: "#34D399" },
];

type PlatformKey = "instagram" | "youtube" | "linkedin" | "twitter" | "reddit" | "blog";

const MANUAL_PLATFORMS: {
  id: PlatformKey;
  label: string;
  dot: string;
  zernioPlatform?: string;
  formats: {
    channel: ContentChannel;
    label: string;
    desc: string;
    badge: string;
  }[];
}[] = [
  {
    id: "instagram",
    label: "Instagram",
    dot: "#F472B6",
    zernioPlatform: "instagram",
    formats: [
      {
        channel: "vectorreel",
        label: "Reel (9:16 Video)",
        desc: "Animated vector video + voiceover",
        badge: "VIDEO",
      },
      {
        channel: "ig_carousel",
        label: "Carousel (Images + Music)",
        desc: "Nano Banana 2.1 slides + BGM",
        badge: "SLIDES",
      },
    ],
  },
  {
    id: "youtube",
    label: "YouTube",
    dot: "#EF4444",
    zernioPlatform: "youtube",
    formats: [
      {
        channel: "vectorreel",
        label: "YouTube Short (9:16)",
        desc: "Vertical short video + voiceover",
        badge: "SHORT",
      },
    ],
  },
  {
    id: "linkedin",
    label: "LinkedIn",
    dot: "#38BDF8",
    zernioPlatform: "linkedin",
    formats: [
      {
        channel: "linkedin_carousel",
        label: "PDF Carousel Deck",
        desc: "Multi-page PDF download · no music",
        badge: "PDF",
      },
      {
        channel: "linkedin",
        label: "LinkedIn Text Post",
        desc: "Long-form thought-leadership post",
        badge: "TEXT",
      },
    ],
  },
  {
    id: "twitter",
    label: "X",
    dot: "#E4E4E7",
    zernioPlatform: "twitter",
    formats: [
      {
        channel: "x_thread",
        label: "X Thread",
        desc: "Multi-tweet hook & insight thread",
        badge: "THREAD",
      },
    ],
  },
  {
    id: "reddit",
    label: "Reddit",
    dot: "#FB923C",
    zernioPlatform: "reddit",
    formats: [
      {
        channel: "reddit",
        label: "Community Post",
        desc: "Native subreddit discussion post",
        badge: "POST",
      },
    ],
  },
  {
    id: "blog",
    label: "Blog",
    dot: "#34D399",
    formats: [
      {
        channel: "article",
        label: "Editorial Article",
        desc: "Long-form SEO & authority article",
        badge: "ARTICLE",
      },
    ],
  },
];

function resolvePlatformForItem(
  channel?: ContentChannel,
  targetPlatform?: string | null
): PlatformKey {
  const norm = (targetPlatform || "").toLowerCase();
  if (norm) {
    const matched = MANUAL_PLATFORMS.find(
      (p) => p.id === norm && (!channel || p.formats.some((f) => f.channel === channel))
    );
    if (matched) return matched.id;
  }
  switch (channel) {
    case "ig_carousel":
      return "instagram";
    case "linkedin_carousel":
    case "linkedin":
      return "linkedin";
    case "x_thread":
      return "twitter";
    case "reddit":
      return "reddit";
    case "article":
      return "blog";
    case "vectorreel":
    default:
      return norm === "youtube" ? "youtube" : "instagram";
  }
}

const CHANNEL_BEST_PRACTICES: Record<
  ContentChannel,
  {
    cadence: string;
    bestDays: string;
    peakTimes: string[];
    rationale: string;
  }
> = {
  vectorreel: {
    cadence: "3–5× / wk",
    bestDays: "Tue · Thu · Sat · Sun",
    peakTimes: ["18:00", "12:00", "19:30"],
    rationale: "Instagram Reels & YouTube Shorts peak on lunch scroll & evening wind-down.",
  },
  ig_carousel: {
    cadence: "3–4× / wk",
    bestDays: "Mon · Wed · Fri · Sun",
    peakTimes: ["11:30", "17:30", "20:00"],
    rationale: "Swipeable IG carousels (memes, comics, image stories + music) drive peak saves mid-morning & evening.",
  },
  linkedin_carousel: {
    cadence: "2–3× / wk",
    bestDays: "Tue · Wed · Thu",
    peakTimes: ["08:30", "10:30", "12:00"],
    rationale: "LinkedIn PDF document carousels earn peak saves & comments Tue–Thu morning with prominent hook copy.",
  },
  x_thread: {
    cadence: "3–5× / wk",
    bestDays: "Tue · Wed · Thu",
    peakTimes: ["09:00", "12:30", "17:00"],
    rationale: "Threads perform best during morning news check & lunch.",
  },
  linkedin: {
    cadence: "2–3× / wk",
    bestDays: "Tue · Wed · Thu",
    peakTimes: ["08:30", "10:30", "12:00"],
    rationale: "Workday start & mid-morning breaks; avoid weekends.",
  },
  reddit: {
    cadence: "1–2× / wk",
    bestDays: "Thu · Fri · Sun",
    peakTimes: ["10:00", "14:00", "18:00"],
    rationale: "Late morning or EU afternoon / US East morning overlap.",
  },
  article: {
    cadence: "1–2× / wk",
    bestDays: "Tue · Wed",
    peakTimes: ["09:30", "11:00"],
    rationale: "Deep-read essays earn highest saves mid-morning Tue–Wed.",
  },
};

const CHANNEL_ZERNIO_PLATFORMS: Record<ContentChannel, string[]> = {
  vectorreel: [
    "instagram",
    "youtube",
    "tiktok",
    "linkedin",
    "twitter",
    "facebook",
    "threads",
    "bluesky",
    "pinterest",
  ],
  ig_carousel: [
    "instagram",
    "facebook",
    "threads",
    "linkedin",
  ],
  linkedin_carousel: ["linkedin"],
  x_thread: ["twitter"],
  linkedin: ["linkedin"],
  reddit: ["reddit"],
  article: ["linkedin", "twitter", "bluesky", "threads"],
};

const PLATFORM_SHORT: Record<string, string> = {
  tiktok: "TT",
  youtube: "YT",
  instagram: "IG",
  linkedin: "IN",
  twitter: "X",
  threads: "TH",
  bluesky: "BS",
  facebook: "FB",
  pinterest: "PI",
  reddit: "RD",
};

const PLATFORM_NAME: Record<string, string> = {
  tiktok: "TikTok",
  youtube: "YouTube",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  twitter: "X",
  threads: "Threads",
  bluesky: "Bluesky",
  facebook: "Facebook",
  pinterest: "Pinterest",
  reddit: "Reddit",
};

function toLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseIsoDateLocal(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function addDays(d: Date, delta: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta);
}

function getMondayOfWeek(d: Date): Date {
  const day = d.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(d, diff);
}

function formatReadableDate(iso: string | null | undefined): string {
  const d = parseIsoDateLocal(iso);
  if (!d) return "Unscheduled";
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function formatMonthYear(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

interface CalendarCell {
  iso: string;
  date: Date;
  dayNum: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isPast: boolean;
  monthShort: string;
}

export default function StrategyScheduleSection({
  brand,
  focusedScheduleId,
  onUpdated,
  onJumpToWiki,
  onJumpToGraphTag,
  onJumpToGenerated,
  onOpenCarousel,
}: StrategyScheduleSectionProps) {
  const todayDate = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);
  const todayIso = useMemo(() => toLocalIsoDate(todayDate), [todayDate]);

  const [calendarMode, setCalendarMode] = useState<"4weeks" | "month" | "week">("4weeks");
  const [cursorDate, setCursorDate] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  });
  const [channelFilter, setChannelFilter] = useState<"all" | ContentChannel>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "planned" | "generated" | "postable">("all");
  const [showBestPractices, setShowBestPractices] = useState(false);

  // Connected social connectors (Zernio) for postability color-coding
  const [connectedAccounts, setConnectedAccounts] = useState<ZernioAccount[]>([]);
  const [connectorsLoaded, setConnectorsLoaded] = useState(false);

  // Auto-Post toggle state (OFF by default)
  const [autoPostBusy, setAutoPostBusy] = useState(false);
  const [autoPostSyncBusy, setAutoPostSyncBusy] = useState(false);

  // Drag-and-drop state
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [dragOverDateIso, setDragOverDateIso] = useState<string | null>(null);
  const [optimisticMoves, setOptimisticMoves] = useState<Record<string, string>>({});

  // Selection Mode & Parallel Batch State
  const [selectionMode, setSelectionMode] = useState<boolean>(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const [singleRunningId, setSingleRunningId] = useState<string | null>(null);
  const [regenBusy, setRegenBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone?: "emerald" | "amber" | "rose"; showGallery?: boolean } | null>(null);

  // Live background Reel & Carousel statuses so calendar cards stay yellow while rendering
  const [liveReels, setLiveReels] = useState<Record<string, ReelProject>>({});
  const [liveCarousels, setLiveCarousels] = useState<Record<string, CarouselProject>>({});

  // Slide-over Inspector / Editor for a single scheduled item
  const [activeItemId, setActiveItemId] = useState<string | null>(focusedScheduleId);
  const [publishingItem, setPublishingItem] = useState<ScheduledContentItem | null>(null);
  const [editingItem, setEditingItem] = useState<Partial<ScheduledContentItem> | null>(null);
  const [campaignModalOpen, setCampaignModalOpen] = useState(false);
  const [savingItem, setSavingItem] = useState(false);
  const [outroBusyId, setOutroBusyId] = useState<string | null>(null);
  const [inspectorOutroCta, setInspectorOutroCta] = useState("");

  const trackedJobKey = useMemo(() => {
    const rIds = brand.schedule
      .map((s) => s.draft?.reel_id)
      .filter((id): id is string => Boolean(id));
    const cIds = brand.schedule
      .map((s) => s.draft?.carousel_id)
      .filter((id): id is string => Boolean(id));
    return `${Array.from(new Set(rIds)).join(",")}|${Array.from(new Set(cIds)).join(",")}`;
  }, [brand.schedule]);

  // Fetch initial real statuses for linked reels/carousels
  useEffect(() => {
    const [rRaw, cRaw] = trackedJobKey.split("|");
    const rIds = rRaw ? rRaw.split(",").filter(Boolean) : [];
    const cIds = cRaw ? cRaw.split(",").filter(Boolean) : [];
    if (rIds.length === 0 && cIds.length === 0) return;
    let cancelled = false;

    const loadJobs = async () => {
      const [rRes, cRes] = await Promise.all([
        Promise.allSettled(rIds.map((id) => fetchReel(id))),
        Promise.allSettled(cIds.map((id) => fetchCarouselApi(id))),
      ]);
      if (cancelled) return;
      if (rIds.length > 0) {
        setLiveReels((prev) => {
          const next = { ...prev };
          rRes.forEach((res) => {
            if (res.status === "fulfilled" && res.value?.id) next[res.value.id] = res.value;
          });
          return next;
        });
      }
      if (cIds.length > 0) {
        setLiveCarousels((prev) => {
          const next = { ...prev };
          cRes.forEach((res) => {
            if (res.status === "fulfilled" && res.value?.id) next[res.value.id] = res.value;
          });
          return next;
        });
      }
    };
    loadJobs();
    return () => {
      cancelled = true;
    };
  }, [trackedJobKey]);

  // Poll every 2.5s while any scheduled reel/carousel is still generating
  useEffect(() => {
    const inFlightReelIds = new Set<string>();
    const inFlightCarIds = new Set<string>();
    for (const s of brand.schedule) {
      if (s.draft?.reel_id) {
        const r = liveReels[s.draft.reel_id];
        if (s.status === "generating" || (r && !["ready", "error"].includes(r.status))) {
          inFlightReelIds.add(s.draft.reel_id);
        }
      }
      if (s.draft?.carousel_id) {
        const c = liveCarousels[s.draft.carousel_id];
        if (s.status === "generating" || (c && !["ready", "error"].includes(c.status))) {
          inFlightCarIds.add(s.draft.carousel_id);
        }
      }
    }
    if (inFlightReelIds.size === 0 && inFlightCarIds.size === 0) return;

    const timer = window.setInterval(async () => {
      let anyFinished = false;
      const rArr = Array.from(inFlightReelIds);
      const cArr = Array.from(inFlightCarIds);
      const [rRes, cRes] = await Promise.all([
        Promise.allSettled(rArr.map((id) => fetchReel(id))),
        Promise.allSettled(cArr.map((id) => fetchCarouselApi(id))),
      ]);
      if (rArr.length > 0) {
        setLiveReels((prev) => {
          const next = { ...prev };
          rRes.forEach((res) => {
            if (res.status === "fulfilled" && res.value?.id) {
              next[res.value.id] = res.value;
              if (["ready", "error"].includes(res.value.status)) anyFinished = true;
            }
          });
          return next;
        });
      }
      if (cArr.length > 0) {
        setLiveCarousels((prev) => {
          const next = { ...prev };
          cRes.forEach((res) => {
            if (res.status === "fulfilled" && res.value?.id) {
              next[res.value.id] = res.value;
              if (["ready", "error"].includes(res.value.status)) anyFinished = true;
            }
          });
          return next;
        });
      }
      if (anyFinished) {
        fetchBrand(brand.id).then(onUpdated).catch(() => {});
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [brand.id, brand.schedule, liveReels, liveCarousels, onUpdated]);

  const getItemGenState = useCallback(
    (
      item: ScheduledContentItem
    ): {
      state: "planned" | "generating" | "ready";
      pct: number | null;
      message: string | null;
    } => {
      const isActiveClick =
        singleRunningId === item.id || (batchRunning && selectedIds.includes(item.id));
      const linkedReel = item.draft?.reel_id ? liveReels[item.draft.reel_id] : undefined;
      const linkedCar = item.draft?.carousel_id
        ? liveCarousels[item.draft.carousel_id]
        : undefined;

      if (linkedReel) {
        if (!["ready", "error"].includes(linkedReel.status)) {
          return {
            state: "generating",
            pct: linkedReel.progress_pct ?? null,
            message: linkedReel.progress_message || "Rendering VectorReel...",
          };
        }
        if (linkedReel.status === "error") {
          return { state: "planned", pct: null, message: linkedReel.error || null };
        }
        return { state: "ready", pct: 100, message: null };
      }

      if (linkedCar) {
        if (!["ready", "error"].includes(linkedCar.status)) {
          return {
            state: "generating",
            pct: linkedCar.progress_pct ?? null,
            message: linkedCar.progress_message || "Generating slides with Nano Banana 2.1...",
          };
        }
        if (linkedCar.status === "error") {
          return { state: "planned", pct: null, message: linkedCar.error || null };
        }
        return { state: "ready", pct: 100, message: null };
      }

      if (isActiveClick || item.status === "generating") {
        return {
          state: "generating",
          pct: null,
          message:
            item.channel === "vectorreel"
              ? "Launching VectorReel pipeline..."
              : item.channel === "linkedin_carousel"
              ? "Launching LinkedIn PDF Carousel..."
              : item.channel === "ig_carousel"
              ? "Launching Nano Banana 2.1 Carousel..."
              : "Writing on-brand draft...",
        };
      }

      if (item.draft) {
        return { state: "ready", pct: 100, message: null };
      }

      return { state: "planned", pct: null, message: null };
    },
    [singleRunningId, batchRunning, selectedIds, liveReels, liveCarousels]
  );

  const loadConnectedAccounts = useCallback(async () => {
    try {
      const status = await fetchZernioStatus();
      setConnectedAccounts((status.accounts || []).filter((a) => a.is_active !== false));
    } catch {
      setConnectedAccounts([]);
    } finally {
      setConnectorsLoaded(true);
    }
  }, []);

  useEffect(() => {
    loadConnectedAccounts();
  }, [loadConnectedAccounts]);

  const getMatchingAccounts = useCallback(
    (channel: ContentChannel): ZernioAccount[] => {
      const allowed = CHANNEL_ZERNIO_PLATFORMS[channel] || [];
      const matched: ZernioAccount[] = [];
      const seen = new Set<string>();
      for (const plat of allowed) {
        for (const acc of connectedAccounts) {
          const p = (acc.platform || "").toLowerCase();
          if (p === plat && !seen.has(p)) {
            matched.push(acc);
            seen.add(p);
          }
        }
      }
      return matched;
    },
    [connectedAccounts]
  );

  // Normalize effective scheduled_date + scheduled_time for every item (applying optimistic drag moves immediately)
  const resolvedDateMap = useMemo(() => {
    const map: Record<string, { iso: string; time: string }> = {};
    const mondayThisWeek = getMondayOfWeek(todayDate);
    brand.schedule.forEach((item, idx) => {
      const optIso = optimisticMoves[item.id];
      let iso = optIso || (parseIsoDateLocal(item.scheduled_date) ? item.scheduled_date!.slice(0, 10) : "");
      if (!iso) {
        const offsetDays = Math.max(0, (item.month_day || idx + 1) - 1);
        let d = addDays(mondayThisWeek, offsetDays);
        if (toLocalIsoDate(d) < todayIso) d = addDays(todayDate, idx % 14);
        iso = toLocalIsoDate(d);
      }
      const bp = CHANNEL_BEST_PRACTICES[item.channel] || CHANNEL_BEST_PRACTICES.x_thread;
      const time =
        item.scheduled_time && /^\d{2}:\d{2}$/.test(item.scheduled_time)
          ? item.scheduled_time
          : bp.peakTimes[idx % bp.peakTimes.length];
      map[item.id] = { iso, time };
    });
    return map;
  }, [brand.schedule, optimisticMoves, todayDate, todayIso]);

  // Jump calendar view if focusedScheduleId is passed from Knowledge Graph
  useEffect(() => {
    if (focusedScheduleId) {
      setActiveItemId(focusedScheduleId);
      const entry = resolvedDateMap[focusedScheduleId];
      const d = parseIsoDateLocal(entry?.iso);
      if (d) setCursorDate(d);
    }
  }, [focusedScheduleId, resolvedDateMap]);

  const filteredItems = useMemo(() => {
    return brand.schedule.filter((item) => {
      if (channelFilter !== "all" && item.channel !== channelFilter) return false;
      const g = getItemGenState(item).state;
      if (statusFilter === "planned" && g !== "planned") return false;
      if (statusFilter === "generated" && g !== "ready") return false;
      if (statusFilter === "postable" && getMatchingAccounts(item.channel).length === 0) return false;
      return true;
    });
  }, [brand.schedule, channelFilter, statusFilter, getMatchingAccounts, getItemGenState]);

  // Build real calendar cells (Monday-first)
  const calendarCells = useMemo<CalendarCell[]>(() => {
    const cells: CalendarCell[] = [];
    if (calendarMode === "week") {
      const start = getMondayOfWeek(cursorDate);
      for (let i = 0; i < 7; i++) {
        const d = addDays(start, i);
        const iso = toLocalIsoDate(d);
        cells.push({
          iso,
          date: d,
          dayNum: d.getDate(),
          inCurrentMonth: true,
          isToday: iso === todayIso,
          isPast: iso < todayIso,
          monthShort: d.toLocaleDateString("en-US", { month: "short" }),
        });
      }
      return cells;
    }

    if (calendarMode === "4weeks") {
      const start = getMondayOfWeek(cursorDate);
      for (let i = 0; i < 28; i++) {
        const d = addDays(start, i);
        const iso = toLocalIsoDate(d);
        cells.push({
          iso,
          date: d,
          dayNum: d.getDate(),
          inCurrentMonth: true,
          isToday: iso === todayIso,
          isPast: iso < todayIso,
          monthShort: d.toLocaleDateString("en-US", { month: "short" }),
        });
      }
      return cells;
    }

    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const lastOfMonth = new Date(year, month + 1, 0);
    const gridStart = getMondayOfWeek(firstOfMonth);
    const lastDayOfWeek = lastOfMonth.getDay(); // 0=Sun..6=Sat
    const trailingDays = lastDayOfWeek === 0 ? 0 : 7 - lastDayOfWeek;
    const gridEnd = addDays(lastOfMonth, trailingDays);

    let curr = gridStart;
    while (curr <= gridEnd) {
      const iso = toLocalIsoDate(curr);
      cells.push({
        iso,
        date: curr,
        dayNum: curr.getDate(),
        inCurrentMonth: curr.getMonth() === month,
        isToday: iso === todayIso,
        isPast: iso < todayIso,
        monthShort: curr.toLocaleDateString("en-US", { month: "short" }),
      });
      curr = addDays(curr, 1);
    }
    return cells;
  }, [calendarMode, cursorDate, todayIso]);

  const itemsByIso = useMemo(() => {
    const map: Record<string, ScheduledContentItem[]> = {};
    for (const item of filteredItems) {
      const resolved = resolvedDateMap[item.id];
      if (!resolved) continue;
      if (!map[resolved.iso]) map[resolved.iso] = [];
      map[resolved.iso].push(item);
    }
    // Sort within each day chronologically by scheduled_time
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) =>
        (resolvedDateMap[a.id]?.time || "12:00").localeCompare(resolvedDateMap[b.id]?.time || "12:00")
      );
    }
    return map;
  }, [filteredItems, resolvedDateMap]);

  const postableStats = useMemo(() => {
    let postableTotal = 0;
    let postableGenerated = 0;
    let autoQueued = 0;
    for (const item of brand.schedule) {
      const matched = getMatchingAccounts(item.channel);
      if (matched.length > 0) {
        postableTotal += 1;
        if (item.draft) postableGenerated += 1;
      }
      if (item.auto_posted_zernio_id) autoQueued += 1;
    }
    return { postableTotal, postableGenerated, autoQueued };
  }, [brand.schedule, getMatchingAccounts]);

  const activeItem = useMemo(
    () => brand.schedule.find((s) => s.id === activeItemId) || null,
    [brand.schedule, activeItemId]
  );

  useEffect(() => {
    if (activeItem) {
      setInspectorOutroCta(activeItem.outro_cta || `Explore ${brand.name}`);
    }
  }, [activeItem?.id, activeItem?.outro_cta, brand.name]);

  const handleToggleItemOutro = async (
    item: ScheduledContentItem,
    nextEnabled: boolean,
    customCta?: string
  ) => {
    setOutroBusyId(item.id);
    try {
      const updated = await toggleScheduleItemOutroApi(brand.id, item.id, {
        include_outro: nextEnabled,
        outro_cta: (customCta ?? item.outro_cta ?? `Explore ${brand.name}`).trim(),
      });
      onUpdated(updated);
      if (item.draft?.reel_id) {
        fetchReel(item.draft.reel_id)
          .then((r) => setLiveReels((prev) => ({ ...prev, [r.id]: r })))
          .catch(() => {});
      }
      if (item.draft?.carousel_id) {
        fetchCarouselApi(item.draft.carousel_id)
          .then((c) => setLiveCarousels((prev) => ({ ...prev, [c.id]: c })))
          .catch(() => {});
      }
      setNotice({
        text: nextEnabled
          ? `Brand Outro ON for "${item.title}"${item.draft ? " (applied live to generated asset)" : ""}.`
          : `Brand Outro removed from "${item.title}"${item.draft ? " (removed from generated asset)" : ""}.`,
        tone: nextEnabled ? "emerald" : "amber",
      });
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : "Could not toggle Outro",
        tone: "rose",
      });
    } finally {
      setOutroBusyId(null);
    }
  };

  const navigateCalendar = (dir: -1 | 1 | 0) => {
    if (dir === 0) {
      setCursorDate(todayDate);
      return;
    }
    if (calendarMode === "week") {
      setCursorDate((prev) => addDays(prev, dir * 7));
    } else if (calendarMode === "4weeks") {
      setCursorDate((prev) => addDays(prev, dir * 28));
    } else {
      setCursorDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + dir, 1));
    }
  };

  const rangeLabel = useMemo(() => {
    if (calendarMode === "month") return formatMonthYear(cursorDate);
    const start = getMondayOfWeek(cursorDate);
    const end = addDays(start, calendarMode === "week" ? 6 : 27);
    const sTxt = start.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const eTxt = end.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    return `${sTxt} – ${eTxt}`;
  }, [calendarMode, cursorDate]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectScope = (scope: "visible" | "all" | "clear") => {
    if (scope === "clear") {
      setSelectedIds([]);
      return;
    }
    setSelectionMode(true);
    if (scope === "visible") {
      const visibleIsoSet = new Set(calendarCells.map((c) => c.iso));
      const visIds = filteredItems
        .filter((i) => visibleIsoSet.has(resolvedDateMap[i.id]?.iso || ""))
        .map((i) => i.id);
      setSelectedIds(visIds);
    } else {
      setSelectedIds(brand.schedule.map((i) => i.id));
    }
  };

  const handleBatchGenerate = async () => {
    if (selectedIds.length === 0) return;
    setBatchRunning(true);
    setNotice(null);
    try {
      const res = await generateBatchApi(brand.id, selectedIds);
      onUpdated(res.brand);
      const stillRendering = res.brand.schedule.filter(
        (s) => res.succeeded.includes(s.id) && s.status === "generating"
      ).length;
      setNotice({
        text:
          stillRendering > 0
            ? `Started generating ${res.succeeded.length} item${res.succeeded.length === 1 ? "" : "s"} — yellow cards turn green as each finishes.`
            : `Generated ${res.succeeded.length} item${res.succeeded.length === 1 ? "" : "s"} in parallel.`,
        tone: stillRendering > 0 ? "amber" : "emerald",
        showGallery: stillRendering < res.succeeded.length,
      });
      setSelectedIds([]);
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : "Batch failed",
        tone: "rose",
      });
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

  const handleToggleAutoPost = async () => {
    const nextEnabled = !brand.auto_post_enabled;
    setAutoPostBusy(true);
    setNotice(null);
    try {
      const res = await toggleBrandAutoPostApi(brand.id, nextEnabled);
      onUpdated(res.brand);
      if (nextEnabled) {
        if (res.queued_items.some((q) => q.mode === "publish_now")) {
          notifyZernioPublishStarted();
        }
        const parts: string[] = [];
        if (res.scheduled_count > 0) {
          parts.push(`queued ${res.scheduled_count} postable item${res.scheduled_count === 1 ? "" : "s"} to Zernio`);
        } else if (res.already_queued > 0) {
          parts.push(`${res.already_queued} item${res.already_queued === 1 ? "" : "s"} already queued`);
        } else {
          parts.push("ready — postable items will auto-schedule when generated");
        }
        if (res.skipped_not_generated > 0) {
          parts.push(`${res.skipped_not_generated} awaiting generation`);
        }
        if (res.skipped_unconnected > 0) {
          parts.push(`${res.skipped_unconnected} without connector`);
        }
        setNotice({
          text: `Auto-Post ON · ${parts.join(" · ")}${res.errors.length ? ` · Note: ${res.errors[0]}` : ""}`,
          tone: res.errors.length > 0 && res.scheduled_count === 0 ? "amber" : "emerald",
        });
      } else {
        setNotice({
          text: "Auto-Post OFF · New items will stay manual until switched back on.",
          tone: "amber",
        });
      }
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : "Failed to toggle Auto-Post",
        tone: "rose",
      });
    } finally {
      setAutoPostBusy(false);
    }
  };

  const handleSyncAutoPost = async () => {
    setAutoPostSyncBusy(true);
    setNotice(null);
    try {
      const res = await syncBrandAutoPostApi(brand.id);
      onUpdated(res.brand);
      if (res.queued_items.some((q) => q.mode === "publish_now")) {
        notifyZernioPublishStarted();
      }
      setNotice({
        text:
          res.scheduled_count > 0
            ? `Auto-Post synced · Queued ${res.scheduled_count} new postable item${res.scheduled_count === 1 ? "" : "s"} at scheduled time.`
            : `Auto-Post up to date (${res.already_queued} queued · ${res.skipped_not_generated} awaiting generation).`,
        tone: "emerald",
      });
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : "Auto-Post sync failed",
        tone: "rose",
      });
    } finally {
      setAutoPostSyncBusy(false);
    }
  };

  const handleDropOnDate = async (targetIso: string, e: React.DragEvent) => {
    e.preventDefault();
    const itemId = e.dataTransfer.getData("text/plain") || draggingItemId;
    setDraggingItemId(null);
    setDragOverDateIso(null);
    if (!itemId) return;

    const item = brand.schedule.find((s) => s.id === itemId);
    if (!item) return;
    const current = resolvedDateMap[item.id];
    if (current?.iso === targetIso) return;

    const keepTime = current?.time || CHANNEL_BEST_PRACTICES[item.channel]?.peakTimes[0] || "12:00";
    // Optimistically move immediately so DnD feels instant
    setOptimisticMoves((prev) => ({ ...prev, [item.id]: targetIso }));
    try {
      const updated = await upsertScheduleItemApi(brand.id, {
        ...item,
        scheduled_date: targetIso,
        scheduled_time: keepTime,
      });
      onUpdated(updated);
      setNotice({
        text: `Moved "${item.title}" → ${formatReadableDate(targetIso)} at ${keepTime}`,
        tone: "emerald",
      });
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : "Failed to move post",
        tone: "rose",
      });
    } finally {
      setOptimisticMoves((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const openNewItemModal = (prefillIso?: string) => {
    const ch: ContentChannel = "vectorreel";
    const bp = CHANNEL_BEST_PRACTICES[ch];
    setEditingItem({
      channel: ch,
      target_platform: "instagram",
      scheduled_date: prefillIso || todayIso,
      scheduled_time: bp.peakTimes[0],
      title: "",
      hook: "",
      generation_prompt: "",
      mood: brand.tokens.motion_sonic.voice_mood,
      target_subreddit: "",
      tags: [brand.pillars[0]?.tags[0] || "craft"],
      wiki_links: ["wiki:voice-and-language", "wiki:channels"],
    });
  };

  const openEditItemModal = (item: ScheduledContentItem) => {
    const resolved = resolvedDateMap[item.id];
    setEditingItem({
      ...item,
      target_platform: resolvePlatformForItem(item.channel, item.target_platform),
      scheduled_date: resolved?.iso || todayIso,
      scheduled_time: resolved?.time || CHANNEL_BEST_PRACTICES[item.channel].peakTimes[0],
    });
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem?.title?.trim()) return;
    setSavingItem(true);
    try {
      const ch = (editingItem.channel || "x_thread") as ContentChannel;
      const targetPlatform = resolvePlatformForItem(ch, editingItem.target_platform);
      const updated = await upsertScheduleItemApi(brand.id, {
        ...editingItem,
        title: editingItem.title.trim(),
        channel: ch,
        target_platform: targetPlatform,
        scheduled_date: editingItem.scheduled_date || todayIso,
        scheduled_time: editingItem.scheduled_time || CHANNEL_BEST_PRACTICES[ch].peakTimes[0],
      });
      onUpdated(updated);
      setEditingItem(null);
      setNotice({
        text: `Saved "${editingItem.title.trim()}" (${CHANNEL_META[ch].label}) for ${formatReadableDate(editingItem.scheduled_date || todayIso)} at ${editingItem.scheduled_time || CHANNEL_BEST_PRACTICES[ch].peakTimes[0]}`,
        tone: "emerald",
      });
    } finally {
      setSavingItem(false);
    }
  };

  const editingBestPractice = editingItem
    ? CHANNEL_BEST_PRACTICES[(editingItem.channel || "x_thread") as ContentChannel]
    : null;

  const connectedPlatformLabels = useMemo(() => {
    const uniq = Array.from(new Set(connectedAccounts.map((a) => (a.platform || "").toLowerCase())));
    return uniq.map((p) => PLATFORM_NAME[p] || p);
  }, [connectedAccounts]);

  return (
    <div className="space-y-3.5">
      {/* Main Calendar & Auto-Post Toolbar */}
      <div className="rounded-2xl bg-[#0E1118] border border-white/[0.08] p-3 flex flex-wrap items-center justify-between gap-3">
        {/* Left: Real Calendar Navigation + Month/Week Switch */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl bg-black/50 border border-white/[0.08] p-0.5">
            <button
              type="button"
              onClick={() => navigateCalendar(-1)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.07] transition cursor-pointer"
              title={calendarMode === "month" ? "Previous month" : "Previous week"}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="px-2.5 text-xs font-bold text-white min-w-[132px] text-center flex items-center justify-center gap-1.5">
              <CalendarIcon className="w-3.5 h-3.5 text-amber-400" />
              <span>{rangeLabel}</span>
            </div>
            <button
              type="button"
              onClick={() => navigateCalendar(1)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.07] transition cursor-pointer"
              title={calendarMode === "month" ? "Next month" : "Next week"}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigateCalendar(0)}
            className="px-2.5 py-1.5 rounded-xl bg-amber-400/12 hover:bg-amber-400/20 border border-amber-400/35 text-[11px] font-semibold text-amber-300 transition cursor-pointer"
          >
            Today
          </button>

          <div className="inline-flex rounded-xl bg-black/50 border border-white/[0.08] p-0.5 text-xs">
            {(
              [
                { id: "4weeks", label: "4 Weeks" },
                { id: "month", label: "Month" },
                { id: "week", label: "Week" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setCalendarMode(m.id)}
                className={`px-2.5 py-1 rounded-lg font-medium transition cursor-pointer ${
                  calendarMode === m.id
                    ? "bg-white/[0.12] text-white"
                    : "text-zinc-500 hover:text-zinc-200"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="h-5 w-px bg-white/[0.08] hidden sm:block" />

          {/* Channel & Status Filters */}
          <div className="flex flex-wrap items-center gap-1">
            {CHANNEL_PILLS.map((p) => {
              const active = channelFilter === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setChannelFilter(p.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border transition cursor-pointer ${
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
            onChange={(e) =>
              setStatusFilter(e.target.value as "all" | "planned" | "generated" | "postable")
            }
            className="rounded-xl bg-black/45 border border-white/[0.08] px-2.5 py-1.5 text-[11px] text-zinc-300"
          >
            <option value="all" className="bg-zinc-900">All Items</option>
            <option value="postable" className="bg-zinc-900">Postable Only</option>
            <option value="planned" className="bg-zinc-900">Planned Only</option>
            <option value="generated" className="bg-zinc-900">Generated Only</option>
          </select>
        </div>

        {/* Right: Auto-Post Switch + Selection/Generate + Add/Regenerate */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Auto-Post Switch (OFF by default) */}
          <div
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border transition ${
              brand.auto_post_enabled
                ? "bg-emerald-500/12 border-emerald-400/45 text-emerald-200"
                : "bg-black/45 border-white/[0.1] text-zinc-300"
            }`}
            title="When ON, all postable generated content is automatically scheduled & posted via connected social accounts at its scheduled date and time."
          >
            <Zap
              className={`w-3.5 h-3.5 ${
                brand.auto_post_enabled ? "text-emerald-400" : "text-zinc-500"
              }`}
            />
            <span className="text-[11px] font-semibold">Auto-Post</span>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(brand.auto_post_enabled)}
              aria-label="Toggle Auto-Post"
              disabled={autoPostBusy}
              onClick={handleToggleAutoPost}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition cursor-pointer disabled:opacity-50 ${
                brand.auto_post_enabled
                  ? "bg-emerald-500 border-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.45)]"
                  : "bg-zinc-800 border-white/15"
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition ${
                  brand.auto_post_enabled ? "translate-x-4" : "translate-x-0.5"
                }`}
              />
            </button>
            <span
              className={`text-[10px] font-mono uppercase font-bold ${
                brand.auto_post_enabled ? "text-emerald-300" : "text-zinc-500"
              }`}
            >
              {autoPostBusy ? "..." : brand.auto_post_enabled ? "ON" : "OFF"}
            </span>
            {brand.auto_post_enabled && (
              <button
                type="button"
                disabled={autoPostSyncBusy || autoPostBusy}
                onClick={handleSyncAutoPost}
                className="ml-0.5 px-1.5 py-0.5 rounded-md bg-emerald-400/20 hover:bg-emerald-400/30 text-[10px] font-mono text-emerald-200 cursor-pointer"
                title="Queue any newly generated postable items now"
              >
                {autoPostSyncBusy ? "Syncing..." : "Sync"}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectionMode((v) => !v);
              if (selectionMode) setSelectedIds([]);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] border transition cursor-pointer ${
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
            <span>Select</span>
          </button>

          {selectionMode && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => selectScope("visible")}
                className="px-2 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] text-zinc-300 cursor-pointer"
              >
                In View
              </button>
              <button
                type="button"
                onClick={() => selectScope("all")}
                className="px-2 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] text-zinc-300 cursor-pointer"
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
          )}

          {selectedIds.length > 0 && (
            <button
              type="button"
              disabled={batchRunning}
              onClick={handleBatchGenerate}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs shadow-[0_0_22px_rgba(245,197,24,0.28)] transition disabled:opacity-35 cursor-pointer"
            >
              {batchRunning ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Generating {selectedIds.length}...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Generate {selectedIds.length}</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => openNewItemModal(todayIso)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs text-zinc-200 cursor-pointer"
            title="Add scheduled post (choose platform & content type)"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Add Post</span>
          </button>

          <button
            type="button"
            onClick={() => setCampaignModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-400/20 via-amber-400/15 to-violet-500/20 hover:from-amber-400/30 hover:to-violet-500/30 border border-amber-400/40 text-xs font-semibold text-amber-200 shadow-[0_0_16px_rgba(245,197,24,0.14)] transition cursor-pointer"
            title="Plan a multi-day campaign across chosen channels, start date & duration"
          >
            <Rocket className="w-3.5 h-3.5 text-amber-300" />
            <span>Plan Campaign</span>
          </button>

          <button
            type="button"
            disabled={regenBusy}
            onClick={async () => {
              setRegenBusy(true);
              try {
                onUpdated(await regenerateComponentApi(brand.id, { kind: "schedule" }));
                setNotice({
                  text: "Regenerated 4-week schedule with channel best-practice dates & peak times.",
                  tone: "emerald",
                });
              } finally {
                setRegenBusy(false);
              }
            }}
            className="p-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-400 hover:text-white cursor-pointer"
            title="Regenerate full best-practice schedule"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${regenBusy ? "animate-spin text-amber-400" : ""}`} />
          </button>
        </div>
      </div>

      {/* Status Box Color + Postability Dot Legend + Best-Practice Timing Toggle */}
      <div className="rounded-xl bg-[#0C0F16] border border-white/[0.06] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-3.5">
          {/* Card fill state legend */}
          <span className="inline-flex items-center gap-1.5 text-zinc-400">
            <span className="w-3 h-3 rounded-[4px] bg-[#121620] border border-white/20" />
            <span>Not generated</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-300 font-medium">
            <span className="w-3 h-3 rounded-[4px] bg-amber-400/20 border border-amber-400/70" />
            <span>Generating</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
            <span className="w-3 h-3 rounded-[4px] bg-emerald-500/18 border border-emerald-400/60" />
            <span>Generated</span>
          </span>

          <span className="text-white/15 hidden sm:inline">|</span>

          {/* Postability dot legend */}
          <span className="inline-flex items-center gap-1.5 text-zinc-300">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]" />
            <span>
              Postable ({postableStats.postableTotal})
              {connectorsLoaded && connectedPlatformLabels.length > 0
                ? ` · ${connectedPlatformLabels.join(", ")}`
                : ""}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-zinc-500">
            <span className="w-2 h-2 rounded-full bg-rose-500" />
            <span>No Connector ({brand.schedule.length - postableStats.postableTotal})</span>
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowBestPractices((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] transition cursor-pointer ${
            showBestPractices
              ? "bg-amber-400/15 border-amber-400/35 text-amber-300"
              : "bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-white"
          }`}
        >
          <Info className="w-3 h-3" />
          <span>Best-Practice Cadence & Times</span>
        </button>
      </div>

      {showBestPractices && (
        <div className="rounded-2xl bg-[#0F131C] border border-amber-400/20 p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
          {(Object.keys(CHANNEL_BEST_PRACTICES) as ContentChannel[]).map((ch) => {
            const bp = CHANNEL_BEST_PRACTICES[ch];
            const cm = CHANNEL_META[ch];
            const matched = getMatchingAccounts(ch);
            return (
              <div
                key={ch}
                className="rounded-xl bg-black/40 border border-white/[0.07] p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold"
                    style={{ backgroundColor: cm.bg, color: cm.color }}
                  >
                    {cm.label}
                  </span>
                  <span
                    className={`w-2 h-2 rounded-full ${
                      matched.length > 0 ? "bg-emerald-400" : "bg-rose-500"
                    }`}
                    title={matched.length > 0 ? "Connector ready" : "No connector"}
                  />
                </div>
                <div className="text-[11px] text-white font-semibold">{bp.cadence}</div>
                <div className="text-[10px] text-zinc-400 font-mono">{bp.bestDays}</div>
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {bp.peakTimes.map((t) => (
                    <span
                      key={t}
                      className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[10px] font-mono text-amber-300"
                    >
                      {t}
                    </span>
                  ))}
                </div>
                <p className="text-[10px] text-zinc-500 leading-snug">{bp.rationale}</p>
              </div>
            );
          })}
        </div>
      )}

      {notice && (
        <div
          className={`rounded-xl px-4 py-2 flex items-center justify-between gap-2 text-xs border ${
            notice.tone === "rose"
              ? "bg-rose-500/10 border-rose-500/30 text-rose-200"
              : notice.tone === "amber"
              ? "bg-amber-400/10 border-amber-400/30 text-amber-200"
              : "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
          }`}
        >
          <span>{notice.text}</span>
          <div className="flex items-center gap-3">
            {notice.showGallery && (
              <button
                type="button"
                onClick={onJumpToGenerated}
                className="font-semibold text-emerald-300 hover:underline cursor-pointer"
              >
                View in Generated Gallery →
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Layout: Real 7-Column Draggable Calendar + Slide-Over Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div
          className={`${
            activeItem ? "xl:col-span-8" : "xl:col-span-12"
          } rounded-2xl bg-[#0C0F15] border border-white/[0.08] overflow-hidden`}
        >
          {/* Weekday Headers */}
          <div className="grid grid-cols-7 border-b border-white/[0.07] bg-black/35">
            {WEEKDAYS.map((d) => (
              <div
                key={d}
                className="px-3 py-2.5 text-[10px] font-mono uppercase tracking-[0.16em] text-zinc-500 text-center border-r last:border-r-0 border-white/[0.05]"
              >
                {d}
              </div>
            ))}
          </div>

          {/* Real Calendar Day Cells (Drop Targets!) */}
          <div className="grid grid-cols-7">
            {calendarCells.map((cell) => {
              const dayItems = itemsByIso[cell.iso] || [];
              const isDropHover = dragOverDateIso === cell.iso;

              return (
                <div
                  key={cell.iso}
                  data-date={cell.iso}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverDateIso !== cell.iso) setDragOverDateIso(cell.iso);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverDateIso((prev) => (prev === cell.iso ? null : prev));
                    }
                  }}
                  onDrop={(e) => handleDropOnDate(cell.iso, e)}
                  className={`group/cell relative min-h-[132px] p-2 border-r border-b border-white/[0.05] flex flex-col gap-1.5 transition-colors ${
                    calendarMode === "week" ? "min-h-[300px]" : ""
                  } ${
                    isDropHover
                      ? "bg-amber-400/15 ring-2 ring-inset ring-amber-400/70"
                      : cell.isToday
                      ? "bg-amber-400/[0.08] ring-1 ring-inset ring-amber-400/65"
                      : !cell.inCurrentMonth && cell.isPast
                      ? "bg-black/35 opacity-50"
                      : cell.isPast
                      ? "bg-black/20"
                      : !cell.inCurrentMonth
                      ? "bg-white/[0.015]"
                      : ""
                  }`}
                >
                  {/* Day Header */}
                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <div className="flex items-center gap-1 min-w-0">
                      <span
                        className={`inline-flex items-center justify-center whitespace-nowrap text-[11px] font-mono ${
                          cell.isToday
                            ? "px-1.5 py-0.5 rounded-md bg-amber-400 text-zinc-950 font-extrabold shadow-[0_0_12px_rgba(245,197,24,0.45)]"
                            : cell.isPast
                            ? "text-zinc-600"
                            : "text-zinc-200 font-semibold"
                        }`}
                      >
                        {cell.dayNum === 1 || cell.isToday || calendarMode === "week"
                          ? `${cell.monthShort} ${cell.dayNum}`
                          : cell.dayNum}
                      </span>
                      {cell.isToday && (
                        <span className="text-[9px] font-mono uppercase tracking-wider text-amber-300 font-bold shrink-0">
                          TODAY
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      {dayItems.length > 0 && (
                        <span className="text-[9px] font-mono text-zinc-500">
                          {dayItems.length}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => openNewItemModal(cell.iso)}
                        className="opacity-0 group-hover/cell:opacity-100 p-0.5 rounded text-zinc-500 hover:text-amber-300 hover:bg-white/[0.07] transition cursor-pointer"
                        title={`Schedule post on ${cell.iso}`}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Scheduled Post Cards (Draggable!) */}
                  {dayItems.map((item) => {
                    const cm = CHANNEL_META[item.channel];
                    const resolved = resolvedDateMap[item.id];
                    const matchedAccounts = getMatchingAccounts(item.channel);
                    const isPostable = matchedAccounts.length > 0;
                    const connectorCodes = matchedAccounts
                      .map((a) => PLATFORM_SHORT[(a.platform || "").toLowerCase()] || a.platform.slice(0, 2).toUpperCase())
                      .join("·");

                    const isSel = selectedIds.includes(item.id);
                    const isOpen = activeItemId === item.id;
                    const isDragging = draggingItemId === item.id;
                    const genInfo = getItemGenState(item);
                    const isGen = genInfo.state === "generating";
                    const isReady = genInfo.state === "ready";

                    return (
                      <div
                        key={item.id}
                        draggable
                        data-schedule-id={item.id}
                        data-gen-state={genInfo.state}
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/plain", item.id);
                          e.dataTransfer.effectAllowed = "move";
                          setDraggingItemId(item.id);
                        }}
                        onDragEnd={() => {
                          setDraggingItemId(null);
                          setDragOverDateIso(null);
                        }}
                        onClick={() => {
                          if (selectionMode) toggleSelect(item.id);
                          else setActiveItemId(item.id);
                        }}
                        className={`group rounded-xl p-2 border transition select-none cursor-grab active:cursor-grabbing ${
                          isDragging
                            ? "opacity-40 scale-[0.98] border-amber-400/60"
                            : isSel
                            ? isReady
                              ? "bg-amber-400/22 border-amber-300 border-l-[4px] border-l-emerald-400 ring-2 ring-amber-400 shadow-[0_0_20px_rgba(245,197,24,0.42)]"
                              : "bg-amber-400/22 border-amber-300 ring-2 ring-amber-400 shadow-[0_0_20px_rgba(245,197,24,0.42)]"
                            : isOpen
                            ? isGen
                              ? "bg-amber-400/[0.20] border-white/85 ring-2 ring-white/80 shadow-[0_0_18px_rgba(251,191,36,0.28)]"
                              : isReady
                              ? "bg-emerald-500/18 border-white/85 ring-2 ring-white/80 shadow-[0_0_18px_rgba(255,255,255,0.2)]"
                              : "bg-white/[0.10] border-white/80 ring-2 ring-white/80"
                            : isGen
                            ? "bg-amber-400/[0.14] border-amber-400/70 hover:border-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.18)]"
                            : isReady
                            ? "bg-emerald-500/[0.11] border-emerald-400/55 hover:border-emerald-300/80 hover:bg-emerald-500/[0.15]"
                            : "bg-[#121620] border-white/[0.09] hover:border-white/25 hover:bg-[#161B28]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1 min-w-0">
                            {selectionMode && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSelect(item.id);
                                }}
                                className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 cursor-pointer transition ${
                                  isSel
                                    ? "bg-amber-400 border-amber-300 text-zinc-950 shadow-[0_0_8px_rgba(245,197,24,0.75)]"
                                    : "border-white/35 bg-black/40 text-transparent hover:border-white/70"
                                }`}
                              >
                                <Check className="w-3 h-3 stroke-[3]" />
                              </button>
                            )}
                            <span
                              className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono font-bold shrink-0"
                              style={{ backgroundColor: cm.bg, color: cm.color }}
                              title={item.target_subreddit || cm.label}
                            >
                              {item.channel === "vectorreel" && item.target_platform === "youtube"
                                ? "YT Short"
                                : item.channel === "vectorreel" && item.target_platform === "instagram"
                                ? "IG Reel"
                                : cm.short}
                            </span>
                            {isSel && (
                              <span className="px-1 py-0.2 rounded bg-amber-400 text-zinc-950 text-[8px] font-mono font-extrabold uppercase tracking-wider shrink-0">
                                SEL
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {isGen && <Loader2 className="w-3 h-3 animate-spin text-amber-300" />}
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                isPostable
                                  ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]"
                                  : "bg-rose-500"
                              }`}
                              title={
                                isPostable
                                  ? `Postable via ${connectorCodes}`
                                  : "No social connector connected for this channel"
                              }
                            />
                          </div>
                        </div>

                        <div className="mt-1 flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-zinc-300 whitespace-nowrap">
                            <Clock className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
                            <span>{resolved?.time || "12:00"}</span>
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {item.include_outro &&
                              (item.channel === "vectorreel" ||
                                item.channel === "ig_carousel" ||
                                item.channel === "linkedin_carousel") && (
                                <span
                                  className="px-1 py-0.2 rounded bg-violet-500/25 border border-violet-400/40 text-violet-200 text-[8px] font-mono font-bold uppercase leading-tight"
                                  title={`Brand Outro: ${item.outro_cta || brand.name}`}
                                >
                                  +Outro
                                </span>
                              )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditItemModal(item);
                              }}
                              className="opacity-0 group-hover:opacity-100 text-zinc-400 hover:text-white transition cursor-pointer shrink-0"
                              title="Edit date, time & details"
                            >
                              <Edit3 className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        </div>

                        <p className="mt-1 text-[11px] font-medium text-zinc-100 leading-snug line-clamp-2">
                          {item.title}
                        </p>

                        {item.campaign_name && (
                          <div className="mt-1 inline-flex items-center gap-1 max-w-full px-1.5 py-0.5 rounded bg-amber-400/10 border border-amber-400/25 text-[8px] font-mono text-amber-200 truncate">
                            <Rocket className="w-2.5 h-2.5 shrink-0 text-amber-300" />
                            <span className="truncate">{item.campaign_name}</span>
                          </div>
                        )}

                        <div className="mt-1.5 flex items-center justify-between gap-1 text-[9px] font-mono">
                          {isGen ? (
                            <span className="text-amber-300 font-semibold truncate">
                              {genInfo.pct !== null
                                ? `Generating ${genInfo.pct}%`
                                : "Generating..."}
                            </span>
                          ) : isReady ? (
                            <span className="text-emerald-300 font-semibold truncate">
                              {item.auto_posted_zernio_id
                                ? `Auto ✓ ${connectorCodes}`
                                : isPostable
                                ? `Generated · ${connectorCodes}`
                                : "Generated"}
                            </span>
                          ) : isPostable ? (
                            <span className="text-zinc-400 truncate">
                              {connectorCodes} · Planned
                            </span>
                          ) : (
                            <span className="text-rose-400/80 truncate">No connector</span>
                          )}
                          <GripVertical className="w-2.5 h-2.5 text-zinc-600 opacity-0 group-hover:opacity-100 shrink-0" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        {/* Clean Focused Right Inspector Drawer */}
        {activeItem && (() => {
          const resolved = resolvedDateMap[activeItem.id];
          const matchedAccounts = getMatchingAccounts(activeItem.channel);
          const isPostable = matchedAccounts.length > 0;
          const bp = CHANNEL_BEST_PRACTICES[activeItem.channel];
          const activeGen = getItemGenState(activeItem);
          const activeIsGenerating = activeGen.state === "generating";
          const activeIsReady = activeGen.state === "ready";

          return (
            <div className="xl:col-span-4 rounded-2xl bg-[#10131B] border border-white/[0.1] p-5 space-y-4 shadow-2xl">
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-white/[0.07]">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="px-2 py-0.5 rounded text-[10px] font-mono font-bold"
                      style={{
                        backgroundColor: CHANNEL_META[activeItem.channel].bg,
                        color: CHANNEL_META[activeItem.channel].color,
                      }}
                    >
                      {activeItem.target_subreddit || CHANNEL_META[activeItem.channel].label}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                        isPostable
                          ? "bg-emerald-500/12 border-emerald-400/35 text-emerald-300"
                          : "bg-rose-500/10 border-rose-500/30 text-rose-300"
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isPostable ? "bg-emerald-400" : "bg-rose-500"
                        }`}
                      />
                      {isPostable
                        ? `Postable (${matchedAccounts
                            .map((a) => PLATFORM_NAME[(a.platform || "").toLowerCase()] || a.platform)
                            .join(", ")})`
                        : "No Connector"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] font-mono text-amber-300/90">
                    <CalendarIcon className="w-3 h-3" />
                    <span>{formatReadableDate(resolved?.iso)}</span>
                    <span>·</span>
                    <Clock className="w-3 h-3" />
                    <span>{resolved?.time || "12:00"}</span>
                  </div>
                  <h3 className="text-sm font-bold text-white leading-snug">
                    {activeItem.title}
                  </h3>
                  {activeItem.campaign_name && (
                    <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-400/12 border border-amber-400/30 text-[10px] font-mono text-amber-200">
                      <Rocket className="w-3 h-3 text-amber-300" />
                      <span>Campaign: {activeItem.campaign_name}</span>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveItemId(null)}
                  className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Best-Practice Timing Note */}
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2 text-[11px] text-zinc-400 flex items-center justify-between gap-2">
                <span>
                  <strong className="text-zinc-200">{bp.cadence}</strong> · Best: {bp.bestDays} ({bp.peakTimes.join(", ")})
                </span>
                <button
                  type="button"
                  onClick={() => openEditItemModal(activeItem)}
                  className="text-amber-300 hover:underline font-semibold shrink-0 cursor-pointer"
                >
                  Change time
                </button>
              </div>

              {activeItem.auto_posted_zernio_id && (
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 px-3 py-2 text-[11px] text-emerald-200 flex items-center gap-2">
                  <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>
                    Auto-Post scheduled to{" "}
                    <strong>{(activeItem.auto_posted_platforms || []).join(", ") || "socials"}</strong>
                  </span>
                </div>
              )}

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

              {/* Toggleable Brand Outro Add-on (works BEFORE & AFTER generation!) */}
              {(activeItem.channel === "vectorreel" ||
                activeItem.channel === "ig_carousel" ||
                activeItem.channel === "linkedin_carousel") && (
                <div className="rounded-xl bg-violet-500/[0.07] border border-violet-400/25 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-mono uppercase tracking-wider text-violet-300 font-bold">
                        Add-on · Brand Outro
                      </span>
                      <p className="text-[11px] text-zinc-400">
                        {activeItem.channel === "ig_carousel" || activeItem.channel === "linkedin_carousel"
                          ? "Appends branded logo + CTA promo slide (removable anytime)"
                          : "Appends 2.6s logo + CTA end cut (removable anytime)"}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={outroBusyId === activeItem.id}
                      onClick={() =>
                        handleToggleItemOutro(activeItem, !activeItem.include_outro, inspectorOutroCta)
                      }
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition shrink-0 cursor-pointer disabled:opacity-50 ${
                        activeItem.include_outro
                          ? "bg-violet-400 text-zinc-950 hover:bg-violet-300"
                          : "bg-white/[0.07] hover:bg-white/[0.14] text-zinc-200 border border-white/[0.1]"
                      }`}
                    >
                      {outroBusyId === activeItem.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : activeItem.include_outro ? (
                        "Outro ON"
                      ) : (
                        "+ Add Outro"
                      )}
                    </button>
                  </div>
                  {activeItem.include_outro && (
                    <div className="flex items-center gap-1.5">
                      <input
                        value={inspectorOutroCta}
                        onChange={(e) => setInspectorOutroCta(e.target.value)}
                        placeholder={`e.g. Try ${brand.name} free`}
                        className="flex-1 rounded-lg bg-black/50 border border-white/[0.1] px-2.5 py-1.5 text-[11px] text-white"
                      />
                      <button
                        type="button"
                        disabled={outroBusyId === activeItem.id}
                        onClick={() => handleToggleItemOutro(activeItem, true, inspectorOutroCta)}
                        className="px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-[11px] font-semibold text-violet-200 cursor-pointer"
                      >
                        Update CTA
                      </button>
                    </div>
                  )}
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

              {/* Live Generating Status Panel (Yellow — never falsely says Generated while rendering!) */}
              {activeIsGenerating && (
                <div className="rounded-xl bg-amber-400/[0.10] border border-amber-400/45 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="inline-flex items-center gap-1.5 text-amber-300 font-bold">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Generating...
                    </span>
                    {activeGen.pct !== null && (
                      <span className="text-amber-200 font-bold">{activeGen.pct}%</span>
                    )}
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-black/50 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-amber-400 transition-all duration-500"
                      style={{
                        width: `${Math.max(8, activeGen.pct ?? 18)}%`,
                      }}
                    />
                  </div>
                  <p className="text-xs text-amber-100/90 leading-snug">
                    {activeGen.message || "Rendering your asset in the background..."}
                  </p>
                </div>
              )}

              {/* Generated Preview Snippet (ONLY shown when generation is actually complete!) */}
              {activeIsReady && activeItem.draft && (
                <div className="rounded-xl bg-emerald-500/[0.08] border border-emerald-400/35 p-3 space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="inline-flex items-center gap-1 text-emerald-300 font-bold">
                      <Check className="w-3 h-3" /> Generated
                    </span>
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
                    ) : activeItem.draft.carousel_id && onOpenCarousel ? (
                      <button
                        type="button"
                        onClick={() => onOpenCarousel(activeItem.draft!.carousel_id!)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-pink-300 hover:underline cursor-pointer"
                      >
                        Edit in Carousel Studio <ArrowUpRight className="w-3 h-3" />
                      </button>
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
                    onClick={() => openEditItemModal(activeItem)}
                    className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 cursor-pointer"
                  >
                    Edit Date / Time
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
                  disabled={activeIsGenerating}
                  onClick={() => handleGenerateOne(activeItem.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  {activeIsGenerating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : activeItem.channel === "vectorreel" ? (
                    <Film className="w-3.5 h-3.5" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {activeIsGenerating
                      ? activeGen.pct !== null
                        ? `Generating ${activeGen.pct}%`
                        : "Generating..."
                      : activeIsReady
                      ? "Regenerate"
                      : "Generate Now"}
                  </span>
                </button>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Add / Edit Item Modal with Platform + Content Type Selector & Best-Practice Presets */}
      {editingItem && (() => {
        const selectedPlatformId = resolvePlatformForItem(
          editingItem.channel,
          editingItem.target_platform
        );
        const activePlatformObj =
          MANUAL_PLATFORMS.find((p) => p.id === selectedPlatformId) || MANUAL_PLATFORMS[0];
        const connectedPlatSet = new Set(
          connectedAccounts.map((a) => (a.platform || "").toLowerCase())
        );

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <form
              onSubmit={handleSaveItem}
              className="w-full max-w-xl max-h-[92vh] flex flex-col rounded-2xl bg-[#10131B] border border-white/[0.12] shadow-2xl overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-white/[0.07] flex items-center justify-between shrink-0">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    {editingItem.id ? "Edit Scheduled Post" : "Schedule New Post"}
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Pick platform, content format, and publish slot
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-4 text-xs overflow-y-auto flex-1">
                {/* Step 1: Platform Picker */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 font-semibold">
                      1. Platform
                    </span>
                    <span className="text-[10px] text-zinc-500">
                      Green dot = connected for auto-post
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {MANUAL_PLATFORMS.map((plat) => {
                      const isSelected = plat.id === selectedPlatformId;
                      const isConn = Boolean(
                        plat.zernioPlatform && connectedPlatSet.has(plat.zernioPlatform)
                      );
                      return (
                        <button
                          key={plat.id}
                          type="button"
                          onClick={() => {
                            const defaultFmt = plat.formats[0];
                            const nextBp = CHANNEL_BEST_PRACTICES[defaultFmt.channel];
                            setEditingItem({
                              ...editingItem,
                              target_platform: plat.id,
                              channel: defaultFmt.channel,
                              scheduled_time: editingItem.id
                                ? editingItem.scheduled_time || nextBp.peakTimes[0]
                                : nextBp.peakTimes[0],
                            });
                          }}
                          className={`relative flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl border text-[11px] font-semibold transition cursor-pointer ${
                            isSelected
                              ? "bg-amber-400/15 border-amber-400/70 text-white shadow-[0_0_12px_rgba(245,197,24,0.16)]"
                              : "bg-black/40 border-white/[0.08] text-zinc-400 hover:text-white hover:border-white/20"
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: plat.dot }}
                          />
                          <span className="truncate">{plat.label}</span>
                          {isConn && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_5px_rgba(52,211,153,0.9)] shrink-0"
                              title={`${plat.label} connected`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Step 2: Content Type for Selected Platform */}
                <div className="space-y-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 font-semibold block">
                    2. Content Type ({activePlatformObj.label})
                  </span>
                  <div
                    className={`grid gap-2 ${
                      activePlatformObj.formats.length > 1 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"
                    }`}
                  >
                    {activePlatformObj.formats.map((fmt) => {
                      const active = editingItem.channel === fmt.channel;
                      return (
                        <button
                          key={`${activePlatformObj.id}-${fmt.channel}`}
                          type="button"
                          onClick={() => {
                            const nextBp = CHANNEL_BEST_PRACTICES[fmt.channel];
                            setEditingItem({
                              ...editingItem,
                              target_platform: activePlatformObj.id,
                              channel: fmt.channel,
                              scheduled_time: editingItem.id
                                ? editingItem.scheduled_time || nextBp.peakTimes[0]
                                : nextBp.peakTimes[0],
                            });
                          }}
                          className={`text-left rounded-xl px-3 py-2.5 border transition cursor-pointer flex items-start justify-between gap-2 ${
                            active
                              ? "bg-white/[0.08] border-amber-400/65 text-white ring-1 ring-amber-400/30"
                              : "bg-black/35 border-white/[0.08] text-zinc-300 hover:border-white/20"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                              <span>{fmt.label}</span>
                            </div>
                            <p className="text-[10px] text-zinc-400 mt-0.5">{fmt.desc}</p>
                          </div>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold shrink-0 ${
                              active
                                ? "bg-amber-400 text-zinc-950"
                                : "bg-white/[0.07] text-zinc-400"
                            }`}
                          >
                            {fmt.badge}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Tone / Mood + Date & Time Row */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                      Scheduled Date
                    </span>
                    <input
                      type="date"
                      required
                      value={editingItem.scheduled_date || todayIso}
                      onChange={(e) =>
                        setEditingItem({
                          ...editingItem,
                          scheduled_date: e.target.value,
                        })
                      }
                      className="w-full rounded-xl bg-black/50 border border-white/[0.12] px-3 py-2 text-white [color-scheme:dark]"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                      Time (24h)
                    </span>
                    <input
                      type="time"
                      required
                      value={editingItem.scheduled_time || "18:00"}
                      onChange={(e) =>
                        setEditingItem({
                          ...editingItem,
                          scheduled_time: e.target.value,
                        })
                      }
                      className="w-full rounded-xl bg-black/50 border border-white/[0.12] px-3 py-2 text-white [color-scheme:dark]"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                      Tone / Mood
                    </span>
                    <select
                      value={editingItem.mood || "curious"}
                      onChange={(e) =>
                        setEditingItem({ ...editingItem, mood: e.target.value as MoodId })
                      }
                      className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-2.5 py-2 text-white"
                    >
                      <option value="curious" className="bg-zinc-900">Curious</option>
                      <option value="witty" className="bg-zinc-900">Dry Wit</option>
                      <option value="cinematic" className="bg-zinc-900">Cinematic</option>
                      <option value="conversational" className="bg-zinc-900">Podcast</option>
                      <option value="bold" className="bg-zinc-900">Bold</option>
                    </select>
                  </label>
                </div>

              {/* Best-Practice Peak Time Presets for Selected Channel */}
              {editingBestPractice && (
                <div className="rounded-xl bg-amber-400/[0.06] border border-amber-400/20 px-3 py-2.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-amber-300 font-semibold">
                      Best-Practice Peak Times · {editingBestPractice.cadence}
                    </span>
                    <span className="text-[10px] text-zinc-400">
                      {editingBestPractice.bestDays}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {editingBestPractice.peakTimes.map((t, idx) => {
                      const active = editingItem.scheduled_time === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setEditingItem({ ...editingItem, scheduled_time: t })}
                          className={`px-2 py-1 rounded-lg text-[11px] font-mono border transition cursor-pointer ${
                            active
                              ? "bg-amber-400 text-zinc-950 border-amber-400 font-bold"
                              : "bg-black/40 border-white/[0.1] text-zinc-300 hover:border-amber-400/40"
                          }`}
                        >
                          {t}
                          {idx === 0 ? " Peak" : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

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
              {(editingItem.channel === "vectorreel" ||
                editingItem.channel === "ig_carousel" ||
                editingItem.channel === "linkedin_carousel") && (
                <div className="rounded-xl bg-violet-500/[0.07] border border-violet-400/25 p-3 space-y-2">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <div>
                      <span className="text-[11px] font-semibold text-violet-200 block">
                        Include Brand Promo Outro
                      </span>
                      <span className="text-[10px] text-zinc-400">
                        Logo + name + product CTA ({editingItem.channel === "vectorreel" ? "end cut" : "final slide"})
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(editingItem.include_outro)}
                      onChange={(e) =>
                        setEditingItem({
                          ...editingItem,
                          include_outro: e.target.checked,
                          outro_cta: editingItem.outro_cta || `Explore ${brand.name}`,
                        })
                      }
                      className="w-4 h-4 accent-violet-400 cursor-pointer"
                    />
                  </label>
                  {editingItem.include_outro && (
                    <input
                      value={editingItem.outro_cta || ""}
                      onChange={(e) =>
                        setEditingItem({ ...editingItem, outro_cta: e.target.value })
                      }
                      placeholder={`Outro CTA (e.g. Try ${brand.name} today)`}
                      className="w-full rounded-lg bg-black/50 border border-white/[0.1] px-2.5 py-1.5 text-xs text-white"
                    />
                  )}
                </div>
              )}
            </div>
              <div className="px-5 py-3.5 border-t border-white/[0.07] flex justify-end gap-2 shrink-0">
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
                  {savingItem ? "Saving..." : "Save Schedule"}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {campaignModalOpen && (
        <CampaignPlannerModal
          brand={brand}
          defaultStartDate={todayIso}
          connectedAccounts={connectedAccounts}
          onClose={() => setCampaignModalOpen(false)}
          onCreated={(res) => {
            onUpdated(res.brand);
            setCampaignModalOpen(false);
            const startD = parseIsoDateLocal(res.start_date);
            if (startD) {
              setCursorDate(startD);
            }
            if (res.item_ids?.[0]) {
              setActiveItemId(res.item_ids[0]);
            }
            setNotice({
              text: `Planned campaign "${res.campaign_name}" — ${res.added_count} posts scheduled from ${formatReadableDate(res.start_date)} to ${formatReadableDate(res.end_date)}.`,
              tone: "emerald",
            });
          }}
        />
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
            carouselId: publishingItem.draft.carousel_id,
          }}
          initialTab="publish"
          onClose={() => {
            setPublishingItem(null);
            loadConnectedAccounts();
          }}
        />
      )}
    </div>
  );
}
