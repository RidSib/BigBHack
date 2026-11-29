"use client";

import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Loader2,
  Mic,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Volume2,
} from "lucide-react";
import {
  BrandBrain,
  ColorRole,
  MoodId,
  ThemeId,
  deleteBrandApi,
  recreateBrandApi,
  refreshBrandCompetitorsApi,
  refreshBrandLogoApi,
  resolveTriageApi,
  updateIdentityApi,
} from "../../lib/fab16Api";
import { contrastInkOn, normalizeHex } from "../../lib/brandTheme";
import BrandLogo from "./BrandLogo";
import VoiceLabModal from "./VoiceLabModal";

interface IdentitySectionProps {
  brand: BrandBrain;
  onUpdated: (b: BrandBrain) => void;
  onDeleted?: (brandId: string) => void;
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
  onDeleted,
  onJumpToWiki,
}: IdentitySectionProps) {
  const [name, setName] = useState(brand.name);
  const [tagline, setTagline] = useState(brand.tokens.tagline);
  const [colors, setColors] = useState<ColorRole[]>(brand.tokens.colors);
  const [archetype, setArchetype] = useState(brand.tokens.voice.archetype);
  const [bannedText, setBannedText] = useState(brand.tokens.voice.banned_phrases.join(", "));
  const [voiceId, setVoiceId] = useState(brand.tokens.motion_sonic.voice_id);
  const [voiceName, setVoiceName] = useState(brand.tokens.motion_sonic.voice_name);
  const [voiceMood, setVoiceMood] = useState<MoodId>(brand.tokens.motion_sonic.voice_mood);
  const [vrTheme, setVrTheme] = useState<ThemeId>(brand.tokens.motion_sonic.vectorreel_theme);
  const [voiceLabOpen, setVoiceLabOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [pullingLogo, setPullingLogo] = useState(false);
  const [logoUrlInput, setLogoUrlInput] = useState(brand.tokens.logo_url || "");
  const [refreshingComp, setRefreshingComp] = useState(false);
  const [recreatePrompt, setRecreatePrompt] = useState("");
  const [recreatingScope, setRecreatingScope] = useState<"identity" | "full" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [lifecycleMsg, setLifecycleMsg] = useState<string | null>(null);
  const [lifecycleErr, setLifecycleErr] = useState<string | null>(null);
  const manageRef = useRef<HTMLDivElement | null>(null);

  const pendingTriages = brand.tokens.triage_findings.filter((t) => t.decision === "pending");

  const handleSave = async () => {
    setSaving(true);
    try {
      const selVoice = VOICE_CHOICES.find((v) => v.id === voiceId);
      const updated = await updateIdentityApi(brand.id, {
        name,
        logo_url: logoUrlInput.trim() || null,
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
          voice_name: selVoice?.name || voiceName || brand.tokens.motion_sonic.voice_name,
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
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => manageRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-zinc-200 font-semibold text-xs cursor-pointer transition"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
            <span>Recreate / Delete</span>
          </button>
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
            const safeHex = normalizeHex(c.hex, "#F5C518");
            const inkColor = contrastInkOn(safeHex);
            return (
              <label
                key={c.id}
                className="relative h-32 rounded-2xl p-3 flex flex-col justify-between border border-white/[0.1] cursor-pointer transition hover:scale-[1.02]"
                style={{ backgroundColor: safeHex }}
              >
                <input
                  type="color"
                  value={safeHex}
                  onChange={(e) => {
                    const next = [...colors];
                    next[i] = { ...c, hex: e.target.value.toUpperCase() };
                    setColors(next);
                  }}
                  className="sr-only"
                />
                <span
                  className="text-[9px] font-mono uppercase opacity-75"
                  style={{ color: inkColor }}
                >
                  {c.role}
                </span>
                <div>
                  <div
                    className="text-xs font-bold truncate"
                    style={{ color: inkColor }}
                  >
                    {c.name}
                  </div>
                  <div
                    className="text-[10px] font-mono opacity-80"
                    style={{ color: inkColor }}
                  >
                    {safeHex}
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
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-black/35 border border-white/[0.07] p-3">
            <div className="flex items-center gap-3 min-w-0">
              <BrandLogo
                key={`${brand.id}-${logoUrlInput || "none"}`}
                name={name || brand.name}
                logoUrl={logoUrlInput || brand.tokens.logo_url}
                logoSvg={brand.tokens.logo_svg}
                domainUrl={brand.domain_url}
                accentHex={colors.find((c) => c.role === "accent")?.hex}
                size="lg"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white">Brand Logo</div>
                <input
                  value={logoUrlInput}
                  onChange={(e) => setLogoUrlInput(e.target.value)}
                  placeholder="Logo image URL (or pull from website)"
                  className="mt-1 w-full sm:w-64 rounded-lg bg-black/50 border border-white/[0.08] px-2.5 py-1 text-[11px] font-mono text-zinc-300"
                />
              </div>
            </div>
            {brand.domain_url && (
              <button
                type="button"
                disabled={pullingLogo}
                onClick={async () => {
                  setPullingLogo(true);
                  try {
                    const updated = await refreshBrandLogoApi(brand.id);
                    setLogoUrlInput(updated.tokens.logo_url || "");
                    onUpdated(updated);
                  } finally {
                    setPullingLogo(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-semibold text-zinc-200 transition cursor-pointer shrink-0 disabled:opacity-50"
              >
                {pullingLogo ? (
                  <Loader2 className="w-3 h-3 animate-spin text-amber-400" />
                ) : (
                  <RefreshCw className="w-3 h-3 text-amber-400" />
                )}
                <span>Pull Logo</span>
              </button>
            )}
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
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.2em] text-zinc-500">
              <Volume2 className="w-3.5 h-3.5 text-amber-400" /> Sonic &amp; VectorReel DNA
            </span>
            <button
              type="button"
              onClick={() => setVoiceLabOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400/12 hover:bg-amber-400/20 border border-amber-400/35 text-[11px] font-semibold text-amber-300 transition cursor-pointer"
            >
              <Mic className="w-3 h-3" />
              <span>Test &amp; Clone Voices</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <select
              value={voiceId}
              onChange={(e) => {
                setVoiceId(e.target.value);
                const hit = VOICE_CHOICES.find((v) => v.id === e.target.value);
                if (hit) {
                  setVoiceName(hit.name);
                  setVoiceMood(hit.mood);
                }
              }}
              className="rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2.5 text-white"
            >
              {!VOICE_CHOICES.some((v) => v.id === voiceId) && (
                <option value={voiceId} className="bg-zinc-900">
                  {voiceName || "Custom Cloned Voice"}
                </option>
              )}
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

      {/* Brand Identity Lifecycle: Recreate & Delete */}
      <div
        ref={manageRef}
        className="rounded-3xl bg-[#0E1118] border border-white/[0.08] p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-zinc-500">
              Brand Lifecycle
            </span>
            <h3 className="text-sm font-bold text-white mt-0.5">
              Recreate or Delete Brand Identity
            </h3>
          </div>
          {lifecycleMsg && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-xs text-emerald-300">
              <Check className="w-3.5 h-3.5" /> {lifecycleMsg}
            </span>
          )}
          {lifecycleErr && (
            <span className="px-3 py-1 rounded-full bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">
              {lifecycleErr}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Recreate Identity / Full Rebuild */}
          <div className="lg:col-span-8 rounded-2xl bg-black/30 border border-white/[0.07] p-4 flex flex-col justify-between gap-3">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Recreate Brand Identity</span>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Generate a fresh visual palette, typography, tagline, and voice DNA — or run a full
                in-place rebuild of the entire Brand Center (wiki, strategy &amp; schedule).
              </p>
              <input
                type="text"
                value={recreatePrompt}
                onChange={(e) => setRecreatePrompt(e.target.value)}
                disabled={recreatingScope !== null}
                placeholder="Optional direction: e.g. 'Warmer Swiss editorial palette, sharper wit, high-contrast amber accent'"
                className="w-full rounded-xl bg-black/50 border border-white/[0.1] focus:border-amber-400/60 focus:outline-none px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={recreatingScope !== null || deleting}
                onClick={async () => {
                  setRecreatingScope("identity");
                  setLifecycleErr(null);
                  setLifecycleMsg(null);
                  try {
                    const updated = await recreateBrandApi(brand.id, {
                      scope: "identity",
                      instruction: recreatePrompt,
                    });
                    onUpdated(updated);
                    setRecreatePrompt("");
                    setLifecycleMsg("Brand identity recreated!");
                  } catch (err) {
                    setLifecycleErr(
                      err instanceof Error ? err.message : "Could not recreate identity"
                    );
                  } finally {
                    setRecreatingScope(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs transition cursor-pointer disabled:opacity-50"
              >
                {recreatingScope === "identity" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>
                  {recreatingScope === "identity"
                    ? "Recreating Identity..."
                    : "Recreate Identity"}
                </span>
              </button>

              <button
                type="button"
                disabled={recreatingScope !== null || deleting}
                onClick={async () => {
                  setRecreatingScope("full");
                  setLifecycleErr(null);
                  setLifecycleMsg(null);
                  try {
                    const updated = await recreateBrandApi(brand.id, {
                      scope: "full",
                      instruction: recreatePrompt,
                    });
                    onUpdated(updated);
                    setRecreatePrompt("");
                    setLifecycleMsg("Full Brand Center rebuild started!");
                  } catch (err) {
                    setLifecycleErr(
                      err instanceof Error ? err.message : "Could not start full rebuild"
                    );
                  } finally {
                    setRecreatingScope(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-zinc-200 font-semibold text-xs transition cursor-pointer disabled:opacity-50"
              >
                {recreatingScope === "full" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>
                  {recreatingScope === "full"
                    ? "Starting Full Rebuild..."
                    : "Full Brand Rebuild"}
                </span>
              </button>
            </div>
          </div>

          {/* Delete Brand Identity Danger Zone */}
          <div className="lg:col-span-4 rounded-2xl bg-rose-500/[0.05] border border-rose-500/25 p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-rose-200">
                <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                <span>Delete Brand Identity</span>
              </div>
              <p className="text-xs text-rose-200/70 leading-relaxed">
                Permanently remove <strong className="text-white">{brand.name}</strong>, its
                identity tokens, wiki pages, and content schedule from Brand Center.
              </p>
            </div>

            {!confirmDelete ? (
              <button
                type="button"
                disabled={deleting || recreatingScope !== null}
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 font-bold text-xs transition cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Brand</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={async () => {
                    setDeleting(true);
                    setLifecycleErr(null);
                    try {
                      await deleteBrandApi(brand.id);
                      onDeleted?.(brand.id);
                    } catch (err) {
                      setLifecycleErr(
                        err instanceof Error ? err.message : "Could not delete brand"
                      );
                      setDeleting(false);
                      setConfirmDelete(false);
                    }
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs transition cursor-pointer disabled:opacity-50"
                >
                  {deleting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>{deleting ? "Deleting..." : "Confirm Delete"}</span>
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmDelete(false)}
                  className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      {/* Voice Lab & Instant Clone Popup Modal */}
      <VoiceLabModal
        open={voiceLabOpen}
        brandName={name || brand.name}
        sampleLine={tagline || brand.tokens.voice.sample_headline || brand.tokens.tagline}
        currentVoiceId={voiceId}
        currentMood={voiceMood}
        onClose={() => setVoiceLabOpen(false)}
        onSelectVoice={async (sel) => {
          setVoiceId(sel.id);
          setVoiceName(sel.name);
          const nextMood = sel.mood || voiceMood;
          setVoiceMood(nextMood);
          try {
            const updated = await updateIdentityApi(brand.id, {
              motion_sonic: {
                ...brand.tokens.motion_sonic,
                voice_id: sel.id,
                voice_name: sel.name,
                voice_mood: nextMood,
                vectorreel_theme: vrTheme,
              },
            });
            onUpdated(updated);
          } catch {
            // User can still click Save
          }
        }}
      />
    </div>
  );
}
