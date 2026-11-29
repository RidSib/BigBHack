import type React from "react";
import type { BrandBrain, ColorRole } from "./fab16Api";

export function normalizeHex(hex: string | null | undefined, fallback = "#F5C518"): string {
  if (!hex || typeof hex !== "string") return fallback;
  let cleaned = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    cleaned = cleaned
      .split("")
      .map((c) => c + c)
      .join("");
  }
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return fallback;
  return `#${cleaned.toUpperCase()}`;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = normalizeHex(hex, "#F5C518").slice(1);
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, weightB));
  return rgbToHex(
    a.r + (b.r - a.r) * t,
    a.g + (b.g - a.g) * t,
    a.b + (b.b - a.b) * t
  );
}

export function rgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  let r: number;
  let g: number;
  let b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return rgbToHex(r * 255, g * 255, b * 255);
}

/** Lift dark brand colors (like deep plum or navy) so text/icons remain crisp & WCAG-legible on dark surfaces. */
export function ensureReadableOnDark(hex: string, minLightness = 0.64): string {
  const { r, g, b } = hexToRgb(hex);
  const { h, s, l } = rgbToHsl(r, g, b);
  if (l >= minLightness) return normalizeHex(hex);
  const boostedS = Math.min(0.92, Math.max(s, 0.48));
  return hslToHex(h, boostedS, minLightness);
}

/** Pick crisp dark or white text on top of a filled brand accent button/pill. */
export function contrastInkOn(bgHex: string): "#090A0E" | "#FFFFFF" {
  const lum = relativeLuminance(bgHex);
  const whiteContrast = (1.0 + 0.05) / (lum + 0.05);
  const darkContrast = (lum + 0.05) / (0.005 + 0.05);
  return darkContrast >= whiteContrast ? "#090A0E" : "#FFFFFF";
}

export interface BrandTheme {
  accent: string;
  accentHover: string;
  accentText: string;
  accentInk: "#090A0E" | "#FFFFFF";
  secondary: string;
  secondaryText: string;
  canvasRaw: string;
  inkRaw: string;
  canvasBg: string;
  surfaceBg: string;
  surfaceElevated: string;
  headerBg: string;
  borderColor: string;
  borderStrong: string;
  swatches: { id: string; name: string; role: ColorRole["role"]; hex: string }[];
  cssVars: React.CSSProperties;
}

export function computeBrandTheme(brand: BrandBrain): BrandTheme {
  const rawColors = brand.tokens?.colors || [];
  const swatches = rawColors.map((c) => ({
    id: c.id,
    name: c.name,
    role: c.role,
    hex: normalizeHex(c.hex, "#F5C518"),
  }));

  const findRole = (role: ColorRole["role"]) => swatches.find((c) => c.role === role)?.hex;

  const accent = findRole("accent") || swatches[0]?.hex || "#F5C518";
  const canvasRaw = findRole("canvas") || "#080A0E";
  const surfaceRaw = findRole("surface") || "#10131B";
  const inkRaw = findRole("ink") || "#F4F5F7";
  const borderRaw = findRole("border");

  const secondaryCandidate =
    findRole("secondary") ||
    (borderRaw && relativeLuminance(borderRaw) > 0.12 ? borderRaw : null) ||
    mixHex(accent, canvasRaw, 0.35);
  const secondary = normalizeHex(secondaryCandidate, accent);

  const accentText = ensureReadableOnDark(accent, 0.65);
  const secondaryText = ensureReadableOnDark(secondary, 0.62);
  const accentInk = contrastInkOn(accent);
  const accentHover =
    accentInk === "#FFFFFF" ? mixHex(accent, "#FFFFFF", 0.14) : mixHex(accent, "#FFFFFF", 0.22);

  // Build an unmistakably brand-tinted dark studio palette:
  // - If the brand is already dark-native (e.g., Kestrel Obsidian or Meridian Midnight), honor its real canvas/surface!
  // - If the brand is light/editorial-paper (e.g., Allez-Hopp Plum/Aubergine, Solis Espresso/Vermilion, Invent16 Vermilion),
  //   blend deep studio dark with the brand's ink & accent so every view radiates that brand's exact chromatic identity.
  const isDarkNative = relativeLuminance(canvasRaw) < 0.14;

  let canvasBg: string;
  let surfaceBg: string;
  let surfaceElevated: string;

  if (isDarkNative) {
    canvasBg = mixHex(canvasRaw, accent, 0.04);
    const nativeSurf = relativeLuminance(surfaceRaw) < 0.22 ? surfaceRaw : mixHex(canvasRaw, "#FFFFFF", 0.06);
    surfaceBg = mixHex(nativeSurf, accent, 0.06);
    surfaceElevated = mixHex(surfaceBg, accent, 0.08);
  } else {
    // Anchor on deep dark tinted by the brand's dark ink + signature accent
    const deepSeed = relativeLuminance(inkRaw) < 0.12 ? mixHex("#08090D", inkRaw, 0.45) : "#080A0E";
    canvasBg = mixHex(deepSeed, accent, 0.13);
    surfaceBg = mixHex(canvasBg, accent, 0.11);
    surfaceElevated = mixHex(surfaceBg, accent, 0.09);
  }

  const headerBg = rgba(canvasBg, 0.88);
  const borderColor = rgba(accentText, 0.2);
  const borderStrong = rgba(accentText, 0.46);
  const { r, g, b } = hexToRgb(accent);

  const cssVars = {
    "--brand-bg": canvasBg,
    "--brand-surface": surfaceBg,
    "--brand-surface-2": surfaceElevated,
    "--brand-header": headerBg,
    "--brand-border": borderColor,
    "--brand-border-strong": borderStrong,
    "--brand-accent": accent,
    "--brand-accent-hover": accentHover,
    "--brand-accent-text": accentText,
    "--brand-accent-ink": accentInk,
    "--brand-accent-soft": rgba(accent, 0.16),
    "--brand-accent-softer": rgba(accent, 0.09),
    "--brand-accent-glow": rgba(accent, 0.36),
    "--brand-secondary": secondary,
    "--brand-secondary-text": secondaryText,
    "--brand-secondary-soft": rgba(secondary, 0.15),
    "--brand-accent-rgb": `${r}, ${g}, ${b}`,
  } as React.CSSProperties;

  return {
    accent,
    accentHover,
    accentText,
    accentInk,
    secondary,
    secondaryText,
    canvasRaw,
    inkRaw,
    canvasBg,
    surfaceBg,
    surfaceElevated,
    headerBg,
    borderColor,
    borderStrong,
    swatches,
    cssVars,
  };
}
