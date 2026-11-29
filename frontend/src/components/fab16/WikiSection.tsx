"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronRight,
  Edit3,
  History,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import {
  BrandBrain,
  KnowledgeGraphPayload,
  WikiLayer,
  instructWikiApi,
  lintWikiApi,
  resolvePatchApi,
  updateWikiPageApi,
} from "../../lib/fab16Api";

interface WikiSectionProps {
  brand: BrandBrain;
  graph: KnowledgeGraphPayload | null;
  selectedWikiId: string;
  onSelectWikiId: (id: string) => void;
  onUpdated: (b: BrandBrain) => void;
  onJumpToSchedule: (scheduleId: string) => void;
  onJumpToGraphTag: (tag: string) => void;
}

const LAYER_ORDER: { id: WikiLayer; label: string }[] = [
  { id: "identity", label: "IDENTITY" },
  { id: "strategy", label: "STRATEGY" },
  { id: "memory", label: "MEMORY" },
];

function formatTimeAgo(iso?: string | null): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "just now";
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function WikiSection({
  brand,
  graph,
  selectedWikiId,
  onSelectWikiId,
  onUpdated,
  onJumpToSchedule,
  onJumpToGraphTag,
}: WikiSectionProps) {
  const [viewMode, setViewMode] = useState<"read" | "edit" | "log">("read");
  const [searchQuery, setSearchQuery] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editTags, setEditTags] = useState("");
  const [saving, setSaving] = useState(false);

  const [instruction, setInstruction] = useState("");
  const [instructMode, setInstructMode] = useState<"apply" | "propose">("propose");
  const [instructing, setInstructing] = useState(false);
  const [linting, setLinting] = useState(false);
  const [patchBusyId, setPatchBusyId] = useState<string | null>(null);
  const [expandedPatchId, setExpandedPatchId] = useState<string | null>(null);
  const [showSources, setShowSources] = useState(false);

  const aiInputRef = useRef<HTMLInputElement | null>(null);

  const activePage = useMemo(
    () =>
      brand.wiki_pages.find((w) => w.id === selectedWikiId) ||
      brand.wiki_pages[0] ||
      null,
    [brand.wiki_pages, selectedWikiId]
  );

  const filteredPages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return brand.wiki_pages;
    return brand.wiki_pages.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [brand.wiki_pages, searchQuery]);

  const pendingPatches = useMemo(
    () => brand.pending_patches.filter((p) => p.status === "pending"),
    [brand.pending_patches]
  );

  const backlinks = useMemo(() => {
    if (!activePage || !graph) return [];
    return graph.backlinks[activePage.id] || [];
  }, [activePage, graph]);

  const connectedWikiPages = useMemo(() => {
    if (!activePage) return [];
    const ids = new Set<string>(activePage.links || []);
    for (const bl of backlinks) {
      if (bl.kind === "wiki" && bl.id !== activePage.id) ids.add(bl.id);
    }
    return brand.wiki_pages.filter((w) => ids.has(w.id) && w.id !== activePage.id);
  }, [activePage, backlinks, brand.wiki_pages]);

  const downstreamSchedules = useMemo(
    () => backlinks.filter((bl) => bl.kind === "schedule"),
    [backlinks]
  );

  const startEditing = () => {
    if (!activePage) return;
    setEditTitle(activePage.title);
    setEditSummary(activePage.summary);
    setEditContent(activePage.content_md);
    setEditTags(activePage.tags.join(", "));
    setViewMode("edit");
  };

  const handleSaveEdit = async () => {
    if (!activePage) return;
    setSaving(true);
    try {
      const updated = await updateWikiPageApi(brand.id, activePage.id, {
        title: editTitle,
        summary: editSummary,
        content_md: editContent,
        tags: editTags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      });
      onUpdated(updated);
      setViewMode("read");
    } finally {
      setSaving(false);
    }
  };

  const handleInstruct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instruction.trim()) return;
    setInstructing(true);
    try {
      const updated = await instructWikiApi(brand.id, {
        instruction: instruction.trim(),
        target_wiki_id: activePage?.id,
        mode: instructMode,
      });
      onUpdated(updated);
      setInstruction("");
    } finally {
      setInstructing(false);
    }
  };

  const handleLint = async () => {
    setLinting(true);
    try {
      const updated = await lintWikiApi(brand.id);
      onUpdated(updated);
    } finally {
      setLinting(false);
    }
  };

  const handlePatchDecision = async (
    patchId: string,
    decision: "approve" | "reject"
  ) => {
    setPatchBusyId(patchId);
    try {
      const updated = await resolvePatchApi(brand.id, patchId, decision);
      onUpdated(updated);
    } finally {
      setPatchBusyId(null);
    }
  };

  // Render inline markdown tokens (clickable [[wiki:...]] pill chips, bold, inline code)
  const renderInlineTokens = (text: string) => {
    const parts = text.split(/(\[\[[a-zA-Z0-9:_\-/]+\]\]|\*\*[^*]+\*\*|`[^`]+`)/g);
    return parts.map((part, pIdx) => {
      const m = part.match(/^\[\[([a-zA-Z0-9:_\-/]+)\]\]$/);
      if (m) {
        const target = m[1].startsWith("wiki:") ? m[1] : `wiki:${m[1]}`;
        return (
          <button
            key={pIdx}
            type="button"
            onClick={() => {
              onSelectWikiId(target);
              setViewMode("read");
            }}
            className="mx-0.5 inline-flex items-center px-2 py-0.5 rounded-md bg-amber-400/[0.12] hover:bg-amber-400/[0.22] border border-amber-400/30 text-[11px] font-mono text-amber-300 transition cursor-pointer align-baseline"
          >
            [[{target.replace("wiki:", "")}]]
          </button>
        );
      }
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        return (
          <strong key={pIdx} className="font-semibold text-white">
            {part.slice(2, -2)}
          </strong>
        );
      }
      if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        return (
          <code
            key={pIdx}
            className="px-1.5 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08] text-[12px] font-mono text-amber-200"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={pIdx}>{part}</React.Fragment>;
    });
  };

  // Editorial Notion/Linear-dark markdown renderer (strips duplicate top # Title)
  const renderEditorialMarkdown = (md: string, pageTitle: string) => {
    const lines = md.split("\n");
    const blocks: React.ReactNode[] = [];
    let listBuf: string[] = [];
    let keyIdx = 0;

    const flushList = () => {
      if (listBuf.length === 0) return;
      const items = [...listBuf];
      listBuf = [];
      blocks.push(
        <ul key={`ul-${keyIdx++}`} className="space-y-2.5 my-3">
          {items.map((itemText, idx) => (
            <li
              key={idx}
              className="flex items-start gap-3 text-[14px] leading-relaxed text-zinc-300"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-zinc-500 mt-2.5 shrink-0" />
              <span className="flex-1">{renderInlineTokens(itemText)}</span>
            </li>
          ))}
        </ul>
      );
    };

    lines.forEach((rawLine, idx) => {
      const line = rawLine.trim();
      if (!line) {
        flushList();
        return;
      }
      if (line.startsWith("# ")) {
        flushList();
        const headingText = line.slice(2).trim();
        // Skip duplicating the page's own H1 title right below the hero header
        if (idx <= 2 && headingText.toLowerCase() === pageTitle.trim().toLowerCase()) {
          return;
        }
        blocks.push(
          <h2
            key={`h1-${keyIdx++}`}
            className="text-lg font-semibold text-white tracking-tight mt-7 mb-2.5"
          >
            {headingText}
          </h2>
        );
        return;
      }
      if (line.startsWith("## ")) {
        flushList();
        blocks.push(
          <h3
            key={`h2-${keyIdx++}`}
            className="text-base font-semibold text-white tracking-tight mt-7 mb-2.5"
          >
            {line.slice(3).trim()}
          </h3>
        );
        return;
      }
      if (line.startsWith("### ")) {
        flushList();
        blocks.push(
          <h4
            key={`h3-${keyIdx++}`}
            className="text-xs font-mono uppercase tracking-[0.12em] text-amber-300/90 mt-5 mb-2"
          >
            {line.slice(4).trim()}
          </h4>
        );
        return;
      }
      if (line.startsWith("- ") || line.startsWith("* ")) {
        listBuf.push(line.slice(2).trim());
        return;
      }
      if (line.startsWith("> ")) {
        flushList();
        blocks.push(
          <blockquote
            key={`bq-${keyIdx++}`}
            className="my-4 rounded-xl bg-amber-400/[0.05] border border-amber-400/20 border-l-2 border-l-amber-400 px-4 py-3 text-[13.5px] leading-relaxed text-zinc-200"
          >
            {renderInlineTokens(line.slice(2).trim())}
          </blockquote>
        );
        return;
      }
      flushList();
      blocks.push(
        <p
          key={`p-${keyIdx++}`}
          className="text-[14px] leading-7 text-zinc-300 my-2.5"
        >
          {renderInlineTokens(line)}
        </p>
      );
    });
    flushList();
    return blocks;
  };

  // Optional structured Do / Never cards on Voice / Anti-Patterns / Essence pages (directly from Brand DNA!)
  const showDoNeverCards =
    activePage &&
    viewMode === "read" &&
    (activePage.id === "wiki:voice-and-language" ||
      activePage.id === "wiki:essence" ||
      activePage.id === "wiki:anti-patterns") &&
    (brand.tokens.we_are.length > 0 ||
      brand.tokens.we_are_never.length > 0 ||
      brand.tokens.voice.banned_phrases.length > 0);

  return (
    <div className="rounded-2xl bg-[#0B0E14] border border-white/[0.08] overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[700px] shadow-[0_24px_80px_rgba(0,0,0,0.55)]">
      {/* LEFT RAIL (3 cols): Search + Grouped Wiki Navigation + Lint Footer */}
      <aside className="lg:col-span-3 bg-[#090C11] border-b lg:border-b-0 lg:border-r border-white/[0.07] flex flex-col justify-between">
        <div className="p-4 space-y-5">
          {/* Search Wiki */}
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.08] focus-within:border-white/20 transition">
            <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Wiki..."
              className="w-full bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="text-zinc-500 hover:text-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Grouped Layer Tree */}
          <nav className="space-y-5" aria-label="Wiki pages">
            {LAYER_ORDER.map((layer) => {
              const pages = filteredPages.filter((p) => p.layer === layer.id);
              if (!pages.length) return null;
              return (
                <div key={layer.id} className="space-y-1">
                  <div className="px-2.5 pb-1 text-[10px] font-mono uppercase tracking-[0.16em] text-zinc-500">
                    {layer.label}
                  </div>
                  {pages.map((p) => {
                    const active = viewMode !== "log" && activePage?.id === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onSelectWikiId(p.id);
                          setViewMode("read");
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl text-[13px] transition cursor-pointer flex items-center justify-between gap-2 border ${
                          active
                            ? "bg-white/[0.09] border-white/[0.1] text-white font-medium shadow-sm"
                            : "bg-transparent border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]"
                        }`}
                      >
                        <span className="truncate">{p.title}</span>
                        {active && (
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0 shadow-[0_0_8px_rgba(245,197,24,0.8)]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}

            {/* Activity Log Entry */}
            <div className="pt-3 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={() => setViewMode("log")}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs transition cursor-pointer flex items-center justify-between gap-2 border ${
                  viewMode === "log"
                    ? "bg-white/[0.09] border-white/[0.1] text-white font-medium"
                    : "bg-transparent border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <History className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Changelog</span>
                </span>
                <span className="text-[10px] font-mono text-zinc-500">
                  {brand.changelog.length}
                </span>
              </button>
            </div>
          </nav>
        </div>

        {/* Bottom Pinned Lint Status Button */}
        <div className="p-3.5 border-t border-white/[0.07]">
          <button
            type="button"
            onClick={handleLint}
            disabled={linting}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] text-xs text-zinc-200 transition cursor-pointer disabled:opacity-50"
            title="Run AI coherence linter across all wiki pages & schedule"
          >
            <span className="inline-flex items-center gap-2 font-medium">
              {linting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-zinc-400" />
              )}
              <span>{linting ? "Linting Wiki..." : "Lint Wiki"}</span>
            </span>
            <span
              className={`inline-flex items-center gap-1.5 text-[10px] font-mono ${
                pendingPatches.length > 0 ? "text-amber-300" : "text-emerald-400"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  pendingPatches.length > 0 ? "bg-amber-400" : "bg-emerald-400"
                }`}
              />
              {pendingPatches.length > 0 ? `${pendingPatches.length} patch` : "Ready"}
            </span>
          </button>
        </div>
      </aside>

      {/* CENTER CANVAS (6 cols): Calm Editorial Reading / Edit Surface + Floating AI Instructor */}
      <section className="lg:col-span-6 bg-[#0B0E14] flex flex-col justify-between min-w-0">
        {viewMode === "log" ? (
          <div className="p-7 sm:p-9 space-y-5">
            <div className="space-y-1">
              <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-zinc-500">
                MEMORY / changelog
              </span>
              <h2 className="text-2xl font-bold tracking-tight text-white">
                Taste &amp; Wiki Evolution
              </h2>
            </div>

            <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
              {brand.changelog.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl bg-[#0F131C] border border-white/[0.06] px-4 py-3 flex items-start justify-between gap-3"
                >
                  <div className="text-xs leading-relaxed">
                    <span className="font-mono text-[10px] text-amber-300/90 mr-2">
                      {entry.actor}
                    </span>
                    <span className="text-zinc-200">{entry.summary}</span>
                  </div>
                  <span className="text-[10px] font-mono text-zinc-500 shrink-0">
                    {entry.action}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : activePage ? (
          <>
            <div className="p-7 sm:p-9 space-y-6 overflow-y-auto">
              {/* Top Minimal Breadcrumb & Action Bar */}
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono">
                    <span className="uppercase tracking-[0.14em] text-zinc-500">
                      {activePage.layer}
                    </span>
                    <span className="text-zinc-600">/</span>
                    <span className="text-zinc-300">{activePage.slug}</span>
                  </div>
                  <div className="text-[11px] text-zinc-500 font-mono">
                    Updated {formatTimeAgo(activePage.updated_at) || "recently"} ·{" "}
                    {connectedWikiPages.length + downstreamSchedules.length} links
                  </div>
                </div>

                {viewMode === "read" ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={startEditing}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.09] text-xs font-medium text-zinc-200 transition cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => aiInputRef.current?.focus()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.1] text-xs font-medium text-white transition cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                      <span>AI Update</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setViewMode("read")}
                      className="px-3 py-1.5 rounded-xl text-xs text-zinc-400 hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSaveEdit}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {saving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      <span>Save</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Editorial Hero Title + Summary */}
              {viewMode === "read" ? (
                <div className="space-y-6">
                  <div className="space-y-2.5 pb-2">
                    <h1 className="text-3xl font-bold tracking-tight text-white leading-tight">
                      {activePage.title}
                    </h1>
                    {activePage.summary && (
                      <p className="text-[14px] text-zinc-400 leading-relaxed">
                        {activePage.summary}
                      </p>
                    )}
                  </div>

                  {/* Clean Structured Do / Never Callout Cards on Identity/Voice/Anti-Pattern pages */}
                  {showDoNeverCards && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="rounded-2xl bg-emerald-500/[0.06] border border-emerald-400/20 p-4 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-emerald-300 font-bold">
                            <Check className="w-3.5 h-3.5" /> DO
                          </span>
                          <span className="w-5 h-5 rounded-md bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center text-emerald-300">
                            <Check className="w-3 h-3" />
                          </span>
                        </div>
                        <p className="text-[13px] text-zinc-200 leading-relaxed">
                          {(activePage.id === "wiki:voice-and-language"
                            ? brand.tokens.voice.signature_moves.slice(0, 2).join(" · ") ||
                              brand.tokens.we_are.slice(0, 3).join(", ")
                            : brand.tokens.we_are.slice(0, 4).join(" · ")) ||
                            brand.tokens.voice.archetype}
                        </p>
                      </div>

                      <div className="rounded-2xl bg-amber-500/[0.06] border border-amber-400/20 p-4 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-amber-300 font-bold">
                            <X className="w-3.5 h-3.5" /> NEVER
                          </span>
                          <span className="w-5 h-5 rounded-md bg-amber-500/20 border border-amber-400/35 flex items-center justify-center text-amber-300">
                            <X className="w-3 h-3" />
                          </span>
                        </div>
                        <p className="text-[13px] text-zinc-200 leading-relaxed">
                          {(activePage.id === "wiki:voice-and-language"
                            ? brand.tokens.voice.banned_phrases.slice(0, 4).join(" · ") ||
                              brand.tokens.we_are_never.slice(0, 3).join(", ")
                            : brand.tokens.we_are_never.slice(0, 4).join(" · ")) ||
                            "Generic corporate hype"}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Rich Editorial Markdown Content */}
                  <div className="pt-1">
                    {renderEditorialMarkdown(activePage.content_md, activePage.title)}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <input
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    placeholder="Page title"
                    className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3.5 py-2.5 text-base font-bold text-white focus:border-amber-400/60 focus:outline-none"
                  />
                  <input
                    value={editSummary}
                    onChange={(e) => setEditSummary(e.target.value)}
                    placeholder="One-line summary"
                    className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3.5 py-2 text-xs text-zinc-300 focus:border-amber-400/60 focus:outline-none"
                  />
                  <input
                    value={editTags}
                    onChange={(e) => setEditTags(e.target.value)}
                    placeholder="comma-separated tags"
                    className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3.5 py-2 text-xs font-mono text-amber-300 focus:border-amber-400/60 focus:outline-none"
                  />
                  <textarea
                    rows={15}
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    className="w-full rounded-xl bg-black/45 border border-white/[0.1] p-4 text-xs font-mono text-zinc-100 leading-relaxed focus:border-amber-400/60 focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Sleek Docked AI Instructor Command Box (Matches Nano Banana 2.1 Inspiration!) */}
            <div className="px-6 pb-6 pt-2">
              <form
                onSubmit={handleInstruct}
                className="rounded-2xl bg-[#111520] border border-white/[0.11] focus-within:border-amber-400/45 shadow-[0_12px_40px_rgba(0,0,0,0.45)] p-3.5 space-y-2.5 transition"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    <span>AI Instructor</span>
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">
                    {activePage.slug}.md
                  </span>
                </div>

                <input
                  ref={aiInputRef}
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  placeholder={`Ask AI to update ${activePage.title} (e.g. "ban exclamation marks on LinkedIn")...`}
                  className="w-full bg-transparent text-[13px] text-white placeholder:text-zinc-500 focus:outline-none py-0.5"
                />

                <div className="flex items-center justify-end gap-3 pt-1">
                  {/* Apply / Propose Patch pill toggle */}
                  <div className="inline-flex items-center gap-2 text-[11px] font-mono">
                    <button
                      type="button"
                      onClick={() => setInstructMode("apply")}
                      className={`cursor-pointer transition ${
                        instructMode === "apply" ? "text-white font-semibold" : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      Apply
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={instructMode === "propose"}
                      onClick={() =>
                        setInstructMode((m) => (m === "propose" ? "apply" : "propose"))
                      }
                      className="relative inline-flex h-4 w-8 items-center rounded-full bg-white/[0.12] border border-white/15 transition cursor-pointer"
                    >
                      <span
                        className={`inline-block h-3 w-3 transform rounded-full bg-white transition ${
                          instructMode === "propose" ? "translate-x-4" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => setInstructMode("propose")}
                      className={`cursor-pointer transition ${
                        instructMode === "propose" ? "text-white font-semibold" : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      Propose Patch
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={instructing || !instruction.trim()}
                    className="w-8 h-8 rounded-xl bg-[#E8C86A] hover:bg-amber-300 text-zinc-950 flex items-center justify-center transition cursor-pointer disabled:opacity-35 shrink-0"
                    title="Run AI Instructor"
                  >
                    {instructing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </form>
            </div>
          </>
        ) : (
          <div className="p-12 text-center text-xs text-zinc-500">
            Compiling LLM Wiki pages...
          </div>
        )}
      </section>

      {/* RIGHT CONTEXT RAIL (3 cols): Pending Patches + Connected Pages + Topics & Tags */}
      <aside className="lg:col-span-3 bg-[#090C11]/75 border-t lg:border-t-0 lg:border-l border-white/[0.07] p-5 space-y-6">
        {/* 1. Pending Patches */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-zinc-500">
              Pending Patches ({pendingPatches.length})
            </span>
          </div>

          {pendingPatches.length === 0 ? (
            <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] px-3.5 py-3 text-[11px] text-zinc-500">
              All brand rules synced. Propose a patch or run Lint Wiki to check coherence.
            </div>
          ) : (
            <div className="space-y-2.5">
              {pendingPatches.map((patch) => {
                const isExp = expandedPatchId === patch.id;
                return (
                  <div
                    key={patch.id}
                    className="rounded-xl bg-[#10141E] border border-amber-400/25 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPatchId((cur) => (cur === patch.id ? null : patch.id))
                        }
                        className="text-left text-xs font-semibold text-white hover:text-amber-200 leading-snug cursor-pointer"
                      >
                        {patch.title}
                      </button>
                      <span className="text-[10px] font-mono text-emerald-400 shrink-0">
                        +diff
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-snug line-clamp-2">
                      {patch.reason}
                    </p>
                    {isExp && (
                      <pre className="rounded-lg bg-emerald-500/[0.07] border border-emerald-400/20 p-2 text-[10px] font-mono text-emerald-200 whitespace-pre-wrap max-h-40 overflow-y-auto">
                        {patch.proposed_addition_md.trim()}
                      </pre>
                    )}
                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                      <button
                        type="button"
                        disabled={patchBusyId === patch.id}
                        onClick={() => handlePatchDecision(patch.id, "approve")}
                        className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-white/[0.08] hover:bg-emerald-400 hover:text-zinc-950 border border-white/[0.1] text-[11px] font-semibold text-white transition cursor-pointer"
                      >
                        {patchBusyId === patch.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          "Approve"
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={patchBusyId === patch.id}
                        onClick={() => handlePatchDecision(patch.id, "reject")}
                        className="py-1.5 rounded-lg bg-transparent hover:bg-rose-500/15 border border-white/[0.08] text-[11px] text-zinc-400 hover:text-rose-200 transition cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 2. Connected Pages (Clean Clickable Rows with Chevrons) */}
        <div className="space-y-2">
          <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-zinc-500 block">
            Connected Pages
          </span>
          {connectedWikiPages.length === 0 ? (
            <p className="text-[11px] text-zinc-500">No linked wiki pages.</p>
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {connectedWikiPages.map((wp) => (
                <button
                  key={wp.id}
                  type="button"
                  onClick={() => {
                    onSelectWikiId(wp.id);
                    setViewMode("read");
                  }}
                  className="w-full py-2 flex items-center justify-between gap-2 text-left text-xs text-zinc-300 hover:text-white transition cursor-pointer group"
                >
                  <span className="truncate">{wp.title}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-600 group-hover:text-zinc-300 group-hover:translate-x-0.5 transition shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 3. Governed Schedule Items (Compact Backlinks) */}
        {downstreamSchedules.length > 0 && (
          <div className="space-y-2">
            <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-zinc-500 block">
              Governs Schedule ({downstreamSchedules.length})
            </span>
            <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
              {downstreamSchedules.slice(0, 6).map((bl) => (
                <button
                  key={bl.id}
                  type="button"
                  onClick={() => onJumpToSchedule(bl.id)}
                  className="w-full py-1.5 px-2.5 rounded-lg bg-white/[0.02] hover:bg-white/[0.06] border border-white/[0.05] flex items-center justify-between gap-2 text-left text-[11px] text-zinc-300 hover:text-white transition cursor-pointer group"
                >
                  <span className="truncate">{bl.label}</span>
                  <ChevronRight className="w-3 h-3 text-zinc-600 group-hover:text-amber-300 shrink-0" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 4. Topics & Tags */}
        {activePage && activePage.tags.length > 0 && (
          <div className="space-y-2.5">
            <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-zinc-500 block">
              Topics &amp; Tags
            </span>
            <div className="flex flex-wrap gap-1.5">
              {activePage.tags.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onJumpToGraphTag(t)}
                  className="px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-amber-400/15 border border-white/[0.08] hover:border-amber-400/35 text-[11px] font-mono text-zinc-300 hover:text-amber-200 transition cursor-pointer"
                  title="Highlight tag in Knowledge Graph"
                >
                  #{t}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 5. Collapsible Provenance Sources */}
        {brand.sources.length > 0 && (
          <div className="pt-3 border-t border-white/[0.06] space-y-2">
            <button
              type="button"
              onClick={() => setShowSources((v) => !v)}
              className="w-full flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.14em] text-zinc-500 hover:text-zinc-300 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <BookOpen className="w-3 h-3" />
                <span>Sources ({brand.sources.length})</span>
              </span>
              <ChevronRight
                className={`w-3 h-3 transition-transform ${showSources ? "rotate-90" : ""}`}
              />
            </button>
            {showSources && (
              <div className="space-y-1.5 pt-1">
                {brand.sources.slice(0, 4).map((s) => (
                  <div
                    key={s.id}
                    className="rounded-lg bg-white/[0.02] border border-white/[0.06] p-2.5 text-[11px]"
                  >
                    <p className="font-medium text-zinc-300 truncate">{s.title}</p>
                    <p className="text-[10px] text-zinc-500 line-clamp-2 mt-0.5">
                      {s.excerpt}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
