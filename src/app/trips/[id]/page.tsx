import Link from "next/link";
import { notFound } from "next/navigation";
import { Lock } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { TripBoardClient } from "@/components/trip/TripBoardClient";
import { isUuid, cleanText } from "@/lib/domain/validation";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AiRecommendation, Place, Trip, TripMember, Vote } from "@/types/database";

export const dynamic = "force-dynamic";

interface TripPageProps {
  params: Promise<{ id: string }>;
}

export default async function TripPage({ params }: TripPageProps) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }

  if (!isSupabaseConfigured()) {
    return (
      <div className="min-h-screen bg-[#fcfaf6]">
        <Navbar nickname={null} isAuthenticated={false} />
        <main className="mx-auto max-w-lg px-4 py-16 text-center">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
            Supabase 환경변수가 설정되지 않아 여행 방을 불러올 수 없습니다.
          </div>
        </main>
      </div>
    );
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    notFound();
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  let userNickname: string | null = null;
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("nickname")
      .eq("id", user.id)
      .maybeSingle();

    userNickname =
      profile?.nickname ??
      (typeof user.user_metadata?.nickname === "string"
        ? cleanText(user.user_metadata.nickname).slice(0, 20) || null
        : null) ??
      (cleanText(user.email?.split("@")[0]).slice(0, 20) || "여행자");
  }

  const { data: trip, error: tripError } = await supabase
    .from("trips")
    .select("id, title, destination, start_date, end_date, status, is_public_shared, created_by, created_at")
    .eq("id", id)
    .maybeSingle<Trip>();

  if (tripError) {
    return (
      <div className="min-h-screen bg-[#fcfaf6]">
        <Navbar nickname={userNickname} isAuthenticated={Boolean(user)} />
        <main className="mx-auto max-w-lg px-4 py-16 text-center">
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
            여행 방 정보를 불러오는 중 오류가 발생했습니다. 잠시 후 새로고침해 주세요.
          </div>
        </main>
      </div>
    );
  }

  if (!trip) {
    return (
      <div className="min-h-screen bg-[#fcfaf6]">
        <Navbar nickname={userNickname} isAuthenticated={Boolean(user)} />
        <main className="mx-auto max-w-lg px-4 py-16 text-center">
          <div className="rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
            <Lock className="mx-auto h-10 w-10 text-stone-400" />
            <h1 className="mt-4 text-lg font-bold text-stone-900">
              {user ? "접근할 수 없는 여행 방입니다" : "비공개 여행 방이거나 로그인이 필요합니다"}
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-stone-500">
              {user
                ? "존재하지 않는 여행 방이거나 외부 공유가 꺼진 비공개 방입니다. 방장에게 받은 초대 코드가 있다면 홈에서 참여할 수 있습니다."
                : "외부 공유가 꺼진 비공개 여행 방일 수 있습니다. 방 멤버라면 로그인 후 다시 시도해 주세요."}
            </p>
            <div className="mt-6 flex justify-center gap-3">
              {!user && (
                <Link
                  href={`/auth?next=/trips/${id}`}
                  className="rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700"
                >
                  로그인하고 계속하기
                </Link>
              )}
              <Link
                href="/"
                className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                홈으로 돌아가기
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const [{ data: members }, { data: places }, { data: votes }, { data: recommendations }] =
    await Promise.all([
      supabase
        .from("trip_members")
        .select("*")
        .eq("trip_id", id)
        .order("joined_at", { ascending: true }),
      supabase
        .from("places")
        .select("*")
        .eq("trip_id", id)
        .order("created_at", { ascending: true }),
      supabase.from("votes").select("*").eq("trip_id", id),
      supabase
        .from("ai_recommendations")
        .select("*")
        .eq("trip_id", id)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

  const memberList = (members ?? []) as TripMember[];
  const isMember = user ? memberList.some((m) => m.user_id === user.id) : false;

  // 초대 코드는 실제 방 멤버일 때만 조회 (열람자에게는 쿼리 자체 미실행)
  let inviteCode: string | null = null;
  if (isMember) {
    const { data: invite } = await supabase
      .from("trip_invites")
      .select("invite_code")
      .eq("trip_id", id)
      .maybeSingle<{ invite_code: string }>();
    inviteCode = invite?.invite_code ?? null;
  }

  return (
    <TripBoardClient
      initialTrip={trip}
      initialMembers={memberList}
      initialPlaces={(places ?? []) as Place[]}
      initialVotes={(votes ?? []) as Vote[]}
      initialRecommendations={(recommendations ?? []) as AiRecommendation[]}
      initialInviteCode={inviteCode}
      initialUserId={user?.id ?? null}
      initialUserNickname={userNickname}
    />
  );
}
