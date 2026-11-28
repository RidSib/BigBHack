"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  Calendar,
  Loader2,
  Maximize2,
  Move,
  RefreshCw,
  Save,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  BrandBrain,
  CHANNEL_META,
  ContentChannel,
  GraphNode,
  KnowledgeGraphPayload,
  generateScheduleItemApi,
  regenerateComponentApi,
  updateWikiPageApi,
  upsertPillarApi,
  upsertScheduleItemApi,
} from "../../lib/fab16Api";

interface KnowledgeGraphSectionProps {
  brand: BrandBrain;
  graph: KnowledgeGraphPayload | null;
  activeTag: string | null;
  onSelectTag: (tag: string | null) => void;
  onUpdated: (b: BrandBrain) => void;
  onJumpToWiki: (wikiId: string) => void;
  onJumpToSchedule: (scheduleId: string) => void;
}

function buildOrganicPositions(nodes: GraphNode[]): Record<string, { x: number; y: number }> {
  // Spacious organic constellation with deterministic collision-relaxation (zero overlap!)
  const out: Record<string, { x: number; y: number }> = {};
  const cx = 640;
  const cy = 340;
  const groups: Record<number, GraphNode[]> = { 0: [], 1: [], 2: [] };
  nodes.forEach((n) => {
    groups[Math.max(0, Math.min(2, n.column))].push(n);
  });

  const mid = groups[1];
  mid.forEach((n, i) => {
    const a = (i / Math.max(mid.length, 1)) * Math.PI * 2 - Math.PI / 2;
    out[n.id] = { x: cx + Math.cos(a) * 260 - 94, y: cy + Math.sin(a) * 215 - 26 };
  });

  const left = groups[0];
  left.forEach((n, i) => {
    const t = left.length > 1 ? i / (left.length - 1) : 0.5;
    out[n.id] = { x: 40 + (i % 2) * 32, y: 36 + t * 590 };
  });

  const right = groups[2];
  right.forEach((n, i) => {
    const t = right.length > 1 ? i / (right.length - 1) : 0.5;
    out[n.id] = { x: 1050 - (i % 2) * 32, y: 48 + t * 565 };
  });

  // 30-step lightweight box-repulsion pass so zero node cards overlap on initial load
  const ids = nodes.map((n) => n.id);
  const minW = 204;
  const minH = 68;
  for (let iter = 0; iter < 30; iter++) {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = out[ids[i]];
        const b = out[ids[j]];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const ox = minW - Math.abs(dx);
        const oy = minH - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          if (ox < oy) {
            const push = (ox / 2 + 2) * (dx >= 0 ? 1 : -1);
            a.x -= push;
            b.x += push;
          } else {
            const push = (oy / 2 + 2) * (dy >= 0 ? 1 : -1);
            a.y -= push;
            b.y += push;
          }
        }
      }
    }
  }
  for (const id of ids) {
    out[id] = { x: Math.round(out[id].x), y: Math.round(out[id].y) };
  }
  return out;
}

export default function KnowledgeGraphSection({
  brand,
  graph,
  activeTag,
  onSelectTag,
  onUpdated,
  onJumpToWiki,
  onJumpToSchedule,
}: KnowledgeGraphSectionProps) {
  const [viewMode, setViewMode] = useState<"network" | "structured">("network");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  // Draggable node positions + pan/zoom for Network mode
  const [netPos, setNetPos] = useState<Record<string, { x: number; y: number }>>({});
  const [zoom, setZoom] = useState(0.92);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{
    kind: "node" | "pan";
    nodeId?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  // Node inspector form state
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [editHook, setEditHook] = useState("");
  const [editTags, setEditTags] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const accentHex =
    brand.tokens.colors.find((c) => c.role === "accent")?.hex || "#F5C518";

  // Initialize draggable coordinates whenever node list changes
  useEffect(() => {
    if (!graph) return;
    setNetPos((prev) => {
      const defaults = buildOrganicPositions(graph.nodes);
      const next: Record<string, { x: number; y: number }> = {};
      for (const n of graph.nodes) {
        next[n.id] = prev[n.id] || defaults[n.id] || { x: 400, y: 260 };
      }
      return next;
    });
  }, [graph?.brand_id, graph?.nodes.length]);

  const compact = Boolean(selectedNodeId);
  const structNodeW = compact ? 210 : 244;
  const structNodeH = 60;
  const structColX = compact ? [24, 276, 528] : [44, 372, 700];
  const structCanvasW = compact ? 764 : 990;

  const structuredLayout = useMemo(() => {
    if (!graph) return { positions: {} as Record<string, { x: number; y: number }>, height: 540 };
    const cols: GraphNode[][] = [[], [], []];
    graph.nodes.forEach((n) => cols[Math.max(0, Math.min(2, n.column))].push(n));
    const maxRows = Math.max(cols[0].length, cols[1].length, cols[2].length, 4);
    const rowGap = 78;
    const topPad = 60;
    const totalH = Math.max(540, topPad + maxRows * rowGap + 30);
    const positions: Record<string, { x: number; y: number }> = {};
    cols.forEach((colNodes, cIdx) => {
      const startY = topPad + Math.max(0, (totalH - topPad - 30 - colNodes.length * rowGap) / 2);
      colNodes.forEach((n, rIdx) => {
        positions[n.id] = { x: structColX[cIdx], y: startY + rIdx * rowGap };
      });
    });
    return { positions, height: totalH };
  }, [graph, compact]);

  // Highlighted chains when a tag or node is active
  const highlight = useMemo(() => {
    if (!graph) return { active: false, nodeIds: new Set<string>(), edgeIds: new Set<string>(), schedCount: 0 };

    if (activeTag) {
      const direct = new Set(graph.nodes.filter((n) => n.tags.includes(activeTag)).map((n) => n.id));
      const edges = new Set<string>();
      const nodes = new Set(direct);
      for (const e of graph.edges) {
        if (e.tags.includes(activeTag) || (direct.has(e.source) && direct.has(e.target)) || direct.has(e.target)) {
          edges.add(e.id);
          nodes.add(e.source);
          nodes.add(e.target);
        }
      }
      const schedCount = graph.nodes.filter((n) => n.kind === "schedule" && direct.has(n.id)).length;
      return { active: true, nodeIds: nodes, edgeIds: edges, schedCount };
    }

    const focus = hoveredNodeId || selectedNodeId;
    if (focus) {
      const nodes = new Set<string>([focus]);
      const edges = new Set<string>();
      for (const e of graph.edges) {
        if (e.source === focus || e.target === focus) {
          edges.add(e.id);
          nodes.add(e.source);
          nodes.add(e.target);
        }
      }
      return { active: true, nodeIds: nodes, edgeIds: edges, schedCount: 0 };
    }

    return { active: false, nodeIds: new Set<string>(), edgeIds: new Set<string>(), schedCount: 0 };
  }, [graph, activeTag, hoveredNodeId, selectedNodeId]);

  const selectedNode = useMemo(
    () => graph?.nodes.find((n) => n.id === selectedNodeId) || null,
    [graph, selectedNodeId]
  );

  const selectedSchedule = useMemo(
    () =>
      selectedNode?.kind === "schedule"
        ? brand.schedule.find((s) => s.id === selectedNode.id) || null
        : null,
    [selectedNode, brand.schedule]
  );

  const openInspector = (node: GraphNode) => {
    setSelectedNodeId(node.id);
    if (node.kind === "wiki" || node.kind === "memory") {
      const p = brand.wiki_pages.find((w) => w.id === node.id);
      setEditTitle(p?.title || node.label);
      setEditHook(p?.summary || "");
      setEditBody(p?.content_md || "");
      setEditTags((p?.tags || node.tags).join(", "));
    } else if (node.kind === "schedule") {
      const s = brand.schedule.find((x) => x.id === node.id);
      setEditTitle(s?.title || node.label);
      setEditHook(s?.hook || "");
      setEditBody(s?.generation_prompt || "");
      setEditTags((s?.tags || []).join(", "));
    } else if (node.kind === "pillar") {
      const pl = brand.pillars.find((x) => x.id === node.id);
      setEditTitle(pl?.name || node.label);
      setEditHook(pl?.proof_style || "");
      setEditBody(pl?.thesis || "");
      setEditTags((pl?.tags || []).join(", "));
    } else {
      setEditTitle(node.label);
      setEditHook("");
      setEditBody(node.sublabel);
      setEditTags(node.tags.join(", "));
    }
  };

  const handleSaveNode = async () => {
    if (!selectedNode) return;
    setSaving(true);
    const parsedTags = editTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    try {
      if (selectedNode.kind === "wiki" || selectedNode.kind === "memory") {
        onUpdated(
          await updateWikiPageApi(brand.id, selectedNode.id, {
            title: editTitle,
            summary: editHook,
            content_md: editBody,
            tags: parsedTags,
          })
        );
      } else if (selectedNode.kind === "schedule") {
        const orig = brand.schedule.find((x) => x.id === selectedNode.id);
        if (orig) {
          onUpdated(
            await upsertScheduleItemApi(brand.id, {
              ...orig,
              title: editTitle,
              hook: editHook,
              generation_prompt: editBody,
              tags: parsedTags,
            })
          );
        }
      } else if (selectedNode.kind === "pillar") {
        const orig = brand.pillars.find((x) => x.id === selectedNode.id);
        onUpdated(
          await upsertPillarApi(brand.id, {
            id: selectedNode.id,
            name: editTitle,
            thesis: editBody,
            proof_style: editHook,
            angle_examples: orig?.angle_examples || [],
            tags: parsedTags,
          })
        );
      }
    } finally {
      setSaving(false);
    }
  };

  // Pointer handlers for smooth node dragging + canvas panning in Network mode
  const onCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / zoom;
    const dy = (e.clientY - d.startY) / zoom;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) d.moved = true;

    if (d.kind === "node" && d.nodeId) {
      setNetPos((prev) => ({
        ...prev,
        [d.nodeId!]: { x: d.origX + dx, y: d.origY + dy },
      }));
    } else if (d.kind === "pan") {
      setPan({ x: d.origX + (e.clientX - d.startX), y: d.origY + (e.clientY - d.startY) });
    }
  };

  const onCanvasPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d?.kind === "node" && d.nodeId && !d.moved) {
      const node = graph?.nodes.find((n) => n.id === d.nodeId);
      if (node) openInspector(node);
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  if (!graph) {
    return (
      <div className="rounded-2xl bg-[#0D1016] border border-white/[0.08] p-12 text-center text-xs text-zinc-500">
        Loading Knowledge Graph...
      </div>
    );
  }

  const netNodeW = 188;
  const netNodeH = 52;

  return (
    <div className="space-y-4">
      {/* Top Bar: Centered Network / Structured Switch + Clean Tag Pills (Nano Banana 03_draggable_graph inspired) */}
      <div className="rounded-2xl bg-[#0E1118] border border-white/[0.08] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Segmented View Toggle */}
          <div className="inline-flex rounded-full bg-black/55 border border-white/[0.09] p-1 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("network")}
              className={`px-4 py-1 rounded-full font-semibold transition cursor-pointer ${
                viewMode === "network"
                  ? "bg-white/[0.15] text-white"
                  : "text-zinc-500 hover:text-zinc-200"
              }`}
            >
              Network
            </button>
            <button
              type="button"
              onClick={() => setViewMode("structured")}
              className={`px-4 py-1 rounded-full font-semibold transition cursor-pointer ${
                viewMode === "structured"
                  ? "bg-white/[0.15] text-white"
                  : "text-zinc-500 hover:text-zinc-200"
              }`}
            >
              Structured
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400">
            {activeTag ? (
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-200">
                #{activeTag} · {highlight.schedCount} scheduled
                <button
                  type="button"
                  onClick={() => onSelectTag(null)}
                  className="cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-zinc-500">
                <Move className="w-3 h-3" />
                {viewMode === "network"
                  ? "Drag any node · click to inspect"
                  : "Click tag to highlight schedules"}
              </span>
            )}

            {viewMode === "network" && (
              <div className="inline-flex items-center gap-1 ml-2">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
                  className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 cursor-pointer"
                  title="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.15).toFixed(2)))}
                  className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 cursor-pointer"
                  title="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                    setNetPos(buildOrganicPositions(graph.nodes));
                  }}
                  className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 cursor-pointer"
                  title="Reset layout"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Clean Tag Filter Strip */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSelectTag(null)}
            className={`px-3 py-1 rounded-full text-[11px] font-mono border cursor-pointer ${
              !activeTag
                ? "bg-white text-zinc-950 border-white font-semibold"
                : "bg-black/40 border-white/[0.08] text-zinc-400 hover:text-white"
            }`}
          >
            All
          </button>
          {graph.tags.slice(0, 14).map((ts) => {
            const isSel = activeTag === ts.tag;
            return (
              <button
                key={ts.tag}
                type="button"
                onClick={() => onSelectTag(isSel ? null : ts.tag)}
                className={`px-3 py-1 rounded-full text-[11px] font-mono border transition cursor-pointer ${
                  isSel
                    ? "bg-amber-400 text-zinc-950 border-amber-400 font-bold"
                    : "bg-black/40 border-white/[0.08] text-zinc-300 hover:border-amber-400/50"
                }`}
              >
                #{ts.tag}
                {ts.schedule_count > 0 && (
                  <span className="ml-1 opacity-65">{ts.schedule_count}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Canvas + Floating Node Inspector */}
      <div className="relative grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div
          className={`${
            selectedNode ? "xl:col-span-8" : "xl:col-span-12"
          } rounded-2xl bg-[#0A0D13] border border-white/[0.08] overflow-hidden relative`}
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px)",
            backgroundSize: "32px 32px",
          }}
        >
          {viewMode === "network" ? (
            /* VIEW 1: TRADITIONAL INTERCONNECTED DRAGGABLE NETWORK GRAPH */
            <div
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest("[data-graph-node]")) return;
                dragRef.current = {
                  kind: "pan",
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: pan.x,
                  origY: pan.y,
                  moved: false,
                };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={onCanvasPointerMove}
              onPointerUp={onCanvasPointerUp}
              className="relative w-full h-[640px] select-none cursor-grab active:cursor-grabbing overflow-hidden"
            >
              <div
                className="absolute inset-0 origin-center"
                style={{
                  transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                }}
              >
                {/* Live Curved SVG Edges */}
                <svg className="absolute inset-0 w-[1200px] h-[760px] pointer-events-none overflow-visible">
                  {graph.edges.map((edge) => {
                    const sp = netPos[edge.source];
                    const tp = netPos[edge.target];
                    if (!sp || !tp) return null;
                    const x1 = sp.x + netNodeW / 2;
                    const y1 = sp.y + netNodeH / 2;
                    const x2 = tp.x + netNodeW / 2;
                    const y2 = tp.y + netNodeH / 2;
                    const mx = (x1 + x2) / 2;
                    const my = (y1 + y2) / 2 - 22;
                    const d = `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`;
                    const isLit = !highlight.active || highlight.edgeIds.has(edge.id);
                    return (
                      <path
                        key={edge.id}
                        d={d}
                        fill="none"
                        stroke={highlight.active && isLit ? accentHex : "rgba(255,255,255,0.22)"}
                        strokeWidth={highlight.active && isLit ? 2.2 : 1}
                        strokeOpacity={highlight.active ? (isLit ? 0.92 : 0.05) : 0.25}
                      />
                    );
                  })}
                </svg>

                {/* Draggable Rounded Node Cards */}
                {graph.nodes.map((node) => {
                  const pos = netPos[node.id];
                  if (!pos) return null;
                  const isSel = selectedNodeId === node.id;
                  const isInChain = !highlight.active || highlight.nodeIds.has(node.id);
                  const isTagHit = Boolean(activeTag) && node.tags.includes(activeTag!);
                  const cm =
                    node.channel && CHANNEL_META[node.channel as ContentChannel]
                      ? CHANNEL_META[node.channel as ContentChannel]
                      : null;

                  return (
                    <div
                      key={node.id}
                      data-graph-node
                      onMouseEnter={() => setHoveredNodeId(node.id)}
                      onMouseLeave={() => setHoveredNodeId(null)}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        dragRef.current = {
                          kind: "node",
                          nodeId: node.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          origX: pos.x,
                          origY: pos.y,
                          moved: false,
                        };
                        e.currentTarget.parentElement?.parentElement?.setPointerCapture(
                          e.pointerId
                        );
                      }}
                      className="absolute rounded-2xl px-3.5 py-2 border cursor-grab active:cursor-grabbing flex flex-col justify-center transition-opacity duration-150"
                      style={{
                        left: `${pos.x}px`,
                        top: `${pos.y}px`,
                        width: `${netNodeW}px`,
                        height: `${netNodeH}px`,
                        opacity: isInChain ? 1 : 0.14,
                        backgroundColor: isSel ? "#191E2A" : "#11151E",
                        borderColor: isSel
                          ? "#F5C518"
                          : isTagHit
                          ? accentHex
                          : "rgba(255,255,255,0.12)",
                        boxShadow: isTagHit
                          ? `0 0 24px ${accentHex}40`
                          : isSel
                          ? "0 0 24px rgba(245,197,24,0.32)"
                          : "0 8px 24px rgba(0,0,0,0.4)",
                      }}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className="text-[9px] font-mono uppercase truncate"
                          style={{ color: cm ? cm.color : "#8A90A0" }}
                        >
                          {node.kind === "schedule"
                            ? `${cm?.short || "sched"} · W${node.sublabel.slice(1, 2)}`
                            : node.kind}
                        </span>
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            node.status === "brand_checked" || node.status === "ready"
                              ? "bg-emerald-400"
                              : node.status === "stale"
                              ? "bg-orange-400"
                              : "bg-zinc-600"
                          }`}
                        />
                      </div>
                      <div className="text-xs font-semibold text-white truncate mt-0.5">
                        {node.label}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* VIEW 2: CLEAR 3-COLUMN STRUCTURED GRAPH */
            <div className="overflow-x-auto">
              <div
                className="relative mx-auto"
                style={{ width: `${structCanvasW}px`, height: `${structuredLayout.height}px` }}
              >
                {[
                  { x: structColX[0], title: "01 · IDENTITY & WIKI" },
                  { x: structColX[1], title: "02 · STRATEGY" },
                  { x: structColX[2], title: "03 · SCHEDULE" },
                ].map((c) => (
                  <div
                    key={c.title}
                    className="absolute top-4 text-[10px] font-mono uppercase tracking-[0.18em] text-zinc-500"
                    style={{ left: `${c.x}px`, width: `${structNodeW}px` }}
                  >
                    {c.title}
                  </div>
                ))}

                <svg
                  width={structCanvasW}
                  height={structuredLayout.height}
                  className="absolute inset-0 pointer-events-none"
                >
                  {graph.edges.map((edge) => {
                    const sp = structuredLayout.positions[edge.source];
                    const tp = structuredLayout.positions[edge.target];
                    if (!sp || !tp) return null;
                    const same = Math.abs(sp.x - tp.x) < 20;
                    let d: string;
                    if (same) {
                      d = `M ${sp.x} ${sp.y + structNodeH / 2} C ${sp.x - 24} ${sp.y + structNodeH / 2}, ${sp.x - 24} ${tp.y + structNodeH / 2}, ${sp.x} ${tp.y + structNodeH / 2}`;
                    } else {
                      const fwd = sp.x < tp.x;
                      const x1 = fwd ? sp.x + structNodeW : sp.x;
                      const x2 = fwd ? tp.x : tp.x + structNodeW;
                      const mid = (x1 + x2) / 2;
                      d = `M ${x1} ${sp.y + structNodeH / 2} C ${mid} ${sp.y + structNodeH / 2}, ${mid} ${tp.y + structNodeH / 2}, ${x2} ${tp.y + structNodeH / 2}`;
                    }
                    const isLit = !highlight.active || highlight.edgeIds.has(edge.id);
                    return (
                      <path
                        key={edge.id}
                        d={d}
                        fill="none"
                        stroke={highlight.active && isLit ? accentHex : "rgba(255,255,255,0.22)"}
                        strokeWidth={highlight.active && isLit ? 2 : 1}
                        strokeOpacity={highlight.active ? (isLit ? 0.9 : 0.06) : 0.25}
                      />
                    );
                  })}
                </svg>

                {graph.nodes.map((node) => {
                  const pos = structuredLayout.positions[node.id];
                  if (!pos) return null;
                  const isSel = selectedNodeId === node.id;
                  const isInChain = !highlight.active || highlight.nodeIds.has(node.id);
                  const isTagHit = Boolean(activeTag) && node.tags.includes(activeTag!);
                  const cm =
                    node.channel && CHANNEL_META[node.channel as ContentChannel]
                      ? CHANNEL_META[node.channel as ContentChannel]
                      : null;

                  return (
                    <button
                      key={node.id}
                      type="button"
                      onMouseEnter={() => setHoveredNodeId(node.id)}
                      onMouseLeave={() => setHoveredNodeId(null)}
                      onClick={() => openInspector(node)}
                      className="absolute text-left rounded-xl px-3 py-2 border transition cursor-pointer flex flex-col justify-center"
                      style={{
                        left: `${pos.x}px`,
                        top: `${pos.y}px`,
                        width: `${structNodeW}px`,
                        height: `${structNodeH}px`,
                        opacity: isInChain ? 1 : 0.14,
                        backgroundColor: isSel ? "#191E2A" : "#11151E",
                        borderColor: isSel
                          ? "#F5C518"
                          : isTagHit
                          ? accentHex
                          : "rgba(255,255,255,0.1)",
                      }}
                    >
                      <span
                        className="text-[9px] font-mono uppercase truncate"
                        style={{ color: cm ? cm.color : "#8A90A0" }}
                      >
                        {node.sublabel}
                      </span>
                      <span className="text-xs font-semibold text-white truncate mt-0.5">
                        {node.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Minimal Right Node Inspector */}
        {selectedNode && (
          <div className="xl:col-span-4 rounded-2xl bg-[#10131B] border border-white/[0.12] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.07]">
              <div>
                <span className="text-[10px] font-mono uppercase text-amber-400">
                  {selectedNode.kind} · {selectedNode.id}
                </span>
                <h3 className="text-sm font-bold text-white mt-0.5">Node Inspector</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 font-semibold text-white"
              />
              {(selectedNode.kind === "schedule" || selectedNode.kind === "wiki") && (
                <input
                  value={editHook}
                  onChange={(e) => setEditHook(e.target.value)}
                  placeholder="Summary / Hook"
                  className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-zinc-200"
                />
              )}
              <textarea
                rows={5}
                value={editBody}
                onChange={(e) => setEditBody(e.target.value)}
                className="w-full rounded-xl bg-black/50 border border-white/[0.1] p-2.5 font-mono text-zinc-200"
              />
              <input
                value={editTags}
                onChange={(e) => setEditTags(e.target.value)}
                placeholder="tags (comma-separated)"
                className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 font-mono text-amber-300"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-2 border-t border-white/[0.07]">
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveNode}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 text-zinc-950 font-bold text-xs cursor-pointer"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save
              </button>

              {(selectedNode.kind === "schedule" || selectedNode.kind === "wiki") && (
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={async () => {
                    setBusyAction("regen");
                    try {
                      onUpdated(
                        await regenerateComponentApi(brand.id, {
                          kind: selectedNode.kind === "schedule" ? "schedule_item" : "wiki_page",
                          target_id: selectedNode.id,
                        })
                      );
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] text-xs text-zinc-200 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busyAction === "regen" ? "animate-spin" : ""}`} />
                  Refresh
                </button>
              )}

              {selectedSchedule && (
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={async () => {
                    setBusyAction("gen");
                    try {
                      onUpdated(await generateScheduleItemApi(brand.id, selectedSchedule.id));
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-400 text-zinc-950 font-bold text-xs cursor-pointer"
                >
                  {busyAction === "gen" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  Generate
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-3 text-[11px] font-mono">
              {selectedNode.kind === "wiki" && (
                <button
                  type="button"
                  onClick={() => onJumpToWiki(selectedNode.id)}
                  className="inline-flex items-center gap-1 text-amber-400 cursor-pointer"
                >
                  <BookOpen className="w-3 h-3" /> Open Wiki →
                </button>
              )}
              {selectedSchedule && (
                <button
                  type="button"
                  onClick={() => onJumpToSchedule(selectedSchedule.id)}
                  className="inline-flex items-center gap-1 text-amber-400 cursor-pointer"
                >
                  <Calendar className="w-3 h-3" /> Open Calendar →
                </button>
              )}
              {selectedSchedule?.draft?.reel_id && (
                <Link
                  href={`/vectorreel/r/${selectedSchedule.draft.reel_id}`}
                  className="inline-flex items-center gap-1 text-emerald-400"
                >
                  VectorReel <ArrowUpRight className="w-3 h-3" />
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
