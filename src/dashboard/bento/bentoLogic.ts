// 옵시디언 벤토 관제 화면용 순수 계산 로직 (UI 독립 · 단위 테스트 가능)
import {
  allSiteStates,
  countByLevel,
  formatSlot,
  parseNumber,
  ratioOf,
  trendRatioAt,
  type DayData,
  type Raw,
  type Site,
  type SiteState,
} from "../../data/model";
import type { BriefingRef } from "../../agent/chatStore";
import type { ExtraItemSeries } from "../../data/items";
import type { RiskGrade, StackForecast } from "../../forecast/types";
import {
  isImminentRiskHighlight,
  riskGradeOf,
  summarizeForecasts,
} from "../../forecast/forecastLogic";
import type { LevelKey } from "../../logic/status";
import type { Notice } from "../notices";
import { linePath } from "../curve";

export interface FreshnessMetrics {
  score: number; // 0..100
  filledTicks: number; // 0..15
  totalTicks: number; // 15
  syncLabel: string; // e.g. "3분 전 동기화"
  status: "live" | "delayed" | "stale";
}

/** 데이터 신선도 15눈금 막대 및 동기화 라벨 계산 */
export function computeFreshnessMetrics(
  latestMs: number | null,
  nowMs: number,
  totalTicks = 15,
): FreshnessMetrics {
  if (latestMs === null || !Number.isFinite(latestMs)) {
    return { score: 0, filledTicks: 0, totalTicks, syncLabel: "동기화 대기", status: "stale" };
  }
  const diffMin = Math.max(0, Math.round((nowMs - latestMs) / 60000));
  const syncLabel = diffMin <= 0 ? "방금 동기화" : `${diffMin}분 전 동기화`;
  if (diffMin <= 5) {
    const score = Math.max(88, 100 - diffMin * 2);
    return { score, filledTicks: Math.round((score / 100) * totalTicks), totalTicks, syncLabel, status: "live" };
  }
  if (diffMin <= 35) {
    const score = Math.max(52, Math.round(90 - (diffMin - 5) * 1.25));
    return { score, filledTicks: Math.max(5, Math.round((score / 100) * totalTicks)), totalTicks, syncLabel, status: "live" };
  }
  if (diffMin <= 90) {
    const score = Math.max(24, Math.round(52 - (diffMin - 35) * 0.5));
    return { score, filledTicks: Math.max(3, Math.round((score / 100) * totalTicks)), totalTicks, syncLabel, status: "delayed" };
  }
  return { score: 12, filledTicks: 2, totalTicks, syncLabel, status: "stale" };
}

export interface RiskExceedDelta {
  current: number;
  previous: number;
  delta: number;
  direction: "up" | "down" | "flat";
  badgeText: string;
}

/** 위험+초과 사업장 수 및 직전 시점(30분 전) 대비 변화.
 *  current는 단계 기준(5종). 변화는 지난 칸에 TSP·HCl·CO가 없어 NOx·SOx 기준끼리 센다(12-16) */
export function computeRiskExceedDelta(
  sites: readonly Site[],
  day: DayData,
  slot: number,
): RiskExceedDelta {
  const curCounts = countByLevel(allSiteStates([...sites], day, slot));
  const current = curCounts.risk + curCounts.exceed;
  const prevSlot = Math.max(0, slot - 1);
  const riskExceed = (at: number) => {
    const c = countByLevel(allSiteStates([...sites], day, at, trendRatioAt));
    return c.risk + c.exceed;
  };
  const delta = riskExceed(slot) - riskExceed(prevSlot);
  const previous = current - delta;
  const direction: "up" | "down" | "flat" = delta > 0 ? "up" : delta < 0 ? "down" : "flat";
  const badgeText =
    delta === 0 ? "30분 전과 같음" : `30분 전보다 ${Math.abs(delta)}곳`;
  return { current, previous, delta, direction, badgeText };
}

export interface WatchlistEntry {
  siteId: string;
  name: string;
  shortCode: string;
  region: string;
  stackCode: string;
  ratio: number;
  deltaPp: number;
  level: LevelKey;
  spark: number[];
  grade: RiskGrade | null;
}

/** Watchlist 가로 줄 항목 (즐겨찾기 + 고위험/상승 상위 최대 4개) */
export function buildWatchlistEntries(
  states: readonly SiteState[],
  day: DayData,
  slot: number,
  favorites: readonly string[],
  forecastBySiteId: ReadonlyMap<string, StackForecast>,
  limit = 4,
): WatchlistEntry[] {
  const favSet = new Set(favorites);
  const scored = states
    .filter((st) => st.ratio !== null && st.level !== null)
    .map((st) => {
      const stackCode = st.worstStack ?? st.site.stacks[0]?.code ?? "1";
      const series = day.stacks[`${st.site.id}:${stackCode}`];
      const spark: number[] = [];
      const start = Math.max(0, slot - 11);
      for (let i = start; i <= slot; i++) {
        const v = trendRatioAt(series, i);
        if (v !== null) spark.push(v);
      }
      // 증감은 같은 기준(NOx·SOx)끼리: 지난 칸에는 TSP·HCl·CO가 없다(12-16)
      const trendNow = trendRatioAt(series, slot) ?? st.ratio!;
      const prevRatio = trendRatioAt(series, Math.max(0, slot - 2)) ?? trendNow;
      const deltaPp = Math.round((trendNow - prevRatio) * 10) / 10;
      const fc = forecastBySiteId.get(st.site.id);
      const grade = fc ? riskGradeOf(fc) : null;
      const priority =
        (favSet.has(st.site.id) ? 500 : 0) +
        (fc && isImminentRiskHighlight(fc) ? 350 : 0) +
        (st.ratio ?? 0) +
        Math.max(0, deltaPp) * 2;
      return {
        priority,
        entry: {
          siteId: st.site.id,
          name: st.site.name,
          shortCode: st.site.name.slice(0, 2),
          region: `${st.site.sido} ${st.site.sigungu}`.trim(),
          stackCode,
          ratio: st.ratio!,
          deltaPp,
          level: st.level!,
          spark: spark.length >= 2 ? spark : [prevRatio, st.ratio!],
          grade,
        },
      };
    })
    .sort((a, b) => b.priority - a.priority);

  return scored.slice(0, limit).map((x) => x.entry);
}

/** 사용자가 즐겨찾기한 사업장 전체를 즐겨찾기 바 항목으로 변환한다 */
export function buildFavoriteStackEntries(
  states: readonly SiteState[],
  day: DayData,
  slot: number,
  favorites: readonly string[],
  forecastBySiteId: ReadonlyMap<string, StackForecast>,
  limit = 100,
): WatchlistEntry[] {
  if (favorites.length === 0) return [];
  const stateById = new Map<string, SiteState>();
  for (const st of states) stateById.set(st.site.id, st);

  const out: WatchlistEntry[] = [];
  for (const siteId of favorites) {
    if (out.length >= limit) break;
    const st = stateById.get(siteId);
    if (!st) continue;
    const stackCode = st.worstStack ?? st.site.stacks[0]?.code ?? "1";
    const series = day.stacks[`${st.site.id}:${stackCode}`];
    const spark: number[] = [];
    const start = Math.max(0, slot - 11);
    for (let i = start; i <= slot; i++) {
      const v = trendRatioAt(series, i);
      if (v !== null) spark.push(v);
    }
    const curRatio = st.ratio ?? spark[spark.length - 1] ?? 0;
    const trendNow = trendRatioAt(series, slot) ?? curRatio;
    const prevRatio = trendRatioAt(series, Math.max(0, slot - 2)) ?? trendNow;
    const deltaPp = Math.round((trendNow - prevRatio) * 10) / 10;
    const fc = forecastBySiteId.get(st.site.id);
    const grade = fc ? riskGradeOf(fc) : null;
    out.push({
      siteId: st.site.id,
      name: st.site.name,
      shortCode: st.site.name.slice(0, 2),
      region: `${st.site.sido} ${st.site.sigungu}`.trim(),
      stackCode,
      ratio: curRatio,
      deltaPp,
      level: st.level ?? "ok",
      spark: spark.length >= 2 ? spark : [prevRatio, curRatio],
      grade,
    });
  }
  return out;
}

/** 4개 단위 페이지네이션 계산 (즐겨찾기 5개 이상일 때 다음 묶음 탐색) */
export function paginateItems<T>(
  items: readonly T[],
  page: number,
  pageSize = 4,
): { page: number; totalPages: number; slice: T[] } {
  const safeSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(items.length / safeSize));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const start = safePage * safeSize;
  return {
    page: safePage,
    totalPages,
    slice: items.slice(start, start + safeSize),
  };
}

/** 우선 확인 5개 굴뚝 캐러셀 · AI 브리핑 예시 질문 자동 순환 공통 주기 (5초) */
export const CAROUSEL_INTERVAL_MS = 5000;

/** 5초 자동 순환 캐러셀의 다음/이전 인덱스 순환 계산 */
export function nextCarouselIndex(current: number, length: number, step = 1): number {
  if (length <= 0) return 0;
  return ((current + step) % length + length) % length;
}

/** 방향키(ArrowUp/ArrowDown/Home/End)로 사업장 목록의 다음 인덱스를 계산한다 */
export function stepIndexByKey(current: number, length: number, key: string): number | null {
  if (length <= 0) return null;
  const safe = Math.max(0, Math.min(current, length - 1));
  if (key === "ArrowDown" || key === "ArrowRight") return Math.min(length - 1, safe + 1);
  if (key === "ArrowUp" || key === "ArrowLeft") return Math.max(0, safe - 1);
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}

export interface DirectEndLabel {
  id: string;
  text: string;
  color: string;
  rawY: number;
  y: number;
}

/** 그래프 끝점 직접 라벨(NOx / SOx)이 겹치지 않도록 위아래로 최소 간격(minGapPx)만큼 밀어낸다 */
export function resolveNonOverlappingLabels(
  items: readonly Omit<DirectEndLabel, "y">[],
  minGapPx = 18,
  minY = 12,
  maxY = 200,
): DirectEndLabel[] {
  if (items.length === 0) return [];
  const sorted = items
    .map((it) => ({ ...it, y: Math.min(maxY, Math.max(minY, it.rawY)) }))
    .sort((a, b) => a.y - b.y);

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (curr.y - prev.y < minGapPx) {
      const mid = (prev.y + curr.y) / 2;
      prev.y = Math.max(minY, mid - minGapPx / 2);
      curr.y = Math.min(maxY, prev.y + minGapPx);
    }
  }
  // 역방향 보정 (하한선 넘었을 때)
  for (let i = sorted.length - 2; i >= 0; i--) {
    const next = sorted[i + 1];
    const curr = sorted[i];
    if (next.y - curr.y < minGapPx) {
      curr.y = Math.max(minY, next.y - minGapPx);
    }
  }
  return sorted;
}

export interface SeriesPoint {
  slot: number;
  /** 시:분("13:00") */
  label: string;
  /** 월-일("12-08"). 7일·30일 축 눈금용 */
  date: string;
  nox: number | null;
  sox: number | null;
  /** 값이 없을 때 이유: '미수신'(공단이 안 보냄) 또는 공단 상태 문구(예: 통신불량). 값이 있으면 null */
  noxNote?: string | null;
  soxNote?: string | null;
}

/** 빈 칸 이유(12-09): 원문이 없으면 미수신, 숫자가 아닌 원문은 공단 상태 문구 그대로, 기준값이 없으면 기준값 없음 */
export function missingReason(raw: string | null | undefined, limit: string | null | undefined, ratio: number | null): string | null {
  if (ratio !== null) return null;
  if (raw === null || raw === undefined || raw.trim() === "") return "미수신";
  if (parseNumber(raw) === null) return raw.trim();
  if (parseNumber(limit ?? null) === null) return "기준값 없음";
  return "미수신";
}

/**
 * 임의 시계열 배열에서 보이는 모든 시계열이 동시에 null인 2칸 이상 연속 구간을 찾는다.
 */
export function missingRunsForValues(
  seriesValues: ReadonlyArray<ReadonlyArray<number | null>>,
  minLen = 2,
): Array<{ from: number; to: number; closed: boolean }> {
  const len = seriesValues[0]?.length ?? 0;
  if (seriesValues.length === 0 || len === 0) return [];
  const empty = (idx: number) => seriesValues.every((arr) => (arr[idx] ?? null) === null);
  let hasAny = false;
  for (let i = 0; i < len; i++) {
    if (!empty(i)) { hasAny = true; break; }
  }
  if (!hasAny) return [];
  const runs: Array<{ from: number; to: number; closed: boolean }> = [];
  let i = 0;
  while (i < len) {
    if (!empty(i)) { i += 1; continue; }
    let j = i;
    while (j + 1 < len && empty(j + 1)) j += 1;
    if (j - i + 1 >= minLen) runs.push({ from: i, to: j, closed: i > 0 && j < len - 1 });
    i = j + 1;
  }
  return runs;
}

/**
 * 빈 구간(12-09): 보이는 물질이 모두 빈 칸이 2칸 이상 이어진 곳. 앞뒤에 값이 있는지도 알려 준다
 * (앞뒤 모두 있으면 점선으로 잇고, 끝까지 비면 '미수신' 띠만).
 */
export function missingRuns(
  points: ReadonlyArray<SeriesPoint>,
  keys: ReadonlyArray<"nox" | "sox">,
  minLen = 2,
): Array<{ from: number; to: number; closed: boolean }> {
  return missingRunsForValues(
    keys.map((k) => points.map((p) => p[k])),
    minLen,
  );
}

/** 추세 차트 기간. all은 예전 저장값 호환용(가진 자료 전부)이고 버튼으로는 내놓지 않는다 */
export type PeriodWindow = "6h" | "12h" | "24h" | "7d" | "30d" | "all";

/** 기간별 30분 칸 수 */
export const PERIOD_SLOTS: Record<Exclude<PeriodWindow, "all">, number> = { "6h": 12, "12h": 24, "24h": 48, "7d": 336, "30d": 1440 };

/** 하루보다 긴 기간이면 가로축을 날짜로 적는다 */
export const isLongPeriod = (p: PeriodWindow): boolean => p === "7d" || p === "30d" || p === "all";

/**
 * 추세 차트 세로축 상한(기준 대비 %). 평소 0~150%.
 * 2026-12-08: 축이 끝없이 늘면(304% → 0~320%) 90·100 기준선이 바닥에 깔려 보이지 않았다. 그렇다고 150%에 고정하고
 * 넘는 값을 ▲로 표시하니 선이 맨 위에 평평하게 붙고 ▲가 겹쳤다. 그래서 넘을 때만 50% 단위로 늘리되 300%까지만 늘린다.
 * 300%를 넘는 값은 맨 위에 붙여 그린다(숫자·툴팁은 실제 값).
 */
export const CHART_Y_MAX = 150;
export const CHART_Y_MAX_LIMIT = 300;

export function chartYMax(values: ReadonlyArray<number | null | undefined>): number {
  let top = 0;
  for (const v of values) if (v !== null && v !== undefined && Number.isFinite(v) && v > top) top = v;
  if (top <= CHART_Y_MAX) return CHART_Y_MAX;
  return Math.min(CHART_Y_MAX_LIMIT, Math.ceil(top / 50) * 50);
}

/** 세로축 눈금: 0·50·100·150, 늘었으면 0·50·100 + 상한(200 이상은 100 단위) */
export function chartYTicks(max: number): number[] {
  if (max <= CHART_Y_MAX) return [0, 50, 100, CHART_Y_MAX];
  const ticks = [0, 50, 100];
  for (let t = 200; t < max; t += 100) ticks.push(t);
  if (max - ticks[ticks.length - 1] < 40) ticks.pop();
  ticks.push(max);
  return ticks;
}

export interface GeomPoint { x: number; y: number; v: number; i: number }

/**
 * 끊긴 칸(null)을 기준으로 선 조각을 나눈다. 조각마다 선(2점 이상) 또는 점(1점), 채우기는 조각마다 따로 바닥까지 닫는다.
 * (예전에는 조각을 한 경로로 이어 채워 빈 구간을 가로지르는 빗금이 생기고, 따로 떨어진 값 하나는 보이지 않았다)
 */
export function seriesSegments(
  values: ReadonlyArray<number | null>,
  xAt: (i: number) => number,
  yAt: (v: number) => number,
  baseY: number,
  smooth = false,
): { lineD: string; areaD: string; dots: GeomPoint[]; last: GeomPoint | null } {
  const segs: GeomPoint[][] = [];
  let cur: GeomPoint[] = [];
  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      if (cur.length) segs.push(cur);
      cur = [];
      return;
    }
    cur.push({ x: xAt(i), y: yAt(v), v, i });
  });
  if (cur.length) segs.push(cur);
  const f = (n: number) => n.toFixed(1);
  const lines: string[] = [];
  const areas: string[] = [];
  const dots: GeomPoint[] = [];
  for (const seg of segs) {
    if (seg.length === 1) {
      dots.push(seg[0]);
      continue;
    }
    const d = smooth
      ? linePath(seg.map((p) => [p.x, p.y] as const), true)
      : seg.map((p, k) => `${k ? "L" : "M"} ${f(p.x)} ${f(p.y)}`).join(" ");
    lines.push(d);
    areas.push(`${d} L ${f(seg[seg.length - 1].x)} ${f(baseY)} L ${f(seg[0].x)} ${f(baseY)} Z`);
  }
  const lastSeg = segs[segs.length - 1];
  return { lineD: lines.join(" "), areaD: areas.join(" "), dots, last: lastSeg ? lastSeg[lastSeg.length - 1] : null };
}

/** 선택 굴뚝의 기간별 NOx·SOx 비율 시계열 생성 */
export function buildPollutantPoints(
  day: DayData,
  stackKey: string,
  slot: number,
  period: PeriodWindow,
): SeriesPoint[] {
  const s = day.stacks[stackKey];
  if (!s || day.times.length === 0) return [];
  const count = period === "all" ? day.times.length : PERIOD_SLOTS[period];
  const end = Math.min(slot, day.times.length - 1);
  const start = Math.max(0, end - count + 1);
  const out: SeriesPoint[] = [];
  for (let i = start; i <= end; i++) {
    const full = formatSlot(day.times[i]);
    const [md, hhmm] = full.split(" ");
    out.push({
      slot: i,
      label: hhmm ?? full,
      date: md ?? full,
      nox: ratioOf(s.nox[i] ?? null, s.noxLimit),
      sox: ratioOf(s.sox[i] ?? null, s.soxLimit),
    });
    const pt = out[out.length - 1];
    pt.noxNote = missingReason(s.nox[i] ?? null, s.noxLimit, pt.nox);
    pt.soxNote = missingReason(s.sox[i] ?? null, s.soxLimit, pt.sox);
  }
  return out;
}

export interface ExtraSeriesPoint {
  slot: number;
  label: string;
  date: string;
  ratio: number | null;
  raw: Raw;
  limit: Raw;
  note: string | null;
}

/** 추가 물질 1종의 기간별 비율·원시값 시계열 생성(보기 전용) */
export function buildExtraItemPoints(
  series: ExtraItemSeries,
  upToMs: number | null,
  period: PeriodWindow,
): ExtraSeriesPoint[] {
  if (series.times.length === 0) return [];
  let end = series.times.length - 1;
  if (upToMs !== null) {
    let found = -1;
    for (let i = series.times.length - 1; i >= 0; i--) {
      if (series.times[i] <= upToMs) {
        found = i;
        break;
      }
    }
    if (found >= 0) end = found;
  }
  const count = period === "all" ? series.times.length : PERIOD_SLOTS[period];
  const start = Math.max(0, end - count + 1);
  const out: ExtraSeriesPoint[] = [];
  for (let i = start; i <= end; i++) {
    const full = formatSlot(series.times[i]);
    const [md, hhmm] = full.split(" ");
    const raw = series.values[i] ?? null;
    const ratio = ratioOf(raw, series.limit);
    out.push({
      slot: i,
      label: hhmm ?? full,
      date: md ?? full,
      ratio,
      raw,
      limit: series.limit,
      note: missingReason(raw, series.limit, ratio),
    });
  }
  return out;
}

export type BriefingTopic = "상황" | "예측" | "법령";

export const BRIEFING_TOPICS: readonly BriefingTopic[] = ["상황", "예측", "법령"];

export interface BriefingCitation {
  id: string;
  short: BriefingTopic;
  title: string;
  question: string;
  /** 서버가 조회를 고정하는 질문이면 번호·대상(12-14: 모델이 다른 조회로 가던 두 질문) */
  briefing?: BriefingRef;
}

export type BriefingQuestionPools = Record<BriefingTopic, BriefingCitation[]>;

export interface BriefingData {
  lead: string;
  highlight: string;
  tail: string;
  citations: BriefingCitation[];
  questionPools: BriefingQuestionPools;
}

/** 상황 · 예측 · 법령 3개 주제별 AI 예시 질문 풀 생성 */
/** 초과 사업장 중 기준 대비가 가장 높은 곳(목록 순서가 아니라 비율 순). 없으면 undefined */
export function topExceedState(states: readonly SiteState[]): SiteState | undefined {
  let top: SiteState | undefined;
  for (const s of states) {
    if (s.level !== "exceed") continue;
    if (!top || (s.ratio ?? -Infinity) > (top.ratio ?? -Infinity)) top = s;
  }
  return top;
}

export function buildBriefingQuestionPools(
  states: readonly SiteState[],
  forecasts: readonly StackForecast[],
  risingNotices: readonly Notice[],
): BriefingQuestionPools {
  // 12-08: 질문은 모두 에이전트 카드로 답할 수 있는 것만(실제 사업장·굴뚝 번호, RAG에 있는 법령 문서).
  const imminent = forecasts.filter(isImminentRiskHighlight);
  const topExceed = topExceedState(states);
  const topRising = risingNotices[0];
  const stackLabel = (name: string, code: string | null | undefined) => (code ? `${name} ${code}번 굴뚝` : `${name} 굴뚝`);

  // 위험(90~100%) 중 가장 높은 곳: AI 판정 근거 카드
  let topRisk: SiteState | undefined;
  for (const st of states) {
    if (st.level !== "risk") continue;
    if (!topRisk || (st.ratio ?? 0) > (topRisk.ratio ?? 0)) topRisk = st;
  }
  // 위험·초과 사업장이 가장 많은 시도: 지역 질문
  const bySido = new Map<string, number>();
  for (const st of states) {
    if ((st.level === "risk" || st.level === "exceed") && st.site.sido) bySido.set(st.site.sido, (bySido.get(st.site.sido) ?? 0) + 1);
  }
  const hotSido = [...bySido.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const imminentSido = imminent[0]?.region.split(" ")[0];
  const soxImminent = imminent.find((f) => f.item === "sox");

  const statusPool: BriefingCitation[] = [
    {
      id: "status-exceed-now",
      short: "상황",
      title: "지금 초과 굴뚝 목록",
      question: "지금 배출허용기준을 초과한 굴뚝 목록을 알려줘",
    },
    {
      id: "status-near-90",
      short: "상황",
      title: "기준 90% 이상 굴뚝",
      question: "지금 기준 대비 90% 이상인 굴뚝을 높은 순으로 보여줘",
    },
    topExceed
      ? {
          id: "status-top-exceed-site",
          short: "상황",
          title: `${topExceed.site.name} 지금 값`,
          question: `${stackLabel(topExceed.site.name, topExceed.worstStack)} 지금 측정값과 추세를 알려줘`,
        }
      : {
          id: "status-today-peak",
          short: "상황",
          title: "오늘 최댓값 상위 굴뚝",
          question: "오늘 기준 대비 최댓값이 높은 굴뚝 5곳을 알려줘",
        },
    ...(topRisk
      ? [{
          id: "status-top-risk-cause",
          short: "상황" as const,
          title: `${topRisk.site.name} AI 판정 근거`,
          question: `${stackLabel(topRisk.site.name, topRisk.worstStack)}이 왜 위험 단계인지 원인을 알려줘`,
          briefing: { id: "status-top-risk-cause", target: stackLabel(topRisk.site.name, topRisk.worstStack) },
        }]
      : []),
    hotSido
      ? {
          id: "status-hot-region",
          short: "상황",
          title: `${hotSido} 위험·초과 굴뚝`,
          question: `${hotSido} 지역에서 지금 기준을 넘었거나 가까운 굴뚝을 알려줘`,
          briefing: { id: "status-hot-region", region: hotSido },
        }
      : {
          id: "status-region-compare",
          short: "상황",
          title: "지역별 초과·위험 비교",
          question: "시도별 지금 초과·위험 굴뚝 수를 비교해 줘",
        },
    {
      id: "status-overnight",
      short: "상황",
      title: "밤사이 새로 초과한 곳",
      question: "어제 18시 이후 새로 기준을 넘은 굴뚝을 알려줘",
    },
    {
      id: "status-missing-3h",
      short: "상황",
      title: "최근 3시간 미수신 굴뚝",
      question: "최근 3시간 동안 측정값이 들어오지 않은 굴뚝이 있어?",
    },
  ];

  const forecastPool: BriefingCitation[] = [
    {
      id: "pred-priority",
      short: "예측",
      title: "60분 안 위험 진입 예상",
      question: "AI 예측으로 60분 안에 위험 구간(기준 90%)에 들어갈 것 같은 굴뚝을 알려줘",
    },
    imminent[0]
      ? {
          id: "pred-top-imminent-site",
          short: "예측",
          title: `${imminent[0].facility_name} 예측 근거`,
          question: `${stackLabel(imminent[0].facility_name, imminent[0].stack_no)}의 AI 판정과 60분 예측 근거를 설명해 줘`,
        }
      : topRising
        ? {
            id: "pred-top-rising-site",
            short: "예측",
            title: `${topRising.name} 상승 전망`,
            question: `${stackLabel(topRising.name, topRising.stackCode)}의 최근 상승 추세와 60분 뒤 전망을 알려줘`,
          }
        : {
            id: "pred-rising-check",
            short: "예측",
            title: "급상승 굴뚝 전망",
            question: "최근 3시간 동안 빠르게 오른 굴뚝의 60분 뒤 전망을 알려줘",
          },
    ...(imminent[1]
      ? [{
          id: "pred-second-imminent-site",
          short: "예측" as const,
          title: `${imminent[1].facility_name} 60분 전망`,
          question: `${stackLabel(imminent[1].facility_name, imminent[1].stack_no)}이 60분 안에 위험 구간에 들어갈 가능성은 얼마야?`,
        }]
      : []),
    imminentSido
      ? {
          id: "pred-region",
          short: "예측",
          title: `${imminentSido} 곧 넘을 굴뚝`,
          question: `${imminentSido} 지역에서 60분 안에 위험 구간에 들어갈 것 같은 굴뚝을 알려줘`,
        }
      : {
          id: "pred-nox-sox-compare",
          short: "예측",
          title: "NOx·SOx 진입 우려 비교",
          question: "NOx와 SOx 중 60분 안 위험 구간 진입 우려가 큰 굴뚝을 비교해 줘",
        },
    {
      id: "pred-sox",
      short: "예측",
      title: soxImminent ? `SOx 진입 예상 · ${soxImminent.facility_name}` : "SOx 곧 넘을 굴뚝",
      question: "황산화물(SOx) 기준으로 60분 안에 위험 구간에 들어갈 것 같은 굴뚝을 알려줘",
    },
    {
      id: "pred-entry-why",
      short: "예측",
      title: "90% 진입 예측 근거",
      question: "AI가 60분 안에 기준의 90%(위험)에 들어설 것으로 예측한 굴뚝과 그렇게 본 근거를 알려줘",
    },
  ];

  const lawPool: BriefingCitation[] = [
    {
      id: "law-33-35",
      short: "법령",
      title: "대기환경보전법 제33~35조",
      question: "배출허용기준 초과 시 대기환경보전법 제33조(개선명령)·제34조(조업정지)·제35조(배출부과금) 절차를 알려줘",
    },
    {
      id: "law-penalty-table36",
      short: "법령",
      title: "초과 위반 횟수별 행정처분",
      question: "대기환경보전법 시행규칙 별표 36에서 배출허용기준 초과 1차·2차 위반 행정처분 기준을 알려줘",
    },
    {
      id: "law-charge-table4",
      short: "법령",
      title: "초과부과금 산정 기준",
      question: "대기환경보전법 시행령 별표 4 초과부과금 산정 기준을 알려줘",
    },
    {
      id: "law-limits-table8",
      short: "법령",
      title: "NOx·SOx 배출허용기준",
      question: "대기환경보전법 시행규칙 별표 8에서 질소산화물·황산화물 배출허용기준을 알려줘",
    },
    {
      id: "law-fine-table15",
      short: "법령",
      title: "TMS 과태료 부과 기준",
      question: "대기환경보전법 시행령 별표 15 과태료 부과 기준을 알려줘",
    },
    {
      id: "law-invalid-data",
      short: "법령",
      title: "TMS 무효자료 선별 기준",
      question: "TMS 관제센터 규정 별표 1의 무효자료 선별 기준을 알려줘",
    },
    {
      id: "law-tms-inspection",
      short: "법령",
      title: "측정기기 정도검사 주기",
      question: "굴뚝 자동측정기기(TMS) 정도검사 주기와 방법을 알려줘",
      briefing: { id: "law-tms-inspection" },
    },
  ];

  return {
    상황: statusPool,
    예측: forecastPool,
    법령: lawPool,
  };
}

/** 한 주제에서 보여 줄 질문 수(12-08: 3개 → 주제별 2개씩 6개) */
export const BRIEFING_PER_TOPIC = 2;

/** 상황 · 예측 · 법령 각 주제에서 직전 항목을 피해 2개씩(서로 다르게) 랜덤 선택. 순서는 상황·상황·예측·예측·법령·법령 */
export function pickRandomBriefingCitations(
  pools: BriefingQuestionPools,
  previousIds: readonly string[] = [],
  rng: () => number = Math.random,
  perTopic: number = BRIEFING_PER_TOPIC,
): BriefingCitation[] {
  const prevSet = new Set(previousIds);
  const pick = (src: BriefingCitation[]) => {
    const raw = rng();
    const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(0.999999, raw)) : 0;
    return src.splice(Math.floor(clamped * src.length), 1)[0];
  };
  const out: BriefingCitation[] = [];
  for (const topic of BRIEFING_TOPICS) {
    const list = pools[topic];
    if (list.length === 0) {
      out.push({ id: `${topic}-empty`, short: topic, title: `${topic} 질문`, question: `${topic} 관련 내용을 알려줘` });
      continue;
    }
    const fresh = list.filter((item) => !prevSet.has(item.id));
    const seen = list.filter((item) => prevSet.has(item.id));
    const chosen: BriefingCitation[] = [];
    while (chosen.length < perTopic && fresh.length > 0) chosen.push(pick(fresh));
    while (chosen.length < perTopic && seen.length > 0) chosen.push(pick(seen));
    out.push(...chosen);
  }
  return out;
}

/** AI 브리핑 요약 카드 문구 및 예시 질문(상황·예측·법령) 생성 */
export function buildBriefingData(
  states: readonly SiteState[],
  forecasts: readonly StackForecast[],
  risingNotices: readonly Notice[],
): BriefingData {
  const counts = countByLevel([...states]);
  const imminent = forecasts.filter(isImminentRiskHighlight);
  const imminentCount = summarizeForecasts(forecasts).imminentRiskCount;
  const topExceed = topExceedState(states);
  const topRising = risingNotices[0];

  let lead = "현재 전국 관제 기준 ";
  let highlight = "";
  let tail = "";

  if (counts.exceed > 0 && topExceed) {
    highlight = `초과 ${counts.exceed}곳 · 위험 ${counts.risk}곳`;
    tail = `이 감지됐습니다. ${topExceed.site.name} (${Math.round(topExceed.ratio ?? 0)}%) 우선 확인과 AI 사전 예측 ${imminentCount}곳의 선제 점검을 권고합니다.`;
  } else if (imminentCount > 0 && imminent[0]) {
    highlight = `AI 사전 예측 ${imminentCount}곳`;
    tail = `이 포착됐습니다. ${imminent[0].facility_name} 등 급상승 굴뚝의 방지시설 운전 상태를 먼저 점검하세요.`;
  } else if (topRising) {
    highlight = `${topRising.name} 상승 추세`;
    tail = `가 관측되었습니다. 현재 기준 초과 사업장은 없으며 주요 굴뚝 추세를 안정적으로 감시 중입니다.`;
  } else {
    highlight = "전 구역 안정 운전";
    tail = " 상태입니다. 30분 주기 TMS 측정값과 1시간 예측을 계속 추적하고 있습니다.";
  }

  const questionPools = buildBriefingQuestionPools(states, forecasts, risingNotices);

  return {
    lead,
    highlight,
    tail,
    citations: BRIEFING_TOPICS.flatMap((topic) => questionPools[topic].slice(0, BRIEFING_PER_TOPIC)),
    questionPools,
  };
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** 반원 게이지(왼쪽 0 → 위쪽 0.5 → 오른쪽 1) 위의 좌표와 바늘 각도를 계산한다 */
export function gaugeArcPoint(
  cx: number,
  cy: number,
  r: number,
  ratio: number,
): { x: number; y: number; angleRad: number } {
  const clamped = clamp01(ratio);
  const angleRad = Math.PI * (1 - clamped);
  return {
    x: cx + r * Math.cos(angleRad),
    y: cy - r * Math.sin(angleRad),
    angleRad,
  };
}

/**
 * 자동차 RPM 계기판 시동 세리머니 곡선:
 * 0 → 끝(1.0)까지 힘차게 훑고(0~0.44), 최고점에서 잠깐 멈춘 뒤(0.44~0.54), 실제 목표 비율(targetRatio)로 부드럽게 안착(0.54~1.0)한다.
 */
export function computeRpmSweepRatio(targetRatio: number, progress: number): number {
  const target = clamp01(targetRatio);
  const t = clamp01(progress);
  const REV_END = 0.44;
  const HOLD_END = 0.5;

  if (t <= REV_END) {
    const u = t / REV_END;
    // 부드러운 가속 후 끝점(1.0)에 깔끔하게 닿는 ease-in-out
    return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
  }
  if (t <= HOLD_END) {
    return 1;
  }
  const u = (t - HOLD_END) / (1 - HOLD_END);
  // 최고점(1.0)에서 목표 지점(target)으로 매끄럽게 복귀하는 ease-out cubic
  const eased = 1 - Math.pow(1 - u, 3);
  return 1 - (1 - target) * eased;
}


/** 사업장 가나다 정렬용 이름: 앞의 (주)·㈜·주식회사 같은 회사 형태 표시는 빼고 비교한다(12-08) */
export function siteSortName(name: string): string {
  return name
    .replace(/^\s*(\((주|유|재|사|합)\)|㈜|주식회사|유한회사|재단법인|사단법인)\s*/u, "")
    .trim();
}

const KO_COLLATOR = new Intl.Collator("ko", { numeric: true, sensitivity: "base" });

/** 추세 분석 사업장 목록: 전체 사업장을 가나다 순으로, 검색어(이름·지역·코드)로 거른다 */
export function buildTrendSiteList(states: readonly SiteState[], query: string): SiteState[] {
  const q = query.trim().toLowerCase();
  const list = q
    ? states.filter(
        (st) =>
          st.site.name.toLowerCase().includes(q) ||
          `${st.site.sido} ${st.site.sigungu}`.toLowerCase().includes(q) ||
          st.site.id.toLowerCase().includes(q),
      )
    : [...states];
  return list.sort((a, b) => KO_COLLATOR.compare(siteSortName(a.site.name), siteSortName(b.site.name)) || a.site.id.localeCompare(b.site.id));
}

/** 빠른 검색(Ctrl+K)에 한 번에 그리는 최대 줄 수. 넘으면 '더 구체적으로' 안내 */
export const QUICK_SEARCH_LIMIT = 50;

/**
 * 빠른 검색(12-08): 예전에는 결과를 12곳에서 잘라 흔한 말("화학")로는 뒤 사업장을 못 찾았다.
 * 검색어가 있으면 전국 사업장에서 찾고(가나다순, 이름이 검색어로 시작하는 곳 먼저), 없으면 경고 사업장을 보여 준다.
 */
export function buildQuickSearch(
  states: readonly SiteState[],
  alerts: readonly SiteState[],
  query: string,
  limit = QUICK_SEARCH_LIMIT,
): { rows: SiteState[]; total: number; searching: boolean } {
  const q = query.trim().toLowerCase();
  if (!q) return { rows: alerts.slice(0, limit), total: alerts.length, searching: false };
  const matched = buildTrendSiteList(states, q);
  const starts = (st: SiteState) => siteSortName(st.site.name).toLowerCase().startsWith(q);
  const ordered = [...matched.filter(starts), ...matched.filter((st) => !starts(st))];
  return { rows: ordered.slice(0, limit), total: ordered.length, searching: true };
}
