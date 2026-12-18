import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildFallbackItinerary, generateAiItinerary } from "@/lib/services/aiPlanner";
import type { Place, Vote, WeatherDay } from "@/types/database";

const SAMPLE_PLACES: Place[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    trip_id: "t1",
    created_by: "u1",
    creator_nickname: "방장",
    name: "우진해장국",
    category: "food",
    memo: "아침 식사",
    estimated_cost: 12000,
    preferred_day: 1,
    status: "voting",
    confirmed_day: null,
    confirmed_order: null,
    created_at: "2026-12-18T00:00:00Z",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    trip_id: "t1",
    created_by: "u2",
    creator_nickname: "일행",
    name: "성산일출봉",
    category: "sightseeing",
    memo: "오전 코스",
    estimated_cost: 5000,
    preferred_day: null,
    status: "proposed",
    confirmed_day: null,
    confirmed_order: null,
    created_at: "2026-12-18T00:01:00Z",
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    trip_id: "t1",
    created_by: "u2",
    creator_nickname: "일행",
    name: "보류된 장소",
    category: "etc",
    memo: "",
    estimated_cost: 0,
    preferred_day: null,
    status: "rejected",
    confirmed_day: null,
    confirmed_order: null,
    created_at: "2026-12-18T00:02:00Z",
  },
];

const SAMPLE_VOTES: Vote[] = [
  { id: "v1", trip_id: "t1", place_id: SAMPLE_PLACES[0].id, user_id: "u1", value: 1, created_at: "" },
  { id: "v2", trip_id: "t1", place_id: SAMPLE_PLACES[1].id, user_id: "u1", value: 1, created_at: "" },
  { id: "v3", trip_id: "t1", place_id: SAMPLE_PLACES[1].id, user_id: "u2", value: -1, created_at: "" },
];

const SAMPLE_WEATHER: WeatherDay[] = [
  {
    date: "2026-12-20",
    dayNumber: 1,
    status: "forecast",
    weatherCode: 61,
    conditionLabel: "비",
    tempMax: 12,
    tempMin: 6,
    precipitationProbability: 80,
  },
  {
    date: "2026-12-21",
    dayNumber: 2,
    status: "forecast",
    weatherCode: 0,
    conditionLabel: "맑음",
    tempMax: 14,
    tempMin: 5,
    precipitationProbability: 10,
  },
];

describe("aiPlanner - Gemini API 연동·스키마 검증·모델 폴백·보안", () => {
  const originalKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    process.env.GEMINI_API_KEY = "dummy-test-key";
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalKey;
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("활성 후보(rejected 제외)가 0개이면 NO_ACTIVE_PLACES 예외를 던진다", async () => {
    await expect(
      generateAiItinerary({
        tripTitle: "제주 여행",
        destination: "제주",
        dayCount: 2,
        places: [SAMPLE_PLACES[2]],
        votes: [],
        weatherDays: SAMPLE_WEATHER,
      })
    ).rejects.toThrow("NO_ACTIVE_PLACES");
  });

  it("API 키를 URL 쿼리가 아닌 x-goog-api-key 헤더로 전달하고 역순·이름변조 출력을 정규화한다", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text:
                    "```json\n" +
                    JSON.stringify({
                      summary: "1일차 맛집 중심, 2일차 야외 관광으로 구성했습니다.",
                      itinerary: [
                        {
                          day: 2,
                          theme: "맑은 날 자연 경관",
                          stops: [
                            {
                              place_id: SAMPLE_PLACES[1].id,
                              name: "AI가 임의로 바꾼 이름",
                              reason: "맑은 날 방문 추천",
                            },
                          ],
                        },
                        {
                          day: 1,
                          theme: "실내 먹방",
                          stops: [
                            {
                              place_id: SAMPLE_PLACES[0].id,
                              name: "우진해장국",
                              reason: "비 오는 날 아침 식사로 적합",
                            },
                          ],
                        },
                      ],
                      conflict_tip: "성산일출봉은 맑은 2일차로 옮겨 의견 차이를 줄였습니다.",
                      weather_tip: "1일차 우천 대비 우산을 챙기세요.",
                    }) +
                    "\n```",
                },
              ],
            },
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateAiItinerary({
      tripTitle: "제주 여행",
      destination: "제주",
      dayCount: 2,
      places: SAMPLE_PLACES,
      votes: SAMPLE_VOTES,
      weatherDays: SAMPLE_WEATHER,
    });

    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).not.toContain("dummy-test-key");
    expect((calledInit.headers as Record<string, string>)["x-goog-api-key"]).toBe("dummy-test-key");

    expect(result.source).toBe("gemini");
    expect(result.itinerary.map((d) => d.day)).toEqual([1, 2]);
    // AI가 변조한 이름은 DB 원본 이름으로 덮어써져야 함
    expect(result.itinerary[1].stops[0].name).toBe("성산일출봉");
    expect(result.fallback_reason).toBeNull();
  });

  it("1순위 모델 404 또는 빈 응답 시 다음 모델로 순차 재시도해 성공한다", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ candidates: [] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      summary: "3순위 모델 성공 요약",
                      itinerary: [
                        {
                          day: 1,
                          theme: "1일차 코스",
                          stops: [{ place_id: SAMPLE_PLACES[0].id, name: "우진해장국", reason: "인기 1위" }],
                        },
                      ],
                      conflict_tip: "의견 조율 팁",
                      weather_tip: "날씨 팁",
                    }),
                  },
                ],
              },
            },
          ],
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateAiItinerary({
      tripTitle: "제주 여행",
      destination: "제주",
      dayCount: 2,
      places: SAMPLE_PLACES,
      votes: SAMPLE_VOTES,
      weatherDays: SAMPLE_WEATHER,
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.source).toBe("gemini");
    expect(result.summary).toBe("3순위 모델 성공 요약");
  });

  it("비정상 JSON, 중복 place_id, 중복 day, 범위 외 day 등 스키마 위반 시 폴백으로 전환한다", async () => {
    const invalidPayloads = [
      "not json at all",
      JSON.stringify({ summary: "요약", itinerary: [], conflict_tip: "팁", weather_tip: "팁" }),
      JSON.stringify({
        summary: "요약",
        itinerary: [
          {
            day: 3, // dayCount=2 초과
            theme: "초과 일차",
            stops: [{ place_id: SAMPLE_PLACES[0].id, name: "우진해장국", reason: "이유" }],
          },
        ],
        conflict_tip: "팁",
        weather_tip: "팁",
      }),
      JSON.stringify({
        summary: "요약",
        itinerary: [
          {
            day: 1,
            theme: "중복 장소",
            stops: [
              { place_id: SAMPLE_PLACES[0].id, name: "우진해장국", reason: "1" },
              { place_id: SAMPLE_PLACES[0].id, name: "우진해장국", reason: "2" },
            ],
          },
        ],
        conflict_tip: "팁",
        weather_tip: "팁",
      }),
      JSON.stringify({
        summary: "요약",
        itinerary: [
          {
            day: 1,
            theme: "중복 일차 A",
            stops: [{ place_id: SAMPLE_PLACES[0].id, name: "우진해장국", reason: "1" }],
          },
          {
            day: 1,
            theme: "중복 일차 B",
            stops: [{ place_id: SAMPLE_PLACES[1].id, name: "성산일출봉", reason: "2" }],
          },
        ],
        conflict_tip: "팁",
        weather_tip: "팁",
      }),
    ];

    for (const raw of invalidPayloads) {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({ candidates: [{ content: { parts: [{ text: raw }] } }] }),
        })
      );

      const res = await generateAiItinerary({
        tripTitle: "제주 여행",
        destination: "제주",
        dayCount: 2,
        places: SAMPLE_PLACES,
        votes: SAMPLE_VOTES,
        weatherDays: SAMPLE_WEATHER,
      });
      expect(res.source).toBe("fallback");
    }
  });

  it("429·500·타임아웃 시 재시도 루프를 즉시 중단(1회 호출)하고 규칙 기반 폴백을 반환한다", async () => {
    for (const status of [429, 500]) {
      const mock = vi.fn().mockResolvedValue({ ok: false, status });
      vi.stubGlobal("fetch", mock);
      const res = await generateAiItinerary({
        tripTitle: "제주 여행",
        destination: "제주",
        dayCount: 2,
        places: SAMPLE_PLACES,
        votes: SAMPLE_VOTES,
        weatherDays: SAMPLE_WEATHER,
      });
      expect(mock).toHaveBeenCalledTimes(1);
      expect(res.source).toBe("fallback");
    }

    const timeoutErr = new Error("Request timed out");
    timeoutErr.name = "TimeoutError";
    const timeoutMock = vi.fn().mockRejectedValue(timeoutErr);
    vi.stubGlobal("fetch", timeoutMock);
    const timedOut = await generateAiItinerary({
      tripTitle: "제주 여행",
      destination: "제주",
      dayCount: 2,
      places: SAMPLE_PLACES,
      votes: SAMPLE_VOTES,
      weatherDays: SAMPLE_WEATHER,
    });
    expect(timeoutMock).toHaveBeenCalledTimes(1);
    expect(timedOut.source).toBe("fallback");
    expect(timedOut.fallback_reason).toContain("12초");
  });

  it("공백 API 키·맑은 날·예보 범위 외·갈등 0건 등 buildFallbackItinerary 분기를 모두 커버한다", async () => {
    process.env.GEMINI_API_KEY = "   ";
    const blankKeyResult = await generateAiItinerary({
      tripTitle: "제주 여행",
      destination: "제주",
      dayCount: 2,
      places: SAMPLE_PLACES,
      votes: SAMPLE_VOTES,
      weatherDays: SAMPLE_WEATHER,
    });
    expect(blankKeyResult.source).toBe("fallback");

    const sunnyNoConflict = buildFallbackItinerary(
      {
        tripTitle: "맑은 여행",
        destination: "부산",
        dayCount: 2,
        places: [SAMPLE_PLACES[0], SAMPLE_PLACES[1]],
        votes: [SAMPLE_VOTES[0]],
        weatherDays: [SAMPLE_WEATHER[1]],
      },
      "테스트"
    );
    expect(sunnyNoConflict.weather_tip).toContain("큰 강수 예보가 없어");
    expect(sunnyNoConflict.conflict_tip).toContain("큰 반대 표 없이");

    const outOfRangeWeather = buildFallbackItinerary(
      {
        tripTitle: "먼 미래 여행",
        destination: "강릉",
        dayCount: 2,
        places: [SAMPLE_PLACES[0]],
        votes: [],
        weatherDays: [{ ...SAMPLE_WEATHER[0], status: "out_of_range", conditionLabel: "예보 범위 외" }],
      },
      "테스트"
    );
    expect(outOfRangeWeather.weather_tip).toContain("예보 제공 기간 외");

    const failedWeather = buildFallbackItinerary(
      {
        tripTitle: "날씨 장애 여행",
        destination: "강릉",
        dayCount: 2,
        places: [SAMPLE_PLACES[0]],
        votes: [],
        weatherDays: [{ ...SAMPLE_WEATHER[0], status: "out_of_range", conditionLabel: "조회 실패" }],
      },
      "테스트"
    );
    expect(failedWeather.weather_tip).toContain("날씨 서버 일시 장애");
  });
});
