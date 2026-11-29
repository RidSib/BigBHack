"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Bell,
  Check,
  CheckCheck,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Send,
  X,
} from "lucide-react";
import {
  ZernioPost,
  ZernioPostPlatformStatus,
  fetchZernioPosts,
  formatSocialPostUrl,
} from "../lib/api";

export const ZERNIO_PUBLISHED_EVENT = "fab16:zernio-published";

export function notifyZernioPublishStarted() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(ZERNIO_PUBLISHED_EVENT));
  }
}

const PLATFORM_META: Record<string, { label: string; color: string }> = {
  tiktok: { label: "TikTok", color: "#FF0050" },
  youtube: { label: "YouTube", color: "#FF0000" },
  instagram: { label: "Instagram", color: "#E1306C" },
  linkedin: { label: "LinkedIn", color: "#0A66C2" },
  twitter: { label: "X", color: "#E4E4E7" },
  threads: { label: "Threads", color: "#D4D4D8" },
  bluesky: { label: "Bluesky", color: "#38BDF8" },
  facebook: { label: "Facebook", color: "#1877F2" },
  pinterest: { label: "Pinterest", color: "#E60023" },
};

const READ_STORAGE_KEY = "fab16_publish_inbox_read_v1";

interface LiveToast {
  id: string;
  platform: string;
  username: string;
  title: string;
  status: "published" | "failed";
  url?: string | null;
  error?: string | null;
}

function isFutureScheduledOrDraft(post: ZernioPost): boolean {
  const ps = (post.status || "").toLowerCase();
  if (ps === "draft" || ps === "cancelled" || ps === "canceled") return true;
  if (ps === "scheduled") {
    // Only surface in the Publish Inbox once publishing actually begins or completes.
    const hasActiveOrDonePlatform = (post.platforms || []).some((p) =>
      ["publishing", "processing", "published", "failed"].includes(
        (p.status || "").toLowerCase()
      )
    );
    if (!hasActiveOrDonePlatform) return true;
  }
  return false;
}

function isPlatformInProgress(p: ZernioPostPlatformStatus, postStatus: string): boolean {
  const ps = (postStatus || "").toLowerCase();
  if (["scheduled", "draft", "published", "failed", "cancelled", "canceled"].includes(ps)) {
    return false;
  }
  const s = (p.status || "").toLowerCase();
  if (["published", "failed", "cancelled", "canceled", "draft", "scheduled"].includes(s)) {
    return false;
  }
  return true;
}

function isPostInProgress(post: ZernioPost): boolean {
  if (isFutureScheduledOrDraft(post)) return false;
  const ps = (post.status || "").toLowerCase();
  if (["publishing", "processing", "queued", "partial"].includes(ps)) return true;
  if (post.platforms.some((p) => isPlatformInProgress(p, ps))) return true;
  return false;
}

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  if (ms < 0) {
    const mins = Math.round(-ms / 60000);
    if (mins < 60) return `in ${mins}m`;
    const hrs = Math.round(mins / 60);
    if (hrs < 48) return `in ${hrs}h`;
    return new Date(iso).toLocaleDateString();
  }
  const secs = Math.floor(ms / 1000);
  if (secs < 45) return "just now";
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function formatElapsed(startIso?: string | null, endIso?: string | null): string | null {
  if (!startIso || !endIso) return null;
  const diffS = Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 1000);
  if (!Number.isFinite(diffS) || diffS < 1 || diffS > 3600) return null;
  if (diffS < 60) return `${diffS}s`;
  return `${Math.floor(diffS / 60)}m ${diffS % 60}s`;
}

function loadReadKeys(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(READ_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveReadKeys(keys: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    const arr = Array.from(keys).slice(-200);
    window.localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(arr));
  } catch {
    // ignore storage errors
  }
}

function platformKey(postId: string, p: ZernioPostPlatformStatus): string {
  return `${postId}:${p.platform}:${p.account_id || p.username}:${p.status}`;
}

export default function PublishInboxBell() {
  const [open, setOpen] = useState(false);
  const [posts, setPosts] = useState<ZernioPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [readKeys, setReadKeys] = useState<Set<string>>(() => loadReadKeys());
  const [toasts, setToasts] = useState<LiveToast[]>([]);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const prevStatusMapRef = useRef<Map<string, string>>(new Map());
  const initializedRef = useRef(false);
  const boostUntilRef = useRef<number>(0);

  const pushToast = useCallback((toast: LiveToast) => {
    setToasts((prev) => [toast, ...prev.filter((t) => t.id !== toast.id)].slice(0, 4));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== toast.id));
    }, 12000);
  }, []);

  const pollPosts = useCallback(
    async (manual = false) => {
      if (manual) setRefreshing(true);
      try {
        const list = await fetchZernioPosts(15);
        setPosts(list);

        const nextMap = new Map<string, string>();
        for (const post of list) {
          for (const p of post.platforms || []) {
            const idKey = `${post.id}:${p.platform}:${p.account_id || p.username}`;
            const st = (p.status || "").toLowerCase();
            nextMap.set(idKey, st);

            // Detect real-time transitions after initial baseline load -> fire live toast!
            if (initializedRef.current) {
              const prevSt = prevStatusMapRef.current.get(idKey);
              if (prevSt !== st && (st === "published" || st === "failed")) {
                pushToast({
                  id: `${idKey}:${st}`,
                  platform: p.platform,
                  username: p.username,
                  title: post.title || post.content.slice(0, 60) || "Untitled video",
                  status: st,
                  url: formatSocialPostUrl(p.platform, p.platform_post_url),
                  error: p.error_message,
                });
              }
            }
          }
        }

        // On very first visit ever (no stored read keys), don't overwhelm with old unread badges
        // except keep posts from the last 15 minutes highlighted as fresh!
        if (!initializedRef.current) {
          initializedRef.current = true;
          const existingRead = loadReadKeys();
          if (existingRead.size === 0) {
            const cutoff = Date.now() - 15 * 60 * 1000;
            const autoRead = new Set<string>();
            for (const post of list) {
              const t = new Date(post.updated_at || post.created_at || 0).getTime();
              if (t > 0 && t < cutoff) {
                for (const p of post.platforms || []) {
                  autoRead.add(platformKey(post.id, p));
                }
              }
            }
            if (autoRead.size > 0) {
              saveReadKeys(autoRead);
              setReadKeys(autoRead);
            }
          }
        }

        prevStatusMapRef.current = nextMap;
      } catch {
        // silent fail if Zernio isn't configured
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [pushToast]
  );

  // Initial fetch + listen for newly submitted Zernio publishes to trigger immediate fast polling!
  useEffect(() => {
    pollPosts(false);
    const onPublished = () => {
      // Fast-poll for 3 minutes after a publish so slower platforms like YouTube notify the instant they go live
      boostUntilRef.current = Date.now() + 3 * 60 * 1000;
      pollPosts(false);
    };
    window.addEventListener(ZERNIO_PUBLISHED_EVENT, onPublished);
    return () => window.removeEventListener(ZERNIO_PUBLISHED_EVENT, onPublished);
  }, [pollPosts]);

  // Only show live uploads and published/failed notifications — hide future scheduled posts until they actually post
  const inboxPosts = useMemo(
    () => posts.filter((post) => !isFutureScheduledOrDraft(post)),
    [posts]
  );

  const activeUploadCount = useMemo(() => {
    let count = 0;
    for (const post of inboxPosts) {
      for (const p of post.platforms || []) {
        if (isPlatformInProgress(p, post.status)) count += 1;
      }
    }
    return count;
  }, [inboxPosts]);

  const unreadTerminalKeys = useMemo(() => {
    const keys: string[] = [];
    for (const post of inboxPosts) {
      for (const p of post.platforms || []) {
        const st = (p.status || "").toLowerCase();
        if (st === "published" || st === "failed") {
          const k = platformKey(post.id, p);
          if (!readKeys.has(k)) keys.push(k);
        }
      }
    }
    return keys;
  }, [inboxPosts, readKeys]);

  const hasUnreadFailure = useMemo(() => {
    return inboxPosts.some((post) =>
      (post.platforms || []).some(
        (p) =>
          (p.status || "").toLowerCase() === "failed" &&
          !readKeys.has(platformKey(post.id, p))
      )
    );
  }, [inboxPosts, readKeys]);

  // Adaptive polling: every 4s while uploads are active/recently kicked off, every 25s when open/idle
  useEffect(() => {
    const isBoosted = Date.now() < boostUntilRef.current;
    const intervalMs = activeUploadCount > 0 || isBoosted ? 4000 : open ? 12000 : 25000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        pollPosts(false);
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [activeUploadCount, open, pollPosts]);

  // Close popover on outside click / Escape
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const markAllRead = () => {
    const next = new Set(readKeys);
    for (const post of posts) {
      for (const p of post.platforms || []) {
        const st = (p.status || "").toLowerCase();
        if (st === "published" || st === "failed") {
          next.add(platformKey(post.id, p));
        }
      }
    }
    saveReadKeys(next);
    setReadKeys(next);
  };

  const handleToggleOpen = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      pollPosts(true);
    }
  };

  const copyLink = async (url: string) => {
    await navigator.clipboard.writeText(url);
    setCopiedUrl(url);
    window.setTimeout(() => setCopiedUrl(null), 1600);
  };

  const unreadCount = unreadTerminalKeys.length;

  return (
    <>
      <div ref={containerRef} className="relative">
        <button
          type="button"
          onClick={handleToggleOpen}
          className={`relative inline-flex items-center justify-center h-8 sm:h-9 w-8 sm:w-9 rounded-xl border transition cursor-pointer ${
            open
              ? "bg-white/[0.14] border-amber-400/50 text-white"
              : activeUploadCount > 0
              ? "bg-amber-400/15 border-amber-400/40 text-amber-300 hover:bg-amber-400/25"
              : unreadCount > 0
              ? "bg-emerald-400/10 border-emerald-400/35 text-emerald-300 hover:bg-emerald-400/20"
              : "bg-white/[0.04] hover:bg-white/[0.1] border-white/[0.08] text-zinc-300 hover:text-white"
          }`}
          aria-label="Publish Inbox"
          title={
            activeUploadCount > 0
              ? `${activeUploadCount} upload${activeUploadCount === 1 ? "" : "s"} processing...`
              : unreadCount > 0
              ? `${unreadCount} new publish update${unreadCount === 1 ? "" : "s"}`
              : "Publish Inbox & Upload Status"
          }
        >
          {activeUploadCount > 0 ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Bell className="w-3.5 h-3.5" />
          )}

          {(activeUploadCount > 0 || unreadCount > 0) && (
            <span
              className={`absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-mono font-bold flex items-center justify-center ring-2 ring-[#0B0D11] ${
                activeUploadCount > 0
                  ? "bg-amber-400 text-zinc-950"
                  : hasUnreadFailure
                  ? "bg-rose-500 text-white"
                  : "bg-emerald-400 text-zinc-950"
              }`}
            >
              {activeUploadCount > 0 ? activeUploadCount : Math.min(9, unreadCount)}
            </span>
          )}
        </button>

        {/* Publish Inbox Dropdown */}
        {open && (
          <div className="absolute right-0 mt-2 z-50 w-[360px] sm:w-[420px] rounded-2xl bg-[#10131B] border border-white/[0.12] shadow-[0_28px_90px_rgba(0,0,0,0.85)] overflow-hidden">
            {/* Inbox Header */}
            <div className="px-4 py-3 border-b border-white/[0.08] bg-[#141824] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Send className="w-3.5 h-3.5 text-amber-400" />
                <h3 className="text-xs font-bold text-white">Publish Inbox</h3>
                {activeUploadCount > 0 ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/30 text-[10px] font-mono text-amber-300">
                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    {activeUploadCount} uploading
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-[10px] font-mono text-emerald-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    Live
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[10px] font-mono text-zinc-300 hover:text-white transition cursor-pointer"
                    title="Mark all as read"
                  >
                    <CheckCheck className="w-3 h-3 text-emerald-400" />
                    Read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => pollPosts(true)}
                  disabled={refreshing}
                  className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-zinc-400 hover:text-white transition cursor-pointer"
                  title="Refresh upload statuses"
                >
                  <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>

            {/* Post Status List */}
            <div className="max-h-[460px] overflow-y-auto divide-y divide-white/[0.06]">
              {loading && inboxPosts.length === 0 ? (
                <div className="py-10 flex flex-col items-center justify-center gap-2 text-zinc-500">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                  <span className="text-xs font-mono">Checking social uploads...</span>
                </div>
              ) : inboxPosts.length === 0 ? (
                <div className="py-10 px-6 text-center space-y-1.5">
                  <Bell className="w-5 h-5 text-zinc-600 mx-auto" />
                  <p className="text-xs font-semibold text-zinc-300">No live uploads yet</p>
                  <p className="text-[11px] text-zinc-500">
                    Future scheduled posts stay in your calendar until their posting time. Live
                    upload progress and direct video links appear here once a post starts publishing.
                  </p>
                </div>
              ) : (
                inboxPosts.map((post) => {
                  const inProgress = isPostInProgress(post);
                  const totalPlats = post.platforms.length;
                  const donePlats = post.platforms.filter(
                    (p) => (p.status || "").toLowerCase() === "published"
                  ).length;

                  return (
                    <div key={post.id} className="p-3.5 space-y-2.5 hover:bg-white/[0.015] transition">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">
                            {post.title || post.content.slice(0, 60) || "Untitled Post"}
                          </p>
                          <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
                            {formatRelativeTime(post.created_at || post.updated_at)}
                            {totalPlats > 0 && ` · ${donePlats}/${totalPlats} live`}
                          </p>
                        </div>

                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold uppercase ${
                            inProgress
                              ? "bg-amber-400/15 text-amber-300 border border-amber-400/30"
                              : post.status === "published"
                              ? "bg-emerald-500/15 text-emerald-300 border border-emerald-400/25"
                              : post.status === "failed"
                              ? "bg-rose-500/15 text-rose-300 border border-rose-400/25"
                              : post.status === "scheduled"
                              ? "bg-sky-500/15 text-sky-300 border border-sky-400/25"
                              : "bg-white/[0.06] text-zinc-400"
                          }`}
                        >
                          {inProgress ? "Uploading" : post.status || "draft"}
                        </span>
                      </div>

                      {/* Per-Platform Live Status Rows (TikTok vs YouTube shown individually!) */}
                      {post.platforms.length > 0 && (
                        <div className="space-y-1.5">
                          {post.platforms.map((p, idx) => {
                            const pm = PLATFORM_META[p.platform.toLowerCase()] || {
                              label: p.platform,
                              color: "#A1A1AA",
                            };
                            const st = (p.status || "").toLowerCase();
                            const pBusy = isPlatformInProgress(p, post.status);
                            const pKey = platformKey(post.id, p);
                            const isUnread =
                              (st === "published" || st === "failed") && !readKeys.has(pKey);
                            const elapsed = formatElapsed(post.created_at, p.published_at);

                            return (
                              <div
                                key={`${post.id}-${p.platform}-${idx}`}
                                className={`rounded-xl px-2.5 py-2 border flex items-center justify-between gap-2 ${
                                  isUnread
                                    ? "bg-emerald-400/[0.06] border-emerald-400/25"
                                    : "bg-black/30 border-white/[0.06]"
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`w-2 h-2 rounded-full shrink-0 ${
                                      st === "published"
                                        ? "bg-emerald-400"
                                        : st === "failed"
                                        ? "bg-rose-500"
                                        : "bg-amber-400"
                                    }`}
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[11px] font-semibold text-zinc-100">
                                        {pm.label}
                                      </span>
                                      {p.username && (
                                        <span className="text-[10px] font-mono text-zinc-500 truncate">
                                          @{p.username}
                                        </span>
                                      )}
                                      {isUnread && (
                                        <span className="px-1 py-0.2 rounded bg-emerald-400/20 text-[9px] font-mono text-emerald-300 font-bold">
                                          NEW
                                        </span>
                                      )}
                                    </div>
                                    {pBusy ? (
                                      <p className="text-[10px] font-mono text-amber-300/90 flex items-center gap-1 mt-0.5">
                                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                        Processing video on {pm.label}...
                                      </p>
                                    ) : st === "published" ? (
                                      <p className="text-[10px] font-mono text-emerald-400/90 flex items-center gap-1 mt-0.5">
                                        <Check className="w-2.5 h-2.5" />
                                        Uploaded{elapsed ? ` in ${elapsed}` : ""}
                                      </p>
                                    ) : st === "failed" ? (
                                      <p className="text-[10px] text-rose-300 flex items-center gap-1 mt-0.5 line-clamp-1">
                                        <AlertCircle className="w-2.5 h-2.5 shrink-0" />
                                        {p.error_message || "Upload failed"}
                                      </p>
                                    ) : st === "scheduled" ? (
                                      <p className="text-[10px] font-mono text-sky-300 flex items-center gap-1 mt-0.5">
                                        <Clock className="w-2.5 h-2.5" />
                                        Scheduled {formatRelativeTime(post.scheduled_for)}
                                      </p>
                                    ) : (
                                      <p className="text-[10px] font-mono text-zinc-500 mt-0.5 capitalize">
                                        {st || "pending"}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {(() => {
                                  const postUrl = formatSocialPostUrl(p.platform, p.platform_post_url);
                                  if (!postUrl) return null;
                                  return (
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => copyLink(postUrl)}
                                        className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-zinc-400 hover:text-white transition cursor-pointer"
                                        title="Copy video URL"
                                      >
                                        {copiedUrl === postUrl ? (
                                          <Check className="w-3 h-3 text-emerald-400" />
                                        ) : (
                                          <Copy className="w-3 h-3" />
                                        )}
                                      </button>
                                      <a
                                        href={postUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        onClick={() => {
                                          const next = new Set(readKeys);
                                          next.add(pKey);
                                          saveReadKeys(next);
                                          setReadKeys(next);
                                        }}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 text-[11px] font-semibold text-emerald-300 transition"
                                      >
                                        <span>Open</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    </div>
                                  );
                                })()}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Live Slide-In Upload Completion Toasts (fires per platform as TikTok, then YouTube finish!) */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 w-[340px] max-w-[calc(100vw-2rem)]">
          {toasts.map((t) => {
            const pm = PLATFORM_META[t.platform.toLowerCase()] || {
              label: t.platform,
              color: "#34D399",
            };
            const isOk = t.status === "published";
            return (
              <div
                key={t.id}
                className={`rounded-2xl p-3.5 border backdrop-blur-xl shadow-2xl flex items-start justify-between gap-3 ${
                  isOk
                    ? "bg-[#101815]/95 border-emerald-400/40 text-white"
                    : "bg-[#1C1014]/95 border-rose-400/40 text-white"
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isOk ? "bg-emerald-400" : "bg-rose-500"
                      }`}
                    />
                    <span>
                      {pm.label} {isOk ? "video is live!" : "upload failed"}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-300 truncate">{t.title}</p>
                  {isOk && t.url ? (
                    <a
                      href={t.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 hover:underline pt-0.5"
                    >
                      <span>Watch on {pm.label}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : !isOk && t.error ? (
                    <p className="text-[10px] text-rose-300 line-clamp-2">{t.error}</p>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                  className="p-1 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
