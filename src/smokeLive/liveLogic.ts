// 실시간 연기 라이브 모니터 순수 로직:
// 표시 상태 판단, KST 시각 포맷, 지속 시간 포맷, 경보 정렬, 종료 사유 한글 변환.
import type { LiveDisplayState, LiveEndedBy, LiveEvent, LiveStatus } from "./types";

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * 상태 API 응답과 오류 여부로 화면 표시 상태를 정한다.
 * - error === true → "error" (연결 실패)
 * - status.paused === true → "paused" (분석 일시 중지)
 * - paused 아님 + broadcasting === false (또는 아직 첫 응답 전) → "preparing" (영상 준비 중)
 * - paused 아님 + broadcasting === true → "live" (실시간)
 */
export function resolveLiveState(status: LiveStatus | null, error: boolean): LiveDisplayState {
  if (error) return "error";
  if (!status) return "preparing";
  if (status.paused) return "paused";
  if (!status.broadcasting) return "preparing";
  return "live";
}

export function statusBadgeLabel(state: LiveDisplayState): string {
  switch (state) {
    case "live":
      return "● 실시간 분석 중";
    case "preparing":
      return "영상 준비 중";
    case "paused":
      return "분석 일시 중지";
    case "error":
      return "연결 실패";
  }
}

/** UTC ISO 문자열을 한국 시간(KST, UTC+9) HH:MM:SS로 바꾼다. */
export function formatKstTime(iso: string | undefined | null): string {
  if (!iso) return "--:--:--";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "--:--:--";
  const d = new Date(ms + KST_OFFSET_MS);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

/** 지속 시간(초)을 한글로 표기한다. 예: 9.0초, 1분 12초 */
export function formatDuration(seconds: number | undefined | null): string {
  if (seconds === undefined || seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return "—";
  }
  if (seconds < 60) {
    return `${seconds.toFixed(1)}초`;
  }
  const totalSec = Math.round(seconds);
  const mins = Math.floor(totalSec / 60);
  const rem = totalSec % 60;
  return `${mins}분 ${rem}초`;
}

/** 종료 사유 코드를 한글로 바꾼다. */
export function formatEndedBy(reason: LiveEndedBy | undefined): string {
  switch (reason) {
    case "off":
      return "정상 종료";
    case "gap":
      return "분석 끊김";
    case "stopped":
      return "분석 중지";
    default:
      return "—";
  }
}

/** 경보 목록 정렬: 진행 중(confirmed) 먼저, 그다음 확정 시각 최신순 */
export function sortLiveEvents(events: readonly LiveEvent[]): LiveEvent[] {
  return [...events].sort((a, b) => {
    const aOngoing = a.state === "confirmed" ? 0 : 1;
    const bOngoing = b.state === "confirmed" ? 0 : 1;
    if (aOngoing !== bOngoing) return aOngoing - bOngoing;

    const aMs = Date.parse(a.confirmed_at);
    const bMs = Date.parse(b.confirmed_at);
    const aVal = Number.isFinite(aMs) ? aMs : 0;
    const bVal = Number.isFinite(bMs) ? bMs : 0;
    if (bVal !== aVal) return bVal - aVal;

    return b.event_id.localeCompare(a.event_id);
  });
}

/** 화면 대비 연기 면적(%) 포맷 */
export function formatAreaPercent(area: number | undefined | null, digits = 1): string {
  if (area === undefined || area === null || !Number.isFinite(area)) return "0.0%";
  const clamped = Math.max(0, Math.min(100, area));
  return `${clamped.toFixed(digits)}%`;
}
