"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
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
  ReelProject,
  THEMES,
  ThemeId,
  TransitionType,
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

const TRANSITION_S = 0.52;
const GHOST_OVERLAP_S = 0.72;
const MUSIC_VOLUME = 0.17; // Clean studio ducking underneath broadcast narration

function formatShortTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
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
  const theme = THEMES[activeTheme] || THEMES.vox;
  const readyScenes = useMemo(
    () => (reel ? reel.scenes.filter((s) => s.svg_url && s.audio_url) : []),
    [reel]
  );

  const timeline = useMemo(() => {
    let acc = 0;
    return readyScenes.map((sc, idx) => {
      const hasMaster = typeof sc.end_s === "number" && sc.end_s > (sc.start_s ?? 0);
      const start = hasMaster ? (sc.start_s ?? 0) : acc;
      const end = hasMaster ? (sc.end_s as number) : start + (sc.duration_s || 5);
      acc = end;
      return { sc, idx, start, end, dur: Math.max(0.5, end - start) };
    });
  }, [readyScenes]);

  const totalDur = useMemo(() => {
    if (timeline.length === 0) return 0;
    return timeline[timeline.length - 1].end;
  }, [timeline]);

  const [globalTime, setGlobalTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [svgCache, setSvgCache] = useState<Record<string, string>>({});

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const musicRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastReportedIdxRef = useRef<number>(-1);
  const lastHandledJumpNonceRef = useRef<number>(0);
  const firedMilestonesRef = useRef<Set<string>>(new Set());

  // Reset per-reel ClickHouse watch-milestone guards when switching reels
  useEffect(() => {
    firedMilestonesRef.current = new Set();
  }, [reel?.id]);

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

  const masterAudioSrc = useMemo(() => {
    if (reel?.master_audio_url) return mediaUrl(reel.master_audio_url);
    return readyScenes[0]?.audio_url ? mediaUrl(readyScenes[0].audio_url) : null;
  }, [reel?.master_audio_url, readyScenes]);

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
        const full = mediaUrl(sc.svg_url);
        if (full) {
          fetch(full)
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
    if (audio && masterAudioSrc && audio.dataset.src !== masterAudioSrc) {
      audio.src = masterAudioSrc;
      audio.dataset.src = masterAudioSrc;
      audio.load();
    }
    if (musicRef.current) {
      musicRef.current.pause();
      musicRef.current.currentTime = 0;
    }
    setGlobalTime(0);
    setIsPlaying(Boolean(autoPlay && masterAudioSrc));
  }, [reel?.id, masterAudioSrc, autoPlay]);

  // External scene jump (only when jumpNonce actually increments so live music swaps never reset playback!)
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
    const audio = audioRef.current;
    if (audio) {
      if (masterAudioSrc && audio.dataset.src !== masterAudioSrc) {
        audio.src = masterAudioSrc;
        audio.dataset.src = masterAudioSrc;
        audio.load();
      }
      audio.currentTime = item.start;
    }
    if (musicRef.current && Number.isFinite(musicRef.current.duration) && musicRef.current.duration > 1) {
      musicRef.current.currentTime = item.start % musicRef.current.duration;
    }
    setGlobalTime(item.start);
    setIsPlaying(true);
  }, [selectedScenePos, jumpNonce, timeline, masterAudioSrc]);

  // Sync voice track playback
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !masterAudioSrc) return;
    if (audio.dataset.src !== masterAudioSrc) {
      audio.src = masterAudioSrc;
      audio.dataset.src = masterAudioSrc;
      audio.load();
    }
    audio.muted = isMuted;
    if (isPlaying) {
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
    } else {
      audio.pause();
    }
  }, [masterAudioSrc, isPlaying, isMuted, autoPlay]);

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
        if (srcChanged && audioRef.current && Number.isFinite(m.duration) && m.duration > 1) {
          m.currentTime = audioRef.current.currentTime % m.duration;
        }
        const p = m.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      };
      if (srcChanged) {
        m.addEventListener("loadedmetadata", startPlay, { once: true });
        // Also kick play immediately in case browser allows it
        const p = m.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      } else {
        startPlay();
      }
    } else {
      m.pause();
    }
  }, [musicEnabled, musicTrackUrl, isPlaying, isMuted]);

  // 60fps master clock
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }
    const tick = () => {
      if (audioRef.current) setGlobalTime(audioRef.current.currentTime || 0);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying]);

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

  const handleEnded = () => {
    if (reel?.id && !firedMilestonesRef.current.has("w100")) {
      firedMilestonesRef.current.add("w100");
      trackAnalyticsEvent({ event_type: "watch_100", reel, watch_sec: totalDur });
    }
    setIsPlaying(false);
    musicRef.current?.pause();
    setGlobalTime(totalDur);
  };

  const togglePlay = () => {
    if (!timeline.length) return;
    if (!isPlaying && globalTime >= Math.max(0.1, totalDur - 0.15)) {
      if (audioRef.current) audioRef.current.currentTime = 0;
      if (musicRef.current) musicRef.current.currentTime = 0;
      setGlobalTime(0);
      setIsPlaying(true);
      return;
    }
    setIsPlaying((p) => !p);
  };

  const handleScrub = (target: number) => {
    if (!timeline.length) return;
    const clamped = Math.max(0, Math.min(totalDur, target));
    if (audioRef.current) audioRef.current.currentTime = clamped;
    if (musicRef.current && Number.isFinite(musicRef.current.duration) && musicRef.current.duration > 1) {
      musicRef.current.currentTime = clamped % musicRef.current.duration;
    }
    setGlobalTime(clamped);
  };

  const isDarkCanvas =
    theme.bg.toLowerCase() === "#0b1026" || theme.bg.toLowerCase() === "#09090b";

  const progressPct =
    totalDur > 0 ? Math.min(100, (globalTime / totalDur) * 100) : 0;

  const bgDriftX = -(globalTime * 9) % 24;
  const bgDriftY = -(globalTime * 4) % 24;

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

  return (
    <div className="relative flex flex-col items-center">
      {/* Persistent voice + live-swappable background music elements (NEVER unmount on fullscreen!) */}
      <audio ref={audioRef} onEnded={handleEnded} preload="auto" />
      <audio ref={musicRef} loop preload="auto" />

      {/* Smoothly Transitioning 9:16 Stage Frame (Zero Playback Interruption on Fullscreen!) */}
      <div
        onClick={togglePlay}
        className={`relative aspect-[9/16] rounded-[26px] overflow-hidden select-none cursor-pointer transition-all duration-300 ease-out ${
          fullscreen
            ? "h-[min(83vh,840px)] shadow-[0_40px_120px_rgba(0,0,0,0.92)] ring-1 ring-white/20"
            : "w-[315px] sm:w-[350px] shadow-[0_32px_90px_rgba(0,0,0,0.75)] ring-1 ring-white/15"
        }`}
        style={{
          backgroundColor: theme.bg,
          backgroundImage: `radial-gradient(${
            isDarkCanvas ? "rgba(255,255,255,0.08)" : "rgba(20,20,19,0.075)"
          } 1px, transparent 1px)`,
          backgroundSize: "24px 24px",
          backgroundPosition: `${bgDriftX.toFixed(1)}px ${bgDriftY.toFixed(1)}px`,
        }}
      >
        {/* Persistent Connected Accent Orb drifting subtly across cuts */}
        <div
          className="pointer-events-none absolute w-48 h-48 rounded-full blur-3xl opacity-22 transition-all duration-700"
          style={{
            backgroundColor: theme.accent,
            left: `${16 + (activeIdx % 2) * 44}%`,
            top: `${14 + ((activeIdx * 23) % 45)}%`,
          }}
        />

        {/* Top segmented beat bar */}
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

              const prevScene = idx > 0 ? timeline[idx - 1].sc : null;
              const prevArtUrl = prevScene
                ? mediaUrl(prevScene.photo_url || prevScene.raster_url || prevScene.svg_url)
                : null;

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
                  scale = 0.80 + 0.20 * p;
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
              } else if (isLast || globalTime <= end - halfT) {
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
                  opacity = 1 - p * 0.84;
                  ty = -p * 30;
                  scale = 1 - p * 0.2;
                  blurPx = p * 6;
                  zIndex = 8;
                } else {
                  opacity = 1 - p;
                  ty = -p * 18;
                  scale = 1 - 0.03 * p;
                }
              } else if (
                !isLast &&
                outKind === "morph_lift" &&
                globalTime < end + halfT + GHOST_OVERLAP_S
              ) {
                const gp = (globalTime - (end + halfT)) / GHOST_OVERLAP_S;
                opacity = 0.16 * (1 - easeInOutCubic(gp));
                ty = -30 - gp * 14;
                scale = 0.8 - gp * 0.05;
                blurPx = 8;
                zIndex = 5;
              } else {
                opacity = 0;
              }

              const isVisible = opacity > 0.005;
              const isGhost = zIndex === 5;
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
                  className="absolute inset-0 flex flex-col justify-between pt-8 pb-14 px-5"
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
                  {/* Top Headline + Voice Bars + Stat Pill */}
                  <div
                    className="flex items-center justify-between gap-2 z-20"
                    style={{ opacity: isGhost ? 0 : 1 }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isPlaying && idx === activeIdx && (
                        <span className="inline-flex items-end gap-[2px] h-3 shrink-0">
                          {[0, 1, 2].map((b) => (
                            <span
                              key={b}
                              className="w-[2.5px] rounded-full"
                              style={{
                                backgroundColor: theme.accent,
                                height: `${35 + Math.abs(Math.sin(globalTime * 11 + b * 1.6)) * 65}%`,
                              }}
                            />
                          ))}
                        </span>
                      )}
                      <span
                        className="text-[13px] font-display font-bold uppercase tracking-wide truncate"
                        style={{ color: theme.ink }}
                      >
                        {sc.headline}
                      </span>
                    </div>

                    {sc.stat_callout && (
                      <span
                        className="shrink-0 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase shadow-sm"
                        style={{
                          backgroundColor: theme.accent,
                          color: theme.accent_ink,
                        }}
                      >
                        {sc.stat_callout}
                      </span>
                    )}
                  </div>

                  {/* Center Pre-mounted Animated Vector Stage (with Blurred Previous-Clip Continuity!) */}
                  <div className="relative flex-1 my-2 flex items-center justify-center overflow-hidden rounded-2xl">
                    <AnimatedVectorStage
                      scene={sc}
                      svgText={sc.svg_url ? svgCache[sc.svg_url] : undefined}
                      prevArtUrl={prevArtUrl}
                      theme={theme}
                      localTime={localT}
                      sceneDur={Math.max(sc.duration_s || dur, 1)}
                      isPlaying={isPlaying && isVisible}
                      isDarkCanvas={isDarkCanvas}
                    />
                  </div>

                  {/* Bold Kinetic Highlight Captions */}
                  <div
                    className="z-20 min-h-[72px] flex flex-col items-center justify-end"
                    style={{ opacity: isGhost ? 0 : 1 }}
                  >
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
                            className={`font-display leading-[1.08] font-bold uppercase tracking-tight px-1.5 py-0.5 transition-transform duration-75 ${
                              fullscreen ? "text-[30px]" : "text-[23px]"
                            }`}
                            style={{
                              backgroundColor: isWordActive ? theme.ink : theme.accent,
                              color: isWordActive ? theme.accent : theme.accent_ink,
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

        {/* Integrated Bottom Scrubber + Seamless Fullscreen Toggle */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-0 inset-x-0 z-30 h-11 px-3.5 flex items-center gap-2.5 bg-gradient-to-t from-black/75 via-black/40 to-transparent text-white"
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
            <div className="w-full h-[3px] rounded-full bg-white/30 overflow-hidden">
              <div
                className="h-full rounded-full bg-white transition-[width] duration-75"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white shadow"
              style={{ left: `${progressPct}%` }}
            />
          </div>

          <span className="text-[11px] font-mono text-white/90 tabular-nums">
            {formatShortTime(isPlaying ? globalTime : totalDur)}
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
