"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Sparkles,
} from "lucide-react";
import {
  API_BASE,
  ReelProject,
  THEMES,
  ThemeId,
  ThemeSpec,
  TransitionType,
  VideoFormat,
  mediaUrl,
  trackAnalyticsEvent,
} from "../lib/api";
import AnimatedVectorStage from "./AnimatedVectorStage";

interface ReelPlayerProps {
  reel: ReelProject | null;
  activeTheme: ThemeId;
  selectedScenePos: number;
  jumpNonce: number;
  musicEnabled: boolean;
  musicTrackUrl: string | null;
  autoPlay?: boolean;
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onScenePosChange?: (pos: number) => void;
  onTimeChange?: (timeS: number) => void;
}

const TRANSITION_S = 0.5;
const MUSIC_VOLUME = 0.17; // Clean studio ducking underneath broadcast narration

function formatShortTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

function isDarkHex(hex: string | undefined): boolean {
  const clean = (hex || "").trim().replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (full.length !== 6) return false;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  return 0.299 * r + 0.587 * g + 0.114 * b < 138;
}

function resolveEffectiveTheme(reel: ReelProject | null, activeTheme: ThemeId): ThemeSpec {
  const base = THEMES[activeTheme] || THEMES.vox;
  const pal = reel?.brand_palette;
  if (!pal || Object.keys(pal).length === 0) return base;
  const validHex = (v?: string) => (v && /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/.test(v.trim()) ? v.trim() : null);
  const bg = validHex(pal.bg) || base.bg;
  const accent = validHex(pal.accent) || base.accent;
  const accentInk = validHex(pal.accent_ink) || (isDarkHex(accent) ? "#FFFFFF" : "#141413");
  return {
    ...base,
    name: reel?.brand_name ? `${reel.brand_name} Brand` : base.name,
    bg,
    surface: validHex(pal.surface) || base.surface,
    ink: validHex(pal.ink) || (isDarkHex(bg) ? "#F8FAFC" : "#141413"),
    muted: validHex(pal.muted) || (isDarkHex(bg) ? "#94A3B8" : "#52525B"),
    accent,
    accent_ink: accentInk,
    border: validHex(pal.border) || base.border,
    caption_bg: validHex(pal.caption_bg) || base.caption_bg,
    caption_ink: validHex(pal.caption_ink) || base.caption_ink,
    caption_highlight: validHex(pal.caption_highlight) || accent,
  };
}

export default function ReelPlayer({
  reel,
  activeTheme,
  selectedScenePos,
  jumpNonce,
  musicEnabled,
  musicTrackUrl,
  autoPlay = false,
  fullscreen = false,
  onToggleFullscreen,
  onScenePosChange,
  onTimeChange,
}: ReelPlayerProps) {
  const theme = useMemo(
    () => resolveEffectiveTheme(reel, activeTheme),
    [reel, activeTheme]
  );
  const visualFormat: VideoFormat = reel?.visual_format || "full_bleed";
  const isDarkCanvas = useMemo(() => isDarkHex(theme.bg), [theme.bg]);

  const readyScenes = useMemo(
    () => (reel ? reel.scenes.filter((s) => s.svg_url && s.audio_url) : []),
    [reel]
  );

  const [realAudioDur, setRealAudioDur] = useState<number | null>(null);
  const [globalTime, setGlobalTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [svgCache, setSvgCache] = useState<Record<string, string>>({});
  const [logoImgFailed, setLogoImgFailed] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const musicRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastReportedIdxRef = useRef<number>(-1);
  const lastHandledJumpNonceRef = useRef<number>(0);
  const firedMilestonesRef = useRef<Set<string>>(new Set());

  // Smooth wall-clock fallback for the Brand Promo Outro segment (after voiceover WAV ends)
  const outroClockStartMsRef = useRef<number | null>(null);
  const outroTimeStartRef = useRef<number>(0);
  const globalTimeRef = useRef<number>(0);
  globalTimeRef.current = globalTime;

  const rawTimeline = useMemo(() => {
    let acc = 0;
    return readyScenes.map((sc, idx) => {
      const hasMaster = typeof sc.end_s === "number" && sc.end_s > (sc.start_s ?? 0);
      const start = hasMaster ? (sc.start_s ?? 0) : acc;
      const end = hasMaster ? (sc.end_s as number) : start + (sc.duration_s || 5);
      acc = end;
      return { sc, idx, start, end, dur: Math.max(0.5, end - start) };
    });
  }, [readyScenes]);

  const rawContentEnd = useMemo(() => {
    if (rawTimeline.length === 0) return 0;
    return rawTimeline[rawTimeline.length - 1].end;
  }, [rawTimeline]);

  // Ground truth audio duration: prevents playbar reaching 100% before narration actually finishes!
  const contentDur = useMemo(() => {
    if (rawTimeline.length === 0) return 0;
    if (realAudioDur && Number.isFinite(realAudioDur) && realAudioDur > 0.4) {
      return realAudioDur;
    }
    return rawContentEnd;
  }, [rawTimeline.length, realAudioDur, rawContentEnd]);

  // Keep scene boundaries aligned cleanly to the real decoded audio length
  const timeline = useMemo(() => {
    if (rawTimeline.length === 0) return rawTimeline;
    if (rawContentEnd <= 0 || Math.abs(contentDur - rawContentEnd) < 0.08) {
      return rawTimeline;
    }
    // If real WAV is longer/shorter than estimate, extend/clamp the final scene cleanly
    // (or scale gently if mismatch > 2.5s so cuts stay tight to audio!)
    const diff = contentDur - rawContentEnd;
    if (Math.abs(diff) <= 2.5 && contentDur > rawTimeline[rawTimeline.length - 1].start + 0.4) {
      return rawTimeline.map((item, idx) =>
        idx === rawTimeline.length - 1
          ? { ...item, end: contentDur, dur: Math.max(0.5, contentDur - item.start) }
          : item
      );
    }
    const factor = contentDur / rawContentEnd;
    return rawTimeline.map((item) => {
      const start = item.start * factor;
      const end = item.end * factor;
      return { ...item, start, end, dur: Math.max(0.5, end - start) };
    });
  }, [rawTimeline, rawContentEnd, contentDur]);

  const outroEnabled = Boolean(reel?.outro_enabled);
  const outroDur = outroEnabled && timeline.length > 0 ? Math.max(1.2, reel?.outro_duration_s || 2.6) : 0;
  const totalDur = contentDur + outroDur;

  const masterAudioSrc = useMemo(() => {
    if (reel?.master_audio_url) return mediaUrl(reel.master_audio_url);
    return readyScenes[0]?.audio_url ? mediaUrl(readyScenes[0].audio_url) : null;
  }, [reel?.master_audio_url, readyScenes]);

  useEffect(() => {
    firedMilestonesRef.current = new Set();
    setLogoImgFailed(false);
  }, [reel?.id, reel?.brand_logo_url]);

  // If outro is toggled OFF while parked in the outro segment, clamp time smoothly back inside contentDur
  useEffect(() => {
    if (!outroEnabled && contentDur > 0 && globalTimeRef.current > contentDur) {
      outroClockStartMsRef.current = null;
      setGlobalTime(contentDur);
      setIsPlaying(false);
    }
  }, [outroEnabled, contentDur]);

  // Fire ClickHouse real-time play & 25% / 50% / 100% watch retention milestones
  useEffect(() => {
    if (!reel?.id || !isPlaying) return;
    if (!firedMilestonesRef.current.has("play")) {
      firedMilestonesRef.current.add("play");
      trackAnalyticsEvent({
        event_type: "reel_play",
        reel,
        watch_sec: globalTime,
      });
    }
    if (totalDur > 1) {
      const ratio = globalTime / totalDur;
      if (ratio >= 0.25 && !firedMilestonesRef.current.has("w25")) {
        firedMilestonesRef.current.add("w25");
        trackAnalyticsEvent({ event_type: "watch_25", reel, watch_sec: globalTime });
      }
      if (ratio >= 0.5 && !firedMilestonesRef.current.has("w50")) {
        firedMilestonesRef.current.add("w50");
        trackAnalyticsEvent({ event_type: "watch_50", reel, watch_sec: globalTime });
      }
      if (ratio >= 0.94 && !firedMilestonesRef.current.has("w100")) {
        firedMilestonesRef.current.add("w100");
        trackAnalyticsEvent({ event_type: "watch_100", reel, watch_sec: globalTime });
      }
    }
  }, [reel, isPlaying, globalTime, totalDur]);

  // Preload all scene SVGs, HiDPI map rasters, and photos upfront -> ZERO flash
  useEffect(() => {
    if (!readyScenes.length) return;
    let cancelled = false;

    readyScenes.forEach((sc) => {
      [sc.raster_url, sc.photo_url, sc.secondary_svg_url].forEach((u) => {
        const full = mediaUrl(u);
        if (full) {
          const img = new window.Image();
          img.src = full;
          if (typeof img.decode === "function") img.decode().catch(() => {});
        }
      });

      if (sc.svg_url && sc.visual_type !== "map" && !sc.raster_url) {
        const key = sc.svg_url;
        // Strictly allow relative backend /media/... paths only (prevents SSRF to arbitrary hosts)
        const isSafeMediaPath =
          /^\/media\/[A-Za-z0-9_./-]+(?:\?[A-Za-z0-9_=&.-]*)?$/.test(key) && !key.includes("..");
        if (isSafeMediaPath) {
          const safeEndpoint = new URL(key, `${API_BASE.replace(/\/+$/, "")}/`);
          fetch(safeEndpoint.href, { credentials: "same-origin" })
            .then((r) => (r.ok ? r.text() : ""))
            .then((txt) => {
              if (!cancelled && txt) {
                setSvgCache((prev) => (prev[key] === txt ? prev : { ...prev, [key]: txt }));
              }
            })
            .catch(() => {});
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [readyScenes]);

  // Reset timeline ONLY when switching to a different reel or a newly re-voiced voice track
  useEffect(() => {
    const audio = audioRef.current;
    setRealAudioDur(null);
    outroClockStartMsRef.current = null;
    if (audio && masterAudioSrc && audio.dataset.src !== masterAudioSrc) {
      audio.src = masterAudioSrc;
      audio.dataset.src = masterAudioSrc;
      audio.load();
    } else if (audio && Number.isFinite(audio.duration) && audio.duration > 0.4) {
      setRealAudioDur(audio.duration);
    }
    if (musicRef.current) {
      musicRef.current.pause();
      musicRef.current.currentTime = 0;
    }
    setGlobalTime(0);
    setIsPlaying(Boolean(autoPlay && masterAudioSrc));
  }, [reel?.id, masterAudioSrc, autoPlay]);

  // External scene jump (only when jumpNonce increments so live music/outro swaps never reset playback!)
  useEffect(() => {
    if (
      jumpNonce === 0 ||
      jumpNonce === lastHandledJumpNonceRef.current ||
      !timeline.length
    ) {
      return;
    }
    lastHandledJumpNonceRef.current = jumpNonce;
    const item = timeline[Math.min(selectedScenePos, timeline.length - 1)];
    if (!item) return;
    outroClockStartMsRef.current = null;
    const audio = audioRef.current;
    if (audio) {
      if (masterAudioSrc && audio.dataset.src !== masterAudioSrc) {
        audio.src = masterAudioSrc;
        audio.dataset.src = masterAudioSrc;
        audio.load();
      }
      try {
        audio.currentTime = Math.min(item.start, Math.max(0, (audio.duration || contentDur) - 0.05));
      } catch {
        // ignore seek before metadata
      }
    }
    if (musicRef.current && Number.isFinite(musicRef.current.duration) && musicRef.current.duration > 1) {
      musicRef.current.currentTime = item.start % musicRef.current.duration;
    }
    setGlobalTime(item.start);
    setIsPlaying(true);
  }, [selectedScenePos, jumpNonce, timeline, masterAudioSrc, contentDur]);

  const finishPlayback = useCallback(() => {
    outroClockStartMsRef.current = null;
    if (reel?.id && !firedMilestonesRef.current.has("w100")) {
      firedMilestonesRef.current.add("w100");
      trackAnalyticsEvent({ event_type: "watch_100", reel, watch_sec: totalDur });
    }
    setIsPlaying(false);
    audioRef.current?.pause();
    musicRef.current?.pause();
    setGlobalTime(totalDur);
  }, [reel, totalDur]);

  // Sync voice track playback (only plays while globalTime < contentDur!)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !masterAudioSrc) return;
    if (audio.dataset.src !== masterAudioSrc) {
      audio.src = masterAudioSrc;
      audio.dataset.src = masterAudioSrc;
      audio.load();
    }
    audio.muted = isMuted;
    const inOutroNow = outroDur > 0 && globalTimeRef.current >= Math.max(0.1, contentDur - 0.04);
    if (isPlaying) {
      if (inOutroNow) {
        audio.pause();
        if (outroClockStartMsRef.current === null) {
          outroTimeStartRef.current = Math.max(contentDur, globalTimeRef.current);
          outroClockStartMsRef.current = performance.now();
        }
      } else {
        outroClockStartMsRef.current = null;
        const p = audio.play();
        if (p && typeof p.catch === "function") {
          p.catch((err: unknown) => {
            const name = err instanceof Error ? err.name : "";
            if (autoPlay && !audio.muted && name === "NotAllowedError") {
              audio.muted = true;
              setIsMuted(true);
              const p2 = audio.play();
              if (p2 && typeof p2.catch === "function") {
                p2.catch(() => setIsPlaying(false));
              }
            } else if (name !== "AbortError") {
              setIsPlaying(false);
            }
          });
        }
      }
    } else {
      outroClockStartMsRef.current = null;
      audio.pause();
    }
  }, [masterAudioSrc, isPlaying, isMuted, autoPlay, contentDur, outroDur]);

  // Sync live swappable background music (switches tracks or toggles ON/OFF seamlessly WHILE PLAYING!)
  useEffect(() => {
    const m = musicRef.current;
    if (!m) return;
    m.volume = MUSIC_VOLUME;
    m.muted = isMuted;

    if (!musicEnabled || !musicTrackUrl) {
      m.pause();
      return;
    }

    const srcChanged = m.dataset.src !== musicTrackUrl;
    if (srcChanged) {
      m.src = musicTrackUrl;
      m.dataset.src = musicTrackUrl;
      m.load();
    }

    if (isPlaying) {
      const startPlay = () => {
        if (srcChanged && Number.isFinite(m.duration) && m.duration > 1) {
          m.currentTime = globalTimeRef.current % m.duration;
        }
        const p = m.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      };
      if (srcChanged) {
        m.addEventListener("loadedmetadata", startPlay, { once: true });
        const p = m.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      } else {
        startPlay();
      }
    } else {
      m.pause();
    }
  }, [musicEnabled, musicTrackUrl, isPlaying, isMuted]);

  // Accurate 60fps master clock spanning BOTH real `<audio>` playback AND optional Brand Outro tail!
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }
    const tick = () => {
      const audio = audioRef.current;
      const music = musicRef.current;

      if (outroClockStartMsRef.current !== null && outroDur > 0) {
        const elapsed = (performance.now() - outroClockStartMsRef.current) / 1000;
        const nextT = outroTimeStartRef.current + elapsed;
        // Gently fade out background music during final 0.9s of outro
        if (music && musicEnabled && !isMuted) {
          const remaining = Math.max(0, totalDur - nextT);
          music.volume = remaining < 0.9 ? MUSIC_VOLUME * (remaining / 0.9) : MUSIC_VOLUME;
        }
        if (nextT >= totalDur) {
          finishPlayback();
          return;
        }
        setGlobalTime(nextT);
      } else if (audio) {
        const ct = audio.currentTime || 0;
        if (music && musicEnabled && !isMuted) {
          const remaining = Math.max(0, totalDur - ct);
          music.volume = outroDur === 0 && remaining < 0.9 ? MUSIC_VOLUME * (remaining / 0.9) : MUSIC_VOLUME;
        }
        setGlobalTime(Math.min(ct, contentDur || ct));
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, outroDur, contentDur, totalDur, musicEnabled, isMuted, finishPlayback]);

  const activeIdx = useMemo(() => {
    if (!timeline.length) return 0;
    let idx = 0;
    for (let i = 0; i < timeline.length; i++) {
      if (globalTime >= timeline[i].start - TRANSITION_S * 0.25) idx = i;
    }
    return idx;
  }, [timeline, globalTime]);

  useEffect(() => {
    onTimeChange?.(globalTime);
  }, [globalTime, onTimeChange]);

  useEffect(() => {
    if (activeIdx !== lastReportedIdxRef.current) {
      lastReportedIdxRef.current = activeIdx;
      onScenePosChange?.(activeIdx);
    }
  }, [activeIdx, onScenePosChange]);

  const handleAudioDuration = () => {
    const audio = audioRef.current;
    if (audio && Number.isFinite(audio.duration) && audio.duration > 0.4) {
      setRealAudioDur(audio.duration);
    }
  };

  const handleAudioEnded = () => {
    if (outroDur > 0 && isPlaying) {
      // Transition cleanly from last voiceover scene into Brand Promo Outro without stopping!
      outroTimeStartRef.current = contentDur;
      outroClockStartMsRef.current = performance.now();
      setGlobalTime(contentDur);
      return;
    }
    finishPlayback();
  };

  const togglePlay = () => {
    if (!timeline.length) return;
    if (!isPlaying && globalTime >= Math.max(0.1, totalDur - 0.15)) {
      outroClockStartMsRef.current = null;
      if (audioRef.current) audioRef.current.currentTime = 0;
      if (musicRef.current) {
        musicRef.current.currentTime = 0;
        musicRef.current.volume = MUSIC_VOLUME;
      }
      setGlobalTime(0);
      setIsPlaying(true);
      return;
    }
    setIsPlaying((p) => !p);
  };

  const handleScrub = (target: number) => {
    if (!timeline.length || totalDur <= 0) return;
    const clamped = Math.max(0, Math.min(totalDur, target));
    const audio = audioRef.current;
    if (clamped < contentDur - 0.03) {
      outroClockStartMsRef.current = null;
      if (audio) {
        try {
          audio.currentTime = Math.min(clamped, Math.max(0, (audio.duration || contentDur) - 0.04));
        } catch {
          // ignore
        }
        if (isPlaying) {
          const p = audio.play();
          if (p && typeof p.catch === "function") p.catch(() => {});
        }
      }
    } else if (outroDur > 0) {
      audio?.pause();
      outroTimeStartRef.current = clamped;
      outroClockStartMsRef.current = isPlaying ? performance.now() : null;
    }
    if (musicRef.current && Number.isFinite(musicRef.current.duration) && musicRef.current.duration > 1) {
      musicRef.current.currentTime = clamped % musicRef.current.duration;
      musicRef.current.volume = MUSIC_VOLUME;
    }
    setGlobalTime(clamped);
  };

  const progressPct =
    totalDur > 0 ? Math.min(100, Math.max(0, (globalTime / totalDur) * 100)) : 0;

  const bgDriftX = -(globalTime * 9) % 24;
  const bgDriftY = -(globalTime * 4) % 24;

  // Brand Outro overlay opacity (0.42s smooth morph crossfade right at contentDur)
  const outroFadeHalf = 0.22;
  const outroOpacity =
    outroDur > 0 && globalTime >= contentDur - outroFadeHalf
      ? easeInOutCubic((globalTime - (contentDur - outroFadeHalf)) / (outroFadeHalf * 2))
      : 0;
  const outroLocalT = Math.max(0, globalTime - contentDur);
  const outroEnter = easeOutCubic(Math.min(1, outroLocalT / 0.55));
  const outroCtaEnter = easeOutCubic(Math.min(1, Math.max(0, outroLocalT - 0.24) / 0.5));

  let activeWipeBarPct: number | null = null;
  if (timeline.length > 1) {
    for (let i = 1; i < timeline.length; i++) {
      const prevTrans = timeline[i - 1].sc.transition_to_next || "morph_lift";
      if (prevTrans === "wipe_reveal") {
        const start = timeline[i].start;
        const halfT = TRANSITION_S / 2;
        if (globalTime >= start - halfT && globalTime <= start + halfT) {
          activeWipeBarPct = easeInOutCubic((globalTime - (start - halfT)) / TRANSITION_S) * 100;
        }
      }
    }
  }

  const activeHeadlineWords = (timeline[activeIdx]?.sc.headline || "").toUpperCase().split(/\s+/).slice(0, 3);
  const brandDisplayName = (reel?.brand_name || reel?.title || "VectorReel").trim();
  const brandInitials = brandDisplayName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("") || "B";
  const outroCtaText = (reel?.outro_cta || `Discover ${brandDisplayName}`).trim();

  // Format-tailored background texture
  const canvasBackgroundStyle = useMemo<React.CSSProperties>(() => {
    if (visualFormat === "editorial_card") {
      return {
        backgroundColor: theme.bg,
        backgroundImage: `radial-gradient(${
          isDarkCanvas ? "rgba(255,255,255,0.09)" : "rgba(20,20,19,0.08)"
        } 1px, transparent 1px)`,
        backgroundSize: "22px 22px",
        backgroundPosition: `${bgDriftX.toFixed(1)}px ${bgDriftY.toFixed(1)}px`,
      };
    }
    if (visualFormat === "full_bleed") {
      return {
        backgroundColor: theme.bg,
        backgroundImage: `linear-gradient(${
          isDarkCanvas ? "rgba(255,255,255,0.04)" : "rgba(20,20,19,0.045)"
        } 1px, transparent 1px), linear-gradient(90deg, ${
          isDarkCanvas ? "rgba(255,255,255,0.04)" : "rgba(20,20,19,0.045)"
        } 1px, transparent 1px)`,
        backgroundSize: "34px 34px",
        backgroundPosition: `${bgDriftX.toFixed(1)}px ${bgDriftY.toFixed(1)}px`,
      };
    }
    return { backgroundColor: theme.bg };
  }, [visualFormat, theme.bg, isDarkCanvas, bgDriftX, bgDriftY]);

  return (
    <div className="relative flex flex-col items-center">
      {/* Persistent voice + live-swappable background music elements */}
      <audio
        ref={audioRef}
        onLoadedMetadata={handleAudioDuration}
        onDurationChange={handleAudioDuration}
        onEnded={handleAudioEnded}
        preload="auto"
      />
      <audio ref={musicRef} loop preload="auto" />

      {/* Smoothly Transitioning 9:16 Stage Frame */}
      <div
        onClick={togglePlay}
        className={`relative aspect-[9/16] rounded-[26px] overflow-hidden select-none cursor-pointer transition-all duration-300 ease-out ${
          fullscreen
            ? "h-[min(83vh,840px)] shadow-[0_40px_120px_rgba(0,0,0,0.92)] ring-1 ring-white/20"
            : "w-[315px] sm:w-[350px] shadow-[0_32px_90px_rgba(0,0,0,0.75)] ring-1 ring-white/15"
        }`}
        style={canvasBackgroundStyle}
      >
        {/* Visual Format Decorative Architecture Layer */}
        {visualFormat === "full_bleed" && (
          <>
            <div
              className="pointer-events-none absolute -top-20 -left-16 w-60 h-60 rounded-full blur-3xl opacity-25 transition-all duration-700"
              style={{ backgroundColor: theme.accent }}
            />
            <div
              className="pointer-events-none absolute -bottom-24 -right-16 w-64 h-64 rounded-full blur-3xl opacity-20 transition-all duration-700"
              style={{ backgroundColor: theme.accent }}
            />
          </>
        )}

        {visualFormat === "split_poster" && (
          <>
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-[23%] opacity-18"
              style={{ backgroundColor: theme.accent }}
            />
            <div
              className="pointer-events-none absolute inset-y-0 left-0 w-2"
              style={{ backgroundColor: theme.accent }}
            />
            <div
              className="pointer-events-none absolute inset-x-5 top-[23%] h-[1px] opacity-35"
              style={{ backgroundColor: theme.accent }}
            />
          </>
        )}

        {visualFormat === "kinetic_type" && (
          <>
            <div
              className="pointer-events-none absolute inset-x-6 top-6 h-[3px] rounded-full opacity-85"
              style={{ backgroundColor: theme.accent }}
            />
            <div className="pointer-events-none absolute inset-x-4 top-10 flex flex-col gap-2 overflow-hidden opacity-[0.065]">
              {activeHeadlineWords.map((w, wi) => (
                <span
                  key={`${wi}-${w}`}
                  className="font-display font-black leading-[0.88] tracking-tighter text-[62px] select-none"
                  style={{ color: theme.ink }}
                >
                  {w}
                </span>
              ))}
            </div>
            {/* Corner registration marks */}
            <span className="pointer-events-none absolute top-9 left-5 w-4 h-4 border-t-2 border-l-2 opacity-70" style={{ borderColor: theme.accent }} />
            <span className="pointer-events-none absolute top-9 right-5 w-4 h-4 border-t-2 border-r-2 opacity-70" style={{ borderColor: theme.accent }} />
            <span className="pointer-events-none absolute bottom-28 left-5 w-4 h-4 border-b-2 border-l-2 opacity-70" style={{ borderColor: theme.accent }} />
            <span className="pointer-events-none absolute bottom-28 right-5 w-4 h-4 border-b-2 border-r-2 opacity-70" style={{ borderColor: theme.accent }} />
          </>
        )}

        {visualFormat === "spotlight_stage" && (
          <>
            <div
              className="pointer-events-none absolute left-1/2 top-[43%] -translate-x-1/2 -translate-y-1/2 w-64 h-64 rounded-full blur-3xl opacity-32"
              style={{ backgroundColor: theme.accent }}
            />
            <div
              className="pointer-events-none absolute left-1/2 top-[43%] -translate-x-1/2 -translate-y-1/2 w-[78%] aspect-square rounded-full border opacity-20"
              style={{ borderColor: theme.accent }}
            />
          </>
        )}

        {visualFormat === "editorial_card" && (
          <div
            className="pointer-events-none absolute w-48 h-48 rounded-full blur-3xl opacity-22 transition-all duration-700"
            style={{
              backgroundColor: theme.accent,
              left: `${16 + (activeIdx % 2) * 44}%`,
              top: `${14 + ((activeIdx * 23) % 45)}%`,
            }}
          />
        )}

        {/* Top segmented beat bar (+ optional Promo Outro segment!) */}
        <div className="absolute top-3.5 inset-x-4 z-30 flex gap-1.5">
          {(timeline.length
            ? timeline
            : (reel?.scenes || []).map((sc, idx) => ({ sc, idx, start: 0, end: 1, dur: 1 }))
          ).map(({ sc, start, dur }) => {
            const fill =
              globalTime >= start + dur
                ? 100
                : globalTime <= start
                ? 0
                : Math.round(((globalTime - start) / Math.max(dur, 0.1)) * 100);
            return (
              <div
                key={sc.index}
                className="h-[3px] flex-1 rounded-full overflow-hidden"
                style={{
                  backgroundColor: isDarkCanvas
                    ? "rgba(255,255,255,0.18)"
                    : "rgba(0,0,0,0.14)",
                }}
              >
                <div
                  className="h-full rounded-full transition-[width] duration-75"
                  style={{
                    width: `${timeline.length ? fill : 0}%`,
                    backgroundColor: theme.accent,
                  }}
                />
              </div>
            );
          })}
          {outroDur > 0 && (
            <div
              className="h-[3px] flex-[0.65] rounded-full overflow-hidden"
              style={{
                backgroundColor: isDarkCanvas
                  ? "rgba(255,255,255,0.18)"
                  : "rgba(0,0,0,0.14)",
              }}
              title="Brand Outro"
            >
              <div
                className="h-full rounded-full transition-[width] duration-75"
                style={{
                  width: `${
                    globalTime <= contentDur
                      ? 0
                      : Math.min(100, Math.round(((globalTime - contentDur) / outroDur) * 100))
                  }%`,
                  backgroundColor: theme.accent,
                }}
              />
            </div>
          )}
        </div>

        {/* Loading / Empty State */}
        {timeline.length === 0 ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center mb-4"
              style={{
                backgroundColor: theme.accent,
                color: theme.accent_ink,
              }}
            >
              <Sparkles className="w-6 h-6 animate-pulse" />
            </div>
            <p
              className="text-xs font-mono font-bold uppercase tracking-widest"
              style={{ color: theme.ink }}
            >
              {reel
                ? reel.status === "error"
                  ? "Error"
                  : `${reel.progress_pct}%`
                : "VectorReel"}
            </p>
            <p
              className="mt-2 text-xs leading-relaxed opacity-75"
              style={{ color: theme.ink }}
            >
              {reel
                ? reel.progress_message
                : "Enter any topic or URL above to generate your first reel."}
            </p>
            {reel && reel.status !== "error" && (
              <div className="mt-4 w-40 h-1.5 rounded-full bg-black/15 overflow-hidden">
                <div
                  className="h-full transition-all duration-500 rounded-full"
                  style={{
                    width: `${reel.progress_pct}%`,
                    backgroundColor: theme.accent,
                  }}
                />
              </div>
            )}
          </div>
        ) : (
          /* Connected Multi-Layer Overlapping Scene Choreography */
          <div className="absolute inset-0">
            {timeline.map(({ sc, idx, start, end, dur }) => {
              const halfT = TRANSITION_S / 2;
              const isFirst = idx === 0;
              const isLast = idx === timeline.length - 1;
              const inKind: TransitionType =
                idx > 0
                  ? timeline[idx - 1].sc.transition_to_next || "morph_lift"
                  : "cross_glide";
              const outKind: TransitionType = sc.transition_to_next || "morph_lift";

              let opacity = 0;
              let tx = 0;
              let ty = 0;
              let scale = 1;
              let blurPx = 0;
              let clipPath: string | undefined = undefined;
              let zIndex = idx === activeIdx ? 15 : 10;

              if (isFirst && globalTime <= start + halfT) {
                opacity = 1;
              } else if (globalTime < start - halfT) {
                opacity = 0;
              } else if (!isFirst && globalTime < start + halfT) {
                const p = easeInOutCubic((globalTime - (start - halfT)) / TRANSITION_S);
                if (inKind === "pan_left") {
                  opacity = Math.min(1, p * 2.2);
                  tx = (1 - p) * 100;
                } else if (inKind === "zoom_through") {
                  opacity = p;
                  scale = 0.8 + 0.2 * p;
                  blurPx = (1 - p) * 3.5;
                } else if (inKind === "wipe_reveal") {
                  opacity = 1;
                  clipPath = `inset(0 ${((1 - p) * 100).toFixed(1)}% 0 0)`;
                  zIndex = 20;
                } else {
                  opacity = p;
                  ty = (1 - p) * 22;
                  scale = 0.95 + 0.05 * p;
                  zIndex = 18;
                }
              } else if (isLast && outroDur === 0) {
                opacity = 1;
              } else if (isLast && outroDur > 0) {
                opacity = 1 - outroOpacity;
                ty = -outroOpacity * 16;
                scale = 1 - outroOpacity * 0.04;
              } else if (globalTime <= end - halfT) {
                opacity = 1;
              } else if (globalTime < end + halfT) {
                const p = easeInOutCubic((globalTime - (end - halfT)) / TRANSITION_S);
                if (outKind === "pan_left") {
                  opacity = Math.max(0, 1 - p * 1.15);
                  tx = -p * 100;
                } else if (outKind === "zoom_through") {
                  opacity = 1 - p;
                  scale = 1 + 0.26 * p;
                  blurPx = p * 5;
                } else if (outKind === "wipe_reveal") {
                  opacity = 1;
                  clipPath = `inset(0 0 0 ${(p * 100).toFixed(1)}%)`;
                  zIndex = 12;
                } else if (outKind === "morph_lift") {
                  opacity = 1 - p;
                  ty = -p * 24;
                  scale = 1 - p * 0.08;
                  zIndex = 8;
                } else {
                  opacity = 1 - p;
                  ty = -p * 18;
                  scale = 1 - 0.03 * p;
                }
              } else {
                opacity = 0;
              }

              const isVisible = opacity > 0.005;
              const localT = Math.max(0, globalTime - start);

              const rawTimings = sc.word_timings || [];
              const timings: { word: string; start_s: number; end_s: number }[] = [];
              for (const wt of rawTimings) {
                const pieces = (wt.word || "")
                  .split(/[—–]+/)
                  .map((p) => p.replace(/^[—–\-\s]+|[—–\-\s]+$/g, ""))
                  .filter(Boolean);
                if (!pieces.length) continue;
                const dt = Math.max(0.05, (wt.end_s - wt.start_s) / pieces.length);
                pieces.forEach((word, k) => {
                  timings.push({
                    word,
                    start_s: wt.start_s + k * dt,
                    end_s: wt.start_s + (k + 1) * dt,
                  });
                });
              }
              let activeWordIdx = 0;
              for (let i = 0; i < timings.length; i++) {
                if (localT >= timings[i].start_s) activeWordIdx = i;
                else break;
              }
              const chunkStart = Math.floor(activeWordIdx / 4) * 4;
              const visibleWords = timings.slice(chunkStart, chunkStart + 4);

              return (
                <div
                  key={`${reel?.id}-${sc.index}`}
                  className={`absolute inset-0 flex flex-col justify-between pb-14 ${
                    visualFormat === "editorial_card" ? "pt-7 px-5" : "pt-7 px-3.5"
                  }`}
                  style={{
                    opacity,
                    transform: `translate3d(${tx.toFixed(1)}%, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`,
                    filter: blurPx > 0.2 ? `blur(${blurPx.toFixed(1)}px)` : undefined,
                    clipPath,
                    visibility: isVisible ? "visible" : "hidden",
                    willChange: isVisible ? "opacity, transform" : "auto",
                    zIndex,
                  }}
                >
                  {/* Clean Center Animated Vector Stage */}
                  <div className="relative flex-1 mb-2.5 flex items-center justify-center overflow-hidden">
                    <AnimatedVectorStage
                      scene={sc}
                      svgText={sc.svg_url ? svgCache[sc.svg_url] : undefined}
                      theme={theme}
                      localTime={localT}
                      sceneDur={Math.max(sc.duration_s || dur, 1)}
                      isPlaying={isPlaying && isVisible}
                      isDarkCanvas={isDarkCanvas}
                      visualFormat={visualFormat}
                    />
                    {sc.stat_callout && (
                      <span
                        className="pointer-events-none absolute top-3 right-3 z-20 px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold uppercase shadow-sm"
                        style={{
                          backgroundColor: theme.accent,
                          color: theme.accent_ink,
                        }}
                      >
                        {sc.stat_callout}
                      </span>
                    )}
                  </div>

                  {/* Bold Kinetic Highlight Captions */}
                  <div className="z-20 min-h-[72px] flex flex-col items-center justify-end">
                    <div className="flex flex-wrap items-center justify-center gap-x-1 gap-y-1 max-w-[96%]">
                      {(visibleWords.length > 0
                        ? visibleWords.map((w) => w.word)
                        : sc.headline.split(" ")
                      ).map((word, wIdx) => {
                        const globalW = chunkStart + wIdx;
                        const isWordActive =
                          visibleWords.length > 0 &&
                          globalW === activeWordIdx &&
                          (isPlaying || globalTime > 0);
                        return (
                          <span
                            key={`${globalW}-${word}`}
                            className={`font-display leading-[1.08] font-bold uppercase tracking-tight px-1.5 py-0.5 rounded-[4px] transition-transform duration-75 ${
                              fullscreen ? "text-[30px]" : "text-[23px]"
                            }`}
                            style={{
                              backgroundColor: isWordActive ? theme.accent : theme.caption_bg,
                              color: isWordActive ? theme.accent_ink : theme.caption_ink,
                              transform: isWordActive
                                ? "scale(1.08) translateY(-1px)"
                                : "scale(1)",
                            }}
                          >
                            {word}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Optional Toggleable Brand Promo Outro Cut (logo + brand name + tagline + CTA pill!) */}
            {outroDur > 0 && outroOpacity > 0.005 && (
              <div
                className="absolute inset-0 z-24 flex flex-col items-center justify-center px-7 pb-10 text-center"
                style={{
                  opacity: outroOpacity,
                  backgroundColor: theme.bg,
                }}
              >
                <div
                  className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-64 h-64 rounded-full blur-3xl opacity-35"
                  style={{ backgroundColor: theme.accent }}
                />

                <div
                  className="relative z-10 flex flex-col items-center"
                  style={{
                    transform: `translateY(${((1 - outroEnter) * 18).toFixed(1)}px) scale(${(
                      0.92 +
                      0.08 * outroEnter
                    ).toFixed(3)})`,
                  }}
                >
                  {/* Crisp Brand-Tinted Logo Pedestal (matches BrandLogo so white cutouts & opaque logos both pop!) */}
                  <div
                    className="w-20 h-20 rounded-3xl flex items-center justify-center overflow-hidden shadow-xl mb-5 p-3"
                    style={{
                      backgroundColor:
                        theme.accent_ink === "#FFFFFF" ? theme.accent : "#151924",
                      border: `2.5px solid ${theme.accent}`,
                    }}
                  >
                    {reel?.brand_logo_url && !logoImgFailed ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={reel.brand_logo_url}
                        alt={brandDisplayName}
                        onError={() => setLogoImgFailed(true)}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span
                        className="font-display font-black text-2xl tracking-tight text-white"
                      >
                        {brandInitials}
                      </span>
                    )}
                  </div>

                  {/* Brand Name */}
                  <h3
                    className={`font-display font-black tracking-tight leading-tight ${
                      fullscreen ? "text-3xl" : "text-2xl"
                    }`}
                    style={{ color: theme.ink }}
                  >
                    {brandDisplayName}
                  </h3>

                  {/* Brand Tagline */}
                  {reel?.brand_tagline && (
                    <p
                      className="mt-2 text-xs leading-relaxed max-w-[230px]"
                      style={{ color: theme.muted }}
                    >
                      {reel.brand_tagline}
                    </p>
                  )}

                  {/* Animated Product-Adjusted CTA Pill */}
                  <div
                    className="mt-6 px-5 py-2.5 rounded-full font-semibold text-xs tracking-wide shadow-lg"
                    style={{
                      backgroundColor: theme.accent,
                      color: theme.accent_ink,
                      opacity: outroCtaEnter,
                      transform: `translateY(${((1 - outroCtaEnter) * 12).toFixed(1)}px) scale(${(
                        1 +
                        0.02 * Math.sin(outroLocalT * 4.5)
                      ).toFixed(3)})`,
                    }}
                  >
                    {outroCtaText}
                  </div>
                </div>
              </div>
            )}

            {activeWipeBarPct !== null && (
              <div
                className="pointer-events-none absolute inset-y-0 z-25 w-2"
                style={{
                  left: `${activeWipeBarPct}%`,
                  backgroundColor: theme.accent,
                  boxShadow: `0 0 22px ${theme.accent}`,
                }}
              />
            )}
          </div>
        )}

        {/* Integrated Bottom Scrubber + Accurate Elapsed / Total Time + Seamless Fullscreen Toggle */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-0 inset-x-0 z-30 h-11 px-3.5 flex items-center gap-2.5 bg-gradient-to-t from-black/80 via-black/45 to-transparent text-white"
        >
          <button
            type="button"
            onClick={togglePlay}
            disabled={!timeline.length}
            className="text-white hover:text-amber-300 transition disabled:opacity-40 cursor-pointer"
            aria-label={isPlaying ? "Pause" : "Play"}
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
          </button>

          <div
            role="slider"
            aria-label="Timeline"
            aria-valuemin={0}
            aria-valuemax={Math.round(totalDur)}
            aria-valuenow={Math.round(globalTime)}
            tabIndex={0}
            onClick={(e) => {
              if (!timeline.length || totalDur <= 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
              handleScrub(ratio * totalDur);
            }}
            className="relative flex-1 h-4 flex items-center cursor-pointer"
          >
            <div className="relative w-full h-[3px] rounded-full bg-white/30 overflow-hidden">
              {/* Subtle divider tick showing where the optional Brand Outro begins */}
              {outroDur > 0 && totalDur > 0 && (
                <span
                  className="absolute top-0 bottom-0 w-[2px] bg-amber-300/80 z-10"
                  style={{ left: `${((contentDur / totalDur) * 100).toFixed(1)}%` }}
                />
              )}
              <div
                className="h-full rounded-full bg-white"
                style={{ width: `${progressPct.toFixed(2)}%` }}
              />
            </div>
            <span
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white shadow"
              style={{ left: `${progressPct.toFixed(2)}%` }}
            />
          </div>

          <span className="text-[10.5px] font-mono text-white/90 tabular-nums whitespace-nowrap">
            {formatShortTime(globalTime)} / {formatShortTime(totalDur)}
          </span>

          <button
            type="button"
            onClick={() => setIsMuted((m) => !m)}
            className="text-white/80 hover:text-white transition cursor-pointer"
            aria-label={isMuted ? "Unmute" : "Mute"}
          >
            {isMuted ? (
              <VolumeX className="w-3.5 h-3.5 text-rose-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>

          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              className="text-white/85 hover:text-amber-300 transition cursor-pointer"
              aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
              title={fullscreen ? "Exit fullscreen (Esc)" : "View fullscreen (seamless)"}
            >
              {fullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>

        {/* Center Play Overlay when Paused */}
        {timeline.length > 0 && !isPlaying && (
          <div className="pointer-events-none absolute inset-0 z-25 flex items-center justify-center">
            <div className="w-14 h-14 rounded-full bg-black/70 backdrop-blur-md text-white flex items-center justify-center ring-1 ring-white/25 shadow-2xl">
              <Play className="w-5 h-5 ml-0.5 fill-current" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
