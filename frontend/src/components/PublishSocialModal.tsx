"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar,
  Check,
  Clock,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Images,
  Link2,
  Loader2,
  Music,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Type,
  X,
} from "lucide-react";
import {
  CarouselProject,
  ReelProject,
  ZernioAccount,
  ZernioPost,
  ZernioStatus,
  connectZernioPlatformApi,
  deleteZernioPostApi,
  fetchZernioPosts,
  fetchZernioStatus,
  formatSocialPostUrl,
  mediaUrl,
  publishBrandItemToZernioApi,
  publishCarouselToZernioApi,
  publishReelToZernioApi,
  safeHttpUrl,
} from "../lib/api";
import { notifyZernioPublishStarted } from "./PublishInboxBell";

export interface BrandDraftTarget {
  brandId: string;
  itemId: string;
  channel: string;
  title: string;
  content: string;
  reelId?: string | null;
  carouselId?: string | null;
}

interface PublishSocialModalProps {
  reel?: ReelProject | null;
  carousel?: CarouselProject | null;
  brandDraft?: BrandDraftTarget | null;
  initialTab?: "publish" | "accounts";
  onClose: () => void;
  onPublished?: (result: {
    message: string;
    post: ZernioPost;
    reel?: ReelProject;
    carousel?: CarouselProject;
  }) => void;
}

const PLATFORM_COLORS: Record<string, string> = {
  tiktok: "#FF0050",
  instagram: "#E1306C",
  youtube: "#FF0000",
  linkedin: "#0A66C2",
  twitter: "#E4E4E7",
  threads: "#D4D4D8",
  bluesky: "#38BDF8",
  facebook: "#1877F2",
  pinterest: "#E60023",
  reddit: "#FF4500",
};

function defaultScheduleValue(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export default function PublishSocialModal({
  reel = null,
  carousel = null,
  brandDraft = null,
  initialTab,
  onClose,
  onPublished,
}: PublishSocialModalProps) {
  const hasTarget = Boolean(reel || carousel || brandDraft);
  const isCarouselTarget = Boolean(
    carousel || brandDraft?.channel === "ig_carousel" || brandDraft?.carouselId
  );
  const [tab, setTab] = useState<"publish" | "accounts">(
    initialTab || (hasTarget ? "publish" : "accounts")
  );

  const [status, setStatus] = useState<ZernioStatus | null>(null);
  const [posts, setPosts] = useState<ZernioPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [connectingPlatform, setConnectingPlatform] = useState<string | null>(null);

  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [title, setTitle] = useState(
    carousel?.title || brandDraft?.title || reel?.title || reel?.topic || ""
  );
  const [caption, setCaption] = useState(() => {
    if (carousel) {
      const tags = (carousel.hashtags || []).map((h) => `#${h.replace(/^#/, "")}`).join(" ");
      return [carousel.caption || carousel.title, tags].filter(Boolean).join("\n\n");
    }
    if (brandDraft) return brandDraft.content;
    if (reel) {
      const tags = (reel.hashtags || []).map((h) => `#${h.replace(/^#/, "")}`).join(" ");
      return [reel.social_caption || reel.viral_hook || reel.title, tags]
        .filter(Boolean)
        .join("\n\n");
    }
    return "";
  });
  const [mediaMode, setMediaMode] = useState<"video" | "thumbnail" | "none">(
    reel ? "video" : brandDraft?.reelId ? "video" : "none"
  );
  const [carouselDelivery, setCarouselDelivery] = useState<"carousel" | "music_reel">("carousel");
  const [includeMusicCredit, setIncludeMusicCredit] = useState(Boolean(reel));
  const [publishMode, setPublishMode] = useState<"publish_now" | "schedule" | "draft">(
    "publish_now"
  );
  const [scheduledAt, setScheduledAt] = useState<string>(defaultScheduleValue);

  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successPost, setSuccessPost] = useState<{ message: string; post: ZernioPost } | null>(
    null
  );

  const loadZernio = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [st, list] = await Promise.all([fetchZernioStatus(), fetchZernioPosts(20)]);
      setStatus(st);
      setPosts(list);
      if (st.accounts.length > 0) {
        setSelectedAccountIds((prev) => {
          if (prev.length > 0) return prev;
          if (isCarouselTarget) {
            const carouselCompat = st.accounts.filter((a) =>
              ["instagram", "facebook", "threads", "linkedin"].includes(
                (a.platform || "").toLowerCase()
              )
            );
            return (carouselCompat.length > 0 ? carouselCompat : st.accounts).map((a) => a.id);
          }
          return st.accounts.map((a) => a.id);
        });
      } else {
        // Default smoothly to Zernio Draft mode when no social account is linked yet
        setPublishMode((cur) => (cur === "publish_now" ? "draft" : cur));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach Zernio");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isCarouselTarget]);

  useEffect(() => {
    loadZernio(false);
  }, [loadZernio]);

  // Live-poll newly submitted post while platforms (like YouTube) finish processing
  useEffect(() => {
    if (!successPost?.post?.id) return;
    const ps = (successPost.post.status || "").toLowerCase();
    const stillUploading =
      ["publishing", "processing", "pending", "queued", "partial"].includes(ps) ||
      (successPost.post.platforms || []).some((p) => {
        const s = (p.status || "").toLowerCase();
        return !["published", "failed", "cancelled", "canceled", "draft", "scheduled"].includes(s);
      });
    if (!stillUploading) return;

    const timer = window.setInterval(async () => {
      try {
        const list = await fetchZernioPosts(20);
        setPosts(list);
        const updated = list.find((p) => p.id === successPost.post.id);
        if (updated) {
          setSuccessPost((cur) => (cur ? { ...cur, post: updated } : cur));
        }
      } catch {
        // ignore transient poll error
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [successPost]);

  const accounts = useMemo(() => status?.accounts || [], [status]);
  const supportedPlatforms = useMemo(
    () => status?.supported_platforms || [],
    [status]
  );

  const toggleAccount = (id: string) => {
    setSelectedAccountIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleConnectPlatform = async (platformId: string) => {
    setConnectingPlatform(platformId);
    setError(null);
    try {
      const redirectUrl =
        typeof window !== "undefined" ? window.location.href : undefined;
      const res = await connectZernioPlatformApi(platformId, redirectUrl);
      const safeAuthUrl = safeHttpUrl(res.auth_url);
      if (safeAuthUrl) {
        window.open(safeAuthUrl, "_blank", "noopener,noreferrer");
      } else if (res.auth_url) {
        setError("Received an invalid OAuth URL from Zernio.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not connect ${platformId}`);
    } finally {
      setConnectingPlatform(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSuccessPost(null);

    const chosenAccounts: ZernioAccount[] = accounts.filter((a) =>
      selectedAccountIds.includes(a.id)
    );
    if (publishMode !== "draft" && chosenAccounts.length === 0) {
      setError(
        "Connect and select at least one social account to publish/schedule — or choose 'Save as Zernio Draft' to stage it now."
      );
      return;
    }

    const platformsPayload = chosenAccounts.map((a) => ({
      platform: a.platform,
      account_id: a.id,
    }));

    const tz =
      typeof Intl !== "undefined"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
        : "UTC";
    const scheduledIso =
      publishMode === "schedule" && scheduledAt
        ? new Date(scheduledAt).toISOString()
        : null;

    setSubmitting(true);
    try {
      if (reel) {
        const res = await publishReelToZernioApi(reel.id, {
          platforms: platformsPayload,
          caption: caption.trim(),
          title: title.trim() || reel.title || reel.topic,
          hashtags: reel.hashtags,
          mode: publishMode,
          scheduled_for: scheduledIso,
          timezone: tz,
          media_mode: mediaMode,
          include_music_credit: includeMusicCredit,
        });
        setSuccessPost({ message: res.message, post: res.post });
        setPosts((prev) => [res.post, ...prev.filter((p) => p.id !== res.post.id)]);
        notifyZernioPublishStarted();
        onPublished?.({ message: res.message, post: res.post, reel: res.reel });
      } else if (carousel) {
        const res = await publishCarouselToZernioApi(carousel.id, {
          platforms: platformsPayload,
          caption: caption.trim(),
          title: title.trim() || carousel.title || carousel.topic,
          hashtags: carousel.hashtags,
          mode: publishMode,
          scheduled_for: scheduledIso,
          timezone: tz,
          delivery_format: carouselDelivery,
          include_music_credit: includeMusicCredit,
        });
        setSuccessPost({ message: res.message, post: res.post });
        setPosts((prev) => [res.post, ...prev.filter((p) => p.id !== res.post.id)]);
        notifyZernioPublishStarted();
        onPublished?.({ message: res.message, post: res.post, carousel: res.carousel });
      } else if (brandDraft) {
        const res = await publishBrandItemToZernioApi(
          brandDraft.brandId,
          brandDraft.itemId,
          {
            platforms: platformsPayload,
            content: caption.trim(),
            title: title.trim() || brandDraft.title,
            mode: publishMode,
            scheduled_for: scheduledIso,
            timezone: tz,
            include_reel_video: mediaMode === "video" && Boolean(brandDraft.reelId),
            carousel_delivery_format: carouselDelivery,
            include_music_credit: includeMusicCredit,
          }
        );
        setSuccessPost({ message: res.message, post: res.post });
        setPosts((prev) => [res.post, ...prev.filter((p) => p.id !== res.post.id)]);
        notifyZernioPublishStarted();
        onPublished?.({ message: res.message, post: res.post });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit to Zernio");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePost = async (postId: string) => {
    setDeletingId(postId);
    setError(null);
    try {
      await deleteZernioPostApi(postId);
      setPosts((prev) => prev.filter((p) => p.id !== postId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete post");
    } finally {
      setDeletingId(null);
    }
  };

  const previewThumb = carousel
    ? mediaUrl(carousel.slides.find((s) => s.image_url)?.image_url)
    : reel
    ? mediaUrl(reel.thumbnail_url || reel.scenes?.[0]?.raster_url || reel.scenes?.[0]?.svg_url)
    : null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-3xl bg-[#121620] border border-white/[0.12] shadow-[0_32px_90px_rgba(0,0,0,0.88)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-400/15 border border-amber-400/35 text-amber-400 flex items-center justify-center">
              <Send className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-white">
                  Social Publishing · Zernio
                </h3>
                {status?.configured && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-mono text-emerald-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    API Connected
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-400">
                Publish or schedule MP4 reels &amp; posts across TikTok, Instagram, YouTube, LinkedIn &amp; X.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl bg-black/40 border border-white/[0.08] p-0.5 text-xs">
              {hasTarget && (
                <button
                  type="button"
                  onClick={() => setTab("publish")}
                  className={`px-3 py-1 rounded-lg font-semibold transition cursor-pointer ${
                    tab === "publish"
                      ? "bg-amber-400 text-zinc-950"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Publish
                </button>
              )}
              <button
                type="button"
                onClick={() => setTab("accounts")}
                className={`px-3 py-1 rounded-lg font-semibold transition cursor-pointer ${
                  tab === "accounts"
                    ? "bg-amber-400 text-zinc-950"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Accounts &amp; Queue ({accounts.length})
              </button>
            </div>

            <button
              type="button"
              onClick={() => loadZernio(true)}
              disabled={refreshing}
              className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 transition cursor-pointer"
              title="Refresh Zernio accounts & posts"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 transition cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400 text-xs">
              <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
              <span>Connecting to Zernio API...</span>
            </div>
          ) : tab === "publish" && hasTarget ? (
            <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Column: Preview + Targets */}
              <div className="lg:col-span-5 space-y-4">
                {/* Asset Summary Card */}
                <div className="rounded-2xl bg-black/35 border border-white/[0.08] p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    {previewThumb ? (
                      <div className="w-14 h-20 rounded-xl overflow-hidden bg-zinc-900 border border-white/10 shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={previewThumb}
                          alt={title}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-amber-400/15 border border-amber-400/30 text-amber-400 flex items-center justify-center shrink-0">
                        <Film className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-amber-400">
                        {carousel
                          ? `Instagram Carousel · ${carousel.slides.length} Slides`
                          : reel
                          ? "Video · IG Reel & YT Short"
                          : brandDraft?.channel === "ig_carousel"
                          ? "Fab16 · IG Carousel"
                          : `Fab16 · ${brandDraft?.channel}`}
                      </span>
                      <p className="text-sm font-bold text-white line-clamp-2 leading-snug mt-0.5">
                        {title || "Untitled Post"}
                      </p>
                      {reel && (
                        <p className="text-[11px] font-mono text-zinc-400 mt-1">
                          {reel.total_duration_s.toFixed(1)}s · Instagram posts as Reel (Feed + Reels)
                        </p>
                      )}
                      {carousel && (
                        <p className="text-[11px] font-mono text-zinc-400 mt-1">
                          {carousel.aspect_ratio} · Nano Banana 2.1
                          {carousel.music_enabled && carousel.music_track
                            ? ` · ♫ ${carousel.music_track.replace(".mp3", "").replace(/_/g, " ")}`
                            : ""}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Carousel delivery mode selector (Swipeable Images vs Music Slideshow Reel) */}
                  {isCarouselTarget && (
                    <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCarouselDelivery("carousel")}
                          className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl text-[11px] font-medium border transition cursor-pointer ${
                            carouselDelivery === "carousel"
                              ? "bg-pink-400 text-zinc-950 border-pink-400 font-semibold"
                              : "bg-white/[0.03] text-zinc-300 border-white/[0.08] hover:bg-white/[0.07]"
                          }`}
                        >
                          <Images className="w-3 h-3" />
                          <span>IG Carousel (Swipe)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setCarouselDelivery("music_reel")}
                          className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl text-[11px] font-medium border transition cursor-pointer ${
                            carouselDelivery === "music_reel"
                              ? "bg-amber-400 text-zinc-950 border-amber-400 font-semibold"
                              : "bg-white/[0.03] text-zinc-300 border-white/[0.08] hover:bg-white/[0.07]"
                          }`}
                        >
                          <Music className="w-3 h-3" />
                          <span>Music Reel (MP4)</span>
                        </button>
                      </div>
                      <p className="text-[10px] text-zinc-500 leading-snug">
                        {carouselDelivery === "carousel"
                          ? "Publishes all Nano Banana 2.1 slides as a native swipeable Instagram Carousel (also LinkedIn-ready)."
                          : "Renders slides + background music into an MP4 video and publishes as an Instagram Reel / YouTube Short."}
                      </p>
                    </div>
                  )}

                  {/* Media attachment selector */}
                  {reel && (
                    <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-white/[0.06]">
                      {(
                        [
                          { id: "video", label: "MP4 Video", icon: Film },
                          {
                            id: "thumbnail",
                            label: "Cover PNG",
                            icon: ImageIcon,
                            disabled: !reel.thumbnail_url,
                          },
                          { id: "none", label: "Text Only", icon: Type },
                        ] as const
                      ).map((opt) => {
                        const Icon = opt.icon;
                        const disabled = "disabled" in opt ? opt.disabled : false;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={disabled}
                            onClick={() => setMediaMode(opt.id)}
                            className={`flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl text-[11px] font-medium border transition cursor-pointer disabled:opacity-35 ${
                              mediaMode === opt.id
                                ? "bg-amber-400 text-zinc-950 border-amber-400 font-semibold"
                                : "bg-white/[0.03] text-zinc-300 border-white/[0.08] hover:bg-white/[0.07]"
                            }`}
                          >
                            <Icon className="w-3 h-3" />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Target Accounts */}
                <div className="rounded-2xl bg-black/35 border border-white/[0.08] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                      Target Accounts ({selectedAccountIds.length}/{accounts.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab("accounts")}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 hover:underline cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Connect
                    </button>
                  </div>

                  {accounts.length > 0 ? (
                    <div className="space-y-1.5">
                      {accounts.map((acc) => {
                        const selected = selectedAccountIds.includes(acc.id);
                        const dotCls = acc.is_active !== false ? "bg-emerald-400" : "bg-rose-500";
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => toggleAccount(acc.id)}
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-left transition cursor-pointer ${
                              selected
                                ? "bg-white/[0.1] border-amber-400/60 text-white"
                                : "bg-white/[0.02] border-white/[0.07] text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {acc.profile_picture ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={acc.profile_picture}
                                  alt={acc.display_name || acc.username}
                                  className="w-7 h-7 rounded-full object-cover border border-white/15 shrink-0"
                                />
                              ) : (
                                <span
                                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotCls}`}
                                />
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`w-2 h-2 rounded-full shrink-0 ${dotCls}`}
                                  />
                                  <p className="text-xs font-semibold truncate">
                                    {acc.display_name || acc.username || acc.platform}
                                  </p>
                                </div>
                                <p className="text-[10px] font-mono text-zinc-500 uppercase">
                                  {acc.platform}
                                  {acc.username ? ` · @${acc.username}` : ""}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`w-4 h-4 rounded-md border flex items-center justify-center ${
                                selected
                                  ? "bg-amber-400 border-amber-400 text-zinc-950"
                                  : "border-white/20"
                              }`}
                            >
                              {selected && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-xl bg-amber-400/[0.06] border border-amber-400/20 p-3 space-y-2.5">
                      <p className="text-xs text-amber-200/90 leading-relaxed">
                        No social accounts linked to your Zernio profile yet. Connect one below (first 2 are free) — or save straight to Zernio as a{" "}
                        <strong className="text-white">Draft</strong> right now.
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {supportedPlatforms
                          .filter((p) => p.available)
                          .slice(0, 6)
                          .map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              disabled={connectingPlatform === p.id}
                              onClick={() => handleConnectPlatform(p.id)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/50 hover:bg-white/[0.1] border border-white/[0.1] text-[11px] font-medium text-zinc-200 transition cursor-pointer"
                            >
                              {connectingPlatform === p.id ? (
                                <Loader2 className="w-3 h-3 animate-spin text-amber-400" />
                              ) : (
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: p.color }}
                                />
                              )}
                              <span>{p.name}</span>
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Caption + Timing + Submit */}
              <div className="lg:col-span-7 space-y-4">
                <div>
                  <label className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 block mb-1.5">
                    Post Title (YouTube Shorts / Pinterest / Internal)
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={100}
                    placeholder="Catchy title..."
                    className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-amber-400/60 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                      Caption &amp; Hashtags
                    </label>
                    <span className="text-[10px] font-mono text-zinc-500">
                      {caption.length} chars
                    </span>
                  </div>
                  <textarea
                    rows={6}
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="Write your post caption and hashtags..."
                    className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3.5 py-2.5 text-xs text-zinc-100 leading-relaxed placeholder:text-zinc-500 focus:border-amber-400/60 focus:outline-none resize-y"
                  />
                  {reel?.music_enabled && reel?.music_track && (
                    <label className="mt-2 inline-flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeMusicCredit}
                        onChange={(e) => setIncludeMusicCredit(e.target.checked)}
                        className="accent-amber-400 rounded"
                      />
                      <span>Auto-append CC BY 4.0 music attribution for {reel.music_track}</span>
                    </label>
                  )}
                </div>

                {/* Delivery Timing */}
                <div className="space-y-2.5">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 block">
                    Delivery Mode
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: "publish_now", label: "Publish Now", icon: Send },
                        { id: "schedule", label: "Schedule", icon: Calendar },
                        { id: "draft", label: "Zernio Draft", icon: Clock },
                      ] as const
                    ).map((m) => {
                      const Icon = m.icon;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setPublishMode(m.id)}
                          className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                            publishMode === m.id
                              ? "bg-amber-400 text-zinc-950 border-amber-400"
                              : "bg-black/35 text-zinc-300 border-white/[0.08] hover:bg-white/[0.07]"
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {publishMode === "schedule" && (
                    <input
                      type="datetime-local"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3.5 py-2 text-xs text-white focus:border-amber-400/60 focus:outline-none"
                    />
                  )}
                </div>

                {error && (
                  <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-200">
                    {error}
                  </div>
                )}

                {successPost && (
                  <div className="rounded-xl bg-emerald-500/12 border border-emerald-400/35 px-4 py-3 space-y-2.5 text-xs text-emerald-100">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold flex items-center gap-1.5">
                        <Check className="w-4 h-4 text-emerald-400" />
                        {successPost.message}
                      </span>
                      <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-300">
                        {successPost.post.status}
                      </span>
                    </div>

                    {successPost.post.platforms && successPost.post.platforms.length > 0 && (
                      <div className="space-y-1.5">
                        {successPost.post.platforms.map((p) => {
                          const st = (p.status || "").toLowerCase();
                          const done = st === "published";
                          const failed = st === "failed";
                          const busy = !done && !failed && st !== "scheduled" && st !== "draft";
                          return (
                            <div
                              key={`${p.platform}-${p.account_id}`}
                              className="flex items-center justify-between gap-2 rounded-lg bg-black/30 px-3 py-1.5 border border-white/[0.07]"
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className={`w-2 h-2 rounded-full ${
                                    done
                                      ? "bg-emerald-400"
                                      : failed
                                      ? "bg-rose-500"
                                      : "bg-amber-400"
                                  }`}
                                />
                                <span className="font-semibold capitalize text-white">
                                  {p.platform}
                                </span>
                                {busy ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-amber-300">
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                    Processing...
                                  </span>
                                ) : done ? (
                                  <span className="text-[11px] font-mono text-emerald-300">
                                    Uploaded ✓
                                  </span>
                                ) : failed ? (
                                  <span className="text-[11px] text-rose-300">
                                    {p.error_message || "Failed"}
                                  </span>
                                ) : (
                                  <span className="text-[11px] font-mono text-zinc-400 capitalize">
                                    {st}
                                  </span>
                                )}
                              </div>

                              {(() => {
                                const postUrl = formatSocialPostUrl(p.platform, p.platform_post_url);
                                return postUrl ? (
                                  <a
                                    href={postUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 font-semibold text-emerald-300 hover:text-amber-300 underline"
                                  >
                                    Watch
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                ) : null;
                              })()}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <p className="text-[11px] text-zinc-400">
                      You can close this modal — the <strong className="text-zinc-200">Publish Inbox</strong> bell in the top bar tracks slower uploads (like YouTube) and notifies you with the live link as soon as they finish.
                    </p>
                  </div>
                )}

                <div className="pt-2 flex items-center justify-between gap-3">
                  <a
                    href={safeHttpUrl(status?.dashboard_url, "https://zernio.com") || "https://zernio.com"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition"
                  >
                    <span>Open Zernio Dashboard</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>

                  <button
                    type="submit"
                    disabled={submitting || !caption.trim()}
                    className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs shadow-[0_0_24px_rgba(245,197,24,0.25)] transition disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Uploading &amp; sending...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {publishMode === "publish_now"
                            ? "Publish to Socials"
                            : publishMode === "schedule"
                            ? "Schedule Post"
                            : "Save Zernio Draft"}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          ) : (
            /* Accounts & Queue Tab */
            <div className="space-y-6">
              {error && (
                <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-200">
                  {error}
                </div>
              )}

              {/* Connect Social Accounts Grid */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-white">
                      Connect Social Accounts
                    </h4>
                    <p className="text-[11px] text-zinc-400">
                      Profile: <span className="text-zinc-200 font-mono">{status?.profile?.name || "Default"}</span>{" "}
                      · First 2 connected accounts are free on Zernio. After approving OAuth, click Refresh.
                    </p>
                  </div>
                  <a
                    href={safeHttpUrl(status?.dashboard_url, "https://zernio.com") || "https://zernio.com"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs text-zinc-200 transition"
                  >
                    <span>Zernio Dashboard</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                  {supportedPlatforms.map((p) => {
                    const linkedCount = accounts.filter((a) => a.platform === p.id).length;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={!p.available || connectingPlatform === p.id}
                        onClick={() => handleConnectPlatform(p.id)}
                        title={p.note}
                        className={`rounded-2xl border p-3 text-left transition ${
                          !p.available
                            ? "bg-black/20 border-white/[0.05] opacity-45 cursor-not-allowed"
                            : linkedCount > 0
                            ? "bg-emerald-500/10 border-emerald-400/35 hover:border-emerald-400/60 cursor-pointer"
                            : "bg-black/35 border-white/[0.09] hover:border-amber-400/50 hover:bg-white/[0.04] cursor-pointer"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`w-2.5 h-2.5 rounded-full ${
                              linkedCount > 0 ? "bg-emerald-400" : "bg-rose-500"
                            }`}
                            title={linkedCount > 0 ? "Connected" : "Not connected"}
                          />
                          {connectingPlatform === p.id ? (
                            <Loader2 className="w-3 h-3 animate-spin text-amber-400" />
                          ) : linkedCount > 0 ? (
                            <span className="text-[10px] font-mono text-emerald-300">
                              {linkedCount} linked
                            </span>
                          ) : p.available ? (
                            <Link2 className="w-3 h-3 text-zinc-500" />
                          ) : (
                            <span className="text-[9px] font-mono text-zinc-500">
                              Paused
                            </span>
                          )}
                        </div>
                        <p className="mt-2 text-xs font-bold text-white">{p.name}</p>
                        <p className="text-[10px] text-zinc-400 line-clamp-1 mt-0.5">
                          {p.note}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Connected Accounts List */}
              {accounts.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-white">
                    Connected Accounts ({accounts.length})
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {accounts.map((acc) => (
                      <div
                        key={acc.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-black/35 border border-white/[0.08] px-3.5 py-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {acc.profile_picture ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={acc.profile_picture}
                              alt={acc.display_name || acc.username}
                              className="w-7 h-7 rounded-full object-cover border border-white/15 shrink-0"
                            />
                          ) : (
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                acc.is_active !== false ? "bg-emerald-400" : "bg-rose-500"
                              }`}
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  acc.is_active !== false ? "bg-emerald-400" : "bg-rose-500"
                                }`}
                              />
                              <p className="text-xs font-semibold text-white truncate">
                                {acc.display_name || acc.username}
                              </p>
                            </div>
                            <p className="text-[10px] font-mono text-zinc-500 uppercase">
                              {acc.platform}
                              {acc.username ? ` · @${acc.username}` : ""}
                            </p>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-mono">
                          active
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Recent Zernio Posts / Drafts / Schedule */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-bold text-white">
                  Recent Zernio Posts &amp; Drafts ({posts.length})
                </h4>
                {posts.length === 0 ? (
                  <div className="rounded-2xl bg-black/30 border border-white/[0.06] py-8 px-4 text-center text-xs text-zinc-500">
                    No posts queued in Zernio yet. Open any reel or Fab16 draft and click{" "}
                    <span className="text-zinc-300 font-semibold">Publish</span>.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {posts.map((post) => (
                      <div
                        key={post.id}
                        className="rounded-2xl bg-black/35 border border-white/[0.08] p-3.5 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-mono uppercase ${
                                post.status === "published"
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : post.status === "scheduled"
                                  ? "bg-amber-400/15 text-amber-300"
                                  : post.status === "failed"
                                  ? "bg-rose-500/15 text-rose-300"
                                  : "bg-white/10 text-zinc-300"
                              }`}
                            >
                              {post.status || "draft"}
                            </span>
                            {post.media_items?.length > 0 && (
                              <span className="text-[10px] font-mono text-zinc-400">
                                📎 {post.media_items.length}{" "}
                                {post.media_items[0]?.type || "media"}
                              </span>
                            )}
                            {post.platforms?.map((pl, idx) => (
                              <span
                                key={`${post.id}-${pl.platform}-${idx}`}
                                className="text-[10px] font-mono text-zinc-300 uppercase"
                              >
                                {pl.platform}
                              </span>
                            ))}
                          </div>
                          <p className="text-xs text-zinc-200 line-clamp-2 whitespace-pre-wrap">
                            {post.title ? `${post.title} — ` : ""}
                            {post.content}
                          </p>
                          {post.scheduled_for && (
                            <p className="text-[10px] font-mono text-zinc-500">
                              Scheduled: {new Date(post.scheduled_for).toLocaleString()}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {post.platforms
                            ?.filter((pl) => pl.platform_post_url)
                            .map((pl) => {
                              const postUrl = formatSocialPostUrl(pl.platform, pl.platform_post_url);
                              if (!postUrl) return null;
                              return (
                                <a
                                  key={`${pl.platform}:${postUrl}`}
                                  href={postUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300 hover:text-white"
                                  title={`Open on ${pl.platform}`}
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              );
                            })}
                          <button
                            type="button"
                            disabled={deletingId === post.id}
                            onClick={() => handleDeletePost(post.id)}
                            className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 transition cursor-pointer"
                            title="Delete post from Zernio"
                          >
                            {deletingId === post.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
