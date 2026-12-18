import { describe, expect, it } from "vitest";
import { formatConfirmedItineraryText } from "@/lib/domain/itineraryExport";
import type { Place } from "@/types/database";

const basePlace: Omit<
  Place,
  "id" | "name" | "category" | "status" | "confirmed_day" | "confirmed_order" | "estimated_cost" | "memo" | "created_at"
> = {
  trip_id: "t1",
  created_by: "u1",
  creator_nickname: "방장",
  preferred_day: null,
};

describe("itineraryExport - 확정 일정 텍스트 공유 포맷", () => {
  it("확정된 장소가 0건이거나 confirmed_day가 null이면 빈 문자열을 반환한다", () => {
    const text = formatConfirmedItineraryText({
      tripTitle: "제주 여행",
      destination: "제주",
      startDate: "2026-12-20",
      endDate: "2026-12-21",
      places: [
        {
          ...basePlace,
          id: "p1",
          name: "후보지",
          category: "food",
          status: "voting",
          confirmed_day: null,
          confirmed_order: null,
          estimated_cost: 10000,
          memo: "",
          created_at: "2026-12-18T00:00:00Z",
        },
        {
          ...basePlace,
          id: "p2",
          name: "비정상확정",
          category: "etc",
          status: "confirmed",
          confirmed_day: null,
          confirmed_order: 0,
          estimated_cost: 0,
          memo: "",
          created_at: "2026-12-18T00:01:00Z",
        },
      ],
    });
    expect(text).toBe("");
  });

  it("confirmed_order 역순 입력도 일차·순번 오름차순으로 정렬하고 0원·빈 메모·5종 카테고리를 정확히 포맷한다", () => {
    const text = formatConfirmedItineraryText({
      tripTitle: "종강 제주",
      destination: "제주",
      startDate: "2026-12-20",
      endDate: "2026-12-21",
      places: [
        {
          ...basePlace,
          id: "p3",
          name: "오설록",
          category: "sightseeing",
          status: "confirmed",
          confirmed_day: 1,
          confirmed_order: 1,
          estimated_cost: 0,
          memo: "",
          created_at: "2026-12-18T00:02:00Z",
        },
        {
          ...basePlace,
          id: "p2",
          name: "카페 노티드",
          category: "cafe",
          status: "confirmed",
          confirmed_day: 2,
          confirmed_order: 0,
          estimated_cost: 15000,
          memo: "도넛 포장",
          created_at: "2026-12-18T00:01:00Z",
        },
        {
          ...basePlace,
          id: "p1",
          name: "우진해장국",
          category: "food",
          status: "confirmed",
          confirmed_day: 1,
          confirmed_order: 0,
          estimated_cost: 12000,
          memo: "오픈런",
          created_at: "2026-12-18T00:00:00Z",
        },
        {
          ...basePlace,
          id: "p4",
          name: "신라스테이",
          category: "stay",
          status: "confirmed",
          confirmed_day: 2,
          confirmed_order: 1,
          estimated_cost: 0,
          memo: "체크인",
          created_at: "2026-12-18T00:03:00Z",
        },
        {
          ...basePlace,
          id: "p5",
          name: "보류장소",
          category: "etc",
          status: "rejected",
          confirmed_day: null,
          confirmed_order: null,
          estimated_cost: 99999,
          memo: "제외",
          created_at: "2026-12-18T00:04:00Z",
        },
      ],
    });

    expect(text).toContain("  1. 우진해장국 [맛집] / 약 12,000원 - 오픈런");
    expect(text).toContain("  2. 오설록 [관광]");
    expect(text).not.toContain("오설록 [관광] /");
    expect(text).toContain("  1. 카페 노티드 [카페] / 약 15,000원 - 도넛 포장");
    expect(text).toContain("  2. 신라스테이 [숙소] - 체크인");
    expect(text).not.toContain("보류장소");
    expect(text).toContain("총 예상 비용: 약 27,000원");
  });

  it("모든 확정 장소의 예상 비용이 0원이면 총 예상 비용 줄을 생략한다", () => {
    const text = formatConfirmedItineraryText({
      tripTitle: "무료 산책",
      destination: "서울",
      startDate: "2026-12-20",
      endDate: "2026-12-20",
      places: [
        {
          ...basePlace,
          id: "p1",
          name: "한강공원",
          category: "etc",
          status: "confirmed",
          confirmed_day: 1,
          confirmed_order: 0,
          estimated_cost: 0,
          memo: "",
          created_at: "2026-12-18T00:00:00Z",
        },
      ],
    });

    expect(text).toContain("1. 한강공원 [기타]");
    expect(text).not.toContain("총 예상 비용");
  });
});
