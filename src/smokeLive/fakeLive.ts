// 미리보기 모드용 실시간 연기 라이브 가짜 데이터 생성기.
// - 처음 15초는 "영상 준비 중"(broadcasting: false) → 이후 "실시간"(broadcasting: true).
// - 시간이 흐르면 면적이 0~10% 사이에서 자연스럽게 오르내리고, 주기적으로 경보가 생겼다가 끝난다.
// - 재생 주소는 빈 문자열을 돌려주어 미리보기 안내 화면을 띄운다.
import { formatKstTime } from "./liveLogic";
import type {
  LiveEndedBy,
  LiveEvent,
  LiveSeriesPoint,
  LiveStatus,
  PlaybackToken,
} from "./types";

const PREPARE_MS = 15_000;
const CYCLE_SEC = 76; // 76초 주기마다 ~20초간 경보 발생
const EVENT_START_SEC = 34;
const EVENT_END_SEC = 54;
const RUN_ID = "preview-live-01";

let sessionStartMs: number | null = null;

function ensureStart(nowMs: number): number {
  if (sessionStartMs === null) sessionStartMs = nowMs;
  return sessionStartMs;
}

/** 시험 등에서 미리보기 세션 시작 시각을 초기화한다. */
export function resetFakeLive(startMs?: number): void {
  sessionStartMs = startMs ?? null;
}

function sampleAt(ms: number): { area: number; active: boolean; eventId: string | null } {
  const sec = ms / 1000;
  const cycleIdx = Math.floor(sec / CYCLE_SEC);
  const phase = ((sec % CYCLE_SEC) + CYCLE_SEC) % CYCLE_SEC;

  // 0.3~1.8% 사이의 잔잔한 배경 변동
  const base =
    0.85 +
    0.45 * Math.sin(sec * 0.19) +
    0.25 * Math.cos(sec * 0.43 + 0.7) +
    0.15 * Math.sin(sec * 0.91);

  if (phase >= EVENT_START_SEC && phase <= EVENT_END_SEC) {
    const u = (phase - EVENT_START_SEC) / (EVENT_END_SEC - EVENT_START_SEC); // 0..1
    const bell = Math.sin(u * Math.PI);
    const peakBoost = 5.4 + (Math.abs(cycleIdx * 17) % 3) * 1.15; // 최대 ~7.2~9.6%
    const area = Math.min(9.9, Math.max(0.2, base + bell * peakBoost + 0.4 * Math.sin(sec * 1.3)));
    return {
      area: Number(area.toFixed(1)),
      active: true,
      eventId: `preview-evt-${cycleIdx}`,
    };
  }

  // 경보 전후 4초 완만한 꼬리
  let tail = 0;
  if (phase > EVENT_START_SEC - 4 && phase < EVENT_START_SEC) {
    tail = ((phase - (EVENT_START_SEC - 4)) / 4) * 1.4;
  } else if (phase > EVENT_END_SEC && phase < EVENT_END_SEC + 4) {
    tail = ((EVENT_END_SEC + 4 - phase) / 4) * 1.2;
  }

  const area = Math.min(9.9, Math.max(0.1, base + tail));
  return {
    area: Number(area.toFixed(1)),
    active: false,
    eventId: null,
  };
}

/** 미리보기 경보 카드용 경량 SVG 스냅샷 데이터 URI (외부 URL 미사용) */
function buildPreviewSnapshot(timeLabel: string, peakPct: number, ongoing: boolean): string {
  const plumeOpacity = Math.min(0.85, 0.34 + peakPct * 0.048).toFixed(2);
  const badgeColor = ongoing ? "#ea580c" : "#334155";
  const badgeText = ongoing ? "감지 중" : `최대 ${peakPct.toFixed(1)}%`;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">`,
    `<defs>`,
    `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">`,
    `<stop offset="0%" stop-color="#111827"/>`,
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
    `<rect x="122" y="30" width="128" height="62" rx="4" fill="none" stroke="#fb923c" stroke-width="2" stroke-dasharray="5 3"/>`,
    `<rect x="10" y="10" width="84" height="22" rx="4" fill="rgba(15,23,42,0.82)"/>`,
    `<text x="18" y="25" fill="#f8fafc" font-family="sans-serif" font-size="11" font-weight="700">${timeLabel}</text>`,
    `<rect x="228" y="10" width="82" height="22" rx="4" fill="${badgeColor}"/>`,
    `<text x="269" y="25" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="11" font-weight="700">${badgeText}</text>`,
    `</svg>`,
  ].join("");
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function getFakeLiveStatus(nowMs = Date.now()): LiveStatus {
  const start = ensureStart(nowMs);
  const elapsed = nowMs - start;
  const sample = sampleAt(nowMs);
  return {
    run_id: RUN_ID,
    at: new Date(nowMs).toISOString(),
    last_frame_at: new Date(nowMs - 400).toISOString(),
    lag_seconds: 0.4,
    area: sample.area,
    active: sample.active,
    event_id: sample.eventId,
    broadcasting: elapsed >= PREPARE_MS,
    model_name: "smoke-preview",
    paused: false,
  };
}

export function getFakeLiveSeries(minutes = 5, nowMs = Date.now()): LiveSeriesPoint[] {
  ensureStart(nowMs);
  const stepMs = 2000;
  const totalMs = Math.max(1, minutes) * 60_000;
  const count = Math.floor(totalMs / stepMs);
  const points: LiveSeriesPoint[] = [];
  for (let i = count; i >= 0; i--) {
    const t = nowMs - i * stepMs;
    const s = sampleAt(t);
    points.push({
      at: new Date(t).toISOString(),
      area: s.area,
      active: s.active,
      event_id: s.eventId,
    });
  }
  return points;
}

const ENDED_REASONS: readonly LiveEndedBy[] = ["off", "off", "off", "gap", "off", "stopped"];
const PREVIEW_DURATIONS_S = [14.5, 68, 22.0, 9.5, 41.0, 18.5];

export function getFakeLiveEvents(limit = 20, nowMs = Date.now()): LiveEvent[] {
  ensureStart(nowMs);
  const currentCycle = Math.floor(nowMs / 1000 / CYCLE_SEC);
  const currentSample = sampleAt(nowMs);
  const events: LiveEvent[] = [];

  // 현재 경보가 진행 중이면 맨 앞에 confirmed 상태로 추가
  if (currentSample.active && currentSample.eventId) {
    const startMs = (currentCycle * CYCLE_SEC + EVENT_START_SEC) * 1000;
    const confirmMs = startMs + 1500;
    const confirmedIso = new Date(confirmMs).toISOString();
    events.push({
      event_id: currentSample.eventId,
      state: "confirmed",
      start_at: new Date(startMs).toISOString(),
      confirmed_at: confirmedIso,
      area_at_confirm: 3.2,
      max_area: Math.max(3.4, currentSample.area),
      duration_s: Math.max(1, (nowMs - confirmMs) / 1000),
      snapshot_url: buildPreviewSnapshot(formatKstTime(confirmedIso), Math.max(3.4, currentSample.area), true),
    });
  }

  // 최근 종료된 경보 6건(최대 limit건)
  const endedCount = Math.min(Math.max(0, limit - events.length), 6);
  const firstEndedCycle = currentSample.active ? currentCycle - 1 : currentCycle - (nowMs / 1000 - currentCycle * CYCLE_SEC < EVENT_END_SEC ? 1 : 0);

  for (let i = 0; i < endedCount; i++) {
    const cyc = firstEndedCycle - i;
    const durationS = PREVIEW_DURATIONS_S[i % PREVIEW_DURATIONS_S.length];
    const startMs = (cyc * CYCLE_SEC + EVENT_START_SEC) * 1000;
    const confirmMs = startMs + 1500;
    const endMs = startMs + durationS * 1000;
    const peakMs = startMs + (durationS * 1000) / 2;
    const maxArea = Number((6.4 + (Math.abs(cyc * 17) % 3) * 1.15).toFixed(1));
    const meanArea = Number((maxArea * 0.62).toFixed(1));
    const confirmedIso = new Date(confirmMs).toISOString();
    const reason = ENDED_REASONS[i % ENDED_REASONS.length];

    events.push({
      event_id: `preview-evt-${cyc}`,
      state: "ended",
      start_at: new Date(startMs).toISOString(),
      confirmed_at: confirmedIso,
      area_at_confirm: 3.1,
      snapshot_url: buildPreviewSnapshot(formatKstTime(confirmedIso), maxArea, false),
      end_at: new Date(endMs).toISOString(),
      duration_s: durationS,
      max_area: maxArea,
      mean_area: meanArea,
      peak_at: new Date(peakMs).toISOString(),
      ended_by: reason,
    });
  }

  return events.slice(0, limit);
}

export function getFakePlaybackToken(nowMs = Date.now()): PlaybackToken {
  return {
    url: "",
    expires_at: new Date(nowMs + 10 * 60_000).toISOString(),
  };
}
