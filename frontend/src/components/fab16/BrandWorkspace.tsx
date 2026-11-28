"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Calendar,
  Cpu,
  Film,
  LayoutGrid,
  Loader2,
  Network,
  Palette,
  Send,
} from "lucide-react";
import {
  BrandBrain,
  FAB16_API_BASE,
  KnowledgeGraphPayload,
  SectionStatus,
  fetchBrandGraph,
} from "../../lib/fab16Api";
import { ZernioAccount, fetchZernioStatus } from "../../lib/api";
import PublishSocialModal from "../PublishSocialModal";
import IdentitySection from "./IdentitySection";
import WikiSection from "./WikiSection";
import StrategyScheduleSection from "./StrategyScheduleSection";
import GeneratedContentSection from "./GeneratedContentSection";
import KnowledgeGraphSection from "./KnowledgeGraphSection";
import ConnectJudgeSection from "./ConnectJudgeSection";

type WorkspaceTab = "schedule" | "generated" | "graph" | "identity" | "wiki" | "connect";

interface BrandWorkspaceProps {
  initialBrand: BrandBrain;
  initialGraph: KnowledgeGraphPayload | null;
  allBrands: BrandBrain[];
}

function StatusDot({ status }: { status: SectionStatus }) {
  if (status === "generating") {
    return <Loader2 className="w-2.5 h-2.5 animate-spin text-amber-400" />;
  }
  const color =
    status === "needs_review"
      ? "bg-amber-400"
      : status === "ready"
      ? "bg-emerald-400"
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
  const [brand, setBrand] = useState<BrandBrain>(initialBrand);
  const [graph, setGraph] = useState<KnowledgeGraphPayload | null>(initialGraph);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("schedule");
  const [selectedWikiId, setSelectedWikiId] = useState<string>(
    initialBrand.wiki_pages[0]?.id || "wiki:essence"
  );
  const [activeGraphTag, setActiveGraphTag] = useState<string | null>(null);
  const [focusedScheduleId, setFocusedScheduleId] = useState<string | null>(null);
  const [zernioAccounts, setZernioAccounts] = useState<ZernioAccount[]>([]);
  const [socialsOpen, setSocialsOpen] = useState(false);

  useEffect(() => {
    fetchZernioStatus()
      .then((st) => setZernioAccounts(st.accounts || []))
      .catch(() => {});
  }, []);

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

  const accentHex =
    brand.tokens.colors.find((c) => c.role === "accent")?.hex || "#F5C518";
  const generatedCount = brand.schedule.filter((s) => s.draft).length;
  const pendingPatches = brand.pending_patches.filter((p) => p.status === "pending").length;
  const pendingTriage = brand.tokens.triage_findings.filter(
    (t) => t.decision === "pending"
  ).length;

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
      count: generatedCount,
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
      id: "connect",
      label: "MCP & Judge",
      icon: <Cpu className="w-3.5 h-3.5" />,
      status: "ready",
    },
  ];

  return (
    <div className="min-h-screen bg-[#080A0E] text-zinc-100">
      {/* Clean Single-Row Minimal Header + Segmented Workspace Rail */}
      <header className="sticky top-0 z-30 bg-[#080A0E]/90 backdrop-blur-xl border-b border-white/[0.06]">
        <div className="max-w-7xl mx-auto px-5 h-15 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] text-xs font-mono text-zinc-300 transition shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="font-bold text-white">FAB16</span>
            </Link>

            <span className="text-zinc-700">/</span>

            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: accentHex }}
              />
              <h1 className="text-sm font-bold text-white truncate">{brand.name}</h1>
            </div>

            <div className="hidden xl:flex items-center gap-1 ml-3">
              {allBrands.slice(0, 4).map((b) => (
                <Link
                  key={b.id}
                  href={`/brand/${b.id}`}
                  className={`px-2 py-1 rounded-lg text-[11px] transition ${
                    b.id === brand.id
                      ? "bg-white/[0.1] text-white font-medium"
                      : "text-zinc-500 hover:text-zinc-200"
                  }`}
                >
                  {b.name}
                </Link>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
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
                  zernioAccounts.length > 0 ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
              <Send className="w-3 h-3" />
              <span className="hidden sm:inline">
                {zernioAccounts.length > 0
                  ? `Socials (${zernioAccounts.length})`
                  : "Socials"}
              </span>
            </button>

            <div className="inline-flex items-center rounded-xl bg-black/45 border border-white/[0.08] p-0.5 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-white text-zinc-950 font-bold">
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
          </div>
        </div>

        {/* Minimal Section Tabs with Live Creation / Review / Done Indicators */}
        <div className="max-w-7xl mx-auto px-5 pb-2.5 flex items-center gap-1.5 overflow-x-auto">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer ${
                  active
                    ? "bg-white text-zinc-950 font-semibold"
                    : "text-zinc-400 hover:text-white hover:bg-white/[0.05]"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`text-[10px] font-mono ${
                      active ? "text-zinc-600" : "text-zinc-500"
                    }`}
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
            onJumpToGenerated={() => setActiveTab("generated")}
          />
        )}

        {activeTab === "generated" && (
          <GeneratedContentSection
            brand={brand}
            onUpdated={handleBrandUpdated}
            onJumpToSchedule={() => setActiveTab("schedule")}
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
          />
        )}

        {activeTab === "identity" && (
          <IdentitySection
            key={`${brand.id}-${brand.updated_at}`}
            brand={brand}
            onUpdated={handleBrandUpdated}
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
