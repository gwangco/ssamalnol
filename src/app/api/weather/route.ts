import { NextRequest, NextResponse } from "next/server";
import { fetchTripWeather } from "@/lib/services/weather";

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const destination = searchParams.get("destination") ?? "";
  const startDate = searchParams.get("startDate") ?? "";
  const endDate = searchParams.get("endDate") ?? "";

  const weather = await fetchTripWeather({ destination, startDate, endDate });

  if (!weather.ok && weather.reason === "invalid_params") {
    return NextResponse.json(weather, { status: 400 });
  }

  return NextResponse.json(weather, { status: 200 });
}
