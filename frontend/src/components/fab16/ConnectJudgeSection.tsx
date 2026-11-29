"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  KeyRound,
  Loader2,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
} from "lucide-react";
import {
  BrandBrain,
  BrandFitVerdict,
  ContentChannel,
  FAB16_API_BASE,
  McpApiKeyRecord,
  callMcpRpc,
  createLearningPatchApi,
  createMcpKeyApi,
  fetchBrandExportText,
  fetchMcpKeysApi,
  judgeBrandFitApi,
  revokeMcpKeyApi,
} from "../../lib/fab16Api";

interface ConnectJudgeSectionProps {
  brand: BrandBrain;
  onUpdated: (b: BrandBrain) => void;
  onJumpToWiki: (wikiId: string) => void;
}

const MCP_TEST_PRESETS = (brandId: string) => [
  {
    label: "get_brand_context",
    tool: "get_brand_context",
    args: { brand_id: brandId, task: "short-form explainer video", channel: "vectorreel" },
  },
  {
    label: "analyze_competitors",
    tool: "analyze_competitors",
    args: { query: "developer observability tools", brand_id: brandId },
  },
  {
    label: "generate_content_batch (W1)",
    tool: "generate_content_batch",
    args: { brand_id: brandId, scope: "week", week: 1 },
  },
  {
    label: "list_generated_content",
    tool: "list_generated_content",
    args: { brand_id: brandId },
  },
  {
    label: "query_knowledge_graph",
    tool: "query_knowledge_graph",
    args: { brand_id: brandId },
  },
];

export default function ConnectJudgeSection({
  brand,
  onUpdated,
  onJumpToWiki,
}: ConnectJudgeSectionProps) {
  // Brand Taste Judge state
  const [sampleText, setSampleText] = useState(
    `🚀 Excited to announce our game-changer AI platform! Unlock the power of seamless synergy today and supercharge your workflow! Agree? 👇`
  );
  const [judgeChannel, setJudgeChannel] = useState<ContentChannel>("linkedin");
  const [judging, setJudging] = useState(false);
  const [verdict, setVerdict] = useState<BrandFitVerdict | null>(null);
  const [savingLearning, setSavingLearning] = useState(false);
  const [learningSaved, setLearningSaved] = useState(false);

  // MCP live tester & export state
  const presets = MCP_TEST_PRESETS(brand.id);
  const [selectedTool, setSelectedTool] = useState(presets[0].tool);
  const [mcpArgsText, setMcpArgsText] = useState(
    JSON.stringify(presets[0].args, null, 2)
  );
  const [mcpRunning, setMcpRunning] = useState(false);
  const [mcpOutput, setMcpOutput] = useState<string>("");
  const [exportPreview, setExportPreview] = useState<{ fmt: string; text: string } | null>(
    null
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Scoped MCP API Keys state
  const [mcpKeys, setMcpKeys] = useState<McpApiKeyRecord[]>([]);
  const [newKeyName, setNewKeyName] = useState("");
  const [creatingKey, setCreatingKey] = useState(false);
  const [newlyMintedKey, setNewlyMintedKey] = useState<string | null>(null);

  useEffect(() => {
    fetchMcpKeysApi()
      .then((rows) => setMcpKeys(rows))
      .catch(() => {});
  }, []);

  const handleCreateMcpKey = async () => {
    setCreatingKey(true);
    try {
      const res = await createMcpKeyApi(newKeyName.trim() || "Cursor / Claude MCP");
      setNewlyMintedKey(res.key);
      setMcpKeys((prev) => [res.record, ...prev]);
      setNewKeyName("");
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeMcpKey = async (keyId: string) => {
    await revokeMcpKeyApi(keyId);
    setMcpKeys((prev) => prev.filter((k) => k.id !== keyId));
  };

  const mcpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        fab16: {
          url: `${FAB16_API_BASE}/mcp`,
          transport: "streamable-http",
          headers: {
            Authorization: `Bearer ${newlyMintedKey || "<YOUR_FAB16_MCP_KEY>"}`,
          },
        },
      },
    },
    null,
    2
  );

  const handleJudge = async () => {
    if (!sampleText.trim()) return;
    setJudging(true);
    setLearningSaved(false);
    try {
      const res = await judgeBrandFitApi(brand.id, {
        content: sampleText.trim(),
        channel: judgeChannel,
        include_rewrite: true,
      });
      setVerdict(res);
    } finally {
      setJudging(false);
    }
  };

  const handleSaveLearning = async () => {
    if (!verdict?.proposed_learning) return;
    setSavingLearning(true);
    try {
      const updated = await createLearningPatchApi(brand.id, {
        title: verdict.proposed_learning.slice(0, 90),
        addition_md: `\n### Taste Judge Learning\n- ${verdict.proposed_learning}`,
        target_wiki_id: verdict.wiki_citations[0] || "wiki:voice-and-language",
        reason: `Promoted from Brand Taste Judge (score ${verdict.score}/10 · ${verdict.escalation})`,
        tags: ["taste-learning", judgeChannel],
      });
      onUpdated(updated);
      setLearningSaved(true);
    } finally {
      setSavingLearning(false);
    }
  };

  const handleRunMcp = async () => {
    setMcpRunning(true);
    try {
      const parsedArgs = JSON.parse(mcpArgsText || "{}");
      const res = await callMcpRpc("tools/call", {
        name: selectedTool,
        arguments: parsedArgs,
      });
      setMcpOutput(JSON.stringify(res, null, 2));
    } catch (err) {
      setMcpOutput(
        JSON.stringify(
          { error: err instanceof Error ? err.message : "MCP call failed" },
          null,
          2
        )
      );
    } finally {
      setMcpRunning(false);
    }
  };

  const handleLoadExport = async (fmt: "skill" | "tokens" | "wiki") => {
    const text = await fetchBrandExportText(brand.id, fmt);
    setExportPreview({ fmt, text });
  };

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* Left: Two-Layer Brand Taste Judge & Learn-Back Loop */}
      <div className="xl:col-span-6 rounded-2xl bg-[#10131B] border border-white/[0.08] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-400" />
            <div>
              <h3 className="text-sm font-bold text-white">
                Two-Layer Brand Taste Judge
              </h3>
              <p className="text-[11px] text-zinc-400">
                Layer 1: exact banned phrases &amp; channel rules · Layer 2: Gemini 4 Neon taste judgment + human escalation
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={judgeChannel}
            onChange={(e) => setJudgeChannel(e.target.value as ContentChannel)}
            className="rounded-xl bg-black/50 border border-white/[0.1] px-3 py-1.5 text-xs text-white"
          >
            <option value="linkedin" className="bg-zinc-900">LinkedIn</option>
            <option value="x_thread" className="bg-zinc-900">X Thread</option>
            <option value="reddit" className="bg-zinc-900">Reddit</option>
            <option value="vectorreel" className="bg-zinc-900">Reels &amp; Shorts Script</option>
            <option value="ig_carousel" className="bg-zinc-900">IG Carousel</option>
            <option value="article" className="bg-zinc-900">Article</option>
          </select>

          <button
            type="button"
            onClick={() =>
              setSampleText(
                `🚀 Excited to announce our game-changer solution! Check out our link to supercharge your workflow with seamless synergy. Agree? 👇`
              )
            }
            className="px-2.5 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-[11px] text-rose-300 hover:bg-rose-500/20 cursor-pointer"
          >
            Test Off-Brand AI Slop
          </button>

          {brand.tokens.voice.sample_paragraph && (
            <button
              type="button"
              onClick={() => setSampleText(brand.tokens.voice.sample_paragraph)}
              className="px-2.5 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
            >
              Test On-Brand Sample
            </button>
          )}
        </div>

        <textarea
          rows={4}
          value={sampleText}
          onChange={(e) => setSampleText(e.target.value)}
          placeholder="Paste any draft copy, landing headline, or post to audit against this Brand Brain..."
          className="w-full rounded-xl bg-black/50 border border-white/[0.1] p-3 text-xs text-zinc-100 leading-relaxed focus:border-amber-400 focus:outline-none"
        />

        <button
          type="button"
          disabled={judging || !sampleText.trim()}
          onClick={handleJudge}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs transition disabled:opacity-45 cursor-pointer"
        >
          {judging ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Running Deterministic + Gemini 4 Neon Taste Audit...
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              Audit Against {brand.name} Brand Brain
            </>
          )}
        </button>

        {verdict && (
          <div className="rounded-2xl bg-black/45 border border-white/[0.1] p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono uppercase font-bold ${
                      verdict.escalation === "auto_pass"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : verdict.escalation === "needs_human_taste"
                        ? "bg-amber-400/20 text-amber-300"
                        : "bg-rose-500/20 text-rose-300"
                    }`}
                  >
                    {verdict.escalation === "needs_human_taste"
                      ? "Escalated: Needs Human Taste Call"
                      : verdict.escalation.replace(/_/g, " ")}
                  </span>
                </div>
                <p className="text-xs font-semibold text-white mt-1.5">
                  {verdict.verdict}
                </p>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  {verdict.escalation_reason}
                </p>
              </div>
              <div className="w-14 h-14 rounded-2xl bg-amber-400 text-zinc-950 flex flex-col items-center justify-center shrink-0">
                <span className="text-lg font-bold leading-none">
                  {verdict.score.toFixed(1)}
                </span>
                <span className="text-[9px] font-mono opacity-75">/10</span>
              </div>
            </div>

            {/* Deterministic Layer 1 Checks */}
            <div className="space-y-1.5">
              {verdict.deterministic_checks.map((dc, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-lg bg-white/[0.03]"
                >
                  <span className="inline-flex items-center gap-1.5 text-zinc-200">
                    {dc.passed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                    )}
                    {dc.rule}
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400">
                    {dc.detail}
                  </span>
                </div>
              ))}
            </div>

            {/* Wiki Citations */}
            {verdict.wiki_citations.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-mono text-zinc-500">Cited:</span>
                {verdict.wiki_citations.map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => onJumpToWiki(w)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-400/15 text-[10px] font-mono text-amber-300 cursor-pointer"
                  >
                    <BookOpen className="w-2.5 h-2.5" /> [[{w.replace("wiki:", "")}]]
                  </button>
                ))}
              </div>
            )}

            {/* Suggested On-Brand Rewrite */}
            {verdict.suggested_rewrite && (
              <div className="rounded-xl bg-emerald-500/[0.07] border border-emerald-500/25 p-3 space-y-1.5">
                <span className="text-[10px] font-mono uppercase text-emerald-400">
                  On-Brand Rewrite
                </span>
                <p className="text-xs text-emerald-100 leading-relaxed whitespace-pre-wrap">
                  {verdict.suggested_rewrite}
                </p>
              </div>
            )}

            {/* Closed-Loop Learn-Back to Brand Wiki */}
            {verdict.proposed_learning && (
              <div className="pt-2 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-zinc-300 flex-1">
                  <strong className="text-amber-300">Proposed Learning:</strong>{" "}
                  {verdict.proposed_learning}
                </p>
                <button
                  type="button"
                  disabled={savingLearning || learningSaved}
                  onClick={handleSaveLearning}
                  className="px-3 py-1.5 rounded-lg bg-white text-zinc-950 text-[11px] font-bold hover:bg-amber-300 cursor-pointer disabled:opacity-50"
                >
                  {learningSaved
                    ? "Queued in Wiki Patches ✓"
                    : savingLearning
                    ? "Saving..."
                    : "Save to Brand Wiki"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right: Live MCP Server + Agent Skill/Token Exports */}
      <div className="xl:col-span-6 space-y-5">
        {/* MCP Server Config + Live Tester */}
        <div className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-sky-400" />
              <div>
                <h3 className="text-sm font-bold text-white">
                  Live Fab16 MCP Control Server
                </h3>
                <p className="text-[11px] font-mono text-sky-300/90">
                  {FAB16_API_BASE}/mcp · 21 full-control tools · live SSE sync
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => copyText("mcp", mcpConfigSnippet)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-[11px] text-zinc-200 cursor-pointer"
            >
              {copiedKey === "mcp" ? (
                <Check className="w-3 h-3 text-emerald-400" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              Copy Config
            </button>
          </div>

          <pre className="rounded-xl bg-black/50 border border-white/[0.07] p-3 text-[11px] font-mono text-zinc-300 overflow-x-auto">
            {mcpConfigSnippet}
          </pre>

          {/* Scoped MCP API Keys */}
          <div className="space-y-2.5 pt-2 border-t border-white/[0.07]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-zinc-400">
                <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                Scoped MCP API Keys ({mcpKeys.length})
              </div>
              <span className="text-[10px] text-zinc-500">
                Works with Claude, Cursor, Windsurf &amp; remote agents
              </span>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="Key label (e.g. Claude Desktop, CI Bot)"
                className="flex-1 h-8 rounded-xl bg-black/50 border border-white/[0.1] px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="button"
                disabled={creatingKey}
                onClick={handleCreateMcpKey}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                {creatingKey ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Plus className="w-3 h-3" />
                )}
                New Key
              </button>
            </div>

            {newlyMintedKey && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-mono uppercase text-emerald-300">
                    Copy now — shown once (auto-filled in config above)
                  </div>
                  <div className="text-[11px] font-mono text-white truncate">
                    {newlyMintedKey}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText("newkey", newlyMintedKey)}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-400 text-zinc-950 text-[11px] font-bold cursor-pointer"
                >
                  {copiedKey === "newkey" ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  Copy
                </button>
              </div>
            )}

            {mcpKeys.length > 0 && (
              <div className="space-y-1.5 max-h-32 overflow-y-auto">
                {mcpKeys.map((k) => (
                  <div
                    key={k.id}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-black/40 border border-white/[0.06] text-[11px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium text-zinc-200 truncate">{k.name}</span>
                      <span className="font-mono text-zinc-500 text-[10px]">{k.prefix}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRevokeMcpKey(k.id)}
                      className="inline-flex items-center gap-1 text-[10px] text-zinc-400 hover:text-rose-400 transition cursor-pointer shrink-0"
                      title="Revoke API key"
                    >
                      <Trash2 className="w-3 h-3" />
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Interactive MCP Tool Runner */}
          <div className="space-y-2.5 pt-2 border-t border-white/[0.07]">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-zinc-400">
              <Terminal className="w-3.5 h-3.5 text-amber-400" />
              Live MCP JSON-RPC Sandbox (try a real tool call)
            </div>

            <div className="flex flex-wrap gap-1.5">
              {presets.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setSelectedTool(p.tool);
                    setMcpArgsText(JSON.stringify(p.args, null, 2));
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-mono border cursor-pointer ${
                    selectedTool === p.tool
                      ? "bg-sky-400/20 border-sky-400/50 text-sky-200"
                      : "bg-black/35 border-white/[0.08] text-zinc-400 hover:text-white"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              value={mcpArgsText}
              onChange={(e) => setMcpArgsText(e.target.value)}
              className="w-full rounded-xl bg-black/50 border border-white/[0.1] p-2.5 text-[11px] font-mono text-sky-200 focus:outline-none"
            />

            <button
              type="button"
              disabled={mcpRunning}
              onClick={handleRunMcp}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-zinc-950 font-bold text-xs cursor-pointer disabled:opacity-45"
            >
              {mcpRunning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
              Execute MCP Tool (`{selectedTool}`)
            </button>

            {mcpOutput && (
              <pre className="rounded-xl bg-black/60 border border-white/[0.08] p-3 text-[10px] font-mono text-emerald-300 max-h-52 overflow-auto">
                {mcpOutput}
              </pre>
            )}
          </div>
        </div>

        {/* Agent Exports: SKILL.md, tokens.json, wiki/index.md */}
        <div className="rounded-2xl bg-[#10131B] border border-white/[0.08] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white">
              Portable Agent Context Files (Compiled on Disk)
            </span>
            <div className="flex items-center gap-1.5">
              {(["skill", "tokens", "wiki"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => handleLoadExport(fmt)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-mono text-zinc-200 cursor-pointer"
                >
                  <Download className="w-3 h-3 text-amber-400" />
                  {fmt === "skill"
                    ? "SKILL.md"
                    : fmt === "tokens"
                    ? "tokens.json"
                    : "index.md"}
                </button>
              ))}
            </div>
          </div>

          {exportPreview && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                <span>Preview: {exportPreview.fmt}</span>
                <button
                  type="button"
                  onClick={() => copyText("export", exportPreview.text)}
                  className="text-amber-400 hover:underline cursor-pointer"
                >
                  {copiedKey === "export" ? "Copied ✓" : "Copy full file"}
                </button>
              </div>
              <pre className="rounded-xl bg-black/55 border border-white/[0.07] p-3 text-[10px] font-mono text-zinc-300 max-h-48 overflow-auto whitespace-pre-wrap">
                {exportPreview.text}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
