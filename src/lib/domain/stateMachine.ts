import type { ActorRole, PlaceStatus, TripStatus } from "@/types/database";

/**
 * 장소 상태 전이 허용 규칙 (docs/02_design.md §3.3).
 * proposed -> confirmed 직접 점프는 금지하고 voting 단계를 거치도록 강제한다.
 */
export const ALLOWED_PLACE_TRANSITIONS: Readonly<Record<PlaceStatus, readonly PlaceStatus[]>> = {
  proposed: ["voting", "rejected"],
  voting: ["proposed", "confirmed", "rejected"],
  confirmed: ["voting"],
  rejected: ["proposed"],
};

export interface TransitionCheckInput {
  tripStatus: TripStatus;
  actorRole: ActorRole;
  fromStatus: PlaceStatus;
  toStatus: PlaceStatus;
  confirmedDay?: number | null;
  dayCount?: number;
}

export interface PermissionCheckResult {
  allowed: boolean;
  reason?: string;
}

/**
 * 방장이 planning 상태에서 허용된 장소 상태 전이를 요청했는지 검증한다.
 */
export function canTransitionPlaceStatus(input: TransitionCheckInput): PermissionCheckResult {
  if (input.tripStatus !== "planning") {
    return {
      allowed: false,
      reason: "방이 잠금(locked) 상태이므로 상태를 변경할 수 없습니다.",
    };
  }

  if (input.actorRole !== "host") {
    return {
      allowed: false,
      reason: "방장만 장소 상태를 변경할 수 있습니다.",
    };
  }

  if (input.fromStatus === input.toStatus) {
    return {
      allowed: false,
      reason: "현재 상태와 동일한 상태로는 전이할 수 없습니다.",
    };
  }

  const allowedTargets = ALLOWED_PLACE_TRANSITIONS[input.fromStatus];
  if (!allowedTargets.includes(input.toStatus)) {
    return {
      allowed: false,
      reason: `허용되지 않은 상태 전이입니다 (${input.fromStatus} -> ${input.toStatus}).`,
    };
  }

  if (input.toStatus === "confirmed") {
    const maxDay = input.dayCount ?? 7;
    if (
      typeof input.confirmedDay !== "number" ||
      !Number.isInteger(input.confirmedDay) ||
      input.confirmedDay < 1 ||
      input.confirmedDay > maxDay
    ) {
      return {
        allowed: false,
        reason: `확정 일차는 1~${maxDay}일차 사이여야 합니다.`,
      };
    }
  }

  return { allowed: true };
}

/**
 * 장소 투표 가능 여부: planning 상태 + 멤버(host/member) + proposed/voting 상태만 허용.
 */
export function canVoteOnPlace(input: {
  tripStatus: TripStatus;
  actorRole: ActorRole;
  placeStatus: PlaceStatus;
}): PermissionCheckResult {
  if (input.tripStatus !== "planning") {
    return {
      allowed: false,
      reason: "방이 잠금 상태이므로 투표할 수 없습니다.",
    };
  }

  if (input.actorRole !== "host" && input.actorRole !== "member") {
    return {
      allowed: false,
      reason: "방에 참여한 멤버만 투표할 수 있습니다.",
    };
  }

  if (input.placeStatus !== "proposed" && input.placeStatus !== "voting") {
    return {
      allowed: false,
      reason: "제안 대기 또는 투표 중인 장소에만 투표할 수 있습니다.",
    };
  }

  return { allowed: true };
}

/**
 * 장소 제안 추가 가능 여부: planning 상태 + 방 멤버.
 */
export function canCreatePlace(input: {
  tripStatus: TripStatus;
  actorRole: ActorRole;
}): PermissionCheckResult {
  if (input.tripStatus !== "planning") {
    return {
      allowed: false,
      reason: "잠금 상태의 방에는 새 장소를 제안할 수 없습니다.",
    };
  }

  if (input.actorRole !== "host" && input.actorRole !== "member") {
    return {
      allowed: false,
      reason: "방 멤버만 장소를 제안할 수 있습니다.",
    };
  }

  return { allowed: true };
}

/**
 * 장소 삭제 가능 여부:
 * - 잠금 상태에서는 방장 포함 누구도 삭제 불가.
 * - 방장은 planning 상태에서 모든 장소 삭제 가능.
 * - 일반 멤버는 본인 작성 + proposed 상태 + 표가 0개일 때만 삭제 가능.
 */
export function canDeletePlace(input: {
  tripStatus: TripStatus;
  actorRole: ActorRole;
  actorUserId: string | null;
  placeCreatedBy: string;
  placeStatus: PlaceStatus;
  voteCount: number;
}): PermissionCheckResult {
  if (input.tripStatus !== "planning") {
    return {
      allowed: false,
      reason: "잠금 상태의 방에서는 장소를 삭제할 수 없습니다.",
    };
  }

  if (input.actorRole === "host") {
    return { allowed: true };
  }

  if (input.actorRole !== "member" || !input.actorUserId) {
    return {
      allowed: false,
      reason: "장소를 삭제할 권한이 없습니다.",
    };
  }

  if (input.placeCreatedBy !== input.actorUserId) {
    return {
      allowed: false,
      reason: "다른 일행이 제안한 장소는 삭제할 수 없습니다.",
    };
  }

  if (input.placeStatus !== "proposed") {
    return {
      allowed: false,
      reason: "제안 대기(proposed) 상태의 장소만 작성자가 삭제할 수 있습니다.",
    };
  }

  if (input.voteCount > 0) {
    return {
      allowed: false,
      reason: "이미 투표가 진행된 장소는 방장만 삭제할 수 있습니다.",
    };
  }

  return { allowed: true };
}

/**
 * 방 잠금 및 공개 공유 설정 토글은 방장 전용.
 */
export function canToggleTripLock(input: { actorRole: ActorRole }): PermissionCheckResult {
  if (input.actorRole !== "host") {
    return {
      allowed: false,
      reason: "방장만 방 잠금 및 공유 설정을 변경할 수 있습니다.",
    };
  }
  return { allowed: true };
}

/**
 * 확정 일정 순서 및 일차 이동은 planning 상태의 방장만 가능.
 */
export function canReorderConfirmedPlace(input: {
  tripStatus: TripStatus;
  actorRole: ActorRole;
  placeStatus: PlaceStatus;
}): PermissionCheckResult {
  if (input.tripStatus !== "planning") {
    return {
      allowed: false,
      reason: "방이 잠금 상태여서 확정 일정을 이동할 수 없습니다.",
    };
  }

  if (input.actorRole !== "host") {
    return {
      allowed: false,
      reason: "방장만 확정 일정의 순서를 조정할 수 있습니다.",
    };
  }

  if (input.placeStatus !== "confirmed") {
    return {
      allowed: false,
      reason: "확정된 장소만 일차·순서를 조정할 수 있습니다.",
    };
  }

  return { allowed: true };
}
