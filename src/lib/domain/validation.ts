import type { PlaceCategory } from "@/types/database";

const SAFE_INVITE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ALLOWED_CATEGORIES: readonly PlaceCategory[] = [
  "food",
  "sightseeing",
  "cafe",
  "stay",
  "etc",
];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_AND_ZERO_WIDTH_REGEX = /[\x00-\x1F\x7F\u200B-\u200D\uFEFF\u3164]/g;
const DATE_ISO_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export interface ValidationResult<T> {
  valid: boolean;
  data?: T;
  error?: string;
}

/**
 * 제어문자 및 제로폭 공백을 제거하고 앞뒤 공백을 정리한다.
 * DB 함수 private.clean_text와 동일한 규칙을 따른다.
 */
export function cleanText(input: string | null | undefined): string {
  return (input ?? "").replace(CONTROL_AND_ZERO_WIDTH_REGEX, "").trim();
}

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

/**
 * Open Redirect 차단을 위해 동일 오리진 내부 경로(/ 시작, 제어문자·//·/\ 차단)만 허용한다.
 */
export function sanitizeInternalNextPath(nextPath: string | null | undefined): string {
  if (!nextPath) return "/";
  const cleaned = cleanText(nextPath);
  if (
    !cleaned.startsWith("/") ||
    cleaned.startsWith("//") ||
    cleaned.startsWith("/\\") ||
    /[\x00-\x1F\x7F\\]/.test(nextPath)
  ) {
    return "/";
  }
  try {
    const parsed = new URL(cleaned, "http://localhost");
    if (parsed.origin !== "http://localhost") {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

/**
 * 시작일~종료일 당일 포함 총 일수를 계산한다. 유효하지 않으면 null.
 */
export function getTripDayCount(startDate: string, endDate: string): number | null {
  if (!DATE_ISO_REGEX.test(startDate) || !DATE_ISO_REGEX.test(endDate)) {
    return null;
  }
  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);

  // Date.UTC 롤오버 검증(예: 2026-02-30 차단)
  const checkStart = new Date(startUtc);
  const checkEnd = new Date(endUtc);
  if (
    checkStart.getUTCFullYear() !== sy ||
    checkStart.getUTCMonth() !== sm - 1 ||
    checkStart.getUTCDate() !== sd ||
    checkEnd.getUTCFullYear() !== ey ||
    checkEnd.getUTCMonth() !== em - 1 ||
    checkEnd.getUTCDate() !== ed
  ) {
    return null;
  }

  if (endUtc < startUtc) {
    return null;
  }
  return Math.floor((endUtc - startUtc) / 86_400_000) + 1;
}

export function validateNickname(
  nickname: string | null | undefined,
  options?: { required?: boolean }
): ValidationResult<string> {
  const cleaned = cleanText(nickname);
  if (cleaned.length === 0) {
    if (options?.required) {
      return { valid: false, error: "닉네임을 1~20자 이내로 입력해 주세요." };
    }
    return { valid: true, data: "" };
  }
  if (cleaned.length > 20) {
    return { valid: false, error: "닉네임은 최대 20자까지 입력할 수 있습니다." };
  }
  return { valid: true, data: cleaned };
}

export function validateTripInput(input: {
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
}): ValidationResult<{
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  dayCount: number;
}> {
  const title = cleanText(input.title);
  const destination = cleanText(input.destination);

  if (title.length < 1 || title.length > 40) {
    return { valid: false, error: "여행 제목은 1~40자 이내로 입력해 주세요." };
  }
  if (destination.length < 1 || destination.length > 30) {
    return { valid: false, error: "목적지 도시는 1~30자 이내로 입력해 주세요." };
  }

  const dayCount = getTripDayCount(input.startDate, input.endDate);
  if (dayCount === null) {
    return { valid: false, error: "유효한 시작일과 종료일을 입력해 주세요 (종료일 >= 시작일)." };
  }
  if (dayCount < 1 || dayCount > 7) {
    return { valid: false, error: "여행 기간은 당일 포함 1~7일 이내만 설정할 수 있습니다." };
  }

  return {
    valid: true,
    data: {
      title,
      destination,
      startDate: input.startDate,
      endDate: input.endDate,
      dayCount,
    },
  };
}

export function validatePlaceInput(
  input: {
    name: string;
    category: string;
    memo?: string;
    estimatedCost?: number | string;
    preferredDay?: number | string | null;
  },
  dayCount: number
): ValidationResult<{
  name: string;
  category: PlaceCategory;
  memo: string;
  estimatedCost: number;
  preferredDay: number | null;
}> {
  const name = cleanText(input.name);
  const memo = cleanText(input.memo);

  if (name.length < 1 || name.length > 50) {
    return { valid: false, error: "장소명은 1~50자 이내로 입력해 주세요." };
  }
  if (!ALLOWED_CATEGORIES.includes(input.category as PlaceCategory)) {
    return { valid: false, error: "올바른 장소 카테고리를 선택해 주세요." };
  }
  if (memo.length > 200) {
    return { valid: false, error: "메모는 최대 200자까지 입력할 수 있습니다." };
  }

  const rawCost = input.estimatedCost === "" || input.estimatedCost === undefined ? 0 : Number(input.estimatedCost);
  if (!Number.isFinite(rawCost) || !Number.isInteger(rawCost) || rawCost < 0 || rawCost > 100_000_000) {
    return { valid: false, error: "예상 비용은 0원 이상 1억 원 이하 정수로 입력해 주세요." };
  }

  let preferredDay: number | null = null;
  if (input.preferredDay !== null && input.preferredDay !== undefined && input.preferredDay !== "") {
    const parsedDay = Number(input.preferredDay);
    if (!Number.isInteger(parsedDay) || parsedDay < 1 || parsedDay > dayCount) {
      return { valid: false, error: `희망 일차는 1~${dayCount}일차 사이여야 합니다.` };
    }
    preferredDay = parsedDay;
  }

  return {
    valid: true,
    data: {
      name,
      category: input.category as PlaceCategory,
      memo,
      estimatedCost: rawCost,
      preferredDay,
    },
  };
}

export function validateInviteCode(code: string): ValidationResult<string> {
  const normalized = cleanText(code).toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(normalized)) {
    return {
      valid: false,
      error: "초대 코드는 6자리 영문/숫자(혼동 문자 O,0,I,1 제외)여야 합니다.",
    };
  }
  return { valid: true, data: normalized };
}

export function generateInviteCode(): string {
  let code = "";
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const bytes = new Uint8Array(6);
    cryptoObj.getRandomValues(bytes);
    for (let i = 0; i < 6; i++) {
      code += SAFE_INVITE_CHARS[bytes[i] % SAFE_INVITE_CHARS.length];
    }
    return code;
  }

  for (let i = 0; i < 6; i++) {
    code += SAFE_INVITE_CHARS[Math.floor(Math.random() * SAFE_INVITE_CHARS.length)];
  }
  return code;
}
