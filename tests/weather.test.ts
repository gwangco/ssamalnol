import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchTripWeather, getWmoWeatherLabel } from "@/lib/services/weather";

describe("weather - Open-Meteo 외부 API 연동 및 실패·지연 폴백", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("WMO 날씨 코드 전체 분기를 한국어 라벨로 매핑한다", () => {
    expect(getWmoWeatherLabel(null)).toBe("정보 없음");
    expect(getWmoWeatherLabel(Number.NaN)).toBe("정보 없음");
    expect(getWmoWeatherLabel(0)).toBe("맑음");
    expect(getWmoWeatherLabel(1)).toBe("대체로 맑음");
    expect(getWmoWeatherLabel(3)).toBe("구름 많음");
    expect(getWmoWeatherLabel(45)).toBe("안개");
    expect(getWmoWeatherLabel(53)).toBe("이슬비");
    expect(getWmoWeatherLabel(61)).toBe("비");
    expect(getWmoWeatherLabel(75)).toBe("눈");
    expect(getWmoWeatherLabel(95)).toBe("천둥·번개");
    expect(getWmoWeatherLabel(10)).toBe("흐림");
  });

  it("별칭 조회 1차 실패 시 원본 도시명으로 2차 재시도해 성공하고, 별칭 없는 도시는 1회만 조회한다", async () => {
    const fetchMock = vi
      .fn()
      // 1차 "Jeju" 결과 없음
      .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [] }) })
      // 2차 원본 "제주" 성공 (country 없음 케이스)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [{ name: "제주시", latitude: 33.4996, longitude: 126.5312 }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          daily: {
            time: ["2026-12-20"],
            weather_code: [61],
            temperature_2m_max: [11.4],
            temperature_2m_min: [5.2],
            precipitation_probability_max: [75],
          },
        }),
      });

    vi.stubGlobal("fetch", fetchMock);

    const res = await fetchTripWeather({
      destination: "제주",
      startDate: "2026-12-20",
      endDate: "2026-12-21",
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(res.ok).toBe(true);
    expect(res.resolvedLocation).toBe("제주시");
    expect(res.days[0]).toMatchObject({ dayNumber: 1, status: "forecast", conditionLabel: "비" });
    expect(res.days[1]).toMatchObject({ dayNumber: 2, status: "out_of_range", conditionLabel: "예보 범위 외" });
  });

  it("Geocoding 성공 후 Forecast HTTP 500 또는 Forecast 타임아웃 시 안전하게 폴백한다", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ results: [{ name: "Busan", country: "South Korea", latitude: 35.1, longitude: 129.0 }] }),
        })
        .mockResolvedValueOnce({ ok: false, status: 503 })
    );

    const forecastFail = await fetchTripWeather({
      destination: "부산",
      startDate: "2026-12-20",
      endDate: "2026-12-20",
    });
    expect(forecastFail.ok).toBe(false);
    expect(forecastFail.reason).toBe("upstream_error");

    const timeoutErr = new Error("timed out");
    timeoutErr.name = "TimeoutError";
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ results: [{ name: "Busan", country: "South Korea", latitude: 35.1, longitude: 129.0 }] }),
        })
        .mockRejectedValueOnce(timeoutErr)
    );

    const forecastTimeout = await fetchTripWeather({
      destination: "부산",
      startDate: "2026-12-20",
      endDate: "2026-12-20",
    });
    expect(forecastTimeout.ok).toBe(false);
    expect(forecastTimeout.reason).toBe("timeout");
  });

  it("존재하지 않는 도시(별칭 없는 입력은 1회 호출)와 AbortError·잘못된 파라미터를 정확히 분류한다", async () => {
    const notFoundMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ results: [] }),
    });
    vi.stubGlobal("fetch", notFoundMock);

    const notFound = await fetchTripWeather({
      destination: "존재하지않는도시XYZ",
      startDate: "2026-12-20",
      endDate: "2026-12-21",
    });
    expect(notFoundMock).toHaveBeenCalledTimes(1);
    expect(notFound.reason).toBe("city_not_found");

    const abortErr = new Error("The operation was aborted");
    abortErr.name = "AbortError";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(abortErr));
    const aborted = await fetchTripWeather({
      destination: "서울",
      startDate: "2026-12-20",
      endDate: "2026-12-20",
    });
    expect(aborted.reason).toBe("timeout");

    for (const bad of [
      { destination: " \u200B ", startDate: "2026-12-20", endDate: "2026-12-21" },
      { destination: "가".repeat(31), startDate: "2026-12-20", endDate: "2026-12-21" },
      { destination: "제주", startDate: "2026-02-30", endDate: "2026-03-01" },
      { destination: "제주", startDate: "2026-12-20", endDate: "2026-12-27" },
    ]) {
      const invalid = await fetchTripWeather(bad);
      expect(invalid.ok).toBe(false);
      expect(invalid.reason).toBe("invalid_params");
    }
  });

  it("Forecast daily 객체가 결손되어도 크래시 없이 out_of_range로 처리한다", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ results: [{ name: "Seoul", country: "South Korea", latitude: 37.5, longitude: 127.0 }] }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({}),
        })
    );

    const res = await fetchTripWeather({
      destination: "서울",
      startDate: "2026-12-20",
      endDate: "2026-12-20",
    });
    expect(res.ok).toBe(true);
    expect(res.days[0].status).toBe("out_of_range");
  });
});
