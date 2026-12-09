// 화면이 "지금"으로 쓸 칸 고르기 (12-09).
// 공단 공개 API가 일부 굴뚝만 내려주는 때가 있다(12-08 22:30~12-09 아침: 3,460곳 중 182곳만).
// 맨 마지막 칸만 보고 세면 나머지가 모두 빈칸이라 단계별 사업장 수가 전부 0으로 보였다.
// 마지막 칸이 그날 가장 많이 찬 칸의 절반에도 못 미치면, 충분히 찬 마지막 칸을 기준으로 쓴다.
import { parseNumber, type DayData } from "../data/model";

export const PARTIAL_SLOT_RATIO = 0.5;

export interface LatestSlotInfo {
  /** 화면이 기준으로 쓸 칸 */
  slot: number;
  /** 맨 마지막 칸 */
  last: number;
  /** 마지막 칸이 일부만 찼으면 그 칸의 굴뚝 수와 평소(그날 최대) 굴뚝 수 */
  partial: { count: number; full: number } | null;
}

/**
 * 칸마다 NOx·SOx 중 하나라도 숫자 값이 있는 굴뚝 수.
 * 상태 문구는 세지 않는다(12-09: 공단이 값 칸에 '미수신' 글자만 채워 183곳을 보냈고, 숫자는 2곳뿐이었다).
 */
export function slotCoverage(day: DayData): number[] {
  const cov = new Array<number>(day.times.length).fill(0);
  for (const s of Object.values(day.stacks)) {
    for (let i = 0; i < day.times.length; i++) {
      if (parseNumber(s.nox[i] ?? null) !== null || parseNumber(s.sox[i] ?? null) !== null) cov[i] += 1;
    }
  }
  return cov;
}

export function effectiveLatestSlot(day: DayData, ratio = PARTIAL_SLOT_RATIO): LatestSlotInfo {
  const last = day.times.length - 1;
  if (last < 0) return { slot: 0, last: 0, partial: null };
  const cov = slotCoverage(day);
  const full = Math.max(...cov);
  const enough = (i: number) => cov[i] >= full * ratio;
  if (full === 0 || enough(last)) return { slot: last, last, partial: null };
  let slot = last;
  while (slot > 0 && !enough(slot)) slot -= 1;
  return { slot, last, partial: { count: cov[last], full } };
}
