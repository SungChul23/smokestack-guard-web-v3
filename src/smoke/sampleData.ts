// 가상 CCTV 샘플 3대 생성기 (실제 영상·연기 탐지 모델 연결 전 목업 시연용).
// 2 FPS(0.5초 간격) 기준으로 N=3 연속 프레임 확정(시작 후 +1.0초), 다중 연기 덩어리(4~5개),
// 사라짐(off) / 영상 끝(video_end) 종료 사유를 모두 재현한다.
import type { Camera, DetectionBox, DetectionFrame, SmokeModelInfo } from "./types";

const MOCK_MODEL: SmokeModelInfo = {
  name: "SmokeDet-v2",
  version: "N=3 확정",
  input_size: 640,
  infer_fps: 2.0,
};

const DATASET_SOURCE = "Project RISE (공개 데이터셋)";
const DATASET_LICENSE = "CC BY-NC 4.0 (연구·데모용)";

/** 결정적 시드 난수 [0, 1) */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** 목표 총 면적(totalAreaPct, %)을 정확히 맞추는 count개의 연기 덩어리 상자를 생성한다 */
function makeSmokeBlobs(
  count: number,
  totalAreaPct: number,
  centerX: number,
  centerY: number,
  rand: () => number,
  confBase = 0.84,
): DetectionBox[] {
  const safeCount = Math.max(1, count);
  const totalFrac = Math.max(0.004, totalAreaPct / 100);
  // 가중치 합이 1이 되도록 분배해 총 면적이 목표값과 정확히 일치하게 만든다
  const rawWeights: number[] = [];
  let weightSum = 0;
  for (let i = 0; i < safeCount; i++) {
    const w = (i === 0 ? 1.55 : 0.75 + rand() * 0.65);
    rawWeights.push(w);
    weightSum += w;
  }

  const boxes: DetectionBox[] = [];
  for (let i = 0; i < safeCount; i++) {
    const areaFrac = totalFrac * (rawWeights[i] / weightSum);
    const aspect = 1.15 + (i % 3) * 0.22;
    const w = clamp(Math.sqrt(areaFrac * aspect), 0.035, 0.45);
    const h = clamp(areaFrac / w, 0.03, 0.42);
    const spreadX = safeCount === 1 ? 0 : ((i - (safeCount - 1) / 2) * 0.065) + (rand() - 0.5) * 0.015;
    const spreadY = safeCount === 1 ? 0 : -Math.abs(i - 0.5) * 0.025 + (rand() - 0.5) * 0.016;
    const x = clamp(centerX + spreadX - w / 2, 0.04, 0.96 - w);
    const y = clamp(centerY + spreadY - h / 2, 0.06, 0.9 - h);
    boxes.push({
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
      w: Number(w.toFixed(4)),
      h: Number(h.toFixed(4)),
      conf: Number(clamp(confBase + (rand() - 0.5) * 0.08, 0.65, 0.98).toFixed(2)),
      label: "smoke",
    });
  }
  return boxes;
}

/**
 * CAM 01 (30초, 2fps): 두 번의 확정 연기 에피소드 (모두 사라짐 off)
 * - 에피소드 1: 00:06.0 시작 → 00:07.0 확정(덩어리 4개, 면적 1.7%) → 00:12.0 최대 9.63% → 00:14.0 종료 (지속 8.0초, 평균 ~4.2%)
 * - 에피소드 2: 00:20.0 시작 → 00:20.5 최대 8.77% → 00:21.0 확정(덩어리 5개, 면적 4.6%) → 00:26.0 종료 (지속 6.0초)
 */
function buildCam01Frames(fps: number, duration: number): DetectionFrame[] {
  const rand = mulberry32(101);
  const total = Math.round(duration * fps);
  // 에피소드 1 (6.0 ~ 13.5, 16프레임, 평균 ~4.20%, 7.0초에 1.70% 4개, 12.0초에 9.63%)
  const ep1Areas: Record<number, { area: number; blobs: number }> = {
    6.0: { area: 1.15, blobs: 2 },
    6.5: { area: 1.42, blobs: 3 },
    7.0: { area: 1.70, blobs: 4 },
    7.5: { area: 2.05, blobs: 4 },
    8.0: { area: 2.48, blobs: 4 },
    8.5: { area: 2.95, blobs: 4 },
    9.0: { area: 3.45, blobs: 4 },
    9.5: { area: 4.10, blobs: 5 },
    10.0: { area: 4.85, blobs: 5 },
    10.5: { area: 5.72, blobs: 5 },
    11.0: { area: 6.90, blobs: 5 },
    11.5: { area: 8.15, blobs: 5 },
    12.0: { area: 9.63, blobs: 6 },
    12.5: { area: 6.65, blobs: 5 },
    13.0: { area: 3.85, blobs: 4 },
    13.5: { area: 2.15, blobs: 3 },
  };
  // 에피소드 2 (20.0 ~ 25.5, 12프레임, 20.5초 최대 8.77%, 21.0초 확정 4.60% 5개)
  const ep2Areas: Record<number, { area: number; blobs: number }> = {
    20.0: { area: 4.15, blobs: 4 },
    20.5: { area: 8.77, blobs: 6 },
    21.0: { area: 4.60, blobs: 5 },
    21.5: { area: 4.35, blobs: 5 },
    22.0: { area: 3.92, blobs: 4 },
    22.5: { area: 3.60, blobs: 4 },
    23.0: { area: 3.25, blobs: 4 },
    23.5: { area: 2.85, blobs: 3 },
    24.0: { area: 2.42, blobs: 3 },
    24.5: { area: 2.10, blobs: 3 },
    25.0: { area: 1.75, blobs: 2 },
    25.5: { area: 1.35, blobs: 2 },
  };

  const frames: DetectionFrame[] = [];
  for (let i = 0; i < total; i++) {
    const t = Number((i / fps).toFixed(1));
    const spec = ep1Areas[t] ?? ep2Areas[t];
    const boxes = spec
      ? makeSmokeBlobs(
          spec.blobs,
          spec.area,
          0.49 + Math.sin(t * 0.5) * 0.025,
          0.35 - (spec.area / 100) * 0.35,
          rand,
          0.86,
        )
      : [];
    frames.push({ t, boxes });
  }
  return frames;
}

/**
 * CAM 02 (30초, 2fps): 지속 확산 연기 — 영상 끝까지 이어져 ended_by = "video_end" (영상 끝) 발생
 * - 00:08.0 시작 → 00:09.0 확정(덩어리 3개, 면적 2.8%) → 00:22.5 최대 12.84% → 00:30.0 영상 끝
 */
function buildCam02Frames(fps: number, duration: number): DetectionFrame[] {
  const rand = mulberry32(202);
  const total = Math.round(duration * fps);
  const frames: DetectionFrame[] = [];
  for (let i = 0; i < total; i++) {
    const t = Number((i / fps).toFixed(1));
    let boxes: DetectionBox[] = [];
    if (t >= 8.0) {
      let area = 2.1;
      let blobs = 3;
      if (t < 9.0) {
        area = t === 8.0 ? 1.85 : 2.32;
        blobs = 3;
      } else if (t === 9.0) {
        area = 2.80;
        blobs = 3;
      } else if (t <= 22.5) {
        const p = (t - 9.0) / 13.5;
        area = 2.80 + 10.04 * Math.pow(p, 1.08);
        blobs = p < 0.4 ? 4 : p < 0.8 ? 5 : 6;
      } else {
        const p = (t - 22.5) / 7.5;
        area = 12.84 - 4.1 * p + Math.sin(t * 0.9) * 0.35;
        blobs = 5;
      }
      boxes = makeSmokeBlobs(
        blobs,
        Number(area.toFixed(2)),
        0.53 + Math.sin(t * 0.45) * 0.022,
        0.33 - (area / 100) * 0.25,
        rand,
        0.88,
      );
    }
    frames.push({ t, boxes });
  }
  return frames;
}

/**
 * CAM 03 (40초, 2fps): 초반 짧은 미확정(2프레임, N<3 무시) + 중반 대형 연기 구간(사라짐 off)
 * - 00:04.0~00:04.5 짧은 2프레임 노이즈 (확정 대기만 거치고 N=3 미달로 경보 미발생)
 * - 00:11.0 시작 → 00:12.0 확정(덩어리 4개, 면적 3.2%) → 00:22.0 최대 14.42% → 00:28.5 종료 (지속 17.5초, 사라짐)
 */
function buildCam03Frames(fps: number, duration: number): DetectionFrame[] {
  const rand = mulberry32(303);
  const total = Math.round(duration * fps);
  const frames: DetectionFrame[] = [];
  for (let i = 0; i < total; i++) {
    const t = Number((i / fps).toFixed(1));
    let boxes: DetectionBox[] = [];
    if (t === 4.0 || t === 4.5) {
      boxes = makeSmokeBlobs(1, 0.95, 0.51, 0.39, rand, 0.68);
    } else if (t >= 11.0 && t <= 28.0) {
      let area = 2.4;
      let blobs = 3;
      if (t === 11.0) {
        area = 2.15;
        blobs = 3;
      } else if (t === 11.5) {
        area = 2.68;
        blobs = 3;
      } else if (t === 12.0) {
        area = 3.20;
        blobs = 4;
      } else if (t <= 22.0) {
        const p = (t - 12.0) / 10.0;
        area = 3.20 + 11.22 * Math.pow(p, 1.12);
        blobs = p < 0.45 ? 4 : p < 0.8 ? 5 : 6;
      } else {
        const p = (t - 22.0) / 6.0;
        area = Math.max(1.85, 14.42 * (1 - p * 0.85));
        blobs = p < 0.5 ? 5 : 3;
      }
      boxes = makeSmokeBlobs(
        blobs,
        Number(area.toFixed(2)),
        0.47 + Math.cos(t * 0.4) * 0.024,
        0.34 - (area / 100) * 0.28,
        rand,
        0.87,
      );
    }
    frames.push({ t, boxes });
  }
  return frames;
}

const FPS = 2;

/** 관제 대상 CCTV 3대 (CAM 01 ~ CAM 03) */
export const SAMPLE_CAMERAS: ReadonlyArray<Camera> = [
  {
    camera_id: "CAM 01",
    name: "산업단지 A동 굴뚝",
    initial_offset_sec: 7.0,
    scene_variant: 0,
    video: {
      video_id: "rise-cam-01",
      title: "산업단지 A동 1호 굴뚝 · 간헐 연기 2회",
      source: DATASET_SOURCE,
      license: DATASET_LICENSE,
      duration: 30,
      fps: FPS,
      width: 1280,
      height: 720,
      model: MOCK_MODEL,
      frames: buildCam01Frames(FPS, 30),
    },
  },
  {
    camera_id: "CAM 02",
    name: "화학단지 소각로",
    initial_offset_sec: 12.0,
    scene_variant: 1,
    video: {
      video_id: "rise-cam-02",
      title: "화학단지 소각로 굴뚝 · 지속 확산 연기",
      source: DATASET_SOURCE,
      license: DATASET_LICENSE,
      duration: 30,
      fps: FPS,
      width: 1280,
      height: 720,
      model: MOCK_MODEL,
      frames: buildCam02Frames(FPS, 30),
    },
  },
  {
    camera_id: "CAM 03",
    name: "제철소 소결로",
    initial_offset_sec: 16.0,
    scene_variant: 2,
    video: {
      video_id: "rise-cam-03",
      title: "제철소 소결로 굴뚝 · 대형 연기 확산",
      source: DATASET_SOURCE,
      license: DATASET_LICENSE,
      duration: 40,
      fps: FPS,
      width: 1280,
      height: 720,
      model: MOCK_MODEL,
      frames: buildCam03Frames(FPS, 40),
    },
  },
];
