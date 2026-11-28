import Link from "next/link";
import BrandWorkspace from "../../../components/fab16/BrandWorkspace";
import {
  BrandBrain,
  FAB16_API_BASE,
  KnowledgeGraphPayload,
} from "../../../lib/fab16Api";

export const dynamic = "force-dynamic";

async function loadData(id: string): Promise<{
  brand: BrandBrain | null;
  graph: KnowledgeGraphPayload | null;
  allBrands: BrandBrain[];
}> {
  try {
    const [bRes, gRes, listRes] = await Promise.all([
      fetch(`${FAB16_API_BASE}/api/brands/${encodeURIComponent(id)}`, {
        cache: "no-store",
      }),
      fetch(`${FAB16_API_BASE}/api/brands/${encodeURIComponent(id)}/graph`, {
        cache: "no-store",
      }),
      fetch(`${FAB16_API_BASE}/api/brands`, { cache: "no-store" }),
    ]);

    const brand = bRes.ok ? await bRes.json() : null;
    const graph = gRes.ok ? await gRes.json() : null;
    const allBrands = listRes.ok ? (await listRes.json()).brands || [] : [];
    return { brand, graph, allBrands };
  } catch {
    return { brand: null, graph: null, allBrands: [] };
  }
}

export default async function BrandPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { brand, graph, allBrands } = await loadData(id);

  if (!brand) {
    return (
      <main className="min-h-screen bg-[#080A0F] text-zinc-100 flex flex-col items-center justify-center p-6 text-center">
        <p className="text-xs font-mono uppercase tracking-widest text-zinc-500">
          Fab16 Brand Center
        </p>
        <h1 className="mt-2 text-2xl font-bold text-white">
          Brand &ldquo;{id}&rdquo; not found
        </h1>
        <Link
          href="/"
          className="mt-5 px-4 py-2 rounded-xl bg-amber-400 text-zinc-950 text-xs font-bold"
        >
          Back to Fab16 Home
        </Link>
      </main>
    );
  }

  return (
    <BrandWorkspace
      initialBrand={brand}
      initialGraph={graph}
      allBrands={allBrands}
    />
  );
}
