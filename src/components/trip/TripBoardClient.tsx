"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Eye, Lock } from "lucide-react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { Navbar } from "@/components/Navbar";
import { AddPlaceForm } from "@/components/trip/AddPlaceForm";
import { AiPlannerPanel } from "@/components/trip/AiPlannerPanel";
import { ConfirmedItinerary } from "@/components/trip/ConfirmedItinerary";
import { PlaceCard } from "@/components/trip/PlaceCard";
import { TripHeader, type RealtimeConnectionStatus } from "@/components/trip/TripHeader";
import { WeatherStrip } from "@/components/trip/WeatherStrip";
import { canDeletePlace, canTransitionPlaceStatus, canVoteOnPlace } from "@/lib/domain/stateMachine";
import { cleanText, getTripDayCount } from "@/lib/domain/validation";
import { aggregatePlaceVotes, sortPlacesByPriority } from "@/lib/domain/votes";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import type {
  ActorRole,
  AiRecommendation,
  Place,
  PlaceStatus,
  Trip,
  TripMember,
  Vote,
  VoteValue,
} from "@/types/database";

interface TripBoardClientProps {
  initialTrip: Trip;
  initialMembers: TripMember[];
  initialPlaces: Place[];
  initialVotes: Vote[];
  initialRecommendations: AiRecommendation[];
  initialInviteCode: string | null;
  initialUserId: string | null;
  initialUserNickname: string | null;
}

type PlaceFilterTab = "all" | PlaceStatus;

function upsertById<T extends { id: string }>(list: readonly T[], item: T): T[] {
  const exists = list.some((x) => x.id === item.id);
  if (exists) {
    return list.map((x) => (x.id === item.id ? item : x));
  }
  return [...list, item];
}

export function TripBoardClient({
  initialTrip,
  initialMembers,
  initialPlaces,
  initialVotes,
  initialRecommendations,
  initialInviteCode,
  initialUserId,
  initialUserNickname,
}: TripBoardClientProps) {
  const [trip, setTrip] = useState<Trip>(initialTrip);
  const [members, setMembers] = useState<TripMember[]>(initialMembers);
  const [places, setPlaces] = useState<Place[]>(initialPlaces);
  const [votes, setVotes] = useState<Vote[]>(initialVotes);
  const [recommendations, setRecommendations] = useState<AiRecommendation[]>(initialRecommendations);
  const [inviteCode, setInviteCode] = useState<string | null>(initialInviteCode);
  const [currentUserId, setCurrentUserId] = useState<string | null>(initialUserId);
  const [userNickname, setUserNickname] = useState<string | null>(initialUserNickname);

  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeConnectionStatus>("connecting");
  const [channelVersion, setChannelVersion] = useState(0);
  const [accessRevoked, setAccessRevoked] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [settingsPending, setSettingsPending] = useState(false);
  const [filterTab, setFilterTab] = useState<PlaceFilterTab>("all");

  const channelRef = useRef<RealtimeChannel | null>(null);
  const currentUserIdRef = useRef<string | null>(initialUserId);
  const membersRef = useRef<TripMember[]>(initialMembers);
  const isPublicSharedRef = useRef<boolean>(initialTrip.is_public_shared);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    currentUserIdRef.current = currentUserId;
  }, [currentUserId]);

  useEffect(() => {
    membersRef.current = members;
  }, [members]);

  useEffect(() => {
    isPublicSharedRef.current = trip.is_public_shared;
  }, [trip.is_public_shared]);

  const myMember = useMemo(
    () => (currentUserId ? members.find((m) => m.user_id === currentUserId) ?? null : null),
    [members, currentUserId]
  );

  const actorRole: ActorRole = myMember ? myMember.role : "viewer";
  const dayCount = getTripDayCount(trip.start_date, trip.end_date) ?? 1;

  const refreshBoardSnapshot = useCallback(async () => {
    const supabase = createBrowserSupabaseClient();
    if (!supabase || !mountedRef.current) return;

    const { data: freshTrip, error: tripErr } = await supabase
      .from("trips")
      .select("id, title, destination, start_date, end_date, status, is_public_shared, created_by, created_at")
      .eq("id", trip.id)
      .maybeSingle<Trip>();

    if (!mountedRef.current) return;

    if (tripErr) {
      setActionError("일시적 네트워크 오류로 최신 보드 상태를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
      return;
    }

    if (!freshTrip) {
      setAccessRevoked(true);
      return;
    }

    const [{ data: mData }, { data: pData }, { data: vData }, { data: aiData }] = await Promise.all([
      supabase.from("trip_members").select("*").eq("trip_id", trip.id).order("joined_at", { ascending: true }),
      supabase.from("places").select("*").eq("trip_id", trip.id).order("created_at", { ascending: true }),
      supabase.from("votes").select("*").eq("trip_id", trip.id),
      supabase
        .from("ai_recommendations")
        .select("*")
        .eq("trip_id", trip.id)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

    if (!mountedRef.current) return;

    const nextMembers = (mData ?? []) as TripMember[];
    setTrip(freshTrip);
    setMembers(nextMembers);
    setPlaces((pData ?? []) as Place[]);
    setVotes((vData ?? []) as Vote[]);
    setRecommendations((aiData ?? []) as AiRecommendation[]);

    const uid = currentUserIdRef.current;
    const stillMember = uid ? nextMembers.some((m) => m.user_id === uid) : false;
    if (stillMember) {
      const { data: inv } = await supabase
        .from("trip_invites")
        .select("invite_code")
        .eq("trip_id", trip.id)
        .maybeSingle<{ invite_code: string }>();
      if (!mountedRef.current) return;
      setInviteCode(inv?.invite_code ?? null);
    } else {
      setInviteCode(null);
      if (!freshTrip.is_public_shared) {
        setAccessRevoked(true);
      }
    }
  }, [trip.id]);

  // Auth 상태 변화(로그인·로그아웃·토큰 갱신) 동기화 (Ref 사용으로 재등록 방지)
  useEffect(() => {
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!mountedRef.current) return;

      if (session?.access_token) {
        await supabase.realtime.setAuth(session.access_token);
      }

      if (event === "INITIAL_SESSION") {
        return;
      }

      const prevUid = currentUserIdRef.current;
      const nextUid = session?.user?.id ?? null;

      if (event === "SIGNED_OUT" || !nextUid) {
        setCurrentUserId(null);
        setInviteCode(null);
        setUserNickname(null);
        if (!isPublicSharedRef.current) {
          setAccessRevoked(true);
        }
        if (prevUid !== null) {
          setChannelVersion((v) => v + 1);
        }
        return;
      }

      if (event === "SIGNED_IN") {
        setCurrentUserId(nextUid);
        const metaNick =
          typeof session?.user?.user_metadata?.nickname === "string"
            ? cleanText(session.user.user_metadata.nickname).slice(0, 20) || null
            : null;
        if (metaNick) setUserNickname(metaNick);
        if (nextUid !== prevUid) {
          setChannelVersion((v) => v + 1);
        }
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  // Supabase Realtime 단일 채널 구독 + 재연결/갭 복구
  useEffect(() => {
    if (accessRevoked) return;
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;

    let cleaningUp = false;
    setRealtimeStatus("connecting");

    const channel = supabase
      .channel(`trip-board-${trip.id}-${channelVersion}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "trips", filter: `id=eq.${trip.id}` },
        (payload) => {
          if (payload.eventType === "UPDATE" && payload.new) {
            const updated = payload.new as Trip;
            setTrip(updated);
            const uid = currentUserIdRef.current;
            const isMem = uid ? membersRef.current.some((m) => m.user_id === uid) : false;
            if (!updated.is_public_shared && !isMem) {
              setAccessRevoked(true);
            }
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "trip_members", filter: `trip_id=eq.${trip.id}` },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const m = payload.new as TripMember;
            setMembers((prev) => upsertById(prev, m));
            if (payload.eventType === "INSERT" && m.user_id === currentUserIdRef.current) {
              void refreshBoardSnapshot();
            }
          } else if (payload.eventType === "DELETE" && payload.old?.id) {
            setMembers((prev) => prev.filter((m) => m.id !== payload.old.id));
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "places", filter: `trip_id=eq.${trip.id}` },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const p = payload.new as Place;
            setPlaces((prev) => upsertById(prev, p));
          } else if (payload.eventType === "DELETE" && payload.old?.id) {
            const deletedPlaceId = payload.old.id as string;
            setPlaces((prev) => prev.filter((p) => p.id !== deletedPlaceId));
            setVotes((prev) => prev.filter((v) => v.place_id !== deletedPlaceId));
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "votes", filter: `trip_id=eq.${trip.id}` },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const v = payload.new as Vote;
            setVotes((prev) => upsertById(prev, v));
          } else if (payload.eventType === "DELETE" && payload.old?.id) {
            setVotes((prev) => prev.filter((v) => v.id !== payload.old.id));
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "ai_recommendations", filter: `trip_id=eq.${trip.id}` },
        (payload) => {
          const rec = payload.new as AiRecommendation;
          setRecommendations((prev) => {
            if (prev.some((r) => r.id === rec.id)) return prev;
            return [rec, ...prev].slice(0, 10);
          });
        }
      )
      .on("broadcast", { event: "visibility_revoked" }, () => {
        const uid = currentUserIdRef.current;
        const isMem = uid ? membersRef.current.some((m) => m.user_id === uid) : false;
        if (!isMem) {
          setAccessRevoked(true);
        }
      })
      .subscribe((status) => {
        if (cleaningUp || !mountedRef.current) return;
        if (status === "SUBSCRIBED") {
          setRealtimeStatus("connected");
          void refreshBoardSnapshot();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setRealtimeStatus("disconnected");
        }
      });

    channelRef.current = channel;

    return () => {
      cleaningUp = true;
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [trip.id, channelVersion, accessRevoked, refreshBoardSnapshot]);

  // 브라우저 포커스/온라인 복귀 시 갭 복구
  useEffect(() => {
    if (accessRevoked) return;

    function handleResume() {
      if (document.visibilityState === "visible") {
        void refreshBoardSnapshot();
      }
    }

    window.addEventListener("online", handleResume);
    document.addEventListener("visibilitychange", handleResume);
    return () => {
      window.removeEventListener("online", handleResume);
      document.removeEventListener("visibilitychange", handleResume);
    };
  }, [accessRevoked, refreshBoardSnapshot]);

  const votesByPlace = useMemo(() => {
    const grouped = new Map<string, Vote[]>();
    for (const v of votes) {
      const list = grouped.get(v.place_id) ?? [];
      list.push(v);
      grouped.set(v.place_id, list);
    }

    const summaryMap = new Map<string, ReturnType<typeof aggregatePlaceVotes>>();
    for (const p of places) {
      summaryMap.set(
        p.id,
        aggregatePlaceVotes(grouped.get(p.id) ?? [], currentUserId, members.length)
      );
    }
    return summaryMap;
  }, [places, votes, currentUserId, members.length]);

  const sortedPlaces = useMemo(
    () => sortPlacesByPriority(places, votesByPlace),
    [places, votesByPlace]
  );

  const filteredPlaces = useMemo(() => {
    if (filterTab === "all") return sortedPlaces;
    return sortedPlaces.filter((p) => p.status === filterTab);
  }, [sortedPlaces, filterTab]);

  const activePlaceCount = useMemo(
    () => places.filter((p) => p.status !== "rejected").length,
    [places]
  );

  async function handleToggleLock() {
    setActionError(null);
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;

    setSettingsPending(true);
    try {
      const nextStatus = trip.status === "planning" ? "locked" : "planning";
      const { data, error } = await supabase
        .rpc("update_trip_settings", {
          p_trip_id: trip.id,
          p_status: nextStatus,
        })
        .single<Trip>();

      if (error || !data) {
        setActionError(error?.message ?? "방 잠금 상태 변경에 실패했습니다.");
        await refreshBoardSnapshot();
        return;
      }
      setTrip(data);
    } finally {
      setSettingsPending(false);
    }
  }

  async function handleTogglePublicShared() {
    setActionError(null);
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;

    setSettingsPending(true);
    try {
      const nextShared = !trip.is_public_shared;
      const { data, error } = await supabase
        .rpc("update_trip_settings", {
          p_trip_id: trip.id,
          p_is_public_shared: nextShared,
        })
        .single<Trip>();

      if (error || !data) {
        setActionError(error?.message ?? "외부 공유 설정 변경에 실패했습니다.");
        await refreshBoardSnapshot();
        return;
      }

      setTrip(data);
      if (!nextShared && channelRef.current) {
        await channelRef.current.send({
          type: "broadcast",
          event: "visibility_revoked",
          payload: {},
        });
      }
    } finally {
      setSettingsPending(false);
    }
  }

  async function handleVote(place: Place, value: VoteValue) {
    setActionError(null);
    const perm = canVoteOnPlace({
      tripStatus: trip.status,
      actorRole,
      placeStatus: place.status,
    });
    if (!perm.allowed || !currentUserId) {
      setActionError(perm.reason ?? "투표 권한이 없습니다.");
      return;
    }

    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;

    const existing = votes.find((v) => v.place_id === place.id && v.user_id === currentUserId);

    if (existing && existing.value === value) {
      const { data, error } = await supabase
        .from("votes")
        .delete()
        .eq("id", existing.id)
        .select("id");

      if (error || !data || data.length === 0) {
        setActionError(error?.message ?? "방 상태가 변경되어 투표를 취소하지 못했습니다. 최신 상태를 불러옵니다.");
        await refreshBoardSnapshot();
        return;
      }
      setVotes((prev) => prev.filter((v) => v.id !== existing.id));
      return;
    }

    if (existing) {
      const { data, error } = await supabase
        .from("votes")
        .update({ value })
        .eq("id", existing.id)
        .select("*")
        .single<Vote>();

      if (error || !data) {
        setActionError(error?.message ?? "방 상태가 변경되어 투표를 수정하지 못했습니다.");
        await refreshBoardSnapshot();
        return;
      }
      setVotes((prev) => upsertById(prev, data));
      return;
    }

    const { data, error } = await supabase
      .from("votes")
      .insert({
        trip_id: trip.id,
        place_id: place.id,
        user_id: currentUserId,
        value,
      })
      .select("*")
      .single<Vote>();

    if (error || !data) {
      setActionError(error?.message ?? "투표 저장에 실패했습니다.");
      await refreshBoardSnapshot();
      return;
    }
    setVotes((prev) => upsertById(prev, data));
  }

  async function handleTransition(place: Place, nextStatus: PlaceStatus, confirmedDay?: number) {
    setActionError(null);
    const check = canTransitionPlaceStatus({
      tripStatus: trip.status,
      actorRole,
      fromStatus: place.status,
      toStatus: nextStatus,
      confirmedDay: nextStatus === "confirmed" ? confirmedDay ?? place.preferred_day ?? 1 : undefined,
      dayCount,
    });
    if (!check.allowed) {
      setActionError(check.reason ?? "허용되지 않은 상태 전이입니다.");
      return;
    }

    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;

    const { data, error } = await supabase
      .rpc("transition_place_status", {
        p_place_id: place.id,
        p_next_status: nextStatus,
        p_confirmed_day: nextStatus === "confirmed" ? confirmedDay ?? place.preferred_day ?? 1 : null,
      })
      .single<Place>();

    if (error || !data) {
      setActionError(error?.message ?? "장소 상태 변경에 실패했습니다.");
      await refreshBoardSnapshot();
      return;
    }
    setPlaces((prev) => upsertById(prev, data));
  }

  async function handleDeletePlace(place: Place) {
    setActionError(null);
    const summary = votesByPlace.get(place.id);
    const perm = canDeletePlace({
      tripStatus: trip.status,
      actorRole,
      actorUserId: currentUserId,
      placeCreatedBy: place.created_by,
      placeStatus: place.status,
      voteCount: summary?.totalVotes ?? 0,
    });
    if (!perm.allowed) {
      setActionError(perm.reason ?? "장소를 삭제할 권한이 없습니다.");
      return;
    }

    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;

    const { data, error } = await supabase
      .from("places")
      .delete()
      .eq("id", place.id)
      .select("id");

    if (error || !data || data.length === 0) {
      setActionError(
        error?.message ?? "이미 투표가 진행되었거나 방 상태가 변경되어 삭제할 수 없습니다. 최신 상태로 동기화합니다."
      );
      await refreshBoardSnapshot();
      return;
    }

    setPlaces((prev) => prev.filter((p) => p.id !== place.id));
    setVotes((prev) => prev.filter((v) => v.place_id !== place.id));
  }

  async function handleMoveConfirmedPlace(
    placeId: string,
    options: { targetDay?: number; direction?: "up" | "down" }
  ) {
    setActionError(null);
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;

    const { error } = await supabase.rpc("move_confirmed_place", {
      p_place_id: placeId,
      p_target_day: options.targetDay ?? null,
      p_direction: options.direction ?? null,
    });

    if (error) {
      setActionError(error.message);
    }
    await refreshBoardSnapshot();
  }

  if (accessRevoked) {
    return (
      <div className="min-h-screen bg-[#fcfaf6]">
        <Navbar nickname={userNickname} isAuthenticated={Boolean(currentUserId)} />
        <main className="mx-auto max-w-lg px-4 py-16 text-center">
          <div className="rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
            <Lock className="mx-auto h-10 w-10 text-stone-400" />
            <h1 className="mt-4 text-lg font-bold text-stone-900">비공개 여행 방으로 전환되었습니다</h1>
            <p className="mt-2 text-xs leading-relaxed text-stone-500">
              방장이 외부 링크 공유를 비활성화했거나 열람 권한이 만료되었습니다. 방 멤버라면 로그인 후 다시 접속해 주세요.
            </p>
            <div className="mt-6 flex justify-center gap-3">
              {!currentUserId && (
                <Link
                  href={`/auth?next=/trips/${trip.id}`}
                  className="rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700"
                >
                  로그인하기
                </Link>
              )}
              <Link
                href="/"
                className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                {currentUserId ? "홈에서 초대코드 입력" : "홈으로 이동"}
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fcfaf6]">
      <Navbar
        nickname={myMember?.nickname ?? userNickname}
        isAuthenticated={Boolean(currentUserId)}
        onSignedOut={() => {
          setInviteCode(null);
          setCurrentUserId(null);
          setUserNickname(null);
        }}
      />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {actorRole === "viewer" && (
          <div className="flex flex-col justify-between gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 shrink-0 text-sky-700" />
              <span>
                현재 <strong>읽기 전용 공유 모드</strong>로 열람 중입니다. 장소 제안·투표에 참여하려면 로그인 후 방장에게 초대 코드를 받아 참여하세요.
              </span>
            </div>
            <Link
              href={currentUserId ? "/" : `/auth?next=/trips/${trip.id}`}
              className="shrink-0 rounded-lg bg-sky-700 px-3 py-1.5 font-semibold text-white hover:bg-sky-800"
            >
              {currentUserId ? "홈에서 초대코드 입력" : "로그인하고 참여하기"}
            </Link>
          </div>
        )}

        {actionError && (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="font-semibold underline"
            >
              닫기
            </button>
          </div>
        )}

        <TripHeader
          trip={trip}
          dayCount={dayCount}
          actorRole={actorRole}
          inviteCode={inviteCode}
          members={members}
          realtimeStatus={realtimeStatus}
          onToggleLock={handleToggleLock}
          onTogglePublicShared={handleTogglePublicShared}
          settingsPending={settingsPending}
        />

        <WeatherStrip
          destination={trip.destination}
          startDate={trip.start_date}
          endDate={trip.end_date}
        />

        <AddPlaceForm
          tripId={trip.id}
          tripStatus={trip.status}
          dayCount={dayCount}
          actorRole={actorRole}
          currentUserId={currentUserId}
          currentUserNickname={myMember?.nickname ?? userNickname ?? "여행자"}
          onCreated={(place) => setPlaces((prev) => upsertById(prev, place))}
        />

        <div className="grid gap-6 lg:grid-cols-12">
          {/* 왼쪽: 후보 장소 및 실시간 투표 보드 */}
          <div className="space-y-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-stone-900">
                장소 후보 &amp; 투표 ({places.length}곳)
              </h2>

              <div className="flex flex-wrap gap-1 rounded-xl bg-stone-100 p-1 text-xs font-medium">
                {(
                  [
                    ["all", "전체"],
                    ["proposed", "제안"],
                    ["voting", "투표중"],
                    ["confirmed", "확정"],
                    ["rejected", "보류"],
                  ] as const
                ).map(([tabKey, tabLabel]) => (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setFilterTab(tabKey)}
                    className={`rounded-lg px-2.5 py-1 transition ${
                      filterTab === tabKey
                        ? "bg-white font-semibold text-stone-900 shadow-sm"
                        : "text-stone-500 hover:text-stone-800"
                    }`}
                  >
                    {tabLabel}
                  </button>
                ))}
              </div>
            </div>

            {filteredPlaces.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-stone-200 bg-white p-8 text-center text-xs text-stone-500">
                해당 상태의 장소가 아직 없습니다. 위 입력창에서 첫 번째 장소를 제안해 보세요!
              </div>
            ) : (
              <div className="space-y-3">
                {filteredPlaces.map((place) => (
                  <PlaceCard
                    key={place.id}
                    place={place}
                    tripStatus={trip.status}
                    dayCount={dayCount}
                    actorRole={actorRole}
                    currentUserId={currentUserId}
                    voteSummary={
                      votesByPlace.get(place.id) ?? {
                        up: 0,
                        down: 0,
                        score: 0,
                        totalVotes: 0,
                        myVote: null,
                        consensus: "투표 대기",
                      }
                    }
                    onVote={handleVote}
                    onTransition={handleTransition}
                    onDelete={handleDeletePlace}
                  />
                ))}
              </div>
            )}
          </div>

          {/* 오른쪽: 확정 일정 타임라인 + AI 동선 추천 */}
          <div className="space-y-6 lg:col-span-5">
            <ConfirmedItinerary
              trip={trip}
              dayCount={dayCount}
              places={places}
              actorRole={actorRole}
              onMovePlace={handleMoveConfirmedPlace}
              onUnconfirm={(p) => handleTransition(p, "voting")}
            />

            <AiPlannerPanel
              tripId={trip.id}
              tripStatus={trip.status}
              actorRole={actorRole}
              activePlaceCount={activePlaceCount}
              places={places}
              recommendations={recommendations}
              onRecommendationCreated={(rec) =>
                setRecommendations((prev) =>
                  prev.some((r) => r.id === rec.id) ? prev : [rec, ...prev].slice(0, 10)
                )
              }
            />
          </div>
        </div>
      </main>
    </div>
  );
}
