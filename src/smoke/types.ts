// 영상 연기 탐지 도메인 타입 정의.
// 실제 추론 파이프라인(N=3 연속 프레임 확정, 구간별 면적/성장속도/종료사유) 스키마와 1:1로 맞춘다.

export interface DetectionBox {
  /** 좌상단 X (0~1 정규화) */
  x: number;
  /** 좌상단 Y (0~1 정규화) */
  y: number;
  /** 너비 (0~1 정규화) */
  w: number;
  /** 높이 (0~1 정규화) */
  h: number;
  /** 탐지 신뢰도 (0~1, 내부 필터용) */
  conf: number;
  label: "smoke";
}

export interface DetectionFrame {
  /** 영상 내 시각(초) */
  t: number;
  boxes: DetectionBox[];
}

export interface SmokeModelInfo {
  name: string;
  version: string;
  input_size: number;
  infer_fps: number;
}

export interface VideoDetection {
  video_id: string;
  title: string;
  source: string;
  license?: string;
  /** 실제 영상 URL이 연결되면 <video>로 재생, 없으면 탐지 결과 재생 모드(노이즈 캔버스)로 동작 */
  video_url?: string;
  duration: number;
  fps: number;
  width: number;
  height: number;
  model: SmokeModelInfo;
  frames: DetectionFrame[];
}

export interface Camera {
  camera_id: string;
  name: string;
  /** 관제 벽 초기 재생 오프셋(초): 카메라마다 동시에 같은 장면이 되지 않게 분산 */
  initial_offset_sec: number;
  /** 캔버스 배경의 굴뚝 실루엣 시드(카메라마다 살짝 다른 산업 현장 구도) */
  scene_variant: number;
  video: VideoDetection;
}

/** 연기 종료 사유: 사라짐(off) 또는 영상 끝(video_end) */
export type SmokeEndedBy = "off" | "video_end";

/**
 * N=3 연속 프레임 확인으로 확정된 단일 연기 에피소드(구간) 지표.
 * 백엔드 연기 감지 파이프라인의 필드 구조를 그대로 반영한다.
 */
export interface SmokeEpisode {
  id: string;
  /** 실제 연기 시작 시각(초) — 확정보다 ~1초 앞섬(N=3 때문) */
  start: number;
  /** "연기 감지 확정" 시각(초) — 경보가 울리는 순간 */
  confirmed_at: number;
  /** 확정 순간 감지된 연기 덩어리(바운딩 박스) 개수 */
  confirmed_blobs: number;
  /** 확정 순간 연기 면적(화면의 %) */
  confirmed_area: number;
  /** "연기 종료" 시각(초) */
  end: number;
  /** 종료 사유: 사라짐("off") | 영상 끝("video_end") */
  ended_by: SmokeEndedBy;
  /** 지속 시간(초) */
  duration: number;
  /** 최대 면적(화면의 %) */
  max_area: number;
  /** 최대 면적 도달 시각(초) */
  peak_time: number;
  /** 평균 면적(화면의 %) */
  mean_area: number;
  /** 면적×시간 (%·초) — 총 배출량의 대략적 지표 */
  area_integral: number;
  /** 시작부터 최고점까지 커지는 속도 (%/초) */
  growth_rate: number;
}

export type SmokeTimelineEventKind = "start" | "confirmed" | "peak" | "end";

/**
 * 이벤트 로그 항목:
 * - start:     00:06.0  연기 시작 (확정 대기)
 * - confirmed: 00:07.0  ⚠ 연기 감지 확정 — 연기 덩어리 4개, 면적 1.7%
 * - peak:      00:12.0  최대 면적 9.63%
 * - end:       00:14.0  연기 종료 — 지속 8.0초, 평균 4.2%, 사라짐
 */
export interface SmokeTimelineEvent {
  id: string;
  episodeId: string;
  cameraId: string;
  cameraName: string;
  /** 영상 내 시각(초) */
  t: number;
  kind: SmokeTimelineEventKind;
  /** 확정 시 연기 덩어리 수 */
  blobCount?: number;
  /** 확정 시 또는 최대 면적(%) */
  areaPct?: number;
  /** 종료 시 지속 시간(초) */
  durationSec?: number;
  /** 종료 시 평균 면적(%) */
  meanAreaPct?: number;
  /** 종료 사유 */
  endedBy?: SmokeEndedBy;
}

export interface VideoSummary {
  durationSec: number;
  episodeCount: number;
  totalSmokeSec: number;
  maxAreaPct: number;
  totalAreaIntegral: number;
}

export type FrameSmokeStatus = "confirmed" | "pending" | "clear";
