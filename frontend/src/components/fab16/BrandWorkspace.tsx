"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Calendar,
  Cpu,
  Film,
  LayoutGrid,
  Loader2,
  Network,
  Palette,
  Radar,
  Send,
} from "lucide-react";
import {
  BrandBrain,
  FAB16_API_BASE,
  KnowledgeGraphPayload,
  SectionStatus,
  fetchBrandGraph,
} from "../../lib/fab16Api";
import { ZernioAccount, fetchCarouselsApi, fetchZernioStatus } from "../../lib/api";
import { computeBrandTheme, normalizeHex, rgba } from "../../lib/brandTheme";
import PublishSocialModal from "../PublishSocialModal";
import PublishInboxBell from "../PublishInboxBell";
import AuthHeaderControls from "./AuthHeaderControls";
import BrandLogo from "./BrandLogo";
import IdentitySection from "./IdentitySection";
import WikiSection from "./WikiSection";
import StrategyScheduleSection from "./StrategyScheduleSection";
import GeneratedContentSection from "./GeneratedContentSection";
import KnowledgeGraphSection from "./KnowledgeGraphSection";
import CompetitorsSection from "./CompetitorsSection";
import AnalyticsSection from "./AnalyticsSection";
import ConnectJudgeSection from "./ConnectJudgeSection";

type WorkspaceTab =
  | "schedule"
  | "generated"
  | "graph"
  | "identity"
  | "wiki"
  | "competitors"
  | "analytics"
  | "connect";

interface BrandWorkspaceProps {
  initialBrand: BrandBrain;
  initialGraph: KnowledgeGraphPayload | null;
  allBrands: BrandBrain[];
}

function StatusDot({ status }: { status: SectionStatus }) {
  if (status === "ready") {
    return null;
  }
  if (status === "generating") {
    return <Loader2 className="w-2.5 h-2.5 animate-spin keep-semantic-amber text-amber-400" />;
  }
  const color =
    status === "needs_review"
      ? "keep-semantic-amber bg-amber-400"
      : status === "error"
      ? "bg-rose-400"
      : "bg-zinc-600";
  return <span className={`w-1.5 h-1.5 rounded-full ${color}`} />;
}

export default function BrandWorkspace({
  initialBrand,
  initialGraph,
  allBrands,
}: BrandWorkspaceProps) {
  const router = useRouter();
  const [brand, setBrand] = useState<BrandBrain>(initialBrand);
  const [graph, setGraph] = useState<KnowledgeGraphPayload | null>(initialGraph);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("schedule");
  const [selectedWikiId, setSelectedWikiId] = useState<string>(
    initialBrand.wiki_pages[0]?.id || "wiki:essence"
  );
  const [activeGraphTag, setActiveGraphTag] = useState<string | null>(null);
  const [focusedScheduleId, setFocusedScheduleId] = useState<string | null>(null);
  const [focusedCarouselId, setFocusedCarouselId] = useState<string | null>(null);
  const [newCarouselPlatform, setNewCarouselPlatform] = useState<"instagram" | "linkedin" | null>(null);
  const [standaloneCarouselCount, setStandaloneCarouselCount] = useState<number>(0);
  const [zernioAccounts, setZernioAccounts] = useState<ZernioAccount[]>([]);
  const [socialsOpen, setSocialsOpen] = useState(false);

  useEffect(() => {
    fetchZernioStatus()
      .then((st) => setZernioAccounts(st.accounts || []))
      .catch(() => {});
    fetchCarouselsApi(brand.id, 40)
      .then((list) => {
        const linked = new Set(
          brand.schedule.map((s) => s.draft?.carousel_id).filter(Boolean)
        );
        setStandaloneCarouselCount(list.filter((c) => !linked.has(c.id)).length);
      })
      .catch(() => {});
  }, [brand.id, brand.schedule]);

  const refreshGraph = useCallback(async (brandId: string) => {
    try {
      setGraph(await fetchBrandGraph(brandId));
    } catch {
      // ignore
    }
  }, []);

  const handleBrandUpdated = useCallback(
    (next: BrandBrain) => {
      setBrand(next);
      refreshGraph(next.id);
    },
    [refreshGraph]
  );

  useEffect(() => {
    const es = new EventSource(
      `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brand.id)}/events`
    );
    es.onmessage = (evt) => {
      try {
        const updated: BrandBrain = JSON.parse(evt.data);
        setBrand(updated);
        refreshGraph(updated.id);
      } catch {
        // ignore keepalive
      }
    };
    return () => es.close();
  }, [brand.id, refreshGraph]);

  const theme = useMemo(() => computeBrandTheme(brand), [brand]);
  const generatedCount = brand.schedule.filter(
    (s) => s.draft && s.status !== "generating"
  ).length;
  const pendingPatches = brand.pending_patches.filter((p) => p.status === "pending").length;
  const pendingTriage = brand.tokens.triage_findings.filter(
    (t) => t.decision === "pending"
  ).length;

  const hasDeepCompetitors =
    brand.competitors.length > 0 &&
    brand.competitors.some((c) => (c.popular_posts?.length || 0) > 0);

  const tabs: {
    id: WorkspaceTab;
    label: string;
    icon: React.ReactNode;
    status: SectionStatus;
    count?: number | string;
  }[] = [
    {
      id: "schedule",
      label: "Schedule",
      icon: <Calendar className="w-3.5 h-3.5" />,
      status: brand.sections.schedule.status,
      count: brand.schedule.length,
    },
    {
      id: "generated",
      label: "Generated",
      icon: <LayoutGrid className="w-3.5 h-3.5" />,
      status: "ready",
      count: generatedCount + standaloneCarouselCount,
    },
    {
      id: "graph",
      label: "Graph",
      icon: <Network className="w-3.5 h-3.5" />,
      status: brand.sections.graph.status,
      count: graph?.nodes.length,
    },
    {
      id: "identity",
      label: "Identity",
      icon: <Palette className="w-3.5 h-3.5" />,
      status: pendingTriage > 0 ? "needs_review" : brand.sections.identity.status,
    },
    {
      id: "wiki",
      label: "Wiki",
      icon: <BookOpen className="w-3.5 h-3.5" />,
      status: pendingPatches > 0 ? "needs_review" : brand.sections.wiki.status,
      count: brand.wiki_pages.length,
    },
    {
      id: "competitors",
      label: "Competitors",
      icon: <Radar className="w-3.5 h-3.5" />,
      status: hasDeepCompetitors ? "ready" : "needs_review",
      count: brand.competitors.length,
    },
    {
      id: "analytics",
      label: "Analytics",
      icon: <BarChart3 className="w-3.5 h-3.5" />,
      status: "ready",
    },
    {
      id: "connect",
      label: "MCP & Judge",
      icon: <Cpu className="w-3.5 h-3.5" />,
      status: "ready",
    },
  ];

  return (
    <div className="min-h-screen bg-[#080A0E] text-zinc-100">
      {/* Clean Minimal Top Header: ONLY the top bar carries the brand's logo & signature color coding */}
      <header
        className="sticky top-0 z-30 backdrop-blur-xl border-b"
        style={{
          backgroundColor: "rgba(9, 11, 16, 0.92)",
          backgroundImage: `radial-gradient(ellipse 60% 130% at 14% 0%, ${rgba(theme.accent, 0.2)}, transparent 72%)`,
          borderColor: rgba(theme.accentText, 0.22),
        }}
      >
        {/* Crisp 2px Brand Signature Color Strip */}
        <div className="h-[2.5px] w-full flex overflow-hidden">
          {(theme.swatches.length > 0
            ? theme.swatches.slice(0, 6)
            : [{ id: "acc", hex: theme.accent, name: "Accent", role: "accent" as const }]
          ).map((sw) => (
            <div
              key={sw.id}
              className="h-full flex-1"
              style={{ backgroundColor: sw.hex }}
              title={`${sw.name} (${sw.hex})`}
            />
          ))}
        </div>

        <div className="max-w-7xl mx-auto px-5 h-15 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] text-xs font-mono text-zinc-300 transition shrink-0 border border-white/[0.08]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="font-bold text-white">FAB16</span>
            </Link>

            <span className="text-zinc-700">/</span>

            <div className="flex items-center gap-2.5 min-w-0">
              <BrandLogo
                key={`${brand.id}-${brand.tokens.logo_url || "none"}`}
                name={brand.name}
                logoUrl={brand.tokens.logo_url}
                logoSvg={brand.tokens.logo_svg}
                domainUrl={brand.domain_url}
                accentHex={theme.accent}
                size="md"
              />
              <h1 className="text-sm font-bold text-white truncate">{brand.name}</h1>

              {/* Subtle Clickable Brand Palette Swatches (click jumps to Identity) */}
              <button
                type="button"
                onClick={() => setActiveTab("identity")}
                className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/[0.04] border border-white/[0.08] hover:border-white/20 transition cursor-pointer ml-0.5"
                title="Brand color DNA — click to customize in Identity"
              >
                {theme.swatches.slice(0, 5).map((sw) => (
                  <span
                    key={sw.id}
                    className="w-2 h-2 rounded-full ring-1 ring-white/15"
                    style={{ backgroundColor: sw.hex }}
                    title={`${sw.name} · ${sw.hex}`}
                  />
                ))}
              </button>
            </div>

            <div className="hidden xl:flex items-center gap-1 ml-2">
              {allBrands.slice(0, 4).map((b) => {
                const bAccent = normalizeHex(
                  b.tokens.colors.find((c) => c.role === "accent")?.hex,
                  "#F5C518"
                );
                const isCurrent = b.id === brand.id;
                return (
                  <Link
                    key={b.id}
                    href={`/brand/${b.id}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] transition border"
                    style={
                      isCurrent
                        ? {
                            backgroundColor: rgba(bAccent, 0.16),
                            borderColor: rgba(theme.accentText, 0.42),
                            color: "#FFFFFF",
                            fontWeight: 600,
                          }
                        : {
                            backgroundColor: "transparent",
                            borderColor: "transparent",
                            color: "#A1A1AA",
                          }
                    }
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: bAccent }}
                    />
                    <span>{b.name}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PublishInboxBell />

            <button
              type="button"
              onClick={() => setSocialsOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-emerald-400/10 hover:bg-emerald-400/20 border border-emerald-400/30 text-xs font-semibold text-emerald-300 transition cursor-pointer"
              title={
                zernioAccounts.length > 0
                  ? `Zernio connected: ${zernioAccounts.map((a) => a.platform).join(", ")}`
                  : "Manage connected Zernio social accounts & queue"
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

            <div className="inline-flex items-center rounded-xl bg-black/45 border border-white/[0.09] p-0.5 text-xs">
              <span
                className="px-2.5 py-1 rounded-lg font-bold"
                style={{
                  backgroundColor: theme.accent,
                  color: theme.accentInk,
                }}
              >
                Brand Center
              </span>
              <Link
                href={`/vectorreel?brand=${encodeURIComponent(brand.id)}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-zinc-300 hover:text-white transition font-medium"
                title={`Open VectorReel Studio pre-loaded with ${brand.name} DNA`}
              >
                <Film className="w-3 h-3 text-amber-400" />
                <span>VectorReel</span>
                <ArrowUpRight className="w-3 h-3 text-zinc-500" />
              </Link>
            </div>

            <AuthHeaderControls />
          </div>
        </div>

        {/* Minimal Brand-Accented Section Tabs */}
        <div className="max-w-7xl mx-auto px-5 pb-2.5 flex items-center gap-1.5 overflow-x-auto">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id === "generated") {
                    setFocusedCarouselId(null);
                    setNewCarouselPlatform(null);
                  }
                }}
                className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer ${
                  active
                    ? "font-bold"
                    : "text-zinc-400 hover:text-white hover:bg-white/[0.06]"
                }`}
                style={
                  active
                    ? {
                        backgroundColor: theme.accent,
                        color: theme.accentInk,
                        boxShadow: `0 0 18px ${rgba(theme.accent, 0.35)}`,
                      }
                    : undefined
                }
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className="text-[10px] font-mono"
                    style={
                      active
                        ? { color: theme.accentInk, opacity: 0.72 }
                        : { color: "#71717A" }
                    }
                  >
                    {tab.count}
                  </span>
                )}
                <StatusDot status={tab.status} />
              </button>
            );
          })}
        </div>
      </header>

      {/* Live Build Bar (only when compiling) */}
      {brand.status === "building" && (
        <div className="max-w-7xl mx-auto px-5 pt-4">
          <div className="rounded-xl bg-amber-400/10 border border-amber-400/25 px-4 py-2.5 flex items-center justify-between gap-4 text-xs text-amber-200">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
              {brand.progress_message}
            </span>
            <span className="font-mono">{brand.progress_pct}%</span>
          </div>
        </div>
      )}

      {/* Focused Section Viewport */}
      <main className="max-w-7xl mx-auto px-5 py-6 pb-20">
        {activeTab === "schedule" && (
          <StrategyScheduleSection
            brand={brand}
            focusedScheduleId={focusedScheduleId}
            onUpdated={handleBrandUpdated}
            onJumpToWiki={(wid) => {
              setSelectedWikiId(wid);
              setActiveTab("wiki");
            }}
            onJumpToGraphTag={(tag) => {
              setActiveGraphTag(tag);
              setActiveTab("graph");
            }}
            onJumpToGenerated={() => {
              setFocusedCarouselId(null);
              setNewCarouselPlatform(null);
              setActiveTab("generated");
            }}
            onOpenCarousel={(cid) => {
              setFocusedCarouselId(cid);
              setNewCarouselPlatform(null);
              setActiveTab("generated");
            }}
          />
        )}

        {activeTab === "generated" && (
          <GeneratedContentSection
            brand={brand}
            onUpdated={handleBrandUpdated}
            onJumpToSchedule={() => setActiveTab("schedule")}
            activeCarouselId={focusedCarouselId}
            initialNewCarouselPlatform={newCarouselPlatform}
            onSelectCarousel={(cid) => {
              setFocusedCarouselId(cid);
              if (cid) setNewCarouselPlatform(null);
            }}
            onClearNewCarouselPlatform={() => setNewCarouselPlatform(null)}
            onStandaloneCarouselCountChange={setStandaloneCarouselCount}
          />
        )}

        {activeTab === "graph" && (
          <KnowledgeGraphSection
            brand={brand}
            graph={graph}
            activeTag={activeGraphTag}
            onSelectTag={setActiveGraphTag}
            onUpdated={handleBrandUpdated}
            onJumpToWiki={(wid) => {
              setSelectedWikiId(wid);
              setActiveTab("wiki");
            }}
            onJumpToSchedule={(sid) => {
              setFocusedScheduleId(sid);
              setActiveTab("schedule");
            }}
            onJumpToCompetitors={() => setActiveTab("competitors")}
          />
        )}

        {activeTab === "identity" && (
          <IdentitySection
            key={`${brand.id}-${brand.updated_at}`}
            brand={brand}
            onUpdated={handleBrandUpdated}
            onDeleted={() => {
              router.push("/");
              router.refresh();
            }}
            onJumpToWiki={(wid) => {
              setSelectedWikiId(wid);
              setActiveTab("wiki");
            }}
          />
        )}

        {activeTab === "wiki" && (
          <WikiSection
            brand={brand}
            graph={graph}
            selectedWikiId={selectedWikiId}
            onSelectWikiId={setSelectedWikiId}
            onUpdated={handleBrandUpdated}
            onJumpToSchedule={(sid) => {
              setFocusedScheduleId(sid);
              setActiveTab("schedule");
            }}
            onJumpToGraphTag={(tag) => {
              setActiveGraphTag(tag);
              setActiveTab("graph");
            }}
          />
        )}

        {activeTab === "competitors" && (
          <CompetitorsSection
            brand={brand}
            onUpdated={handleBrandUpdated}
            onJumpToWiki={(wid) => {
              setSelectedWikiId(wid);
              setActiveTab("wiki");
            }}
            onJumpToCarousels={() => {
              setFocusedCarouselId(null);
              setNewCarouselPlatform("instagram");
              setActiveTab("generated");
            }}
          />
        )}

        {activeTab === "analytics" && (
          <AnalyticsSection
            brand={brand}
            onUpdated={handleBrandUpdated}
            onJumpToWiki={(wid) => {
              setSelectedWikiId(wid);
              setActiveTab("wiki");
            }}
          />
        )}

        {activeTab === "connect" && (
          <ConnectJudgeSection
            brand={brand}
            onUpdated={handleBrandUpdated}
            onJumpToWiki={(wid) => {
              setSelectedWikiId(wid);
              setActiveTab("wiki");
            }}
          />
        )}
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
