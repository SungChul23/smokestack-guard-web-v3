// 에이전트 창 UI 순수 도우미 함수(기다리는 문구·상대 시각·시각 표시·글자 수 안내).
// DOM·타이머·스토어에 의존하지 않아 단위 시험으로 그대로 검증한다.

export const COMPOSER_MIN_HEIGHT = 48;
export const COMPOSER_MAX_HEIGHT_MIN = 160;
export const COMPOSER_MAX_HEIGHT_MAX = 320;
export const COMPOSER_WINDOW_RATIO = 0.4;
/** 창 높이를 재기 전 기본 상한(약 600px 창의 40%) */
export const COMPOSER_MAX_HEIGHT = 240;
export const CHAR_COUNTER_THRESHOLD = 450;
export const CHAR_COUNTER_LIMIT = 500;

/** 에이전트 창 높이의 약 40%(최소 160px, 최대 320px)를 입력창 최대 높이로 계산한다 */
export function composerMaxHeightFor(panelHeight: number): number {
  if (!Number.isFinite(panelHeight) || panelHeight <= 0) return COMPOSER_MAX_HEIGHT;
  return Math.round(
    Math.max(
      COMPOSER_MAX_HEIGHT_MIN,
      Math.min(COMPOSER_MAX_HEIGHT_MAX, panelHeight * COMPOSER_WINDOW_RATIO),
    ),
  );
}

/** 답을 기다린 시간(초)에 따라 안내 문장을 바꾼다 */
export function waitingCopy(elapsedSec: number): string {
  if (elapsedSec >= 30) return "조금 더 걸리고 있어요";
  if (elapsedSec >= 10) return "자료를 조회하고 있어요";
  return "답을 찾고 있어요";
}

/** ISO 시각 문자열을 한국어 상대 시각("방금", "5분 전", "3시간 전", "어제", "4일 전")으로 바꾼다 */
export function formatRelativeTime(iso: string, nowMs: number = Date.now()): string {
  if (!iso) return "";
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) {
    return iso.length >= 16 ? iso.slice(5, 16).replace("T", " ") : iso;
  }
  const diffMs = nowMs - parsed;
  if (diffMs < 60_000) return "방금";
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 60) return `${diffMin}분 전`;
  const diffHour = Math.floor(diffMs / 3_600_000);
  if (diffHour < 24) return `${diffHour}시간 전`;

  // 달력 날짜 기준 어제인지 확인
  const nowDate = new Date(nowMs);
  const targetDate = new Date(parsed);
  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const startOfTarget = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate()).getTime();
  const calendarDays = Math.round((startOfToday - startOfTarget) / 86_400_000);
  if (calendarDays === 1) return "어제";
  if (calendarDays > 1 && calendarDays < 30) return `${calendarDays}일 전`;

  const mm = String(targetDate.getMonth() + 1).padStart(2, "0");
  const dd = String(targetDate.getDate()).padStart(2, "0");
  return `${mm}-${dd}`;
}

/** 로컬 시각을 24시간제 "HH:MM"으로 맞춘다 */
export function formatClockTime(timestampMs: number): string {
  const d = new Date(timestampMs);
  if (!Number.isFinite(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export interface CharCounterInfo {
  visible: boolean;
  text: string;
  over: boolean;
}

/** 입력 글자 수가 450자를 넘을 때만 "N/500" 카운터를 보여 준다 */
export function charCounterInfo(length: number): CharCounterInfo {
  return {
    visible: length > CHAR_COUNTER_THRESHOLD,
    text: `${length}/${CHAR_COUNTER_LIMIT}`,
    over: length > CHAR_COUNTER_LIMIT,
  };
}
