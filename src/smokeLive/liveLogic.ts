// 실시간 연기 라이브 모니터 순수 로직:
// 표시 상태 판단, KST 시각 포맷, 지속 시간 포맷, 통합 경보 병합·정렬,
// 스냅샷 URL 고정(event_id 단위), API 오류 분류.
import { ApiError } from "../api";
import type {
  LiveCamera,
  LiveDisplayState,
  LiveEndedBy,
  LiveEvent,
  LiveStatus,
  UnifiedLiveEvent,
} from "./types";

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * 상태 API 응답과 오류 여부로 화면 표시 상태를 정한다.
 * - error === true → "error" (연결 실패)
 * - status.paused === true → "paused" (제공자 방송 대기 중)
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
      return "제공자 방송 대기 중";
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

/** UTC ISO 문자열을 한국 시간(KST, UTC+9) HH:MM으로 바꾼다. */
export function formatKstHm(iso: string | undefined | null): string {
  if (!iso) return "--:--";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "--:--";
  const d = new Date(ms + KST_OFFSET_MS);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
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

function eventSortTimestampMs(ev: LiveEvent): number {
  const raw = ev.state === "ended" && ev.end_at ? ev.end_at : ev.confirmed_at;
  const primary = Date.parse(raw);
  if (Number.isFinite(primary)) return primary;
  const fallback = Date.parse(ev.confirmed_at);
  return Number.isFinite(fallback) ? fallback : 0;
}

/** 경보 목록 정렬: 진행 중(confirmed) 먼저, 그다음 확정/종료 시각 최신순 */
export function sortLiveEvents<T extends LiveEvent>(events: readonly T[]): T[] {
  return [...events].sort((a, b) => {
    const aOngoing = a.state === "confirmed" ? 0 : 1;
    const bOngoing = b.state === "confirmed" ? 0 : 1;
    if (aOngoing !== bOngoing) return aOngoing - bOngoing;

    const aVal = eventSortTimestampMs(a);
    const bVal = eventSortTimestampMs(b);
    if (bVal !== aVal) return bVal - aVal;

    return b.event_id.localeCompare(a.event_id);
  });
}

/** 여러 카메라의 경보를 하나로 합쳐 진행 중 우선 · 최신순으로 정렬하고 최대 maxCount건만 남긴다. */
export function mergeUnifiedEvents(
  eventsByCamera: Readonly<Record<string, readonly LiveEvent[]>>,
  cameras: readonly LiveCamera[],
  maxCount = 30,
): UnifiedLiveEvent[] {
  const merged: UnifiedLiveEvent[] = [];
  cameras.forEach((cam, idx) => {
    const list = eventsByCamera[cam.id];
    if (!list || list.length === 0) return;
    for (const ev of list) {
      merged.push({
        ...ev,
        cameraId: cam.id,
        cameraName: cam.name,
        cameraIndex: idx,
      });
    }
  });
  return sortLiveEvents(merged).slice(0, Math.max(0, maxCount));
}

/**
 * 스냅샷 URL 고정 맵 동기화:
 * 같은 event_id는 처음 받은 snapshot_url을 유지해 5초 폴링마다 썸네일이 깜박이며 재요청되지 않게 한다.
 * 목록에서 사라진 오래된 event_id는 정리한다.
 */
export function syncPinnedSnapshotUrls(
  prevPinned: Readonly<Record<string, string>>,
  events: readonly LiveEvent[],
): Record<string, string> {
  const next: Record<string, string> = {};
  let changed = false;

  const activeIds = new Set<string>();
  for (const ev of events) {
    activeIds.add(ev.event_id);
    const existing = prevPinned[ev.event_id];
    if (existing) {
      next[ev.event_id] = existing;
    } else if (ev.snapshot_url) {
      next[ev.event_id] = ev.snapshot_url;
      changed = true;
    }
  }

  if (!changed) {
    const prevKeys = Object.keys(prevPinned);
    if (prevKeys.length !== Object.keys(next).length) {
      changed = true;
    } else {
      for (const k of prevKeys) {
        if (!activeIds.has(k)) {
          changed = true;
          break;
        }
      }
    }
  }

  return changed ? next : (prevPinned as Record<string, string>);
}

/**
 * 이미지 로드 실패(예: 10분 서명 URL 만료) 시에만 최신 폴링의 snapshot_url로 교체한다.
 */
export function replacePinnedSnapshotUrl(
  prevPinned: Readonly<Record<string, string>>,
  eventId: string,
  latestUrl: string | null | undefined,
): Record<string, string> {
  if (!latestUrl) return prevPinned as Record<string, string>;
  if (prevPinned[eventId] === latestUrl) return prevPinned as Record<string, string>;
  return {
    ...prevPinned,
    [eventId]: latestUrl,
  };
}

/** 화면 대비 연기 면적(%) 포맷 */
export function formatAreaPercent(area: number | undefined | null, digits = 1): string {
  if (area === undefined || area === null || !Number.isFinite(area)) return "0.0%";
  const clamped = Math.max(0, Math.min(100, area));
  return `${clamped.toFixed(digits)}%`;
}

/** 503 not_configured 오류 판별 ("시연 준비 중" 표시용) */
export function isNotConfiguredError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 503 || err.code === "not_configured");
}

/** 404 unknown_camera 오류 판별 */
export function isUnknownCameraError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 404 || err.code === "unknown_camera");
}

/** 여러 카메라 상태 중 표시할 모델명을 하나 고른다. */
export function pickModelName(
  statuses: Readonly<Record<string, LiveStatus | undefined>>,
  cameras: readonly LiveCamera[],
): string | null {
  for (const cam of cameras) {
    const name = statuses[cam.id]?.model_name?.trim();
    if (name) return name;
  }
  return null;
}
