// 실시간 연기 라이브 모니터(다중 카메라 3대 + 통합 경보 로그) 공통 데이터 타입.

export interface LiveCamera {
  id: string;
  name: string;
}

export interface LiveCamerasResponse {
  cameras: LiveCamera[];
}

export interface LiveStatus {
  camera?: string;
  run_id?: string;
  at?: string;              // UTC ISO, 분석 PC의 마지막 신호
  last_frame_at?: string;
  lag_seconds?: number;
  area?: number;            // 화면 대비 % (0~100)
  active?: boolean;         // 지금 경보 중
  event_id?: string | null;
  broadcasting?: boolean;   // 영상 송출 중
  viewers?: number;         // 지금 보는 탭 수, #139. 옛 서버는 없음
  model_name?: string;
  paused: boolean;          // 서버가 계산(마지막 신호 30초 초과 또는 미가동)
}

export type LiveEventState = "confirmed" | "ended";
export type LiveEndedBy = "off" | "gap" | "stopped";

export interface LiveEvent {
  event_id: string;
  state: LiveEventState;   // confirmed = 진행 중, ended = 끝남
  start_at: string;
  confirmed_at: string;
  area_at_confirm: number;
  snapshot_url: string | null;   // 서버가 준 사진 주소
  end_at?: string;
  duration_s?: number;
  max_area?: number;
  mean_area?: number;
  peak_at?: string;
  ended_by?: LiveEndedBy;
}

export interface LiveEventsResponse {
  camera: string;
  events: LiveEvent[];
}

export interface LiveSeriesPoint {
  at: string;
  area: number;
  active: boolean;
  event_id: string | null;
}

export interface LiveSeriesResponse {
  camera: string;
  run_id?: string | null;
  lines: LiveSeriesPoint[];
}

export interface ViewerSignalResponse {
  view_session_id: string;
  at: string;
}

export interface PlaybackToken {
  camera?: string;
  url: string;          // 재생 주소(토큰 포함)
  expires_at: string;
}

export interface UnifiedLiveEvent extends LiveEvent {
  cameraId: string;
  cameraName: string;
  cameraIndex: number;
}

export type LiveDisplayState = "paused" | "preparing" | "live" | "error";
