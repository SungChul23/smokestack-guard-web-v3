// 옵시디언 벤토 관제용 애니메이션 차트·게이지·카운트업 컴포넌트
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { DayData, Site } from "../../data/model";
import type { StackForecast } from "../../forecast/types";
import {
  buildPollutantPoints,
  chartYMax,
  chartYTicks,
  isLongPeriod,
  missingRuns,
  seriesSegments,
  computeRpmSweepRatio,
  gaugeArcPoint,
  resolveNonOverlappingLabels,
  type PeriodWindow,
} from "./bentoLogic";
import { useMediaQuery } from "../../agent/useMediaQuery";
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
            <span className={styles.gradeDot} style={{ background: "var(--lv-risk)" }} />
            높음 <strong><AnimatedNumber value={highCount} fromZero delay={0.34} duration={0.75} /></strong>
          </span>
          <span className={styles.gradeItem}>
            <span className={styles.gradeDot} style={{ background: "var(--lv-warn)" }} />
            보통 <strong><AnimatedNumber value={midCount} fromZero delay={0.42} duration={0.75} /></strong>
          </span>
          <span className={styles.gradeItem}>
            <span className={styles.gradeDot} style={{ background: "var(--accent)" }} />
            낮음 <strong><AnimatedNumber value={lowCount} fromZero delay={0.5} duration={0.75} /></strong>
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
}

/**
 * NOx(#4C9AFF) · SOx(#B48CFF) 고정색 추세 차트:
 * - 토글 [NOx | SOx | 둘 다] (기본 NOx)
 * - 기간 탭 6시간·12시간·24시간(+ 이력이 있으면 7일·30일, 선택 밑줄)
 * - 세로축 평소 0~150%, 넘으면 300%까지만 늘림(넘는 값은 맨 위에 붙이고 숫자는 실제 값)
 * - 사선 빗금 패턴 채우기 + 두 시점 세로 강조 띠 + 어두운 비교 툴팁 카드
 * - '지금' 세로선 오른쪽 배경 4% 밝게 + 점선 1시간 예측 + 옅은 신뢰 띠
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
}: PollutantTrendChartProps) {
  const reduced = useReducedMotion();
  const uid = useId();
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
  const points = useMemo(
    () => buildPollutantPoints(day, stackKey, slot, period),
    [day, stackKey, slot, period],
  );

  // NOx 데이터가 전부 없으면 SOx를 보여 줄 수 있도록 안내하되 기본 선택은 규칙대로 NOx 유지
  const hasNox = useMemo(() => points.some((p) => p.nox !== null), [points]);
  const hasSox = useMemo(() => points.some((p) => p.sox !== null), [points]);

  const showNox = mode === "nox" || mode === "both";
  const showSox = mode === "sox" || mode === "both";

  const headline = useMemo(() => pickHeadlineReading(points, mode), [points, mode]);
  const latestVal = headline.value;

  const primaryKey: "nox" | "sox" =
    headline.pollutant ?? (mode === "sox" || (!hasNox && hasSox) ? "sox" : "nox");

  const firstValidIdx = useMemo(() => {
    const found = points.findIndex((p) => p[primaryKey] !== null);
    return found >= 0 ? found : 0;
  }, [points, primaryKey]);

  const getSeriesVal = (idx: number, key: "nox" | "sox"): number | null => {
    const p = points[idx];
    if (!p) return null;
    return p[key];
  };

  const isHovering = hoverIdx !== null && points[hoverIdx] !== undefined;
  const hoveredPoint = isHovering ? points[hoverIdx] : null;
  const hoverNox = isHovering ? getSeriesVal(hoverIdx, "nox") : null;
  const hoverSox = isHovering ? getSeriesVal(hoverIdx, "sox") : null;
  const valStart = getSeriesVal(firstValidIdx, primaryKey);
  const valHoverPrimary = isHovering ? getSeriesVal(hoverIdx, primaryKey) : null;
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

  // 예측 구간 폭: NOx·SOx 둘 다 null이면 +1h 영역을 생략하고 실측 선을 끝까지 넓힌다
  const fcForecastNox = forecastPair?.nox?.pred_ratio_60m ?? null;
  const fcForecastSox = forecastPair?.sox?.pred_ratio_60m ?? null;
  const hasForecast = fcForecastNox !== null || fcForecastSox !== null;
  const forecastRatioW = hasForecast ? (isMobile ? 0.2 : 0.14) : 0;
  const actualW = plotW * (1 - forecastRatioW);
  const nowX = padL + actualW;
  const forecastEndX = padL + plotW;

  // 세로축: 평소 0~150%, 넘으면 300%까지만 늘린다(12-08, ▲ 표시는 뺐다)
  const maxYVal = useMemo(
    () =>
      chartYMax([
        ...points.flatMap((p) => [showNox ? p.nox : null, showSox ? p.sox : null]),
        showNox ? fcForecastNox : null,
        showSox ? fcForecastSox : null,
      ]),
    [points, showNox, showSox, fcForecastNox, fcForecastSox],
  );

  const xAt = (i: number) =>
    points.length <= 1 ? padL : padL + (i / (points.length - 1)) * actualW;
  const yAt = (v: number) => padT + plotH - (Math.min(maxYVal, Math.max(0, v)) / maxYVal) * plotH;

  const buildPath = (key: "nox" | "sox") => seriesSegments(points.map((p) => p[key]), xAt, yAt, padT + plotH);

  const noxGeom = useMemo(() => buildPath("nox"), [points, maxYVal, H, W, actualW]);
  const soxGeom = useMemo(() => buildPath("sox"), [points, maxYVal, H, W, actualW]);

  // 끝점 직접 라벨 겹침 해소 (넉넉한 26px 간격 + 연결선용 원본 좌표 보존)
  const endLabels = useMemo(() => {
    const raw: Array<{ id: "nox" | "sox"; text: string; color: string; rawY: number }> = [];
    const dotXById: Partial<Record<"nox" | "sox", number>> = {};
    if (showNox && noxGeom.last) {
      const val = fcForecastNox ?? noxGeom.last.v;
      const y = fcForecastNox !== null ? yAt(fcForecastNox) : noxGeom.last.y;
      dotXById.nox = fcForecastNox !== null ? forecastEndX : noxGeom.last.x;
      raw.push({ id: "nox", text: `NOx ${Math.round(val)}%`, color: NOX_COLOR, rawY: y });
    }
    if (showSox && soxGeom.last) {
      const val = fcForecastSox ?? soxGeom.last.v;
      const y = fcForecastSox !== null ? yAt(fcForecastSox) : soxGeom.last.y;
      dotXById.sox = fcForecastSox !== null ? forecastEndX : soxGeom.last.x;
      raw.push({ id: "sox", text: `SOx ${Math.round(val)}%`, color: SOX_COLOR, rawY: y });
    }
    return resolveNonOverlappingLabels(raw, isMobile ? 24 : 26, padT + 10, padT + plotH - 10).map((lbl) => ({
      ...lbl,
      dotX: dotXById[lbl.id] ?? forecastEndX,
    }));
  }, [showNox, showSox, noxGeom.last, soxGeom.last, fcForecastNox, fcForecastSox, maxYVal, H, W, forecastEndX, isMobile, padT, plotH]);

  const y90 = yAt(90);
  const y100 = yAt(100);
  const longPeriod = isLongPeriod(period);
  const xTickIndices = useMemo(() => {
    if (points.length <= 1) return [0];
    const steps = isMobile ? (W < 312 ? 2 : 3) : 4;
    return Array.from(
      new Set(
        Array.from({ length: steps + 1 }, (_, k) =>
          Math.round((k / steps) * (points.length - 1)),
        ),
      ),
    );
  }, [points.length, isMobile, W]);

  // 긴 기간 눈금: 날짜가 겹치면(이력이 하루 남짓) 날짜+시각, 아니면 날짜만
  const tickDatesRepeat = useMemo(() => {
    const ds = xTickIndices.map((i) => points[i]?.date);
    return new Set(ds).size < ds.length;
  }, [xTickIndices, points]);
  const tickText = (pt: (typeof points)[number]) =>
    longPeriod ? (tickDatesRepeat ? `${pt.date} ${pt.label}` : pt.date) : pt.label;

  const primaryGeom = primaryKey === "sox" ? soxGeom : noxGeom;

  // 빈 구간(12-09): 공단이 안 보낸 칸이 이어지면 옅은 띠 + '미수신', 앞뒤 값이 있으면 점선으로 잇는다
  const shownKeys = useMemo(
    () => [...(showNox ? (["nox"] as const) : []), ...(showSox ? (["sox"] as const) : [])],
    [showNox, showSox],
  );
  const gapRuns = useMemo(() => missingRuns(points, shownKeys), [points, shownKeys]);
  const slotW = points.length > 1 ? actualW / (points.length - 1) : actualW;
  const bridgeOf = (key: "nox" | "sox", from: number, to: number) => {
    const a = points[from - 1]?.[key];
    const b = points[to + 1]?.[key];
    if (a === null || a === undefined || b === null || b === undefined) return null;
    return { x1: xAt(from - 1), y1: yAt(a), x2: xAt(to + 1), y2: yAt(b) };
  };
  const hoverX = isHovering ? xAt(hoverIdx) : null;
  const hoverNoxY = hoverNox !== null ? yAt(hoverNox) : null;
  const hoverSoxY = hoverSox !== null ? yAt(hoverSox) : null;
  const tooltipLeftPct =
    hoverX !== null ? Math.min(72, Math.max(16, (hoverX / W) * 100)) : 38;

  const isEmerald = variant === "emerald";
  const labelAnchorX = forecastEndX + (isMobile ? 9 : 14);
  const endLabelPillW = isMobile ? 74 : 80;

  return (
    <div className={isEmerald ? styles.emeraldChartCard : styles.surfaceChartCard}>
      {/* 상단: 제목·현재 비율 + 물질 토글 + 기간 탭 */}
      <div className={styles.chartHeader}>
        <div className={styles.chartTitleCol}>
          <div className={styles.chartKickerRow}>
            <span className={styles.chartKicker}>
              {site.name} · 굴뚝 {stackCode}
            </span>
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
          <div className={styles.chartBigRow}>
            {latestVal !== null ? (
              <AnimatedNumber value={latestVal} decimals={1} suffix="%" fromZero={false} className={styles.chartBigNum} />
            ) : (
              <span className={styles.chartBigNum}>—</span>
            )}
            {headline.pollutant && (
              <span
                className={styles.chartBigSubstance}
                data-pollutant={headline.pollutant}
                data-emerald={isEmerald ? "true" : "false"}
              >
                <span
                  className={styles.chartBigSubstanceDot}
                  style={{ background: headline.pollutant === "sox" ? SOX_COLOR : NOX_COLOR }}
                  aria-hidden="true"
                />
                {headline.pollutant === "sox" ? "SOx" : "NOx"}
              </span>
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
          {/* 물질 토글: [NOx | SOx | 둘 다] */}
          <div className={styles.pollutantToggle} role="group" aria-label="오염물질 선택">
            {(
              [
                { key: "nox", label: "NOx", dot: NOX_COLOR },
                { key: "sox", label: "SOx", dot: SOX_COLOR },
                { key: "both", label: "둘 다", dot: null },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                className={styles.pollutantBtn}
                aria-pressed={mode === opt.key}
                onClick={() => setMode(opt.key)}
              >
                {opt.dot && <span className={styles.pollutantDot} style={{ background: opt.dot }} />}
                {opt.label}
              </button>
            ))}
          </div>

          {/* 기간 탭: 6시간 · 12시간 · 24시간 · 전체 (선택 시 밑줄) */}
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

      {/* 본문 SVG 차트 + 호버 시 표시되는 비교 툴팁 */}
      <div ref={stageRef} className={styles.chartStage}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className={styles.chartSvg}
          role="img"
          aria-label={`${site.name} NOx SOx 추세 차트`}
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            if (points.length <= 1) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * W;
            const ratio = Math.min(1, Math.max(0, (relX - padL) / actualW));
            setHoverIdx(Math.round(ratio * (points.length - 1)));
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
                stroke={isEmerald ? "rgba(255,255,255,0.28)" : "rgba(76,154,255,0.22)"}
                strokeWidth="1.6"
              />
            </pattern>
            <linearGradient id={`band-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(255,255,255,0.02)" />
              <stop offset="50%" stopColor="rgba(255,255,255,0.26)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0.34)" />
            </linearGradient>
          </defs>

          {/* '지금' 세로선 오른쪽(예측 영역) — 예측값이 하나 이상 있을 때만 표시 */}
          {hasForecast && (
            <>
              <rect
                x={nowX}
                y={padT}
                width={forecastEndX - nowX}
                height={plotH}
                rx="6"
                fill={isEmerald ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.04)"}
              />
              <line
                x1={nowX}
                y1={padT}
                x2={nowX}
                y2={padT + plotH}
                stroke={isEmerald ? "rgba(255,255,255,0.38)" : "rgba(255,255,255,0.18)"}
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <text
                x={isMobile ? Math.min(W - 4, forecastEndX + 26) : (nowX + forecastEndX) / 2}
                y={isMobile ? padT - 9 : padT - 7}
                textAnchor={isMobile ? "end" : "middle"}
                className={isEmerald ? styles.svgLabelLight : styles.svgLabelMuted}
              >
                지금 → +1h
              </text>
            </>
          )}

          {/* 초과 구간(100% 이상) 옅은 띠: 기준을 넘은 값이 눈에 띄게 */}
          <rect
            x={padL}
            y={padT}
            width={forecastEndX - padL}
            height={Math.max(0, y100 - padT)}
            fill={isEmerald ? "rgba(90,8,48,0.34)" : "rgba(225,29,116,0.08)"}
          />

          {/* 90% · 100% 기준선 (가로 점선) */}
          <line
            x1={padL}
            y1={y100}
            x2={forecastEndX}
            y2={y100}
            stroke={isEmerald ? "rgba(255,255,255,0.52)" : "rgba(225,29,116,0.55)"}
            strokeDasharray="4 4"
            strokeWidth="1.1"
          />

          <line
            x1={padL}
            y1={y90}
            x2={forecastEndX}
            y2={y90}
            stroke={isEmerald ? "rgba(255,255,255,0.36)" : "rgba(224,75,53,0.5)"}
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          {/* 세로축 눈금: 0·50·100·150%, 늘었으면 상한까지 */}
          {chartYTicks(maxYVal).map((t) => (
            <text key={t} x={padL - 5} y={yAt(t) + 3} textAnchor="end" className={isEmerald ? styles.svgAxisLight : styles.svgAxisMuted}>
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
          {primaryGeom.areaD && (
            <path d={primaryGeom.areaD} fill={`url(#hatch-${uid})`} />
          )}

          {/* 빈 구간: 옅은 띠 + '미수신' + 앞뒤 값을 잇는 점선 */}
          {gapRuns.map((g) => {
            const x1 = Math.max(padL, xAt(g.from) - slotW / 2);
            const x2 = Math.min(nowX, xAt(g.to) + slotW / 2);
            const w = x2 - x1;
            return (
              <g key={`gap-${g.from}`} aria-hidden="true">
                <rect x={x1} y={padT} width={w} height={plotH} fill={isEmerald ? "rgba(0,0,0,0.16)" : "rgba(127,127,127,0.08)"} />
                {w >= 44 && (
                  <text x={x1 + w / 2} y={padT + plotH / 2} textAnchor="middle" className={isEmerald ? styles.svgAxisLight : styles.svgAxisMuted}>
                    미수신
                  </text>
                )}
                {g.closed &&
                  shownKeys.map((k) => {
                    const b = bridgeOf(k, g.from, g.to);
                    return b ? (
                      <line key={k} {...b} stroke={k === "nox" ? NOX_COLOR : SOX_COLOR} strokeOpacity="0.55" strokeWidth="1.6" strokeDasharray="3 5" />
                    ) : null;
                  })}
              </g>
            );
          })}

          {/* 호버 시에만 표시되는 세로 강조 띠 */}
          {isHovering && hoverX !== null && (
            <rect x={hoverX - 5} y={padT + 6} width="10" height={plotH - 6} rx="4" fill={`url(#band-${uid})`} />
          )}

          {/* NOx 실측 실선 (#4C9AFF) */}
          {showNox && noxGeom.lineD && (
            <>
              {isEmerald && (
                <path
                  d={noxGeom.lineD}
                  fill="none"
                  stroke="rgba(6,12,10,0.6)"
                  strokeWidth="6.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              <motion.path
                key={`nox-${stackKey}-${period}`}
                d={noxGeom.lineD}
                fill="none"
                stroke={NOX_COLOR}
                strokeWidth={isEmerald ? 3.2 : 2.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={reduced ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: reduced ? 0 : 0.8, ease: [0.16, 1, 0.3, 1] }}
              />
            </>
          )}

          {/* SOx 실측 실선 (#B48CFF) */}
          {showSox && soxGeom.lineD && (
            <>
              {isEmerald && (
                <path
                  d={soxGeom.lineD}
                  fill="none"
                  stroke="rgba(6,12,10,0.6)"
                  strokeWidth="6.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              <motion.path
                key={`sox-${stackKey}-${period}`}
                d={soxGeom.lineD}
                fill="none"
                stroke={SOX_COLOR}
                strokeWidth={isEmerald ? 3.2 : 2.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={reduced ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: reduced ? 0 : 0.8, ease: [0.16, 1, 0.3, 1] }}
              />
            </>
          )}

          {/* 앞뒤가 끊겨 혼자 있는 값은 점으로(선으로는 보이지 않는다) */}
          {showNox &&
            noxGeom.dots.map((d) => (
              <circle key={`nd-${d.i}`} cx={d.x} cy={d.y} r="3.4" fill={NOX_COLOR} stroke={isEmerald ? "rgba(10,16,14,0.5)" : "none"} strokeWidth="1.2" />
            ))}
          {showSox &&
            soxGeom.dots.map((d) => (
              <circle key={`sd-${d.i}`} cx={d.x} cy={d.y} r="3.4" fill={SOX_COLOR} stroke={isEmerald ? "rgba(10,16,14,0.5)" : "none"} strokeWidth="1.2" />
            ))}

          {/* 1시간 예측 점선 + 옅은 띠 (NOx / SOx 동일 색) */}
          {showNox && noxGeom.last && fcForecastNox !== null && (
            <g>
              <polygon
                points={`${noxGeom.last.x},${noxGeom.last.y} ${forecastEndX},${Math.max(padT, yAt(fcForecastNox) - 10)} ${forecastEndX},${Math.min(padT + plotH, yAt(fcForecastNox) + 10)}`}
                fill={NOX_COLOR}
                fillOpacity="0.16"
              />
              <line
                x1={noxGeom.last.x}
                y1={noxGeom.last.y}
                x2={forecastEndX}
                y2={yAt(fcForecastNox)}
                stroke={NOX_COLOR}
                strokeWidth="2.4"
                strokeDasharray="5 4"
              />
              <circle cx={forecastEndX} cy={yAt(fcForecastNox)} r="4" fill={NOX_COLOR} stroke="#ffffff" strokeWidth="1.6" />
            </g>
          )}
          {showSox && soxGeom.last && fcForecastSox !== null && (
            <g>
              <polygon
                points={`${soxGeom.last.x},${soxGeom.last.y} ${forecastEndX},${Math.max(padT, yAt(fcForecastSox) - 10)} ${forecastEndX},${Math.min(padT + plotH, yAt(fcForecastSox) + 10)}`}
                fill={SOX_COLOR}
                fillOpacity="0.16"
              />
              <line
                x1={soxGeom.last.x}
                y1={soxGeom.last.y}
                x2={forecastEndX}
                y2={yAt(fcForecastSox)}
                stroke={SOX_COLOR}
                strokeWidth="2.4"
                strokeDasharray="5 4"
              />
              <circle cx={forecastEndX} cy={yAt(fcForecastSox)} r="4" fill={SOX_COLOR} stroke="#ffffff" strokeWidth="1.6" />
            </g>
          )}

          {/* 호버 시에만 표시되는 시점 강조 점 */}
          {isHovering && hoverX !== null && showNox && hoverNoxY !== null && (
            <circle cx={hoverX} cy={hoverNoxY} r="4.8" fill="#ffffff" stroke={NOX_COLOR} strokeWidth="2.4" />
          )}
          {isHovering && hoverX !== null && showSox && hoverSoxY !== null && (
            <circle cx={hoverX} cy={hoverSoxY} r="4.8" fill="#ffffff" stroke={SOX_COLOR} strokeWidth="2.4" />
          )}

          {/* 90% · 100% 기준선 라벨 (곡선 위에 배경 캡슐과 함께 올려 글자 침범 방지) */}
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
              className={isEmerald ? styles.svgRefLight : styles.svgRefRisk}
            >
              위험 90
            </text>
          </g>

          {/* 선 끝 직접 라벨 (NOx / SOx 간격 확보 · 예측 끝점에만 짧은 연결선 표시) */}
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
            const pt = points[idx];
            if (!pt) return null;
            return (
              <text
                key={idx}
                x={xAt(idx)}
                y={H - 6}
                textAnchor="middle"
                className={isEmerald ? styles.svgAxisLight : styles.svgAxisMuted}
              >
                {tickText(pt)}
              </text>
            );
          })}
        </svg>

        {/* 호버 시에만 표시되는 어두운 시점 상세 툴팁 */}
        {isHovering && hoveredPoint && (hoverNox !== null || hoverSox !== null || (showNox && hoveredPoint.noxNote) || (showSox && hoveredPoint.soxNote)) && (
          <motion.div
            key={`${hoverIdx}-${mode}`}
            className={styles.compareTooltip}
            style={{ left: `${tooltipLeftPct.toFixed(1)}%` }}
            initial={reduced ? false : { opacity: 0, scale: 0.94, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: reduced ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className={styles.tooltipRow}>
              <span className={styles.tooltipTime}>{longPeriod ? `${hoveredPoint.date} ${hoveredPoint.label}` : hoveredPoint.label}</span>
              {hoverDelta !== null && (
                <span className={styles.tooltipDeltaChip} data-pos={hoverDelta >= 0 ? "true" : "false"}>
                  {hoverDelta >= 0 ? "+" : ""}{hoverDelta.toFixed(1)}%p
                </span>
              )}
            </div>
            {showNox && (hoverNox !== null || hoveredPoint.noxNote) && (
              <div className={styles.tooltipRow}>
                <span className={styles.tooltipTime} style={{ color: NOX_COLOR }}>NOx</span>
                {hoverNox !== null ? (
                  <strong className={styles.tooltipVal}>{hoverNox.toFixed(1)}%</strong>
                ) : (
                  <span className={styles.tooltipMissing}>{hoveredPoint.noxNote}</span>
                )}
              </div>
            )}
            {showSox && (hoverSox !== null || hoveredPoint.soxNote) && (
              <div className={styles.tooltipRow}>
                <span className={styles.tooltipTime} style={{ color: SOX_COLOR }}>SOx</span>
                {hoverSox !== null ? (
                  <strong className={styles.tooltipVal}>{hoverSox.toFixed(1)}%</strong>
                ) : (
                  <span className={styles.tooltipMissing}>{hoveredPoint.soxNote}</span>
                )}
              </div>
            )}
          </motion.div>
        )}
      </div>
    </div>
  );
}
