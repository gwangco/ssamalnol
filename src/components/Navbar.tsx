"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Compass, LogIn, LogOut, User } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { useState } from "react";

interface NavbarProps {
  nickname: string | null;
  isAuthenticated: boolean;
  onSignedOut?: () => void;
}

export function Navbar({ nickname, isAuthenticated, onSignedOut }: NavbarProps) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;
    setSigningOut(true);
    try {
      await supabase.auth.signOut();
      onSignedOut?.();
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 text-stone-900">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-600 text-white shadow-sm">
            <Compass className="h-5 w-5" />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="text-base font-bold tracking-tight">싸우지말고놀러가자</span>
            <span className="text-[11px] font-medium text-orange-700">싸말놀 · 실시간 여행 보드</span>
          </span>
        </Link>

        <div className="flex items-center gap-2.5">
          {isAuthenticated ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-medium text-stone-700">
                <User className="h-3.5 w-3.5 text-orange-600" />
                <span>{nickname || "여행자"}</span>
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-100 disabled:opacity-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{signingOut ? "로그아웃 중..." : "로그아웃"}</span>
              </button>
            </>
          ) : (
            <Link
              href="/auth"
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-orange-700"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>로그인 / 회원가입</span>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
