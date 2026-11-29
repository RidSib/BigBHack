import Link from "next/link";
import { SignUp } from "@clerk/nextjs";

export default function SignUpPage() {
  return (
    <main className="min-h-screen bg-[#080A0E] text-zinc-100 flex flex-col items-center justify-center p-6 gap-6">
      <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight text-white">
        <span>FAB16</span>
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
      </Link>
      <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" />
    </main>
  );
}
