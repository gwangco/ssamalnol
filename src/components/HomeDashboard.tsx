"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Calendar,
  Check,
  Compass,
  Copy,
  KeyRound,
  Lock,
  MapPin,
  Plus,
  Sparkles,
  Users,
} from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { isUuid, validateInviteCode, validateTripInput } from "@/lib/domain/validation";
import type { MemberRole, TripStatus } from "@/types/database";

export interface DashboardTripItem {
  id: string;
  title: string;
  destination: string;
  start_date: string;
  end_date: string;
  status: TripStatus;
  is_public_shared: boolean;
  role: MemberRole;
  invite_code: string | null;
}

interface HomeDashboardProps {
  supabaseReady: boolean;
  isAuthenticated: boolean;
  userNickname: string | null;
  trips: DashboardTripItem[];
}

function getDefaultDates() {
  const today = new Date();
  const start = new Date(today.getTime() + 86_400_000 * 3);
  const end = new Date(today.getTime() + 86_400_000 * 5);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

export function HomeDashboard({
  supabaseReady,
  isAuthenticated,
  userNickname,
  trips,
}: HomeDashboardProps) {
  const router = useRouter();
  const defaults = getDefaultDates();

  const [title, setTitle] = useState("");
  const [destination, setDestination] = useState("");
  const [startDate, setStartDate] = useState(defaults.startDate);
  const [endDate, setEndDate] = useState(defaults.endDate);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const [shareTripInput, setShareTripInput] = useState("");
  const [shareError, setShareError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleCreateTrip(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);

    if (!isAuthenticated) {
      router.push("/auth?next=/");
      return;
    }

    const check = validateTripInput({ title, destination, startDate, endDate });
    if (!check.valid || !check.data) {
      setCreateError(check.error ?? "입력값을 확인해 주세요.");
      return;
    }

    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setCreateError("Supabase가 아직 연결되지 않았습니다.");
      return;
    }

    setCreating(true);
    try {
      const { data, error } = await supabase.rpc("create_trip_with_host", {
        p_title: check.data.title,
        p_destination: check.data.destination,
        p_start_date: check.data.startDate,
        p_end_date: check.data.endDate,
        p_nickname: userNickname,
      });

      if (error) {
        setCreateError(error.message);
        return;
      }

      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.trip_id) {
        setCreateError("여행 방이 생성되었지만 ID를 불러오지 못했습니다. 새로고침해 주세요.");
        return;
      }

      router.push(`/trips/${row.trip_id}`);
      router.refresh();
    } finally {
      setCreating(false);
    }
  }

  async function handleJoinByCode(e: React.FormEvent) {
    e.preventDefault();
    setJoinError(null);

    if (!isAuthenticated) {
      router.push("/auth?next=/");
      return;
    }

    const check = validateInviteCode(inviteCodeInput);
    if (!check.valid || !check.data) {
      setJoinError(check.error ?? "초대 코드를 확인해 주세요.");
      return;
    }

    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setJoinError("Supabase가 아직 연결되지 않았습니다.");
      return;
    }

    setJoining(true);
    try {
      const { data, error } = await supabase.rpc("join_trip_by_code", {
        p_invite_code: check.data,
        p_nickname: userNickname,
      });

      if (error) {
        setJoinError(error.message);
        return;
      }

      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.trip_id) {
        setJoinError("참여할 여행 방 정보를 불러오지 못했습니다.");
        return;
      }

      router.push(`/trips/${row.trip_id}`);
      router.refresh();
    } finally {
      setJoining(false);
    }
  }

  function handleOpenSharedBoard(e: React.FormEvent) {
    e.preventDefault();
    setShareError(null);
    const trimmed = shareTripInput.trim();
    const extracted = trimmed.includes("/trips/")
      ? trimmed.split("/trips/").pop()?.split(/[?#]/)[0]?.trim() ?? ""
      : trimmed;

    if (!isUuid(extracted)) {
      setShareError("올바른 여행 방 UUID 또는 공유 URL(/trips/...)을 입력해 주세요.");
      return;
    }

    router.push(`/trips/${extracted}`);
  }

  async function copyInviteCode(tripId: string, code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(tripId);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // 클립보드 권한 거부 시 조용히 무시
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      {!supabaseReady && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <h2 className="font-bold">Supabase 연결 설정이 필요합니다</h2>
              <p className="mt-1 text-xs leading-relaxed text-amber-900">
                현재 <code>.env.local</code>에 <code>NEXT_PUBLIC_SUPABASE_URL</code>과{" "}
                <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>가 비어 있습니다. Supabase 프로젝트를 생성한 뒤{" "}
                <code>supabase/schema.sql</code>을 SQL Editor에서 실행하고 환경변수를 채우면 로그인·DB 저장·실시간 동기화가 활성화됩니다.
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="rounded-3xl border border-orange-200/80 bg-gradient-to-br from-orange-50 via-white to-amber-50/70 p-6 shadow-sm sm:p-8">
        <div className="max-w-3xl space-y-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-800">
            <Sparkles className="h-3.5 w-3.5" />
            실시간 협업 여행 일정·투표 보드
          </span>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
            메신저 싸움 없이, 한눈에 합의하는 여행 계획
          </h1>
          <p className="text-sm leading-relaxed text-stone-600">
            친구·지인과 가고 싶은 맛집과 관광지를 제안하고 실시간 투표로 모은 뒤, 날짜별 실제 날씨와 AI 동선 추천을 참고해 방장이 깔끔하게 일정을 확정하세요.
          </p>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-stone-200/70 bg-white/80 p-4">
            <p className="text-xs font-bold text-orange-700">STEP 1 · 역할 분리</p>
            <p className="mt-1 text-xs text-stone-600">
              방장은 확정과 잠금을, 일행은 장소 제안과 찬반 투표를 담당하고 열람자는 링크로 편하게 봅니다.
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200/70 bg-white/80 p-4">
            <p className="text-xs font-bold text-orange-700">STEP 2 · 실시간 투표</p>
            <p className="mt-1 text-xs text-stone-600">
              1인 1표 중복 방지 투표와 합의도 배지(만장일치·찬성 우세·의견 팽팽)가 모든 화면에 즉시 동기화됩니다.
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200/70 bg-white/80 p-4">
            <p className="text-xs font-bold text-orange-700">STEP 3 · 날씨 &amp; AI 중재</p>
            <p className="mt-1 text-xs text-stone-600">
              Open-Meteo 예보와 Gemini AI 동선·갈등 조정 팁으로 비 오는 날 대안과 최적 일차를 제안받습니다.
            </p>
          </div>
        </div>
      </section>

      {!isAuthenticated ? (
        <section className="grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-stone-900">여행 방을 만들거나 참여하려면</h2>
            <p className="mt-2 text-sm text-stone-600">
              테스트용 가짜 계정(예: <code>host@test.local</code>)으로 간편하게 로그인하고 실시간 보드를 시작할 수 있습니다.
            </p>
            <Link
              href="/auth?next=/"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-orange-700"
            >
              로그인 / 회원가입하러 가기
            </Link>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-stone-900">공유 링크로 읽기 전용 열람하기</h2>
            <p className="mt-1 text-xs text-stone-500">
              일행에게 받은 방 공유 URL이나 UUID를 입력하면 로그인 없이 일정을 확인할 수 있습니다.
            </p>
            <form onSubmit={handleOpenSharedBoard} className="mt-4 flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                value={shareTripInput}
                onChange={(e) => setShareTripInput(e.target.value)}
                placeholder="https://.../trips/uuid 또는 방 UUID"
                className="flex-1 rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-orange-500"
              />
              <button
                type="submit"
                className="rounded-xl border border-stone-300 bg-stone-50 px-4 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-100"
              >
                열람하기
              </button>
            </form>
            {shareError && <p className="mt-2 text-xs text-red-600">{shareError}</p>}
          </div>
        </section>
      ) : (
        <section className="grid gap-6 lg:grid-cols-2">
          {/* 새 여행 방 생성 */}
          <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
            <div className="mb-4 flex items-center gap-2">
              <Plus className="h-5 w-5 text-orange-600" />
              <h2 className="text-lg font-bold text-stone-900">새 여행 방 만들기 (방장)</h2>
            </div>

            {createError && (
              <p className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {createError}
              </p>
            )}

            <form onSubmit={handleCreateTrip} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">여행 제목 (1~40자)</label>
                <input
                  type="text"
                  maxLength={40}
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="예: 종강 기념 제주 2박 3일"
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-orange-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">목적지 도시 (날씨 조회용, 1~30자)</label>
                <input
                  type="text"
                  maxLength={30}
                  required
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="예: 제주, 부산, 강릉, 도쿄"
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-orange-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">시작일</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">종료일 (최대 7일)</label>
                  <input
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={creating || !supabaseReady}
                className="w-full rounded-xl bg-orange-600 py-2.5 text-sm font-semibold text-white transition hover:bg-orange-700 disabled:opacity-50"
              >
                {creating ? "여행 방 만드는 중..." : "여행 방 만들고 초대 코드 받기"}
              </button>
            </form>
          </div>

          {/* 초대 코드 참여 + 내 여행 목록 */}
          <div className="space-y-6">
            <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
              <div className="mb-3 flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-orange-600" />
                <h2 className="text-lg font-bold text-stone-900">초대 코드로 참여하기 (일행)</h2>
              </div>
              <p className="mb-3 text-xs text-stone-500">
                방장에게 받은 6자리 초대 코드를 입력하세요. (이미 참여 중인 방이면 바로 입장합니다)
              </p>

              {joinError && (
                <p className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {joinError}
                </p>
              )}

              <form onSubmit={handleJoinByCode} className="flex gap-2.5">
                <input
                  type="text"
                  maxLength={6}
                  value={inviteCodeInput}
                  onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                  placeholder="예: K7M3P9"
                  className="flex-1 rounded-xl border border-stone-300 px-3.5 py-2 font-mono text-sm uppercase tracking-widest outline-none focus:border-orange-500"
                />
                <button
                  type="submit"
                  disabled={joining || !supabaseReady}
                  className="rounded-xl bg-stone-900 px-5 py-2 text-sm font-semibold text-white transition hover:bg-stone-800 disabled:opacity-50"
                >
                  {joining ? "확인 중..." : "참여"}
                </button>
              </form>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Compass className="h-5 w-5 text-orange-600" />
                  <h2 className="text-lg font-bold text-stone-900">내가 참여한 여행 방</h2>
                </div>
                <span className="text-xs font-medium text-stone-500">{trips.length}개</span>
              </div>

              {trips.length === 0 ? (
                <p className="rounded-xl border border-dashed border-stone-200 p-6 text-center text-xs text-stone-500">
                  아직 참여한 여행 방이 없습니다. 왼쪽에서 새 방을 만들거나 초대 코드를 입력해 보세요.
                </p>
              ) : (
                <div className="space-y-3">
                  {trips.map((trip) => (
                    <div
                      key={trip.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-stone-200 p-4 transition hover:border-orange-300 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/trips/${trip.id}`}
                            className="font-bold text-stone-900 hover:text-orange-600"
                          >
                            {trip.title}
                          </Link>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              trip.role === "host"
                                ? "bg-orange-100 text-orange-800"
                                : "bg-sky-100 text-sky-800"
                            }`}
                          >
                            {trip.role === "host" ? "방장" : "일행"}
                          </span>
                          {trip.status === "locked" && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-stone-200 px-2 py-0.5 text-[11px] font-semibold text-stone-700">
                              <Lock className="h-3 w-3" />
                              잠금
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-stone-500">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" />
                            {trip.destination}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3.5 w-3.5" />
                            {trip.start_date} ~ {trip.end_date}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {trip.invite_code && (
                          <button
                            type="button"
                            onClick={() => copyInviteCode(trip.id, trip.invite_code!)}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-stone-700 hover:bg-stone-100"
                            title="초대 코드 복사"
                          >
                            {copiedId === trip.id ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                                복사됨
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                {trip.invite_code}
                              </>
                            )}
                          </button>
                        )}
                        <Link
                          href={`/trips/${trip.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700"
                        >
                          <Users className="h-3.5 w-3.5" />
                          보드 열기
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
