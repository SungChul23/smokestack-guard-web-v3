// 기록 재생(포폴용) 시계와 모드 판정.
// 수집이 끝난 뒤라 새 측정값이 없다. 2026-12-10(목)~12-16(수) 7일의 실제 기록을,
// 접속한 요일과 시각에 맞춰 되풀이해 보여 준다(금요일 16:30에 들어오면 12-11(금) 16:30 기록).
// 에이전트 서버(services/portfolio-replay/replay_clock.py)도 같은 규칙으로 "지금"을 정한다. 둘을 함께 고친다.

/** VITE_REPLAY=1로 빌드했을 때만 켜진다. 꺼져 있으면 기존 운영·미리보기 동작이 그대로다. */
export function isReplayMode(): boolean {
  return (import.meta.env.VITE_REPLAY ?? "") === "1";
}

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
export const SLOT_MS = 30 * 60 * 1000;
/** 2026-12-10(목) 00:00 KST */
export const REPLAY_START_MS = Date.parse("2026-12-10T00:00:00+09:00");
/** 새 칸은 운영 때처럼 매시 :17, :47에 나타난다(자동 갱신 시각과 같다) */
export const PUBLISH_DELAY_MS = 17 * 60 * 1000;
export const REPLAY_LABEL = "2026년 12월 기록 재생";

/** 실제 시각(ms) → 재생 중인 12월의 같은 요일, 같은 시각(ms) */
export function replayNow(realMs: number = Date.now()): number {
  return REPLAY_START_MS + ((((realMs - REPLAY_START_MS) % WEEK_MS) + WEEK_MS) % WEEK_MS);
}

/** 지금 화면에 보일 가장 최근 측정 칸(ms) */
export function replayLatestSlot(realMs: number = Date.now()): number {
  return Math.floor((replayNow(realMs) - PUBLISH_DELAY_MS) / SLOT_MS) * SLOT_MS;
}

/** 화면의 "지금". 재생 중이면 12월 시각, 아니면 실제 시각 */
export function appNow(): number {
  return isReplayMode() ? replayNow() : Date.now();
}

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];
/** 2026-12-11(금) 16:30 */
export function formatReplaySlot(ms: number): string {
  const k = new Date(ms + 9 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())}(${WEEKDAY[k.getUTCDay()]}) ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
}
