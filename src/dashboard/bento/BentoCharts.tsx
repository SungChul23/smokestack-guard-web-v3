// 옵시디언 벤토 관제용 애니메이션 차트·게이지·카운트업 컴포넌트
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  formatExtraRawPair,
  ITEM_META,
  type ExtraItem,
  type ExtraItemSeries,
} from "../../data/items";
import type { ExtraSeriesStatus } from "../../data/useExtraItemSeries";
import type { DayData, Raw, Site } from "../../data/model";
import type { StackForecast } from "../../forecast/types";
import {
  buildExtraItemPoints,
  buildPollutantPoints,
  chartYMax,
  chartYTicks,
  isLongPeriod,
  missingRunsForValues,
  seriesSegments,
  computeRpmSweepRatio,
  gaugeArcPoint,
  resolveNonOverlappingLabels,
  type PeriodWindow,
} from "./bentoLogic";
import { useMediaQuery } from "../../agent/useMediaQuery";
import { defaultsFor, useActiveStyle } from "../../state/chartStyle";
import styles from "./BentoDashboard.module.css";

export type PollutantMode = "nox" | "sox" | "both";
export type HeadlineReading = {
  value: number | null;
  pollutant: "nox" | "sox" | null;
};

/**
 * 차트 상단 큰 숫자와 물질 라벨을 결정한다.
 * - "nox" / "sox": 선택한 물질의 최신 측정값
 * - "both": 최신 측정 시점에서 NOx·SOx 중 높은 비율(하나만 있으면 그 값, 둘 다 없으면 null)
 */
export function pickHeadlineReading(
  points: ReadonlyArray<{ nox: number | null; sox: number | null }>,
  mode: PollutantMode,
): HeadlineReading {
  for (let i = points.length - 1; i >= 0; i--) {
    const p = points[i];
    if (mode === "nox") {
      if (p.nox !== null) return { value: p.nox, pollutant: "nox" };
      continue;
    }
    if (mode === "sox") {
      if (p.sox !== null) return { value: p.sox, pollutant: "sox" };
      continue;
    }
    if (p.nox !== null && p.sox !== null) {
      return p.sox > p.nox
        ? { value: p.sox, pollutant: "sox" }
        : { value: p.nox, pollutant: "nox" };
    }
    if (p.nox !== null) return { value: p.nox, pollutant: "nox" };
    if (p.sox !== null) return { value: p.sox, pollutant: "sox" };
  }
  return { value: null, pollutant: null };
}

const NOX_COLOR = "#4C9AFF";
const SOX_COLOR = "#B48CFF";
const EXTRA_DEFAULT_COLOR = "var(--extra-item)";
const MOBILE_CHART_QUERY = "(max-width: 640px)";

const isEffectsDisabled = () =>
  typeof document !== "undefined" && document.documentElement.dataset.effects === "off";

function runRafTween({
  durationMs,
  delayMs = 0,
  onProgress,
  onDone,
}: {
  durationMs: number;
  delayMs?: number;
  onProgress: (t: number) => void;
  onDone: () => void;
}): () => void {
  let rafId = 0;
  let cancelled = false;
  let startTime: number | null = null;

  const step = (now: number) => {
    if (cancelled) return;
    if (startTime === null) startTime = now;
    const elapsed = now - startTime;
    if (elapsed < delayMs) {
      rafId = requestAnimationFrame(step);
      return;
    }
    const raw = durationMs <= 0 ? 1 : (elapsed - delayMs) / durationMs;
    if (raw >= 1) {
      onProgress(1);
      onDone();
      return;
    }
    onProgress(raw);
    rafId = requestAnimationFrame(step);
  };

  rafId = requestAnimationFrame(step);
  return () => {
    cancelled = true;
    cancelAnimationFrame(rafId);
  };
}

/** 진입 시 0부터 부드럽게 카운트업하고, 이후 값 변경 시 이전 값에서 부드럽게 전환 (움직임 줄이기·효과 끄기 시 즉시 반영) */
export function AnimatedNumber({
  value,
  decimals = 0,
  suffix = "",
  className,
  fromZero = true,
  delay = 0,
  duration = 0.85,
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  className?: string;
  fromZero?: boolean;
  delay?: number;
  duration?: number;
}) {
  const reduced = useReducedMotion();
  const skip = !!reduced || isEffectsDisabled() || import.meta.env.MODE === "test";
  const startFromZero = fromZero && !skip;
  const [display, setDisplay] = useState(startFromZero ? 0 : value);
  const currentRef = useRef(startFromZero ? 0 : value);
  const hasCompletedFirstRef = useRef(!startFromZero);

  useEffect(() => {
    if (skip) {
      currentRef.current = value;
      hasCompletedFirstRef.current = true;
      setDisplay(value);
      return;
    }
    const isFirst = !hasCompletedFirstRef.current;
    const from = isFirst ? 0 : currentRef.current;

    if (from === value) {
      currentRef.current = value;
      hasCompletedFirstRef.current = true;
      setDisplay(value);
      return;
    }

    return runRafTween({
      durationMs: (isFirst ? duration : 0.55) * 1000,
      delayMs: (isFirst ? delay : 0) * 1000,
      onProgress: (t) => {
        const eased = 1 - Math.pow(1 - t, 3);
        const latest = from + (value - from) * eased;
        currentRef.current = latest;
        setDisplay(latest);
      },
      onDone: () => {
        currentRef.current = value;
        hasCompletedFirstRef.current = true;
        setDisplay(value);
      },
    });
  }, [value, skip, delay, duration]);

  const text = decimals > 0 ? display.toFixed(decimals) : String(Math.round(display));
  return (
    <span className={className} style={{ fontVariantNumeric: "tabular-nums" }}>
      {text}
      {suffix}
    </span>
  );
}

/** Watchlist 가로 줄용 미니 추이선 + 끝점 빛나는 점 */
export function WatchlistSparkline({
  values,
  color,
}: {
  values: readonly number[];
  color: string;
}) {
  const reduced = useReducedMotion();
  const uid = useId();
  const w = 66;
  const h = 26;
  const pad = 4;

  const { pathD, endX, endY } = useMemo(() => {
    const arr = values.length >= 2 ? values : [values[0] ?? 50, values[0] ?? 50];
    const min = Math.min(...arr);
    const max = Math.max(...arr);
    const span = Math.max(8, max - min);
    const pts = arr.map((v, i) => {
      const x = pad + (i / (arr.length - 1)) * (w - pad * 2);
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return [x, y] as const;
    });
    const d = pts
      .map(([x, y], i) => (i === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : `L ${x.toFixed(1)} ${y.toFixed(1)}`))
      .join(" ");
    const last = pts[pts.length - 1];
    return { pathD: d, endX: last[0], endY: last[1] };
  }, [values]);

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className={styles.watchSpark} aria-hidden="true">
      <defs>
        <filter id={`glow-${uid}`} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="2.2" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <motion.path
        d={pathD}
        fill="none"
        stroke={color}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduced ? false : { pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: reduced ? 0 : 0.7, ease: [0.16, 1, 0.3, 1] }}
      />
      <circle cx={endX} cy={endY} r="3.4" fill={color} filter={`url(#glow-${uid})`} />
      <circle cx={endX} cy={endY} r="1.6" fill="#ffffff" />
    </svg>
  );
}

/** AI 사전 예측(60분 안 위험 구간 진입 가능성) 굴뚝 수 반원 게이지 */
export function ImminentRiskGauge({
  imminentCount,
  highCount,
  midCount,
  lowCount,
  onClickFilter,
}: {
  imminentCount: number;
  totalApplied?: number;
  highCount: number;
  midCount: number;
  lowCount: number;
  onClickFilter?: () => void;
}) {
  const reduced = useReducedMotion();
  const skip = !!reduced || isEffectsDisabled() || import.meta.env.MODE === "test";
  const uid = useId();

  const cx = 130;
  const cy = 122;
  const r = 92;
  const targetRatio = Math.min(1, Math.max(0, imminentCount / 10));
  const arcLen = Math.PI * r;

  const [liveRatio, setLiveRatio] = useState(skip ? targetRatio : 0);
  const liveRatioRef = useRef(skip ? targetRatio : 0);
  const targetRatioRef = useRef(targetRatio);
  targetRatioRef.current = targetRatio;
  const hasSweptRef = useRef(skip);

  useEffect(() => {
    if (skip) {
      hasSweptRef.current = true;
      liveRatioRef.current = targetRatio;
      setLiveRatio(targetRatio);
      return;
    }

    if (!hasSweptRef.current) {
      liveRatioRef.current = 0;
      setLiveRatio(0);
      return runRafTween({
        durationMs: 1450,
        delayMs: 160,
        onProgress: (progress) => {
          const next = computeRpmSweepRatio(targetRatioRef.current, progress);
          liveRatioRef.current = next;
          setLiveRatio(next);
        },
        onDone: () => {
          hasSweptRef.current = true;
          liveRatioRef.current = targetRatioRef.current;
          setLiveRatio(targetRatioRef.current);
        },
      });
    }

    const from = liveRatioRef.current;
    if (Math.abs(from - targetRatio) < 0.001) {
      liveRatioRef.current = targetRatio;
      setLiveRatio(targetRatio);
      return;
    }
    return runRafTween({
      durationMs: 550,
      onProgress: (t) => {
        const eased = 1 - Math.pow(1 - t, 3);
        const latest = from + (targetRatio - from) * eased;
        liveRatioRef.current = latest;
        setLiveRatio(latest);
      },
      onDone: () => {
        liveRatioRef.current = targetRatio;
        setLiveRatio(targetRatio);
      },
    });
  }, [targetRatio, skip]);

  const handle = gaugeArcPoint(cx, cy, r, liveRatio);
  const needleTip = gaugeArcPoint(cx, cy, r - 16, liveRatio);
  const perpX = Math.sin(handle.angleRad);
  const perpY = Math.cos(handle.angleRad);
  const needleBaseHalf = 4.2;
  const tailLen = 6;
  const tailX = cx - tailLen * Math.cos(handle.angleRad);
  const tailY = cy + tailLen * Math.sin(handle.angleRad);
  const needlePoints = [
    `${needleTip.x.toFixed(1)},${needleTip.y.toFixed(1)}`,
    `${(cx + perpX * needleBaseHalf).toFixed(1)},${(cy + perpY * needleBaseHalf).toFixed(1)}`,
    `${tailX.toFixed(1)},${tailY.toFixed(1)}`,
    `${(cx - perpX * needleBaseHalf).toFixed(1)},${(cy - perpY * needleBaseHalf).toFixed(1)}`,
  ].join(" ");

  const inRedline = liveRatio >= 0.84;
  const arcPath = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  const redlineStart = gaugeArcPoint(cx, cy, r + 15, 0.82);
  const redlineEnd = gaugeArcPoint(cx, cy, r + 15, 1);
  const redlineArc = `M ${redlineStart.x.toFixed(1)} ${redlineStart.y.toFixed(1)} A ${r + 15} ${r + 15} 0 0 1 ${redlineEnd.x.toFixed(1)} ${redlineEnd.y.toFixed(1)}`;

  const ticks = useMemo(
    () =>
      Array.from({ length: 11 }, (_, i) => {
        const t = i / 10;
        const inner = gaugeArcPoint(cx, cy, r - 23, t);
        const outer = gaugeArcPoint(cx, cy, r - 16, t);
        return { i, t, inner, outer, red: i >= 9 };
      }),
    [],
  );

  return (
    <div className={styles.gaugeBody}>
      <div className={styles.gaugeHeadline}>
        <AnimatedNumber value={imminentCount} fromZero delay={0.22} duration={0.95} className={styles.gaugeBigNum} />
        <span className={styles.gaugeUnit}>곳</span>
      </div>

      <div className={styles.gaugeSvgWrap}>
        <svg viewBox="0 0 260 140" className={styles.gaugeSvg} role="img" aria-label={`AI 사전 예측 ${imminentCount}곳`}>
          <defs>
            <pattern
              id={`hatch-gauge-${uid}`}
              width="7"
              height="7"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(42)"
            >
              <line x1="0" y1="0" x2="0" y2="7" stroke="var(--border-strong)" strokeWidth="2.4" />
            </pattern>
            <linearGradient id={`grad-gauge-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#1b6f53" />
              <stop offset="55%" stopColor="#3fbf93" />
              <stop offset="100%" stopColor="#52e59f" />
            </linearGradient>
            <filter id={`handle-glow-${uid}`} x="-80%" y="-80%" width="260%" height="260%">
              <feGaussianBlur stdDeviation="4" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* 빈 부분: 테마 대응 베이스 + 사선 빗금 */}
          <path d={arcPath} fill="none" stroke="var(--panel-elevated)" strokeWidth="26" strokeLinecap="round" />
          <path d={arcPath} fill="none" stroke={`url(#hatch-gauge-${uid})`} strokeWidth="24" strokeLinecap="round" />

          {/* 오른쪽 끝 RPM 레드라인 구간 표시 */}
          <path
            d={redlineArc}
            fill="none"
            stroke="var(--lv-risk)"
            strokeWidth="3.2"
            strokeLinecap="round"
            opacity={inRedline ? 0.92 : 0.36}
          />

          {/* 안쪽 11개 RPM 눈금 (바늘이 지나가며 점등) */}
          <g aria-hidden="true">
            {ticks.map((tk) => {
              const lit = tk.t <= liveRatio + 0.015;
              const stroke = lit ? (tk.red ? "var(--lv-risk)" : "#3fbf93") : "var(--border-strong)";
              return (
                <line
                  key={tk.i}
                  x1={tk.inner.x}
                  y1={tk.inner.y}
                  x2={tk.outer.x}
                  y2={tk.outer.y}
                  stroke={stroke}
                  strokeWidth={tk.i % 5 === 0 ? "2.4" : "1.6"}
                  strokeLinecap="round"
                  opacity={lit ? 0.95 : 0.45}
                />
              );
            })}
          </g>

          {/* 채워지는 호 (바늘·손잡이와 프레임 단위 동기화) */}
          <path
            d={arcPath}
            fill="none"
            stroke={`url(#grad-gauge-${uid})`}
            strokeWidth="26"
            strokeLinecap="round"
            strokeDasharray={arcLen}
            strokeDashoffset={arcLen * (1 - liveRatio)}
            opacity={liveRatio > 0.005 ? 1 : 0}
          />

          {/* 자동차 계기판 스타일 회전 바늘 + 중심 허브 */}
          <g aria-hidden="true">
            <polygon
              points={needlePoints}
              fill={inRedline ? "var(--lv-risk)" : "var(--text)"}
              opacity="0.88"
            />
            <circle cx={cx} cy={cy} r="7.5" fill="var(--panel-solid)" stroke="var(--border-strong)" strokeWidth="2.2" />
            <circle cx={cx} cy={cy} r="3.4" fill={inRedline ? "var(--lv-risk)" : "#3fbf93"} />
          </g>

          {/* 끝점 흰 손잡이 (호를 따라 끝까지 훑고 복귀) */}
          <g aria-hidden="true">
            <circle cx={handle.x} cy={handle.y} r="10.5" fill="#ffffff" filter={`url(#handle-glow-${uid})`} />
            <circle cx={handle.x} cy={handle.y} r="4.5" fill={inRedline ? "var(--lv-risk)" : "#3fbf93"} />
          </g>
        </svg>
      </div>

      <div className={styles.gaugeGradesBox}>
        <div className={styles.gaugeGradesHeading}>진입 가능성 등급</div>
        <div className={styles.gaugeGrades}>
          <span className={styles.gradeItem}>
            <span className={styles.gradeLabel}>
              <span className={styles.gradeDot} style={{ background: "var(--lv-risk)" }} />
              높음
            </span>
            <strong><AnimatedNumber value={highCount} fromZero delay={0.34} duration={0.75} /></strong>
          </span>
          <span className={styles.gradeItem}>
            <span className={styles.gradeLabel}>
              <span className={styles.gradeDot} style={{ background: "var(--lv-warn)" }} />
              보통
            </span>
            <strong><AnimatedNumber value={midCount} fromZero delay={0.42} duration={0.75} /></strong>
          </span>
          <span className={styles.gradeItem}>
            <span className={styles.gradeLabel}>
              <span className={styles.gradeDot} style={{ background: "var(--accent)" }} />
              낮음
            </span>
            <strong><AnimatedNumber value={lowCount} fromZero delay={0.5} duration={0.75} /></strong>
          </span>
        </div>
      </div>

      {onClickFilter && (
        <button type="button" className={styles.gaugeFootLink} onClick={onClickFilter}>
          {imminentCount > 0 ? `AI 사전 예측 ${imminentCount}곳 보기 →` : "전체 예측 보기 →"}
        </button>
      )}
    </div>
  );
}

const PERIOD_LABEL: Record<PeriodWindow, string> = {
  "6h": "6시간",
  "12h": "12시간",
  "24h": "24시간",
  "7d": "7일",
  "30d": "30일",
  all: "전체",
};
/** 첫 화면(하루치 자료만 있음) 기본 기간. 굴뚝 이력을 받는 상세·추세는 7일·30일을 더 준다 */
export const DAY_PERIODS: readonly PeriodWindow[] = ["6h", "12h", "24h"];
export const HISTORY_PERIODS: readonly PeriodWindow[] = ["6h", "12h", "24h", "7d", "30d"];

interface ChartSlotMeta {
  label: string;
  date: string;
}

interface ChartSeriesSpec {
  id: string;
  label: string;
  color: string;
  values: Array<number | null>;
  notes: Array<string | null>;
  raws?: Array<Raw>;
  limit?: Raw;
  forecastRatio: number | null;
}

export interface PollutantTrendChartProps {
  site: Site;
  stackCode: string;
  day: DayData;
  slot: number;
  forecastPair?: { nox: StackForecast | null; sox: StackForecast | null };
  variant?: "emerald" | "surface";
  defaultPeriod?: PeriodWindow;
  /** 기간 버튼(기본 6·12·24시간). 굴뚝 이력(/api/series)을 쓰는 곳은 HISTORY_PERIODS */
  periods?: readonly PeriodWindow[];
  defaultPollutant?: PollutantMode;
  height?: number;
  onOpenDetail?: () => void;
  /** 이 굴뚝이 실제로 측정하는 추가 물질 목록(비어 있거나 생략하면 칩 줄을 그리지 않는다) */
  extraItems?: readonly ExtraItem[];
  /** 현재 보고 있는 추가 물질(null이면 NOx·SOx) */
  activeExtra?: ExtraItem | null;
  /** 추가 물질 선택(null이면 NOx·SOx로 복귀) */
  onSelectExtra?: (item: ExtraItem | null) => void;
  /** 선택된 추가 물질 시계열 */
  extraSeries?: ExtraItemSeries | null;
  /** 추가 물질 불러오기 상태 */
  extraStatus?: ExtraSeriesStatus;
  /** 추가 물질 불러오기 실패 시 재시도 */
  onRetryExtra?: () => void;
  /** NOx 선 색 재정의(미지정 시 그래프 설정 → 기본 #4C9AFF) */
  noxColor?: string;
  /** SOx 선 색 재정의(미지정 시 그래프 설정 → 기본 #B48CFF) */
  soxColor?: string;
  /** 추가 물질 선 색(기본 var(--extra-item)) */
  extraColor?: string;
  /** 상세 팝업처럼 바깥 헤더에 이미 사업장·굴뚝명이 있을 때 그래프 위 중복 표기를 숨긴다 */
  hideSiteName?: boolean;
}

/**
 * NOx(#4C9AFF) · SOx(#B48CFF) 고정색 추세 차트 + 굴뚝 상세·추세용 추가 물질 보기:
 * - 토글 [NOx | SOx | 둘 다] (기본 NOx) + (해당 굴뚝만) 다른 물질 칩 줄
 * - 기간 탭 6시간·12시간·24시간(+ 이력이 있으면 7일·30일, 선택 밑줄)
 * - 세로축 평소 0~150%, 넘으면 300%까지만 늘림(넘는 값은 맨 위에 붙이고 숫자는 실제 값)
 * - 사선 빗금 패턴 채우기 + 두 시점 세로 강조 띠 + 어두운 비교 툴팁 카드
 * - '지금' 세로선 오른쪽 배경 4% 밝게 + 점선 1시간 예측 + 옅은 신뢰 띠 (NOx·SOx만)
 * - 90%("위험 90") · 100%("초과 100") 기준선 + 겹치지 않는 끝점 라벨
 */
export function PollutantTrendChart({
  site,
  stackCode,
  day,
  slot,
  forecastPair,
  variant = "emerald",
  defaultPeriod = "12h",
  periods = DAY_PERIODS,
  defaultPollutant = "nox",
  height = 216,
  onOpenDetail,
  extraItems,
  activeExtra = null,
  onSelectExtra,
  extraSeries = null,
  extraStatus = "idle",
  onRetryExtra,
  noxColor,
  soxColor,
  extraColor,
  hideSiteName = false,
}: PollutantTrendChartProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const { style: cs, theme } = useActiveStyle();
  const dflt = defaultsFor(theme);
  const [period, setPeriod] = useState<PeriodWindow>(defaultPeriod);
  const [mode, setMode] = useState<PollutantMode>(defaultPollutant);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const isMobile = useMediaQuery(MOBILE_CHART_QUERY);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState<number>(320);

  useEffect(() => {
    if (!isMobile) return;
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setStageWidth(Math.round(w));
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isMobile]);

  const stackKey = `${site.id}:${stackCode}`;
  const isViewingExtra = activeExtra !== null;
  const resolvedNoxColor = noxColor ?? cs.noxColor ?? NOX_COLOR;
  const resolvedSoxColor = soxColor ?? cs.soxColor ?? SOX_COLOR;
  const resolvedExtraColor = extraColor ?? cs.extraColor ?? EXTRA_DEFAULT_COLOR;
  const hasExtraChips = Boolean(extraItems && extraItems.length > 0 && onSelectExtra);

  const noxSoxPoints = useMemo(
    () => buildPollutantPoints(day, stackKey, slot, period),
    [day, stackKey, slot, period],
  );

  const targetSlotMs =
    day.times.length > 0 ? day.times[Math.min(slot, day.times.length - 1)] ?? null : null;

  const extraPoints = useMemo(
    () => (isViewingExtra && extraSeries ? buildExtraItemPoints(extraSeries, targetSlotMs, period) : []),
    [isViewingExtra, extraSeries, targetSlotMs, period],
  );

  // NOx 데이터가 전부 없으면 SOx를 보여 줄 수 있도록 안내하되 기본 선택은 규칙대로 NOx 유지
  const hasNox = useMemo(() => noxSoxPoints.some((p) => p.nox !== null), [noxSoxPoints]);
  const hasSox = useMemo(() => noxSoxPoints.some((p) => p.sox !== null), [noxSoxPoints]);

  const showNox = !isViewingExtra && (mode === "nox" || mode === "both");
  const showSox = !isViewingExtra && (mode === "sox" || mode === "both");

  const fcForecastNox = !isViewingExtra ? (forecastPair?.nox?.pred_ratio_60m ?? null) : null;
  const fcForecastSox = !isViewingExtra ? (forecastPair?.sox?.pred_ratio_60m ?? null) : null;

  // 일반화된 시계열 슬롯·시리즈 목록
  const slotMetas = useMemo<ChartSlotMeta[]>(() => {
    if (isViewingExtra) return extraPoints.map((p) => ({ label: p.label, date: p.date }));
    return noxSoxPoints.map((p) => ({ label: p.label, date: p.date }));
  }, [isViewingExtra, extraPoints, noxSoxPoints]);

  const activeSeries = useMemo<ChartSeriesSpec[]>(() => {
    if (isViewingExtra) {
      if (!extraSeries || extraPoints.length === 0) return [];
      return [
        {
          id: activeExtra,
          label: ITEM_META[activeExtra].chipLabel,
          color: resolvedExtraColor,
          values: extraPoints.map((p) => p.ratio),
          notes: extraPoints.map((p) => p.note),
          raws: extraPoints.map((p) => p.raw),
          limit: extraSeries.limit,
          forecastRatio: null,
        },
      ];
    }
    const list: ChartSeriesSpec[] = [];
    if (showNox) {
      list.push({
        id: "nox",
        label: "NOx",
        color: resolvedNoxColor,
        values: noxSoxPoints.map((p) => p.nox),
        notes: noxSoxPoints.map((p) => p.noxNote ?? null),
        forecastRatio: fcForecastNox,
      });
    }
    if (showSox) {
      list.push({
        id: "sox",
        label: "SOx",
        color: resolvedSoxColor,
        values: noxSoxPoints.map((p) => p.sox),
        notes: noxSoxPoints.map((p) => p.soxNote ?? null),
        forecastRatio: fcForecastSox,
      });
    }
    return list;
  }, [
    isViewingExtra,
    activeExtra,
    extraSeries,
    extraPoints,
    resolvedNoxColor,
    resolvedSoxColor,
    resolvedExtraColor,
    showNox,
    showSox,
    noxSoxPoints,
    fcForecastNox,
    fcForecastSox,
  ]);

  const noxSoxHeadline = useMemo(() => pickHeadlineReading(noxSoxPoints, mode), [noxSoxPoints, mode]);
  const extraLatestVal = useMemo(() => {
    for (let i = extraPoints.length - 1; i >= 0; i--) {
      if (extraPoints[i].ratio !== null) return extraPoints[i].ratio;
    }
    return null;
  }, [extraPoints]);

  const latestVal = isViewingExtra ? extraLatestVal : noxSoxHeadline.value;

  const primarySeriesId: string = isViewingExtra
    ? activeExtra
    : (noxSoxHeadline.pollutant ?? (mode === "sox" || (!hasNox && hasSox) ? "sox" : "nox"));
  const primarySeries =
    activeSeries.find((s) => s.id === primarySeriesId) ?? activeSeries[0] ?? null;

  const firstValidIdx = useMemo(() => {
    if (!primarySeries) return 0;
    const found = primarySeries.values.findIndex((v) => v !== null);
    return found >= 0 ? found : 0;
  }, [primarySeries]);

  const isHovering = hoverIdx !== null && slotMetas[hoverIdx] !== undefined;
  const hoveredMeta = isHovering ? slotMetas[hoverIdx] : null;
  const valStart = primarySeries ? (primarySeries.values[firstValidIdx] ?? null) : null;
  const valHoverPrimary =
    isHovering && primarySeries ? (primarySeries.values[hoverIdx] ?? null) : null;
  const hoverDelta =
    isHovering && valStart !== null && valHoverPrimary !== null && hoverIdx !== firstValidIdx
      ? valHoverPrimary - valStart
      : null;

  // 차트 좌표 계산 (모바일 <=640px는 실제 표시 폭과 1:1 viewBox를 사용해 SVG 글씨 실측 12px 이상 보장)
  const W = isMobile ? Math.max(292, stageWidth) : 640;
  const H = isMobile ? Math.max(height, 212) : height;
  const padL = isMobile ? 38 : 38;
  const padR = isMobile ? 84 : 98;
  const padT = isMobile ? 26 : 22;
  const padB = isMobile ? 26 : 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  // 예측 구간 폭: NOx·SOx 둘 다 null이거나 추가 물질 보기면 +1h 영역을 생략하고 실측 선을 끝까지 넓힌다
  const hasForecast = !isViewingExtra && (fcForecastNox !== null || fcForecastSox !== null);
  const forecastRatioW = hasForecast ? (isMobile ? 0.2 : 0.14) : 0;
  const actualW = plotW * (1 - forecastRatioW);
  const nowX = padL + actualW;
  const forecastEndX = padL + plotW;

  // 세로축: 평소 0~150%, 넘으면 300%까지만 늘린다(12-08, ▲ 표시는 뺐다)
  const maxYVal = useMemo(
    () =>
      chartYMax([
        ...activeSeries.flatMap((s) => s.values),
        ...activeSeries.map((s) => s.forecastRatio),
      ]),
    [activeSeries],
  );

  const xAt = (i: number) =>
    slotMetas.length <= 1 ? padL : padL + (i / (slotMetas.length - 1)) * actualW;
  const yAt = (v: number) => padT + plotH - (Math.min(maxYVal, Math.max(0, v)) / maxYVal) * plotH;

  const seriesGeoms = useMemo(
    () =>
      activeSeries.map((s) => ({
        series: s,
        geom: seriesSegments(s.values, xAt, yAt, padT + plotH, cs.smooth),
      })),
    [activeSeries, slotMetas.length, maxYVal, H, W, actualW, cs.smooth],
  );

  const primaryGeom =
    seriesGeoms.find((g) => g.series.id === primarySeries?.id)?.geom ?? seriesGeoms[0]?.geom ?? null;

  // 끝점 직접 라벨 겹침 해소 (넉넉한 26px 간격 + 연결선용 원본 좌표 보존)
  const endLabels = useMemo(() => {
    const raw: Array<{ id: string; text: string; color: string; rawY: number }> = [];
    const dotXById: Record<string, number> = {};
    for (const { series, geom } of seriesGeoms) {
      if (!geom.last) continue;
      const val = series.forecastRatio ?? geom.last.v;
      const y = series.forecastRatio !== null ? yAt(series.forecastRatio) : geom.last.y;
      dotXById[series.id] = series.forecastRatio !== null ? forecastEndX : geom.last.x;
      raw.push({
        id: series.id,
        text: `${series.label} ${Math.round(val)}%`,
        color: series.color,
        rawY: y,
      });
    }
    return resolveNonOverlappingLabels(raw, isMobile ? 24 : 26, padT + 10, padT + plotH - 10).map((lbl) => ({
      ...lbl,
      dotX: dotXById[lbl.id] ?? forecastEndX,
    }));
  }, [seriesGeoms, maxYVal, H, W, forecastEndX, isMobile, padT, plotH]);

  const y90 = yAt(90);
  const y100 = yAt(100);
  const longPeriod = isLongPeriod(period);
  const xTickIndices = useMemo(() => {
    if (slotMetas.length <= 1) return [0];
    const steps = isMobile ? (W < 312 ? 2 : 3) : 4;
    return Array.from(
      new Set(
        Array.from({ length: steps + 1 }, (_, k) =>
          Math.round((k / steps) * (slotMetas.length - 1)),
        ),
      ),
    );
  }, [slotMetas.length, isMobile, W]);

  // 긴 기간 눈금: 날짜가 겹치면(이력이 하루 남짓) 날짜+시각, 아니면 날짜만
  const tickDatesRepeat = useMemo(() => {
    const ds = xTickIndices.map((i) => slotMetas[i]?.date);
    return new Set(ds).size < ds.length;
  }, [xTickIndices, slotMetas]);
  const tickText = (pt: ChartSlotMeta) =>
    longPeriod ? (tickDatesRepeat ? `${pt.date} ${pt.label}` : pt.date) : pt.label;

  // 빈 구간(12-09): 공단이 안 보낸 칸이 이어지면 옅은 띠 + '미수신', 앞뒤 값이 있으면 점선으로 잇는다
  const gapRuns = useMemo(
    () => missingRunsForValues(activeSeries.map((s) => s.values)),
    [activeSeries],
  );
  const slotW = slotMetas.length > 1 ? actualW / (slotMetas.length - 1) : actualW;
  const bridgeOf = (series: ChartSeriesSpec, from: number, to: number) => {
    const a = series.values[from - 1];
    const b = series.values[to + 1];
    if (a === null || a === undefined || b === null || b === undefined) return null;
    return { x1: xAt(from - 1), y1: yAt(a), x2: xAt(to + 1), y2: yAt(b) };
  };

  const hoverX = isHovering ? xAt(hoverIdx) : null;
  const hoverPct = hoverX !== null ? (hoverX / W) * 100 : 38;
  const tooltipOnLeft = hoverPct > 50;
  const tooltipLeftPct = Math.min(54, Math.max(8, hoverPct));
  const tooltipRightPct = Math.min(56, Math.max(18, 100 - hoverPct));

  const hoverHasContent =
    isHovering &&
    activeSeries.some((s) => (s.values[hoverIdx] ?? null) !== null || Boolean(s.notes[hoverIdx]));

  const isEmerald = variant === "emerald";
  const isLightSurface = !isEmerald && theme === "light";
  const labelAnchorX = forecastEndX + (isMobile ? 9 : 14);
  const endLabelPillW = isMobile ? 74 : 80;

  // 그래프 설정(ChartStylePanel) 반영: 사용자가 기본값에서 바꾼 항목은 즉시 적용, 미변경 항목은 벤토 기본 비율·질감 유지
  const customLineWidth = cs.lineWidth !== dflt.lineWidth ? cs.lineWidth : (isEmerald ? 3.2 : 2.6);
  const customLineGlow = cs.lineGlow !== dflt.lineGlow ? cs.lineGlow : 0;
  const hatchStroke = cs.areaColor
    ? cs.areaColor
    : isEmerald
      ? "rgba(255,255,255,0.28)"
      : isViewingExtra
        ? resolvedExtraColor
        : (primarySeries?.color ?? resolvedNoxColor);
  const hatchOpacity =
    cs.areaOpacity !== dflt.areaOpacity
      ? cs.areaOpacity
      : cs.areaColor
        ? 0.28
        : isEmerald
          ? undefined
          : isViewingExtra
            ? 0.2
            : 0.24;
  const customGapColor =
    cs.gapLineColor !== null && cs.gapLineColor !== dflt.gapLineColor ? cs.gapLineColor : null;
  const customGapWidth = cs.gapLineWidth !== dflt.gapLineWidth ? cs.gapLineWidth : 1.6;
  const customGapOpacity = cs.gapLineOpacity !== dflt.gapLineOpacity ? cs.gapLineOpacity : 0.55;
  const customGapFillOpacity = cs.gapFillOpacity !== dflt.gapFillOpacity ? cs.gapFillOpacity : null;
  const customZoneColor =
    cs.zoneColor !== null && cs.zoneColor !== dflt.zoneColor ? cs.zoneColor : null;
  const customZoneOpacity = cs.zoneOpacity !== dflt.zoneOpacity ? cs.zoneOpacity : null;
  const customLevelOpacity = cs.levelLineOpacity !== dflt.levelLineOpacity ? cs.levelLineOpacity : undefined;
  const levelStrokeExceed =
    cs.levelExceedColor ?? (isEmerald ? "rgba(255,255,255,0.52)" : "rgba(225,29,116,0.55)");
  const levelStrokeRisk =
    cs.levelRiskColor ?? (isEmerald ? "rgba(255,255,255,0.36)" : "rgba(224,75,53,0.5)");
  const levelDash = cs.levelLinesDashed ? "4 4" : undefined;
  const customTextColor =
    cs.textColor !== null && cs.textColor !== dflt.textColor ? cs.textColor : undefined;
  const customCrosshairColor =
    cs.crosshairColor !== null && cs.crosshairColor !== dflt.crosshairColor ? cs.crosshairColor : null;
  const customDotR = cs.dotR !== dflt.dotR ? cs.dotR : 4.8;
  const customDotGlow = cs.dotGlow !== dflt.dotGlow ? cs.dotGlow : 0;
  const customDotStroke =
    cs.dotStrokeColor !== null && cs.dotStrokeColor !== dflt.dotStrokeColor ? cs.dotStrokeColor : null;
  const showInnerBackdrop =
    cs.innerColor !== null ||
    (!isEmerald && (cs.innerOpacity !== dflt.innerOpacity || cs.innerRadius !== dflt.innerRadius));
  const yTicks = chartYTicks(maxYVal);

  const extraStateOverlay =
    isViewingExtra &&
    (extraStatus === "loading" ||
      extraStatus === "error" ||
      extraStatus === "empty" ||
      (extraStatus === "ready" && extraPoints.length === 0));

  const svgAriaLabel = isViewingExtra
    ? `${site.name} ${ITEM_META[activeExtra].longName} 참고 추세 차트`
    : `${site.name} NOx SOx 추세 차트`;

  return (
    <div className={isEmerald ? styles.emeraldChartCard : styles.surfaceChartCard}>
      {/* 상단: 제목·현재 비율 + 물질 토글 (+ 추가 물질 칩) + 기간 탭 */}
      <div className={styles.chartHeader}>
        <div className={styles.chartTitleCol}>
          {(!hideSiteName || onOpenDetail) && (
            <div className={styles.chartKickerRow}>
              {!hideSiteName && (
                <span className={styles.chartKicker}>
                  {site.name} · 굴뚝 {stackCode}
                </span>
              )}
              {onOpenDetail && (
                <button
                  type="button"
                  className={styles.chartOpenBtn}
                  onClick={onOpenDetail}
                  aria-label={`${site.name} 상세 열기`}
                >
                  상세 ↗
                </button>
              )}
            </div>
          )}
          <div className={styles.chartBigRow}>
            {latestVal !== null ? (
              <AnimatedNumber value={latestVal} decimals={1} suffix="%" fromZero={false} className={styles.chartBigNum} />
            ) : (
              <span className={styles.chartBigNum}>—</span>
            )}
            {isViewingExtra ? (
              <span
                className={styles.chartBigSubstance}
                data-extra-item={activeExtra}
                data-emerald={isEmerald ? "true" : "false"}
              >
                <span
                  className={styles.chartBigSubstanceDot}
                  style={{ background: resolvedExtraColor }}
                  aria-hidden="true"
                />
                {ITEM_META[activeExtra].chipLabel}
              </span>
            ) : (
              noxSoxHeadline.pollutant && (
                <span
                  className={styles.chartBigSubstance}
                  data-pollutant={noxSoxHeadline.pollutant}
                  data-emerald={isEmerald ? "true" : "false"}
                >
                  <span
                    className={styles.chartBigSubstanceDot}
                    style={{ background: noxSoxHeadline.pollutant === "sox" ? resolvedSoxColor : resolvedNoxColor }}
                    aria-hidden="true"
                  />
                  {noxSoxHeadline.pollutant === "sox" ? "SOx" : "NOx"}
                </span>
              )
            )}
            {hoverDelta !== null && (
              <span
                className={styles.deltaPill}
                data-dir={hoverDelta >= 0 ? "up" : "down"}
              >
                {hoverDelta >= 0 ? "↗" : "↙"} {Math.abs(hoverDelta).toFixed(1)}%p
              </span>
            )}
          </div>
        </div>

        <div className={styles.chartControlsCol}>
          <div className={hasExtraChips ? styles.substanceControlRow : undefined}>
            {/* 물질 토글: [NOx | SOx | 둘 다] */}
            <div className={styles.pollutantToggle} role="group" aria-label="오염물질 선택">
              {(
                [
                  { key: "nox", label: "NOx", dot: resolvedNoxColor },
                  { key: "sox", label: "SOx", dot: resolvedSoxColor },
                  { key: "both", label: "둘 다", dot: null },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className={styles.pollutantBtn}
                  aria-pressed={!isViewingExtra && mode === opt.key}
                  onClick={() => {
                    if (isViewingExtra) onSelectExtra?.(null);
                    setMode(opt.key);
                    setHoverIdx(null);
                  }}
                >
                  {opt.dot && <span className={styles.pollutantDot} style={{ background: opt.dot }} />}
                  {opt.label}
                </button>
              ))}
            </div>

            {/* 이 굴뚝이 실제로 측정하는 추가 물질이 있을 때만 조용히 표시 */}
            {hasExtraChips && extraItems && (
              <div className={styles.extraChipsWrap} role="group" aria-label="다른 물질">
                <span className={styles.extraDivider} aria-hidden="true" />
                <span className={styles.extraLabel}>다른 물질:</span>
                <div className={styles.extraChipList}>
                  {extraItems.map((item) => {
                    const selected = activeExtra === item;
                    return (
                      <button
                        key={item}
                        type="button"
                        className={styles.extraChipBtn}
                        data-active={selected ? "true" : undefined}
                        aria-pressed={selected}
                        aria-label={`${ITEM_META[item].longName} 보기 (참고용)`}
                        style={
                          selected
                            ? ({ "--extra-chip-color": resolvedExtraColor } as React.CSSProperties)
                            : undefined
                        }
                        onClick={() => {
                          onSelectExtra?.(item);
                          setHoverIdx(null);
                        }}
                      >
                        <span
                          className={styles.pollutantDot}
                          style={{ background: resolvedExtraColor, opacity: selected ? 1 : 0.65 }}
                          aria-hidden="true"
                        />
                        {ITEM_META[item].chipLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 기간 탭: 6시간 · 12시간 · 24시간 (+ 7일 · 30일) */}
          <div className={styles.periodRow}>
            <div className={styles.periodTabs} role="tablist" aria-label="추세 기간">
              {periods.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={period === key}
                  className={styles.periodTab}
                  onClick={() => {
                    setPeriod(key);
                    setHoverIdx(null);
                  }}
                >
                  {PERIOD_LABEL[key]}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 추가 물질 참고용 안내(그래프 오른쪽 위, 차분한 회색) */}
      {isViewingExtra && (
        <div className={styles.extraNoticeRow}>
          <span className={styles.extraRefNotice}>참고용 · 단계 판정에 쓰지 않음</span>
        </div>
      )}

      {/* 본문 SVG 차트 + 호버 시 표시되는 비교 툴팁 (추가 물질 로딩·오류 시 상태 표시) */}
      <div ref={stageRef} className={styles.chartStage}>
        {extraStateOverlay ? (
          <div className={styles.extraStateBox} style={{ minHeight: Math.max(168, height - 16) }} role="status">
            {extraStatus === "loading" && (
              <>
                <span className={styles.extraLoadingBar} aria-hidden="true" />
                <span className={styles.extraStateText}>
                  {ITEM_META[activeExtra].chipLabel} 시계열을 불러오는 중…
                </span>
              </>
            )}
            {extraStatus === "error" && (
              <>
                <span className={styles.extraStateText}>이 물질을 불러오지 못했습니다</span>
                {onRetryExtra && (
                  <button type="button" className={styles.extraRetryBtn} onClick={onRetryExtra}>
                    다시 시도
                  </button>
                )}
              </>
            )}
            {(extraStatus === "empty" || (extraStatus === "ready" && extraPoints.length === 0)) && (
              <span className={styles.extraStateText}>표시할 측정 자료가 없습니다</span>
            )}
          </div>
        ) : (
          <>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className={styles.chartSvg}
              role="img"
              aria-label={svgAriaLabel}
              onMouseLeave={() => setHoverIdx(null)}
              onMouseMove={(e) => {
                if (slotMetas.length <= 1) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = ((e.clientX - rect.left) / rect.width) * W;
                const ratio = Math.min(1, Math.max(0, (relX - padL) / actualW));
                setHoverIdx(Math.round(ratio * (slotMetas.length - 1)));
              }}
            >
              <defs>
                <pattern
                  id={`hatch-${uid}`}
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke={hatchStroke}
                    strokeOpacity={hatchOpacity}
                    strokeWidth="1.6"
                  />
                </pattern>
                <linearGradient id={`band-${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(255,255,255,0.02)" />
                  <stop offset="50%" stopColor="rgba(255,255,255,0.26)" />
                  <stop offset="100%" stopColor="rgba(255,255,255,0.34)" />
                </linearGradient>
              </defs>

              {/* 안쪽 판(그래프 바탕) — 설정에서 바탕 색·진하기·모서리를 바꿨을 때 표시 */}
              {showInnerBackdrop && (
                <rect
                  data-inner=""
                  x={padL}
                  y={padT}
                  width={forecastEndX - padL}
                  height={plotH}
                  rx={cs.innerRadius}
                  fill={cs.innerColor ?? "var(--stage-bg)"}
                  fillOpacity={cs.innerOpacity}
                />
              )}

              {/* 안쪽 가로 눈금선 (설정에서 켰을 때 표시) */}
              {cs.gridOn &&
                yTicks
                  .filter((t) => t > 0)
                  .map((t) => (
                    <line
                      key={`grid-${t}`}
                      data-grid=""
                      x1={padL}
                      y1={yAt(t)}
                      x2={forecastEndX}
                      y2={yAt(t)}
                      stroke={cs.gridColor ?? (isEmerald ? "rgba(255,255,255,0.16)" : "var(--stage-grid)")}
                      strokeOpacity={cs.gridOpacity}
                      strokeWidth="1"
                    />
                  ))}

              {/* '지금' 세로선 오른쪽(예측 영역) — NOx·SOx 예측값이 하나 이상 있을 때만 표시 */}
              {hasForecast && (
                <>
                  <rect
                    data-forecast-zone=""
                    x={nowX}
                    y={padT}
                    width={forecastEndX - nowX}
                    height={plotH}
                    rx="6"
                    fill={
                      isEmerald
                        ? "rgba(255,255,255,0.07)"
                        : isLightSurface
                          ? "rgba(15,23,42,0.085)"
                          : "rgba(255,255,255,0.05)"
                    }
                    stroke={isLightSurface ? "rgba(15,23,42,0.15)" : "none"}
                    strokeWidth={isLightSurface ? 1 : 0}
                  />
                  <line
                    data-forecast-divider=""
                    x1={nowX}
                    y1={padT}
                    x2={nowX}
                    y2={padT + plotH}
                    stroke={
                      isEmerald
                        ? "rgba(255,255,255,0.38)"
                        : isLightSurface
                          ? "rgba(15,23,42,0.48)"
                          : "rgba(255,255,255,0.24)"
                    }
                    strokeDasharray="3 3"
                    strokeWidth={isLightSurface ? 1.3 : 1}
                  />
                  <text
                    x={isMobile ? Math.min(W - 4, forecastEndX + 26) : (nowX + forecastEndX) / 2}
                    y={isMobile ? padT - 9 : padT - 7}
                    textAnchor={isMobile ? "end" : "middle"}
                    fill={customTextColor ?? (isLightSurface ? "#475569" : undefined)}
                    className={isEmerald ? styles.svgLabelLight : styles.svgLabelMuted}
                  >
                    지금 → +1h
                  </text>
                </>
              )}

              {/* 초과 구간(100% 이상) 옅은 띠: 기준을 넘은 값이 눈에 띄게 */}
              <rect
                data-zone="exceed"
                x={padL}
                y={padT}
                width={forecastEndX - padL}
                height={Math.max(0, y100 - padT)}
                fill={customZoneColor ?? (isEmerald ? "rgba(90,8,48,0.34)" : "rgba(225,29,116,0.08)")}
                fillOpacity={customZoneOpacity ?? (customZoneColor ? cs.zoneOpacity : undefined)}
              />

              {/* 90% · 100% 기준선 (가로 점선/실선) */}
              {cs.levelLinesOn && (
                <>
                  <line
                    data-level-line="exceed"
                    x1={padL}
                    y1={y100}
                    x2={forecastEndX}
                    y2={y100}
                    stroke={levelStrokeExceed}
                    strokeOpacity={customLevelOpacity}
                    strokeDasharray={levelDash}
                    strokeWidth="1.1"
                  />

                  <line
                    data-level-line="risk"
                    x1={padL}
                    y1={y90}
                    x2={forecastEndX}
                    y2={y90}
                    stroke={levelStrokeRisk}
                    strokeOpacity={customLevelOpacity}
                    strokeDasharray={levelDash}
                    strokeWidth="1"
                  />
                </>
              )}

              {/* 세로축 눈금: 0·50·100·150%, 늘었으면 상한까지 */}
              {yTicks.map((t) => (
                <text
                  key={t}
                  data-axis=""
                  x={padL - 5}
                  y={yAt(t) + 3}
                  textAnchor="end"
                  fill={customTextColor}
                  className={isEmerald ? styles.svgAxisLight : styles.svgAxisMuted}
                >
                  {t}%
                </text>
              ))}

              {/* 바닥 축선 */}
              <line
                x1={padL}
                y1={padT + plotH}
                x2={forecastEndX}
                y2={padT + plotH}
                stroke={isEmerald ? "rgba(255,255,255,0.22)" : "var(--border-strong)"}
                strokeWidth="1"
              />

              {/* 선 아래 사선 빗금 채우기 */}
              {cs.areaOn && primaryGeom?.areaD && (
                <path data-area="" d={primaryGeom.areaD} fill={`url(#hatch-${uid})`} />
              )}

              {/* 빈 구간: 옅은 띠 + '미수신' + 앞뒤 값을 잇는 점선 */}
              {gapRuns.map((g) => {
                const x1 = Math.max(padL, xAt(g.from) - slotW / 2);
                const x2 = Math.min(nowX, xAt(g.to) + slotW / 2);
                const w = x2 - x1;
                return (
                  <g key={`gap-${g.from}`} aria-hidden="true">
                    <rect
                      x={x1}
                      y={padT}
                      width={w}
                      height={plotH}
                      fill={
                        customGapColor ??
                        (customGapFillOpacity !== null
                          ? (isEmerald ? "#000000" : "#7f7f7f")
                          : isEmerald
                            ? "rgba(0,0,0,0.16)"
                            : "rgba(127,127,127,0.08)")
                      }
                      fillOpacity={customGapFillOpacity ?? (customGapColor ? cs.gapFillOpacity : undefined)}
                    />
                    {w >= 44 && (
                      <text
                        x={x1 + w / 2}
                        y={padT + plotH / 2}
                        textAnchor="middle"
                        fill={customTextColor}
                        className={isEmerald ? styles.svgAxisLight : styles.svgAxisMuted}
                      >
                        미수신
                      </text>
                    )}
                    {g.closed &&
                      activeSeries.map((s) => {
                        const b = bridgeOf(s, g.from, g.to);
                        return b ? (
                          <line
                            key={s.id}
                            {...b}
                            stroke={customGapColor ?? s.color}
                            strokeOpacity={customGapOpacity}
                            strokeWidth={customGapWidth}
                            strokeDasharray="3 5"
                          />
                        ) : null;
                      })}
                  </g>
                );
              })}

              {/* 호버 시에만 표시되는 세로 강조 띠 */}
              {cs.crosshairOn && isHovering && hoverX !== null && (
                customCrosshairColor ? (
                  <line
                    data-crosshair=""
                    x1={hoverX}
                    y1={padT + 4}
                    x2={hoverX}
                    y2={padT + plotH}
                    stroke={customCrosshairColor}
                    strokeWidth="1.6"
                    strokeOpacity="0.85"
                  />
                ) : (
                  <rect x={hoverX - 5} y={padT + 6} width="10" height={plotH - 6} rx="4" fill={`url(#band-${uid})`} />
                )
              )}

              {/* 실측 실선 (시리즈 목록 일반화 렌더링) */}
              {seriesGeoms.map(({ series, geom }) =>
                geom.lineD ? (
                  <g key={`line-${series.id}`}>
                    {isEmerald && (
                      <path
                        d={geom.lineD}
                        fill="none"
                        stroke="rgba(6,12,10,0.6)"
                        strokeWidth={Math.max(5.5, customLineWidth + 3.2)}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    <motion.path
                      key={`${series.id}-${stackKey}-${period}`}
                      data-line={series.id}
                      d={geom.lineD}
                      fill="none"
                      stroke={series.color}
                      strokeWidth={customLineWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={
                        customLineGlow > 0
                          ? { filter: `drop-shadow(0 0 ${customLineGlow}px ${series.color})` }
                          : undefined
                      }
                      initial={reduced ? false : { pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: reduced ? 0 : 0.8, ease: [0.16, 1, 0.3, 1] }}
                    />
                  </g>
                ) : null,
              )}

              {/* 앞뒤가 끊겨 혼자 있는 값은 점으로(선으로는 보이지 않는다) */}
              {seriesGeoms.map(({ series, geom }) =>
                geom.dots.map((d) => (
                  <circle
                    key={`dot-${series.id}-${d.i}`}
                    cx={d.x}
                    cy={d.y}
                    r={cs.dotR !== dflt.dotR ? Math.max(2.5, customDotR - 1) : 3.4}
                    fill={series.color}
                    stroke={customDotStroke ?? (isEmerald ? "rgba(10,16,14,0.5)" : "none")}
                    strokeWidth="1.2"
                    style={
                      customDotGlow > 0
                        ? { filter: `drop-shadow(0 0 ${customDotGlow}px ${series.color})` }
                        : undefined
                    }
                  />
                )),
              )}

              {/* 1시간 예측 점선 + 옅은 띠 (NOx / SOx 전용) */}
              {seriesGeoms.map(({ series, geom }) => {
                if (!geom.last || series.forecastRatio === null) return null;
                const fcVal = series.forecastRatio;
                return (
                  <g key={`fc-${series.id}`}>
                    <polygon
                      points={`${geom.last.x},${geom.last.y} ${forecastEndX},${Math.max(padT, yAt(fcVal) - 10)} ${forecastEndX},${Math.min(padT + plotH, yAt(fcVal) + 10)}`}
                      fill={series.color}
                      fillOpacity={isLightSurface ? 0.24 : 0.16}
                    />
                    <line
                      x1={geom.last.x}
                      y1={geom.last.y}
                      x2={forecastEndX}
                      y2={yAt(fcVal)}
                      stroke={series.color}
                      strokeWidth={Math.max(isLightSurface ? 2.4 : 1.8, customLineWidth * 0.88)}
                      strokeDasharray="5 4"
                    />
                    <circle
                      cx={forecastEndX}
                      cy={yAt(fcVal)}
                      r="4.2"
                      fill={series.color}
                      stroke={customDotStroke ?? "#ffffff"}
                      strokeWidth="1.6"
                    />
                  </g>
                );
              })}

              {/* 호버 시에만 표시되는 시점 강조 점 */}
              {isHovering &&
                hoverX !== null &&
                activeSeries.map((s) => {
                  const v = s.values[hoverIdx];
                  if (v === null || v === undefined) return null;
                  return (
                    <circle
                      key={`hover-${s.id}`}
                      data-hover-dot={s.id}
                      cx={hoverX}
                      cy={yAt(v)}
                      r={customDotR}
                      fill={customDotStroke ? s.color : "#ffffff"}
                      stroke={customDotStroke ?? s.color}
                      strokeWidth="2.4"
                      style={
                        customDotGlow > 0
                          ? { filter: `drop-shadow(0 0 ${customDotGlow}px ${s.color})` }
                          : undefined
                      }
                    />
                  );
                })}

              {/* 90% · 100% 기준선 라벨 (곡선 위에 배경 캡슐과 함께 올려 글자 침범 방지) */}
              {cs.levelLinesOn && (
                <g aria-hidden="true">
                  <rect
                    x={padL + 4}
                    y={isMobile ? y100 - 18 : y100 - 15}
                    width={isMobile ? 54 : 48}
                    height={isMobile ? 16 : 13}
                    rx="4"
                    fill={isEmerald ? "rgba(10,16,14,0.56)" : "var(--panel-solid)"}
                    fillOpacity={isEmerald ? "0.78" : "0.88"}
                  />
                  <text
                    x={padL + 8}
                    y={isMobile ? y100 - 6 : y100 - 5}
                    textAnchor="start"
                    fill={cs.levelExceedColor ?? undefined}
                    className={isEmerald ? styles.svgRefLight : styles.svgRefExceed}
                  >
                    초과 100
                  </text>
                  <rect
                    x={padL + 4}
                    y={y90 + 2}
                    width={isMobile ? 50 : 44}
                    height={isMobile ? 16 : 13}
                    rx="4"
                    fill={isEmerald ? "rgba(10,16,14,0.56)" : "var(--panel-solid)"}
                    fillOpacity={isEmerald ? "0.78" : "0.88"}
                  />
                  <text
                    x={padL + 8}
                    y={isMobile ? y90 + 14 : y90 + 12}
                    textAnchor="start"
                    fill={cs.levelRiskColor ?? undefined}
                    className={isEmerald ? styles.svgRefLight : styles.svgRefRisk}
                  >
                    위험 90
                  </text>
                </g>
              )}

              {/* 선 끝 직접 라벨 (간격 확보 · 예측 끝점에만 짧은 연결선 표시) */}
              {endLabels.map((lbl) => {
                const hasForecastEnd = hasForecast && lbl.dotX >= forecastEndX - 2;
                return (
                  <g key={lbl.id}>
                    {hasForecastEnd && (
                      <line
                        x1={lbl.dotX + 5}
                        y1={lbl.rawY}
                        x2={labelAnchorX - 4}
                        y2={lbl.y}
                        stroke={lbl.color}
                        strokeOpacity="0.75"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                      />
                    )}
                    <g transform={`translate(${labelAnchorX}, ${lbl.y})`}>
                      <rect
                        x="-4"
                        y={isMobile ? -10 : -9.5}
                        width={endLabelPillW}
                        height={isMobile ? 20 : 19}
                        rx="6"
                        fill={isEmerald ? "rgba(10,12,14,0.8)" : "var(--panel-solid)"}
                        stroke={lbl.color}
                        strokeOpacity={isEmerald ? "0.48" : "0.55"}
                        strokeWidth="1"
                      />
                      <text x={isMobile ? 2 : 3} y={isMobile ? 4.5 : 4} fill={lbl.color} className={styles.svgEndLabel}>
                        {lbl.text}
                      </text>
                    </g>
                  </g>
                );
              })}

              {/* X축 시각 눈금 */}
              {xTickIndices.map((idx) => {
                const pt = slotMetas[idx];
                if (!pt) return null;
                return (
                  <text
                    key={idx}
                    data-axis=""
                    x={xAt(idx)}
                    y={H - 6}
                    textAnchor="middle"
                    fill={customTextColor}
                    className={isEmerald ? styles.svgAxisLight : styles.svgAxisMuted}
                  >
                    {tickText(pt)}
                  </text>
                );
              })}
            </svg>

            {/* 호버 시에만 표시되는 시점 상세 툴팁 (재마운트·겹침·라이트모드 대비 깨짐 방지) */}
            {isHovering && hoveredMeta && hoverHasContent && (
              <div
                className={styles.compareTooltip}
                data-side={tooltipOnLeft ? "left" : "right"}
                data-light-surface={isLightSurface ? "true" : undefined}
                style={
                  {
                    "--tip-left": `${tooltipLeftPct.toFixed(1)}%`,
                    "--tip-right": `${tooltipRightPct.toFixed(1)}%`,
                  } as React.CSSProperties
                }
              >
                <div className={styles.tooltipRow}>
                  <span className={styles.tooltipTime}>
                    {longPeriod ? `${hoveredMeta.date} ${hoveredMeta.label}` : hoveredMeta.label}
                  </span>
                  {hoverDelta !== null && (
                    <span className={styles.tooltipDeltaChip} data-pos={hoverDelta >= 0 ? "true" : "false"}>
                      {hoverDelta >= 0 ? "+" : ""}{hoverDelta.toFixed(1)}%p
                    </span>
                  )}
                </div>
                {activeSeries.map((s) => {
                  const val = s.values[hoverIdx] ?? null;
                  const note = s.notes[hoverIdx] ?? null;
                  if (val === null && !note) return null;
                  const rawPair =
                    isViewingExtra && s.raws
                      ? formatExtraRawPair(s.raws[hoverIdx] ?? null, s.limit ?? null)
                      : null;
                  return (
                    <div key={s.id} className={styles.tooltipSeriesBlock}>
                      <div className={styles.tooltipRow}>
                        <span className={styles.tooltipSeriesName}>
                          <span className={styles.tooltipDot} style={{ background: s.color }} aria-hidden="true" />
                          <span>{s.label}</span>
                        </span>
                        {val !== null ? (
                          <strong className={styles.tooltipVal}>{val.toFixed(1)}%</strong>
                        ) : (
                          <span className={styles.tooltipMissing}>{note}</span>
                        )}
                      </div>
                      {rawPair && (
                        <div className={styles.tooltipRawMeta}>{rawPair}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
