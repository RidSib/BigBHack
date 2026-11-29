import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Film } from "lucide-react";
import AnalyticsSection from "../../components/fab16/AnalyticsSection";
import AuthHeaderControls from "../../components/fab16/AuthHeaderControls";

export const dynamic = "force-dynamic";

export default function GlobalAnalyticsPage() {
  return (
    <div className="min-h-screen bg-[#080A0E] text-zinc-100">
      <header className="sticky top-0 z-30 h-16 bg-[#080A0E]/90 backdrop-blur-xl border-b border-white/[0.07]">
        <div className="max-w-7xl mx-auto h-full px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] text-xs font-mono text-zinc-300 transition border border-white/[0.08]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="font-bold text-white">FAB16</span>
            </Link>
            <span className="text-zinc-700">/</span>
            <span className="text-sm font-bold text-white">ClickHouse Analytics</span>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/vectorreel"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/50 border border-white/[0.09] text-xs text-zinc-300 hover:text-white transition"
            >
              <Film className="w-3.5 h-3.5 text-amber-400" />
              <span>VectorReel</span>
              <ArrowUpRight className="w-3 h-3 text-zinc-500" />
            </Link>
            <AuthHeaderControls />
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-7 pb-24">
        <AnalyticsSection />
      </main>
    </div>
  );
}
