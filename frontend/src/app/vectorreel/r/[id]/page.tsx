import type { Metadata } from "next";
import StudioApp from "../../../../components/StudioApp";
import { API_BASE, ReelProject } from "../../../../lib/api";

export const dynamic = "force-dynamic";

async function getReelData(id: string): Promise<ReelProject | null> {
  try {
    const res = await fetch(`${API_BASE}/api/reels/${id}`, { cache: "no-store" });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

async function getRecentReels(): Promise<ReelProject[]> {
  try {
    const res = await fetch(`${API_BASE}/api/reels?limit=12`, { cache: "no-store" });
    if (!res.ok) return [];
    const data = await res.json();
    return data.reels || [];
  } catch {
    return [];
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const reel = await getReelData(id);
  if (!reel) {
    return { title: "VectorReel — Viral Vector Video Generator" };
  }
  const thumbAbs = reel.thumbnail_url
    ? reel.thumbnail_url.startsWith("http")
      ? reel.thumbnail_url
      : `${API_BASE}${reel.thumbnail_url}`
    : undefined;
  return {
    title: `${reel.title || reel.topic} — VectorReel`,
    description:
      reel.viral_hook ||
      reel.social_caption ||
      "Watch this voiced animated vector explainer made with VectorReel.",
    openGraph: {
      title: `${reel.title || reel.topic} — VectorReel`,
      description: reel.viral_hook || reel.social_caption,
      type: "video.other",
      ...(thumbAbs ? { images: [{ url: thumbAbs, width: 1080, height: 1920 }] } : {}),
    },
  };
}

export default async function VectorReelSharePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ brand?: string }>;
}) {
  const [{ id }, { brand }] = await Promise.all([params, searchParams]);
  const [reel, recent] = await Promise.all([getReelData(id), getRecentReels()]);
  return (
    <StudioApp
      initialReelId={id}
      initialReel={reel}
      initialReels={recent}
      initialBrandId={brand || undefined}
    />
  );
}
