// 영상 연기 탐지 순수 계산 로직 (UI/DOM 비의존).
import type {
  DetectionBox,
  DetectionFrame,
  FrameSmokeStatus,
  SmokeEndedBy,
  SmokeEpisode,
  SmokeTimelineEvent,
  VideoDetection,
  VideoSummary,
} from "./types";

/** 내부 기본 탐지 필터 임계값 (UI 슬라이더 제거 상태의 고정 기준) */
export const DEFAULT_SMOKE_CONF = 0.5;

/** 연기 감지 확정에 필요한 연속 프레임 수 (N=3) */
export const CONFIRM_FRAME_COUNT = 3;

/** 영상 길이에 맞춰 재생 시각을 [0, duration)으로 순환시킨다 */
export function wrapVideoTime(t: number, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const mod = t % duration;
  return mod < 0 ? mod + duration : mod;
}

/** 주어진 시각 t에 가장 가까운(이전 이하) 프레임을 O(1) 인덱싱으로 찾는다 */
export function getFrameAtTime(video: VideoDetection, t: number): DetectionFrame {
  const frames = video.frames;
  if (frames.length === 0) return { t: 0, boxes: [] };
  const clamped = Math.max(0, Math.min(video.duration, t));
  const rawIdx = Math.floor(clamped * video.fps + 1e-6);
  const idx = Math.max(0, Math.min(frames.length - 1, rawIdx));
  return frames[idx];
}

/** 현재 프레임 인덱스를 반환한다 */
export function getFrameIndexAtTime(video: VideoDetection, t: number): number {
  if (video.frames.length === 0) return 0;
  const clamped = Math.max(0, Math.min(video.duration, t));
  return Math.max(0, Math.min(video.frames.length - 1, Math.floor(clamped * video.fps + 1e-6)));
}

/** 내부 기준 이상인 탐지 상자만 남긴다 */
export function filterBoxes(
  boxes: ReadonlyArray<DetectionBox>,
  threshold: number = DEFAULT_SMOKE_CONF,
): DetectionBox[] {
  return boxes.filter((b) => b.conf >= threshold);
}

/** 상자 면적 합 ÷ 화면 면적 (%) — 정규화 좌표(0~1)이므로 sum(w * h) * 100 */
export function computeAreaPct(boxes: ReadonlyArray<DetectionBox>): number {
  if (boxes.length === 0) return 0;
  let sum = 0;
  for (const b of boxes) {
    const w = Math.max(0, Math.min(1, b.w));
    const h = Math.max(0, Math.min(1, b.h));
    sum += w * h;
  }
  return Math.min(100, Math.max(0, sum * 100));
}

function roundTo(v: number, digits: number): number {
  const f = Math.pow(10, digits);
  return Math.round(v * f) / f;
}

/**
 * N=3 연속 프레임 확인 로직으로 확정 연기 에피소드를 추출한다.
 * - 연속 감지 프레임이 N 미만이면 오탐/짧은 노이즈로 간주해 확정하지 않는다.
 * - 확정 시점(confirmed_at)은 N번째 연속 프레임의 시각이며, 실제 시작(start)은 첫 프레임 시각이다.
 * - 영상 끝까지 이어지면 ended_by = "video_end", 도중에 사라지면 ended_by = "off"로 기록한다.
 */
export function extractEpisodes(
  video: VideoDetection,
  threshold: number = DEFAULT_SMOKE_CONF,
  confirmFrames: number = CONFIRM_FRAME_COUNT,
): SmokeEpisode[] {
  const frames = video.frames;
  if (frames.length === 0 || video.fps <= 0) return [];
  const stepSec = 1 / video.fps;
  const minFrames = Math.max(1, Math.floor(confirmFrames));
  const episodes: SmokeEpisode[] = [];

  interface RunFrame {
    t: number;
    areaPct: number;
    blobCount: number;
  }

  let run: RunFrame[] = [];

  const finalizeRun = (endedBy: SmokeEndedBy, nextEmptyT: number | null) => {
    if (run.length < minFrames) {
      run = [];
      return;
    }

    const first = run[0];
    const confirmed = run[minFrames - 1];
    const last = run[run.length - 1];
    const start = first.t;
    const end =
      endedBy === "video_end"
        ? video.duration
        : nextEmptyT !== null
          ? Math.min(video.duration, nextEmptyT)
          : Math.min(video.duration, roundTo(last.t + stepSec, 2));
    const duration = Math.max(stepSec, roundTo(end - start, 2));

    let maxArea = -1;
    let peakTime = first.t;
    let areaSum = 0;
    let integral = 0;

    for (const rf of run) {
      areaSum += rf.areaPct;
      integral += rf.areaPct * stepSec;
      if (rf.areaPct > maxArea) {
        maxArea = rf.areaPct;
        peakTime = rf.t;
      }
    }

    const meanArea = areaSum / run.length;
    const riseSec = Math.max(stepSec, peakTime - start);
    const areaDelta = Math.max(0, maxArea - first.areaPct);
    const growthRate =
      peakTime <= start ? maxArea / stepSec : areaDelta > 0 ? areaDelta / riseSec : maxArea / riseSec;

    episodes.push({
      id: `${video.video_id}-ep-${episodes.length + 1}`,
      start: roundTo(start, 2),
      confirmed_at: roundTo(confirmed.t, 2),
      confirmed_blobs: confirmed.blobCount,
      confirmed_area: roundTo(confirmed.areaPct, 2),
      end: roundTo(end, 2),
      ended_by: endedBy,
      duration: roundTo(duration, 2),
      max_area: roundTo(maxArea, 2),
      peak_time: roundTo(peakTime, 2),
      mean_area: roundTo(meanArea, 2),
      area_integral: roundTo(integral, 2),
      growth_rate: roundTo(growthRate, 2),
    });

    run = [];
  };

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const kept = filterBoxes(f.boxes, threshold);
    if (kept.length > 0) {
      run.push({
        t: f.t,
        areaPct: computeAreaPct(kept),
        blobCount: kept.length,
      });
    } else if (run.length > 0) {
      finalizeRun("off", f.t);
    }
  }

  if (run.length > 0) {
    finalizeRun("video_end", null);
  }

  return episodes;
}

/**
 * 에피소드 목록으로부터 구조화된 이벤트 로그를 생성한다.
 * 순서: 시작(확정 대기) → 연기 감지 확정 → 최대 면적 → 연기 종료.
 */
export function buildEpisodeEvents(
  cameraId: string,
  cameraName: string,
  episodes: ReadonlyArray<SmokeEpisode>,
): SmokeTimelineEvent[] {
  const out: SmokeTimelineEvent[] = [];
  for (const ep of episodes) {
    out.push({
      id: `${ep.id}-start`,
      episodeId: ep.id,
      cameraId,
      cameraName,
      t: ep.start,
      kind: "start",
    });
    out.push({
      id: `${ep.id}-confirmed`,
      episodeId: ep.id,
      cameraId,
      cameraName,
      t: ep.confirmed_at,
      kind: "confirmed",
      blobCount: ep.confirmed_blobs,
      areaPct: ep.confirmed_area,
    });
    out.push({
      id: `${ep.id}-peak`,
      episodeId: ep.id,
      cameraId,
      cameraName,
      t: ep.peak_time,
      kind: "peak",
      areaPct: ep.max_area,
    });
    out.push({
      id: `${ep.id}-end`,
      episodeId: ep.id,
      cameraId,
      cameraName,
      t: ep.end,
      kind: "end",
      durationSec: ep.duration,
      meanAreaPct: ep.mean_area,
      endedBy: ep.ended_by,
    });
  }
  return out;
}

/** 현재 재생 시각 t에서의 연기 판정 상태(확정 / 확정 대기 / 감지 없음)와 해당 에피소드를 반환 */
export function getStatusAtTime(
  episodes: ReadonlyArray<SmokeEpisode>,
  t: number,
  hasBoxes: boolean,
): { status: FrameSmokeStatus; episode: SmokeEpisode | null } {
  for (const ep of episodes) {
    if (t >= ep.start && t < ep.end) {
      if (t >= ep.confirmed_at) {
        return { status: "confirmed", episode: ep };
      }
      return { status: "pending", episode: ep };
    }
  }
  return { status: hasBoxes ? "pending" : "clear", episode: null };
}

/** 영상 전체 요약 지표 계산 */
export function summarizeVideo(
  video: VideoDetection,
  threshold: number = DEFAULT_SMOKE_CONF,
): VideoSummary {
  const episodes = extractEpisodes(video, threshold);
  let totalSmokeSec = 0;
  let maxAreaPct = 0;
  let totalAreaIntegral = 0;
  for (const ep of episodes) {
    totalSmokeSec += ep.duration;
    if (ep.max_area > maxAreaPct) maxAreaPct = ep.max_area;
    totalAreaIntegral += ep.area_integral;
  }
  return {
    durationSec: video.duration,
    episodeCount: episodes.length,
    totalSmokeSec: roundTo(totalSmokeSec, 1),
    maxAreaPct: roundTo(maxAreaPct, 2),
    totalAreaIntegral: roundTo(totalAreaIntegral, 1),
  };
}

/** 현재 재생 시점 기준 최근 windowSec(기본 30초)의 면적(%) 이력을 샘플링한다(스파크라인용) */
export function recentAreaHistory(
  video: VideoDetection,
  currentT: number,
  threshold: number = DEFAULT_SMOKE_CONF,
  windowSec = 30,
  sampleCount = 24,
): number[] {
  if (video.frames.length === 0 || video.duration <= 0) {
    return Array.from({ length: sampleCount }, () => 0);
  }
  const out: number[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const offsetBack = windowSec * (1 - i / Math.max(1, sampleCount - 1));
    const sampleT = wrapVideoTime(currentT - offsetBack, video.duration);
    const frame = getFrameAtTime(video, sampleT);
    const kept = filterBoxes(frame.boxes, threshold);
    out.push(computeAreaPct(kept));
  }
  return out;
}

/** 초를 MM:SS 형식으로 포맷 (예: 12 -> "00:12") */
export function formatTimeMMSS(sec: number): string {
  const safe = Math.max(0, Math.floor(sec + 1e-6));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** 초를 MM:SS.d 형식으로 포맷 (예: 6 -> "00:06.0", 20.5 -> "00:20.5") */
export function formatTimePrecise(sec: number): string {
  const safe = Math.max(0, Math.round(sec * 10) / 10);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const tenth = Math.round((safe - Math.floor(safe)) * 10) % 10;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${tenth}`;
}

/** 데모 시계 HH:MM:SS 포맷 */
export function formatDemoClock(epochMs: number): string {
  const d = new Date(epochMs);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

/** 면적 비율 포맷 (기본 소수 1자리 %, 정밀 표시 시 2자리 %) */
export function formatAreaPct(pct: number, digits: 1 | 2 = 1): string {
  return `${pct.toFixed(digits)}%`;
}

/** 종료 사유 한글 라벨 */
export function formatEndedBy(endedBy: SmokeEndedBy): string {
  return endedBy === "video_end" ? "영상 끝" : "사라짐";
}

/** 이벤트 로그 한 줄 본문 포맷 */
export function formatEventSummary(event: SmokeTimelineEvent): string {
  switch (event.kind) {
    case "start":
      return "연기 시작 (확정 대기)";
    case "confirmed":
      return `연기 감지 확정 — 연기 덩어리 ${event.blobCount ?? 1}개, 면적 ${formatAreaPct(event.areaPct ?? 0, 1)}`;
    case "peak":
      return `최대 면적 ${formatAreaPct(event.areaPct ?? 0, 2)}`;
    case "end": {
      const dur = `${(event.durationSec ?? 0).toFixed(1)}초`;
      const mean = event.meanAreaPct !== undefined ? `, 평균 ${formatAreaPct(event.meanAreaPct, 1)}` : "";
      const reason = formatEndedBy(event.endedBy ?? "off");
      return `연기 종료 — 지속 ${dur}${mean}, ${reason}`;
    }
  }
}
