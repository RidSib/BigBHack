"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { Scene, ThemeSpec, VideoFormat, mediaUrl } from "../lib/api";

interface AnimatedVectorStageProps {
  scene: Scene;
  svgText?: string;
  prevArtUrl?: string | null;
  theme: ThemeSpec;
  localTime: number;
  sceneDur: number;
  isPlaying: boolean;
  isDarkCanvas: boolean;
  visualFormat?: VideoFormat;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutQuart(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 4);
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

const _STOPWORDS = new Set([
  "a", "an", "the", "of", "in", "on", "at", "to", "for", "with", "and", "or",
  "from", "by", "as", "is", "are", "small", "large", "big", "modern", "vintage",
  "sleek", "classic", "bright", "dark", "clean", "isolated", "minimal", "icon",
  "red", "blue", "yellow", "green", "white", "black", "gold", "golden", "silver",
]);

function promptsShareSubject(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const norm = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !_STOPWORDS.has(w))
    );
  const wa = norm(a);
  const wb = norm(b);
  if (wa.size === 0 || wb.size === 0) return false;
  let shared = 0;
  wa.forEach((w) => {
    if (wb.has(w)) shared += 1;
  });
  return shared >= 1;
}

export default function AnimatedVectorStage({
  scene,
  svgText,
  theme,
  localTime,
  sceneDur,
  isPlaying,
  isDarkCanvas,
  visualFormat = "full_bleed",
}: AnimatedVectorStageProps) {
  const svgHostRef = useRef<HTMLDivElement | null>(null);
  const animItemsRef = useRef<
    {
      el: SVGElement;
      kind: "component" | "stroke" | "bar" | "node";
      length?: number;
      startP: number;
      endP: number;
    }[]
  >([]);

  const useRasterMap = Boolean(scene.raster_url) || scene.visual_type === "map";
  const isChartOrDiagram =
    scene.visual_type === "chart" || scene.visual_type === "diagram";
  const progress = clamp01(localTime / Math.max(sceneDur, 0.5));
  const animateLive = isPlaying || localTime > 0.02;

  // Mount inline SVG once, strip opaque white canvas rects (fixes timelines/charts!), and index smooth motion waves
  useEffect(() => {
    const host = svgHostRef.current;
    if (!host || useRasterMap || !svgText) {
      animItemsRef.current = [];
      return;
    }

    // Parse & sanitize SVG via DOMParser (avoids unsafe innerHTML/document write sinks)
    const parser = new DOMParser();
    const parsedDoc = parser.parseFromString(svgText, "image/svg+xml");
    const parsedSvg = parsedDoc.documentElement;
    if (!parsedSvg || parsedSvg.tagName.toLowerCase() !== "svg") {
      host.replaceChildren();
      animItemsRef.current = [];
      return;
    }

    parsedSvg
      .querySelectorAll("script, foreignObject, iframe, object, embed")
      .forEach((el) => el.remove());
    parsedSvg.querySelectorAll("*").forEach((el) => {
      Array.from(el.attributes).forEach((attr) => {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (
          name.startsWith("on") ||
          ((name === "href" || name === "xlink:href" || name === "src") &&
            (val.startsWith("javascript:") || val.startsWith("data:text/html")))
        ) {
          el.removeAttribute(attr.name);
        }
      });
    });

    const svg = document.importNode(parsedSvg, true) as unknown as SVGSVGElement;
    host.replaceChildren(svg);

    svg.setAttribute("width", "100%");
    svg.setAttribute("height", "100%");
    svg.style.width = "100%";
    svg.style.height = "100%";
    svg.style.overflow = "visible";

    // Parse viewBox dimensions so we can cleanly remove full-canvas white background rectangles
    const vb = (svg.getAttribute("viewBox") || "")
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const vbW = vb.length === 4 && vb[2] > 0 ? vb[2] : 640;
    const vbH = vb.length === 4 && vb[3] > 0 ? vb[3] : 400;

    Array.from(svg.querySelectorAll<SVGRectElement>("rect")).forEach((rect) => {
      const fill = (rect.getAttribute("fill") || "").trim().toLowerCase();
      const isWhiteFill =
        fill === "#fff" ||
        fill === "#ffffff" ||
        fill === "white" ||
        fill === "rgb(255,255,255)" ||
        fill === "rgb(255, 255, 255)";
      const rwAttr = rect.getAttribute("width") || "";
      const rhAttr = rect.getAttribute("height") || "";
      const rw = rwAttr.endsWith("%") ? vbW : parseFloat(rwAttr) || 0;
      const rh = rhAttr.endsWith("%") ? vbH : parseFloat(rhAttr) || 0;
      if (isWhiteFill && rw >= vbW * 0.65 && rh >= vbH * 0.65) {
        rect.setAttribute("fill", "none");
        rect.style.fill = "none";
      }
    });

    // Theme-aware vector styling on dark canvases & verticalized charts (ZERO ugly CSS invert color distortion!)
    svg.style.filter = "";
    const isVerticalized = svg.getAttribute("data-verticalized") === "1";
    if (isVerticalized) {
      svg.querySelectorAll<SVGElement>("[data-badge-bg='1']").forEach((el) => {
        el.setAttribute("fill", theme.accent);
      });
      svg.querySelectorAll<SVGElement>("[data-badge-text='1']").forEach((el) => {
        el.setAttribute("fill", theme.accent_ink);
      });
    }
    if (isDarkCanvas && isChartOrDiagram) {
      const darkInks = new Set(["#000", "#000000", "#141413", "#111", "#111111", "#222", "#333", "black"]);
      const mutedInks = new Set(["#5c5c5c", "#5c584f", "#666", "#666666", "#777"]);
      svg.querySelectorAll<SVGElement>("*").forEach((el) => {
        if (el.getAttribute("data-badge-text") === "1" || el.getAttribute("data-badge-bg") === "1") {
          return;
        }
        const f = (el.getAttribute("fill") || "").trim().toLowerCase();
        const s = (el.getAttribute("stroke") || "").trim().toLowerCase();
        if (darkInks.has(f)) el.setAttribute("fill", "#F1F5F9");
        else if (mutedInks.has(f)) el.setAttribute("fill", "#94A3B8");
        if (darkInks.has(s)) el.setAttribute("stroke", "#E2E8F0");
        else if (mutedInks.has(s)) el.setAttribute("stroke", "#94A3B8");
      });
    }

    const items: typeof animItemsRef.current = [];
    const components = Array.from(
      svg.querySelectorAll<SVGGElement>("g[data-component-id]")
    );

    if (components.length >= 2) {
      const total = components.length;
      components.forEach((el, idx) => {
        el.style.transformBox = "fill-box";
        el.style.transformOrigin = "center";
        const startP = (idx / Math.max(total, 1)) * 0.30;
        const endP = Math.min(0.56, startP + 0.22);
        items.push({ el, kind: "component", startP, endP });
      });
    } else {
      // Smooth continuous stroke drawing on timeline lines, arrows, chart curves
      const strokeEls = Array.from(
        svg.querySelectorAll<SVGGeometryElement>("path, polyline, line")
      ).filter((el) => {
        const stroke = el.getAttribute("stroke") || getComputedStyle(el).stroke;
        return stroke && stroke !== "none";
      });

      strokeEls.forEach((el, idx) => {
        try {
          const len = el.getTotalLength();
          if (len > 6 && Number.isFinite(len)) {
            el.style.strokeDasharray = `${len}`;
            const startP = 0.03 + (idx / Math.max(strokeEls.length, 1)) * 0.36;
            const endP = Math.min(0.68, startP + 0.28);
            items.push({ el, kind: "stroke", length: len, startP, endP });
          }
        } catch {
          // ignore
        }
      });

      const nodeEls = Array.from(
        svg.querySelectorAll<SVGElement>("rect, circle, polygon, text")
      );
      nodeEls.forEach((el, idx) => {
        const tag = el.tagName.toLowerCase();
        if (tag === "rect") {
          const fill = (el.getAttribute("fill") || "").trim().toLowerCase();
          if (fill === "none") return;
          const isColoredBar =
            Boolean(fill) && fill !== "#fff" && fill !== "#ffffff" && fill !== "white";
          el.style.transformBox = "fill-box";
          el.style.transformOrigin = isColoredBar ? "center bottom" : "center";
          const startP = 0.05 + (idx / Math.max(nodeEls.length, 1)) * 0.40;
          const endP = Math.min(0.70, startP + 0.20);
          items.push({ el, kind: isColoredBar ? "bar" : "node", startP, endP });
          return;
        }
        el.style.transformBox = "fill-box";
        el.style.transformOrigin = "center";
        const startP = 0.06 + (idx / Math.max(nodeEls.length, 1)) * 0.40;
        const endP = Math.min(0.70, startP + 0.19);
        items.push({ el, kind: "node", startP, endP });
      });
    }

    animItemsRef.current = items;
  }, [svgText, useRasterMap, isDarkCanvas, isChartOrDiagram, scene.index]);

  // Buttery smooth Quart/Cubic time-driven choreography (no harsh snaps or bouncy jitter!)
  useEffect(() => {
    const items = animItemsRef.current;
    if (!items.length) return;

    if (!animateLive) {
      for (const item of items) {
        item.el.style.opacity = "1";
        item.el.style.transform = "";
        if (item.kind === "stroke") item.el.style.strokeDashoffset = "0";
      }
      return;
    }

    for (const item of items) {
      const localP = clamp01(
        (progress - item.startP) / Math.max(0.01, item.endP - item.startP)
      );
      const smooth = easeOutQuart(localP);
      if (item.kind === "stroke" && item.length) {
        item.el.style.opacity = `${clamp01(localP * 3)}`;
        item.el.style.strokeDashoffset = `${item.length * (1 - easeOutCubic(localP))}`;
      } else if (item.kind === "bar") {
        const sy = 0.06 + 0.94 * smooth;
        item.el.style.opacity = `${clamp01(localP * 2.5)}`;
        item.el.style.transform = `scaleY(${sy.toFixed(3)})`;
      } else if (item.kind === "component") {
        const sc = 0.88 + 0.12 * smooth;
        const ty = (1 - smooth) * 14;
        item.el.style.opacity = `${smooth.toFixed(3)}`;
        item.el.style.transform = `translateY(${ty.toFixed(1)}px) scale(${sc.toFixed(3)})`;
      } else {
        const sc = 0.9 + 0.1 * smooth;
        const ty = (1 - smooth) * 8;
        item.el.style.opacity = `${smooth.toFixed(3)}`;
        item.el.style.transform = `translateY(${ty.toFixed(1)}px) scale(${sc.toFixed(3)})`;
      }
    }
  }, [progress, animateLive]);

  const cameraMotion = useMemo(() => {
    if (!animateLive) {
      return { tx: 0, ty: 0, scale: 1, rot: 0, burstEnv: 0 };
    }
    if (useRasterMap) {
      return {
        tx: (progress - 0.5) * -12,
        ty: (progress - 0.5) * -7,
        scale: 1.03 + 0.12 * easeInOutCubic(progress),
        rot: 0,
        burstEnv: 0,
      };
    }

    const action = scene.motion_action || "gentle_breathe";
    const amp =
      scene.motion_intensity === "subtle"
        ? 0.55
        : scene.motion_intensity === "energetic"
        ? 1.4
        : 1.0;

    if (action === "drive_glide") {
      // Dynamic forward vehicle travel with smooth suspension micro-bob!
      const travel = (easeInOutCubic(progress) - 0.5) * 44 * amp;
      const humY = Math.sin(localTime * 9.5) * 2.0 * amp;
      const lean = Math.sin(progress * Math.PI) * -1.4 * amp;
      return {
        tx: travel,
        ty: humY,
        scale: 0.99 + 0.055 * easeOutCubic(progress),
        rot: lean,
        burstEnv: 0.85,
      };
    }

    if (action === "ring_vibrate") {
      // Realistic periodic ringing/vibration bursts (0.75s burst every 2.1s, calm pause in between!)
      const cycle = localTime % 2.1;
      const inBurst = cycle < 0.78;
      const env = inBurst ? Math.sin((cycle / 0.78) * Math.PI) : 0;
      const jitterX = env * Math.sin(localTime * 56) * 4.2 * amp;
      const jitterY = env * Math.cos(localTime * 50) * 1.8 * amp;
      const jitterRot = env * Math.sin(localTime * 52) * 3.8 * amp;
      return {
        tx: jitterX,
        ty: jitterY - env * 2.5 * amp,
        scale: 0.985 + 0.045 * easeOutCubic(progress) + env * 0.025 * amp,
        rot: jitterRot,
        burstEnv: env,
      };
    }

    if (action === "float_bob") {
      return {
        tx: Math.cos(localTime * 1.15) * 5.5 * amp,
        ty: Math.sin(localTime * 1.9) * 10.5 * amp,
        scale: 0.985 + 0.055 * easeOutCubic(progress),
        rot: Math.sin(localTime * 1.3) * 2.4 * amp,
        burstEnv: 0.6,
      };
    }

    if (action === "pulse_beat") {
      const beat = Math.pow(Math.max(0, Math.sin(localTime * 4.2)), 3);
      return {
        tx: 0,
        ty: Math.sin(localTime * 1.6) * 2.5 * amp,
        scale: 0.98 + 0.045 * easeOutCubic(progress) + beat * 0.055 * amp,
        rot: 0,
        burstEnv: beat,
      };
    }

    if (action === "tilt_swing") {
      return {
        tx: Math.sin(localTime * 2.4) * 3.5 * amp,
        ty: Math.cos(localTime * 2.4) * 4.0 * amp,
        scale: 0.985 + 0.05 * easeOutCubic(progress),
        rot: Math.sin(localTime * 2.4) * 5.2 * amp,
        burstEnv: 0.5,
      };
    }

    if (action === "launch_rise") {
      const riseY = (0.5 - easeOutCubic(progress)) * 38 * amp;
      const thrustEnv = clamp01(1 - progress * 1.1);
      const rumbleX = thrustEnv * Math.sin(localTime * 46) * 1.8 * amp;
      return {
        tx: rumbleX,
        ty: riseY,
        scale: 0.95 + 0.1 * easeOutCubic(progress),
        rot: 0,
        burstEnv: thrustEnv,
      };
    }

    const floatY = Math.sin(localTime * 1.6) * 3.5;
    return {
      tx: 0,
      ty: floatY,
      scale: 0.985 + 0.065 * easeOutCubic(progress),
      rot: 0,
      burstEnv: 0,
    };
  }, [animateLive, useRasterMap, progress, localTime, scene.motion_action, scene.motion_intensity]);

  const cameraStyle = useMemo<React.CSSProperties>(
    () => ({
      transform: `translate3d(${cameraMotion.tx.toFixed(1)}px, ${cameraMotion.ty.toFixed(1)}px, 0) scale(${cameraMotion.scale.toFixed(4)}) rotate(${cameraMotion.rot.toFixed(2)}deg)`,
      willChange: animateLive ? "transform" : "auto",
    }),
    [cameraMotion, animateLive]
  );

  const rawSecondarySrc =
    !useRasterMap &&
    !scene.photo_url &&
    scene.composition !== "foreground_backdrop" &&
    !promptsShareSubject(scene.espresso_prompt, scene.secondary_espresso_prompt)
      ? mediaUrl(scene.secondary_svg_url)
      : null;
  const secondarySrc = rawSecondarySrc;
  const composition =
    secondarySrc && (scene.composition === "duet_versus" || scene.composition === "orbit_companion")
      ? scene.composition
      : "solo";
  const secondaryEnter = animateLive ? easeOutQuart(clamp01((localTime - 0.28) / 0.55)) : 1;
  const effectOverlay = !useRasterMap ? scene.effect_overlay || "none" : "none";

  const mapImgSrc = mediaUrl(scene.raster_url || scene.svg_url) || "";
  const markers = (scene.map_markers || []).slice(0, 5);
  const isCardFormat = visualFormat === "editorial_card";

  return (
    <div
      className={`relative w-full h-full flex items-center justify-center overflow-hidden ${
        useRasterMap || isCardFormat ? "rounded-2xl p-3" : "p-1.5"
      }`}
      style={{
        // Crisp pure white cartographic plate for maps; framed card ONLY for editorial_card; clean frameless stage for all modern formats!
        background: useRasterMap
          ? "#FFFFFF"
          : isCardFormat
          ? theme.surface
          : "transparent",
        border: useRasterMap
          ? "1px solid rgba(20,20,19,0.12)"
          : isCardFormat
          ? `2px solid ${theme.border}`
          : "none",
        boxShadow: isCardFormat && !useRasterMap
          ? `6px 6px 0px ${isDarkCanvas ? theme.accent : theme.border}`
          : undefined,
      }}
    >
      {/* Subtle Ambient Breathing Radial Accent behind non-map animations */}
      {!useRasterMap && visualFormat !== "kinetic_type" && (
        <div
          className={`pointer-events-none absolute -inset-6 blur-2xl ${
            visualFormat === "spotlight_stage" ? "opacity-35" : "opacity-20"
          }`}
          style={{
            background: `radial-gradient(circle at ${45 + Math.sin(localTime * 0.7) * 14}% ${
              45 + Math.cos(localTime * 0.5) * 12
            }%, ${theme.accent}, transparent 68%)`,
          }}
        />
      )}

      {/* Soft Frosted Glass Plate on Timelines/Charts so foreground text stays razor-readable */}
      {isChartOrDiagram && (
        <div
          className="pointer-events-none absolute inset-2 rounded-xl"
          style={{
            backgroundColor: isDarkCanvas
              ? "rgba(11,16,38,0.34)"
              : "rgba(255,255,255,0.52)",
            border: isDarkCanvas
              ? "1px solid rgba(255,255,255,0.09)"
              : "1px solid rgba(20,20,19,0.08)",
          }}
        />
      )}

      {/* Subject-Aware Kinetic Vector FX Layer (speed lines, acoustic ring arcs, shock ripples, twinkling stars) */}
      {animateLive && effectOverlay !== "none" && (
        <svg
          viewBox="0 0 200 260"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 z-[8] w-full h-full"
        >
          {effectOverlay === "speed_lines" &&
            [0, 1, 2, 3, 4].map((i) => {
              const y = 34 + i * 48;
              const speed = 135 + (i % 3) * 45;
              const len = 34 + (i % 2) * 24;
              const x = 220 - (((localTime * speed + i * 67) % 270));
              return (
                <line
                  key={i}
                  x1={x}
                  y1={y}
                  x2={x + len}
                  y2={y}
                  stroke={theme.accent}
                  strokeWidth={i % 2 === 0 ? 2.2 : 1.4}
                  strokeLinecap="round"
                  opacity={0.34}
                />
              );
            })}

          {effectOverlay === "ring_waves" && cameraMotion.burstEnv > 0.04 && (
            <g opacity={cameraMotion.burstEnv * 0.85} fill="none" stroke={theme.accent} strokeLinecap="round">
              {[0, 1].map((ring) => {
                const spread = ring * 10 + ((localTime * 28) % 8);
                return (
                  <g key={ring} strokeWidth={2.4 - ring * 0.6} opacity={1 - ring * 0.35}>
                    <path d={`M ${42 - spread} ${74 - spread * 0.4} Q ${26 - spread} 118 ${42 - spread} ${162 + spread * 0.4}`} />
                    <path d={`M ${158 + spread} ${74 - spread * 0.4} Q ${174 + spread} 118 ${158 + spread} ${162 + spread * 0.4}`} />
                  </g>
                );
              })}
            </g>
          )}

          {(effectOverlay === "shock_rings" || effectOverlay === "spark_pulse") &&
            [0, 1].map((k) => {
              const phase = (localTime * 0.85 + k * 0.5) % 1;
              const r = 24 + phase * 82;
              return (
                <circle
                  key={k}
                  cx="100"
                  cy="130"
                  r={r}
                  fill="none"
                  stroke={theme.accent}
                  strokeWidth={effectOverlay === "shock_rings" ? 2.2 : 1.6}
                  opacity={(1 - phase) * 0.45}
                />
              );
            })}

          {effectOverlay === "orbit_stars" &&
            [
              [26, 36, 0.2],
              [172, 42, 1.1],
              [34, 214, 2.3],
              [166, 206, 0.7],
              [104, 24, 1.8],
              [180, 128, 2.8],
              [22, 134, 1.4],
            ].map(([sx, sy, ph], idx) => {
              const tw = 0.25 + 0.65 * Math.abs(Math.sin(localTime * 2.1 + ph));
              return (
                <g key={idx} transform={`translate(${sx}, ${sy})`} opacity={tw}>
                  <line x1="-4" y1="0" x2="4" y2="0" stroke={theme.accent} strokeWidth="1.2" />
                  <line x1="0" y1="-4" x2="0" y2="4" stroke={theme.accent} strokeWidth="1.2" />
                </g>
              );
            })}
        </svg>
      )}

      {/* Foreground Crisp Animated Vector Layer */}
      <div className="relative z-10 w-full h-full flex items-center justify-center p-1.5">
        {useRasterMap ? (
          <div className="relative w-full h-full flex items-center justify-center" style={cameraStyle}>
            {/* Tightly shrink-wrapped image + marker overlay so (x_pct, y_pct) lands PIXEL-EXACT on every city pin! */}
            <div className="relative inline-flex max-w-full max-h-full items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={mapImgSrc}
                alt={scene.headline}
                decoding="sync"
                className="block max-w-full max-h-full w-auto h-auto select-none"
                style={{ backfaceVisibility: "hidden" }}
              />

              {/* Animated Curved Flight / Route Arcs connecting pixel-exact extracted map markers */}
              {animateLive && markers.length >= 2 && (
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 w-full h-full"
                >
                  {markers.slice(0, -1).map((mk, i) => {
                    const nxt = markers[i + 1];
                    const cx = (mk.x_pct + nxt.x_pct) / 2;
                    const cy =
                      (mk.y_pct + nxt.y_pct) / 2 -
                      Math.max(8, Math.abs(nxt.x_pct - mk.x_pct) * 0.28);
                    const d = `M ${mk.x_pct} ${mk.y_pct} Q ${cx} ${cy} ${nxt.x_pct} ${nxt.y_pct}`;
                    const arcP = clamp01((progress - i * 0.14) / 0.34);
                    return (
                      <path
                        key={i}
                        d={d}
                        fill="none"
                        stroke={theme.accent}
                        strokeWidth="1.2"
                        strokeLinecap="round"
                        strokeDasharray="120"
                        strokeDashoffset={120 * (1 - easeOutCubic(arcP))}
                        opacity={0.92}
                      />
                    );
                  })}
                </svg>
              )}

              {/* Pulsing Radar Beacons locked directly onto labeled pins */}
              {animateLive &&
                markers.map((mk, idx) => {
                  const appear = clamp01((progress - idx * 0.08) / 0.14);
                  const pulse = (localTime * 1.1 + idx * 0.28) % 1;
                  return (
                    <div
                      key={idx}
                      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                      style={{
                        left: `${mk.x_pct}%`,
                        top: `${mk.y_pct}%`,
                        opacity: appear,
                      }}
                    >
                      <span
                        className="block rounded-full border-2"
                        style={{
                          width: `${12 + pulse * 30}px`,
                          height: `${12 + pulse * 30}px`,
                          borderColor: theme.accent,
                          opacity: 1 - pulse,
                        }}
                      />
                      <span
                        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full shadow"
                        style={{
                          backgroundColor: theme.accent,
                          boxShadow: `0 0 8px ${theme.accent}`,
                        }}
                      />
                    </div>
                  );
                })}
            </div>
          </div>
        ) : (
          <div className="relative w-full h-full flex items-center justify-center">
            {/* Primary Animated Hero Vector (co-moves cleanly with photo_morph inside ONE shared transform box — zero double-vision overlap!) */}
            <div
              className={`flex items-center justify-center ${
                composition === "duet_versus"
                  ? "absolute top-2 left-2 w-[48%] h-[44%]"
                  : composition === "orbit_companion"
                  ? "absolute bottom-2 left-2 w-[66%] h-[64%]"
                  : "relative w-full h-full"
              }`}
            >
              <div className="relative w-full h-full flex items-center justify-center" style={cameraStyle}>
                {svgText ? (
                  <div
                    ref={svgHostRef}
                    className={`w-full h-full flex items-center justify-center ${
                      !isDarkCanvas ? "mix-blend-multiply" : ""
                    }`}
                  />
                ) : scene.svg_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={mediaUrl(scene.svg_url) || ""}
                    alt={scene.headline}
                    className={`max-w-full max-h-full object-contain ${
                      !isDarkCanvas ? "mix-blend-multiply" : ""
                    }`}
                  />
                ) : null}
              </div>
            </div>

            {/* Non-overlapping Secondary Composed Prop (`duet_versus` bottom-right or `orbit_companion` top-right!) */}
            {secondarySrc && (composition === "duet_versus" || composition === "orbit_companion") && (
              <div
                className={`pointer-events-none absolute z-20 flex items-center justify-center ${
                  composition === "duet_versus"
                    ? "right-2 bottom-2 w-[48%] h-[44%]"
                    : "right-2 top-2 w-[34%] h-[32%]"
                }`}
                style={{
                  opacity: secondaryEnter,
                  transform: `translate3d(${(-cameraMotion.tx * 0.2).toFixed(1)}px, ${(
                    (1 - secondaryEnter) * 14 +
                    Math.sin(localTime * 2.1 + 1.4) * 4
                  ).toFixed(1)}px, 0) scale(${(0.86 + 0.14 * secondaryEnter).toFixed(3)}) rotate(${(
                    Math.sin(localTime * 1.5 + 0.8) * 2.2
                  ).toFixed(2)}deg)`,
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={secondarySrc}
                  alt=""
                  aria-hidden
                  className={`max-w-full max-h-full object-contain drop-shadow-md ${
                    !isDarkCanvas ? "mix-blend-multiply" : ""
                  }`}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
