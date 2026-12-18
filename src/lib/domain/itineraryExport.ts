import { PLACE_CATEGORY_LABELS, type Place } from "@/types/database";

/**
 * 확정된 여행 일정을 메신저(카카오톡 등)에 바로 붙여넣을 수 있는 텍스트로 포맷한다 (FR-10 AC2).
 * 포함 정보: 일차별 순서 · 장소명 · 카테고리 · 예상비용 · 메모
 */
export function formatConfirmedItineraryText(input: {
  tripTitle: string;
  destination: string;
  startDate: string;
  endDate: string;
  places: readonly Place[];
}): string {
  const confirmed = input.places
    .filter((p) => p.status === "confirmed" && p.confirmed_day !== null)
    .sort((a, b) => {
      const dayDiff = (a.confirmed_day ?? 99) - (b.confirmed_day ?? 99);
      if (dayDiff !== 0) return dayDiff;
      const orderDiff = (a.confirmed_order ?? 9999) - (b.confirmed_order ?? 9999);
      if (orderDiff !== 0) return orderDiff;
      const timeDiff = a.created_at.localeCompare(b.created_at);
      return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
    });

  if (confirmed.length === 0) {
    return "";
  }

  const lines: string[] = [
    `[${input.tripTitle}] ${input.destination} 확정 일정 (${input.startDate} ~ ${input.endDate})`,
    "",
  ];

  const byDay = new Map<number, Place[]>();
  for (const place of confirmed) {
    const day = place.confirmed_day ?? 1;
    const list = byDay.get(day) ?? [];
    list.push(place);
    byDay.set(day, list);
  }

  let totalCost = 0;
  const sortedDays = [...byDay.keys()].sort((a, b) => a - b);
  for (const day of sortedDays) {
    lines.push(`▶ ${day}일차`);
    const dayPlaces = byDay.get(day) ?? [];
    dayPlaces.forEach((place, index) => {
      totalCost += place.estimated_cost;
      const categoryLabel = PLACE_CATEGORY_LABELS[place.category];
      const costPart =
        place.estimated_cost > 0
          ? ` / 약 ${place.estimated_cost.toLocaleString("ko-KR")}원`
          : "";
      const memoPart = place.memo ? ` - ${place.memo}` : "";
      lines.push(`  ${index + 1}. ${place.name} [${categoryLabel}]${costPart}${memoPart}`);
    });
    lines.push("");
  }

  if (totalCost > 0) {
    lines.push(`총 예상 비용: 약 ${totalCost.toLocaleString("ko-KR")}원`);
  }

  return lines.join("\n").trim();
}
