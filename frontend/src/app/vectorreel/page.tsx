import StudioApp from "../../components/StudioApp";
import { API_BASE, ReelProject } from "../../lib/api";

export const dynamic = "force-dynamic";

async function getInitialReels(): Promise<ReelProject[]> {
  try {
    const res = await fetch(`${API_BASE}/api/reels?limit=12`, { cache: "no-store" });
    if (!res.ok) return [];
    const data = await res.json();
    return data.reels || [];
  } catch {
    return [];
  }
}

export default async function VectorReelPage({
  searchParams,
}: {
  searchParams: Promise<{ brand?: string }>;
}) {
  const [{ brand }, reels] = await Promise.all([searchParams, getInitialReels()]);
  const featured = reels.find((r) => r.status === "ready") || reels[0] || null;
  return (
    <StudioApp
      initialReel={featured}
      initialReels={reels}
      initialBrandId={brand || undefined}
    />
  );
}
