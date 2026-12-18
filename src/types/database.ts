export type TripStatus = "planning" | "locked";
export type MemberRole = "host" | "member";
export type ActorRole = MemberRole | "viewer";
export type PlaceCategory = "food" | "sightseeing" | "cafe" | "stay" | "etc";
export type PlaceStatus = "proposed" | "voting" | "confirmed" | "rejected";
export type VoteValue = 1 | -1;

export interface Trip {
  id: string;
  title: string;
  destination: string;
  start_date: string;
  end_date: string;
  status: TripStatus;
  is_public_shared: boolean;
  created_by: string;
  created_at: string;
}

export interface TripMember {
  id: string;
  trip_id: string;
  user_id: string;
  role: MemberRole;
  nickname: string;
  joined_at: string;
}

export interface Place {
  id: string;
  trip_id: string;
  created_by: string;
  creator_nickname: string;
  name: string;
  category: PlaceCategory;
  memo: string;
  estimated_cost: number;
  preferred_day: number | null;
  status: PlaceStatus;
  confirmed_day: number | null;
  confirmed_order: number | null;
  created_at: string;
}

export interface Vote {
  id: string;
  trip_id: string;
  place_id: string;
  user_id: string;
  value: VoteValue;
  created_at: string;
}

export interface AiItineraryDayPlan {
  day: number;
  theme: string;
  stops: Array<{
    place_id: string;
    name: string;
    reason: string;
  }>;
}

export interface AiRecommendation {
  id: string;
  trip_id: string;
  requested_by: string;
  requester_nickname: string;
  source: "gemini" | "fallback";
  summary: string;
  itinerary_json: AiItineraryDayPlan[];
  conflict_tip: string;
  weather_tip: string;
  fallback_reason: string | null;
  created_at: string;
}

export type ConsensusLabel =
  | "투표 대기"
  | "만장일치 찬성"
  | "찬성 우세"
  | "의견 팽팽"
  | "보류 권고";

export interface VoteSummary {
  up: number;
  down: number;
  score: number;
  totalVotes: number;
  myVote: VoteValue | null;
  consensus: ConsensusLabel;
}

export type WeatherDayStatus = "forecast" | "out_of_range";

export interface WeatherDay {
  date: string;
  dayNumber: number;
  status: WeatherDayStatus;
  weatherCode: number | null;
  conditionLabel: string;
  tempMax: number | null;
  tempMin: number | null;
  precipitationProbability: number | null;
}

export type WeatherFailureReason =
  | "invalid_params"
  | "city_not_found"
  | "timeout"
  | "upstream_error";

export interface WeatherResponse {
  ok: boolean;
  destination: string;
  resolvedLocation: string | null;
  reason: WeatherFailureReason | null;
  message: string | null;
  days: WeatherDay[];
}

export interface AiItineraryResponse {
  ok: boolean;
  recommendation?: AiRecommendation;
  error?: string;
}

export const PLACE_CATEGORY_LABELS: Record<PlaceCategory, string> = {
  food: "맛집",
  sightseeing: "관광",
  cafe: "카페",
  stay: "숙소",
  etc: "기타",
};

export const PLACE_STATUS_LABELS: Record<PlaceStatus, string> = {
  proposed: "제안 대기",
  voting: "투표 중",
  confirmed: "일정 확정",
  rejected: "보류",
};
