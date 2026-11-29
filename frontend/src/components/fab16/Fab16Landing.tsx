"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  ExternalLink,
  Film,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  BrandBrain,
  CompetitorAnalysisResponse,
  analyzeCompetitorsApi,
  deleteBrandApi,
  recreateBrandApi,
} from "../../lib/fab16Api";
import { computeBrandTheme, contrastInkOn, normalizeHex, relativeLuminance, rgba } from "../../lib/brandTheme";
import { ZernioAccount, fetchZernioStatus } from "../../lib/api";
import PublishSocialModal from "../PublishSocialModal";
import PublishInboxBell from "../PublishInboxBell";
import AuthHeaderControls from "./AuthHeaderControls";
import BrandLogo from "./BrandLogo";

interface Fab16LandingProps {
  initialBrands: BrandBrain[];
}

const STARTERS = [
  "Local-first CAD for indie robotics engineers",
  "Berlin craft cycling apparel & merino studio",
  "https://linear.app",
];

function StatusDot({ status }: { status: string }) {
  const cls =
    status === "generating"
      ? "bg-amber-400 animate-pulse"
      : status === "needs_review"
      ? "bg-amber-400"
      : status === "ready"
      ? "bg-emerald-400"
      : "bg-zinc-600";
  return <span className={`w-1.5 h-1.5 rounded-full ${cls}`} />;
}

export default function Fab16Landing({ initialBrands }: Fab16LandingProps) {
  const router = useRouter();
  const [brands, setBrands] = useState<BrandBrain[]>(initialBrands);
  const [composerInput, setComposerInput] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingBrandId, setDeletingBrandId] = useState<string | null>(null);
  const [recreatingBrandId, setRecreatingBrandId] = useState<string | null>(null);
  const [workspaceNotice, setWorkspaceNotice] = useState<string | null>(null);

  const showcaseBrands = useMemo(() => {
    const demos = brands.filter((b) => b.is_demo);
    return demos.length > 0 ? demos.slice(0, 3) : brands.slice(0, 3);
  }, [brands]);

  const [activeBrandId, setActiveBrandId] = useState(
    showcaseBrands[0]?.id || brands[0]?.id || ""
  );

  // Live Tavily Competitor Analysis right on the Landing Page
  const [compQuery, setCompQuery] = useState("");
  const [compLoading, setCompLoading] = useState(false);
  const [liveComp, setLiveComp] = useState<CompetitorAnalysisResponse | null>(null);
  const [compErr, setCompErr] = useState<string | null>(null);
  const [zernioAccounts, setZernioAccounts] = useState<ZernioAccount[]>([]);
  const [socialsOpen, setSocialsOpen] = useState(false);

  useEffect(() => {
    fetchZernioStatus()
      .then((st) => setZernioAccounts(st.accounts || []))
      .catch(() => {});
  }, []);

  const activeBrand = useMemo(
    () =>
      showcaseBrands.find((b) => b.id === activeBrandId) ||
      brands.find((b) => b.id === activeBrandId) ||
      brands[0] ||
      null,
    [showcaseBrands, brands, activeBrandId]
  );

  const displayedCompetitors = useMemo(() => {
    if (liveComp) return liveComp.competitors;
    return activeBrand?.competitors || [];
  }, [liveComp, activeBrand]);

  const handleStartBrand = (e?: React.FormEvent, override?: string) => {
    if (e) e.preventDefault();
    const txt = (override ?? composerInput).trim();
    router.push(txt ? `/new?q=${encodeURIComponent(txt)}` : "/new");
  };

  const handleRunCompetitorScan = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = compQuery.trim();
    if (!q) return;
    setCompLoading(true);
    setCompErr(null);
    try {
      const res = await analyzeCompetitorsApi({ query: q });
      setLiveComp(res);
    } catch (err) {
      setCompErr(err instanceof Error ? err.message : "Scan failed");
    } finally {
      setCompLoading(false);
    }
  };

  const plate = useMemo(() => {
    const cols = activeBrand?.tokens.colors || [];
    const pick = (r: string, fb: string) =>
      normalizeHex(cols.find((c) => c.role === r)?.hex, fb);
    return {
      canvas: pick("canvas", "#0B0D12"),
      ink: pick("ink", "#F4F5F7"),
      muted: pick("muted", "#8A90A0"),
      accent: pick("accent", "#F5C518"),
    };
  }, [activeBrand]);

  const isLight = relativeLuminance(plate.canvas) > 0.45;

  return (
    <div className="min-h-screen bg-[#080A0E] text-zinc-100">
      {/* Subtle architectural crosshair grid */}
      <div
        className="pointer-events-none fixed inset-0 opacity-[0.14]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)",
          backgroundSize: "72px 72px",
        }}
      />

      {/* Minimal Header (Nano Banana inspired) */}
      <header className="sticky top-0 z-30 h-16 bg-[#080A0E]/85 backdrop-blur-xl border-b border-white/[0.06]">
        <div className="max-w-6xl mx-auto h-full px-6 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="text-[17px] font-bold tracking-tight text-white">
              FAB16
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          </Link>

          <nav className="hidden md:flex items-center gap-8 text-[13px] text-zinc-400">
            <a href="#engine" className="hover:text-white transition">
              Intelligence
            </a>
            <a href="#workspaces" className="hover:text-white transition">
              Brands
            </a>
            <Link href="/analytics" className="hover:text-white transition">
              Analytics
            </Link>
            <Link href="/new" className="hover:text-white transition">
              New Brand
            </Link>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PublishInboxBell />

            <button
              type="button"
              onClick={() => setSocialsOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-emerald-400/10 hover:bg-emerald-400/20 border border-emerald-400/30 text-xs font-semibold text-emerald-300 transition cursor-pointer"
              title="Connected Zernio social accounts & publish queue"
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

            <div className="inline-flex items-center rounded-xl bg-black/50 border border-white/[0.09] p-0.5 text-xs">
              <span className="px-2.5 py-1.5 rounded-lg bg-white text-zinc-950 font-bold">
                Brand Center
              </span>
              <Link
                href={
                  activeBrand
                    ? `/vectorreel?brand=${encodeURIComponent(activeBrand.id)}`
                    : "/vectorreel"
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-zinc-300 hover:text-white transition font-medium"
              >
                <Film className="w-3.5 h-3.5 text-amber-400" />
                <span>VectorReel</span>
                <ArrowUpRight className="w-3 h-3 text-zinc-500" />
              </Link>
            </div>

            <AuthHeaderControls />
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-6 pt-20 sm:pt-24 pb-28 space-y-20">
        {/* 1. Spacious Hero — Zero Bloat */}
        <section className="max-w-2xl mx-auto text-center space-y-8">
          <h1 className="text-[44px] sm:text-[64px] font-bold tracking-[-0.04em] leading-[1.02] text-white">
            The engine for AI brands.
          </h1>

          <form
            onSubmit={(e) => handleStartBrand(e)}
            className="rounded-2xl bg-[#0F1218] border border-white/[0.11] p-2 flex items-center gap-2 shadow-[0_24px_70px_rgba(0,0,0,0.6)]"
          >
            <input
              type="text"
              value={composerInput}
              onChange={(e) => setComposerInput(e.target.value)}
              placeholder="Enter a brand idea or website URL..."
              className="flex-1 bg-transparent px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
            />
            <button
              type="submit"
              className="h-11 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs sm:text-sm inline-flex items-center gap-2 transition cursor-pointer shrink-0"
            >
              <span>Build</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {STARTERS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => handleStartBrand(undefined, s)}
                className="px-3 py-1.5 rounded-full bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-xs text-zinc-400 hover:text-white transition cursor-pointer"
              >
                {s}
              </button>
            ))}
          </div>
        </section>

        {/* 2. Twin Architectural Panels: ACTIVE BRAND PLATE + COMPETITOR INTELLIGENCE */}
        <section id="engine" className="scroll-mt-24 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Panel: Active Brand Plate (Tall Vertical Swatches + Minimal Specimen) */}
          {activeBrand && (
            <div className="lg:col-span-5 rounded-3xl bg-[#0D1016] border border-white/[0.08] p-6 flex flex-col justify-between gap-6">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-zinc-500">
                  Active Brand Plate
                </span>
                <div className="flex items-center gap-1">
                  {showcaseBrands.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        setActiveBrandId(b.id);
                        setLiveComp(null);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                        activeBrand.id === b.id && !liveComp
                          ? "bg-white text-zinc-950 font-semibold"
                          : "text-zinc-400 hover:text-white hover:bg-white/[0.05]"
                      }`}
                    >
                      {b.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tall Tactile Vertical Swatch Columns (direct from Nano Banana design!) */}
              <div className="grid grid-cols-5 gap-2 h-44">
                {activeBrand.tokens.colors.slice(0, 5).map((c) => {
                  const safeHex = normalizeHex(c.hex, "#F5C518");
                  const inkColor = contrastInkOn(safeHex);
                  return (
                    <div
                      key={c.id}
                      className="rounded-xl p-2.5 flex flex-col justify-end border border-white/[0.08]"
                      style={{ backgroundColor: safeHex }}
                      title={`${c.name} (${c.role}) · ${safeHex}`}
                    >
                      <span
                        className="text-[9px] font-mono font-semibold tracking-wider uppercase truncate"
                        style={{ color: inkColor }}
                      >
                        {safeHex}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Crisp Specimen Card */}
              <div
                className="rounded-2xl p-5 border border-white/[0.08] flex flex-col justify-between gap-3"
                style={{ backgroundColor: plate.canvas, color: plate.ink }}
              >
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span
                    className="px-2 py-0.5 rounded font-bold uppercase"
                    style={{
                      backgroundColor: plate.accent,
                      color: isLight ? "#FFFFFF" : "#090A0D",
                    }}
                  >
                    {activeBrand.tokens.logo_mark_text || activeBrand.name}
                  </span>
                  <span style={{ color: plate.muted }}>
                    {activeBrand.tokens.motion_sonic.voice_name.split("·")[0]}
                  </span>
                </div>
                <p className="text-lg font-display font-bold leading-tight">
                  {activeBrand.tokens.tagline}
                </p>
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-[11px] text-zinc-500">
                  {activeBrand.wiki_pages.length} wiki · {activeBrand.schedule.length} scheduled
                </span>
                <Link
                  href={`/brand/${activeBrand.id}`}
                  className="inline-flex items-center gap-1.5 font-semibold text-amber-400 hover:text-amber-300"
                >
                  Open Workspace <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          )}

          {/* Right Panel: Live Tavily Competitor Intelligence */}
          <div className="lg:col-span-7 rounded-3xl bg-[#0D1016] border border-white/[0.08] p-6 flex flex-col justify-between gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-zinc-500">
                  Competitor Intelligence
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/[0.05] text-[10px] font-mono text-amber-300">
                  {liveComp ? liveComp.brand_name : activeBrand?.name} · Tavily
                </span>
              </div>

              <form
                onSubmit={handleRunCompetitorScan}
                className="flex items-center gap-1.5 rounded-xl bg-black/45 border border-white/[0.09] px-2.5 py-1.5"
              >
                <Search className="w-3.5 h-3.5 text-zinc-500" />
                <input
                  value={compQuery}
                  onChange={(e) => setCompQuery(e.target.value)}
                  placeholder="Scan any niche or URL..."
                  className="bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none w-44 sm:w-52"
                />
                <button
                  type="submit"
                  disabled={compLoading || !compQuery.trim()}
                  className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-[11px] font-bold cursor-pointer disabled:opacity-45"
                >
                  {compLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : "Scan"}
                </button>
              </form>
            </div>

            {compErr && <p className="text-xs text-rose-300">{compErr}</p>}

            {liveComp?.whitespace_summary && (
              <div className="rounded-xl bg-amber-400/[0.07] border border-amber-400/25 px-3.5 py-2.5 text-xs text-amber-100">
                <Sparkles className="w-3.5 h-3.5 text-amber-400 inline mr-1.5 -mt-0.5" />
                {liveComp.whitespace_summary}
              </div>
            )}

            {/* 3 Clean Side-by-Side Competitor Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
              {displayedCompetitors.slice(0, 3).map((comp) => (
                <div
                  key={comp.id}
                  className="rounded-2xl bg-[#11151E] border border-white/[0.07] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-white truncate">
                        {comp.name}
                      </span>
                      {comp.url && (
                        <a
                          href={comp.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-zinc-500 hover:text-white"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    <div className="space-y-2 text-[11px]">
                      <div>
                        <span className="font-mono text-[9px] uppercase text-zinc-500 block">
                          Winning Angle
                        </span>
                        <p className="text-zinc-200 line-clamp-2 mt-0.5">
                          {comp.best_content_angles[0] || comp.positioning}
                        </p>
                      </div>
                      <div>
                        <span className="font-mono text-[9px] uppercase text-rose-400/80 block">
                          Cliché
                        </span>
                        <p className="text-zinc-400 line-clamp-2 mt-0.5">
                          {comp.category_cliche}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-white/[0.06]">
                    <span className="font-mono text-[9px] uppercase text-emerald-400 block">
                      Our Counter-Move
                    </span>
                    <p className="text-[11px] text-emerald-100 line-clamp-2 mt-0.5">
                      {comp.our_counter_angle}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {liveComp && (
              <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                <span>Adapted from {liveComp.sources.length} live Tavily sources</span>
                <button
                  type="button"
                  onClick={() => handleStartBrand(undefined, liveComp.query)}
                  className="text-amber-400 hover:underline cursor-pointer"
                >
                  Build Brand from this Scan →
                </button>
              </div>
            )}
          </div>
        </section>

        {/* 3. Minimal Brand Workspaces Row */}
        <section id="workspaces" className="scroll-mt-24 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-bold text-white">Brand Workspaces</h2>
              {workspaceNotice && (
                <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[11px] font-mono text-emerald-300">
                  {workspaceNotice}
                </span>
              )}
            </div>
            <Link
              href="/new"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-xs font-medium text-zinc-200 transition"
            >
              <Plus className="w-3.5 h-3.5" /> New Brand
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {brands.map((b) => {
              const bt = computeBrandTheme(b);
              const genCount = b.schedule.filter((s) => s.draft).length;
              const isConfirming = confirmDeleteId === b.id;
              const isDeleting = deletingBrandId === b.id;
              const isRecreating = recreatingBrandId === b.id;

              return (
                <div
                  key={b.id}
                  onClick={() => router.push(`/brand/${b.id}`)}
                  className="group rounded-2xl bg-[#0D1016] hover:bg-[#11151E] border border-white/[0.08] hover:border-white/20 p-5 pt-5 flex flex-col justify-between gap-4 transition cursor-pointer relative overflow-hidden"
                >
                  <div
                    className="absolute inset-x-0 top-0 h-[2.5px]"
                    style={{ backgroundColor: bt.accent }}
                  />
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <BrandLogo
                          name={b.name}
                          logoUrl={b.tokens.logo_url}
                          logoSvg={b.tokens.logo_svg}
                          domainUrl={b.domain_url}
                          accentHex={bt.accent}
                          size="sm"
                        />
                        <span className="text-sm font-bold text-white group-hover:text-amber-300 transition truncate">
                          {b.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0" title="Identity · Wiki · Strategy · Schedule">
                        <StatusDot status={b.sections.identity.status} />
                        <StatusDot status={b.sections.wiki.status} />
                        <StatusDot status={b.sections.strategy.status} />
                        <StatusDot status={b.sections.schedule.status} />
                      </div>
                    </div>

                    <div className="flex gap-1">
                      {bt.swatches.slice(0, 5).map((c) => (
                        <span
                          key={c.id}
                          className="h-1.5 flex-1 rounded-full"
                          style={{ backgroundColor: c.hex }}
                          title={`${c.name} (${c.hex})`}
                        />
                      ))}
                    </div>

                    <p className="text-xs text-zinc-300/80 truncate">
                      {b.tokens.tagline || b.category}
                    </p>
                  </div>

                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-500 pt-1 border-t border-white/[0.05]"
                  >
                    <span className="truncate">
                      {b.schedule.length} scheduled · {genCount} generated
                    </span>

                    {isConfirming ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={async () => {
                            setDeletingBrandId(b.id);
                            try {
                              await deleteBrandApi(b.id);
                              setBrands((prev) => {
                                const next = prev.filter((x) => x.id !== b.id);
                                if (activeBrandId === b.id && next[0]) {
                                  setActiveBrandId(next[0].id);
                                }
                                return next;
                              });
                              setConfirmDeleteId(null);
                              setWorkspaceNotice(`Deleted ${b.name}`);
                              window.setTimeout(() => setWorkspaceNotice(null), 3500);
                            } finally {
                              setDeletingBrandId(null);
                            }
                          }}
                          className="px-2 py-0.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-[10px] font-bold cursor-pointer"
                        >
                          {isDeleting ? "..." : "Delete"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-0.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-zinc-300 text-[10px] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isRecreating}
                          onClick={async () => {
                            setRecreatingBrandId(b.id);
                            try {
                              const updated = await recreateBrandApi(b.id, { scope: "identity" });
                              setBrands((prev) =>
                                prev.map((x) => (x.id === updated.id ? updated : x))
                              );
                              setWorkspaceNotice(`Recreated ${updated.name} identity`);
                              window.setTimeout(() => setWorkspaceNotice(null), 4000);
                            } finally {
                              setRecreatingBrandId(null);
                            }
                          }}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-amber-300 hover:bg-amber-400/10 transition cursor-pointer"
                          title={`Recreate ${b.name} brand identity`}
                          aria-label={`Recreate ${b.name}`}
                        >
                          {isRecreating ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(b.id)}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                          title={`Delete ${b.name}`}
                          aria-label={`Delete ${b.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <Link
                          href={`/brand/${b.id}`}
                          className="p-1.5 rounded-lg text-zinc-500 group-hover:text-amber-400 transition"
                          title={`Open ${b.name}`}
                        >
                          <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition" />
                        </Link>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {socialsOpen && (
        <PublishSocialModal
          initialTab="accounts"
          onClose={() => {
            setSocialsOpen(false);
            fetchZernioStatus()
              .then((st) => setZernioAccounts(st.accounts || []))
              .catch(() => {});
          }}
        />
      )}
    </div>
  );
}
