import type { ConsensusLabel, Place, Vote, VoteSummary, VoteValue } from "@/types/database";

/**
 * 합의도 배지 산출 공식 (FR-04 AC3):
 * - up + down === 0 -> 투표 대기
 * - down === 0 && up >= totalMembers && totalMembers >= 1 -> 만장일치 찬성
 * - up > down -> 찬성 우세
 * - up === down (> 0) -> 의견 팽팽
 * - down > up -> 보류 권고
 */
export function getConsensusLabel(
  up: number,
  down: number,
  totalMembers: number
): ConsensusLabel {
  if (up + down === 0) {
    return "투표 대기";
  }
  if (down === 0 && totalMembers >= 1 && up >= totalMembers) {
    return "만장일치 찬성";
  }
  if (up > down) {
    return "찬성 우세";
  }
  if (up === down) {
    return "의견 팽팽";
  }
  return "보류 권고";
}

export function aggregatePlaceVotes(
  votes: readonly Vote[],
  currentUserId: string | null,
  totalMembers: number
): VoteSummary {
  let up = 0;
  let down = 0;
  let myVote: VoteValue | null = null;

  for (const vote of votes) {
    if (vote.value === 1) {
      up += 1;
    } else if (vote.value === -1) {
      down += 1;
    }
    if (currentUserId && vote.user_id === currentUserId) {
      myVote = vote.value;
    }
  }

  return {
    up,
    down,
    score: up - down,
    totalVotes: up + down,
    myVote,
    consensus: getConsensusLabel(up, down, totalMembers),
  };
}

/**
 * 후보 정렬: 확정 항목은 일차->순번->생성일->id 순,
 * 후보/투표중/보류 항목은 순득표 내림차순 -> 찬성 내림차순 -> 생성일 오름차순 -> id 순.
 */
export function sortPlacesByPriority(
  places: readonly Place[],
  votesByPlace: ReadonlyMap<string, VoteSummary>
): Place[] {
  return [...places].sort((a, b) => {
    if (a.status === "confirmed" && b.status === "confirmed") {
      const dayDiff = (a.confirmed_day ?? 99) - (b.confirmed_day ?? 99);
      if (dayDiff !== 0) return dayDiff;
      const orderDiff = (a.confirmed_order ?? 9999) - (b.confirmed_order ?? 9999);
      if (orderDiff !== 0) return orderDiff;
      const timeDiff = a.created_at.localeCompare(b.created_at);
      return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
    }

    const summaryA = votesByPlace.get(a.id);
    const summaryB = votesByPlace.get(b.id);
    const scoreDiff = (summaryB?.score ?? 0) - (summaryA?.score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;

    const upDiff = (summaryB?.up ?? 0) - (summaryA?.up ?? 0);
    if (upDiff !== 0) return upDiff;

    const timeDiff = a.created_at.localeCompare(b.created_at);
    return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
  });
}
