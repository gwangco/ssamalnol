"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, CalendarCheck, Check, Copy, RotateCcw } from "lucide-react";
import { formatConfirmedItineraryText } from "@/lib/domain/itineraryExport";
import { canReorderConfirmedPlace } from "@/lib/domain/stateMachine";
import {
  PLACE_CATEGORY_LABELS,
  type ActorRole,
  type Place,
  type Trip,
} from "@/types/database";

interface ConfirmedItineraryProps {
  trip: Trip;
  dayCount: number;
  places: readonly Place[];
  actorRole: ActorRole;
  onMovePlace: (placeId: string, options: { targetDay?: number; direction?: "up" | "down" }) => Promise<void>;
  onUnconfirm: (place: Place) => Promise<void>;
}

export function ConfirmedItinerary({
  trip,
  dayCount,
  places,
  actorRole,
  onMovePlace,
  onUnconfirm,
}: ConfirmedItineraryProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const confirmedPlaces = places
    .filter((p) => p.status === "confirmed" && p.confirmed_day !== null)
    .sort((a, b) => {
      const dayDiff = (a.confirmed_day ?? 99) - (b.confirmed_day ?? 99);
      if (dayDiff !== 0) return dayDiff;
      const orderDiff = (a.confirmed_order ?? 9999) - (b.confirmed_order ?? 9999);
      if (orderDiff !== 0) return orderDiff;
      const timeDiff = a.created_at.localeCompare(b.created_at);
      return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
    });

  const exportText = formatConfirmedItineraryText({
    tripTitle: trip.title,
    destination: trip.destination,
    startDate: trip.start_date,
    endDate: trip.end_date,
    places: confirmedPlaces,
  });

  async function handleCopyText() {
    if (!exportText) return;
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(exportText);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopyError(true);
    }
  }

  async function runBusy(placeId: string, fn: () => Promise<void>) {
    if (busyId === placeId) return;
    setBusyId(placeId);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarCheck className="h-4 w-4 text-emerald-600" />
          <h2 className="text-sm font-bold text-stone-900">
            확정된 여행 일정 ({confirmedPlaces.length}곳)
          </h2>
        </div>

        <button
          type="button"
          disabled={confirmedPlaces.length === 0}
          onClick={handleCopyText}
          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-45"
          title={confirmedPlaces.length === 0 ? "확정된 장소가 있어야 복사할 수 있습니다" : "메신저 공유용 일정 복사"}
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              <span>일정 복사됨!</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>{copyError ? "복사 실패(권한 확인)" : "일정 텍스트 복사"}</span>
            </>
          )}
        </button>
      </div>

      {confirmedPlaces.length === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-200 p-6 text-center text-xs text-stone-500">
          아직 확정된 장소가 없습니다. 방장이 &lsquo;투표 중&rsquo; 후보에서 일차를 선택해 확정하면 이곳에 정리됩니다.
        </div>
      ) : (
        <div className="space-y-4">
          {Array.from({ length: dayCount }, (_, i) => i + 1).map((day) => {
            const dayItems = confirmedPlaces.filter((p) => p.confirmed_day === day);
            return (
              <div key={day} className="rounded-xl border border-stone-200/80 bg-stone-50/50 p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-bold text-emerald-800">{day}일차</h3>
                  <span className="text-[11px] text-stone-500">{dayItems.length}곳</span>
                </div>

                {dayItems.length === 0 ? (
                  <p className="text-[11px] text-stone-400">배치된 장소가 없습니다.</p>
                ) : (
                  <ol className="space-y-2">
                    {dayItems.map((item, idx) => {
                      const canEdit = canReorderConfirmedPlace({
                        tripStatus: trip.status,
                        actorRole,
                        placeStatus: item.status,
                      }).allowed;

                      return (
                        <li
                          key={item.id}
                          className="flex flex-col justify-between gap-2 rounded-xl border border-stone-200 bg-white p-3 sm:flex-row sm:items-center"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-800">
                                {idx + 1}
                              </span>
                              <span className="text-sm font-bold text-stone-900">{item.name}</span>
                              <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-medium text-stone-600">
                                {PLACE_CATEGORY_LABELS[item.category]}
                              </span>
                            </div>
                            <p className="pl-7 text-[11px] text-stone-500">
                              {item.estimated_cost > 0
                                ? `예상 ${item.estimated_cost.toLocaleString("ko-KR")}원`
                                : "미정/무료"}
                              {item.memo ? ` · ${item.memo}` : ""}
                            </p>
                          </div>

                          {canEdit && (
                            <div className="flex items-center gap-1 pl-7 sm:pl-0">
                              <select
                                value={item.confirmed_day ?? day}
                                disabled={busyId === item.id}
                                onChange={(e) =>
                                  void runBusy(item.id, () =>
                                    onMovePlace(item.id, { targetDay: Number(e.target.value) })
                                  )
                                }
                                aria-label={`${item.name} 일차 변경`}
                                className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-700"
                              >
                                {Array.from({ length: dayCount }, (_, d) => d + 1).map((d) => (
                                  <option key={d} value={d}>
                                    {d}일차
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={idx === 0 || busyId === item.id}
                                onClick={() =>
                                  void runBusy(item.id, () =>
                                    onMovePlace(item.id, { direction: "up" })
                                  )
                                }
                                className="rounded-lg border border-stone-200 p-1 text-stone-600 hover:bg-stone-100 disabled:opacity-35"
                                title="위로 이동"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === dayItems.length - 1 || busyId === item.id}
                                onClick={() =>
                                  void runBusy(item.id, () =>
                                    onMovePlace(item.id, { direction: "down" })
                                  )
                                }
                                className="rounded-lg border border-stone-200 p-1 text-stone-600 hover:bg-stone-100 disabled:opacity-35"
                                title="아래로 이동"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => void runBusy(item.id, () => onUnconfirm(item))}
                                className="rounded-lg border border-stone-200 p-1 text-stone-500 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-35"
                                title="확정 철회(투표로 되돌리기)"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
