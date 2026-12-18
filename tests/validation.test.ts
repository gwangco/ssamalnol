import { describe, expect, it } from "vitest";
import {
  cleanText,
  generateInviteCode,
  getTripDayCount,
  isUuid,
  sanitizeInternalNextPath,
  validateInviteCode,
  validateNickname,
  validatePlaceInput,
  validateTripInput,
} from "@/lib/domain/validation";

describe("validation - 입력 검증·보안 필터·경계 조건", () => {
  it("여행 일수는 당일(1일)~7일·윤년·연도 경계를 허용하고 비ISO·롤오버·역전·8일 초과는 거부한다", () => {
    expect(getTripDayCount("2026-12-20", "2026-12-20")).toBe(1);
    expect(getTripDayCount("2026-12-20", "2026-12-26")).toBe(7);
    expect(getTripDayCount("2026-12-28", "2027-01-03")).toBe(7);
    expect(getTripDayCount("2024-02-29", "2024-03-01")).toBe(2);

    expect(getTripDayCount("2026/12/20", "2026/12/21")).toBeNull();
    expect(getTripDayCount("", "2026-12-21")).toBeNull();
    expect(getTripDayCount("2026-02-29", "2026-03-01")).toBeNull();
    expect(getTripDayCount("2026-04-31", "2026-05-01")).toBeNull();
    expect(getTripDayCount("2026-12-25", "2026-12-20")).toBeNull();

    expect(
      validateTripInput({
        title: "A",
        destination: "B",
        startDate: "2026-12-20",
        endDate: "2026-12-20",
      }).valid
    ).toBe(true);
    expect(
      validateTripInput({
        title: "가".repeat(40),
        destination: "도".repeat(30),
        startDate: "2026-12-20",
        endDate: "2026-12-26",
      }).valid
    ).toBe(true);
    expect(
      validateTripInput({
        title: "가".repeat(41),
        destination: "제주",
        startDate: "2026-12-20",
        endDate: "2026-12-21",
      }).valid
    ).toBe(false);
    expect(
      validateTripInput({
        title: "제주",
        destination: "도".repeat(31),
        startDate: "2026-12-20",
        endDate: "2026-12-21",
      }).valid
    ).toBe(false);
    expect(
      validateTripInput({
        title: "7박 8일 초과 여행",
        destination: "제주",
        startDate: "2026-12-20",
        endDate: "2026-12-27",
      }).valid
    ).toBe(false);
  });

  it("장소 입력의 이름·카테고리 5종·메모 200자·비용(0~1억)·희망일차 경계 조건을 검증한다", () => {
    expect(cleanText(" \u200B\u3164\n  안녕\t ")).toBe("안녕");

    for (const category of ["food", "sightseeing", "cafe", "stay", "etc"] as const) {
      expect(
        validatePlaceInput({ name: "가".repeat(50), category, memo: "나".repeat(200), estimatedCost: 100_000_000, preferredDay: 3 }, 3)
          .valid
      ).toBe(true);
    }

    expect(validatePlaceInput({ name: " \u200B ", category: "food" }, 3).valid).toBe(false);
    expect(validatePlaceInput({ name: "가".repeat(51), category: "food" }, 3).valid).toBe(false);
    expect(validatePlaceInput({ name: "테스트", category: "shopping" }, 3).valid).toBe(false);
    expect(validatePlaceInput({ name: "테스트", category: "food", memo: "a".repeat(201) }, 3).valid).toBe(false);
    expect(validatePlaceInput({ name: "테스트", category: "food", estimatedCost: -1 }, 3).valid).toBe(false);
    expect(validatePlaceInput({ name: "테스트", category: "food", estimatedCost: 100_000_001 }, 3).valid).toBe(false);
    expect(validatePlaceInput({ name: "테스트", category: "food", estimatedCost: 12.5 }, 3).valid).toBe(false);
    expect(validatePlaceInput({ name: "테스트", category: "food", preferredDay: 0 }, 3).valid).toBe(false);
    expect(validatePlaceInput({ name: "테스트", category: "food", preferredDay: 4 }, 3).valid).toBe(false);
    expect(validatePlaceInput({ name: "테스트", category: "food", preferredDay: "" }, 3).data?.preferredDay).toBeNull();
    expect(validatePlaceInput({ name: "테스트", category: "food", estimatedCost: "" }, 3).data?.estimatedCost).toBe(0);
  });

  it("초대 코드는 혼동 문자(O,0,I,1)를 제외한 6자리만 허용하며 소문자는 대문자로 정규화한다", () => {
    const generated = generateInviteCode();
    expect(generated).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(validateInviteCode(" k7m3p9 ").data).toBe("K7M3P9");
    for (const invalid of ["O0I1AB", "o0i1ab", "ABC12", "ABCDEFG", "AB-123", ""]) {
      expect(validateInviteCode(invalid).valid).toBe(false);
    }
  });

  it("닉네임 1~20자·선택 미입력·제어문자 정제를 검증한다", () => {
    expect(validateNickname("가", { required: true }).valid).toBe(true);
    expect(validateNickname("가".repeat(20), { required: true }).valid).toBe(true);
    expect(validateNickname("가".repeat(21), { required: true }).valid).toBe(false);
    expect(validateNickname("\u3164\u200B", { required: true }).valid).toBe(false);
    expect(validateNickname(" \u200B ", { required: false })).toEqual({ valid: true, data: "" });
    expect(validateNickname(null)).toEqual({ valid: true, data: "" });
    expect(validateNickname("  민수\t여행  ").data).toBe("민수여행");
  });

  it("Open Redirect 차단: 외부 URL, 상대경로, javascript:, 역슬래시, 선행 ZWSP·제어문자를 모두 차단한다", () => {
    expect(sanitizeInternalNextPath("/trips/123?tab=all#sec")).toBe("/trips/123?tab=all#sec");
    for (const bad of [
      null,
      undefined,
      "",
      "trips/123",
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "\\/evil.example",
      "/foo\\bar",
      "/\t/evil.example",
      "/\n/evil.example",
      " \u200B//evil.example",
      "javascript:alert(1)",
    ]) {
      expect(sanitizeInternalNextPath(bad)).toBe("/");
    }
  });

  it("UUID 형식 검증이 대소문자·공백 허용 및 비정상 형식을 정확히 거른다", () => {
    expect(isUuid("550E8400-E29B-41D4-A716-446655440000")).toBe(true);
    expect(isUuid(" 550e8400-e29b-41d4-a716-446655440000 ")).toBe(true);
    for (const bad of ["", "not-a-uuid", "550e8400e29b41d4a716446655440000", "550e8400-e29b-41d4-a716-446655440000/../"]) {
      expect(isUuid(bad)).toBe(false);
    }
  });
});
