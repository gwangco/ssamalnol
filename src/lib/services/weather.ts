import { cleanText, getTripDayCount } from "@/lib/domain/validation";
import type { WeatherDay, WeatherResponse } from "@/types/database";

const DESTINATION_ALIASES: Readonly<Record<string, string>> = {
  서울: "Seoul",
  부산: "Busan",
  제주: "Jeju",
  제주시: "Jeju",
  서귀포: "Seogwipo",
  강릉: "Gangneung",
  경주: "Gyeongju",
  여수: "Yeosu",
  속초: "Sokcho",
  전주: "Jeonju",
  인천: "Incheon",
  대전: "Daejeon",
  대구: "Daegu",
  광주: "Gwangju",
  춘천: "Chuncheon",
  포항: "Pohang",
  울산: "Ulsan",
  수원: "Suwon",
  통영: "Tongyeong",
  거제: "Geoje",
  도쿄: "Tokyo",
  오사카: "Osaka",
  후쿠오카: "Fukuoka",
  삿포로: "Sapporo",
  교토: "Kyoto",
  다낭: "Da Nang",
  나트랑: "Nha Trang",
  방콕: "Bangkok",
  치앙마이: "Chiang Mai",
  타이베이: "Taipei",
  싱가포르: "Singapore",
  홍콩: "Hong Kong",
  파리: "Paris",
  런던: "London",
  로마: "Rome",
  바르셀로나: "Barcelona",
  뉴욕: "New York",
  로스앤젤레스: "Los Angeles",
};

interface GeocodingResult {
  name: string;
  country?: string;
  latitude: number;
  longitude: number;
}

interface ForecastDailyData {
  time?: string[];
  weather_code?: number[];
  temperature_2m_max?: number[];
  temperature_2m_min?: number[];
  precipitation_probability_max?: Array<number | null>;
}

export function getWmoWeatherLabel(code: number | null): string {
  if (code === null || !Number.isFinite(code)) return "정보 없음";
  if (code === 0) return "맑음";
  if (code >= 1 && code <= 3) return code === 1 ? "대체로 맑음" : "구름 많음";
  if (code === 45 || code === 48) return "안개";
  if (code >= 51 && code <= 57) return "이슬비";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "비";
  if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) return "눈";
  if (code >= 95 && code <= 99) return "천둥·번개";
  return "흐림";
}

function buildTripDates(startDate: string, dayCount: number): string[] {
  const [y, m, d] = startDate.split("-").map(Number);
  const baseUtc = Date.UTC(y, m - 1, d);
  const dates: string[] = [];
  for (let i = 0; i < dayCount; i++) {
    const dt = new Date(baseUtc + i * 86_400_000);
    dates.push(dt.toISOString().slice(0, 10));
  }
  return dates;
}

function buildEmptyDays(dates: readonly string[], label: string): WeatherDay[] {
  return dates.map((date, idx) => ({
    date,
    dayNumber: idx + 1,
    status: "out_of_range",
    weatherCode: null,
    conditionLabel: label,
    tempMax: null,
    tempMin: null,
    precipitationProbability: null,
  }));
}

function isTimeoutError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === "AbortError" || err.name === "TimeoutError" || /timed? ?out/i.test(err.message))
  );
}

async function geocodeDestination(query: string): Promise<GeocodingResult | null> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
    query
  )}&count=1&language=ko&format=json`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`GEOCODING_HTTP_${res.status}`);
  }
  const data = (await res.json()) as { results?: GeocodingResult[] };
  if (!data.results || data.results.length === 0) {
    return null;
  }
  return data.results[0];
}

export async function fetchTripWeather(input: {
  destination: string;
  startDate: string;
  endDate: string;
}): Promise<WeatherResponse> {
  const destination = cleanText(input.destination);
  const dayCount = getTripDayCount(input.startDate, input.endDate);

  if (!destination || destination.length > 30 || dayCount === null || dayCount < 1 || dayCount > 7) {
    return {
      ok: false,
      destination,
      resolvedLocation: null,
      reason: "invalid_params",
      message: "올바른 목적지(1~30자)와 여행 날짜(1~7일)가 필요합니다.",
      days: [],
    };
  }

  const dates = buildTripDates(input.startDate, dayCount);
  const mappedQuery = DESTINATION_ALIASES[destination] ?? destination;

  try {
    let geo = await geocodeDestination(mappedQuery);
    if (!geo && mappedQuery !== destination) {
      geo = await geocodeDestination(destination);
    }

    if (!geo) {
      return {
        ok: false,
        destination,
        resolvedLocation: null,
        reason: "city_not_found",
        message: `'${destination}' 도시 좌표를 찾지 못했습니다. 영어 도시명(예: Jeju)이나 주요 도시명으로 입력해 보세요.`,
        days: buildEmptyDays(dates, "위치 미확인"),
      };
    }

    const resolvedLocation = geo.country ? `${geo.name}, ${geo.country}` : geo.name;
    const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${geo.latitude}&longitude=${geo.longitude}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=16`;
    const forecastRes = await fetch(forecastUrl, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });

    if (!forecastRes.ok) {
      throw new Error(`FORECAST_HTTP_${forecastRes.status}`);
    }

    const forecastData = (await forecastRes.json()) as { daily?: ForecastDailyData };
    const daily = forecastData.daily;
    const indexByDate = new Map<string, number>();

    if (daily?.time) {
      daily.time.forEach((dateStr, idx) => indexByDate.set(dateStr, idx));
    }

    const days: WeatherDay[] = dates.map((date, i) => {
      const idx = indexByDate.get(date);
      if (idx === undefined || !daily) {
        return {
          date,
          dayNumber: i + 1,
          status: "out_of_range",
          weatherCode: null,
          conditionLabel: "예보 범위 외",
          tempMax: null,
          tempMin: null,
          precipitationProbability: null,
        };
      }

      const code = daily.weather_code?.[idx] ?? null;
      return {
        date,
        dayNumber: i + 1,
        status: "forecast",
        weatherCode: code,
        conditionLabel: getWmoWeatherLabel(code),
        tempMax: daily.temperature_2m_max?.[idx] ?? null,
        tempMin: daily.temperature_2m_min?.[idx] ?? null,
        precipitationProbability: daily.precipitation_probability_max?.[idx] ?? null,
      };
    });

    return {
      ok: true,
      destination,
      resolvedLocation,
      reason: null,
      message: null,
      days,
    };
  } catch (err) {
    if (isTimeoutError(err)) {
      return {
        ok: false,
        destination,
        resolvedLocation: null,
        reason: "timeout",
        message: "날씨 서버 응답이 5초를 초과해 지연되었습니다. 잠시 후 다시 시도해 주세요.",
        days: buildEmptyDays(dates, "지연됨"),
      };
    }

    return {
      ok: false,
      destination,
      resolvedLocation: null,
      reason: "upstream_error",
      message: "날씨 정보를 불러오는 중 일시적 오류가 발생했습니다. 투표와 일정 편집은 계속 이용할 수 있습니다.",
      days: buildEmptyDays(dates, "조회 실패"),
    };
  }
}
