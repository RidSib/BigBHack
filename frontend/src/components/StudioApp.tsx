"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Loader2,
  Play,
  Pencil,
  Plus,
  Download,
  AudioWaveform,
  BarChart3,
  Layers,
  Maximize2,
  Palette,
  SlidersHorizontal,
  Sparkles,
  Share2,
  Copy,
  X,
  ChevronDown,
  Film,
  Image as ImageIcon,
  Music,
  Send,
  Wand2,
} from "lucide-react";
import {
  API_BASE,
  MOODS,
  ModeChoice,
  ModeId,
  MoodChoice,
  MoodId,
  MusicTrack,
  ReelProject,
  Scene,
  THEMES,
  ThemeChoice,
  ThemeId,
  VIDEO_FORMATS,
  VideoFormat,
  VoiceOption,
  ZernioAccount,
  createReelApi,
  exportReelApi,
  fetchMusicTracks,
  fetchReel,
  fetchReels,
  fetchVoices,
  fetchZernioStatus,
  mediaUrl,
  reviewReelApi,
  revoiceReelApi,
  toggleReelOutroApi,
  trackAnalyticsEvent,
  updateReelFormatApi,
  updateReelMusicApi,
} from "../lib/api";
import { BrandBrain, fetchBrands } from "../lib/fab16Api";
import ReelPlayer from "./ReelPlayer";
import SceneTweakerModal from "./SceneEditorCard";
import VoiceDesignerModal from "./VoiceDesignerModal";
import ReviewModal from "./ReviewModal";
import PromptEditModal from "./PromptEditModal";
import ThumbnailModal from "./ThumbnailModal";
import PublishSocialModal from "./PublishSocialModal";
import PublishInboxBell from "./PublishInboxBell";
import AnalyticsModal from "./AnalyticsModal";

const MODE_OPTIONS: { id: ModeChoice; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "explainer", label: "Explainer" },
  { id: "launch", label: "Launch" },
  { id: "roast", label: "Roast" },
  { id: "news", label: "News" },
];

const MODE_DEFAULT_MOOD: Record<ModeId, MoodId> = {
  explainer: "curious",
  launch: "bold",
  roast: "witty",
  news: "cinematic",
};

const TRANSITION_LABELS: Record<string, string> = {
  zoom_through: "zoom",
  pan_left: "pan",
  morph_lift: "morph",
  wipe_reveal: "wipe",
  cross_glide: "glide",
};

const QUICK_PROMPTS: {
  label: string;
  topic: string;
  mode: ModeId;
  mood: MoodId;
  theme: ThemeId;
}[] = [
  {
    label: "Why Berlin's U-Bahn is yellow",
    topic: "Why Berlin's U-Bahn trains are traffic yellow and became a design icon",
    mode: "explainer",
    mood: "curious",
    theme: "vox",
  },
  {
    label: "How NVIDIA won the AI chip race",
    topic: "How NVIDIA turned gaming GPUs into a multi-trillion dollar AI chip empire",
    mode: "explainer",
    mood: "cinematic",
    theme: "kurzgesagt",
  },
  {
    label: "Berlin's rent crisis explained",
    topic: "How Berlin rents doubled in a decade and why apartments vanished",
    mode: "news",
    mood: "witty",
    theme: "swiss",
  },
];

const GALLERY_FILTERS: { id: "all" | ModeId; label: string }[] = [
  { id: "all", label: "All" },
  { id: "explainer", label: "Explainer" },
  { id: "launch", label: "Launch" },
  { id: "roast", label: "Roast" },
  { id: "news", label: "News" },
];

function formatDurationBadge(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

interface StudioAppProps {
  initialReelId?: string;
  initialReel?: ReelProject | null;
  initialReels?: ReelProject[];
  initialBrandId?: string;
}

export default function StudioApp({
  initialReelId,
  initialReel = null,
  initialReels = [],
  initialBrandId,
}: StudioAppProps) {
  const [brands, setBrands] = useState<BrandBrain[]>([]);
  const [selectedBrandId, setSelectedBrandId] = useState<string>(initialBrandId || "");
  const [zernioAccounts, setZernioAccounts] = useState<ZernioAccount[]>([]);
  const [topic, setTopic] = useState("");
  const [mode, setMode] = useState<ModeChoice>("auto");
  const [mood, setMood] = useState<MoodChoice>("auto");
  const [theme, setTheme] = useState<ThemeChoice>("auto");
  const [language, setLanguage] = useState("en");
  const [numScenes, setNumScenes] = useState(4);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [voiceId, setVoiceId] = useState<string>("auto");

  // Music library + ON-by-default flag + live swappable track!
  const [musicTracks, setMusicTracks] = useState<MusicTrack[]>([]);
  const [createMusicEnabled, setCreateMusicEnabled] = useState(true);
  const [createMusicTrack, setCreateMusicTrack] = useState<string>(""); // "" = Auto-pick
  const [createThumbnailEnabled, setCreateThumbnailEnabled] = useState(true); // ON by default!
  const [createThumbnailPrompt, setCreateThumbnailPrompt] = useState<string>("");

  const initialFeatured =
    initialReel ||
    initialReels.find((r) => r.status === "ready") ||
    initialReels[0] ||
    null;

  const [activeReel, setActiveReel] = useState<ReelProject | null>(initialFeatured);
  const [previewTheme, setPreviewTheme] = useState<ThemeId>(
    initialFeatured?.theme || "vox"
  );
  const [activeMusicEnabled, setActiveMusicEnabled] = useState<boolean>(
    initialFeatured?.music_enabled ?? true
  );
  const [activeMusicTrack, setActiveMusicTrack] = useState<string>(
    initialFeatured?.music_track || "investigations.mp3"
  );

  const [recentReels, setRecentReels] = useState<ReelProject[]>(initialReels);
  const [galleryFilter, setGalleryFilter] = useState<"all" | ModeId>("all");

  const [selectedScenePos, setSelectedScenePos] = useState(0);
  const [jumpNonce, setJumpNonce] = useState(0);

  const [openPopover, setOpenPopover] = useState<
    "style" | "voice" | "format" | "toneSwitch" | "brand" | null
  >(null);
  const [editingScene, setEditingScene] = useState<Scene | null>(null);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [promptEditOpen, setPromptEditOpen] = useState(false);
  const [thumbnailModalMode, setThumbnailModalMode] = useState<"reel" | "standalone" | null>(null);
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [publishInitialTab, setPublishInitialTab] = useState<"publish" | "accounts">("publish");
  const [analyticsModalOpen, setAnalyticsModalOpen] = useState(false);
  const [editToast, setEditToast] = useState<string | null>(null);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const pageViewSentRef = useRef(false);

  const [submitting, setSubmitting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [revoicingMood, setRevoicingMood] = useState<MoodId | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const theaterRef = useRef<HTMLElement | null>(null);
  const playerFrameRef = useRef<HTMLDivElement | null>(null);
  const currentTimeRef = useRef<number>(0);

  const scrollToTheaterCenter = (behavior: ScrollBehavior = "smooth") => {
    if (typeof window === "undefined") return;
    const theaterEl = theaterRef.current || document.getElementById("theater");
    if (!theaterEl) return;
    const headerH = 64;
    const availH = window.innerHeight - headerH;
    const theaterRect = theaterEl.getBoundingClientRect();
    const targetEl =
      theaterRect.height <= availH - 16
        ? theaterEl
        : playerFrameRef.current || theaterEl;
    const tRect = targetEl.getBoundingClientRect();
    const targetTop =
      window.scrollY + tRect.top - headerH - Math.max(12, (availH - tRect.height) / 2);
    window.scrollTo({ top: Math.max(0, Math.round(targetTop)), behavior });
  };

  // When opening a specific reel (/vectorreel/r/[id] via Open Studio), center the play view immediately!
  useEffect(() => {
    if (!initialReelId) return;
    let rafId = 0;
    const timer = window.setTimeout(() => {
      rafId = window.requestAnimationFrame(() => scrollToTheaterCenter("smooth"));
    }, 120);
    return () => {
      window.clearTimeout(timer);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [initialReelId]);

  useEffect(() => {
    if (!pageViewSentRef.current) {
      pageViewSentRef.current = true;
      trackAnalyticsEvent({
        event_type: "page_view",
        reel: initialFeatured,
        reel_id: initialReelId || initialFeatured?.id || "",
        meta: { path: typeof window !== "undefined" ? window.location.pathname : "/vectorreel" },
      });
    }

    fetchVoices()
      .then((res) => {
        setVoices(res.voices || []);
      })
      .catch(() => {});

    fetchBrands()
      .then((list) => {
        setBrands(list || []);
      })
      .catch(() => {});

    fetchZernioStatus()
      .then((st) => {
        setZernioAccounts(st.accounts || []);
      })
      .catch(() => {});

    fetchMusicTracks()
      .then((tracks) => {
        setMusicTracks(tracks);
        if (tracks.length && !activeMusicTrack) {
          setActiveMusicTrack(tracks[0].id);
        }
      })
      .catch(() => {});

    fetchReels(24)
      .then((list) => {
        setRecentReels(list);
        if (initialReelId && !initialReel) {
          fetchReel(initialReelId)
            .then((r) => {
              setActiveReel(r);
              setPreviewTheme(r.theme);
              setActiveMusicEnabled(r.music_enabled ?? true);
              if (r.music_track) setActiveMusicTrack(r.music_track);
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialReelId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFullscreenOpen(false);
        setOpenPopover(null);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (
        openPopover &&
        composerRef.current &&
        !composerRef.current.contains(e.target as Node) &&
        !(e.target as HTMLElement).closest("[data-tone-popover]")
      ) {
        setOpenPopover(null);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [openPopover]);

  useEffect(() => {
    if (!activeReel?.id) return;
    const stillWorking =
      !["ready", "error"].includes(activeReel.status) ||
      activeReel.mp4_status === "rendering" ||
      activeReel.thumbnail_status === "generating" ||
      activeReel.review?.status === "running";
    if (!stillWorking) return;

    const es = new EventSource(`${API_BASE}/api/reels/${activeReel.id}/events`);
    es.onmessage = (evt) => {
      try {
        const updated: ReelProject = JSON.parse(evt.data);
        setActiveReel(updated);
        if (updated.theme) setPreviewTheme(updated.theme);
        if (updated.music_track) setActiveMusicTrack(updated.music_track);
        if (typeof updated.music_enabled === "boolean")
          setActiveMusicEnabled(updated.music_enabled);
        setRecentReels((prev) => [
          updated,
          ...prev.filter((r) => r.id !== updated.id),
        ]);
      } catch {
        // ignore keepalive
      }
    };
    es.onerror = () => es.close();
    return () => es.close();
  }, [
    activeReel?.id,
    activeReel?.status,
    activeReel?.mp4_status,
    activeReel?.thumbnail_status,
    activeReel?.review?.status,
  ]);

  const filteredVoices = useMemo(() => {
    if (!voices.length) return [];
    const matching = voices.filter((v) => v.language.startsWith(language));
    const others = voices.filter((v) => !v.language.startsWith(language));
    return [...matching, ...others].slice(0, 30);
  }, [voices, language]);

  const filteredGalleryReels = useMemo(() => {
    if (galleryFilter === "all") return recentReels;
    return recentReels.filter((r) => r.mode === galleryFilter);
  }, [recentReels, galleryFilter]);

  const activeBrand = useMemo(
    () => brands.find((b) => b.id === selectedBrandId) || null,
    [brands, selectedBrandId]
  );

  const applyBrandDna = (brand: BrandBrain | null) => {
    setSelectedBrandId(brand ? brand.id : "");
    setOpenPopover(null);
    if (brand?.tokens?.motion_sonic) {
      const ms = brand.tokens.motion_sonic;
      if (ms.vectorreel_theme) {
        setTheme(ms.vectorreel_theme);
        setPreviewTheme(ms.vectorreel_theme);
      }
      if (ms.voice_mood) setMood(ms.voice_mood);
      if (ms.voice_id) setVoiceId(ms.voice_id);
      if (ms.music_track) {
        setCreateMusicEnabled(true);
        setCreateMusicTrack(ms.music_track);
      }
    }
  };

  // Apply initial ?brand= DNA once brands finish loading
  const appliedInitialBrandRef = useRef(false);
  useEffect(() => {
    if (initialBrandId && activeBrand && !appliedInitialBrandRef.current) {
      appliedInitialBrandRef.current = true;
      const ms = activeBrand.tokens?.motion_sonic;
      if (ms) {
        if (ms.vectorreel_theme) setTheme(ms.vectorreel_theme);
        if (ms.voice_mood) setMood(ms.voice_mood);
        if (ms.voice_id) setVoiceId(ms.voice_id);
        if (ms.music_track) setCreateMusicTrack(ms.music_track);
      }
    }
  }, [initialBrandId, activeBrand]);

  const activeMusicTrackUrl = useMemo(() => {
    if (!activeMusicEnabled || !activeMusicTrack) return null;
    return mediaUrl(`/media/music/${activeMusicTrack}`);
  }, [activeMusicEnabled, activeMusicTrack]);

  const selectMood = (nextMood: MoodChoice) => {
    setMood(nextMood);
    if (nextMood === "auto") {
      setVoiceId("auto");
    } else if (language.startsWith("en") && voiceId !== "auto") {
      const m = MOODS.find((x) => x.id === nextMood);
      if (m) setVoiceId(m.defaultVoiceId);
    }
  };

  const handleToggleLiveMusic = async () => {
    const next = !activeMusicEnabled;
    setActiveMusicEnabled(next);
    if (activeReel) {
      updateReelMusicApi(activeReel.id, {
        music_enabled: next,
        music_track: activeMusicTrack,
      })
        .then((u) => {
          setActiveReel(u);
          setRecentReels((prev) => prev.map((r) => (r.id === u.id ? u : r)));
        })
        .catch(() => {});
    }
  };

  const handleSwapLiveMusicTrack = async (trackId: string) => {
    setActiveMusicTrack(trackId);
    if (!activeMusicEnabled) setActiveMusicEnabled(true);
    trackAnalyticsEvent({
      event_type: "music_swap",
      reel: activeReel,
      meta: { track: trackId },
    });
    if (activeReel) {
      updateReelMusicApi(activeReel.id, {
        music_enabled: true,
        music_track: trackId,
      })
        .then((u) => {
          setActiveReel(u);
          setRecentReels((prev) => prev.map((r) => (r.id === u.id ? u : r)));
        })
        .catch(() => {});
    }
  };

  const focusGenerator = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => inputRef.current?.focus(), 250);
  };

  const handleGenerate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = topic.trim();
    if (!cleaned) {
      inputRef.current?.focus();
      return;
    }
    setErrorMsg(null);
    setOpenPopover(null);
    setSubmitting(true);
    try {
      const brandPrefix = activeBrand
        ? `[Brand: ${activeBrand.name} — ${activeBrand.tokens.tagline || activeBrand.tokens.positioning}] `
        : "";
      const brandPalette: Record<string, string> | null = activeBrand
        ? (() => {
            const byRole: Record<string, string> = {};
            for (const c of activeBrand.tokens.colors || []) {
              if (c.hex) byRole[c.role.toLowerCase()] = c.hex;
            }
            const bg = byRole.canvas || activeBrand.tokens.colors?.[0]?.hex;
            const accent = byRole.accent || byRole.primary || activeBrand.tokens.colors?.[1]?.hex;
            if (!bg && !accent) return null;
            return {
              ...(bg ? { bg } : {}),
              ...(byRole.surface ? { surface: byRole.surface } : {}),
              ...(byRole.ink ? { ink: byRole.ink } : {}),
              ...(byRole.muted ? { muted: byRole.muted } : {}),
              ...(accent ? { accent, caption_highlight: accent } : {}),
              ...(byRole.border ? { border: byRole.border } : {}),
            };
          })()
        : null;
      const created = await createReelApi({
        topic: `${brandPrefix}${cleaned}`.slice(0, 595),
        mode,
        theme,
        visual_format: "auto",
        mood,
        language,
        voice_id: voiceId === "auto" ? null : voiceId,
        num_scenes: numScenes,
        music_enabled: createMusicEnabled,
        music_track: createMusicTrack || null,
        generate_thumbnail: createThumbnailEnabled,
        thumbnail_prompt: createThumbnailPrompt.trim() || null,
        brand_id: activeBrand?.id || null,
        brand_name: activeBrand?.name || null,
        brand_logo_url: activeBrand?.tokens.logo_url || null,
        brand_tagline: activeBrand?.tokens.tagline || activeBrand?.tokens.one_liner || null,
        brand_palette: brandPalette,
      });
      setActiveReel(created);
      setPreviewTheme(created.theme);
      setActiveMusicEnabled(created.music_enabled ?? true);
      if (created.music_track) setActiveMusicTrack(created.music_track);
      setSelectedScenePos(0);
      setRecentReels((prev) => [
        created,
        ...prev.filter((r) => r.id !== created.id),
      ]);
      if (typeof window !== "undefined") {
        const bq = selectedBrandId ? `?brand=${encodeURIComponent(selectedBrandId)}` : "";
        window.history.replaceState(null, "", `/vectorreel/r/${created.id}${bq}`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Generation failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSwitchActiveMood = async (targetMood: MoodId) => {
    if (!activeReel || activeReel.status !== "ready" || revoicingMood) return;
    setErrorMsg(null);
    setOpenPopover(null);
    setRevoicingMood(targetMood);
    try {
      const updated = await revoiceReelApi(activeReel.id, {
        mood: targetMood,
        rewrite_script: true,
      });
      setActiveReel(updated);
      if (updated.music_track) setActiveMusicTrack(updated.music_track);
      setRecentReels((prev) =>
        prev.map((r) => (r.id === updated.id ? updated : r))
      );
      setSelectedScenePos(0);
      setJumpNonce((n) => n + 1);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not switch tone");
    } finally {
      setRevoicingMood(null);
    }
  };

  const handleOpenReview = async () => {
    setReviewModalOpen(true);
    if (activeReel && !activeReel.review && activeReel.status === "ready") {
      try {
        const updated = await reviewReelApi(activeReel.id);
        setActiveReel(updated);
      } catch {
        // retry inside modal
      }
    }
  };

  const handleExportMp4 = async (targetReel: ReelProject | null = activeReel) => {
    if (!targetReel) return;
    const isCurrent = targetReel.id === activeReel?.id;
    const desiredTheme = isCurrent ? previewTheme : targetReel.theme;
    const desiredMusicOn = isCurrent
      ? activeMusicEnabled
      : (targetReel.music_enabled ?? true);
    const desiredTrack = isCurrent ? activeMusicTrack : targetReel.music_track;

    const needsReRender =
      !targetReel.mp4_url ||
      targetReel.mp4_status !== "ready" ||
      desiredTheme !== targetReel.theme ||
      desiredMusicOn !== (targetReel.music_enabled ?? true) ||
      (desiredTrack && desiredTrack !== targetReel.music_track);

    if (needsReRender) {
      setExporting(true);
      try {
        const updated = await exportReelApi(targetReel.id, {
          theme: desiredTheme,
          music_enabled: desiredMusicOn,
          music_track: desiredTrack,
        });
        if (updated.id === activeReel?.id) setActiveReel(updated);
        setRecentReels((prev) =>
          prev.map((r) => (r.id === updated.id ? updated : r))
        );
        if (updated.mp4_url) {
          trackAnalyticsEvent({ event_type: "mp4_download", reel: updated });
          window.open(`${mediaUrl(updated.mp4_url)}&download=1`, "_blank");
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Export failed");
      } finally {
        setExporting(false);
      }
      return;
    }

    trackAnalyticsEvent({ event_type: "mp4_download", reel: targetReel });
    window.open(`${mediaUrl(targetReel.mp4_url)}&download=1`, "_blank");
  };

  const handleShare = async () => {
    if (!activeReel) return;
    trackAnalyticsEvent({ event_type: "share_click", reel: activeReel });
    const shareUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}/vectorreel/r/${activeReel.id}`
        : "";
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        if (activeReel.mp4_url && activeReel.mp4_status === "ready") {
          const resp = await fetch(mediaUrl(activeReel.mp4_url) || "");
          const blob = await resp.blob();
          const file = new File([blob], `vectorreel-${activeReel.id}.mp4`, {
            type: "video/mp4",
          });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: activeReel.title || "VectorReel",
              files: [file],
            });
            return;
          }
        }
        await navigator.share({
          title: activeReel.title || "VectorReel",
          url: shareUrl,
        });
        return;
      } catch {
        // fallback clipboard
      }
    }
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    }
  };

  const handleCopyCaption = async () => {
    if (!activeReel) return;
    trackAnalyticsEvent({ event_type: "caption_copy", reel: activeReel });
    const full = `${activeReel.social_caption}\n\n${activeReel.hashtags
      .map((h) => `#${h}`)
      .join(" ")}`;
    await navigator.clipboard.writeText(full);
    setCopiedCaption(true);
    setTimeout(() => setCopiedCaption(false), 1800);
  };

  const selectReelFromGallery = (reel: ReelProject, openFullscreen = false) => {
    setActiveReel(reel);
    setPreviewTheme(reel.theme);
    setActiveMusicEnabled(reel.music_enabled ?? true);
    if (reel.music_track) setActiveMusicTrack(reel.music_track);
    setSelectedScenePos(0);
    setJumpNonce((n) => n + 1);
    if (openFullscreen) {
      setFullscreenOpen(true);
    } else if (typeof window !== "undefined") {
      const bq = selectedBrandId ? `?brand=${encodeURIComponent(selectedBrandId)}` : "";
      window.history.replaceState(null, "", `/vectorreel/r/${reel.id}${bq}`);
      scrollToTheaterCenter("smooth");
    }
  };

  const isGenerating =
    Boolean(activeReel) &&
    !["ready", "error"].includes(activeReel?.status || "");

  const currentMoodLabel =
    MOODS.find((m) => m.id === (activeReel?.mood || "curious"))?.label || "Curious";

  return (
    <div className="min-h-screen bg-[#0B0D11] text-zinc-100">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-[520px] bg-[radial-gradient(ellipse_at_50%_0%,rgba(245,197,24,0.09),transparent_62%)]" />

      {/* 1. Unified FAB16 × VectorReel Navigation Bar */}
      <header className="sticky top-0 z-30 h-16 bg-[#0B0D11]/85 backdrop-blur-xl border-b border-white/[0.06]">
        <div className="max-w-6xl mx-auto h-full px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href={activeBrand ? `/brand/${activeBrand.id}` : "/"}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-mono text-zinc-300 hover:text-white transition shrink-0"
              title={activeBrand ? `Back to ${activeBrand.name} in FAB16` : "Back to FAB16 Brand Center"}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="font-bold text-white">FAB16</span>
              {activeBrand && (
                <span className="hidden sm:inline text-zinc-400 truncate max-w-[100px]">
                  · {activeBrand.name}
                </span>
              )}
            </Link>

            <span className="text-zinc-700 hidden sm:inline">/</span>

            {/* Unified Suite Switcher */}
            <div className="hidden sm:inline-flex items-center rounded-xl bg-black/45 border border-white/[0.08] p-0.5 text-xs">
              <Link
                href={activeBrand ? `/brand/${activeBrand.id}` : "/"}
                className="px-2.5 py-1 rounded-lg text-zinc-400 hover:text-white transition font-medium"
              >
                Brand Center
              </Link>
              <button
                type="button"
                onClick={focusGenerator}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-400 text-zinc-950 font-bold cursor-pointer"
              >
                <Film className="w-3 h-3" />
                <span>VectorReel</span>
              </button>
            </div>
          </div>

          <nav className="hidden lg:flex items-center gap-6 text-[13px] font-medium text-zinc-400">
            <a href="#theater" className="hover:text-white transition">
              Theater
            </a>
            <a href="#reels" className="hover:text-white transition">
              Gallery
            </a>
            <button
              type="button"
              onClick={() => setThumbnailModalMode("standalone")}
              className="hover:text-white transition cursor-pointer"
            >
              Thumbnails
            </button>
            <button
              type="button"
              onClick={() => setVoiceModalOpen(true)}
              className="hover:text-white transition cursor-pointer"
            >
              Voice Lab
            </button>
            <button
              type="button"
              onClick={() => setAnalyticsModalOpen(true)}
              className="inline-flex items-center gap-1.5 hover:text-white transition cursor-pointer"
              title="Live ClickHouse Cloud Traction & Creative Intelligence"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <BarChart3 className="w-3.5 h-3.5 text-amber-400" />
              <span>Analytics</span>
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PublishInboxBell />

            <button
              type="button"
              onClick={() => {
                setPublishInitialTab("accounts");
                setPublishModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-emerald-400/10 hover:bg-emerald-400/20 border border-emerald-400/30 text-xs font-semibold text-emerald-300 transition cursor-pointer"
              title={
                zernioAccounts.length > 0
                  ? `Connected via Zernio: ${zernioAccounts.map((a) => a.platform).join(", ")}`
                  : "Connect YouTube, TikTok, Instagram, LinkedIn & X via Zernio"
              }
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  zernioAccounts.length > 0 ? "bg-emerald-400" : "bg-rose-500"
                }`}
              />
              <Send className="w-3 h-3" />
              <span className="hidden sm:inline">
                {zernioAccounts.length > 0
                  ? `Socials (${zernioAccounts.length})`
                  : "Socials"}
              </span>
            </button>

            <button
              type="button"
              onClick={focusGenerator}
              className="h-9 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold transition cursor-pointer"
            >
              New Reel
            </button>
          </div>
        </div>
      </header>

      <main
        className={`relative max-w-6xl mx-auto px-6 pt-14 sm:pt-20 pb-28 ${
          fullscreenOpen ? "z-50" : "z-10"
        }`}
      >
        {/* 2. Spacious Centered Hero + Popover Composer */}
        <section className="max-w-3xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.08] text-[11px] font-mono text-zinc-400 mb-6">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            <span>F13 Espresso · Gradium Voice · Tavily · Gemini 4</span>
          </div>

          <h1 className="text-[44px] sm:text-[62px] font-bold tracking-[-0.035em] leading-[1.04] text-white">
            Explain anything in{" "}
            <span className="text-amber-400">30 seconds of motion.</span>
          </h1>

          <p className="mt-4 text-base sm:text-[17px] text-zinc-400 leading-relaxed max-w-xl mx-auto">
            Drop a topic, question, or URL. Get animated vectors, smooth connected
            cuts, character narration, soundtrack music, and a 9:16 MP4.
          </p>

          {/* Roomy Floating Composer */}
          <div ref={composerRef} className="relative mt-9 max-w-2xl mx-auto text-left">
            <form
              onSubmit={handleGenerate}
              className="rounded-2xl bg-[#12151C] border border-white/[0.11] shadow-[0_24px_70px_rgba(0,0,0,0.6)] p-2.5"
            >
              <input
                ref={inputRef}
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="What should we turn into a viral vector reel?"
                className="w-full px-3.5 py-3 text-[15px] text-white placeholder:text-zinc-500 focus:outline-none bg-transparent"
              />

              <div className="mt-1 pt-2.5 border-t border-white/[0.07] flex flex-wrap items-center gap-2 px-1">
                {brands.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setOpenPopover((p) => (p === "brand" ? null : "brand"))
                    }
                    className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition cursor-pointer ${
                      activeBrand || openPopover === "brand"
                        ? "bg-emerald-400/12 text-emerald-200 border-emerald-400/40"
                        : "bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border-white/[0.08]"
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="max-w-[120px] truncate">
                      {activeBrand ? `Brand: ${activeBrand.name}` : "Brand Center"}
                    </span>
                    <ChevronDown className="w-3 h-3 opacity-60" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setOpenPopover((p) => (p === "style" ? null : "style"))
                  }
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition cursor-pointer ${
                    openPopover === "style"
                      ? "bg-white/[0.14] text-white border-amber-400/50"
                      : "bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border-white/[0.08]"
                  }`}
                >
                  <Palette className="w-3.5 h-3.5 text-zinc-400" />
                  <span>
                    {mode === "auto" && theme === "auto"
                      ? "Style & Format: Auto"
                      : `${
                          mode === "auto"
                            ? "Auto"
                            : MODE_OPTIONS.find((m) => m.id === mode)?.label
                        } · ${theme === "auto" ? "Auto Style" : THEMES[theme].name}`}
                  </span>
                  <ChevronDown className="w-3 h-3 opacity-60" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setOpenPopover((p) => (p === "voice" ? null : "voice"))
                  }
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition cursor-pointer ${
                    openPopover === "voice"
                      ? "bg-white/[0.14] text-white border-amber-400/50"
                      : "bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border-white/[0.08]"
                  }`}
                >
                  <AudioWaveform className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    {mood === "auto" && voiceId === "auto"
                      ? "Tone & Voice: Auto"
                      : `Tone: ${
                          mood === "auto"
                            ? "Auto"
                            : MOODS.find((m) => m.id === mood)?.label
                        }`}
                  </span>
                  <ChevronDown className="w-3 h-3 opacity-60" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setOpenPopover((p) => (p === "format" ? null : "format"))
                  }
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition cursor-pointer ${
                    openPopover === "format"
                      ? "bg-white/[0.14] text-white border-amber-400/50"
                      : "bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border-white/[0.08]"
                  }`}
                >
                  <SlidersHorizontal className="w-3 h-3 text-zinc-400" />
                  <span>
                    {numScenes}s · {createMusicEnabled ? "Music" : "Mute"} ·{" "}
                    {createThumbnailEnabled ? "Thumb On" : "No Thumb"}
                  </span>
                </button>

                <button
                  type="submit"
                  disabled={submitting || isGenerating || !topic.trim()}
                  className="ml-auto h-9 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs sm:text-[13px] shadow-[0_0_24px_rgba(245,197,24,0.25)] transition disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
                >
                  {submitting || isGenerating ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{activeReel?.progress_pct || 5}%</span>
                    </>
                  ) : (
                    <>
                      <span>Generate</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Popover 0: Fab16 Brand Brain Picker */}
            {openPopover === "brand" && (
              <div className="absolute left-0 mt-2 z-40 w-80 rounded-2xl bg-[#151922] border border-white/[0.12] shadow-2xl p-3 space-y-1.5">
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    FAB16 Brand Center DNA
                  </span>
                  <Link
                    href="/new"
                    className="text-[11px] font-semibold text-amber-400 hover:underline"
                  >
                    + New Brand
                  </Link>
                </div>
                <button
                  type="button"
                  onClick={() => applyBrandDna(null)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left border transition cursor-pointer ${
                    !activeBrand
                      ? "bg-amber-400 text-zinc-950 border-amber-400 font-semibold"
                      : "bg-black/30 text-zinc-300 border-white/[0.06] hover:bg-white/[0.06]"
                  }`}
                >
                  <span className="text-xs">Freestyle (No Brand Lock)</span>
                  <span className="text-[10px] opacity-75">Any topic</span>
                </button>
                {brands.map((b) => {
                  const accent =
                    b.tokens?.colors?.find((c) => c.role === "accent")?.hex || "#F5C518";
                  const isSel = b.id === selectedBrandId;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => applyBrandDna(b)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left border transition cursor-pointer ${
                        isSel
                          ? "bg-emerald-400/15 text-white border-emerald-400/45"
                          : "bg-black/30 text-zinc-200 border-white/[0.06] hover:bg-white/[0.06]"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: accent }}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{b.name}</div>
                          <div className="text-[10px] text-zinc-400 truncate">
                            {b.tokens?.tagline || b.category}
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-zinc-500 shrink-0">
                        {b.tokens?.motion_sonic?.vectorreel_theme || "vox"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Popover 1: Style & Theme */}
            {openPopover === "style" && (
              <div className="absolute left-0 mt-2 z-40 w-80 rounded-2xl bg-[#151922] border border-white/[0.12] shadow-2xl p-4 space-y-4">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 block mb-2">
                    Format
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {MODE_OPTIONS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setMode(m.id);
                          if (m.id !== "auto") {
                            selectMood(MODE_DEFAULT_MOOD[m.id]);
                          }
                        }}
                        className={`py-2 px-3 rounded-xl text-xs font-medium text-left border transition cursor-pointer ${
                          m.id === "auto" ? "col-span-2" : ""
                        } ${
                          mode === m.id
                            ? "bg-amber-400 text-zinc-950 border-amber-400 font-semibold"
                            : "bg-black/30 text-zinc-300 border-white/[0.07] hover:bg-white/[0.06]"
                        }`}
                      >
                        {m.id === "auto" ? "✨ Auto (match topic)" : m.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 block mb-2">
                    Visual Style
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTheme("auto")}
                      className={`col-span-2 flex items-center gap-2 py-2 px-3 rounded-xl text-xs font-medium border transition cursor-pointer ${
                        theme === "auto"
                          ? "bg-amber-400 text-zinc-950 border-amber-400 font-semibold"
                          : "border-white/[0.07] bg-black/30 text-zinc-300 hover:bg-white/[0.06]"
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>Auto (match topic & vibe)</span>
                    </button>
                    {(Object.keys(THEMES) as ThemeId[]).map((tid) => (
                      <button
                        key={tid}
                        type="button"
                        onClick={() => {
                          setTheme(tid);
                          setPreviewTheme(tid);
                        }}
                        className={`flex items-center gap-2 py-2 px-3 rounded-xl text-xs font-medium border transition cursor-pointer ${
                          theme === tid
                            ? "border-amber-400/70 bg-white/[0.09] text-white"
                            : "border-white/[0.07] bg-black/30 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-full border border-white/25 shrink-0"
                          style={{ backgroundColor: THEMES[tid].accent }}
                        />
                        <span className="truncate">{THEMES[tid].name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Popover 2: Tone & Voice */}
            {openPopover === "voice" && (
              <div className="absolute left-12 mt-2 z-40 w-[340px] rounded-2xl bg-[#151922] border border-white/[0.12] shadow-2xl p-4 space-y-4">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 block mb-2">
                    Reading Mood & Character
                  </span>
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => selectMood("auto")}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left border transition cursor-pointer ${
                        mood === "auto"
                          ? "bg-amber-400 text-zinc-950 border-amber-400"
                          : "bg-black/30 text-zinc-200 border-white/[0.06] hover:bg-white/[0.06]"
                      }`}
                    >
                      <span className="text-xs font-semibold">✨ Auto</span>
                      <span
                        className={`text-[11px] ${
                          mood === "auto" ? "text-zinc-900/80" : "text-zinc-500"
                        }`}
                      >
                        Match video tone &amp; voice
                      </span>
                    </button>
                    {MOODS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => selectMood(m.id)}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left border transition cursor-pointer ${
                          mood === m.id
                            ? "bg-amber-400 text-zinc-950 border-amber-400"
                            : "bg-black/30 text-zinc-200 border-white/[0.06] hover:bg-white/[0.06]"
                        }`}
                      >
                        <span className="text-xs font-semibold">{m.label}</span>
                        <span
                          className={`text-[11px] ${
                            mood === m.id ? "text-zinc-900/80" : "text-zinc-500"
                          }`}
                        >
                          {m.hint}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      Gradium Narrator
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenPopover(null);
                        setVoiceModalOpen(true);
                      }}
                      className="text-[11px] font-semibold text-amber-400 hover:underline cursor-pointer"
                    >
                      + Design / Clone
                    </button>
                  </div>
                  <select
                    value={voiceId}
                    onChange={(e) => setVoiceId(e.target.value)}
                    className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3 py-2 text-xs text-zinc-100"
                  >
                    <option value="auto" className="bg-zinc-900">
                      ✨ Auto (match tone &amp; language)
                    </option>
                    {filteredVoices.map((v) => (
                      <option key={v.uid} value={v.uid} className="bg-zinc-900">
                        {v.name} ({v.language.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Popover 3: Scenes, Language & Background Music */}
            {openPopover === "format" && (
              <div className="absolute right-16 mt-2 z-40 w-72 rounded-2xl bg-[#151922] border border-white/[0.12] shadow-2xl p-4 space-y-3.5">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 block mb-1.5">
                    Scenes
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setNumScenes(n)}
                        className={`py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                          numScenes === n
                            ? "bg-amber-400 text-zinc-950 border-amber-400"
                            : "bg-black/30 text-zinc-300 border-white/[0.07]"
                        }`}
                      >
                        {n} beats
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      Background Music
                    </span>
                    <button
                      type="button"
                      onClick={() => setCreateMusicEnabled((v) => !v)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                        createMusicEnabled
                          ? "bg-amber-400 text-zinc-950"
                          : "bg-white/10 text-zinc-400"
                      }`}
                    >
                      {createMusicEnabled ? "ON" : "OFF"}
                    </button>
                  </div>
                  <select
                    value={createMusicTrack}
                    disabled={!createMusicEnabled}
                    onChange={(e) => setCreateMusicTrack(e.target.value)}
                    className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3 py-2 text-xs text-zinc-100 disabled:opacity-40"
                  >
                    <option value="" className="bg-zinc-900">
                      ✨ Auto-match to topic & mood
                    </option>
                    {musicTracks.map((t) => (
                      <option key={t.id} value={t.id} className="bg-zinc-900">
                        {t.name} — {t.vibe}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      Create Thumbnail (Nano Banana 2.1)
                    </span>
                    <button
                      type="button"
                      onClick={() => setCreateThumbnailEnabled((v) => !v)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                        createThumbnailEnabled
                          ? "bg-amber-400 text-zinc-950"
                          : "bg-white/10 text-zinc-400"
                      }`}
                    >
                      {createThumbnailEnabled ? "ON" : "OFF"}
                    </button>
                  </div>
                  <input
                    type="text"
                    value={createThumbnailPrompt}
                    disabled={!createThumbnailEnabled}
                    onChange={(e) => setCreateThumbnailPrompt(e.target.value)}
                    placeholder="Auto — or describe cover / put in prompt"
                    className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 disabled:opacity-40"
                  />
                </div>

                <div>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 block mb-1.5">
                    Language
                  </span>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3 py-2 text-xs text-zinc-100"
                  >
                    <option value="en" className="bg-zinc-900">English</option>
                    <option value="de" className="bg-zinc-900">Deutsch</option>
                    <option value="fr" className="bg-zinc-900">Français</option>
                    <option value="es" className="bg-zinc-900">Español</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Active FAB16 Brand Brain Context Ribbon */}
          {activeBrand && (
            <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-2.5 px-4 py-1.5 rounded-full bg-emerald-400/[0.08] border border-emerald-400/25 text-xs text-emerald-200">
              <span
                className="w-2 h-2 rounded-full"
                style={{
                  backgroundColor:
                    activeBrand.tokens?.colors?.find((c) => c.role === "accent")?.hex ||
                    "#34D399",
                }}
              />
              <span>
                Using <strong className="text-white">{activeBrand.name}</strong> DNA (
                {activeBrand.tokens?.motion_sonic?.voice_mood || "curious"} ·{" "}
                {activeBrand.tokens?.motion_sonic?.vectorreel_theme || "vox"})
              </span>
              <Link
                href={`/brand/${activeBrand.id}`}
                className="inline-flex items-center gap-1 font-semibold text-amber-300 hover:underline"
              >
                Open Brand Workspace <ArrowUpRight className="w-3 h-3" />
              </Link>
              <button
                type="button"
                onClick={() => applyBrandDna(null)}
                className="text-emerald-300/60 hover:text-white cursor-pointer"
                title="Clear brand context"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Quick-Try Chips (Brand Schedule Ideas when a FAB16 Brand is active!) */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {activeBrand && activeBrand.schedule?.length > 0
              ? activeBrand.schedule
                  .filter((s) => s.channel === "vectorreel" || s.generation_prompt)
                  .slice(0, 3)
                  .map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setTopic(s.generation_prompt || s.title);
                        setMode("explainer");
                        if (s.mood) selectMood(s.mood);
                        inputRef.current?.focus();
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-emerald-400/[0.06] hover:bg-emerald-400/[0.14] border border-emerald-400/25 text-xs text-emerald-200 hover:text-white transition cursor-pointer"
                    >
                      {s.title}
                    </button>
                  ))
              : QUICK_PROMPTS.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => {
                      setTopic(q.topic);
                      setMode(q.mode);
                      selectMood(q.mood);
                      setTheme(q.theme);
                      setPreviewTheme(q.theme);
                      inputRef.current?.focus();
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-xs text-zinc-400 hover:text-white transition cursor-pointer"
                  >
                    {q.label}
                  </button>
                ))}
          </div>

          {errorMsg && (
            <div className="mt-4 inline-block rounded-full bg-rose-500/15 border border-rose-500/30 px-4 py-1.5 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}
        </section>

        {/* 3. Signature VectorReel Dark Cinema Theater Deck */}
        <section
          id="theater"
          ref={theaterRef}
          className="mt-14 rounded-3xl bg-[#10131A] border border-white/[0.08] shadow-[0_32px_90px_rgba(0,0,0,0.65)] scroll-mt-20"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px)",
            backgroundSize: "40px 40px",
          }}
        >
          {/* Studio Control Header (includes Live Swappable Music Track + Tone + Review + Fullscreen!) */}
          <div className="px-5 sm:px-7 py-4 border-b border-white/[0.07] bg-[#12151D]/90 backdrop-blur-sm rounded-t-3xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/40 border border-white/[0.08] max-w-[300px]">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isGenerating
                      ? "bg-amber-400 animate-pulse"
                      : "bg-emerald-400"
                  }`}
                />
                <span className="text-xs font-semibold text-white truncate">
                  {activeReel?.title || activeReel?.topic || "Ready to generate"}
                </span>
              </div>

              {activeReel && activeReel.status === "ready" && (
                <button
                  type="button"
                  onClick={handleOpenReview}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.09] text-xs font-medium text-zinc-200 transition cursor-pointer"
                >
                  {activeReel.review?.status === "running" ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                      <span>Reviewing...</span>
                    </>
                  ) : activeReel.review?.status === "ready" ? (
                    <>
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                      <span>Review {activeReel.review.score.toFixed(1)}/10</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                      <span>AI Review</span>
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Thumbnail Studio button (view, download, or regenerate cover separately!) */}
              {activeReel && activeReel.status === "ready" && (
                <button
                  type="button"
                  onClick={() => setThumbnailModalMode("reel")}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.09] text-xs font-medium text-zinc-200 transition cursor-pointer"
                  title="View or customize Nano Banana 2.1 thumbnail cover"
                >
                  {activeReel.thumbnail_status === "generating" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                  ) : (
                    <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  <span>Thumbnail</span>
                </button>
              )}

              {/* AI Prompt Editor button — sends current timestamp silently in background! */}
              {activeReel && activeReel.status === "ready" && (
                <button
                  type="button"
                  onClick={() => setPromptEditOpen(true)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-xs font-semibold text-amber-300 transition cursor-pointer"
                  title="Edit scenes or style with an AI prompt"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>Edit with AI</span>
                </button>
              )}

              {/* Live Visual Format Switcher + Post-Gen Brand Outro Toggle */}
              {activeReel && activeReel.status === "ready" && (
                <>
                  <select
                    value={activeReel.visual_format || "full_bleed"}
                    onChange={async (e) => {
                      const nextFmt = e.target.value as VideoFormat;
                      try {
                        const updated = await updateReelFormatApi(activeReel.id, nextFmt);
                        setActiveReel(updated);
                        setRecentReels((prev) =>
                          prev.map((r) => (r.id === updated.id ? updated : r))
                        );
                      } catch {
                        // ignore
                      }
                    }}
                    title="Switch video layout format"
                    className="h-8 rounded-xl bg-black/40 border border-white/[0.09] px-2.5 text-xs text-zinc-200 focus:outline-none cursor-pointer"
                  >
                    {VIDEO_FORMATS.map((vf) => (
                      <option key={vf.id} value={vf.id} className="bg-zinc-900">
                        {vf.label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const updated = await toggleReelOutroApi(activeReel.id, {
                          outro_enabled: !activeReel.outro_enabled,
                          outro_cta:
                            activeReel.outro_cta ||
                            (activeReel.brand_name
                              ? `Explore ${activeReel.brand_name}`
                              : "Follow for more"),
                        });
                        setActiveReel(updated);
                        setRecentReels((prev) =>
                          prev.map((r) => (r.id === updated.id ? updated : r))
                        );
                      } catch {
                        // ignore
                      }
                    }}
                    className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                      activeReel.outro_enabled
                        ? "bg-violet-500/25 border-violet-400/55 text-violet-200"
                        : "bg-white/[0.04] border-white/[0.09] text-zinc-300 hover:border-violet-400/45"
                    }`}
                    title="Toggle 2.6s Brand Promo Outro cut at the end of this video"
                  >
                    <span>{activeReel.outro_enabled ? "Outro ON" : "+ Outro"}</span>
                  </button>
                </>
              )}

              {/* Live Music Toggle + Instant Track Selector (works BEFORE & WHILE PLAYING!) */}
              {activeReel && activeReel.status === "ready" && (
                <div className="inline-flex items-center h-8 rounded-xl bg-black/40 border border-white/[0.09] overflow-hidden">
                  <button
                    type="button"
                    onClick={handleToggleLiveMusic}
                    className={`h-full px-2.5 inline-flex items-center gap-1 text-xs font-medium transition cursor-pointer border-r border-white/[0.08] ${
                      activeMusicEnabled
                        ? "text-amber-400 bg-amber-400/10"
                        : "text-zinc-500 hover:text-zinc-300"
                    }`}
                    title={activeMusicEnabled ? "Turn music off" : "Turn music on"}
                  >
                    <Music className="w-3.5 h-3.5" />
                    <span className="text-[10px] font-mono">
                      {activeMusicEnabled ? "ON" : "OFF"}
                    </span>
                  </button>
                  <select
                    aria-label="Background Music Track"
                    value={activeMusicTrack}
                    onChange={(e) => handleSwapLiveMusicTrack(e.target.value)}
                    className={`h-full bg-transparent px-2 text-xs focus:outline-none cursor-pointer max-w-[145px] ${
                      activeMusicEnabled ? "text-zinc-200" : "text-zinc-500"
                    }`}
                  >
                    {musicTracks.map((t) => (
                      <option key={t.id} value={t.id} className="bg-zinc-900 text-zinc-100">
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Live Tone Switcher Popover */}
              {activeReel && activeReel.status === "ready" && (
                <div className="relative" data-tone-popover>
                  <button
                    type="button"
                    disabled={Boolean(revoicingMood)}
                    onClick={() =>
                      setOpenPopover((p) =>
                        p === "toneSwitch" ? null : "toneSwitch"
                      )
                    }
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.09] text-xs font-medium text-zinc-200 transition cursor-pointer"
                  >
                    {revoicingMood ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                    ) : (
                      <AudioWaveform className="w-3.5 h-3.5 text-amber-400" />
                    )}
                    <span>
                      {revoicingMood ? "Switching..." : currentMoodLabel}
                    </span>
                    <ChevronDown className="w-3 h-3 opacity-60" />
                  </button>

                  {openPopover === "toneSwitch" && (
                    <div className="absolute right-0 mt-2 z-40 w-64 rounded-2xl bg-[#151922] border border-white/[0.12] shadow-2xl p-2 space-y-1">
                      <p className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                        Re-voice this reel (~5s)
                      </p>
                      {MOODS.map((m) => {
                        const isCur = (activeReel.mood || "curious") === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => handleSwitchActiveMood(m.id)}
                            className={`w-full text-left px-3 py-2 rounded-xl transition cursor-pointer ${
                              isCur
                                ? "bg-amber-400 text-zinc-950"
                                : "hover:bg-white/[0.07] text-zinc-200"
                            }`}
                          >
                            <div className="text-xs font-semibold">{m.label}</div>
                            <div
                              className={`text-[10px] ${
                                isCur ? "text-zinc-900/75" : "text-zinc-500"
                              }`}
                            >
                              {m.hint}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleCopyCaption}
                disabled={!activeReel?.social_caption}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.09] text-xs font-medium text-zinc-300 transition disabled:opacity-35 cursor-pointer"
                title="Copy TikTok/IG caption & hashtags"
              >
                {copiedCaption ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={handleShare}
                disabled={!activeReel || activeReel.status !== "ready"}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.09] text-xs font-medium text-zinc-300 transition disabled:opacity-35 cursor-pointer"
                title="Share reel link"
              >
                {copiedLink ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Share2 className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleExportMp4(activeReel)}
                disabled={
                  !activeReel ||
                  activeReel.status !== "ready" ||
                  exporting ||
                  activeReel.mp4_status === "rendering"
                }
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold transition disabled:opacity-35 cursor-pointer"
              >
                {exporting || activeReel?.mp4_status === "rendering" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Export MP4</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPublishInitialTab("publish");
                  setPublishModalOpen(true);
                }}
                disabled={!activeReel || activeReel.status !== "ready"}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/35 text-xs font-semibold text-emerald-300 transition disabled:opacity-35 cursor-pointer"
                title="Publish or schedule to TikTok, Instagram, YouTube, LinkedIn & X via Zernio"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Publish</span>
              </button>

              <button
                type="button"
                onClick={() => setFullscreenOpen(true)}
                disabled={!activeReel || activeReel.status !== "ready"}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-white transition disabled:opacity-35 cursor-pointer"
                title="Seamless Fullscreen Cinema"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Fullscreen</span>
              </button>
            </div>
          </div>

          {/* Spacious Centered Theater Stage — ONE SINGLE PERSISTENT ReelPlayer INSTANCE! */}
          <div className="px-6 py-6 sm:py-7 flex flex-col items-center justify-center">
            {/* Reserve inline height cleanly while player elevates seamlessly to Fullscreen */}
            <div ref={playerFrameRef} className="relative min-h-[560px] flex items-center justify-center">
              <div
                className={
                  fullscreenOpen
                    ? "fixed inset-0 z-50 bg-[#07080B]/95 backdrop-blur-xl flex flex-col items-center justify-center p-6 transition-all duration-300"
                    : "relative transition-all duration-300"
                }
                onClick={() => {
                  if (fullscreenOpen) setFullscreenOpen(false);
                }}
              >
                {/* Fullscreen Top Controls (Music live-swap + Download + Close) */}
                {fullscreenOpen && activeReel && (
                  <div
                    className="absolute top-5 inset-x-6 flex flex-wrap items-center justify-between gap-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="text-white">
                      <p className="text-sm font-semibold">
                        {activeReel.title || activeReel.topic}
                      </p>
                      <p className="text-[11px] font-mono text-zinc-400">
                        {currentMoodLabel} tone · {activeReel.scenes.length} beats
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {/* AI Prompt Edit directly from Fullscreen with live timestamp context */}
                      <button
                        type="button"
                        onClick={() => setPromptEditOpen(true)}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-300 text-xs font-semibold transition cursor-pointer"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Edit with AI</span>
                      </button>

                      {/* Live Music Swap RIGHT inside Fullscreen without stopping! */}
                      <div className="inline-flex items-center h-9 rounded-full bg-white/10 border border-white/15 overflow-hidden">
                        <button
                          type="button"
                          onClick={handleToggleLiveMusic}
                          className={`h-full px-3 inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer ${
                            activeMusicEnabled ? "text-amber-400" : "text-zinc-400"
                          }`}
                        >
                          <Music className="w-3.5 h-3.5" />
                          {activeMusicEnabled ? "ON" : "OFF"}
                        </button>
                        <select
                          value={activeMusicTrack}
                          onChange={(e) => handleSwapLiveMusicTrack(e.target.value)}
                          className="h-full bg-transparent pr-3 pl-1 text-xs text-white focus:outline-none cursor-pointer max-w-[160px]"
                        >
                          {musicTracks.map((t) => (
                            <option key={t.id} value={t.id} className="bg-zinc-900">
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleExportMp4(activeReel)}
                        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-amber-400 text-zinc-950 text-xs font-bold hover:bg-amber-300 transition cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> MP4
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setFullscreenOpen(false);
                          setPublishInitialTab("publish");
                          setPublishModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-emerald-400/20 hover:bg-emerald-400/30 border border-emerald-400/40 text-emerald-300 text-xs font-bold transition cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" /> Publish
                      </button>

                      <button
                        type="button"
                        onClick={() => setFullscreenOpen(false)}
                        className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                        aria-label="Exit fullscreen"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                <div
                  className="relative"
                  onClick={(e) => e.stopPropagation()}
                >
                  {!fullscreenOpen && (
                    <div
                      className="pointer-events-none absolute -inset-8 rounded-[48px] blur-3xl opacity-20"
                      style={{
                        background: `radial-gradient(circle, ${THEMES[previewTheme].accent}, transparent 70%)`,
                      }}
                    />
                  )}
                  <ReelPlayer
                    reel={activeReel}
                    activeTheme={previewTheme}
                    selectedScenePos={selectedScenePos}
                    jumpNonce={jumpNonce}
                    musicEnabled={activeMusicEnabled}
                    musicTrackUrl={activeMusicTrackUrl}
                    fullscreen={fullscreenOpen}
                    onToggleFullscreen={() => setFullscreenOpen((f) => !f)}
                    onScenePosChange={setSelectedScenePos}
                    onTimeChange={(t) => {
                      currentTimeRef.current = t;
                    }}
                  />
                </div>
              </div>
            </div>

            {editToast && (
              <div className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-xs">
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{editToast}</span>
                <button
                  type="button"
                  onClick={() => setEditToast(null)}
                  className="ml-1 text-emerald-300/70 hover:text-white cursor-pointer"
                  aria-label="Dismiss"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {(isGenerating || revoicingMood) && (
              <div className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-amber-400/15 border border-amber-400/30 text-amber-200 text-xs">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                <span>
                  {revoicingMood
                    ? `Re-voicing scenes in ${MOODS.find((m) => m.id === revoicingMood)?.label} tone...`
                    : activeReel?.progress_message}
                </span>
              </div>
            )}

            {/* Clean Horizontally Scrollable Connected Filmstrip Timeline (Fits 4 beats cleanly on desktop; scrolls smoothly on 5+ beats or narrow screens!) */}
            {activeReel && activeReel.scenes.length > 0 && (
              <div className="mt-7 w-full overflow-x-auto pb-2.5">
                <div className="mx-auto w-max flex items-center gap-2 px-2 py-1">
                {activeReel.scenes.map((sc, idx) => {
                  const active = selectedScenePos === idx;
                  const thumbSrc = mediaUrl(sc.raster_url || sc.svg_url);
                  const transLabel =
                    TRANSITION_LABELS[sc.transition_to_next || "morph_lift"] || "morph";
                  return (
                    <React.Fragment key={`${activeReel.id}-${sc.index}`}>
                      <div
                        onClick={() => {
                          if (sc.svg_url) {
                            setSelectedScenePos(idx);
                            setJumpNonce((n) => n + 1);
                          }
                        }}
                        className={`group shrink-0 flex items-center gap-2 p-1.5 pr-2.5 rounded-2xl border cursor-pointer transition ${
                          active
                            ? "bg-white/[0.09] border-amber-400/80 shadow-[0_0_24px_rgba(245,197,24,0.14)]"
                            : "bg-black/35 border-white/[0.07] hover:border-white/20 opacity-75 hover:opacity-100"
                        }`}
                      >
                        <div className="w-9 h-10 rounded-xl bg-[#FFFFFF] p-1 flex items-center justify-center shrink-0 overflow-hidden">
                          {thumbSrc ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={thumbSrc}
                              alt={sc.headline}
                              className="max-w-full max-h-full object-contain"
                            />
                          ) : (
                            <Loader2 className="w-3.5 h-3.5 text-zinc-500 animate-spin" />
                          )}
                        </div>
                        <div className="min-w-0 max-w-[100px]">
                          <div className="text-[10px] font-mono text-zinc-500">
                            0{idx + 1} · {sc.duration_s.toFixed(1)}s
                          </div>
                          <div className="text-xs font-semibold text-zinc-100 truncate">
                            {sc.headline}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingScene(sc);
                          }}
                          className="p-1 rounded-lg text-zinc-500 hover:text-amber-400 hover:bg-white/[0.06] transition cursor-pointer"
                          title="Edit beat"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      </div>

                      {idx < activeReel.scenes.length - 1 && (
                        <span className="inline-flex shrink-0 items-center px-1.5 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.07] text-[10px] font-mono text-zinc-500">
                          → {transLabel}
                        </span>
                      )}
                    </React.Fragment>
                  );
                })}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 4. Spacious Generated Reels Poster Wall */}
        <section id="reels" className="mt-20 scroll-mt-24">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-7">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Generated Reels
              </h2>
              <p className="text-sm text-zinc-400 mt-1">
                Play in the theater, launch fullscreen, or export 1080×1920 MP4.
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-xl bg-white/[0.04] border border-white/[0.07] p-1">
              {GALLERY_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setGalleryFilter(f.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                    galleryFilter === f.id
                      ? "bg-amber-400 text-zinc-950 font-semibold"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {filteredGalleryReels.map((r, cardIdx) => {
              const cardTheme = THEMES[r.theme] || THEMES.vox;
              const darkCard =
                r.theme === "kurzgesagt" ||
                r.theme === "startup" ||
                (r.theme === "vox" && cardIdx % 2 === 1);
              const firstScene = r.scenes.find((s) => s.svg_url);
              const firstArt = firstScene
                ? mediaUrl(firstScene.raster_url || firstScene.svg_url)
                : null;
              const coverThumb = mediaUrl(r.thumbnail_url);
              const isSelected = activeReel?.id === r.id;

              return (
                <div
                  key={r.id}
                  onClick={() => selectReelFromGallery(r, false)}
                  className={`group relative aspect-[9/14] rounded-3xl overflow-hidden flex flex-col justify-between p-5 cursor-pointer transition-all duration-300 hover:-translate-y-1 ${
                    isSelected
                      ? "ring-2 ring-amber-400 shadow-[0_22px_50px_rgba(245,197,24,0.18)]"
                      : "ring-1 ring-white/[0.1] hover:ring-white/25 shadow-[0_18px_45px_rgba(0,0,0,0.45)]"
                  }`}
                  style={{
                    backgroundColor: coverThumb
                      ? "#0B0D11"
                      : darkCard
                      ? "#141720"
                      : cardTheme.bg,
                  }}
                >
                  {/* Full-bleed Nano Banana 2.1 Thumbnail Cover when generated! */}
                  {coverThumb && (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={coverThumb}
                        alt={r.title || r.topic}
                        className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/65 via-transparent to-black/80" />
                    </>
                  )}

                  <div className="z-10">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span
                        className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full backdrop-blur-sm"
                        style={{
                          backgroundColor:
                            coverThumb || darkCard
                              ? "rgba(0,0,0,0.45)"
                              : "rgba(0,0,0,0.07)",
                          color: coverThumb || darkCard ? "#F4F4F5" : cardTheme.muted,
                        }}
                      >
                        {r.mood || r.mode}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          selectReelFromGallery(r, true);
                        }}
                        className="p-1.5 rounded-full opacity-0 group-hover:opacity-100 transition cursor-pointer"
                        style={{
                          backgroundColor:
                            coverThumb || darkCard
                              ? "rgba(0,0,0,0.55)"
                              : "rgba(0,0,0,0.08)",
                          color: coverThumb || darkCard ? "#FFF" : cardTheme.ink,
                        }}
                        title="Watch fullscreen"
                      >
                        <Maximize2 className="w-3 h-3" />
                      </button>
                    </div>
                    {!coverThumb && (
                      <h3
                        className="text-lg font-bold leading-[1.15] tracking-tight line-clamp-2"
                        style={{ color: darkCard ? "#FAFAFA" : cardTheme.ink }}
                      >
                        {r.title || r.topic}
                      </h3>
                    )}
                  </div>

                  {!coverThumb ? (
                    <div className="relative flex-1 min-h-0 overflow-hidden my-3 flex items-center justify-center">
                      {firstArt ? (
                        <div
                          className={`w-full h-full rounded-2xl flex items-center justify-center p-3 transition-transform duration-300 group-hover:scale-105 ${
                            darkCard ? "bg-[#FBF3DC]" : ""
                          }`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={firstArt}
                            alt={r.title || r.topic}
                            className="max-w-full max-h-full object-contain mix-blend-multiply"
                          />
                        </div>
                      ) : (
                        <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
                      )}
                    </div>
                  ) : (
                    <div className="z-10 mt-auto mb-2">
                      <h3 className="text-sm font-bold leading-snug text-white drop-shadow line-clamp-2">
                        {r.title || r.topic}
                      </h3>
                    </div>
                  )}

                  <div className="z-10 flex items-center justify-between pt-1">
                    <span
                      className="px-2.5 py-0.5 rounded-full text-[11px] font-mono tabular-nums backdrop-blur-sm"
                      style={{
                        backgroundColor:
                          coverThumb || darkCard
                            ? "rgba(0,0,0,0.5)"
                            : "rgba(0,0,0,0.08)",
                        color: coverThumb || darkCard ? "#F4F4F5" : cardTheme.ink,
                      }}
                    >
                      {r.total_duration_s > 0
                        ? formatDurationBadge(r.total_duration_s)
                        : "..."}
                    </span>

                    <span className="w-10 h-10 rounded-full bg-white text-zinc-950 flex items-center justify-center shadow-md group-hover:bg-amber-400 transition">
                      <Play className="w-4 h-4 ml-0.5 fill-current" />
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleExportMp4(r);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold transition cursor-pointer hover:bg-amber-400 hover:text-zinc-950 backdrop-blur-sm"
                      style={{
                        backgroundColor:
                          coverThumb || darkCard
                            ? "rgba(0,0,0,0.5)"
                            : "rgba(0,0,0,0.08)",
                        color: coverThumb || darkCard ? "#F4F4F5" : cardTheme.ink,
                      }}
                      title="Download 1080×1920 MP4"
                    >
                      <Download className="w-2.5 h-2.5" />
                      MP4
                    </button>
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              onClick={focusGenerator}
              className="aspect-[9/14] rounded-3xl border border-dashed border-white/[0.15] hover:border-amber-400/60 bg-white/[0.015] hover:bg-amber-400/[0.04] p-6 flex flex-col items-center justify-center text-center gap-3 transition cursor-pointer group"
            >
              <div className="w-12 h-12 rounded-2xl bg-white/[0.05] group-hover:bg-amber-400 text-zinc-300 group-hover:text-zinc-950 flex items-center justify-center transition">
                <Plus className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm font-semibold text-zinc-200 group-hover:text-white">
                  New Vector Reel
                </p>
                <p className="text-xs text-zinc-500 mt-1">
                  Topic or URL → 30s MP4
                </p>
              </div>
            </button>
          </div>
        </section>
      </main>

      {/* Clean Outsourced Modals */}
      <ReviewModal
        open={reviewModalOpen}
        reel={activeReel}
        onClose={() => setReviewModalOpen(false)}
        onUpdated={(updated) => {
          setActiveReel(updated);
          setRecentReels((prev) =>
            prev.map((r) => (r.id === updated.id ? updated : r))
          );
        }}
      />

      <SceneTweakerModal
        key={editingScene ? `${activeReel?.id}-${editingScene.index}` : "closed"}
        reelId={activeReel?.id || ""}
        scene={editingScene}
        onClose={() => setEditingScene(null)}
        onUpdated={(updated) => {
          setActiveReel(updated);
          setRecentReels((prev) =>
            prev.map((r) => (r.id === updated.id ? updated : r))
          );
        }}
      />

      {promptEditOpen && activeReel && (
        <PromptEditModal
          reel={activeReel}
          currentTimestampS={currentTimeRef.current}
          currentSceneIndex={selectedScenePos}
          onClose={() => setPromptEditOpen(false)}
          onApplied={(updated, summary, editedScenes) => {
            setActiveReel(updated);
            if (updated.theme) setPreviewTheme(updated.theme);
            if (typeof updated.music_enabled === "boolean")
              setActiveMusicEnabled(updated.music_enabled);
            if (updated.music_track) setActiveMusicTrack(updated.music_track);
            setRecentReels((prev) =>
              prev.map((r) => (r.id === updated.id ? updated : r))
            );
            setEditToast(summary || "AI edit applied!");
            if (editedScenes.length === 1) {
              const pos = updated.scenes.findIndex((s) => s.index === editedScenes[0]);
              if (pos >= 0) {
                setSelectedScenePos(pos);
                setJumpNonce((n) => n + 1);
              }
            }
          }}
        />
      )}

      {thumbnailModalMode && (
        <ThumbnailModal
          reel={activeReel}
          initialMode={thumbnailModalMode}
          onClose={() => setThumbnailModalMode(null)}
          onReelUpdated={(updated) => {
            setActiveReel(updated);
            setRecentReels((prev) =>
              prev.map((r) => (r.id === updated.id ? updated : r))
            );
            setEditToast("Nano Banana 2.1 thumbnail updated!");
          }}
        />
      )}

      {publishModalOpen && (
        <PublishSocialModal
          reel={activeReel}
          initialTab={publishInitialTab}
          onClose={() => {
            setPublishModalOpen(false);
            fetchZernioStatus()
              .then((st) => setZernioAccounts(st.accounts || []))
              .catch(() => {});
          }}
          onPublished={({ message, reel: updated }) => {
            if (updated) {
              setActiveReel(updated);
              setRecentReels((prev) =>
                prev.map((r) => (r.id === updated.id ? updated : r))
              );
            }
            setEditToast(message || "Sent to Zernio!");
          }}
        />
      )}

      <VoiceDesignerModal
        open={voiceModalOpen}
        language={language}
        onClose={() => setVoiceModalOpen(false)}
        onVoiceCreated={(newUid) => {
          setVoiceId(newUid);
          fetchVoices(true)
            .then((res) => setVoices(res.voices || []))
            .catch(() => {});
        }}
      />

      <AnalyticsModal
        open={analyticsModalOpen}
        onClose={() => setAnalyticsModalOpen(false)}
        onSelectReelId={(rid) => {
          const found = recentReels.find((r) => r.id === rid);
          if (found) {
            selectReelFromGallery(found, false);
          } else {
            fetchReel(rid)
              .then((r) => selectReelFromGallery(r, false))
              .catch(() => {});
          }
        }}
      />
    </div>
  );
}
