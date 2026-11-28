export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

export type ThemeId = "vox" | "kurzgesagt" | "swiss" | "startup";
export type ThemeChoice = "auto" | ThemeId;
export type ModeId = "explainer" | "launch" | "roast" | "news";
export type ModeChoice = "auto" | ModeId;
export type MoodId = "curious" | "cinematic" | "witty" | "conversational" | "bold";
export type MoodChoice = "auto" | MoodId;
export type VisualType = "drawing" | "chart" | "map" | "diagram";
export type AnimationStyle =
  | "photo_morph"
  | "draw_reveal"
  | "zoom_in"
  | "pan_drift"
  | "pop_in";
export type TransitionType =
  | "zoom_through"
  | "pan_left"
  | "morph_lift"
  | "wipe_reveal"
  | "cross_glide";
export type MotionAction =
  | "gentle_breathe"
  | "drive_glide"
  | "ring_vibrate"
  | "float_bob"
  | "pulse_beat"
  | "tilt_swing"
  | "launch_rise";
export type MotionIntensity = "subtle" | "moderate" | "energetic";
export type EffectOverlay =
  | "none"
  | "speed_lines"
  | "ring_waves"
  | "spark_pulse"
  | "shock_rings"
  | "orbit_stars";
export type ShotComposition =
  | "solo"
  | "duet_versus"
  | "orbit_companion"
  | "foreground_backdrop";
export type ThumbnailAspect = "9:16" | "4:5" | "1:1" | "16:9";

export interface ReviewIssue {
  scene_index: number | null;
  severity: "info" | "warn" | "fix";
  issue: string;
  suggestion: string;
  suggested_espresso_prompt?: string | null;
  auto_applied?: boolean;
}

export interface ReelReview {
  status: "pending" | "running" | "ready" | "error";
  score: number;
  verdict: string;
  visual_cohesion: string;
  pacing_note: string;
  transition_note: string;
  duration_ms: number;
  issues: ReviewIssue[];
}

export interface WordTiming {
  word: string;
  start_s: number;
  end_s: number;
}

export interface MapMarker {
  x_pct: number;
  y_pct: number;
  label?: string;
}

export interface ResearchSource {
  title: string;
  url: string;
  snippet: string;
}

export interface Scene {
  index: number;
  role: string;
  headline: string;
  narration: string;
  visual_type: VisualType;
  espresso_prompt: string;
  espresso_labels: boolean;
  espresso_photo: boolean;
  animation: AnimationStyle;
  motion_action?: MotionAction;
  motion_intensity?: MotionIntensity;
  effect_overlay?: EffectOverlay;
  composition?: ShotComposition;
  secondary_espresso_prompt?: string | null;
  transition_to_next?: TransitionType;
  visual_bridge?: string;
  stat_callout: string | null;
  voice_pace?: number;
  voice_energy?: number;
  voice_direction?: string;
  svg_url: string | null;
  secondary_svg_url?: string | null;
  raster_url?: string | null;
  map_markers?: MapMarker[];
  photo_url: string | null;
  audio_url: string | null;
  duration_s: number;
  start_s?: number;
  end_s?: number;
  word_timings: WordTiming[];
  asset_status: "pending" | "generating" | "ready" | "error";
  asset_error: string | null;
}

export interface ReelProject {
  id: string;
  created_at: string;
  topic: string;
  mode: ModeId;
  theme: ThemeId;
  mood?: MoodId;
  language: string;
  voice_id: string;
  voice_preset?: string;
  voice_speed_offset?: number;
  voice_energy_offset?: number;
  num_scenes: number;
  status:
    | "queued"
    | "researching"
    | "scripting"
    | "generating_assets"
    | "rendering_mp4"
    | "ready"
    | "error";
  progress_pct: number;
  progress_message: string;
  error: string | null;
  title: string;
  viral_hook: string;
  social_caption: string;
  hashtags: string[];
  sources: ResearchSource[];
  scenes: Scene[];
  total_duration_s: number;
  master_audio_url?: string | null;
  music_enabled?: boolean;
  music_track?: string | null;
  generate_thumbnail?: boolean;
  thumbnail_prompt?: string | null;
  thumbnail_headline?: string | null;
  thumbnail_url?: string | null;
  thumbnail_status?: "idle" | "generating" | "ready" | "error";
  thumbnail_error?: string | null;
  mp4_url: string | null;
  mp4_status: "idle" | "rendering" | "ready" | "error";
  mp4_error: string | null;
  review?: ReelReview | null;
  published_posts?: PublishedPostRecord[];
}

export interface PublishedPostRecord {
  zernio_post_id: string;
  status: string;
  mode: "publish_now" | "schedule" | "draft";
  platforms: string[];
  scheduled_for?: string | null;
  created_at: string;
  platform_urls?: Record<string, string>;
}

export interface ZernioPlatformMeta {
  id: string;
  name: string;
  short: string;
  color: string;
  supports_video: boolean;
  supports_text: boolean;
  available: boolean;
  note: string;
}

export interface ZernioAccount {
  id: string;
  platform: string;
  username: string;
  display_name: string;
  profile_picture?: string | null;
  is_active: boolean;
  profile_id: string;
}

export interface ZernioProfile {
  id: string;
  name: string;
  is_default: boolean;
  account_count: number;
}

export interface ZernioStatus {
  configured: boolean;
  error?: string;
  profile: ZernioProfile | null;
  accounts: ZernioAccount[];
  supported_platforms: ZernioPlatformMeta[];
  dashboard_url: string;
}

export interface ZernioPostPlatformStatus {
  platform: string;
  account_id: string;
  username: string;
  status: string;
  platform_post_id?: string | null;
  platform_post_url?: string | null;
  error_message?: string | null;
  published_at?: string | null;
}

export interface ZernioPost {
  id: string;
  title: string;
  content: string;
  status: string;
  scheduled_for?: string | null;
  timezone?: string;
  created_at?: string | null;
  updated_at?: string | null;
  media_items: { type?: string; url?: string }[];
  hashtags: string[];
  platforms: ZernioPostPlatformStatus[];
}

export interface MusicTrack {
  id: string;
  name: string;
  vibe: string;
  url: string;
}

export interface VoiceOption {
  uid: string;
  name: string;
  language: string;
  description: string;
}

export interface ThemeSpec {
  name: string;
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  accent_ink: string;
  border: string;
  caption_bg: string;
  caption_ink: string;
  caption_highlight: string;
}

export const MOODS: {
  id: MoodId;
  label: string;
  hint: string;
  defaultVoiceId: string;
}[] = [
  {
    id: "curious",
    label: "Curious",
    hint: "Inquisitive Vox-style wonder",
    defaultVoiceId: "2fVrabArxRdGtVgb",
  },
  {
    id: "cinematic",
    label: "Cinematic",
    hint: "Deep documentary gravity",
    defaultVoiceId: "POBHtemksfWQbng0",
  },
  {
    id: "witty",
    label: "Dry Wit",
    hint: "Understated British irony",
    defaultVoiceId: "m7fJRmVaJjG2TL1c",
  },
  {
    id: "conversational",
    label: "Podcast",
    hint: "Warm, human storyteller",
    defaultVoiceId: "ShNU5dzYbQnT1B5z",
  },
  {
    id: "bold",
    label: "Bold",
    hint: "Confident keynote momentum",
    defaultVoiceId: "MZWrEHL2Fe_uc2Rv",
  },
];

export const THEMES: Record<ThemeId, ThemeSpec> = {
  vox: {
    name: "Vox Editorial",
    bg: "#FBF3DC",
    surface: "#FFFFFF",
    ink: "#141413",
    muted: "#5C584F",
    accent: "#F5C518",
    accent_ink: "#141413",
    border: "#141413",
    caption_bg: "#141413",
    caption_ink: "#FFFFFF",
    caption_highlight: "#F5C518",
  },
  kurzgesagt: {
    name: "Midnight Neon",
    bg: "#0B1026",
    surface: "#F8FAFC",
    ink: "#F8FAFC",
    muted: "#94A3B8",
    accent: "#22D3EE",
    accent_ink: "#0B1026",
    border: "#38BDF8",
    caption_bg: "#11183A",
    caption_ink: "#F8FAFC",
    caption_highlight: "#22D3EE",
  },
  swiss: {
    name: "Swiss Red",
    bg: "#F4F3EE",
    surface: "#FFFFFF",
    ink: "#0A0A0A",
    muted: "#525252",
    accent: "#E63946",
    accent_ink: "#FFFFFF",
    border: "#0A0A0A",
    caption_bg: "#0A0A0A",
    caption_ink: "#FFFFFF",
    caption_highlight: "#E63946",
  },
  startup: {
    name: "Launch Dark",
    bg: "#09090B",
    surface: "#FFFFFF",
    ink: "#FAFAFA",
    muted: "#A1A1AA",
    accent: "#818CF8",
    accent_ink: "#09090B",
    border: "#27272A",
    caption_bg: "#18181B",
    caption_ink: "#FAFAFA",
    caption_highlight: "#34D399",
  },
};

export function mediaUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith("http")) return path;
  return `${API_BASE}${path}`;
}

export async function fetchVoices(refresh = false): Promise<{
  voices: VoiceOption[];
  default_voice_id: string;
}> {
  const res = await fetch(`${API_BASE}/api/voices${refresh ? "?refresh=1" : ""}`);
  if (!res.ok) throw new Error("Failed to load voices");
  return res.json();
}

export async function designVoiceApi(payload: {
  prompt: string;
  language: string;
  preview_text: string;
}): Promise<{ embedding_id: string; duration_s: number; audio_data_url: string }> {
  const res = await fetch(`${API_BASE}/api/voices/design`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Voice design failed" }));
    throw new Error(err.detail || "Voice design failed");
  }
  return res.json();
}

export async function promoteVoiceApi(payload: {
  embedding_id: string;
  name: string;
  description?: string;
}): Promise<{ uid: string; name: string }> {
  const res = await fetch(`${API_BASE}/api/voices/promote`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Failed to save voice" }));
    throw new Error(err.detail || "Failed to save voice");
  }
  return res.json();
}

export async function cloneVoiceApi(payload: {
  audio_b64: string;
  filename: string;
  language: string;
  name: string;
  description?: string;
}): Promise<{ uid: string; name: string }> {
  const res = await fetch(`${API_BASE}/api/voices/clone`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Voice cloning failed" }));
    throw new Error(err.detail || "Voice cloning failed");
  }
  return res.json();
}

export async function fetchReels(limit = 20): Promise<ReelProject[]> {
  const res = await fetch(`${API_BASE}/api/reels?limit=${limit}`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.reels || [];
}

export async function fetchReel(id: string): Promise<ReelProject> {
  const res = await fetch(`${API_BASE}/api/reels/${id}`);
  if (!res.ok) throw new Error("Reel not found");
  return res.json();
}

export async function fetchMusicTracks(): Promise<MusicTrack[]> {
  const res = await fetch(`${API_BASE}/api/music`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.tracks || [];
}

export async function updateReelMusicApi(
  reelId: string,
  payload: { music_enabled: boolean; music_track?: string | null }
): Promise<ReelProject> {
  const res = await fetch(`${API_BASE}/api/reels/${reelId}/music`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Failed to update music");
  return res.json();
}

export async function createReelApi(payload: {
  topic: string;
  mode: ModeChoice;
  theme: ThemeChoice;
  mood: MoodChoice;
  language: string;
  voice_id?: string | null;
  voice_speed_offset?: number;
  voice_energy_offset?: number;
  num_scenes: number;
  music_enabled?: boolean;
  music_track?: string | null;
  generate_thumbnail?: boolean;
  thumbnail_prompt?: string | null;
}): Promise<ReelProject> {
  const res = await fetch(`${API_BASE}/api/reels`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || "Failed to start reel generation");
  }
  return res.json();
}

export interface ThumbnailGeneratePayload {
  prompt?: string | null;
  topic?: string | null;
  headline?: string | null;
  theme?: ThemeChoice;
  mood?: MoodChoice;
  aspect_ratio?: ThumbnailAspect;
  include_text?: boolean;
  brand_context?: string | null;
}

export interface StandaloneThumbnailResult {
  id: string;
  thumbnail_url: string;
  model: string;
  subject: string;
  headline?: string | null;
  theme: ThemeId;
  mood: MoodId;
  aspect_ratio: ThumbnailAspect;
  width: number;
  height: number;
}

export async function updateReelThumbnailApi(
  reelId: string,
  payload: ThumbnailGeneratePayload
): Promise<ReelProject> {
  const res = await fetch(`${API_BASE}/api/reels/${reelId}/thumbnail`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Thumbnail generation failed" }));
    throw new Error(err.detail || "Thumbnail generation failed");
  }
  return res.json();
}

export async function generateStandaloneThumbnailApi(
  payload: ThumbnailGeneratePayload
): Promise<StandaloneThumbnailResult> {
  const res = await fetch(`${API_BASE}/api/thumbnails/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Thumbnail generation failed" }));
    throw new Error(err.detail || "Thumbnail generation failed");
  }
  return res.json();
}

export async function aiEditReelApi(
  reelId: string,
  payload: {
    prompt: string;
    current_timestamp_s: number;
    current_scene_index?: number;
  }
): Promise<{ reel: ReelProject; summary: string; edited_scenes: number[] }> {
  const res = await fetch(`${API_BASE}/api/reels/${reelId}/ai-edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "AI edit failed" }));
    throw new Error(err.detail || "AI edit failed");
  }
  return res.json();
}

export async function reviewReelApi(reelId: string): Promise<ReelProject> {
  const res = await fetch(`${API_BASE}/api/reels/${reelId}/review`, {
    method: "POST",
  });
  if (!res.ok) throw new Error("Review failed");
  return res.json();
}

export async function revoiceReelApi(
  reelId: string,
  payload: {
    mood: MoodId;
    voice_id?: string;
    rewrite_script?: boolean;
  }
): Promise<ReelProject> {
  const res = await fetch(`${API_BASE}/api/reels/${reelId}/revoice`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Tone switch failed" }));
    throw new Error(err.detail || "Tone switch failed");
  }
  return res.json();
}

export async function exportReelApi(
  reelId: string,
  opts?: { theme?: ThemeId; music_enabled?: boolean; music_track?: string | null }
): Promise<ReelProject> {
  const params = new URLSearchParams();
  if (opts?.theme) params.set("theme", opts.theme);
  if (typeof opts?.music_enabled === "boolean")
    params.set("music_enabled", String(opts.music_enabled));
  if (opts?.music_track) params.set("music_track", opts.music_track);
  const q = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${API_BASE}/api/reels/${reelId}/export${q}`, {
    method: "POST",
  });
  if (!res.ok) throw new Error("Failed to export MP4");
  return res.json();
}

export async function regenerateSceneApi(
  reelId: string,
  sceneIndex: number,
  payload: Partial<{
    headline: string;
    narration: string;
    espresso_prompt: string;
    visual_type: VisualType;
    espresso_photo: boolean;
    espresso_labels: boolean;
    animation: AnimationStyle;
    stat_callout: string;
    voice_pace: number;
    voice_energy: number;
    voice_direction: string;
  }>
): Promise<ReelProject> {
  const res = await fetch(
    `${API_BASE}/api/reels/${reelId}/scenes/${sceneIndex}/regenerate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) throw new Error("Failed to regenerate scene");
  return res.json();
}

// ─────────────────────────────────────────────────────────────────────────────
// Zernio Social Publishing API
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchZernioStatus(): Promise<ZernioStatus> {
  const res = await fetch(`${API_BASE}/api/zernio/status`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load Zernio status");
  return res.json();
}

export async function connectZernioPlatformApi(
  platform: string,
  redirectUrl?: string
): Promise<{ platform: string; profile_id: string; auth_url: string }> {
  const res = await fetch(`${API_BASE}/api/zernio/connect`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ platform, redirect_url: redirectUrl || null }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Failed to start OAuth connect" }));
    throw new Error(err.detail || "Failed to start OAuth connect");
  }
  return res.json();
}

export async function fetchZernioPosts(limit = 20): Promise<ZernioPost[]> {
  const res = await fetch(`${API_BASE}/api/zernio/posts?limit=${limit}`, {
    cache: "no-store",
  });
  if (!res.ok) return [];
  const data = await res.json();
  return data.posts || [];
}

export async function deleteZernioPostApi(postId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/zernio/posts/${postId}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Failed to delete post" }));
    throw new Error(err.detail || "Failed to delete post");
  }
}

export async function publishReelToZernioApi(
  reelId: string,
  payload: {
    platforms: { platform: string; account_id: string }[];
    caption?: string;
    title?: string;
    hashtags?: string[];
    mode: "publish_now" | "schedule" | "draft";
    scheduled_for?: string | null;
    timezone?: string;
    media_mode?: "video" | "thumbnail" | "none";
    include_music_credit?: boolean;
  }
): Promise<{ message: string; post: ZernioPost; reel: ReelProject }> {
  const res = await fetch(`${API_BASE}/api/reels/${reelId}/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Publish failed" }));
    throw new Error(err.detail || "Publish failed");
  }
  return res.json();
}

export async function publishBrandItemToZernioApi(
  brandId: string,
  itemId: string,
  payload: {
    platforms: { platform: string; account_id: string }[];
    content?: string;
    title?: string;
    mode: "publish_now" | "schedule" | "draft";
    scheduled_for?: string | null;
    timezone?: string;
    include_reel_video?: boolean;
  }
): Promise<{ message: string; post: ZernioPost }> {
  const res = await fetch(
    `${API_BASE}/api/brands/${brandId}/schedule/${itemId}/publish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Publish failed" }));
    throw new Error(err.detail || "Publish failed");
  }
  return res.json();
}

// ─────────────────────────────────────────────────────────────────────────────
// ClickHouse Cloud Real-Time Traction & Creative Analytics API
// ─────────────────────────────────────────────────────────────────────────────

export type AnalyticsEventType =
  | "page_view"
  | "reel_play"
  | "watch_25"
  | "watch_50"
  | "watch_100"
  | "mp4_download"
  | "thumbnail_download"
  | "share_click"
  | "music_swap"
  | "fullscreen_enter"
  | "ai_edit_applied"
  | "social_publish"
  | "caption_copy";

export interface AnalyticsBreakdownRow {
  key: string;
  reels: number;
  avg_review_score: number;
  plays: number;
  completions: number;
  completion_rate_pct: number;
  downloads: number;
  shares: number;
}

export interface AnalyticsTopReel {
  reel_id: string;
  title: string;
  theme: string;
  mood: string;
  mode: string;
  has_thumbnail: boolean;
  multi_object_scenes: number;
  review_score: number;
  plays: number;
  completions: number;
  downloads: number;
  shares: number;
}

export interface AnalyticsSpanRow {
  stage: string;
  calls: number;
  success_rate_pct: number;
  avg_ms: number;
  p95_ms: number;
}

export interface AnalyticsRecentEvent {
  ts: string;
  event_type: string;
  reel_id: string;
  theme: string;
  mood: string;
  watch_sec: number;
  meta: string;
}

export interface AnalyticsOverview {
  connected: boolean;
  error?: string;
  engine?: {
    host: string;
    database: string;
    version: string;
    tables: string[];
  };
  window_days?: number;
  kpis?: {
    page_views: number;
    unique_sessions: number;
    plays: number;
    watch_25: number;
    watch_50: number;
    completions: number;
    completion_rate_pct: number;
    mp4_downloads: number;
    thumbnail_downloads: number;
    shares: number;
    social_publishes: number;
    ai_edits: number;
    music_swaps: number;
    fullscreens: number;
    total_events: number;
    reels_generated: number;
    ready_reels: number;
    thumbnails_generated: number;
    multi_object_rate_pct: number;
    avg_review_score: number;
    avg_generation_s: number;
    avg_duration_s: number;
  };
  by_mood?: AnalyticsBreakdownRow[];
  by_theme?: AnalyticsBreakdownRow[];
  top_reels?: AnalyticsTopReel[];
  pipeline_spans?: AnalyticsSpanRow[];
  recent_events?: AnalyticsRecentEvent[];
}

function getAnalyticsSessionId(): string {
  if (typeof window === "undefined") return "";
  try {
    let sid = window.sessionStorage.getItem("vr_ch_sid");
    if (!sid) {
      sid = `s_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
      window.sessionStorage.setItem("vr_ch_sid", sid);
    }
    return sid;
  } catch {
    return "";
  }
}

export function trackAnalyticsEvent(payload: {
  event_type: AnalyticsEventType;
  reel?: ReelProject | null;
  reel_id?: string;
  watch_sec?: number;
  meta?: Record<string, unknown> | string;
}): void {
  if (typeof window === "undefined") return;
  const r = payload.reel;
  const body = JSON.stringify({
    event_type: payload.event_type,
    reel_id: payload.reel_id || r?.id || "",
    session_id: getAnalyticsSessionId(),
    theme: r?.theme || "",
    mood: r?.mood || "",
    mode: r?.mode || "",
    music_track: r?.music_track || "",
    has_thumbnail: Boolean(r?.thumbnail_url),
    watch_sec: payload.watch_sec || 0,
    meta: payload.meta || "",
  });
  fetch(`${API_BASE}/api/analytics/event`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {});
}

export async function fetchAnalyticsOverview(days = 30): Promise<AnalyticsOverview> {
  const res = await fetch(`${API_BASE}/api/analytics/overview?days=${days}`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Failed to load ClickHouse analytics");
  return res.json();
}
