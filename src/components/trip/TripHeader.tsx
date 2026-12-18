"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Calendar,
  Check,
  Globe,
  KeyRound,
  Lock,
  LockOpen,
  MapPin,
  Share2,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { canToggleTripLock } from "@/lib/domain/stateMachine";
import type { ActorRole, Trip, TripMember } from "@/types/database";

export type RealtimeConnectionStatus = "connecting" | "connected" | "disconnected";

interface TripHeaderProps {
  trip: Trip;
  dayCount: number;
  actorRole: ActorRole;
  inviteCode: string | null;
  members: readonly TripMember[];
  realtimeStatus: RealtimeConnectionStatus;
  onToggleLock: () => Promise<void>;
  onTogglePublicShared: () => Promise<void>;
  settingsPending: boolean;
}

export function TripHeader({
  trip,
  dayCount,
  actorRole,
  inviteCode,
  members,
  realtimeStatus,
  onToggleLock,
  onTogglePublicShared,
  settingsPending,
}: TripHeaderProps) {
  const [copiedType, setCopiedType] = useState<"invite" | "share" | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHost = canToggleTripLock({ actorRole }).allowed;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function handleCopy(type: "invite" | "share") {
    try {
      const value =
        type === "invite"
          ? inviteCode ?? ""
          : `${window.location.origin}/trips/${trip.id}`;
      if (!value) return;
      await navigator.clipboard.writeText(value);
      setCopiedType(type);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // 클립보드 권한 거부 시 조용히 무시
    }
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                actorRole === "host"
                  ? "bg-orange-100 text-orange-800"
                  : actorRole === "member"
                  ? "bg-sky-100 text-sky-800"
                  : "bg-stone-100 text-stone-700"
              }`}
            >
              {actorRole === "host" ? "내 역할: 방장" : actorRole === "member" ? "내 역할: 일행" : "읽기 전용 열람"}
            </span>

            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                trip.status === "locked"
                  ? "bg-stone-800 text-white"
                  : "bg-emerald-100 text-emerald-800"
              }`}
            >
              {trip.status === "locked" ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
              {trip.status === "locked" ? "일정 잠금됨" : "계획 중"}
            </span>

            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                realtimeStatus === "connected"
                  ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                  : realtimeStatus === "connecting"
                  ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                  : "bg-red-50 text-red-700 ring-1 ring-red-200"
              }`}
            >
              {realtimeStatus === "disconnected" ? (
                <WifiOff className="h-3 w-3" />
              ) : (
                <Wifi className="h-3 w-3" />
              )}
              {realtimeStatus === "connected"
                ? "실시간 연결됨"
                : realtimeStatus === "connecting"
                ? "실시간 재연결 중"
                : "연결 끊김"}
            </span>
          </div>

          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">{trip.title}</h1>

          <div className="flex flex-wrap items-center gap-4 text-xs text-stone-600">
            <span className="inline-flex items-center gap-1 font-medium">
              <MapPin className="h-3.5 w-3.5 text-orange-600" />
              {trip.destination}
            </span>
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5 text-orange-600" />
              {trip.start_date} ~ {trip.end_date} ({dayCount}일)
            </span>
            <span className="inline-flex items-center gap-1">
              <Users className="h-3.5 w-3.5 text-orange-600" />
              참여 멤버 {members.length}명
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {inviteCode && (
            <button
              type="button"
              onClick={() => handleCopy("invite")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-900 transition hover:bg-orange-100"
            >
              {copiedType === "invite" ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <KeyRound className="h-3.5 w-3.5" />
              )}
              <span>초대코드: {inviteCode}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleCopy("share")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 transition hover:bg-stone-50"
          >
            {copiedType === "share" ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                <span>링크 복사됨</span>
              </>
            ) : (
              <>
                <Share2 className="h-3.5 w-3.5" />
                <span>공유 링크 복사</span>
              </>
            )}
          </button>

          {isHost && (
            <>
              <button
                type="button"
                disabled={settingsPending}
                onClick={onTogglePublicShared}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition disabled:opacity-50 ${
                  trip.is_public_shared
                    ? "border-sky-200 bg-sky-50 text-sky-900 hover:bg-sky-100"
                    : "border-stone-200 bg-stone-100 text-stone-700 hover:bg-stone-200"
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                <span>{trip.is_public_shared ? "외부 공유 ON" : "외부 공유 OFF"}</span>
              </button>

              <button
                type="button"
                disabled={settingsPending}
                onClick={onToggleLock}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white transition disabled:opacity-50 ${
                  trip.status === "planning"
                    ? "bg-stone-900 hover:bg-stone-800"
                    : "bg-emerald-600 hover:bg-emerald-700"
                }`}
              >
                {trip.status === "planning" ? (
                  <>
                    <Lock className="h-3.5 w-3.5" />
                    <span>일정 잠그기</span>
                  </>
                ) : (
                  <>
                    <LockOpen className="h-3.5 w-3.5" />
                    <span>잠금 해제</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* 참여 멤버 목록 (이메일 비공개, 닉네임·역할만 표시) */}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-500">
          함께하는 멤버:
        </span>
        {members.map((m) => (
          <span
            key={m.id}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs ${
              m.role === "host"
                ? "bg-orange-50 font-semibold text-orange-800 ring-1 ring-orange-200"
                : "bg-stone-100 font-medium text-stone-700"
            }`}
          >
            <span>{m.nickname}</span>
            <span className="text-[10px] opacity-75">
              ({m.role === "host" ? "방장" : "일행"})
            </span>
          </span>
        ))}
      </div>
    </section>
  );
}
