"use client";

import React, { useEffect } from "react";
import {
  SignInButton,
  SignUpButton,
  UserButton,
  useAuth,
} from "@clerk/nextjs";
import { setFab16AuthTokenProvider } from "../../lib/fab16Api";

export default function AuthHeaderControls() {
  const { isLoaded, isSignedIn, getToken } = useAuth();

  useEffect(() => {
    setFab16AuthTokenProvider(async () => {
      try {
        return (await getToken()) || null;
      } catch {
        return null;
      }
    });
  }, [getToken]);

  if (!isLoaded) {
    return <div className="w-16 h-8 rounded-xl bg-white/[0.04] animate-pulse" />;
  }

  if (isSignedIn) {
    return (
      <div className="flex items-center gap-2">
        <UserButton
          appearance={{
            elements: {
              avatarBox: "w-8 h-8 ring-1 ring-white/20",
            },
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <SignInButton mode="modal">
        <button
          type="button"
          className="h-8 px-3 rounded-xl text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition cursor-pointer"
        >
          Sign in
        </button>
      </SignInButton>
      <SignUpButton mode="modal">
        <button
          type="button"
          className="h-8 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold transition cursor-pointer"
        >
          Sign up
        </button>
      </SignUpButton>
    </div>
  );
}
