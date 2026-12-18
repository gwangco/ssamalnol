"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ShieldAlert } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { cleanText, sanitizeInternalNextPath, validateNickname } from "@/lib/domain/validation";

interface AuthFormClientProps {
  nextPath: string;
  supabaseReady: boolean;
}

export function AuthFormClient({ nextPath, supabaseReady }: AuthFormClientProps) {
  const router = useRouter();
  const safeNext = sanitizeInternalNextPath(nextPath);

  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nickname, setNickname] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!supabaseReady) {
      setError("Supabase 환경변수가 아직 설정되지 않았습니다. README 안내에 따라 .env.local을 설정해 주세요.");
      return;
    }

    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setError("Supabase 클라이언트를 초기화할 수 없습니다.");
      return;
    }

    const trimmedEmail = cleanText(email).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("올바른 이메일 형식을 입력해 주세요 (예: host@test.local).");
      return;
    }
    if (password.length < 6) {
      setError("비밀번호는 6자 이상이어야 합니다.");
      return;
    }

    if (mode === "signup") {
      const nickCheck = validateNickname(nickname, { required: false });
      if (!nickCheck.valid) {
        setError(nickCheck.error ?? "닉네임을 확인해 주세요.");
        return;
      }

      const fallbackNick = cleanText(trimmedEmail.split("@")[0]).slice(0, 20) || "여행자";
      const finalNickname = nickCheck.data && nickCheck.data.length > 0 ? nickCheck.data : fallbackNick;

      setLoading(true);
      try {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: { nickname: finalNickname },
          },
        });
        if (signUpError) {
          setError(signUpError.message);
          return;
        }
        if (data.session) {
          router.push(safeNext);
          router.refresh();
        } else {
          setNotice(
            "가입이 완료되었습니다. Supabase 프로젝트의 Confirm email 설정이 켜져 있다면 이메일 인증 후 로그인해 주세요."
          );
          setMode("login");
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (signInError) {
        setError("이메일 또는 비밀번호가 올바르지 않습니다.");
        return;
      }
      router.push(safeNext);
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-[calc(100vh-64px)] max-w-md flex-col justify-center px-4 py-10">
      <Link
        href="/"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-stone-800"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        홈으로 돌아가기
      </Link>

      <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <div className="mb-5">
          <h1 className="text-xl font-bold text-stone-900">
            {mode === "login" ? "싸말놀 로그인" : "싸말놀 회원가입"}
          </h1>
          <p className="mt-1 text-xs text-stone-500">
            방 만들기, 장소 제안, 투표는 로그인 후 이용할 수 있습니다.
          </p>
        </div>

        <div className="mb-4 flex rounded-xl bg-stone-100 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`flex-1 rounded-lg py-2 transition ${
              mode === "login" ? "bg-white text-stone-900 shadow-sm" : "text-stone-500"
            }`}
          >
            로그인
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("signup");
              setError(null);
            }}
            className={`flex-1 rounded-lg py-2 transition ${
              mode === "signup" ? "bg-white text-stone-900 shadow-sm" : "text-stone-500"
            }`}
          >
            회원가입
          </button>
        </div>

        <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <strong>개인정보 수집 금지 안내:</strong> 학번·전화번호·실명을 입력하지 마세요. 테스트 시{" "}
            <code className="rounded bg-amber-100 px-1">host@test.local</code> 같은 가짜 계정을 권장합니다.
            다른 멤버에게는 이메일이 아닌 <strong>닉네임만</strong> 표시됩니다.
          </div>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
            {notice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">이메일</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="host@test.local"
              required
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
            />
          </div>

          {mode === "signup" && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                닉네임 <span className="font-normal text-stone-400">(1~20자, 미입력 시 이메일 앞부분 사용)</span>
              </label>
              <input
                type="text"
                value={nickname}
                maxLength={20}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="예: 제주가는민수"
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              비밀번호 <span className="font-normal text-stone-400">(6자 이상)</span>
            </label>
            <input
              type="password"
              value={password}
              minLength={6}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
              required
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-orange-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-700 disabled:opacity-50"
          >
            {loading ? "처리 중..." : mode === "login" ? "로그인하기" : "회원가입 완료"}
          </button>
        </form>
      </div>
    </div>
  );
}
