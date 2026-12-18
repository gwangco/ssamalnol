"use client";

import { useState } from "react";
import {
  CheckCircle2,
  RotateCcw,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Vote as VoteIcon,
  XCircle,
} from "lucide-react";
import {
  canDeletePlace,
  canTransitionPlaceStatus,
  canVoteOnPlace,
} from "@/lib/domain/stateMachine";
import {
  PLACE_CATEGORY_LABELS,
  PLACE_STATUS_LABELS,
  type ActorRole,
  type ConsensusLabel,
  type Place,
  type PlaceStatus,
  type TripStatus,
  type VoteSummary,
  type VoteValue,
} from "@/types/database";

interface PlaceCardProps {
  place: Place;
  tripStatus: TripStatus;
  dayCount: number;
  actorRole: ActorRole;
  currentUserId: string | null;
  voteSummary: VoteSummary;
  onVote: (place: Place, value: VoteValue) => Promise<void>;
  onTransition: (place: Place, nextStatus: PlaceStatus, confirmedDay?: number) => Promise<void>;
  onDelete: (place: Place) => Promise<void>;
}

const CONSENSUS_STYLES: Record<ConsensusLabel, string> = {
  "만장일치 찬성": "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200",
  "찬성 우세": "bg-sky-100 text-sky-800",
  "의견 팽팽": "bg-amber-100 text-amber-800",
  "보류 권고": "bg-rose-100 text-rose-800",
  "투표 대기": "bg-stone-100 text-stone-600",
};

const STATUS_STYLES: Record<PlaceStatus, string> = {
  proposed: "bg-stone-100 text-stone-700",
  voting: "bg-orange-100 text-orange-800",
  confirmed: "bg-emerald-600 text-white",
  rejected: "bg-stone-200 text-stone-500",
};

export function PlaceCard({
  place,
  tripStatus,
  dayCount,
  actorRole,
  currentUserId,
  voteSummary,
  onVote,
  onTransition,
  onDelete,
}: PlaceCardProps) {
  const [confirmDay, setConfirmDay] = useState<number>(place.preferred_day ?? 1);
  const [busy, setBusy] = useState(false);

  const votePerm = canVoteOnPlace({ tripStatus, actorRole, placeStatus: place.status });
  const deletePerm = canDeletePlace({
    tripStatus,
    actorRole,
    actorUserId: currentUserId,
    placeCreatedBy: place.created_by,
    placeStatus: place.status,
    voteCount: voteSummary.totalVotes,
  });

  async function runAction(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      className={`rounded-2xl border p-4 transition ${
        place.status === "rejected"
          ? "border-stone-200 bg-stone-50/80 opacity-80"
          : "border-stone-200 bg-white shadow-sm"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLES[place.status]}`}>
              {PLACE_STATUS_LABELS[place.status]}
            </span>
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
              {PLACE_CATEGORY_LABELS[place.category]}
            </span>
            {place.status === "confirmed" && place.confirmed_day !== null ? (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                {place.confirmed_day}일차 확정
              </span>
            ) : (
              place.preferred_day !== null && (
                <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] text-stone-600">
                  희망 {place.preferred_day}일차
                </span>
              )
            )}
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${CONSENSUS_STYLES[voteSummary.consensus]}`}>
              {voteSummary.consensus}
            </span>
          </div>

          <h3 className="text-base font-bold text-stone-900">{place.name}</h3>
        </div>

        {deletePerm.allowed && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction(() => onDelete(place))}
            className="rounded-lg p-1.5 text-stone-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
            title="장소 삭제"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      {place.memo && <p className="mt-2 text-xs leading-relaxed text-stone-600">{place.memo}</p>}

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500">
        <span>
          제안: <strong className="font-medium text-stone-700">{place.creator_nickname}</strong>
        </span>
        <span>
          예상 비용:{" "}
          <strong className="font-medium text-stone-700">
            {place.estimated_cost > 0 ? `${place.estimated_cost.toLocaleString("ko-KR")}원` : "미정/무료"}
          </strong>
        </span>
      </div>

      {/* 투표 바 */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!votePerm.allowed || busy}
            onClick={() => void runAction(() => onVote(place, 1))}
            className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
              voteSummary.myVote === 1
                ? "bg-orange-600 text-white shadow-sm"
                : "border border-stone-200 bg-stone-50 text-stone-700 hover:bg-orange-50"
            }`}
          >
            <ThumbsUp className="h-3.5 w-3.5" />
            <span>가고 싶어요 {voteSummary.up}</span>
          </button>

          <button
            type="button"
            disabled={!votePerm.allowed || busy}
            onClick={() => void runAction(() => onVote(place, -1))}
            className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
              voteSummary.myVote === -1
                ? "bg-stone-800 text-white shadow-sm"
                : "border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
            }`}
          >
            <ThumbsDown className="h-3.5 w-3.5" />
            <span>패스 {voteSummary.down}</span>
          </button>
        </div>

        <span className="text-xs font-bold text-stone-600">
          순득표 {voteSummary.score >= 0 ? `+${voteSummary.score}` : voteSummary.score}
        </span>
      </div>

      {/* 방장 상태 전이 컨트롤 */}
      {actorRole === "host" && tripStatus === "planning" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
          {canTransitionPlaceStatus({
            tripStatus,
            actorRole,
            fromStatus: place.status,
            toStatus: "voting",
          }).allowed && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction(() => onTransition(place, "voting"))}
              className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-800 hover:bg-orange-100 disabled:opacity-50"
            >
              <VoteIcon className="h-3.5 w-3.5" />
              <span>{place.status === "confirmed" ? "확정 철회(투표로)" : "투표 시작"}</span>
            </button>
          )}

          {place.status === "voting" && (
            <>
              <div className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 p-1">
                <select
                  value={confirmDay}
                  onChange={(e) => setConfirmDay(Number(e.target.value))}
                  aria-label="확정 일차 선택"
                  className="rounded bg-white px-1.5 py-0.5 text-xs font-semibold text-emerald-900 outline-none"
                >
                  {Array.from({ length: dayCount }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      {d}일차
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction(() => onTransition(place, "confirmed", confirmDay))}
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>확정</span>
                </button>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction(() => onTransition(place, "proposed"))}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-600 hover:bg-stone-100 disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" />
                <span>제안으로</span>
              </button>
            </>
          )}

          {canTransitionPlaceStatus({
            tripStatus,
            actorRole,
            fromStatus: place.status,
            toStatus: "rejected",
          }).allowed && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction(() => onTransition(place, "rejected"))}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-600 hover:bg-stone-100 disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>보류</span>
            </button>
          )}

          {canTransitionPlaceStatus({
            tripStatus,
            actorRole,
            fromStatus: place.status,
            toStatus: "proposed",
          }).allowed &&
            place.status === "rejected" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction(() => onTransition(place, "proposed"))}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>재논의 복원</span>
              </button>
            )}
        </div>
      )}
    </article>
  );
}
