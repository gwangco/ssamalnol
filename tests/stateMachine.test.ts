import { describe, expect, it } from "vitest";
import {
  canCreatePlace,
  canDeletePlace,
  canReorderConfirmedPlace,
  canToggleTripLock,
  canTransitionPlaceStatus,
  canVoteOnPlace,
} from "@/lib/domain/stateMachine";

describe("stateMachine - 장소 상태 전이 및 역할·잠금 권한", () => {
  it("방장은 planning 상태에서 허용된 7가지 상태 전이를 모두 수행할 수 있다", () => {
    const allowedCases: Array<[Parameters<typeof canTransitionPlaceStatus>[0], boolean]> = [
      [{ tripStatus: "planning", actorRole: "host", fromStatus: "proposed", toStatus: "voting" }, true],
      [{ tripStatus: "planning", actorRole: "host", fromStatus: "proposed", toStatus: "rejected" }, true],
      [{ tripStatus: "planning", actorRole: "host", fromStatus: "voting", toStatus: "proposed" }, true],
      [
        {
          tripStatus: "planning",
          actorRole: "host",
          fromStatus: "voting",
          toStatus: "confirmed",
          confirmedDay: 1,
          dayCount: 3,
        },
        true,
      ],
      [
        {
          tripStatus: "planning",
          actorRole: "host",
          fromStatus: "voting",
          toStatus: "confirmed",
          confirmedDay: 3,
          dayCount: 3,
        },
        true,
      ],
      [{ tripStatus: "planning", actorRole: "host", fromStatus: "voting", toStatus: "rejected" }, true],
      [{ tripStatus: "planning", actorRole: "host", fromStatus: "confirmed", toStatus: "voting" }, true],
      [{ tripStatus: "planning", actorRole: "host", fromStatus: "rejected", toStatus: "proposed" }, true],
    ];

    for (const [input, expected] of allowedCases) {
      expect(canTransitionPlaceStatus(input).allowed).toBe(expected);
    }
  });

  it("금지된 모든 직접 전이와 동일 상태 전이는 차단된다", () => {
    const forbiddenCases: Array<Parameters<typeof canTransitionPlaceStatus>[0]> = [
      { tripStatus: "planning", actorRole: "host", fromStatus: "proposed", toStatus: "confirmed", confirmedDay: 1, dayCount: 3 },
      { tripStatus: "planning", actorRole: "host", fromStatus: "rejected", toStatus: "confirmed", confirmedDay: 1, dayCount: 3 },
      { tripStatus: "planning", actorRole: "host", fromStatus: "rejected", toStatus: "voting" },
      { tripStatus: "planning", actorRole: "host", fromStatus: "confirmed", toStatus: "proposed" },
      { tripStatus: "planning", actorRole: "host", fromStatus: "confirmed", toStatus: "rejected" },
      { tripStatus: "planning", actorRole: "host", fromStatus: "proposed", toStatus: "proposed" },
      { tripStatus: "planning", actorRole: "host", fromStatus: "voting", toStatus: "voting" },
      { tripStatus: "planning", actorRole: "host", fromStatus: "confirmed", toStatus: "confirmed" },
      { tripStatus: "planning", actorRole: "host", fromStatus: "rejected", toStatus: "rejected" },
    ];

    for (const input of forbiddenCases) {
      expect(canTransitionPlaceStatus(input).allowed).toBe(false);
    }
  });

  it("확정 시 일차 경계값(0, 음수, 소수, NaN, dayCount 초과, 누락, 기본 maxDay=7)을 검증한다", () => {
    for (const badDay of [0, -1, 1.5, Number.NaN, 4, null, undefined]) {
      expect(
        canTransitionPlaceStatus({
          tripStatus: "planning",
          actorRole: "host",
          fromStatus: "voting",
          toStatus: "confirmed",
          confirmedDay: badDay as number | null | undefined,
          dayCount: 3,
        }).allowed
      ).toBe(false);
    }

    // dayCount 생략 시 기본 상한 7
    expect(
      canTransitionPlaceStatus({
        tripStatus: "planning",
        actorRole: "host",
        fromStatus: "voting",
        toStatus: "confirmed",
        confirmedDay: 7,
      }).allowed
    ).toBe(true);
    expect(
      canTransitionPlaceStatus({
        tripStatus: "planning",
        actorRole: "host",
        fromStatus: "voting",
        toStatus: "confirmed",
        confirmedDay: 8,
      }).allowed
    ).toBe(false);
  });

  it("일반 멤버와 열람자는 상태 전이·방 잠금·확정 순서 조정을 할 수 없다", () => {
    expect(
      canTransitionPlaceStatus({
        tripStatus: "planning",
        actorRole: "member",
        fromStatus: "proposed",
        toStatus: "voting",
      }).allowed
    ).toBe(false);

    expect(
      canTransitionPlaceStatus({
        tripStatus: "planning",
        actorRole: "viewer",
        fromStatus: "voting",
        toStatus: "confirmed",
        confirmedDay: 1,
        dayCount: 3,
      }).allowed
    ).toBe(false);

    expect(canToggleTripLock({ actorRole: "member" }).allowed).toBe(false);
    expect(canToggleTripLock({ actorRole: "viewer" }).allowed).toBe(false);
    expect(canToggleTripLock({ actorRole: "host" }).allowed).toBe(true);

    expect(canReorderConfirmedPlace({ tripStatus: "planning", actorRole: "host", placeStatus: "confirmed" }).allowed).toBe(true);
    expect(canReorderConfirmedPlace({ tripStatus: "planning", actorRole: "member", placeStatus: "confirmed" }).allowed).toBe(false);
    expect(canReorderConfirmedPlace({ tripStatus: "planning", actorRole: "viewer", placeStatus: "confirmed" }).allowed).toBe(false);
    expect(canReorderConfirmedPlace({ tripStatus: "planning", actorRole: "host", placeStatus: "voting" }).allowed).toBe(false);
  });

  it("장소 생성 및 방 잠금 시 방장·멤버·열람자 권한이 정확히 제어된다", () => {
    expect(canCreatePlace({ tripStatus: "planning", actorRole: "host" }).allowed).toBe(true);
    expect(canCreatePlace({ tripStatus: "planning", actorRole: "member" }).allowed).toBe(true);
    expect(canCreatePlace({ tripStatus: "planning", actorRole: "viewer" }).allowed).toBe(false);
    expect(canCreatePlace({ tripStatus: "locked", actorRole: "host" }).allowed).toBe(false);
    expect(canCreatePlace({ tripStatus: "locked", actorRole: "member" }).allowed).toBe(false);
    expect(canCreatePlace({ tripStatus: "locked", actorRole: "viewer" }).allowed).toBe(false);

    expect(
      canTransitionPlaceStatus({
        tripStatus: "locked",
        actorRole: "host",
        fromStatus: "proposed",
        toStatus: "voting",
      }).allowed
    ).toBe(false);
    expect(
      canReorderConfirmedPlace({
        tripStatus: "locked",
        actorRole: "host",
        placeStatus: "confirmed",
      }).allowed
    ).toBe(false);
  });

  it("일반 멤버는 본인 작성 + proposed + 무투표(0표) 장소만 삭제 가능하며 잠금·타인·열람자는 차단된다", () => {
    expect(
      canDeletePlace({
        tripStatus: "planning",
        actorRole: "member",
        actorUserId: "u1",
        placeCreatedBy: "u1",
        placeStatus: "proposed",
        voteCount: 0,
      }).allowed
    ).toBe(true);

    // 무투표라도 본인 아님/잠금/actorUserId null/열람자/voting·confirmed·rejected 불가
    const deniedMemberCases = [
      { tripStatus: "planning" as const, actorRole: "member" as const, actorUserId: "u1", placeCreatedBy: "u1", placeStatus: "proposed" as const, voteCount: 1 },
      { tripStatus: "planning" as const, actorRole: "member" as const, actorUserId: "u1", placeCreatedBy: "u1", placeStatus: "voting" as const, voteCount: 0 },
      { tripStatus: "planning" as const, actorRole: "member" as const, actorUserId: "u1", placeCreatedBy: "u1", placeStatus: "confirmed" as const, voteCount: 0 },
      { tripStatus: "planning" as const, actorRole: "member" as const, actorUserId: "u1", placeCreatedBy: "u1", placeStatus: "rejected" as const, voteCount: 0 },
      { tripStatus: "planning" as const, actorRole: "member" as const, actorUserId: "u1", placeCreatedBy: "u2", placeStatus: "proposed" as const, voteCount: 0 },
      { tripStatus: "planning" as const, actorRole: "member" as const, actorUserId: null, placeCreatedBy: "u1", placeStatus: "proposed" as const, voteCount: 0 },
      { tripStatus: "planning" as const, actorRole: "viewer" as const, actorUserId: "u1", placeCreatedBy: "u1", placeStatus: "proposed" as const, voteCount: 0 },
      { tripStatus: "locked" as const, actorRole: "member" as const, actorUserId: "u1", placeCreatedBy: "u1", placeStatus: "proposed" as const, voteCount: 0 },
      { tripStatus: "locked" as const, actorRole: "host" as const, actorUserId: "h1", placeCreatedBy: "u1", placeStatus: "proposed" as const, voteCount: 0 },
    ];
    for (const c of deniedMemberCases) {
      expect(canDeletePlace(c).allowed).toBe(false);
    }

    expect(
      canDeletePlace({
        tripStatus: "planning",
        actorRole: "host",
        actorUserId: "host-1",
        placeCreatedBy: "u2",
        placeStatus: "confirmed",
        voteCount: 4,
      }).allowed
    ).toBe(true);
  });

  it("투표는 planning 상태의 멤버가 proposed/voting 장소에만 할 수 있다", () => {
    expect(canVoteOnPlace({ tripStatus: "planning", actorRole: "member", placeStatus: "proposed" }).allowed).toBe(true);
    expect(canVoteOnPlace({ tripStatus: "planning", actorRole: "host", placeStatus: "voting" }).allowed).toBe(true);
    expect(canVoteOnPlace({ tripStatus: "planning", actorRole: "member", placeStatus: "confirmed" }).allowed).toBe(false);
    expect(canVoteOnPlace({ tripStatus: "planning", actorRole: "host", placeStatus: "rejected" }).allowed).toBe(false);
    expect(canVoteOnPlace({ tripStatus: "planning", actorRole: "viewer", placeStatus: "voting" }).allowed).toBe(false);
    expect(canVoteOnPlace({ tripStatus: "locked", actorRole: "host", placeStatus: "voting" }).allowed).toBe(false);
  });
});
