"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Check,
  Edit3,
  History,
  Link2,
  Loader2,
  RefreshCw,
  Save,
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

const LAYER_ORDER: { id: WikiLayer; label: string; badge: string }[] = [
  { id: "identity", label: "1. Identity (Slow)", badge: "CONSTITUTION" },
  { id: "strategy", label: "2. Strategy (Active)", badge: "PLAYBOOK" },
  { id: "memory", label: "3. Memory (Living)", badge: "LEARNINGS" },
];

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

  const activePage = useMemo(
    () =>
      brand.wiki_pages.find((w) => w.id === selectedWikiId) ||
      brand.wiki_pages[0] ||
      null,
    [brand.wiki_pages, selectedWikiId]
  );

  const pendingPatches = useMemo(
    () => brand.pending_patches.filter((p) => p.status === "pending"),
    [brand.pending_patches]
  );

  const backlinks = useMemo(() => {
    if (!activePage || !graph) return [];
    return graph.backlinks[activePage.id] || [];
  }, [activePage, graph]);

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

  // Render markdown paragraphs with clickable [[wiki:...]] links
  const renderRichMarkdown = (md: string) => {
    return md.split("\n").map((line, i) => {
      if (line.startsWith("# ")) {
        return (
          <h2 key={i} className="text-xl font-bold text-white mt-2 mb-2">
            {line.slice(2)}
          </h2>
        );
      }
      if (line.startsWith("## ")) {
        return (
          <h3 key={i} className="text-sm font-bold uppercase tracking-wider text-amber-300 mt-5 mb-2">
            {line.slice(3)}
          </h3>
        );
      }
      if (line.startsWith("### ")) {
        return (
          <h4 key={i} className="text-xs font-bold text-white mt-4 mb-1">
            {line.slice(4)}
          </h4>
        );
      }
      if (!line.trim()) return <div key={i} className="h-2" />;

      const parts = line.split(/(\[\[[a-zA-Z0-9:_\-/]+\]\]|\*\*[^*]+\*\*|`[^`]+`)/g);
      return (
        <p
          key={i}
          className={`text-[13px] leading-relaxed ${
            line.startsWith("> ")
              ? "border-l-2 border-amber-400 pl-3 italic text-zinc-200 my-2"
              : line.startsWith("- ")
              ? "pl-3 text-zinc-300"
              : "text-zinc-300"
          }`}
        >
          {parts.map((part, pIdx) => {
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
                  className="mx-0.5 px-1.5 py-0.5 rounded bg-amber-400/15 border border-amber-400/35 text-[11px] font-mono text-amber-300 hover:bg-amber-400/25 cursor-pointer"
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
                  className="px-1.5 py-0.5 rounded bg-white/[0.07] text-[11px] font-mono text-amber-200"
                >
                  {part.slice(1, -1)}
                </code>
              );
            }
            return <React.Fragment key={pIdx}>{part}</React.Fragment>;
          })}
        </p>
      );
    });
  };

  return (
    <div className="space-y-5">
      {/* Pending Wiki Patch Proposals (Human-in-the-Loop Governance!) */}
      {pendingPatches.length > 0 && (
        <div className="rounded-2xl bg-amber-400/[0.06] border border-amber-400/30 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-400" />
              <span className="text-xs font-bold text-amber-200">
                {pendingPatches.length} Proposed Wiki Patch
                {pendingPatches.length > 1 ? "es" : ""} Awaiting Human Approval
              </span>
            </div>
            <span className="text-[10px] font-mono text-amber-300/70">
              Humans shape taste · Agents propose diffs
            </span>
          </div>
          <div className="space-y-2.5">
            {pendingPatches.map((patch) => (
              <div
                key={patch.id}
                className="rounded-xl bg-[#0C0F16] border border-white/[0.08] p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-white/[0.06] text-[10px] font-mono text-amber-300">
                      {patch.source.toUpperCase()} → {patch.target_wiki_id}
                    </span>
                    <span className="text-xs font-semibold text-white">
                      {patch.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={patchBusyId === patch.id}
                      onClick={() => handlePatchDecision(patch.id, "reject")}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/10 text-[11px] text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" /> Reject
                    </button>
                    <button
                      type="button"
                      disabled={patchBusyId === patch.id}
                      onClick={() => handlePatchDecision(patch.id, "approve")}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-400 text-zinc-950 text-[11px] font-bold hover:bg-emerald-300 cursor-pointer"
                    >
                      {patchBusyId === patch.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Check className="w-3 h-3" />
                      )}
                      Approve &amp; Commit
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-zinc-400">{patch.reason}</p>
                <pre className="rounded-lg bg-emerald-500/[0.06] border border-emerald-500/20 p-2.5 text-[11px] font-mono text-emerald-200 whitespace-pre-wrap">
                  {patch.proposed_addition_md.trim()}
                </pre>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main 3-Column Wiki Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: 3 Pace-Layer File Tree */}
        <div className="lg:col-span-3 rounded-2xl bg-[#10131B] border border-white/[0.08] p-4 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
              LLM Wiki Tree
            </span>
            <button
              type="button"
              onClick={handleLint}
              disabled={linting}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[10px] font-mono text-amber-300 cursor-pointer disabled:opacity-50"
              title="Run AI coherence linter across all wiki pages & schedule"
            >
              {linting ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <RefreshCw className="w-3 h-3" />
              )}
              Lint Wiki
            </button>
          </div>

          {LAYER_ORDER.map((layer) => {
            const pages = brand.wiki_pages.filter((p) => p.layer === layer.id);
            if (!pages.length) return null;
            return (
              <div key={layer.id} className="space-y-1">
                <div className="flex items-center justify-between px-1.5 mb-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    {layer.label}
                  </span>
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
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs transition cursor-pointer flex items-center justify-between gap-2 ${
                        active
                          ? "bg-amber-400 text-zinc-950 font-semibold"
                          : "text-zinc-300 hover:bg-white/[0.05]"
                      }`}
                    >
                      <span className="truncate">{p.title}</span>
                      <span
                        className={`text-[9px] font-mono shrink-0 ${
                          active ? "text-zinc-900/75" : "text-zinc-500"
                        }`}
                      >
                        .md
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}

          <div className="pt-3 border-t border-white/[0.07] space-y-1">
            <button
              type="button"
              onClick={() => setViewMode("log")}
              className={`w-full text-left px-3 py-2 rounded-xl text-xs transition cursor-pointer flex items-center gap-2 ${
                viewMode === "log"
                  ? "bg-white/[0.1] text-white font-semibold"
                  : "text-zinc-400 hover:text-white hover:bg-white/[0.04]"
              }`}
            >
              <History className="w-3.5 h-3.5 text-amber-400" />
              <span>log.md ({brand.changelog.length} events)</span>
            </button>
          </div>
        </div>

        {/* Center: Wiki Page Viewer / Editor + Agent Instruction Bar */}
        <div className="lg:col-span-6 rounded-2xl bg-[#10131B] border border-white/[0.08] flex flex-col justify-between overflow-hidden">
          {viewMode === "log" ? (
            <div className="p-6 space-y-3">
              <div className="flex items-center gap-2 mb-2">
                <History className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-bold text-white">
                  Wiki &amp; Taste Evolution Log (`log.md`)
                </h3>
              </div>
              <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                {brand.changelog.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl bg-black/35 border border-white/[0.06] px-3.5 py-2.5 flex items-start justify-between gap-3"
                  >
                    <div className="text-xs">
                      <span className="font-mono text-[10px] text-amber-400 mr-2">
                        [{entry.actor}]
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
              <div className="p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-white/[0.07]">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-white/[0.06] text-amber-300">
                        {activePage.id}
                      </span>
                      <span className="text-[10px] font-mono text-zinc-500">
                        updated by {activePage.updated_by}
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-white mt-1.5">
                      {activePage.title}
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {activePage.summary}
                    </p>
                  </div>

                  {viewMode === "read" ? (
                    <button
                      type="button"
                      onClick={startEditing}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-xs font-medium text-zinc-200 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit Page
                    </button>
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
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-400 text-zinc-950 text-xs font-bold cursor-pointer"
                      >
                        {saving ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        Save
                      </button>
                    </div>
                  )}
                </div>

                {viewMode === "edit" ? (
                  <div className="space-y-3">
                    <input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-xs font-semibold text-white"
                    />
                    <input
                      value={editSummary}
                      onChange={(e) => setEditSummary(e.target.value)}
                      className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-xs text-zinc-300"
                    />
                    <input
                      value={editTags}
                      onChange={(e) => setEditTags(e.target.value)}
                      placeholder="comma-separated tags"
                      className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-xs font-mono text-amber-300"
                    />
                    <textarea
                      rows={12}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full rounded-xl bg-black/50 border border-white/[0.1] p-3 text-xs font-mono text-zinc-100 leading-relaxed focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                ) : (
                  <div className="space-y-1">
                    {renderRichMarkdown(activePage.content_md)}
                  </div>
                )}

                {/* Tags */}
                <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center gap-1.5">
                  {activePage.tags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => onJumpToGraphTag(t)}
                      className="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-amber-400/20 hover:text-amber-300 border border-white/[0.08] text-[11px] font-mono text-zinc-300 transition cursor-pointer"
                      title="Highlight this tag in Knowledge Graph"
                    >
                      #{t}
                    </button>
                  ))}
                </div>
              </div>

              {/* Inline Wiki Agent Instruction Bar */}
              <form
                onSubmit={handleInstruct}
                className="p-4 border-t border-white/[0.07] bg-black/35 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
              >
                <div className="flex items-center gap-2 flex-1 rounded-xl bg-[#0D1017] border border-white/[0.1] px-3 py-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <input
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    placeholder={`Ask Wiki Agent to update ${activePage.slug}.md (e.g. "ban exclamation marks on LinkedIn")...`}
                    className="flex-1 bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                  />
                </div>
                <select
                  value={instructMode}
                  onChange={(e) =>
                    setInstructMode(e.target.value as "apply" | "propose")
                  }
                  className="rounded-xl bg-[#0D1017] border border-white/[0.1] px-2.5 py-2 text-[11px] font-mono text-zinc-300"
                >
                  <option value="propose" className="bg-zinc-900">Propose Diff</option>
                  <option value="apply" className="bg-zinc-900">Apply Direct</option>
                </select>
                <button
                  type="submit"
                  disabled={instructing || !instruction.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold disabled:opacity-40 cursor-pointer"
                >
                  {instructing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>Run</span>
                </button>
              </form>
            </>
          ) : (
            <div className="p-10 text-center text-xs text-zinc-500">
              Compiling LLM Wiki pages...
            </div>
          )}
        </div>

        {/* Right: Interlocking Backlinks (Schedules & Pillars governed by this Wiki entry!) */}
        <div className="lg:col-span-3 rounded-2xl bg-[#10131B] border border-white/[0.08] p-4 space-y-4">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-amber-400" />
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
              Interlocking Backlinks ({backlinks.length})
            </span>
          </div>
          <p className="text-[11px] text-zinc-400 leading-relaxed">
            Every scheduled post, pillar, and channel below directly inherits rules from{" "}
            <span className="font-mono text-amber-300">
              {activePage?.id || "this page"}
            </span>
            . Editing this page flags dependent drafts as stale.
          </p>

          <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
            {backlinks.length === 0 ? (
              <div className="rounded-xl bg-black/30 border border-white/[0.05] p-3 text-[11px] text-zinc-500">
                No downstream dependents yet.
              </div>
            ) : (
              backlinks.map((bl) => (
                <button
                  key={`${bl.kind}-${bl.id}`}
                  type="button"
                  onClick={() => {
                    if (bl.kind === "schedule") onJumpToSchedule(bl.id);
                    else if (bl.kind === "wiki") onSelectWikiId(bl.id);
                  }}
                  className="w-full text-left rounded-xl bg-black/35 hover:bg-white/[0.06] border border-white/[0.07] px-3 py-2.5 transition cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-white/[0.06] text-amber-300">
                      {bl.channel || bl.kind}
                    </span>
                    <span className="text-[9px] font-mono text-zinc-500">{bl.id}</span>
                  </div>
                  <p className="text-xs font-medium text-zinc-100 mt-1 line-clamp-2">
                    {bl.label}
                  </p>
                </button>
              ))
            )}
          </div>

          {/* Raw Sources */}
          {brand.sources.length > 0 && (
            <div className="pt-3 border-t border-white/[0.07] space-y-2">
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-zinc-500">
                <BookOpen className="w-3 h-3" /> Raw Provenance Sources
              </div>
              {brand.sources.slice(0, 3).map((s) => (
                <div
                  key={s.id}
                  className="rounded-lg bg-black/30 border border-white/[0.05] p-2.5 text-[11px]"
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
      </div>
    </div>
  );
}
