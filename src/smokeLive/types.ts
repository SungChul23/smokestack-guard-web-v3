// 실시간 연기 라이브 모니터(spec 105) 공통 데이터 타입.

export interface LiveStatus {
  run_id: string;
  at: string;              // UTC ISO, 분석 PC의 마지막 신호
  last_frame_at: string;
  lag_seconds: number;
  area: number;            // 화면 대비 % (0~100)
  active: boolean;         // 지금 경보 중
  event_id: string | null;
  broadcasting: boolean;   // 영상 송출 중
  model_name: string;
  paused: boolean;         // 서버가 계산(마지막 신호 30초 초과)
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

export interface LiveSeriesPoint {
  at: string;
  area: number;
  active: boolean;
  event_id: string | null;
}

export interface PlaybackToken {
  url: string;          // 재생 주소(토큰 포함)
  expires_at: string;
}

export type LiveDisplayState = "paused" | "preparing" | "live" | "error";
