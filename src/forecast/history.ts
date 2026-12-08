// 서버 /api/forecasts/latest 응답에는 history_ratio가 포함되지 않으므로
// 이미 화면에 내려와 있는 하루치 시계열(DayData)에서 최근 6칸(최대 3시간) 비율을 채운다.
import { pollutantLimit, pollutantRaw, ratioOf, type DayData } from "../data/model";
import { parseKstIsoMs } from "./forecastLogic";
import type { StackForecast } from "./types";

const MAX_SLOTS = 6;
const MAX_SLOT_GAP_MS = 30 * 60 * 1000;

/**
 * 각 예측 레코드의 history_ratio를 DayData에서 추출해 채운 새 배열을 반환한다.
 * - 매칭 키: `${row.site_id}:${row.stack_no}`
 * - 시점 범위: `row.measured_at` 이하의 최근 최대 6칸 (오래된 것 → 최신)
 * - 상태 문구·빈 칸·기준 없음은 ratioOf가 null로 변환한다.
 * - day가 없거나 굴뚝 키·시점을 찾지 못하면 빈 배열 `[]`을 넣는다.
 */
export function fillHistory(
  rows: readonly StackForecast[],
  day: DayData | null,
): StackForecast[] {
  return rows.map((row) => {
    if (!day || !row.site_id || day.times.length === 0) {
      return { ...row, history_ratio: [] };
    }

    const series = day.stacks[`${row.site_id}:${row.stack_no}`];
    if (!series) {
      return { ...row, history_ratio: [] };
    }

    const measuredMs = parseKstIsoMs(row.measured_at);
    if (measuredMs === null) {
      return { ...row, history_ratio: [] };
    }

    // measured_at 이하인 마지막 슬롯 인덱스를 찾는다 (day.times는 오래된 것부터 오름차순)
    let endIdx = -1;
    for (let i = day.times.length - 1; i >= 0; i--) {
      if (day.times[i] <= measuredMs) {
        endIdx = i;
        break;
      }
    }

    if (endIdx < 0 || measuredMs - day.times[endIdx] > MAX_SLOT_GAP_MS) {
      return { ...row, history_ratio: [] };
    }

    const rawValues = pollutantRaw(series, row.item);
    const limit = pollutantLimit(series, row.item);
    const startIdx = Math.max(0, endIdx - (MAX_SLOTS - 1));
    const history: (number | null)[] = [];
    for (let i = startIdx; i <= endIdx; i++) {
      const r = ratioOf(rawValues[i] ?? null, limit);
      history.push(r === null ? null : Math.round(r * 10) / 10);
    }

    return {
      ...row,
      history_ratio: history,
    };
  });
}
