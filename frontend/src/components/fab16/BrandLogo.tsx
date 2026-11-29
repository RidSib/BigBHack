"use client";

import React, { useState } from "react";
import { contrastInkOn, normalizeHex, rgba } from "../../lib/brandTheme";

interface BrandLogoProps {
  name: string;
  logoUrl?: string | null;
  logoSvg?: string | null;
  domainUrl?: string | null;
  accentHex?: string | null;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const SIZE_MAP = {
  xs: { box: "w-5 h-5 rounded-md", text: "text-[9px]", pad: "p-0.5" },
  sm: { box: "w-6 h-6 rounded-lg", text: "text-[10px]", pad: "p-1" },
  md: { box: "w-7 h-7 rounded-lg", text: "text-xs", pad: "p-1" },
  lg: { box: "w-11 h-11 rounded-xl", text: "text-sm", pad: "p-1.5" },
};

function initialsFromName(name: string): string {
  const parts = (name || "B").trim().split(/[\s-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (name || "B").slice(0, 2).toUpperCase();
}

export default function BrandLogo({
  name,
  logoUrl,
  accentHex,
  size = "sm",
  className = "",
}: BrandLogoProps) {
  const [failed, setFailed] = useState(false);
  const accent = normalizeHex(accentHex, "#F5C518");
  const ink = contrastInkOn(accent);
  const sz = SIZE_MAP[size];

  // Only render <img> when we have a real extracted logoUrl (avoids 404/globe icons for demo domains)
  if (logoUrl && !failed) {
    // Rich brand-tinted badge backing so white/cutout logos (e.g., Almedia SVG, Allez-Hopp cutout)
    // AND opaque app icons (e.g., Newsnack) both pop crisply!
    const badgeBg = ink === "#FFFFFF" ? accent : "#151924";
    return (
      <span
        className={`inline-flex items-center justify-center shrink-0 overflow-hidden border shadow-sm ${sz.box} ${sz.pad} ${className}`}
        style={{
          backgroundColor: badgeBg,
          borderColor: rgba(accent, 0.45),
        }}
        title={name}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={logoUrl}
          alt={`${name} logo`}
          className="w-full h-full object-contain"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }

  // Crisp monogram badge in the brand's own accent color
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 font-bold tracking-tight border border-white/15 ${sz.box} ${sz.text} ${className}`}
      style={{ backgroundColor: accent, color: ink }}
      title={name}
    >
      {initialsFromName(name)}
    </span>
  );
}
