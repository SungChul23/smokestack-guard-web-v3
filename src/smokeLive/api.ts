// 실시간 연기 라이브 API(spec 105).
// 기존 src/api.ts(apiGet·apiPost·API_BASE)와 로그인 토큰 전달 패턴을 따른다.
// 미리보기 모드(isPreviewMode())에서는 서버를 부르지 않고 fakeLive.ts 값을 돌려준다.
import { apiGet, apiPost } from "../api";
import { isPreviewMode } from "../preview/mode";
import {
  getFakeLiveEvents,
  getFakeLiveSeries,
  getFakeLiveStatus,
  getFakePlaybackToken,
} from "./fakeLive";
import type { LiveEvent, LiveSeriesPoint, LiveStatus, PlaybackToken } from "./types";

let smokeLiveToken: string | undefined;

/** 대시보드 로그인 토큰을 실시간 라이브 API에 연결한다. */
export function setSmokeLiveToken(token: string | undefined): void {
  smokeLiveToken = token;
}

function requireToken(): string {
  if (!smokeLiveToken) throw new Error("로그인 정보가 없다");
  return smokeLiveToken;
}

export async function fetchLiveStatus(): Promise<LiveStatus> {
  if (isPreviewMode()) return getFakeLiveStatus();
  return apiGet<LiveStatus>(requireToken(), "/api/smoke-live/status");
}

export async function fetchLiveEvents(limit = 20): Promise<LiveEvent[]> {
  if (isPreviewMode()) return getFakeLiveEvents(limit);
  return apiGet<LiveEvent[]>(requireToken(), `/api/smoke-live/events?limit=${encodeURIComponent(String(limit))}`);
}

export async function fetchLiveSeries(minutes = 5): Promise<LiveSeriesPoint[]> {
  if (isPreviewMode()) return getFakeLiveSeries(minutes);
  return apiGet<LiveSeriesPoint[]>(
    requireToken(),
    `/api/smoke-live/series?minutes=${encodeURIComponent(String(minutes))}`,
  );
}

export async function sendViewerSignal(viewSessionId: string): Promise<void> {
  if (isPreviewMode()) return;
  await apiPost<unknown>(requireToken(), "/api/smoke-live/viewer", {
    view_session_id: viewSessionId,
  });
}

export async function fetchPlaybackToken(): Promise<PlaybackToken> {
  if (isPreviewMode()) return getFakePlaybackToken();
  return apiGet<PlaybackToken>(requireToken(), "/api/smoke-live/playback-token");
}
