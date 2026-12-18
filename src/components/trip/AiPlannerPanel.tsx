"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Sparkles, TriangleAlert } from "lucide-react";
import type {
  ActorRole,
  AiItineraryResponse,
  AiRecommendation,
  Place,
  TripStatus,
} from "@/types/database";

interface AiPlannerPanelProps {
  tripId: string;
  tripStatus: TripStatus;
  actorRole: ActorRole;
  activePlaceCount: number;
  places: readonly Place[];
  recommendations: readonly AiRecommendation[];
  onRecommendationCreated: (rec: AiRecommendation) => void;
}

function formatKstTimestamp(isoString: string): string {
  return new Date(isoString).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
  });
}

export function AiPlannerPanel({
  tripId,
  tripStatus,
  actorRole,
  activePlaceCount,
  places,
  recommendations,
  onRecommendationCreated,
}: AiPlannerPanelProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [cooldownLeftSec, setCooldownLeftSec] = useState(0);

  const latest = recommendations[0] ?? null;
  const previousRecommendations = recommendations.slice(1, 5);

  // 최신 생성 시각 기준 10초 쿨다운 하이드레이션 (클라이언트 시계 편차 보호 포함)
  useEffect(() => {
    function syncCooldown() {
      if (!latest?.created_at) {
        setCooldownLeftSec(0);
        return;
      }
      const createdMs = new Date(latest.created_at).getTime();
      const elapsedMs = Date.now() - createdMs;
      if (elapsedMs < -60_000) {
        setCooldownLeftSec(0);
        return;
      }
      const left = Math.ceil((10_000 - Math.max(0, elapsedMs)) / 1000);
      setCooldownLeftSec(left > 0 ? left : 0);
    }

    syncCooldown();
    const timer = setInterval(syncCooldown, 1000);
    return () => clearInterval(timer);
  }, [latest?.created_at]);

  const safeDayPlans = Array.isArray(latest?.itinerary_json)
    ? latest.itinerary_json.filter(
        (d): d is NonNullable<typeof d> =>
          Boolean(d && typeof d === "object" && typeof d.day === "number" && Array.isArray(d.stops))
      )
    : [];

  const placeNameMap = new Map(places.map((p) => [p.id, p.name]));

  const canRequest =
    (actorRole === "host" || actorRole === "member") &&
    tripStatus === "planning" &&
    activePlaceCount > 0 &&
    !loading &&
    cooldownLeftSec === 0;

  async function handleRequestAi() {
    setError(null);
    if (!canRequest) return;

    setLoading(true);
    try {
      const res = await fetch("/api/ai-itinerary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tripId }),
      });
      const data = (await res.json()) as AiItineraryResponse;
      if (!res.ok || !data.ok || !data.recommendation) {
        setError(data.error ?? "AI 동선 추천 생성에 실패했습니다.");
        return;
      }
      onRecommendationCreated(data.recommendation);
    } catch {
      setError("네트워크 오류로 AI 추천을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-orange-600" />
            <h2 className="text-sm font-bold text-stone-900">AI 동선 &amp; 갈등 조정 도우미</h2>
          </div>
          <p className="mt-0.5 text-xs text-stone-500">
            현재 득표·날씨·활성 후보({activePlaceCount}곳)를 종합해 일차별 추천과 중재 팁을 제안합니다.
          </p>
        </div>

        <button
          type="button"
          disabled={!canRequest}
          onClick={handleRequestAi}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Sparkles className="h-3.5 w-3.5 text-amber-300" />
          <span>
            {loading
              ? "AI가 동선 짜는 중..."
              : cooldownLeftSec > 0
              ? `재요청 대기 (${cooldownLeftSec}초)`
              : "AI 동선 추천 받기"}
          </span>
        </button>
      </div>

      {activePlaceCount === 0 && (
        <p className="mb-3 rounded-xl border border-dashed border-stone-200 bg-stone-50 p-3 text-xs text-stone-500">
          활성 장소 후보(제안 대기·투표 중·확정)가 최소 1개 이상 있어야 AI 추천을 요청할 수 있습니다.
        </p>
      )}

      {error && (
        <div className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {!latest ? (
        <div className="rounded-xl border border-dashed border-stone-200 p-6 text-center text-xs text-stone-500">
          아직 생성된 AI 동선 추천이 없습니다. 장소를 추가하고 투표를 모은 뒤 추천을 받아보세요.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-2.5 py-0.5 font-semibold ${
                  latest.source === "gemini"
                    ? "bg-orange-100 text-orange-800"
                    : "bg-amber-100 text-amber-900"
                }`}
              >
                {latest.source === "gemini" ? "Gemini AI 추천" : "규칙 기반 폴백 추천"}
              </span>
              <span className="text-stone-500">요청: {latest.requester_nickname}</span>
            </div>
            <span className="text-[11px] text-stone-400" suppressHydrationWarning>
              {formatKstTimestamp(latest.created_at)}
            </span>
          </div>

          {latest.source === "fallback" && latest.fallback_reason && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{latest.fallback_reason}</span>
            </div>
          )}

          <p className="rounded-xl bg-stone-50 p-3.5 text-xs leading-relaxed text-stone-800">
            {latest.summary}
          </p>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-orange-100 bg-orange-50/60 p-3 text-xs">
              <p className="font-bold text-orange-900">갈등 조정 팁</p>
              <p className="mt-1 leading-relaxed text-orange-950/90">{latest.conflict_tip}</p>
            </div>
            <div className="rounded-xl border border-sky-100 bg-sky-50/60 p-3 text-xs">
              <p className="font-bold text-sky-900">날씨 맞춤 팁</p>
              <p className="mt-1 leading-relaxed text-sky-950/90">{latest.weather_tip}</p>
            </div>
          </div>

          <div className="space-y-2.5">
            {safeDayPlans.map((dayPlan, dayIdx) => (
              <div
                key={`${dayPlan.day}-${dayIdx}`}
                className="rounded-xl border border-stone-200 p-3 text-xs"
              >
                <p className="font-bold text-stone-900">
                  {dayPlan.day}일차 · {dayPlan.theme ?? "추천 동선"}
                </p>
                <ul className="mt-2 space-y-1.5">
                  {dayPlan.stops
                    .filter((s) => Boolean(s && typeof s === "object" && typeof s.place_id === "string"))
                    .map((stop, idx) => (
                      <li key={`${dayPlan.day}-${stop.place_id}-${idx}`} className="flex items-start gap-2">
                        <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-stone-200 text-[10px] font-bold text-stone-700">
                          {idx + 1}
                        </span>
                        <div>
                          <span className="font-semibold text-stone-800">
                            {placeNameMap.get(stop.place_id) ?? stop.name ?? "장소"}
                          </span>
                          <span className="ml-1.5 text-stone-500">— {stop.reason ?? ""}</span>
                        </div>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>

          {previousRecommendations.length > 0 && (
            <div className="border-t border-stone-100 pt-3">
              <button
                type="button"
                onClick={() => setShowHistory((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-stone-600 hover:text-stone-900"
              >
                {showHistory ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                <span>이전 추천 이력 {previousRecommendations.length}건 {showHistory ? "접기" : "보기"}</span>
              </button>

              {showHistory && (
                <div className="mt-2.5 space-y-2">
                  {previousRecommendations.map((rec) => (
                    <div key={rec.id} className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs">
                      <div className="flex items-center justify-between text-[11px] text-stone-500">
                        <span>
                          {rec.source === "gemini" ? "Gemini" : "폴백"} · {rec.requester_nickname}
                        </span>
                        <span suppressHydrationWarning>{formatKstTimestamp(rec.created_at)}</span>
                      </div>
                      <p className="mt-1 text-stone-700">{rec.summary}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
