import { describe, expect, it } from "vitest";
import { aggregatePlaceVotes, getConsensusLabel, sortPlacesByPriority } from "@/lib/domain/votes";
import type { Place, Vote } from "@/types/database";

describe("votes - 투표 집계·합의도 배지·정렬 우선순위", () => {
  it("합의도 배지 5종 경계 조건(0명 방, 1인 방, 반대 존재, 반대만 있음)을 정확히 판정한다", () => {
    expect(getConsensusLabel(0, 0, 3)).toBe("투표 대기");
    expect(getConsensusLabel(1, 0, 0)).toBe("찬성 우세");
    expect(getConsensusLabel(1, 0, 1)).toBe("만장일치 찬성");
    expect(getConsensusLabel(3, 0, 3)).toBe("만장일치 찬성");
    // 전원 찬성 수 이상이어도 반대(down > 0)가 있으면 만장일치가 될 수 없음
    expect(getConsensusLabel(3, 1, 3)).toBe("찬성 우세");
    expect(getConsensusLabel(1, 0, 3)).toBe("찬성 우세");
    expect(getConsensusLabel(1, 1, 3)).toBe("의견 팽팽");
    expect(getConsensusLabel(0, 1, 3)).toBe("보류 권고");
    expect(getConsensusLabel(1, 2, 3)).toBe("보류 권고");
  });

  it("aggregatePlaceVotes가 빈 배열·열람자(null)·미투표·투표자 본인 표를 계산한다", () => {
    expect(aggregatePlaceVotes([], null, 3)).toEqual({
      up: 0,
      down: 0,
      score: 0,
      totalVotes: 0,
      myVote: null,
      consensus: "투표 대기",
    });

    const votes: Vote[] = [
      { id: "v1", trip_id: "t1", place_id: "p1", user_id: "u1", value: 1, created_at: "2026-12-18T00:00:00Z" },
      { id: "v2", trip_id: "t1", place_id: "p1", user_id: "u2", value: -1, created_at: "2026-12-18T00:01:00Z" },
      { id: "v3", trip_id: "t1", place_id: "p1", user_id: "u3", value: 1, created_at: "2026-12-18T00:02:00Z" },
    ];

    expect(aggregatePlaceVotes(votes, null, 3).myVote).toBeNull();
    expect(aggregatePlaceVotes(votes, "u9", 3).myVote).toBeNull();
    expect(aggregatePlaceVotes(votes, "u2", 3)).toMatchObject({
      up: 2,
      down: 1,
      score: 1,
      totalVotes: 3,
      myVote: -1,
      consensus: "찬성 우세",
    });
  });

  it("sortPlacesByPriority가 확정 일차·순번, 비확정 동점 타이브레이커, 원본 배열 불변성을 지킨다", () => {
    const base: Omit<Place, "id" | "name" | "status" | "confirmed_day" | "confirmed_order" | "created_at"> = {
      trip_id: "t1",
      created_by: "u1",
      creator_nickname: "민수",
      category: "food",
      memo: "",
      estimated_cost: 0,
      preferred_day: null,
    };

    const cDay2: Place = { ...base, id: "c2", name: "2일차", status: "confirmed", confirmed_day: 2, confirmed_order: 0, created_at: "2026-12-18T00:00:00Z" };
    const cDay1Second: Place = { ...base, id: "c1b", name: "1일차-둘째", status: "confirmed", confirmed_day: 1, confirmed_order: 1, created_at: "2026-12-18T00:00:00Z" };
    const cDay1First: Place = { ...base, id: "c1a", name: "1일차-첫째", status: "confirmed", confirmed_day: 1, confirmed_order: 0, created_at: "2026-12-18T00:01:00Z" };

    const confirmedSorted = sortPlacesByPriority([cDay2, cDay1Second, cDay1First], new Map());
    expect(confirmedSorted.map((p) => p.id)).toEqual(["c1a", "c1b", "c2"]);

    // 비확정 동점 (score 동일 = 0): up 더 많은 쪽 -> created_at 빠른 쪽 -> id 사전순
    const vTieMoreUp: Place = { ...base, id: "p-more-up", name: "찬반공존", status: "voting", confirmed_day: null, confirmed_order: null, created_at: "2026-12-18T00:05:00Z" };
    const vNoVotesEarly: Place = { ...base, id: "p-early", name: "무표이른", status: "proposed", confirmed_day: null, confirmed_order: null, created_at: "2026-12-18T00:01:00Z" };
    const vNoVotesLate: Place = { ...base, id: "p-late", name: "무표늦은", status: "proposed", confirmed_day: null, confirmed_order: null, created_at: "2026-12-18T00:02:00Z" };

    const map = new Map([
      [
        "p-more-up",
        aggregatePlaceVotes(
          [
            { id: "1", trip_id: "t1", place_id: "p-more-up", user_id: "u1", value: 1, created_at: "" },
            { id: "2", trip_id: "t1", place_id: "p-more-up", user_id: "u2", value: -1, created_at: "" },
          ],
          null,
          2
        ),
      ],
    ]);

    const input = [vNoVotesLate, vNoVotesEarly, vTieMoreUp];
    const sorted = sortPlacesByPriority(input, map);
    expect(sorted.map((p) => p.id)).toEqual(["p-more-up", "p-early", "p-late"]);
    // 원본 배열 불변 확인
    expect(input.map((p) => p.id)).toEqual(["p-late", "p-early", "p-more-up"]);
  });
});
