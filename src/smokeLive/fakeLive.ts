// 미리보기 모드용 실시간 연기 라이브 3대 카메라 가짜 데이터 생성기.
// - 카메라 1: 실시간 송출 + 연기 감지 경보 진행 중(live + active)
// - 카메라 2: 영상 준비 중(broadcasting: false)
// - 카메라 3: 분석 일시 중지(paused: true)
// - 경보 목록: 3대 카메라 혼합(스냅샷 SVG 포함 건 + snapshot_url: null 건 모두 포함)
// - 재생 주소는 빈 문자열을 돌려주어 미리보기 안내 화면을 띄운다.
import { formatKstTime } from "./liveLogic";
import type {
  LiveCamera,
  LiveEndedBy,
  LiveEvent,
  LiveSeriesPoint,
  LiveStatus,
  PlaybackToken,
} from "./types";

const PREVIEW_MODEL = "smoke-preview-v2";
const RUN_ID_PREFIX = "preview-run";

const PREVIEW_CAMERAS: readonly LiveCamera[] = [
  { id: "preview-cam-1", name: "Kooksfabriek 1" },
  { id: "preview-cam-2", name: "Kooksfabriek 2" },
  { id: "preview-cam-3", name: "Hoogovens 6&7" },
];

let sessionStartMs: number | null = null;

function ensureStart(nowMs: number): number {
  if (sessionStartMs === null) sessionStartMs = nowMs;
  return sessionStartMs;
}

/** 시험 등에서 미리보기 세션 시작 시각을 초기화한다. */
export function resetFakeLive(startMs?: number): void {
  sessionStartMs = startMs ?? null;
}

export function getFakeCameras(): LiveCamera[] {
  return PREVIEW_CAMERAS.map((c) => ({ ...c }));
}

function cameraProfile(camera: string): { idx: number; name: string } {
  const idx = PREVIEW_CAMERAS.findIndex((c) => c.id === camera);
  if (idx >= 0) return { idx, name: PREVIEW_CAMERAS[idx].name };
  return { idx: 0, name: camera || PREVIEW_CAMERAS[0].name };
}

function sampleForCamera(
  cameraIdx: number,
  ms: number,
  nowMs: number,
): { area: number; active: boolean; eventId: string | null } {
  const sec = ms / 1000;

  if (cameraIdx === 0) {
    // 카메라 1: 최근 25초간 연기 감지 진행 중 + 약 2분 전 과거 경보 1건
    const ageSec = (nowMs - ms) / 1000;
    const base = 1.1 + 0.35 * Math.sin(sec * 0.23) + 0.2 * Math.cos(sec * 0.51);
    if (ageSec >= 0 && ageSec <= 26) {
      const ramp = Math.min(1, (26 - ageSec) / 5);
      const area = Math.min(9.6, base + ramp * (3.6 + 1.4 * Math.sin(sec * 0.45) + 0.6));
      return { area: Number(area.toFixed(1)), active: true, eventId: "preview-cam1-ongoing" };
    }
    if (ageSec >= 135 && ageSec <= 165) {
      const u = (ageSec - 135) / 30;
      const bell = Math.sin(u * Math.PI);
      const area = Math.min(9.4, base + bell * 5.2);
      return { area: Number(area.toFixed(1)), active: true, eventId: "preview-cam1-prev-1" };
    }
    return { area: Number(Math.max(0.2, base).toFixed(1)), active: false, eventId: null };
  }

  if (cameraIdx === 1) {
    // 카메라 2: 준비 중 · 평온한 배경 수치 + 3분 전 짧은 경보
    const ageSec = (nowMs - ms) / 1000;
    const base = 0.75 + 0.28 * Math.sin(sec * 0.19 + 1.1) + 0.16 * Math.cos(sec * 0.42);
    if (ageSec >= 180 && ageSec <= 205) {
      const u = (ageSec - 180) / 25;
      const bell = Math.sin(u * Math.PI);
      const area = Math.min(7.8, base + bell * 3.8);
      return { area: Number(area.toFixed(1)), active: true, eventId: "preview-cam2-prev-1" };
    }
    return { area: Number(Math.max(0.1, base).toFixed(1)), active: false, eventId: null };
  }

  // 카메라 3: 일시 중지 · 마지막 분석 구간 이전의 잔잔한 변동
  const base = 0.45 + 0.18 * Math.sin(sec * 0.17 + 2.3);
  return { area: Number(Math.max(0.1, base).toFixed(1)), active: false, eventId: null };
}

/** 미리보기 경보 카드용 경량 SVG 스냅샷 데이터 URI (외부 URL 미사용) */
function buildPreviewSnapshot(
  cameraName: string,
  timeLabel: string,
  peakPct: number,
  ongoing: boolean,
  accentColor: string,
): string {
  const plumeOpacity = Math.min(0.86, 0.34 + peakPct * 0.048).toFixed(2);
  const badgeColor = ongoing ? "#e11d48" : "#334155";
  const badgeText = ongoing ? "감지 중" : `최대 ${peakPct.toFixed(1)}%`;
  const safeName = cameraName.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">`,
    `<defs>`,
    `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">`,
    `<stop offset="0%" stop-color="#0f172a"/>`,
    `<stop offset="100%" stop-color="#1e293b"/>`,
    `</linearGradient>`,
    `<radialGradient id="plume" cx="55%" cy="35%" r="55%">`,
    `<stop offset="0%" stop-color="#e2e8f0" stop-opacity="${plumeOpacity}"/>`,
    `<stop offset="60%" stop-color="#94a3b8" stop-opacity="0.28"/>`,
    `<stop offset="100%" stop-color="#94a3b8" stop-opacity="0"/>`,
    `</radialGradient>`,
    `</defs>`,
    `<rect width="320" height="180" fill="url(#sky)"/>`,
    `<ellipse cx="176" cy="64" rx="76" ry="38" fill="url(#plume)"/>`,
    `<ellipse cx="215" cy="48" rx="54" ry="26" fill="url(#plume)"/>`,
    `<rect x="116" y="78" width="24" height="102" fill="#0f172a"/>`,
    `<rect x="112" y="74" width="32" height="7" rx="1.5" fill="#334155"/>`,
    `<rect x="116" y="96" width="24" height="5" fill="#dc2626" opacity="0.78"/>`,
    `<rect x="116" y="114" width="24" height="5" fill="#e2e8f0" opacity="0.62"/>`,
    `<rect x="122" y="30" width="128" height="62" rx="4" fill="none" stroke="${ongoing ? "#fb7185" : accentColor}" stroke-width="2" stroke-dasharray="5 3"/>`,
    `<rect x="10" y="10" width="146" height="22" rx="4" fill="rgba(15,23,42,0.84)"/>`,
    `<text x="18" y="25" fill="#f8fafc" font-family="sans-serif" font-size="11" font-weight="700">${safeName}</text>`,
    `<rect x="228" y="10" width="82" height="22" rx="4" fill="${badgeColor}"/>`,
    `<text x="269" y="25" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="11" font-weight="700">${badgeText}</text>`,
    `<rect x="10" y="148" width="76" height="20" rx="4" fill="rgba(15,23,42,0.82)"/>`,
    `<text x="18" y="162" fill="#cbd5e1" font-family="monospace" font-size="11">${timeLabel}</text>`,
    `</svg>`,
  ].join("");
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const ACCENT_HEX = ["#2dd4bf", "#818cf8", "#d4a373"] as const;

const PREVIEW_VIEWER_CYCLE = [3, 4, 2, 5, 6, 4, 3, 1] as const;

export function getFakeLiveStatus(camera: string, nowMs = Date.now()): LiveStatus {
  ensureStart(nowMs);
  const { idx } = cameraProfile(camera);

  if (idx === 0) {
    // 실시간 송출 + 연기 감지 진행 중 (시청 수 1~6 사이에서 가끔 변동)
    const s = sampleForCamera(0, nowMs, nowMs);
    const cycleIdx = Math.abs(Math.floor(nowMs / 12_000)) % PREVIEW_VIEWER_CYCLE.length;
    return {
      camera,
      run_id: `${RUN_ID_PREFIX}-1`,
      at: new Date(nowMs).toISOString(),
      last_frame_at: new Date(nowMs - 350).toISOString(),
      lag_seconds: 0.35,
      area: s.area,
      active: true,
      event_id: "preview-cam1-ongoing",
      broadcasting: true,
      viewers: PREVIEW_VIEWER_CYCLE[cycleIdx],
      model_name: PREVIEW_MODEL,
      paused: false,
    };
  }

  if (idx === 1) {
    // 영상 준비 중 (송출 시작 대기)
    const s = sampleForCamera(1, nowMs, nowMs);
    return {
      camera,
      run_id: `${RUN_ID_PREFIX}-2`,
      at: new Date(nowMs).toISOString(),
      last_frame_at: new Date(nowMs - 500).toISOString(),
      lag_seconds: 0.5,
      area: s.area,
      active: false,
      event_id: null,
      broadcasting: false,
      viewers: 0,
      model_name: PREVIEW_MODEL,
      paused: false,
    };
  }

  // 카메라 3: 분석 일시 중지
  const lastAt = new Date(nowMs - 4 * 60_000 - 18_000).toISOString();
  return {
    camera,
    run_id: `${RUN_ID_PREFIX}-3`,
    at: lastAt,
    last_frame_at: lastAt,
    lag_seconds: 258,
    area: 0.4,
    active: false,
    event_id: null,
    broadcasting: false,
    viewers: 0,
    model_name: PREVIEW_MODEL,
    paused: true,
  };
}

export function getFakeLiveSeries(
  camera: string,
  minutes = 5,
  nowMs = Date.now(),
): LiveSeriesPoint[] {
  ensureStart(nowMs);
  const { idx } = cameraProfile(camera);
  const stepMs = 2000;
  const totalMs = Math.max(1, minutes) * 60_000;
  const count = Math.floor(totalMs / stepMs);
  const anchorMs = idx === 2 ? nowMs - 4 * 60_000 : nowMs;
  const points: LiveSeriesPoint[] = [];

  for (let i = count; i >= 0; i--) {
    const t = anchorMs - i * stepMs;
    const s = sampleForCamera(idx, t, anchorMs);
    points.push({
      at: new Date(t).toISOString(),
      area: s.area,
      active: s.active,
      event_id: s.eventId,
    });
  }
  return points;
}

interface PreviewEventSeed {
  id: string;
  state: "confirmed" | "ended";
  offsetStartSec: number;
  durationS: number;
  areaAtConfirm: number;
  maxArea: number;
  withSnapshot: boolean;
  endedBy?: LiveEndedBy;
}

const CAMERA_EVENT_SEEDS: Record<number, readonly PreviewEventSeed[]> = {
  0: [
    {
      id: "preview-cam1-ongoing",
      state: "confirmed",
      offsetStartSec: 26,
      durationS: 24,
      areaAtConfirm: 3.4,
      maxArea: 5.8,
      withSnapshot: true,
    },
    {
      id: "preview-cam1-prev-1",
      state: "ended",
      offsetStartSec: 165,
      durationS: 30,
      areaAtConfirm: 3.1,
      maxArea: 6.4,
      withSnapshot: true,
      endedBy: "off",
    },
    {
      id: "preview-cam1-prev-2",
      state: "ended",
      offsetStartSec: 520,
      durationS: 14.5,
      areaAtConfirm: 2.6,
      maxArea: 4.1,
      withSnapshot: false,
      endedBy: "off",
    },
  ],
  1: [
    {
      id: "preview-cam2-prev-1",
      state: "ended",
      offsetStartSec: 210,
      durationS: 25,
      areaAtConfirm: 2.9,
      maxArea: 4.7,
      withSnapshot: true,
      endedBy: "off",
    },
    {
      id: "preview-cam2-prev-2",
      state: "ended",
      offsetStartSec: 740,
      durationS: 68,
      areaAtConfirm: 3.5,
      maxArea: 5.9,
      withSnapshot: false,
      endedBy: "gap",
    },
  ],
  2: [
    {
      id: "preview-cam3-prev-1",
      state: "ended",
      offsetStartSec: 340,
      durationS: 130,
      areaAtConfirm: 3.8,
      maxArea: 7.2,
      withSnapshot: true,
      endedBy: "stopped",
    },
    {
      id: "preview-cam3-prev-2",
      state: "ended",
      offsetStartSec: 960,
      durationS: 19.5,
      areaAtConfirm: 2.4,
      maxArea: 3.9,
      withSnapshot: false,
      endedBy: "off",
    },
  ],
};

export function getFakeLiveEvents(
  camera: string,
  limit = 20,
  nowMs = Date.now(),
): LiveEvent[] {
  const anchor = ensureStart(nowMs);
  const { idx, name } = cameraProfile(camera);
  const seeds = CAMERA_EVENT_SEEDS[idx] ?? [];
  const accent = ACCENT_HEX[idx % ACCENT_HEX.length];

  return seeds.slice(0, limit).map((seed) => {
    // 세션 시작 시각 기준으로 이벤트 시각을 고정해 5초 폴링 시 불필요하게 바뀌지 않게 한다.
    const startMs = anchor - seed.offsetStartSec * 1000;
    const confirmMs = startMs + 1500;
    const confirmedIso = new Date(confirmMs).toISOString();
    const ongoing = seed.state === "confirmed";
    const endMs = startMs + seed.durationS * 1000;
    const peakMs = startMs + (seed.durationS * 1000) / 2;

    return {
      event_id: seed.id,
      state: seed.state,
      start_at: new Date(startMs).toISOString(),
      confirmed_at: confirmedIso,
      area_at_confirm: seed.areaAtConfirm,
      max_area: seed.maxArea,
      mean_area: Number((seed.maxArea * 0.65).toFixed(1)),
      duration_s: ongoing ? Math.max(1, (nowMs - confirmMs) / 1000) : seed.durationS,
      end_at: ongoing ? undefined : new Date(endMs).toISOString(),
      peak_at: ongoing ? undefined : new Date(peakMs).toISOString(),
      ended_by: seed.endedBy,
      snapshot_url: seed.withSnapshot
        ? buildPreviewSnapshot(name, formatKstTime(confirmedIso), seed.maxArea, ongoing, accent)
        : null,
    };
  });
}

export function getFakePlaybackToken(camera: string, nowMs = Date.now()): PlaybackToken {
  return {
    camera,
    url: "",
    expires_at: new Date(nowMs + 10 * 60_000).toISOString(),
  };
}
