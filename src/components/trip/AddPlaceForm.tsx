"use client";

import { useState } from "react";
import { PlusCircle } from "lucide-react";
import { canCreatePlace } from "@/lib/domain/stateMachine";
import { validatePlaceInput } from "@/lib/domain/validation";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import {
  PLACE_CATEGORY_LABELS,
  type ActorRole,
  type Place,
  type PlaceCategory,
  type TripStatus,
} from "@/types/database";

interface AddPlaceFormProps {
  tripId: string;
  tripStatus: TripStatus;
  dayCount: number;
  actorRole: ActorRole;
  currentUserId: string | null;
  currentUserNickname: string;
  onCreated: (place: Place) => void;
}

const CATEGORIES: PlaceCategory[] = ["food", "sightseeing", "cafe", "stay", "etc"];

export function AddPlaceForm({
  tripId,
  tripStatus,
  dayCount,
  actorRole,
  currentUserId,
  currentUserNickname,
  onCreated,
}: AddPlaceFormProps) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<PlaceCategory>("food");
  const [estimatedCost, setEstimatedCost] = useState("0");
  const [preferredDay, setPreferredDay] = useState("");
  const [memo, setMemo] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const perm = canCreatePlace({ tripStatus, actorRole });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!perm.allowed || !currentUserId) {
      setError(perm.reason ?? "장소를 제안할 권한이 없습니다.");
      return;
    }

    const check = validatePlaceInput(
      {
        name,
        category,
        memo,
        estimatedCost,
        preferredDay: preferredDay === "" ? null : Number(preferredDay),
      },
      dayCount
    );

    if (!check.valid || !check.data) {
      setError(check.error ?? "입력값을 확인해 주세요.");
      return;
    }

    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setError("Supabase 연결이 설정되지 않았습니다.");
      return;
    }

    setSubmitting(true);
    try {
      const { data, error: insertError } = await supabase
        .from("places")
        .insert({
          trip_id: tripId,
          created_by: currentUserId,
          creator_nickname: currentUserNickname || "여행자",
          name: check.data.name,
          category: check.data.category,
          memo: check.data.memo,
          estimated_cost: check.data.estimatedCost,
          preferred_day: check.data.preferredDay,
        })
        .select("*")
        .single<Place>();

      if (insertError || !data) {
        setError(insertError?.message ?? "장소 추가에 실패했습니다.");
        return;
      }

      onCreated(data);
      setName("");
      setEstimatedCost("0");
      setPreferredDay("");
      setMemo("");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <PlusCircle className="h-4 w-4 text-orange-600" />
        <h2 className="text-sm font-bold text-stone-900">장소 후보 제안하기</h2>
      </div>

      {!perm.allowed ? (
        <p className="rounded-xl border border-dashed border-stone-200 bg-stone-50 p-3 text-xs text-stone-500">
          {perm.reason}
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3">
          {error && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-stone-700">장소명 (1~50자)</label>
              <input
                type="text"
                maxLength={50}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="예: 우진해장국 본점"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">카테고리</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as PlaceCategory)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-orange-500"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {PLACE_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">희망 일차</label>
              <select
                value={preferredDay}
                onChange={(e) => setPreferredDay(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-orange-500"
              >
                <option value="">일차 미정</option>
                {Array.from({ length: dayCount }, (_, idx) => idx + 1).map((d) => (
                  <option key={d} value={d}>
                    {d}일차
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">예상 비용 (원)</label>
              <input
                type="number"
                min={0}
                max={100000000}
                step={1000}
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-stone-700">추천 이유 / 메모 (최대 200자)</label>
              <input
                type="text"
                maxLength={200}
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="예: 웨이팅 있어도 아침 일찍 가면 좋아요"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
              />
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-orange-600 py-2 text-sm font-semibold text-white transition hover:bg-orange-700 disabled:opacity-50"
              >
                {submitting ? "등록 중..." : "후보 올리기"}
              </button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
