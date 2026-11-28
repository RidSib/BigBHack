"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Check,
  Loader2,
  RefreshCw,
  Save,
  Volume2,
} from "lucide-react";
import {
  BrandBrain,
  ColorRole,
  MoodId,
  ThemeId,
  refreshBrandCompetitorsApi,
  resolveTriageApi,
  updateIdentityApi,
} from "../../lib/fab16Api";

interface IdentitySectionProps {
  brand: BrandBrain;
  onUpdated: (b: BrandBrain) => void;
  onJumpToWiki: (wikiId: string) => void;
}

const VOICE_CHOICES = [
  { id: "2fVrabArxRdGtVgb", name: "Marshall · Curious", mood: "curious" as MoodId },
  { id: "POBHtemksfWQbng0", name: "Garrett · Cinematic", mood: "cinematic" as MoodId },
  { id: "m7fJRmVaJjG2TL1c", name: "Thomas · British Wit", mood: "witty" as MoodId },
  { id: "ShNU5dzYbQnT1B5z", name: "Nolan · Podcast", mood: "conversational" as MoodId },
  { id: "MZWrEHL2Fe_uc2Rv", name: "James · Keynote", mood: "bold" as MoodId },
];

export default function IdentitySection({
  brand,
  onUpdated,
  onJumpToWiki,
}: IdentitySectionProps) {
  const [name, setName] = useState(brand.name);
  const [tagline, setTagline] = useState(brand.tokens.tagline);
  const [colors, setColors] = useState<ColorRole[]>(brand.tokens.colors);
  const [archetype, setArchetype] = useState(brand.tokens.voice.archetype);
  const [bannedText, setBannedText] = useState(brand.tokens.voice.banned_phrases.join(", "));
  const [voiceId, setVoiceId] = useState(brand.tokens.motion_sonic.voice_id);
  const [voiceMood, setVoiceMood] = useState<MoodId>(brand.tokens.motion_sonic.voice_mood);
  const [vrTheme, setVrTheme] = useState<ThemeId>(brand.tokens.motion_sonic.vectorreel_theme);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [refreshingComp, setRefreshingComp] = useState(false);

  const pendingTriages = brand.tokens.triage_findings.filter((t) => t.decision === "pending");

  const handleSave = async () => {
    setSaving(true);
    try {
      const selVoice = VOICE_CHOICES.find((v) => v.id === voiceId);
      const updated = await updateIdentityApi(brand.id, {
        name,
        tagline,
        colors,
        voice: {
          ...brand.tokens.voice,
          archetype,
          banned_phrases: bannedText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        },
        motion_sonic: {
          ...brand.tokens.motion_sonic,
          voice_id: voiceId,
          voice_name: selVoice?.name || brand.tokens.motion_sonic.voice_name,
          voice_mood: voiceMood,
          vectorreel_theme: vrTheme,
        },
      });
      onUpdated(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Compact Header Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-white">Brand Identity &amp; Taste</h2>
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs cursor-pointer"
        >
          {saving ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : saved ? (
            <Check className="w-3.5 h-3.5" />
          ) : (
            <Save className="w-3.5 h-3.5" />
          )}
          <span>{saved ? "Saved" : "Save"}</span>
        </button>
      </div>

      {/* Compact Taste Triage Banner (only when pending) */}
      {pendingTriages.length > 0 && (
        <div className="rounded-2xl bg-amber-400/[0.06] border border-amber-400/30 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            <span>Taste Triage ({pendingTriages.length})</span>
          </div>
          {pendingTriages.map((tf) => (
            <div
              key={tf.id}
              className="rounded-xl bg-[#0D1016] border border-white/[0.07] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
            >
              <p className="text-xs text-zinc-200 flex-1 min-w-[220px]">{tf.finding}</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => onUpdated(await resolveTriageApi(brand.id, tf.id, "keep"))}
                  className="px-3 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-xs text-zinc-200 cursor-pointer"
                >
                  Keep
                </button>
                <button
                  type="button"
                  onClick={async () =>
                    onUpdated(await resolveTriageApi(brand.id, tf.id, "quarantine"))
                  }
                  className="px-3 py-1 rounded-lg bg-rose-500/20 border border-rose-500/35 text-xs font-semibold text-rose-200 cursor-pointer"
                >
                  Quarantine
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Visual Palette Board (Tall Tactile Swatches with Live Color Pickers) */}
      <div className="rounded-3xl bg-[#0E1118] border border-white/[0.08] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-zinc-500">
            Color Tokens (Click any swatch to edit)
          </span>
          <button
            type="button"
            onClick={() => onJumpToWiki("wiki:visual-system")}
            className="text-[11px] font-mono text-amber-400 hover:underline cursor-pointer"
          >
            [[visual-system]] →
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {colors.map((c, i) => {
            const lightSw =
              c.hex.toLowerCase().startsWith("#f") ||
              c.hex.toLowerCase().startsWith("#e") ||
              c.hex.toLowerCase().startsWith("#b");
            return (
              <label
                key={c.id}
                className="relative h-32 rounded-2xl p-3 flex flex-col justify-between border border-white/[0.1] cursor-pointer transition hover:scale-[1.02]"
                style={{ backgroundColor: c.hex }}
              >
                <input
                  type="color"
                  value={c.hex}
                  onChange={(e) => {
                    const next = [...colors];
                    next[i] = { ...c, hex: e.target.value.toUpperCase() };
                    setColors(next);
                  }}
                  className="sr-only"
                />
                <span
                  className="text-[9px] font-mono uppercase opacity-75"
                  style={{ color: lightSw ? "#111215" : "#F4F5F7" }}
                >
                  {c.role}
                </span>
                <div>
                  <div
                    className="text-xs font-bold truncate"
                    style={{ color: lightSw ? "#111215" : "#F4F5F7" }}
                  >
                    {c.name}
                  </div>
                  <div
                    className="text-[10px] font-mono opacity-80"
                    style={{ color: lightSw ? "#111215" : "#F4F5F7" }}
                  >
                    {c.hex}
                  </div>
                </div>
              </label>
            );
          })}
        </div>
      </div>

      {/* 2-Column Clean Controls: Core Essence & Voice / Sonic DNA */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-3xl bg-[#0E1118] border border-white/[0.08] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-zinc-500">
              Essence &amp; Voice
            </span>
            <button
              type="button"
              onClick={() => onJumpToWiki("wiki:voice-and-language")}
              className="text-[11px] font-mono text-amber-400 hover:underline cursor-pointer"
            >
              [[voice-and-language]] →
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Brand name"
              className="rounded-xl bg-black/45 border border-white/[0.1] px-3 py-2.5 font-semibold text-white"
            />
            <input
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="Tagline"
              className="rounded-xl bg-black/45 border border-white/[0.1] px-3 py-2.5 text-zinc-200"
            />
          </div>
          <input
            value={archetype}
            onChange={(e) => setArchetype(e.target.value)}
            placeholder="Voice archetype"
            className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3 py-2.5 text-xs text-white"
          />
          <div>
            <span className="text-[10px] font-mono uppercase text-rose-400 block mb-1">
              Banned Phrases
            </span>
            <input
              value={bannedText}
              onChange={(e) => setBannedText(e.target.value)}
              className="w-full rounded-xl bg-black/45 border border-rose-500/25 px-3 py-2 text-xs font-mono text-rose-200"
            />
          </div>
        </div>

        <div className="rounded-3xl bg-[#0E1118] border border-white/[0.08] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.2em] text-zinc-500">
              <Volume2 className="w-3.5 h-3.5 text-amber-400" /> Sonic &amp; VectorReel DNA
            </span>
            <span className="text-[11px] font-mono text-zinc-500">
              {brand.tokens.typography.display_font} / {brand.tokens.typography.body_font}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <select
              value={voiceId}
              onChange={(e) => {
                setVoiceId(e.target.value);
                const hit = VOICE_CHOICES.find((v) => v.id === e.target.value);
                if (hit) setVoiceMood(hit.mood);
              }}
              className="rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2.5 text-white"
            >
              {VOICE_CHOICES.map((v) => (
                <option key={v.id} value={v.id} className="bg-zinc-900">
                  {v.name}
                </option>
              ))}
            </select>

            <select
              value={voiceMood}
              onChange={(e) => setVoiceMood(e.target.value as MoodId)}
              className="rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2.5 text-white"
            >
              <option value="curious" className="bg-zinc-900">Curious</option>
              <option value="witty" className="bg-zinc-900">Dry Wit</option>
              <option value="cinematic" className="bg-zinc-900">Cinematic</option>
              <option value="conversational" className="bg-zinc-900">Podcast</option>
              <option value="bold" className="bg-zinc-900">Bold</option>
            </select>

            <select
              value={vrTheme}
              onChange={(e) => setVrTheme(e.target.value as ThemeId)}
              className="rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2.5 text-white"
            >
              <option value="vox" className="bg-zinc-900">Vox Paper</option>
              <option value="kurzgesagt" className="bg-zinc-900">Midnight Neon</option>
              <option value="swiss" className="bg-zinc-900">Swiss Red</option>
              <option value="startup" className="bg-zinc-900">Launch Dark</option>
            </select>
          </div>

          {/* Competitor Snapshot */}
          <div className="pt-3 border-t border-white/[0.06] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase text-zinc-500">
                Competitors Tracked ({brand.competitors.length})
              </span>
              <button
                type="button"
                disabled={refreshingComp}
                onClick={async () => {
                  setRefreshingComp(true);
                  try {
                    onUpdated(await refreshBrandCompetitorsApi(brand.id));
                  } finally {
                    setRefreshingComp(false);
                  }
                }}
                className="inline-flex items-center gap-1 text-[11px] font-mono text-amber-400 hover:underline cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${refreshingComp ? "animate-spin" : ""}`} />
                Refresh via Tavily
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {brand.competitors.slice(0, 3).map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl bg-black/35 border border-white/[0.06] p-2.5 text-[11px]"
                >
                  <p className="font-bold text-white truncate">{c.name}</p>
                  <p className="text-emerald-300/90 line-clamp-2 mt-1">{c.our_counter_angle}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
