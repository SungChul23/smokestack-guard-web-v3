// 실시간 연기 라이브 다중 카메라 API.
// 기존 src/api.ts(apiGet·apiPost·API_BASE)와 로그인 토큰 전달 패턴을 따른다.
// 미리보기 모드(isPreviewMode())에서는 서버를 부르지 않고 fakeLive.ts 값을 돌려준다.
import { apiGet, apiPost } from "../api";
import { isPreviewMode } from "../preview/mode";
import {
  getFakeCameras,
  getFakeLiveEvents,
  getFakeLiveSeries,
  getFakeLiveStatus,
  getFakePlaybackToken,
} from "./fakeLive";
import type {
  LiveCamera,
  LiveCamerasResponse,
  LiveEvent,
  LiveEventsResponse,
  LiveSeriesPoint,
  LiveSeriesResponse,
  LiveStatus,
  PlaybackToken,
  ViewerSignalResponse,
} from "./types";

let smokeLiveToken: string | undefined;

/** 대시보드 로그인 토큰을 실시간 라이브 API에 연결한다. */
export function setSmokeLiveToken(token: string | undefined): void {
  smokeLiveToken = token;
}

function requireToken(): string {
  if (!smokeLiveToken) throw new Error("로그인 정보가 없다");
  return smokeLiveToken;
}

/** 카메라 목록 조회 — 화면 표시 순서는 서버가 돌려준 배열 순서를 따른다. */
export async function fetchLiveCameras(): Promise<LiveCamera[]> {
  if (isPreviewMode()) return getFakeCameras();
  const res = await apiGet<LiveCamerasResponse>(requireToken(), "/api/smoke-live/cameras");
  return Array.isArray(res?.cameras) ? res.cameras : [];
}

/** 카메라별 현재 상태 조회 (일시 중지·미가동 시 { camera, paused: true }만 올 수 있다) */
export async function fetchLiveStatus(camera: string): Promise<LiveStatus> {
  if (isPreviewMode()) return getFakeLiveStatus(camera);
  return apiGet<LiveStatus>(
    requireToken(),
    `/api/smoke-live/status?camera=${encodeURIComponent(camera)}`,
  );
}

/** 카메라별 최근 경보 조회 (서버 응답 { camera, events }에서 events 배열을 꺼낸다) */
export async function fetchLiveEvents(camera: string, limit = 20): Promise<LiveEvent[]> {
  if (isPreviewMode()) return getFakeLiveEvents(camera, limit);
  const res = await apiGet<LiveEventsResponse>(
    requireToken(),
    `/api/smoke-live/events?camera=${encodeURIComponent(camera)}&limit=${encodeURIComponent(String(limit))}`,
  );
  return Array.isArray(res?.events) ? res.events : [];
}

/** 선택한 카메라의 최근 N분 면적 시계열 조회 (서버 응답 { camera, run_id, lines }에서 lines 배열을 꺼낸다) */
export async function fetchLiveSeries(camera: string, minutes = 5): Promise<LiveSeriesPoint[]> {
  if (isPreviewMode()) return getFakeLiveSeries(camera, minutes);
  const res = await apiGet<LiveSeriesResponse>(
    requireToken(),
    `/api/smoke-live/series?camera=${encodeURIComponent(camera)}&minutes=${encodeURIComponent(String(minutes))}`,
  );
  return Array.isArray(res?.lines) ? res.lines : [];
}

/** 시청 신호 전송 — 세션 식별자와 카메라 ID만 보낸다(사용자 이름·이메일 전송 금지). */
export async function sendViewerSignal(viewSessionId: string, camera: string): Promise<void> {
  if (isPreviewMode()) return;
  await apiPost<ViewerSignalResponse>(requireToken(), "/api/smoke-live/viewer", {
    view_session_id: viewSessionId,
    camera,
  });
}

/** 카메라별 재생 토큰 조회 (재생 주소·토큰은 콘솔이나 화면에 출력하지 않는다) */
export async function fetchPlaybackToken(camera: string): Promise<PlaybackToken> {
  if (isPreviewMode()) return getFakePlaybackToken(camera);
  return apiGet<PlaybackToken>(
    requireToken(),
    `/api/smoke-live/playback-token?camera=${encodeURIComponent(camera)}`,
  );
}
