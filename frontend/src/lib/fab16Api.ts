export const FAB16_API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

export type SectionStatus = "pending" | "generating" | "needs_review" | "ready" | "error";
export type WikiLayer = "identity" | "strategy" | "memory" | "sources";
export type ContentChannel = "vectorreel" | "x_thread" | "linkedin" | "reddit" | "article";
export type ContentStatus = "planned" | "generating" | "drafted" | "brand_checked" | "ready" | "stale";
export type EscalationLevel = "auto_pass" | "auto_fixable" | "needs_human_taste";
export type MoodId = "curious" | "cinematic" | "witty" | "conversational" | "bold";
export type ThemeId = "vox" | "kurzgesagt" | "swiss" | "startup";

export interface SectionState {
  status: SectionStatus;
  message: string;
  updated_at: string;
}

export interface BrandSections {
  identity: SectionState;
  wiki: SectionState;
  strategy: SectionState;
  schedule: SectionState;
  graph: SectionState;
}

export interface ColorRole {
  id: string;
  name: string;
  role: "canvas" | "surface" | "ink" | "muted" | "accent" | "secondary" | "border";
  hex: string;
  usage: string;
}

export interface TypographySpec {
  display_font: string;
  body_font: string;
  mono_font: string;
  scale_notes: string;
  casing_rule: string;
}

export interface MotionSonicSpec {
  motion_archetype: string;
  easing_curve: string;
  preferred_transition: string;
  voice_mood: MoodId;
  voice_id: string;
  voice_name: string;
  music_track: string;
  music_vibe: string;
  vectorreel_theme: ThemeId;
}

export interface VoiceLanguageSpec {
  archetype: string;
  tone_axes: Record<string, number>;
  signature_moves: string[];
  use_phrases: string[];
  banned_phrases: string[];
  sample_headline: string;
  sample_paragraph: string;
}

export interface AntiPattern {
  id: string;
  category: "visual" | "voice" | "strategy" | "channel";
  title: string;
  what_not_to_do: string;
  do_instead: string;
  source_note: string;
  tags: string[];
}

export interface TriageFinding {
  id: string;
  kind: "color" | "typography" | "voice" | "imagery" | "strategy";
  finding: string;
  verdict: "intentional_signal" | "accidental_shortcut" | "tension";
  recommendation: string;
  decision: "pending" | "keep" | "quarantine";
  target_wiki_id: string;
}

export interface BrandTokens {
  logo_mark_text: string;
  logo_svg?: string | null;
  tagline: string;
  positioning: string;
  one_liner: string;
  we_are: string[];
  we_are_never: string[];
  colors: ColorRole[];
  typography: TypographySpec;
  motion_sonic: MotionSonicSpec;
  voice: VoiceLanguageSpec;
  anti_patterns: AntiPattern[];
  triage_findings: TriageFinding[];
}

export interface WikiPage {
  id: string;
  slug: string;
  layer: WikiLayer;
  title: string;
  summary: string;
  content_md: string;
  tags: string[];
  links: string[];
  status: SectionStatus;
  updated_at: string;
  updated_by: string;
}

export interface WikiPatchProposal {
  id: string;
  target_wiki_id: string;
  title: string;
  reason: string;
  proposed_addition_md: string;
  proposed_tags: string[];
  source: "lint" | "judge" | "human_edit" | "mcp" | "triage";
  status: "pending" | "approved" | "rejected";
  created_at: string;
}

export interface AudienceSegment {
  id: string;
  name: string;
  role: string;
  cares_about: string[];
  scroll_triggers: string[];
  where_they_hang_out: string[];
  tags: string[];
  wiki_links: string[];
}

export interface ContentPillar {
  id: string;
  name: string;
  thesis: string;
  angle_examples: string[];
  proof_style: string;
  tags: string[];
  wiki_links: string[];
}

export interface ChannelPlaybook {
  id: string;
  channel: ContentChannel;
  label: string;
  cadence: string;
  posture: string;
  format_rules: string[];
  avoid_rules: string[];
  suggested_communities: string[];
  tags: string[];
  wiki_links: string[];
}

export interface BrandFitVerdict {
  score: number;
  escalation: EscalationLevel;
  escalation_reason: string;
  verdict: string;
  deterministic_checks: { rule: string; passed: boolean; detail: string }[];
  wiki_citations: string[];
  strengths: string[];
  drift_flags: string[];
  suggested_rewrite?: string | null;
  proposed_learning?: string | null;
}

export interface GeneratedDraft {
  headline: string;
  body: string;
  thread_posts: string[];
  subreddit?: string | null;
  cta: string;
  hashtags: string[];
  dna_trace: string[];
  reel_id?: string | null;
  generated_at: string;
}

export interface ScheduledContentItem {
  id: string;
  week: number;
  day_label: string;
  month_day: number;
  date_label: string;
  channel: ContentChannel;
  title: string;
  pillar_id: string;
  audience_id: string;
  tone: string;
  mood: MoodId;
  target_subreddit?: string | null;
  hook: string;
  generation_prompt: string;
  rationale: string;
  competitive_edge?: string;
  tags: string[];
  wiki_links: string[];
  status: ContentStatus;
  stale_reason?: string | null;
  draft?: GeneratedDraft | null;
  brand_fit?: BrandFitVerdict | null;
}

export interface CompetitorProfile {
  id: string;
  name: string;
  url?: string | null;
  positioning: string;
  winning_formats: string[];
  best_content_angles: string[];
  category_cliche: string;
  our_counter_angle: string;
  source_urls: string[];
  tags: string[];
}

export interface CompetitorAnalysisResponse {
  query: string;
  brand_name: string;
  category: string;
  whitespace_summary: string;
  top_demand_signals: string[];
  cliches_to_break: string[];
  competitors: CompetitorProfile[];
  sources: BrandSource[];
}

export interface GeneratedContentRecord {
  item_id: string;
  channel: ContentChannel;
  title: string;
  date_label: string;
  week: number;
  month_day: number;
  mood: MoodId;
  status: ContentStatus;
  tags: string[];
  wiki_links: string[];
  target_subreddit?: string | null;
  competitive_edge?: string;
  draft: GeneratedDraft;
  brand_fit?: BrandFitVerdict | null;
}

export interface Exemplar {
  id: string;
  title: string;
  channel: ContentChannel;
  excerpt: string;
  why_it_works: string;
  tags: string[];
  wiki_links: string[];
}

export interface BrandSource {
  id: string;
  kind: "url" | "description" | "notes" | "research";
  title: string;
  url?: string | null;
  excerpt: string;
  captured_at: string;
}

export interface WikiLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target_id: string;
  summary: string;
}

export interface BrandBrain {
  id: string;
  slug: string;
  name: string;
  domain_url?: string | null;
  category: string;
  created_at: string;
  updated_at: string;
  status: "building" | "ready" | "error";
  progress_pct: number;
  progress_message: string;
  error?: string | null;
  is_demo: boolean;
  sections: BrandSections;
  tokens: BrandTokens;
  wiki_pages: WikiPage[];
  pending_patches: WikiPatchProposal[];
  audiences: AudienceSegment[];
  pillars: ContentPillar[];
  channels: ChannelPlaybook[];
  competitors: CompetitorProfile[];
  schedule: ScheduledContentItem[];
  exemplars: Exemplar[];
  sources: BrandSource[];
  changelog: WikiLogEntry[];
}

export interface GraphNode {
  id: string;
  label: string;
  sublabel: string;
  kind: "identity" | "wiki" | "pillar" | "audience" | "channel" | "schedule" | "memory";
  column: number;
  status: string;
  channel?: string | null;
  tags: string[];
  accent?: string | null;
  ref_id: string;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
  tags: string[];
}

export interface TagSummary {
  tag: string;
  count: number;
  schedule_count: number;
  wiki_count: number;
}

export interface KnowledgeGraphPayload {
  brand_id: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  tags: TagSummary[];
  backlinks: Record<string, { id: string; label: string; kind: string; channel: string }[]>;
  filter?: {
    tag?: string;
    node_id?: string;
    matched_node_ids: string[];
    matched_schedule_ids: string[];
    matched_edge_ids: string[];
  };
}

export interface IntakeQuestionOption {
  id: string;
  label: string;
  preview: string;
  swatches: string[];
  hint: string;
}

export interface IntakeQuestion {
  id: string;
  kind: "voice_sample" | "visual_gravity" | "anti_cliche" | "channels" | "text";
  question: string;
  why_asking: string;
  multi_select: boolean;
  options: IntakeQuestionOption[];
}

export interface BlueprintPillarPreview {
  name: string;
  thesis: string;
  tags: string[];
}

export interface BlueprintAnglePreview {
  channel: ContentChannel;
  title: string;
  hook: string;
}

export interface BrandBlueprint {
  name: string;
  category: string;
  domain_url?: string | null;
  llm_take: string;
  tokens: BrandTokens;
  planned_pillars: BlueprintPillarPreview[];
  selected_channels: ContentChannel[];
  preview_angles: BlueprintAnglePreview[];
  competitors: CompetitorProfile[];
  whitespace_summary: string;
  extracted_live_colors: string[];
  research_summary: string;
  sources: BrandSource[];
  revision: number;
  adjustment_summary: string;
}

export interface IntakeAnalyzeResponse {
  inferred_name: string;
  inferred_category: string;
  input_richness: "rich" | "partial" | "sparse";
  needs_followup: boolean;
  summary: string;
  detected_url?: string | null;
  detected_colors: string[];
  questions: IntakeQuestion[];
}

export const CHANNEL_META: Record<
  ContentChannel,
  { label: string; short: string; color: string; bg: string }
> = {
  vectorreel: {
    label: "VectorReel 9:16",
    short: "Reel",
    color: "#F5C518",
    bg: "rgba(245, 197, 24, 0.14)",
  },
  x_thread: {
    label: "X Thread",
    short: "X",
    color: "#E4E4E7",
    bg: "rgba(228, 228, 231, 0.12)",
  },
  linkedin: {
    label: "LinkedIn",
    short: "LI",
    color: "#60A5FA",
    bg: "rgba(96, 165, 250, 0.14)",
  },
  reddit: {
    label: "Reddit",
    short: "r/",
    color: "#FB923C",
    bg: "rgba(251, 146, 60, 0.14)",
  },
  article: {
    label: "Editorial Article",
    short: "Art",
    color: "#34D399",
    bg: "rgba(52, 211, 153, 0.14)",
  },
};

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error(err.detail || `Request failed (${res.status})`);
  }
  return res.json();
}

export async function fetchBrands(): Promise<BrandBrain[]> {
  const res = await fetch(`${FAB16_API_BASE}/api/brands`, { cache: "no-store" });
  if (!res.ok) return [];
  const data = await res.json();
  return data.brands || [];
}

export async function fetchBrand(brandId: string): Promise<BrandBrain> {
  const res = await fetch(`${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}`, {
    cache: "no-store",
  });
  return handleJson<BrandBrain>(res);
}

export async function fetchBrandGraph(
  brandId: string,
  params?: { tag?: string; node_id?: string }
): Promise<KnowledgeGraphPayload> {
  const qs = new URLSearchParams();
  if (params?.tag) qs.set("tag", params.tag);
  if (params?.node_id) qs.set("node_id", params.node_id);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await fetch(
    `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/graph${suffix}`,
    { cache: "no-store" }
  );
  return handleJson<KnowledgeGraphPayload>(res);
}

export async function analyzeIntakeApi(payload: {
  input_text: string;
  url?: string;
}): Promise<IntakeAnalyzeResponse> {
  const res = await fetch(`${FAB16_API_BASE}/api/brands/intake/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<IntakeAnalyzeResponse>(res);
}

export async function draftBlueprintApi(payload: {
  name?: string;
  input_text: string;
  url?: string;
  answers?: Record<string, unknown>;
  selected_channels?: ContentChannel[];
}): Promise<BrandBlueprint> {
  const res = await fetch(`${FAB16_API_BASE}/api/brands/intake/blueprint`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<BrandBlueprint>(res);
}

export async function refineBlueprintApi(payload: {
  blueprint: BrandBlueprint;
  adjustment_prompt: string;
}): Promise<BrandBlueprint> {
  const res = await fetch(`${FAB16_API_BASE}/api/brands/intake/blueprint/refine`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<BrandBlueprint>(res);
}

export async function createBrandApi(payload: {
  name?: string;
  input_text: string;
  url?: string;
  answers?: Record<string, unknown>;
  selected_channels?: ContentChannel[];
  approved_blueprint?: BrandBlueprint;
}): Promise<BrandBrain> {
  const res = await fetch(`${FAB16_API_BASE}/api/brands`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<BrandBrain>(res);
}

export async function updateIdentityApi(
  brandId: string,
  payload: Record<string, unknown>
): Promise<BrandBrain> {
  const res = await fetch(`${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/identity`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<BrandBrain>(res);
}

export async function resolveTriageApi(
  brandId: string,
  triageId: string,
  decision: "keep" | "quarantine"
): Promise<BrandBrain> {
  const res = await fetch(
    `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/triage/${encodeURIComponent(triageId)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision }),
    }
  );
  return handleJson<BrandBrain>(res);
}

export async function updateWikiPageApi(
  brandId: string,
  wikiId: string,
  payload: Partial<{ title: string; summary: string; content_md: string; tags: string[] }>
): Promise<BrandBrain> {
  const res = await fetch(
    `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/wiki/${encodeURIComponent(wikiId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  return handleJson<BrandBrain>(res);
}

export async function instructWikiApi(
  brandId: string,
  payload: { instruction: string; target_wiki_id?: string; mode?: "apply" | "propose" }
): Promise<BrandBrain> {
  const res = await fetch(
    `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/wiki/instruct`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  return handleJson<BrandBrain>(res);
}

export async function lintWikiApi(brandId: string): Promise<BrandBrain> {
  const res = await fetch(
    `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/wiki/lint`,
    { method: "POST" }
  );
  return handleJson<BrandBrain>(res);
}

export async function resolvePatchApi(
  brandId: string,
  patchId: string,
  decision: "approve" | "reject"
): Promise<BrandBrain> {
  const res = await fetch(
    `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/patches/${encodeURIComponent(patchId)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision }),
    }
  );
  return handleJson<BrandBrain>(res);
}

export async function createLearningPatchApi(
  brandId: string,
  payload: {
    title: string;
    addition_md: string;
    target_wiki_id?: string;
    reason?: string;
    tags?: string[];
  }
): Promise<BrandBrain> {
  const res = await fetch(`${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/patches`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<BrandBrain>(res);
}

export async function upsertPillarApi(
  brandId: string,
  payload: Partial<ContentPillar> & { name: string; thesis: string }
): Promise<BrandBrain> {
  const res = await fetch(`${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/pillars`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<BrandBrain>(res);
}

export async function upsertScheduleItemApi(
  brandId: string,
  payload: Partial<ScheduledContentItem> & { title: string; channel: ContentChannel }
): Promise<BrandBrain> {
  const res = await fetch(`${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/schedule`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<BrandBrain>(res);
}

export async function deleteScheduleItemApi(brandId: string, itemId: string): Promise<BrandBrain> {
  const res = await fetch(
    `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/schedule/${encodeURIComponent(itemId)}`,
    { method: "DELETE" }
  );
  return handleJson<BrandBrain>(res);
}

export async function generateScheduleItemApi(
  brandId: string,
  itemId: string
): Promise<BrandBrain> {
  const res = await fetch(
    `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/schedule/${encodeURIComponent(itemId)}/generate`,
    { method: "POST" }
  );
  return handleJson<BrandBrain>(res);
}

export async function generateBatchApi(
  brandId: string,
  itemIds: string[]
): Promise<{ brand: BrandBrain; succeeded: string[]; failed: Record<string, string> }> {
  const res = await fetch(
    `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/schedule/generate-batch`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ item_ids: itemIds }),
    }
  );
  return handleJson(res);
}

export async function analyzeCompetitorsApi(payload: {
  query: string;
  url?: string;
}): Promise<CompetitorAnalysisResponse> {
  const res = await fetch(`${FAB16_API_BASE}/api/brands/competitors/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<CompetitorAnalysisResponse>(res);
}

export async function refreshBrandCompetitorsApi(
  brandId: string,
  query?: string
): Promise<BrandBrain> {
  const qs = query ? `?query=${encodeURIComponent(query)}` : "";
  const res = await fetch(
    `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/competitors/refresh${qs}`,
    { method: "POST" }
  );
  return handleJson<BrandBrain>(res);
}

export async function fetchGeneratedContentApi(
  brandId: string,
  channel?: string
): Promise<GeneratedContentRecord[]> {
  const qs = channel && channel !== "all" ? `?channel=${encodeURIComponent(channel)}` : "";
  const res = await fetch(
    `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/generated${qs}`,
    { cache: "no-store" }
  );
  const data = await handleJson<{ items: GeneratedContentRecord[] }>(res);
  return data.items || [];
}

export async function judgeBrandFitApi(
  brandId: string,
  payload: { content: string; channel: ContentChannel; include_rewrite?: boolean }
): Promise<BrandFitVerdict> {
  const res = await fetch(`${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/judge`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<BrandFitVerdict>(res);
}

export async function regenerateComponentApi(
  brandId: string,
  payload: {
    kind: "identity" | "wiki_page" | "strategy" | "schedule" | "pillar" | "schedule_item";
    target_id?: string;
    instruction?: string;
  }
): Promise<BrandBrain> {
  const res = await fetch(
    `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/regenerate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  return handleJson<BrandBrain>(res);
}

export async function fetchBrandExportText(
  brandId: string,
  fmt: "skill" | "tokens" | "wiki"
): Promise<string> {
  const res = await fetch(
    `${FAB16_API_BASE}/api/brands/${encodeURIComponent(brandId)}/export/${fmt}`,
    { cache: "no-store" }
  );
  if (!res.ok) throw new Error("Export failed");
  return res.text();
}

export async function callMcpRpc(method: string, params?: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(`${FAB16_API_BASE}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params: params || {} }),
  });
  return handleJson(res);
}
