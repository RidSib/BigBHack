"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Film,
  Heart,
  Image as ImageIcon,
  Images,
  Loader2,
  MessageCircle,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat2,
  Send,
  Sparkles,
  ThumbsUp,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from "lucide-react";
import {
  CarouselAspect,
  CarouselFormat,
  CarouselPlatform,
  CarouselProject,
  CarouselSlide,
  CarouselSlideRole,
  MoodId,
  MusicTrack,
  addCarouselSlideApi,
  aiEditCarouselApi,
  createCarouselApi,
  deleteCarouselApi,
  deleteCarouselSlideApi,
  exportCarouselMp4Api,
  exportCarouselPdfApi,
  fetchCarouselApi,
  fetchCarouselsApi,
  fetchMusicTracks,
  mediaUrl,
  regenerateCarouselSlideApi,
  toggleCarouselOutroApi,
  updateCarouselApi,
} from "../../lib/api";
import { BrandBrain } from "../../lib/fab16Api";
import { normalizeHex } from "../../lib/brandTheme";
import BrandLogo from "./BrandLogo";
import PublishSocialModal from "../PublishSocialModal";

interface CarouselStudioSectionProps {
  brand: BrandBrain;
  initialCarouselId?: string | null;
  initialStartCreator?: boolean;
  initialPlatform?: CarouselPlatform;
  onCarouselCountChange?: (count: number) => void;
  onBack?: () => void;
}

const FORMAT_OPTIONS: {
  id: CarouselFormat;
  label: string;
  short: string;
  hint: string;
}[] = [
  {
    id: "auto",
    label: "Auto (AI Picks)",
    short: "Auto",
    hint: "AI chooses meme, comic, story, or editorial deck for your brand",
  },
  {
    id: "meme_remix",
    label: "Famous Meme",
    short: "Meme",
    hint: "Distracted Boyfriend, Galaxy Brain, Two Buttons, This Is Fine",
  },
  {
    id: "comic_strip",
    label: "Comic Strip",
    short: "Comic",
    hint: "Cohesive multi-panel illustrated comic with recurring characters",
  },
  {
    id: "story_progression",
    label: "Image Story",
    short: "Story",
    hint: "Progressing visual arc from tension to vivid brand payoff",
  },
  {
    id: "editorial_cards",
    label: "Editorial Deck",
    short: "Editorial",
    hint: "Bold magazine swipe cards (Instagram & future LinkedIn ready)",
  },
  {
    id: "photo_essay",
    label: "Photo Essay",
    short: "Photo",
    hint: "Unified 35mm editorial photography sequence",
  },
];

const FORMAT_BADGE: Record<CarouselFormat, { label: string; cls: string }> = {
  auto: { label: "Auto", cls: "bg-zinc-500/20 text-zinc-200 border-zinc-400/30" },
  meme_remix: { label: "Meme Remix", cls: "bg-amber-400/15 text-amber-300 border-amber-400/35" },
  comic_strip: { label: "Comic Strip", cls: "bg-pink-500/15 text-pink-300 border-pink-400/35" },
  story_progression: { label: "Image Story", cls: "bg-sky-500/15 text-sky-300 border-sky-400/35" },
  editorial_cards: { label: "Editorial Deck", cls: "bg-violet-500/15 text-violet-300 border-violet-400/35" },
  photo_essay: { label: "Photo Essay", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-400/35" },
};

const SLIDE_ROLES: CarouselSlideRole[] = ["hook", "setup", "build", "twist", "punchline", "cta"];

export default function CarouselStudioSection({
  brand,
  initialCarouselId = null,
  initialStartCreator = false,
  initialPlatform = "instagram",
  onCarouselCountChange,
  onBack,
}: CarouselStudioSectionProps) {
  const [carousels, setCarousels] = useState<CarouselProject[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(initialCarouselId);
  const [showCreator, setShowCreator] = useState(initialStartCreator);

  // Music catalog (Instagram only)
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [previewTrackId, setPreviewTrackId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Slideshow player state (Instagram only)
  const [slideIdx, setSlideIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const bgAudioRef = useRef<HTMLAudioElement | null>(null);

  // Creator form state
  const [newPlatform, setNewPlatform] = useState<CarouselPlatform>(initialPlatform);
  const [newTopic, setNewTopic] = useState("");
  const [newFormat, setNewFormat] = useState<CarouselFormat>(
    initialPlatform === "linkedin" ? "editorial_cards" : "auto"
  );
  const [newAspect, setNewAspect] = useState<CarouselAspect>("4:5");
  const [newSlideCount, setNewSlideCount] = useState<number>(5);
  const [newMood, setNewMood] = useState<MoodId | "auto">("auto");
  const [newMusicTrack, setNewMusicTrack] = useState<string>("");
  const [newOutroEnabled, setNewOutroEnabled] = useState<boolean>(false);
  const [newOutroCta, setNewOutroCta] = useState<string>(`Explore ${brand.name}`);
  const [creating, setCreating] = useState(false);
  const [togglingOutro, setTogglingOutro] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Right inspector tabs & slide editing state
  const [inspectorTab, setInspectorTab] = useState<"slide" | "music" | "caption">("slide");
  const [editHeadline, setEditHeadline] = useState("");
  const [editSubtext, setEditSubtext] = useState("");
  const [editPrompt, setEditPrompt] = useState("");
  const [editRole, setEditRole] = useState<CarouselSlideRole>("build");
  const [editMemeRef, setEditMemeRef] = useState("");
  const [editRenderText, setEditRenderText] = useState(true);
  const [editDuration, setEditDuration] = useState(3.2);
  const [slideInstruction, setSlideInstruction] = useState("");
  const [savingSlide, setSavingSlide] = useState(false);
  const [regenSlideId, setRegenSlideId] = useState<string | null>(null);

  // Caption & style state
  const [editTitle, setEditTitle] = useState("");
  const [editCaption, setEditCaption] = useState("");
  const [editHashtags, setEditHashtags] = useState("");
  const [editStyleGuide, setEditStyleGuide] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);

  // Add slide modal
  const [addingSlideOpen, setAddingSlideOpen] = useState(false);
  const [addSlideRole, setAddSlideRole] = useState<CarouselSlideRole>("build");
  const [addSlideHeadline, setAddSlideHeadline] = useState("");
  const [addSlideSubtext, setAddSlideSubtext] = useState("");
  const [addSlidePrompt, setAddSlidePrompt] = useState("");
  const [addingSlideBusy, setAddingSlideBusy] = useState(false);

  // AI Quick Edit bar
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);

  // Export & Publish & Toast feedback
  const [exportingMp4, setExportingMp4] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: "emerald" | "amber" | "rose" } | null>(
    null
  );

  const brandAccent = normalizeHex(
    brand.tokens.colors.find((c) => c.role === "accent")?.hex,
    "#F5C518"
  );
  const brandHandle = useMemo(
    () => brand.name.toLowerCase().replace(/[^a-z0-9]+/g, ""),
    [brand.name]
  );

  const loadCarousels = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await fetchCarouselsApi(brand.id, 40);
      setCarousels(list);
      onCarouselCountChange?.(list.length);
      if (initialStartCreator) {
        setShowCreator(true);
      } else if (initialCarouselId && list.some((c) => c.id === initialCarouselId)) {
        setActiveId(initialCarouselId);
        setShowCreator(false);
      } else if (list.length > 0) {
        setActiveId((prev) => (prev && list.some((c) => c.id === prev) ? prev : list[0].id));
      } else {
        setActiveId(null);
        setShowCreator(true);
      }
    } finally {
      setLoadingList(false);
    }
  }, [brand.id, initialCarouselId, initialStartCreator, onCarouselCountChange]);

  useEffect(() => {
    loadCarousels();
    fetchMusicTracks().then(setTracks).catch(() => {});
  }, [loadCarousels]);

  useEffect(() => {
    if (initialCarouselId) {
      setActiveId(initialCarouselId);
      setShowCreator(false);
    }
  }, [initialCarouselId]);

  const activeCarousel = useMemo(
    () => carousels.find((c) => c.id === activeId) || null,
    [carousels, activeId]
  );
  const isLinkedIn = activeCarousel?.platform === "linkedin";

  // Default LinkedIn decks to Post Copy & PDF tab so manual-posting text is front and center (never Music!)
  useEffect(() => {
    if (!activeCarousel) return;
    if (activeCarousel.platform === "linkedin") {
      setInspectorTab((prev) => (prev === "music" || prev === "slide" ? "caption" : prev));
    }
  }, [activeCarousel?.id, activeCarousel?.platform]);

  // Poll any in-flight carousels (planning / generating_images / slide generating)
  useEffect(() => {
    const inFlight = carousels.filter(
      (c) =>
        !["ready", "error"].includes(c.status) ||
        c.slides.some((s) => s.image_status === "generating") ||
        c.mp4_status === "rendering"
    );
    if (inFlight.length === 0) return;

    const timer = window.setInterval(async () => {
      const results = await Promise.allSettled(inFlight.map((c) => fetchCarouselApi(c.id)));
      setCarousels((prev) => {
        const next = [...prev];
        results.forEach((res) => {
          if (res.status === "fulfilled" && res.value?.id) {
            const idx = next.findIndex((x) => x.id === res.value.id);
            if (idx >= 0) next[idx] = res.value;
          }
        });
        return next;
      });
    }, 2600);
    return () => window.clearInterval(timer);
  }, [carousels]);

  // Keep slideIdx valid when carousel changes
  useEffect(() => {
    if (!activeCarousel) {
      setSlideIdx(0);
      setIsPlaying(false);
      return;
    }
    if (slideIdx >= activeCarousel.slides.length) {
      setSlideIdx(Math.max(0, activeCarousel.slides.length - 1));
    }
  }, [activeCarousel, slideIdx]);

  const activeSlide: CarouselSlide | null =
    activeCarousel && activeCarousel.slides[slideIdx] ? activeCarousel.slides[slideIdx] : null;

  // Sync inspector fields when selected slide or carousel changes
  useEffect(() => {
    if (activeSlide) {
      setEditHeadline(activeSlide.headline || "");
      setEditSubtext(activeSlide.subtext || "");
      setEditPrompt(activeSlide.image_prompt || "");
      setEditRole(activeSlide.role || "build");
      setEditMemeRef(activeSlide.meme_reference || "");
      setEditRenderText(activeSlide.render_text_in_image ?? true);
      setEditDuration(activeSlide.duration_s || 3.2);
      setSlideInstruction("");
    }
  }, [activeSlide?.id, activeSlide?.revision]);

  useEffect(() => {
    if (activeCarousel) {
      setEditTitle(activeCarousel.title || "");
      setEditCaption(activeCarousel.caption || "");
      setEditHashtags((activeCarousel.hashtags || []).map((h) => `#${h.replace(/^#/, "")}`).join(" "));
      setEditStyleGuide(activeCarousel.visual_style_guide || "");
    }
  }, [activeCarousel?.id, activeCarousel?.updated_at]);

  // Background music playback synced with Slideshow Play/Pause
  const activeMusicUrl = useMemo(() => {
    if (!activeCarousel?.music_enabled || !activeCarousel?.music_track) return null;
    return mediaUrl(`/media/music/${activeCarousel.music_track}`);
  }, [activeCarousel?.music_enabled, activeCarousel?.music_track]);

  useEffect(() => {
    const audio = bgAudioRef.current;
    if (!audio) return;
    audio.volume = isMuted ? 0 : Math.max(0, Math.min(1, activeCarousel?.music_volume ?? 0.65));
    if (isPlaying && activeMusicUrl) {
      if (audio.src !== activeMusicUrl) {
        audio.src = activeMusicUrl;
      }
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [isPlaying, isMuted, activeMusicUrl, activeCarousel?.music_volume]);

  // Auto-advance slides while playing slideshow
  useEffect(() => {
    if (!isPlaying || !activeCarousel || activeCarousel.slides.length <= 1) return;
    const durMs = Math.max(1500, Math.round((activeSlide?.duration_s || 3.2) * 1000));
    const timer = window.setTimeout(() => {
      setSlideIdx((prev) => (prev + 1) % activeCarousel.slides.length);
    }, durMs);
    return () => window.clearTimeout(timer);
  }, [isPlaying, slideIdx, activeCarousel, activeSlide?.duration_s]);

  // Stop audio on unmount or carousel switch
  useEffect(() => {
    setIsPlaying(false);
    bgAudioRef.current?.pause();
    previewAudioRef.current?.pause();
    setPreviewTrackId(null);
  }, [activeId]);

  const upsertLocalCarousel = (updated: CarouselProject) => {
    setCarousels((prev) => {
      const exists = prev.some((c) => c.id === updated.id);
      const next = exists ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated, ...prev];
      onCarouselCountChange?.(next.length);
      return next;
    });
  };

  const quickStarters = useMemo(() => {
    const pillar0 = brand.pillars[0]?.name || brand.category;
    const comp0 = brand.competitors[0]?.name || "the old way";
    if (newPlatform === "linkedin") {
      return [
        {
          label: "Framework PDF",
          format: "editorial_cards" as CarouselFormat,
          topic: `5-slide LinkedIn executive playbook breaking down why ${comp0}'s approach fails at ${pillar0} and the exact framework ${brand.name} uses instead`,
        },
        {
          label: "Case Teardown",
          format: "story_progression" as CarouselFormat,
          topic: `Step-by-step LinkedIn PDF teardown showing a real before-to-after transformation powered by ${brand.name} (${brand.tokens.tagline || pillar0})`,
        },
        {
          label: "Industry Myth",
          format: "editorial_cards" as CarouselFormat,
          topic: `Contrarian LinkedIn swipe deck debunking 4 myths in ${brand.category} with sharp visual proof from ${brand.name}`,
        },
      ];
    }
    return [
      {
        label: "Famous Meme",
        format: "meme_remix" as CarouselFormat,
        topic: `Relatable meme carousel for ${brand.name} poking fun at ${comp0}'s clichés vs how ${brand.name} solves ${pillar0}`,
      },
      {
        label: "Comic Strip",
        format: "comic_strip" as CarouselFormat,
        topic: `5-panel illustrated comic strip showing an everyday customer struggle turning into an effortless ${brand.name} win`,
      },
      {
        label: "Image Story",
        format: "story_progression" as CarouselFormat,
        topic: `Progressing visual before-to-after image story bringing ${brand.tokens.tagline || brand.name} to life step by step`,
      },
    ];
  }, [brand, newPlatform]);

  const handleCreateCarousel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTopic.trim() || creating) return;
    setCreating(true);
    setNotice(null);
    const creatingLi = newPlatform === "linkedin";
    try {
      const created = await createCarouselApi({
        topic: newTopic.trim(),
        brand_id: brand.id,
        platform: newPlatform,
        format: newFormat,
        aspect_ratio: creatingLi && newAspect === "9:16" ? "4:5" : newAspect,
        slide_count: newSlideCount,
        mood: newMood,
        music_enabled: !creatingLi,
        music_track: creatingLi ? null : newMusicTrack || null,
        outro_enabled: newOutroEnabled,
        outro_cta: newOutroEnabled ? newOutroCta.trim() : "",
      });
      upsertLocalCarousel(created);
      setActiveId(created.id);
      setSlideIdx(0);
      setShowCreator(false);
      setNewTopic("");
      setNotice({
        text: creatingLi
          ? `LinkedIn PDF Carousel started (${newSlideCount} pages · auto-compiles ready-to-download PDF).`
          : `Instagram Carousel started (${newSlideCount} slides + music).`,
        tone: "emerald",
      });
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : "Could not create carousel",
        tone: "rose",
      });
    } finally {
      setCreating(false);
    }
  };

  const handleSaveSlideMeta = async () => {
    if (!activeCarousel || !activeSlide || savingSlide) return;
    setSavingSlide(true);
    setNotice(null);
    try {
      const updated = await updateCarouselApi(activeCarousel.id, {
        slides: [
          {
            id: activeSlide.id,
            role: editRole,
            headline: editHeadline,
            subtext: editSubtext,
            image_prompt: editPrompt,
            meme_reference: editMemeRef.trim() || null,
            render_text_in_image: editRenderText,
            duration_s: editDuration,
          },
        ],
      });
      upsertLocalCarousel(updated);
      setNotice({ text: `Saved Slide ${slideIdx + 1} settings.`, tone: "emerald" });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "Save failed", tone: "rose" });
    } finally {
      setSavingSlide(false);
    }
  };

  const handleRegenerateSlide = async () => {
    if (!activeCarousel || !activeSlide || regenSlideId) return;
    setRegenSlideId(activeSlide.id);
    setNotice(null);
    try {
      const updated = await regenerateCarouselSlideApi(activeCarousel.id, activeSlide.id, {
        headline: editHeadline,
        subtext: editSubtext,
        image_prompt: editPrompt,
        meme_reference: editMemeRef.trim() || null,
        render_text_in_image: editRenderText,
        instruction: slideInstruction.trim() || undefined,
        use_continuity_ref: true,
      });
      upsertLocalCarousel(updated);
      setSlideInstruction("");
      setNotice({
        text: `Slide ${slideIdx + 1} re-illustrated with Nano Banana 2.1.`,
        tone: "emerald",
      });
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : "Slide regeneration failed",
        tone: "rose",
      });
    } finally {
      setRegenSlideId(null);
    }
  };

  const handleMoveSlide = async (idx: number, delta: -1 | 1) => {
    if (!activeCarousel) return;
    const target = idx + delta;
    if (target < 0 || target >= activeCarousel.slides.length) return;
    const order = activeCarousel.slides.map((s) => s.id);
    const [moved] = order.splice(idx, 1);
    order.splice(target, 0, moved);
    setSlideIdx(target);
    try {
      const updated = await updateCarouselApi(activeCarousel.id, { slide_order: order });
      upsertLocalCarousel(updated);
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "Reorder failed", tone: "rose" });
    }
  };

  const handleDeleteSlide = async (slideId: string) => {
    if (!activeCarousel || activeCarousel.slides.length <= 1) return;
    try {
      const updated = await deleteCarouselSlideApi(activeCarousel.id, slideId);
      upsertLocalCarousel(updated);
      setSlideIdx((prev) => Math.max(0, Math.min(prev, updated.slides.length - 1)));
      setNotice({ text: "Removed slide from carousel.", tone: "amber" });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "Delete failed", tone: "rose" });
    }
  };

  const handleAddSlide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCarousel || !addSlidePrompt.trim() || addingSlideBusy) return;
    setAddingSlideBusy(true);
    setNotice(null);
    try {
      const updated = await addCarouselSlideApi(activeCarousel.id, {
        role: addSlideRole,
        headline: addSlideHeadline.trim(),
        subtext: addSlideSubtext.trim(),
        image_prompt: addSlidePrompt.trim(),
        render_text_in_image: true,
      });
      upsertLocalCarousel(updated);
      setSlideIdx(updated.slides.length - 1);
      setAddingSlideOpen(false);
      setAddSlideHeadline("");
      setAddSlideSubtext("");
      setAddSlidePrompt("");
      setNotice({ text: "Added & illustrated new slide with Nano Banana 2.1.", tone: "emerald" });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "Could not add slide", tone: "rose" });
    } finally {
      setAddingSlideBusy(false);
    }
  };

  const handleSelectMusic = async (trackId: string) => {
    if (!activeCarousel) return;
    try {
      const updated = await updateCarouselApi(activeCarousel.id, {
        music_enabled: true,
        music_track: trackId,
      });
      upsertLocalCarousel(updated);
      setNotice({ text: `Background music set to ${trackId.replace(".mp3", "").replace(/_/g, " ")}.`, tone: "emerald" });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "Could not update music", tone: "rose" });
    }
  };

  const handleToggleMusic = async () => {
    if (!activeCarousel) return;
    const nextEnabled = !activeCarousel.music_enabled;
    const updated = await updateCarouselApi(activeCarousel.id, { music_enabled: nextEnabled });
    upsertLocalCarousel(updated);
  };

  const handleVolumeChange = async (vol: number) => {
    if (!activeCarousel) return;
    if (bgAudioRef.current) bgAudioRef.current.volume = isMuted ? 0 : vol;
    setCarousels((prev) =>
      prev.map((c) => (c.id === activeCarousel.id ? { ...c, music_volume: vol } : c))
    );
    await updateCarouselApi(activeCarousel.id, { music_volume: vol }).catch(() => {});
  };

  const togglePreviewTrack = (track: MusicTrack) => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (previewTrackId === track.id) {
      audio.pause();
      setPreviewTrackId(null);
      return;
    }
    setIsPlaying(false);
    bgAudioRef.current?.pause();
    const url = mediaUrl(track.url);
    if (!url) return;
    audio.src = url;
    audio.volume = 0.7;
    audio.play().catch(() => {});
    setPreviewTrackId(track.id);
  };

  const handleSaveCaptionMeta = async () => {
    if (!activeCarousel || savingMeta) return;
    setSavingMeta(true);
    try {
      const tags = editHashtags
        .split(/[\s,]+/)
        .map((t) => t.replace(/^#/, "").trim())
        .filter(Boolean);
      const updated = await updateCarouselApi(activeCarousel.id, {
        title: editTitle.trim(),
        caption: editCaption,
        hashtags: tags,
        visual_style_guide: editStyleGuide,
      });
      upsertLocalCarousel(updated);
      setNotice({ text: "Saved caption, hashtags & art direction.", tone: "emerald" });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "Save failed", tone: "rose" });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleAiEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCarousel || !aiPrompt.trim() || aiBusy) return;
    setAiBusy(true);
    setNotice(null);
    try {
      const res = await aiEditCarouselApi(activeCarousel.id, {
        prompt: aiPrompt.trim(),
        selected_slide_index: slideIdx,
      });
      upsertLocalCarousel(res.carousel);
      setAiPrompt("");
      setNotice({ text: res.summary || "AI Carousel edit applied.", tone: "emerald" });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "AI edit failed", tone: "rose" });
    } finally {
      setAiBusy(false);
    }
  };

  const handleExportPdf = async (autoDownload = true) => {
    if (!activeCarousel || exportingPdf) return;
    if (autoDownload && activeCarousel.pdf_url && activeCarousel.pdf_status === "ready") {
      const url = mediaUrl(activeCarousel.pdf_url);
      if (url) window.open(`${url}${url.includes("?") ? "&" : "?"}download=1`, "_blank");
      return;
    }
    setExportingPdf(true);
    setNotice(null);
    try {
      const updated = await exportCarouselPdfApi(activeCarousel.id);
      upsertLocalCarousel(updated);
      setNotice({
        text: `Multi-page LinkedIn PDF compiled (${updated.slides.length} pages ready to upload).`,
        tone: "emerald",
      });
      if (autoDownload && updated.pdf_url) {
        const url = mediaUrl(updated.pdf_url);
        if (url) window.open(`${url}${url.includes("?") ? "&" : "?"}download=1`, "_blank");
      }
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "PDF export failed", tone: "rose" });
    } finally {
      setExportingPdf(false);
    }
  };

  const handleCopyTextBlock = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text.trim());
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleExportMp4 = async () => {
    if (!activeCarousel || exportingMp4) return;
    setExportingMp4(true);
    setNotice(null);
    try {
      const updated = await exportCarouselMp4Api(activeCarousel.id);
      upsertLocalCarousel(updated);
      setNotice({
        text: "Music Slideshow MP4 rendered with smooth transitions & background track.",
        tone: "emerald",
      });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "MP4 export failed", tone: "rose" });
    } finally {
      setExportingMp4(false);
    }
  };

  const handleToggleCarouselOutro = async () => {
    if (!activeCarousel || togglingOutro) return;
    setTogglingOutro(true);
    setNotice(null);
    const nextEnabled = !activeCarousel.outro_enabled;
    try {
      const updated = await toggleCarouselOutroApi(activeCarousel.id, {
        outro_enabled: nextEnabled,
        outro_cta: activeCarousel.outro_cta || `Explore ${brand.name}`,
      });
      upsertLocalCarousel(updated);
      if (nextEnabled) {
        setSlideIdx(Math.max(0, updated.slides.length - 1));
        setNotice({ text: "Added Brand Promo Outro slide at the end.", tone: "emerald" });
      } else {
        setSlideIdx((prev) => Math.max(0, Math.min(prev, updated.slides.length - 1)));
        setNotice({
          text: "Removed Brand Promo Outro slide (toggle back ON anytime to restore).",
          tone: "amber",
        });
      }
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : "Could not toggle outro slide",
        tone: "rose",
      });
    } finally {
      setTogglingOutro(false);
    }
  };

  const handleDeleteCarousel = async (cid: string) => {
    await deleteCarouselApi(cid);
    const remaining = carousels.filter((c) => c.id !== cid);
    setCarousels(remaining);
    onCarouselCountChange?.(remaining.length);
    setActiveId(remaining[0]?.id || null);
    if (remaining.length === 0) setShowCreator(true);
  };

  const activeTrackMeta = useMemo(
    () => tracks.find((t) => t.id === activeCarousel?.music_track) || null,
    [tracks, activeCarousel?.music_track]
  );

  const totalSlideshowSec = useMemo(
    () => (activeCarousel?.slides || []).reduce((acc, s) => acc + (s.duration_s || 3.2), 0),
    [activeCarousel?.slides]
  );

  const frameAspectClass =
    activeCarousel?.aspect_ratio === "1:1"
      ? "aspect-square"
      : activeCarousel?.aspect_ratio === "9:16"
      ? "aspect-[9/16] max-h-[540px]"
      : "aspect-[4/5]";

  return (
    <div className="space-y-5">
      {/* Hidden audio elements for live carousel music & track audition */}
      <audio ref={bgAudioRef} loop preload="none" />
      <audio ref={previewAudioRef} onEnded={() => setPreviewTrackId(null)} preload="none" />

      {/* Top Studio Header & Deck Switcher */}
      <div className="rounded-2xl bg-[#0E1118] border border-white/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.09] text-xs font-semibold text-zinc-200 transition cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Generated</span>
            </button>
          )}
          <div
            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
              (showCreator ? newPlatform === "linkedin" : isLinkedIn)
                ? "bg-sky-500/15 border-sky-400/35 text-sky-300"
                : "bg-pink-500/15 border-pink-400/35 text-pink-300"
            }`}
          >
            {(showCreator ? newPlatform === "linkedin" : isLinkedIn) ? (
              <FileText className="w-4 h-4" />
            ) : (
              <Images className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-white">
                {(showCreator ? newPlatform === "linkedin" : isLinkedIn)
                  ? "LinkedIn PDF Carousel Studio"
                  : "Instagram Carousel Studio"}
              </h2>
              <span
                className={`px-2 py-0.5 rounded-full border text-[10px] font-mono ${
                  (showCreator ? newPlatform === "linkedin" : isLinkedIn)
                    ? "bg-sky-500/12 border-sky-400/35 text-sky-300"
                    : "bg-amber-400/12 border-amber-400/30 text-amber-300"
                }`}
              >
                {(showCreator ? newPlatform === "linkedin" : isLinkedIn)
                  ? "Multi-Page PDF · No Music"
                  : "Nano Banana 2.1 + Music"}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 truncate">
              {(showCreator ? newPlatform === "linkedin" : isLinkedIn)
                ? "Swipeable PDF document decks with prominent copy-ready LinkedIn post text."
                : "Memes, comic strips, progressing image stories & editorial swipe decks with background music."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {carousels.slice(0, 5).map((c) => {
            const isCur = c.id === activeId && !showCreator;
            const cLi = c.platform === "linkedin";
            const thumb = mediaUrl(c.slides.find((s) => s.image_url)?.image_url);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setActiveId(c.id);
                  setShowCreator(false);
                }}
                className={`inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-xl border text-xs transition cursor-pointer max-w-[210px] ${
                  isCur
                    ? cLi
                      ? "bg-white/[0.12] border-sky-400/60 text-white font-semibold"
                      : "bg-white/[0.12] border-pink-400/55 text-white font-semibold"
                    : "bg-black/35 border-white/[0.08] text-zinc-400 hover:text-white hover:border-white/20"
                }`}
              >
                {thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumb}
                    alt={c.title}
                    className="w-6 h-7 rounded-md object-cover shrink-0 border border-white/10"
                  />
                ) : (
                  <span className="w-6 h-7 rounded-md bg-white/[0.05] flex items-center justify-center shrink-0">
                    {!["ready", "error"].includes(c.status) ? (
                      <Loader2 className="w-3 h-3 animate-spin text-amber-400" />
                    ) : cLi ? (
                      <FileText className="w-3 h-3 text-sky-300" />
                    ) : (
                      <Images className="w-3 h-3 text-pink-300" />
                    )}
                  </span>
                )}
                <span
                  className={`px-1 py-0.2 rounded text-[9px] font-mono font-bold shrink-0 ${
                    cLi ? "bg-sky-500/20 text-sky-300" : "bg-pink-500/20 text-pink-300"
                  }`}
                >
                  {cLi ? "LI" : "IG"}
                </span>
                <span className="truncate">{c.title || c.topic}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setShowCreator((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showCreator && activeCarousel ? "Back to Editor" : "New Carousel"}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-xl px-4 py-2.5 flex items-center justify-between gap-2 text-xs border ${
            notice.tone === "rose"
              ? "bg-rose-500/10 border-rose-500/30 text-rose-200"
              : notice.tone === "amber"
              ? "bg-amber-400/10 border-amber-400/30 text-amber-200"
              : "bg-emerald-500/10 border-emerald-400/30 text-emerald-200"
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Creator Panel (Instagram Carousel + Music OR LinkedIn PDF Document Carousel) */}
      {showCreator && (
        <form
          onSubmit={handleCreateCarousel}
          className={`rounded-3xl bg-[#0E1118] border p-6 space-y-5 shadow-2xl ${
            newPlatform === "linkedin" ? "border-sky-400/30" : "border-pink-400/25"
          }`}
        >
          {/* Platform Switcher */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setNewPlatform("instagram");
                setNewFormat("auto");
              }}
              className={`rounded-2xl p-3.5 border text-left transition flex items-center gap-3 cursor-pointer ${
                newPlatform === "instagram"
                  ? "bg-pink-500/15 border-pink-400/60 text-white"
                  : "bg-black/35 border-white/[0.08] text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <div className="w-9 h-9 rounded-xl bg-pink-500/20 text-pink-300 flex items-center justify-center shrink-0">
                <Images className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold">Instagram Carousel</p>
                <p className="text-[11px] text-zinc-400 truncate">
                  Swipeable images + background music · Memes, comics &amp; stories
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setNewPlatform("linkedin");
                setNewFormat("editorial_cards");
                if (newAspect === "9:16") setNewAspect("4:5");
              }}
              className={`rounded-2xl p-3.5 border text-left transition flex items-center gap-3 cursor-pointer ${
                newPlatform === "linkedin"
                  ? "bg-sky-500/15 border-sky-400/60 text-white"
                  : "bg-black/35 border-white/[0.08] text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <div className="w-9 h-9 rounded-xl bg-sky-500/20 text-sky-300 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold">LinkedIn Carousel (PDF Document)</p>
                <p className="text-[11px] text-zinc-400 truncate">
                  Downloadable multi-page PDF · No music · Prominent copy-ready post text
                </p>
              </div>
            </button>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span
                className={`text-[10px] font-mono uppercase tracking-[0.18em] ${
                  newPlatform === "linkedin" ? "text-sky-300" : "text-pink-300"
                }`}
              >
                {newPlatform === "linkedin"
                  ? "Create LinkedIn PDF Document Carousel · Nano Banana 2.1"
                  : "Create Instagram Carousel · Nano Banana 2.1 + Music"}
              </span>
              <h3 className="text-lg font-bold text-white mt-0.5">
                {newPlatform === "linkedin"
                  ? `What framework, teardown, or insight should ${brand.name} publish on LinkedIn?`
                  : `What story, meme, or comic should ${brand.name} tell next?`}
              </h3>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quickStarters.map((st) => (
                <button
                  key={st.label}
                  type="button"
                  onClick={() => {
                    setNewTopic(st.topic);
                    setNewFormat(st.format);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.09] text-[11px] text-zinc-200 transition cursor-pointer"
                >
                  ✨ {st.label} idea
                </button>
              ))}
            </div>
          </div>

          <textarea
            rows={3}
            required
            value={newTopic}
            onChange={(e) => setNewTopic(e.target.value)}
            placeholder={
              newPlatform === "linkedin"
                ? `Describe the LinkedIn PDF deck topic for ${brand.name}... (e.g. "5-step teardown on why group polls stall real-life meetups and how structured invites fix attendance")`
                : `Describe the angle, joke, comic premise, or visual story for ${brand.name}... (e.g. "Galaxy Brain meme comparing chaotic 47-message group chats to one effortless invite card")`
            }
            className="w-full rounded-2xl bg-black/50 border border-white/[0.1] px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:border-sky-400/60 focus:outline-none"
          />

          {/* Creative Format Selector */}
          <div className="space-y-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 block">
              Visual Carousel Format (AI adapts to brand voice &amp; style)
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {FORMAT_OPTIONS.map((fmt) => {
                const active = newFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setNewFormat(fmt.id)}
                    className={`rounded-xl p-2.5 border text-left transition cursor-pointer ${
                      active
                        ? "bg-pink-500/15 border-pink-400/60 text-white"
                        : "bg-black/35 border-white/[0.07] text-zinc-400 hover:text-zinc-200 hover:border-white/20"
                    }`}
                  >
                    <p className="text-xs font-bold">{fmt.label}</p>
                    <p className="text-[10px] text-zinc-400 mt-0.5 leading-snug line-clamp-2">
                      {fmt.hint}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`grid grid-cols-2 ${newPlatform === "linkedin" ? "sm:grid-cols-3" : "sm:grid-cols-4"} gap-3 text-xs`}>
            <label className="space-y-1">
              <span className="text-[10px] font-mono uppercase text-zinc-400">
                {newPlatform === "linkedin" ? "PDF Page Ratio" : "Aspect Ratio"}
              </span>
              <select
                value={newAspect}
                onChange={(e) => setNewAspect(e.target.value as CarouselAspect)}
                className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
              >
                <option value="4:5" className="bg-zinc-900">
                  {newPlatform === "linkedin" ? "4:5 Portrait PDF (Best)" : "4:5 IG Portrait (Best)"}
                </option>
                <option value="1:1" className="bg-zinc-900">1:1 Square</option>
                {newPlatform !== "linkedin" && (
                  <option value="9:16" className="bg-zinc-900">9:16 Full Vertical</option>
                )}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-mono uppercase text-zinc-400">
                {newPlatform === "linkedin" ? "PDF Pages" : "Slides"}
              </span>
              <select
                value={newSlideCount}
                onChange={(e) => setNewSlideCount(Number(e.target.value))}
                className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
              >
                {[3, 4, 5, 6, 7].map((n) => (
                  <option key={n} value={n} className="bg-zinc-900">
                    {n} {newPlatform === "linkedin" ? "Pages" : "Slides"}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-mono uppercase text-zinc-400">Tone / Mood</span>
              <select
                value={newMood}
                onChange={(e) => setNewMood(e.target.value as MoodId | "auto")}
                className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
              >
                <option value="auto" className="bg-zinc-900">Auto (Brand DNA)</option>
                <option value="bold" className="bg-zinc-900">Bold / Authoritative</option>
                <option value="curious" className="bg-zinc-900">Curious / Analytical</option>
                <option value="conversational" className="bg-zinc-900">Warm / Human</option>
                <option value="witty" className="bg-zinc-900">Witty / Sharp</option>
                <option value="cinematic" className="bg-zinc-900">Cinematic</option>
              </select>
            </label>

            {newPlatform !== "linkedin" && (
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-zinc-400">Background Music</span>
                <select
                  value={newMusicTrack}
                  onChange={(e) => setNewMusicTrack(e.target.value)}
                  className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
                >
                  <option value="" className="bg-zinc-900">Auto-Pick Track</option>
                  {tracks.map((t) => (
                    <option key={t.id} value={t.id} className="bg-zinc-900">
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="rounded-2xl bg-violet-500/[0.06] border border-violet-400/25 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <label className="inline-flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={newOutroEnabled}
                onChange={(e) => setNewOutroEnabled(e.target.checked)}
                className="w-4 h-4 accent-violet-400 cursor-pointer"
              />
              <div>
                <span className="font-semibold text-violet-200">
                  Append Brand Promo Outro Slide
                </span>
                <span className="block text-[10px] text-zinc-400">
                  Adds {brand.name}&apos;s logo, tagline &amp; tailored CTA as the final slide (toggleable after generation)
                </span>
              </div>
            </label>
            {newOutroEnabled && (
              <input
                value={newOutroCta}
                onChange={(e) => setNewOutroCta(e.target.value)}
                placeholder={`CTA button text (e.g. Try ${brand.name})`}
                className="rounded-xl bg-black/50 border border-white/[0.1] px-3 py-1.5 text-xs text-white w-full sm:w-64"
              />
            )}
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.07]">
            <span className="text-[11px] text-zinc-400">
              Uses <strong className="text-zinc-200">{brand.name}</strong> colors &amp; voice +{" "}
              <strong className="text-amber-300">Nano Banana 2.1</strong> image generation.
            </span>
            <button
              type="submit"
              disabled={creating || !newTopic.trim()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs transition cursor-pointer disabled:opacity-45"
            >
              {creating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Launching...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" /> Generate Carousel
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Main Editor Workspace */}
      {!showCreator && loadingList && !activeCarousel ? (
        <div className="rounded-3xl bg-[#0E1118] border border-white/[0.08] py-20 flex flex-col items-center justify-center gap-3 text-zinc-400">
          <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
          <span className="text-xs font-mono">Loading Carousel Studio...</span>
        </div>
      ) : !showCreator && activeCarousel ? (
        <div className="space-y-4">
          {/* Progress Banner if Generating */}
          {!["ready", "error"].includes(activeCarousel.status) && (
            <div className="rounded-2xl bg-amber-400/10 border border-amber-400/30 px-4 py-3 flex items-center justify-between gap-4 text-xs text-amber-200">
              <span className="inline-flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                <span>{activeCarousel.progress_message || "Generating slides with Nano Banana 2.1..."}</span>
              </span>
              <span className="font-mono font-bold">{activeCarousel.progress_pct}%</span>
            </div>
          )}

          {activeCarousel.status === "error" && activeCarousel.error && (
            <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-200">
              {activeCarousel.error}
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* LEFT/CENTER: Live Instagram Phone Preview + Music Playback + Filmstrip (7 cols) */}
            <div className="xl:col-span-7 space-y-4">
              <div className="rounded-3xl bg-[#0E1118] border border-white/[0.09] p-5 flex flex-col items-center gap-4">
                {/* Format + Action Row */}
                <div className="w-full flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span
                      className={`px-2.5 py-0.5 rounded-full border text-[10px] font-mono font-semibold ${
                        FORMAT_BADGE[activeCarousel.format]?.cls || FORMAT_BADGE.story_progression.cls
                      }`}
                    >
                      {FORMAT_BADGE[activeCarousel.format]?.label || activeCarousel.format}
                    </span>
                    <span className="text-[11px] font-mono text-zinc-400">
                      {activeCarousel.aspect_ratio} · {activeCarousel.slides.length} slides
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={togglingOutro || activeCarousel.status !== "ready"}
                      onClick={handleToggleCarouselOutro}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer disabled:opacity-40 ${
                        activeCarousel.outro_enabled
                          ? "bg-violet-500/25 border-violet-400/60 text-violet-200 hover:bg-violet-500/35"
                          : "bg-white/[0.05] border-white/[0.1] text-zinc-300 hover:border-violet-400/50 hover:text-violet-200"
                      }`}
                      title={
                        activeCarousel.outro_enabled
                          ? "Click to remove the final Brand Promo Outro slide"
                          : "Click to append a Brand Promo Outro slide with logo + CTA"
                      }
                    >
                      {togglingOutro ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-300" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-violet-300" />
                      )}
                      <span>{activeCarousel.outro_enabled ? "Outro Slide ON" : "+ Outro Slide"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteCarousel(activeCarousel.id)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                      title="Delete carousel"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>

                    {isLinkedIn ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyTextBlock(
                              "top_li_post",
                              `${editCaption || activeCarousel.caption}\n\n${editHashtags}`.trim()
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-semibold text-white transition cursor-pointer"
                        >
                          {copiedKey === "top_li_post" ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Post Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 text-sky-300" />
                              <span>Copy Post Text</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={exportingPdf || activeCarousel.status !== "ready"}
                          onClick={() => handleExportPdf(true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-zinc-950 text-xs font-bold transition cursor-pointer disabled:opacity-40"
                        >
                          {exportingPdf || activeCarousel.pdf_status === "rendering" ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          <span>Download PDF ({activeCarousel.slides.length}p)</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={exportingMp4 || activeCarousel.status !== "ready"}
                          onClick={handleExportMp4}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-zinc-200 transition cursor-pointer disabled:opacity-40"
                        >
                          {exportingMp4 || activeCarousel.mp4_status === "rendering" ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                          ) : (
                            <Film className="w-3.5 h-3.5 text-amber-300" />
                          )}
                          <span>{activeCarousel.mp4_status === "ready" ? "Re-render MP4" : "Export Music MP4"}</span>
                        </button>

                        {activeCarousel.mp4_url && activeCarousel.mp4_status === "ready" && (
                          <a
                            href={`${mediaUrl(activeCarousel.mp4_url)}&download=1`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-400/15 border border-amber-400/35 text-xs font-semibold text-amber-300 hover:bg-amber-400/25"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>MP4</span>
                          </a>
                        )}

                        <button
                          type="button"
                          disabled={activeCarousel.status !== "ready"}
                          onClick={() => setPublishOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/40 text-xs font-bold text-emerald-300 transition cursor-pointer disabled:opacity-40"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Publish</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* AI Rationale Strip */}
                {activeCarousel.format_rationale && (
                  <div className="w-full rounded-xl bg-white/[0.03] border border-white/[0.06] px-3.5 py-2 text-[11px] text-zinc-300 flex items-center gap-2">
                    <Sparkles className={`w-3.5 h-3.5 shrink-0 ${isLinkedIn ? "text-sky-300" : "text-pink-300"}`} />
                    <span>{activeCarousel.format_rationale}</span>
                  </div>
                )}

                {isLinkedIn ? (
                  /* Authentic LinkedIn Feed Document Post Mockup (Prominent Post Copy ABOVE Swipeable PDF Viewer — Zero Music!) */
                  <div className="w-full max-w-[520px] rounded-2xl bg-[#11151E] border border-white/[0.12] overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.7)]">
                    {/* LinkedIn Author Header */}
                    <div className="px-4 py-3 flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <BrandLogo
                          name={brand.name}
                          logoUrl={brand.tokens.logo_url}
                          logoSvg={brand.tokens.logo_svg}
                          domainUrl={brand.domain_url}
                          accentHex={brandAccent}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs font-bold text-white leading-none truncate">
                              {brand.name}
                            </p>
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-[9px] font-mono font-bold text-sky-300">
                              LinkedIn
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-zinc-400 truncate">
                            {brand.tokens.tagline || brand.category} · Just now
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyTextBlock(
                            "card_li_copy",
                            `${editCaption || activeCarousel.caption}\n\n${editHashtags}`.trim()
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] text-[11px] font-semibold text-zinc-200 transition cursor-pointer shrink-0"
                      >
                        {copiedKey === "card_li_copy" ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3 text-sky-300" /> Copy Post
                          </>
                        )}
                      </button>
                    </div>

                    {/* Prominent LinkedIn Post Copy ABOVE the PDF Deck (scannable & ready for manual posting!) */}
                    <div className="px-4 pb-3 space-y-2">
                      <div className="text-[12.5px] text-zinc-100 leading-relaxed whitespace-pre-wrap max-h-40 overflow-y-auto pr-1">
                        {editCaption || activeCarousel.caption || activeCarousel.title}
                      </div>
                      {(activeCarousel.hashtags || []).length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {activeCarousel.hashtags.map((h) => (
                            <span key={h} className="text-[11px] font-medium text-sky-400">
                              #{h.replace(/^#/, "")}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* LinkedIn Document Header Bar */}
                    <div className="px-3.5 py-2 bg-[#1A202E] border-y border-white/[0.08] flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-zinc-200 truncate">
                        {activeCarousel.title || activeCarousel.topic}
                      </span>
                      <span className="font-mono text-zinc-400 shrink-0">
                        {activeCarousel.slides.length} pages · PDF
                      </span>
                    </div>

                    {/* PDF Slide Viewport */}
                    <div className={`relative w-full ${frameAspectClass} bg-[#0B0E14] overflow-hidden select-none`}>
                      {activeSlide?.image_url && activeSlide.image_status === "ready" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={`${activeSlide.id}-${activeSlide.revision}`}
                          src={mediaUrl(activeSlide.image_url) || ""}
                          alt={activeSlide.headline || `Page ${slideIdx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-2.5 p-6 text-center text-zinc-400">
                          {activeSlide?.image_status === "error" ? (
                            <>
                              <ImageIcon className="w-7 h-7 text-rose-400" />
                              <p className="text-xs text-rose-300">
                                {activeSlide.image_error || "Slide failed to generate"}
                              </p>
                            </>
                          ) : (
                            <>
                              <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
                              <p className="text-xs font-mono text-zinc-300">
                                Nano Banana 2.1 designing PDF page {slideIdx + 1}...
                              </p>
                            </>
                          )}
                        </div>
                      )}

                      {/* Top-right Page Counter Pill */}
                      {activeCarousel.slides.length > 0 && (
                        <span className="absolute top-3 right-3 px-2.5 py-0.5 rounded-full bg-black/75 border border-white/15 text-[10px] font-mono text-white">
                          {slideIdx + 1} / {activeCarousel.slides.length}
                        </span>
                      )}

                      {/* Prev / Next Document Arrows */}
                      {activeCarousel.slides.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setSlideIdx(
                                (prev) =>
                                  (prev - 1 + activeCarousel.slides.length) %
                                  activeCarousel.slides.length
                              )
                            }
                            className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/65 hover:bg-black/85 border border-white/20 text-white flex items-center justify-center backdrop-blur-sm transition cursor-pointer"
                            aria-label="Previous page"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSlideIdx((prev) => (prev + 1) % activeCarousel.slides.length)
                            }
                            className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/65 hover:bg-black/85 border border-white/20 text-white flex items-center justify-center backdrop-blur-sm transition cursor-pointer"
                            aria-label="Next page"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>

                    {/* LinkedIn Document Progress Strip + Action Footer */}
                    <div className="bg-[#161B26] px-4 py-2.5 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1 rounded-full bg-white/15 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-sky-400 transition-all duration-200"
                            style={{
                              width: `${
                                activeCarousel.slides.length > 0
                                  ? ((slideIdx + 1) / activeCarousel.slides.length) * 100
                                  : 0
                              }%`,
                            }}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleExportPdf(true)}
                          className="inline-flex items-center gap-1 text-[10px] font-mono text-sky-300 hover:text-sky-200 cursor-pointer"
                        >
                          <Download className="w-3 h-3" /> PDF
                        </button>
                      </div>
                      <div className="pt-2 border-t border-white/[0.07] grid grid-cols-4 text-[11px] font-semibold text-zinc-400">
                        <span className="inline-flex items-center justify-center gap-1.5">
                          <ThumbsUp className="w-3.5 h-3.5" /> Like
                        </span>
                        <span className="inline-flex items-center justify-center gap-1.5">
                          <MessageCircle className="w-3.5 h-3.5" /> Comment
                        </span>
                        <span className="inline-flex items-center justify-center gap-1.5">
                          <Repeat2 className="w-3.5 h-3.5" /> Repost
                        </span>
                        <span className="inline-flex items-center justify-center gap-1.5">
                          <Send className="w-3.5 h-3.5" /> Send
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                {/* Authentic Instagram Carousel Card Mockup */}
                <div className="w-full max-w-[410px] rounded-[26px] bg-[#090B10] border border-white/[0.12] overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.75)]">
                  {/* IG Post Header */}
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-white/[0.07]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <BrandLogo
                        name={brand.name}
                        logoUrl={brand.tokens.logo_url}
                        logoSvg={brand.tokens.logo_svg}
                        domainUrl={brand.domain_url}
                        accentHex={brandAccent}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white leading-none truncate">
                          {brandHandle}
                        </p>
                        <button
                          type="button"
                          onClick={() => setInspectorTab("music")}
                          className="mt-1 inline-flex items-center gap-1 text-[10px] text-zinc-400 hover:text-amber-300 transition cursor-pointer max-w-[230px]"
                        >
                          <Music className={`w-2.5 h-2.5 shrink-0 ${isPlaying ? "text-pink-400 animate-pulse" : ""}`} />
                          <span className="truncate">
                            {activeCarousel.music_enabled && activeTrackMeta
                              ? `${activeTrackMeta.name} · ${activeTrackMeta.vibe.split("·")[0].trim()}`
                              : activeCarousel.music_enabled && activeCarousel.music_track
                              ? activeCarousel.music_track
                              : "Original audio (music off)"}
                          </span>
                        </button>
                      </div>
                    </div>

                    {activeCarousel.slides.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-black/70 border border-white/15 text-[10px] font-mono text-white">
                        {slideIdx + 1}/{activeCarousel.slides.length}
                      </span>
                    )}
                  </div>

                  {/* Carousel Viewport */}
                  <div className={`relative w-full ${frameAspectClass} bg-[#111520] overflow-hidden select-none`}>
                    {activeSlide?.image_url && activeSlide.image_status === "ready" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={`${activeSlide.id}-${activeSlide.revision}`}
                        src={mediaUrl(activeSlide.image_url) || ""}
                        alt={activeSlide.headline || `Slide ${slideIdx + 1}`}
                        className={`w-full h-full object-cover transition-transform duration-700 ${
                          isPlaying ? "scale-[1.03]" : "scale-100"
                        }`}
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-2.5 p-6 text-center text-zinc-400">
                        {activeSlide?.image_status === "error" ? (
                          <>
                            <ImageIcon className="w-7 h-7 text-rose-400" />
                            <p className="text-xs text-rose-300">
                              {activeSlide.image_error || "Image failed to generate"}
                            </p>
                          </>
                        ) : (
                          <>
                            <Loader2 className="w-7 h-7 animate-spin text-amber-400" />
                            <p className="text-xs font-mono text-zinc-300">
                              Nano Banana 2.1 illustrating slide {slideIdx + 1}...
                            </p>
                            {activeSlide?.headline && (
                              <p className="text-[11px] text-zinc-500 max-w-xs">
                                &ldquo;{activeSlide.headline}&rdquo;
                              </p>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    {/* Left / Right Swipe Arrows */}
                    {activeCarousel.slides.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setSlideIdx(
                              (prev) => (prev - 1 + activeCarousel.slides.length) % activeCarousel.slides.length
                            )
                          }
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/80 border border-white/20 text-white flex items-center justify-center backdrop-blur-sm transition cursor-pointer"
                          aria-label="Previous slide"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSlideIdx((prev) => (prev + 1) % activeCarousel.slides.length)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/80 border border-white/20 text-white flex items-center justify-center backdrop-blur-sm transition cursor-pointer"
                          aria-label="Next slide"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    {/* Mute / Audio Pill Overlay */}
                    {activeCarousel.music_enabled && activeMusicUrl && (
                      <button
                        type="button"
                        onClick={() => setIsMuted((m) => !m)}
                        className="absolute bottom-3 right-3 w-7 h-7 rounded-full bg-black/65 border border-white/20 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer"
                        title={isMuted ? "Unmute music" : "Mute music"}
                      >
                        {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>

                  {/* IG Footer Bar (Icons + Carousel Dots + Caption Preview) */}
                  <div className="px-3.5 py-2.5 space-y-2 bg-[#0B0E14]">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3 text-zinc-300">
                        <Heart className="w-4 h-4" />
                        <MessageCircle className="w-4 h-4" />
                        <Send className="w-4 h-4" />
                      </div>
                      <div className="flex items-center gap-1">
                        {activeCarousel.slides.map((sl, i) => (
                          <button
                            key={sl.id}
                            type="button"
                            onClick={() => setSlideIdx(i)}
                            className={`h-1.5 rounded-full transition-all cursor-pointer ${
                              i === slideIdx ? "w-4 bg-pink-400" : "w-1.5 bg-zinc-600 hover:bg-zinc-400"
                            }`}
                            aria-label={`Slide ${i + 1}`}
                          />
                        ))}
                      </div>
                      <Bookmark className="w-4 h-4 text-zinc-300" />
                    </div>
                    <p className="text-[11px] text-zinc-300 leading-snug line-clamp-2">
                      <span className="font-bold text-white mr-1.5">{brandHandle}</span>
                      {activeCarousel.caption || activeCarousel.title}
                    </p>
                  </div>
                </div>

                {/* Live Slideshow + Music Playback Controls */}
                <div className="w-full max-w-[410px] rounded-2xl bg-black/45 border border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={activeCarousel.slides.length === 0}
                    onClick={() => setIsPlaying((p) => !p)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs cursor-pointer transition disabled:opacity-40"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    <span>{isPlaying ? "Pause" : "Play with Music"}</span>
                  </button>

                  <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400">
                    <Music className="w-3 h-3 text-pink-300" />
                    <span>{totalSlideshowSec.toFixed(1)}s</span>
                  </div>
                </div>
                  </>
                )}
              </div>

              {/* Slide Filmstrip (Select / Reorder / Add / Delete) */}
              <div className="rounded-2xl bg-[#0E1118] border border-white/[0.08] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                    Slides ({activeCarousel.slides.length}/10) · Click to edit
                  </span>
                  <button
                    type="button"
                    disabled={activeCarousel.slides.length >= 10}
                    onClick={() => setAddingSlideOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-semibold text-zinc-200 cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="w-3 h-3" /> Add Slide
                  </button>
                </div>

                <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
                  {activeCarousel.slides.map((sl, i) => {
                    const selected = i === slideIdx;
                    const thumb = mediaUrl(sl.image_url);
                    return (
                      <div
                        key={sl.id}
                        onClick={() => setSlideIdx(i)}
                        className={`group shrink-0 w-24 rounded-xl border p-1.5 flex flex-col gap-1.5 transition cursor-pointer ${
                          selected
                            ? "bg-pink-500/15 border-pink-400 ring-1 ring-pink-400/60"
                            : "bg-black/40 border-white/[0.08] hover:border-white/25"
                        }`}
                      >
                        <div className="relative aspect-[4/5] rounded-lg overflow-hidden bg-zinc-900 border border-white/[0.06]">
                          {thumb && sl.image_status === "ready" ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={thumb}
                              alt={`Slide ${i + 1}`}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                            </div>
                          )}
                          <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-mono font-bold text-white">
                            {i + 1}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1 px-0.5">
                          <span className="text-[9px] font-mono uppercase text-zinc-400 truncate">
                            {sl.role}
                          </span>
                          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition">
                            {i > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMoveSlide(i, -1);
                                }}
                                className="p-0.5 text-zinc-400 hover:text-white cursor-pointer"
                                title="Move left"
                              >
                                <ArrowLeft className="w-2.5 h-2.5" />
                              </button>
                            )}
                            {i < activeCarousel.slides.length - 1 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMoveSlide(i, 1);
                                }}
                                className="p-0.5 text-zinc-400 hover:text-white cursor-pointer"
                                title="Move right"
                              >
                                <ArrowRight className="w-2.5 h-2.5" />
                              </button>
                            )}
                            {activeCarousel.slides.length > 1 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteSlide(sl.id);
                                }}
                                className="p-0.5 text-zinc-500 hover:text-rose-400 cursor-pointer"
                                title="Delete slide"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* AI Director Natural-Language Edit Bar */}
              <form
                onSubmit={handleAiEdit}
                className="rounded-2xl bg-[#0E1118] border border-white/[0.08] p-3 flex items-center gap-2"
              >
                <Wand2 className="w-4 h-4 text-amber-400 shrink-0 ml-1" />
                <input
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder={`AI Edit (e.g. "Turn Slide ${slideIdx + 1} into a Distracted Boyfriend meme" or "Make music funnier & tighten caption")`}
                  className="flex-1 bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={aiBusy || !aiPrompt.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs cursor-pointer disabled:opacity-40"
                >
                  {aiBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>Apply AI Edit</span>
                </button>
              </form>
            </div>

            {/* RIGHT: Slide / Music / Post Copy & PDF Inspector (5 cols) */}
            <div className="xl:col-span-5 rounded-3xl bg-[#0E1118] border border-white/[0.09] overflow-hidden">
              {/* Sub-tabs (LinkedIn hides Music & promotes Post Copy + PDF first!) */}
              <div
                className={`p-2 border-b border-white/[0.07] bg-black/30 grid gap-1 text-xs ${
                  isLinkedIn ? "grid-cols-2" : "grid-cols-3"
                }`}
              >
                {(isLinkedIn
                  ? ([
                      { id: "caption", label: "Post Copy & PDF", icon: FileText },
                      { id: "slide", label: `Page ${slideIdx + 1}`, icon: ImageIcon },
                    ] as const)
                  : ([
                      { id: "slide", label: `Slide ${slideIdx + 1}`, icon: ImageIcon },
                      { id: "music", label: "Music", icon: Music },
                      { id: "caption", label: "Caption & DNA", icon: Sparkles },
                    ] as const)
                ).map((t) => {
                  const Icon = t.icon;
                  const active = inspectorTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setInspectorTab(t.id)}
                      className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-xl font-semibold transition cursor-pointer ${
                        active
                          ? "bg-white/[0.12] text-white border border-white/15"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="p-5 space-y-4">
                {inspectorTab === "slide" && activeSlide && (
                  <>
                    <div className={`grid gap-2.5 text-xs ${isLinkedIn ? "grid-cols-1" : "grid-cols-2"}`}>
                      <label className="space-y-1">
                        <span className="text-[10px] font-mono uppercase text-zinc-400">Beat Role</span>
                        <select
                          value={editRole}
                          onChange={(e) => setEditRole(e.target.value as CarouselSlideRole)}
                          className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-2.5 py-2 text-white capitalize"
                        >
                          {SLIDE_ROLES.map((r) => (
                            <option key={r} value={r} className="bg-zinc-900">
                              {r}
                            </option>
                          ))}
                        </select>
                      </label>

                      {!isLinkedIn && (
                        <label className="space-y-1">
                          <span className="text-[10px] font-mono uppercase text-zinc-400">
                            Slideshow Duration ({editDuration.toFixed(1)}s)
                          </span>
                          <input
                            type="range"
                            min={1.5}
                            max={8}
                            step={0.1}
                            value={editDuration}
                            onChange={(e) => setEditDuration(Number(e.target.value))}
                            className="w-full accent-pink-400 mt-2"
                          />
                        </label>
                      )}
                    </div>

                    <label className="block space-y-1 text-xs">
                      <span className="text-[10px] font-mono uppercase text-zinc-400">
                        On-Slide Headline / Speech Line
                      </span>
                      <input
                        value={editHeadline}
                        onChange={(e) => setEditHeadline(e.target.value)}
                        placeholder="Punchy 2–8 word headline"
                        className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white focus:border-pink-400/60 focus:outline-none"
                      />
                    </label>

                    <label className="block space-y-1 text-xs">
                      <span className="text-[10px] font-mono uppercase text-zinc-400">
                        Subtext / Comic Reply (Optional)
                      </span>
                      <input
                        value={editSubtext}
                        onChange={(e) => setEditSubtext(e.target.value)}
                        placeholder="Short secondary beat or speech bubble"
                        className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white focus:border-pink-400/60 focus:outline-none"
                      />
                    </label>

                    {activeCarousel.format === "meme_remix" && (
                      <label className="block space-y-1 text-xs">
                        <span className="text-[10px] font-mono uppercase text-zinc-400">
                          Meme Archetype Reference
                        </span>
                        <input
                          value={editMemeRef}
                          onChange={(e) => setEditMemeRef(e.target.value)}
                          placeholder="e.g. Distracted Boyfriend, Galaxy Brain, Two Buttons"
                          className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
                        />
                      </label>
                    )}

                    <label className="block space-y-1 text-xs">
                      <span className="text-[10px] font-mono uppercase text-zinc-400">
                        Nano Banana 2.1 Visual Prompt
                      </span>
                      <textarea
                        rows={4}
                        value={editPrompt}
                        onChange={(e) => setEditPrompt(e.target.value)}
                        className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-xs text-zinc-100 leading-relaxed focus:border-pink-400/60 focus:outline-none"
                      />
                    </label>

                    <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={editRenderText}
                        onChange={(e) => setEditRenderText(e.target.checked)}
                        className="accent-pink-400 rounded"
                      />
                      <span>Render headline &amp; comic/meme typography directly inside image</span>
                    </label>

                    <label className="block space-y-1 text-xs">
                      <span className="text-[10px] font-mono uppercase text-zinc-400">
                        Quick Visual Tweak Note (Optional)
                      </span>
                      <input
                        value={slideInstruction}
                        onChange={(e) => setSlideInstruction(e.target.value)}
                        placeholder='e.g. "Make the character look more shocked, warmer sunset lighting"'
                        className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
                      />
                    </label>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/[0.07]">
                      <button
                        type="button"
                        disabled={savingSlide}
                        onClick={handleSaveSlideMeta}
                        className="py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.1] text-xs font-semibold text-white cursor-pointer disabled:opacity-45"
                      >
                        {savingSlide ? "Saving..." : "Save Slide Info"}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(regenSlideId)}
                        onClick={handleRegenerateSlide}
                        className="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs cursor-pointer disabled:opacity-45"
                      >
                        {regenSlideId === activeSlide.id ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Rendering...
                          </>
                        ) : (
                          <>
                            <RefreshCw className="w-3.5 h-3.5" /> Regen Image
                          </>
                        )}
                      </button>
                    </div>
                  </>
                )}

                {inspectorTab === "music" && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between rounded-xl bg-black/40 border border-white/[0.08] px-3.5 py-2.5">
                      <div>
                        <p className="text-xs font-bold text-white">Background Music</p>
                        <p className="text-[11px] text-zinc-400">
                          Plays in slideshow preview &amp; exports into Music Reel MP4.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleToggleMusic}
                        className={`relative inline-flex h-5 w-9 items-center rounded-full border transition cursor-pointer ${
                          activeCarousel.music_enabled
                            ? "bg-emerald-500 border-emerald-400"
                            : "bg-zinc-800 border-white/15"
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                            activeCarousel.music_enabled ? "translate-x-4" : "translate-x-0.5"
                          }`}
                        />
                      </button>
                    </div>

                    <label className="block space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono uppercase text-zinc-400">
                          Music Volume
                        </span>
                        <span className="text-[11px] font-mono text-zinc-300">
                          {Math.round((activeCarousel.music_volume ?? 0.65) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={activeCarousel.music_volume ?? 0.65}
                        onChange={(e) => handleVolumeChange(Number(e.target.value))}
                        className="w-full accent-pink-400"
                      />
                    </label>

                    <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-1">
                      {tracks.map((tr) => {
                        const selected = activeCarousel.music_track === tr.id;
                        const auditioning = previewTrackId === tr.id;
                        return (
                          <div
                            key={tr.id}
                            className={`rounded-xl px-3 py-2 border flex items-center justify-between gap-2 transition ${
                              selected
                                ? "bg-pink-500/15 border-pink-400/55"
                                : "bg-black/35 border-white/[0.07] hover:border-white/20"
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <button
                                type="button"
                                onClick={() => togglePreviewTrack(tr)}
                                className="w-7 h-7 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-white flex items-center justify-center shrink-0 cursor-pointer"
                                title={auditioning ? "Stop preview" : "Preview track"}
                              >
                                {auditioning ? (
                                  <Pause className="w-3 h-3" />
                                ) : (
                                  <Play className="w-3 h-3 fill-current ml-0.5" />
                                )}
                              </button>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">
                                  {tr.name}
                                </p>
                                <p className="text-[10px] text-zinc-400 truncate">{tr.vibe}</p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSelectMusic(tr.id)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer ${
                                selected
                                  ? "bg-pink-400 text-zinc-950"
                                  : "bg-white/[0.07] hover:bg-white/[0.15] text-zinc-200"
                              }`}
                            >
                              {selected ? "Active" : "Use"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {inspectorTab === "caption" && (
                  <div className="space-y-3.5 text-xs">
                    {isLinkedIn && (
                      <div className="rounded-2xl bg-sky-500/[0.08] border border-sky-400/30 p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-[10px] font-mono uppercase tracking-wider text-sky-300 font-bold">
                              Manual LinkedIn Posting Kit
                            </span>
                            <p className="text-[11px] text-zinc-300 mt-0.5">
                              1. Download PDF · 2. Copy Post Text · 3. Upload Document on LinkedIn
                            </p>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={exportingPdf || activeCarousel.status !== "ready"}
                            onClick={() => handleExportPdf(true)}
                            className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-zinc-950 font-bold text-xs cursor-pointer disabled:opacity-45"
                          >
                            {exportingPdf ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            <span>Download PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyTextBlock(
                                "kit_full",
                                `${editCaption}\n\n${editHashtags}`.trim()
                              )
                            }
                            className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-bold text-xs cursor-pointer"
                          >
                            {copiedKey === "kit_full" ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied All!
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" /> Copy Full Post
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    <label className="block space-y-1">
                      <span className="text-[10px] font-mono uppercase text-zinc-400">
                        {isLinkedIn ? "PDF Document Title (Shown above LinkedIn carousel)" : "Carousel Title"}
                      </span>
                      <input
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
                      />
                    </label>

                    <label className="block space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono uppercase text-zinc-400">
                          {isLinkedIn ? "LinkedIn Post Copy (Above the PDF)" : "Instagram Caption"}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await navigator.clipboard.writeText(editCaption.trim());
                              setCopiedCaption(true);
                              setTimeout(() => setCopiedCaption(false), 1500);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/[0.14] text-[10px] font-mono text-zinc-200 cursor-pointer"
                          >
                            {copiedCaption ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            {copiedCaption ? "Copied" : "Copy Text"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyTextBlock(
                                "cap_tags",
                                `${editCaption}\n\n${editHashtags}`.trim()
                              )
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-[10px] font-mono text-sky-200 cursor-pointer"
                          >
                            {copiedKey === "cap_tags" ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            {copiedKey === "cap_tags" ? "Copied" : "Copy + Tags"}
                          </button>
                        </div>
                      </div>
                      <textarea
                        rows={isLinkedIn ? 9 : 5}
                        value={editCaption}
                        onChange={(e) => setEditCaption(e.target.value)}
                        className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2.5 text-zinc-100 leading-relaxed"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[10px] font-mono uppercase text-zinc-400">
                        Hashtags
                      </span>
                      <input
                        value={editHashtags}
                        onChange={(e) => setEditHashtags(e.target.value)}
                        className={`w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 font-mono text-[11px] ${
                          isLinkedIn ? "text-sky-300" : "text-amber-300"
                        }`}
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[10px] font-mono uppercase text-zinc-400">
                        Locked Shared Art Direction (All Slides)
                      </span>
                      <textarea
                        rows={3}
                        value={editStyleGuide}
                        onChange={(e) => setEditStyleGuide(e.target.value)}
                        className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-zinc-300 text-[11px] leading-relaxed"
                      />
                    </label>

                    <button
                      type="button"
                      disabled={savingMeta}
                      onClick={handleSaveCaptionMeta}
                      className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs cursor-pointer disabled:opacity-45"
                    >
                      {savingMeta
                        ? "Saving..."
                        : isLinkedIn
                        ? "Save LinkedIn Copy & Style Guide"
                        : "Save Caption & Style Guide"}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Add Slide Modal */}
      {addingSlideOpen && activeCarousel && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => !addingSlideBusy && setAddingSlideOpen(false)}
        >
          <form
            onSubmit={handleAddSlide}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#10131B] border border-white/[0.12] p-5 space-y-3.5 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Add Slide (Nano Banana 2.1)</h3>
              <button
                type="button"
                onClick={() => setAddingSlideOpen(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <select
              value={addSlideRole}
              onChange={(e) => setAddSlideRole(e.target.value as CarouselSlideRole)}
              className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white capitalize"
            >
              {SLIDE_ROLES.map((r) => (
                <option key={r} value={r} className="bg-zinc-900">
                  Role: {r}
                </option>
              ))}
            </select>

            <input
              value={addSlideHeadline}
              onChange={(e) => setAddSlideHeadline(e.target.value)}
              placeholder="On-slide headline (2–8 words)"
              className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
            />
            <input
              value={addSlideSubtext}
              onChange={(e) => setAddSlideSubtext(e.target.value)}
              placeholder="Optional subtext / speech bubble"
              className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
            />
            <textarea
              required
              rows={3}
              value={addSlidePrompt}
              onChange={(e) => setAddSlidePrompt(e.target.value)}
              placeholder="Describe the scene for Nano Banana 2.1 (automatically matches Slide 1 art style)..."
              className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-white"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAddingSlideOpen(false)}
                className="px-3 py-1.5 text-zinc-400 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={addingSlideBusy || !addSlidePrompt.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 text-zinc-950 font-bold cursor-pointer disabled:opacity-45"
              >
                {addingSlideBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{addingSlideBusy ? "Generating..." : "Generate & Add"}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Publish Social Modal pre-wired for this Carousel */}
      {publishOpen && activeCarousel && (
        <PublishSocialModal
          carousel={activeCarousel}
          initialTab="publish"
          onClose={() => setPublishOpen(false)}
          onPublished={({ carousel: updatedCar }) => {
            if (updatedCar) upsertLocalCarousel(updatedCar);
          }}
        />
      )}
    </div>
  );
}
