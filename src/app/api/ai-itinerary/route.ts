import { NextRequest, NextResponse } from "next/server";
import { getTripDayCount, isUuid } from "@/lib/domain/validation";
import { generateAiItinerary } from "@/lib/services/aiPlanner";
import { fetchTripWeather } from "@/lib/services/weather";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Place, Trip, Vote } from "@/types/database";

export const maxDuration = 25;

// 동일 서버 인스턴스 내 중복 연타로 인한 Gemini API 병렬 쿼터 소진 방지
const inFlightTrips = new Set<string>();

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Supabase 연결이 설정되지 않았습니다." },
      { status: 503 }
    );
  }

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "잘못된 요청 본문입니다." },
      { status: 400 }
    );
  }

  if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
    return NextResponse.json(
      { ok: false, error: "JSON 객체 형식의 요청이 필요합니다." },
      { status: 400 }
    );
  }

  const rawTripId = (parsedBody as { tripId?: unknown }).tripId;
  const tripId = typeof rawTripId === "string" ? rawTripId.trim() : "";
  if (!isUuid(tripId)) {
    return NextResponse.json(
      { ok: false, error: "유효한 여행 방 ID가 아닙니다." },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "Supabase 클라이언트를 생성할 수 없습니다." },
      { status: 503 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { ok: false, error: "로그인이 필요합니다." },
      { status: 401 }
    );
  }

  const { data: member, error: memberErr } = await supabase
    .from("trip_members")
    .select("role, nickname")
    .eq("trip_id", tripId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (memberErr) {
    return NextResponse.json(
      { ok: false, error: "멤버 권한 확인 중 오류가 발생했습니다." },
      { status: 500 }
    );
  }

  if (!member) {
    return NextResponse.json(
      { ok: false, error: "해당 여행 방의 멤버만 AI 추천을 요청할 수 있습니다." },
      { status: 403 }
    );
  }

  const { data: trip, error: tripErr } = await supabase
    .from("trips")
    .select("id, title, destination, start_date, end_date, status")
    .eq("id", tripId)
    .maybeSingle<Pick<Trip, "id" | "title" | "destination" | "start_date" | "end_date" | "status">>();

  if (tripErr) {
    return NextResponse.json(
      { ok: false, error: "여행 방 정보 조회 중 오류가 발생했습니다." },
      { status: 500 }
    );
  }

  if (!trip) {
    return NextResponse.json(
      { ok: false, error: "여행 방을 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  if (trip.status !== "planning") {
    return NextResponse.json(
      { ok: false, error: "방이 잠금(locked) 상태이므로 AI 동선 추천을 새로 요청할 수 없습니다." },
      { status: 403 }
    );
  }

  if (inFlightTrips.has(tripId)) {
    return NextResponse.json(
      { ok: false, error: "이미 AI 동선 추천을 생성 중입니다. 잠시만 기다려 주세요." },
      { status: 429 }
    );
  }

  inFlightTrips.add(tripId);
  try {
    const { data: latestRec, error: latestErr } = await supabase
      .from("ai_recommendations")
      .select("created_at")
      .eq("trip_id", tripId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestErr) {
      return NextResponse.json(
        { ok: false, error: "최근 추천 이력 조회 중 오류가 발생했습니다." },
        { status: 500 }
      );
    }

    if (latestRec?.created_at) {
      const elapsedMs = Date.now() - new Date(latestRec.created_at).getTime();
      if (elapsedMs < 10_000) {
        const waitSec = Math.ceil((10_000 - elapsedMs) / 1000);
        return NextResponse.json(
          { ok: false, error: `AI 추천은 ${waitSec}초 후에 다시 요청할 수 있습니다.` },
          { status: 429 }
        );
      }
    }

    const [{ data: places, error: placesErr }, { data: votes, error: votesErr }] =
      await Promise.all([
        supabase.from("places").select("*").eq("trip_id", tripId),
        supabase.from("votes").select("*").eq("trip_id", tripId),
      ]);

    if (placesErr || votesErr) {
      return NextResponse.json(
        { ok: false, error: "장소 또는 투표 데이터를 불러오지 못했습니다." },
        { status: 500 }
      );
    }

    const activePlaces = ((places ?? []) as Place[]).filter((p) => p.status !== "rejected");
    if (activePlaces.length === 0) {
      return NextResponse.json(
        { ok: false, error: "활성 장소 후보(제안/투표/확정)가 최소 1개 이상 필요합니다." },
        { status: 400 }
      );
    }

    const dayCount = getTripDayCount(trip.start_date, trip.end_date) ?? 1;
    const weather = await fetchTripWeather({
      destination: trip.destination,
      startDate: trip.start_date,
      endDate: trip.end_date,
    });

    const generated = await generateAiItinerary({
      tripTitle: trip.title,
      destination: trip.destination,
      dayCount,
      places: (places ?? []) as Place[],
      votes: (votes ?? []) as Vote[],
      weatherDays: weather.days,
    });

    const { data: savedRow, error: saveError } = await supabase.rpc("save_ai_recommendation", {
      p_trip_id: tripId,
      p_source: generated.source,
      p_summary: generated.summary,
      p_itinerary_json: generated.itinerary,
      p_conflict_tip: generated.conflict_tip,
      p_weather_tip: generated.weather_tip,
      p_fallback_reason: generated.fallback_reason,
    });

    if (saveError) {
      const msg = saveError.message || "AI 추천 저장에 실패했습니다.";
      if (msg.includes("10초")) {
        return NextResponse.json({ ok: false, error: msg }, { status: 429 });
      }
      if (msg.includes("잠금") || msg.includes("멤버")) {
        return NextResponse.json({ ok: false, error: msg }, { status: 403 });
      }
      if (msg.includes("후보")) {
        return NextResponse.json({ ok: false, error: msg }, { status: 400 });
      }
      return NextResponse.json({ ok: false, error: msg }, { status: 409 });
    }

    return NextResponse.json({ ok: true, recommendation: savedRow }, { status: 200 });
  } catch {
    return NextResponse.json(
      { ok: false, error: "AI 동선 추천 처리 중 예기치 않은 오류가 발생했습니다." },
      { status: 500 }
    );
  } finally {
    inFlightTrips.delete(tripId);
  }
}
