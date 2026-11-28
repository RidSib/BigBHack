import Fab16Landing from "../components/fab16/Fab16Landing";
import { BrandBrain, FAB16_API_BASE } from "../lib/fab16Api";

export const dynamic = "force-dynamic";

async function getInitialBrands(): Promise<BrandBrain[]> {
  try {
    const res = await fetch(`${FAB16_API_BASE}/api/brands`, { cache: "no-store" });
    if (!res.ok) return [];
    const data = await res.json();
    return data.brands || [];
  } catch {
    return [];
  }
}

export default async function HomePage() {
  const brands = await getInitialBrands();
  return <Fab16Landing initialBrands={brands} />;
}
