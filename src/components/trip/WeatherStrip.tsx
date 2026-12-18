"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Cloud, CloudRain, CloudSnow, RefreshCw, Sun, TriangleAlert } from "lucide-react";
import type { WeatherResponse } from "@/types/database";

interface WeatherStripProps {
  destination: string;
  startDate: string;
  endDate: string;
}

function WeatherIcon({ label }: { label: string }) {
  if (label.includes("비") || label.includes("천둥")) {
    return <CloudRain className="h-4 w-4 text-sky-600" />;
  }
  if (label.includes("눈")) {
    return <CloudSnow className="h-4 w-4 text-indigo-500" />;
  }
  if (label.includes("맑음")) {
    return <Sun className="h-4 w-4 text-amber-500" />;
  }
  return <Cloud className="h-4 w-4 text-stone-500" />;
}

export function WeatherStrip({ destination, startDate, endDate }: WeatherStripProps) {
  const [weather, setWeather] = useState<WeatherResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [cooldownHint, setCooldownHint] = useState(false);
  const lastRetryAtRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const loadWeather = useCallback(async (isManualRetry = false) => {
    if (isManualRetry) {
      const now = Date.now();
      if (now - lastRetryAtRef.current < 3000) {
        setCooldownHint(true);
        return;
      }
      lastRetryAtRef.current = now;
      setCooldownHint(false);
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    try {
      const params = new URLSearchParams({ destination, startDate, endDate });
      const res = await fetch(`/api/weather?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = (await res.json()) as WeatherResponse;
      if (mountedRef.current && !controller.signal.aborted) {
        setWeather(data);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      if (mountedRef.current) {
        setWeather({
          ok: false,
          destination,
          resolvedLocation: null,
          reason: "upstream_error",
          message: "날씨 정보를 불러오는 중 네트워크 오류가 발생했습니다.",
          days: [],
        });
      }
    } finally {
      if (mountedRef.current && !controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [destination, startDate, endDate]);

  useEffect(() => {
    void loadWeather(false);
  }, [loadWeather]);

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-stone-900">
            일차별 날씨 예보{" "}
            {weather?.resolvedLocation && (
              <span className="ml-1 font-normal text-xs text-stone-500">
                ({weather.resolvedLocation})
              </span>
            )}
          </h2>
          <p className="text-xs text-stone-500">
            Open-Meteo 실시간 예보 (오늘~16일 이내 제공)
            {cooldownHint && <span className="ml-2 text-amber-700">· 잠시 후(3초) 다시 시도해 주세요.</span>}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadWeather(true)}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>새로고침</span>
        </button>
      </div>

      {loading && !weather ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
          <div className="h-20 animate-pulse rounded-xl bg-stone-100" />
          <div className="h-20 animate-pulse rounded-xl bg-stone-100" />
          <div className="h-20 animate-pulse rounded-xl bg-stone-100" />
        </div>
      ) : weather && !weather.ok ? (
        <div className="flex flex-col justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>{weather.message ?? "날씨 정보를 불러오지 못했습니다."}</span>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadWeather(true)}
            className="shrink-0 rounded-lg bg-amber-100 px-3 py-1 font-semibold text-amber-900 hover:bg-amber-200 disabled:opacity-50"
          >
            다시 시도
          </button>
        </div>
      ) : weather && weather.days.length > 0 ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
          {weather.days.map((day) => (
            <div
              key={day.date}
              className={`rounded-xl border p-3 text-xs ${
                day.status === "forecast"
                  ? "border-stone-200 bg-stone-50/60"
                  : "border-dashed border-stone-200 bg-stone-50/30 text-stone-400"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-stone-800">{day.dayNumber}일차</span>
                {day.status === "forecast" && <WeatherIcon label={day.conditionLabel} />}
              </div>
              <p className="mt-0.5 text-[11px] text-stone-500">{day.date.slice(5)}</p>

              {day.status === "forecast" ? (
                <div className="mt-2 space-y-0.5">
                  <p className="font-semibold text-stone-800">{day.conditionLabel}</p>
                  <p className="text-[11px] text-stone-600">
                    {day.tempMin !== null ? `${Math.round(day.tempMin)}°` : "-"} /{" "}
                    {day.tempMax !== null ? `${Math.round(day.tempMax)}°` : "-"}
                  </p>
                  {day.precipitationProbability !== null && (
                    <p className="text-[11px] text-sky-700">강수 {day.precipitationProbability}%</p>
                  )}
                </div>
              ) : (
                <p className="mt-2 text-[11px] text-stone-400">{day.conditionLabel}</p>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
