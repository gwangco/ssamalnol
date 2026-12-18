import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockIsSupabaseConfigured, mockCreateServerSupabaseClient, mockFetchTripWeather, mockGenerateAiItinerary } =
  vi.hoisted(() => ({
    mockIsSupabaseConfigured: vi.fn(),
    mockCreateServerSupabaseClient: vi.fn(),
    mockFetchTripWeather: vi.fn(),
    mockGenerateAiItinerary: vi.fn(),
  }));

vi.mock("@/lib/supabase/env", () => ({
  isSupabaseConfigured: mockIsSupabaseConfigured,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: mockCreateServerSupabaseClient,
}));

vi.mock("@/lib/services/weather", () => ({
  fetchTripWeather: mockFetchTripWeather,
}));

vi.mock("@/lib/services/aiPlanner", () => ({
  generateAiItinerary: mockGenerateAiItinerary,
}));

import { GET as weatherGet } from "@/app/api/weather/route";
import { POST as aiPost } from "@/app/api/ai-itinerary/route";

const VALID_TRIP_ID = "550e8400-e29b-41d4-a716-446655440000";

function makePostRequest(body: unknown) {
  return new NextRequest("http://localhost/api/ai-itinerary", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("API Route 계약 검증 (/api/weather, /api/ai-itinerary)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsSupabaseConfigured.mockReturnValue(true);
  });

  it("GET /api/weather는 invalid_params 시 400, 정상 및 외부 실패 폴백 시 200을 반환한다", async () => {
    mockFetchTripWeather.mockResolvedValueOnce({
      ok: false,
      destination: "",
      resolvedLocation: null,
      reason: "invalid_params",
      message: "잘못된 입력",
      days: [],
    });

    const badRes = await weatherGet(new NextRequest("http://localhost/api/weather"));
    expect(badRes.status).toBe(400);

    mockFetchTripWeather.mockResolvedValueOnce({
      ok: false,
      destination: "부산",
      resolvedLocation: null,
      reason: "timeout",
      message: "지연",
      days: [],
    });

    const timeoutRes = await weatherGet(
      new NextRequest("http://localhost/api/weather?destination=%EB%B6%80%EC%82%B0&startDate=2026-12-20&endDate=2026-12-21")
    );
    expect(timeoutRes.status).toBe(200);
  });

  it("POST /api/ai-itinerary는 미설정(503), 비정상 본문/UUID(400), 비로그인(401)을 차단한다", async () => {
    mockIsSupabaseConfigured.mockReturnValueOnce(false);
    expect((await aiPost(makePostRequest({ tripId: VALID_TRIP_ID }))).status).toBe(503);

    expect((await aiPost(makePostRequest("not-json"))).status).toBe(400);
    expect((await aiPost(makePostRequest(null))).status).toBe(400);
    expect((await aiPost(makePostRequest([VALID_TRIP_ID]))).status).toBe(400);
    expect((await aiPost(makePostRequest({ tripId: "invalid-id" }))).status).toBe(400);

    mockCreateServerSupabaseClient.mockResolvedValueOnce({
      auth: { getUser: async () => ({ data: { user: null }, error: null }) },
    });
    expect((await aiPost(makePostRequest({ tripId: VALID_TRIP_ID }))).status).toBe(401);
  });

  it("POST /api/ai-itinerary는 비멤버(403), 잠금 방(403), 10초 쿨다운(429), 활성 후보 0개(400)를 차단한다", async () => {
    // 1) 비멤버 -> 403
    mockCreateServerSupabaseClient.mockResolvedValueOnce({
      auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
          }),
        }),
      }),
    });
    expect((await aiPost(makePostRequest({ tripId: VALID_TRIP_ID }))).status).toBe(403);

    // 2) 잠금(locked) 방 -> 403
    mockCreateServerSupabaseClient.mockResolvedValueOnce({
      auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
      from: (table: string) => {
        if (table === "trip_members") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: async () => ({ data: { role: "host", nickname: "방장" }, error: null }) }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: VALID_TRIP_ID, title: "제주", destination: "제주", start_date: "2026-12-20", end_date: "2026-12-21", status: "locked" },
                error: null,
              }),
            }),
          }),
        };
      },
    });
    expect((await aiPost(makePostRequest({ tripId: VALID_TRIP_ID }))).status).toBe(403);

    // 3) 최근 요청 10초 미만 -> 429
    mockCreateServerSupabaseClient.mockResolvedValueOnce({
      auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
      from: (table: string) => {
        if (table === "trip_members") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: async () => ({ data: { role: "member", nickname: "일행" }, error: null }) }),
              }),
            }),
          };
        }
        if (table === "trips") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: VALID_TRIP_ID, title: "제주", destination: "제주", start_date: "2026-12-20", end_date: "2026-12-21", status: "planning" },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: () => ({
                  maybeSingle: async () => ({ data: { created_at: new Date().toISOString() }, error: null }),
                }),
              }),
            }),
          }),
        };
      },
    });
    expect((await aiPost(makePostRequest({ tripId: VALID_TRIP_ID }))).status).toBe(429);

    // 4) 활성 후보 0개 -> 400
    mockCreateServerSupabaseClient.mockResolvedValueOnce({
      auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
      from: (table: string) => {
        if (table === "trip_members") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: async () => ({ data: { role: "host", nickname: "방장" }, error: null }) }),
              }),
            }),
          };
        }
        if (table === "trips") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: VALID_TRIP_ID, title: "제주", destination: "제주", start_date: "2026-12-20", end_date: "2026-12-21", status: "planning" },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "ai_recommendations") {
          return {
            select: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: async () => ({
              data: table === "places" ? [{ id: "p1", status: "rejected" }] : [],
              error: null,
            }),
          }),
        };
      },
    });
    expect((await aiPost(makePostRequest({ tripId: VALID_TRIP_ID }))).status).toBe(400);
  });

  it("POST /api/ai-itinerary는 정상 요청 시 날씨+AI 생성 후 save_ai_recommendation RPC로 저장한다", async () => {
    mockFetchTripWeather.mockResolvedValueOnce({ ok: true, days: [] });
    mockGenerateAiItinerary.mockResolvedValueOnce({
      source: "gemini",
      summary: "요약",
      itinerary: [],
      conflict_tip: "팁",
      weather_tip: "날씨 팁",
      fallback_reason: null,
    });
    const mockRpc = vi.fn().mockResolvedValueOnce({
      data: { id: "rec-1", source: "gemini", summary: "요약" },
      error: null,
    });

    mockCreateServerSupabaseClient.mockResolvedValueOnce({
      auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
      from: (table: string) => {
        if (table === "trip_members") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: async () => ({ data: { role: "host", nickname: "방장" }, error: null }) }),
              }),
            }),
          };
        }
        if (table === "trips") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: VALID_TRIP_ID, title: "제주", destination: "제주", start_date: "2026-12-20", end_date: "2026-12-21", status: "planning" },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "ai_recommendations") {
          return {
            select: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: async () => ({
              data: table === "places" ? [{ id: "p1", status: "voting" }] : [],
              error: null,
            }),
          }),
        };
      },
      rpc: mockRpc,
    });

    const res = await aiPost(makePostRequest({ tripId: VALID_TRIP_ID }));
    expect(res.status).toBe(200);
    expect(mockRpc).toHaveBeenCalledWith(
      "save_ai_recommendation",
      expect.objectContaining({ p_trip_id: VALID_TRIP_ID, p_source: "gemini" })
    );
  });
});
