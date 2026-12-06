// 옵시디언 벤토 관제용 애니메이션 차트·게이지·카운트업 컴포넌트
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { animate, motion, useReducedMotion } from "framer-motion";
import type { DayData, Site } from "../../data/model";
import type { StackForecast } from "../../forecast/types";
import {
  buildPollutantPoints,
  resolveNonOverlappingLabels,
  type FreshnessMetrics,
  type PeriodWindow,
} from "./bentoLogic";
import styles from "./BentoDashboard.module.css";

export type PollutantMode = "nox" | "sox" | "both";

const NOX_COLOR = "#4C9AFF";
const SOX_COLOR = "#B48CFF";

/** 숫자 변경 시 0.6초 부드럽게 카운트업 (prefers-reduced-motion 시 즉시 반영) */
export function AnimatedNumber({
  value,
  decimals = 0,
  suffix = "",
  className,
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    if (reduced) {
      setDisplay(value);
      prevRef.current = value;
      return;
    }
    const from = prevRef.current;
    prevRef.current = value;
    const ctrl = animate(from, value, {
      duration: 0.6,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => setDisplay(latest),
    });
    return () => ctrl.stop();
  }, [value, reduced]);

  const text = decimals > 0 ? display.toFixed(decimals) : String(Math.round(display));
  return (
    <span className={className} style={{ fontVariantNumeric: "tabular-nums" }}>
      {text}
      {suffix}
    </span>
  );
}

/** 데이터 신선도 15개 세로 눈금 막대 (노랑→초록 채움) + 동기화 시각 */
export function FreshnessMeter({ metrics }: { metrics: FreshnessMetrics }) {
  const reduced = useReducedMotion();
  const ticks = Array.from({ length: metrics.totalTicks }, (_, i) => i);

  const tickColor = (idx: number) => {
    const t = idx / Math.max(1, metrics.totalTicks - 1);
    if (t < 0.38) return "#F5C842";
    if (t < 0.72) return "#8BE055";
    return "#3DDC84";
  };

  return (
    <div className={styles.freshnessWrap} aria-label={`데이터 신선도 ${metrics.score}점, ${metrics.syncLabel}`}>
      <div className={styles.freshnessPill}>
        <div className={styles.freshnessTicks} aria-hidden="true">
          {ticks.map((i) => {
            const active = i < metrics.filledTicks;
            return (
              <motion.span
                key={i}
                className={styles.freshnessTick}
                initial={reduced ? false : { scaleY: 0.25, opacity: 0.2 }}
                animate={{
                  scaleY: active ? 1 : 0.78,
                  opacity: active ? 1 : 0.22,
                }}
                transition={{
                  duration: reduced ? 0 : 0.32,
                  delay: reduced ? 0 : i * 0.025,
                  ease: [0.16, 1, 0.3, 1],
                }}
                style={{
                  backgroundColor: active ? tickColor(i) : "var(--text-3)",
                }}
              />
            );
          })}
        </div>
        <AnimatedNumber value={metrics.score} className={styles.freshnessScore} />
      </div>
      <span className={styles.freshnessText}>{metrics.syncLabel}</span>
    </div>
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

/** 60분 안 진입 예상 굴뚝 수 반원 게이지 (두꺼운 호 + 빈 부분 사선 빗금 + 흰 손잡이) */
export function ImminentRiskGauge({
  imminentCount,
  totalApplied,
  highCount,
  midCount,
  lowCount,
  onClickFilter,
}: {
  imminentCount: number;
  totalApplied: number;
  highCount: number;
  midCount: number;
  lowCount: number;
  onClickFilter?: () => void;
}) {
  const reduced = useReducedMotion();
  const uid = useId();

  const cx = 130;
  const cy = 122;
  const r = 92;
  const ratio = Math.min(1, Math.max(0.14, totalApplied > 0 ? imminentCount / Math.max(4, totalApplied) : 0.14));
  const arcLen = Math.PI * r;
  const fillAngle = Math.PI * (1 - ratio);
  const hx = cx + r * Math.cos(fillAngle);
  const hy = cy - r * Math.sin(fillAngle);

  const arcPath = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;

  return (
    <div className={styles.gaugeBody}>
      <div className={styles.gaugeHeadline}>
        <AnimatedNumber value={imminentCount} className={styles.gaugeBigNum} />
        <span className={styles.gaugeUnit}>/ {Math.max(totalApplied, imminentCount)}곳</span>
      </div>

      <div className={styles.gaugeSvgWrap}>
        <svg viewBox="0 0 260 140" className={styles.gaugeSvg} role="img" aria-label={`60분 내 위험 진입 예상 ${imminentCount}곳`}>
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

          {/* 채워지는 호 */}
          <motion.path
            d={arcPath}
            fill="none"
            stroke={`url(#grad-gauge-${uid})`}
            strokeWidth="26"
            strokeLinecap="round"
            initial={reduced ? false : { pathLength: 0 }}
            animate={{ pathLength: ratio }}
            transition={{ duration: reduced ? 0 : 0.85, ease: [0.16, 1, 0.3, 1] }}
            strokeDasharray={arcLen}
          />

          {/* 기준 드롭 라인 */}
          <line x1={hx} y1={hy + 12} x2={hx} y2={cy + 8} stroke="var(--border-strong)" strokeWidth="1.5" />

          {/* 시작점 링 */}
          <circle cx={cx - r + 8} cy={cy - 12} r="6" fill="var(--panel-solid)" stroke="var(--border-strong)" strokeWidth="2" />

          {/* 끝점 흰 손잡이 */}
          <motion.g
            initial={reduced ? false : { opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: reduced ? 0 : 0.4, delay: reduced ? 0 : 0.55 }}
          >
            <circle cx={hx} cy={hy} r="10.5" fill="#ffffff" filter={`url(#handle-glow-${uid})`} />
            <circle cx={hx} cy={hy} r="4.5" fill="#3fbf93" />
          </motion.g>
        </svg>
      </div>

      <div className={styles.gaugeGrades}>
        <span className={styles.gradeItem}>
          <span className={styles.gradeDot} style={{ background: "var(--lv-risk)" }} />
          높음 <strong>{highCount}</strong>
        </span>
        <span className={styles.gradeItem}>
          <span className={styles.gradeDot} style={{ background: "var(--lv-warn)" }} />
          보통 <strong>{midCount}</strong>
        </span>
        <span className={styles.gradeItem}>
          <span className={styles.gradeDot} style={{ background: "var(--accent)" }} />
          낮음 <strong>{lowCount}</strong>
        </span>
      </div>

      {onClickFilter && (
        <button type="button" className={styles.gaugeFootLink} onClick={onClickFilter}>
          {imminentCount > 0 ? `진입 예상 ${imminentCount}곳 우선 보기 →` : "전체 예측 현황 보기 →"}
        </button>
      )}
    </div>
  );
}

const PERIOD_OPTIONS: ReadonlyArray<{ key: PeriodWindow; label: string }> = [
  { key: "6h", label: "6시간" },
  { key: "12h", label: "12시간" },
  { key: "24h", label: "24시간" },
  { key: "all", label: "전체" },
];

export interface PollutantTrendChartProps {
  site: Site;
  stackCode: string;
  day: DayData;
  slot: number;
  forecastPair?: { nox: StackForecast | null; sox: StackForecast | null };
  variant?: "emerald" | "surface";
  defaultPeriod?: PeriodWindow;
  defaultPollutant?: PollutantMode;
  height?: number;
  onOpenDetail?: () => void;
}

/**
 * NOx(#4C9AFF) · SOx(#B48CFF) 고정색 추세 차트:
 * - 토글 [NOx | SOx | 둘 다] (기본 NOx)
 * - 기간 탭 6시간·12시간·24시간·전체 (선택 밑줄)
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
  defaultPollutant = "nox",
  height = 216,
  onOpenDetail,
}: PollutantTrendChartProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const [period, setPeriod] = useState<PeriodWindow>(defaultPeriod);
  const [mode, setMode] = useState<PollutantMode>(defaultPollutant);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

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

  const latestVal = useMemo(() => {
    for (let i = points.length - 1; i >= 0; i--) {
      const v = mode === "sox" ? points[i].sox : points[i].nox ?? points[i].sox;
      if (v !== null) return v;
    }
    return null;
  }, [points, mode]);

  const compareIdxA = Math.max(0, Math.floor(points.length * 0.38));
  const compareIdxB = hoverIdx !== null ? hoverIdx : Math.max(compareIdxA + 1, points.length - 1);

  const getSeriesVal = (idx: number, key: "nox" | "sox"): number | null => {
    const p = points[idx];
    if (!p) return null;
    return p[key];
  };

  const primaryKey: "nox" | "sox" = mode === "sox" || (!hasNox && hasSox) ? "sox" : "nox";
  const valA = getSeriesVal(compareIdxA, primaryKey);
  const valB = getSeriesVal(compareIdxB, primaryKey);
  const deltaAB = valA !== null && valB !== null ? valB - valA : null;

  // 차트 좌표 계산 (오른쪽에 예측 구간 + 끝점 라벨 여유 공간 확보)
  const W = 640;
  const H = height;
  const padL = 36;
  const padR = 86;
  const padT = 22;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  // 예측 구간 폭 (전체 플롯의 14%)
  const fcForecastNox = forecastPair?.nox?.pred_ratio_60m ?? null;
  const fcForecastSox = forecastPair?.sox?.pred_ratio_60m ?? null;
  const forecastRatioW = 0.14;
  const actualW = plotW * (1 - forecastRatioW);
  const nowX = padL + actualW;
  const forecastEndX = padL + plotW;

  const maxYVal = useMemo(() => {
    let m = 112;
    for (const p of points) {
      if (showNox && p.nox !== null) m = Math.max(m, p.nox + 12);
      if (showSox && p.sox !== null) m = Math.max(m, p.sox + 12);
    }
    if (showNox && fcForecastNox !== null) m = Math.max(m, fcForecastNox + 12);
    if (showSox && fcForecastSox !== null) m = Math.max(m, fcForecastSox + 12);
    return Math.ceil(m / 10) * 10;
  }, [points, showNox, showSox, fcForecastNox, fcForecastSox]);

  const xAt = (i: number) =>
    points.length <= 1 ? padL : padL + (i / (points.length - 1)) * actualW;
  const yAt = (v: number) => padT + plotH - (Math.max(0, v) / maxYVal) * plotH;

  const buildPath = (key: "nox" | "sox") => {
    const segs: string[] = [];
    let areaD = "";
    const validPts: Array<{ x: number; y: number; v: number; i: number }> = [];
    points.forEach((p, i) => {
      const v = p[key];
      if (v !== null) {
        validPts.push({ x: xAt(i), y: yAt(v), v, i });
      }
    });
    if (validPts.length === 0) return { lineD: "", areaD: "", last: null as null | { x: number; y: number; v: number } };
    let current = "";
    validPts.forEach((pt, idx) => {
      const prev = idx > 0 ? validPts[idx - 1] : null;
      if (!prev || pt.i - prev.i > 1) {
        if (current) segs.push(current);
        current = `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
      } else {
        current += ` L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
      }
    });
    if (current) segs.push(current);
    const first = validPts[0];
    const last = validPts[validPts.length - 1];
    areaD = `${segs.join(" ")} L ${last.x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${first.x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
    return { lineD: segs.join(" "), areaD, last };
  };

  const noxGeom = useMemo(() => buildPath("nox"), [points, maxYVal, H]);
  const soxGeom = useMemo(() => buildPath("sox"), [points, maxYVal, H]);

  // 끝점 직접 라벨 겹침 해소
  const endLabels = useMemo(() => {
    const raw: Array<{ id: "nox" | "sox"; text: string; color: string; rawY: number }> = [];
    if (showNox && noxGeom.last) {
      const val = fcForecastNox ?? noxGeom.last.v;
      const y = fcForecastNox !== null ? yAt(fcForecastNox) : noxGeom.last.y;
      raw.push({ id: "nox", text: `NOx ${Math.round(val)}%`, color: NOX_COLOR, rawY: y });
    }
    if (showSox && soxGeom.last) {
      const val = fcForecastSox ?? soxGeom.last.v;
      const y = fcForecastSox !== null ? yAt(fcForecastSox) : soxGeom.last.y;
      raw.push({ id: "sox", text: `SOx ${Math.round(val)}%`, color: SOX_COLOR, rawY: y });
    }
    return resolveNonOverlappingLabels(raw, 18, padT + 8, padT + plotH - 8);
  }, [showNox, showSox, noxGeom.last, soxGeom.last, fcForecastNox, fcForecastSox, maxYVal, H]);

  const y90 = yAt(90);
  const y100 = yAt(100);
  const xTickIndices = useMemo(() => {
    if (points.length <= 1) return [0];
    const steps = 4;
    return Array.from({ length: steps + 1 }, (_, k) =>
      Math.round((k / steps) * (points.length - 1)),
    );
  }, [points.length]);

  const primaryGeom = primaryKey === "sox" ? soxGeom : noxGeom;
  const bandAX = points[compareIdxA] ? xAt(compareIdxA) : padL;
  const bandBX = points[compareIdxB] ? xAt(compareIdxB) : nowX;
  const dotAY = valA !== null ? yAt(valA) : null;
  const dotBY = valB !== null ? yAt(valB) : null;

  const isEmerald = variant === "emerald";
  const labelAnchorX = forecastEndX + 6;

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
              <AnimatedNumber value={latestVal} decimals={1} suffix="%" className={styles.chartBigNum} />
            ) : (
              <span className={styles.chartBigNum}>—</span>
            )}
            {deltaAB !== null && (
              <span
                className={styles.deltaPill}
                data-dir={deltaAB >= 0 ? "up" : "down"}
              >
                {deltaAB >= 0 ? "↗" : "↙"} {Math.abs(deltaAB).toFixed(1)}%p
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
            {PERIOD_OPTIONS.map((p) => (
              <button
                key={p.key}
                type="button"
                role="tab"
                aria-selected={period === p.key}
                className={styles.periodTab}
                onClick={() => {
                  setPeriod(p.key);
                  setHoverIdx(null);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 본문 SVG 차트 + 떠 있는 어두운 비교 툴팁 */}
      <div className={styles.chartStage}>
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

          {/* '지금' 세로선 오른쪽(예측 영역) 배경을 4% 밝게 */}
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
            x={(nowX + forecastEndX) / 2}
            y={padT - 7}
            textAnchor="middle"
            className={isEmerald ? styles.svgLabelLight : styles.svgLabelMuted}
          >
            지금 → +1h
          </text>

          {/* 90% · 100% 기준선 (가로 점선 + 오른쪽 끝 '위험 90', '초과 100') */}
          <line
            x1={padL}
            y1={y100}
            x2={forecastEndX}
            y2={y100}
            stroke={isEmerald ? "rgba(255,255,255,0.52)" : "rgba(225,29,116,0.55)"}
            strokeDasharray="4 4"
            strokeWidth="1.1"
          />
          <text x={padL - 5} y={y100 + 3} textAnchor="end" className={isEmerald ? styles.svgAxisLight : styles.svgAxisMuted}>
            100%
          </text>
          <text
            x={forecastEndX - 4}
            y={y100 - 5}
            textAnchor="end"
            className={isEmerald ? styles.svgRefLight : styles.svgRefExceed}
          >
            초과 100
          </text>

          <line
            x1={padL}
            y1={y90}
            x2={forecastEndX}
            y2={y90}
            stroke={isEmerald ? "rgba(255,255,255,0.36)" : "rgba(224,75,53,0.5)"}
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          <text x={padL - 5} y={yAt(50) + 3} textAnchor="end" className={isEmerald ? styles.svgAxisLight : styles.svgAxisMuted}>
            50%
          </text>
          <text
            x={forecastEndX - 4}
            y={y90 + 12}
            textAnchor="end"
            className={isEmerald ? styles.svgRefLight : styles.svgRefRisk}
          >
            위험 90
          </text>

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

          {/* 두 시점 세로 강조 띠 */}
          {points.length >= 2 && (
            <>
              <rect x={bandAX - 5} y={padT + 14} width="10" height={plotH - 14} rx="4" fill={`url(#band-${uid})`} />
              <rect x={bandBX - 5} y={padT + 14} width="10" height={plotH - 14} rx="4" fill={`url(#band-${uid})`} />
            </>
          )}

          {/* NOx 실측 실선 (#4C9AFF) */}
          {showNox && noxGeom.lineD && (
            <>
              {isEmerald && (
                <path
                  d={noxGeom.lineD}
                  fill="none"
                  stroke="rgba(10,16,14,0.42)"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              <motion.path
                key={`nox-${stackKey}-${period}`}
                d={noxGeom.lineD}
                fill="none"
                stroke={NOX_COLOR}
                strokeWidth="2.6"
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
                  stroke="rgba(10,16,14,0.42)"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              <motion.path
                key={`sox-${stackKey}-${period}`}
                d={soxGeom.lineD}
                fill="none"
                stroke={SOX_COLOR}
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={reduced ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: reduced ? 0 : 0.8, ease: [0.16, 1, 0.3, 1] }}
              />
            </>
          )}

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

          {/* 두 시점 강조 점 */}
          {dotAY !== null && (
            <circle cx={bandAX} cy={dotAY} r="4.5" fill="#ffffff" stroke={primaryKey === "sox" ? SOX_COLOR : NOX_COLOR} strokeWidth="2.2" />
          )}
          {dotBY !== null && (
            <circle cx={bandBX} cy={dotBY} r="5" fill="#ffffff" stroke={primaryKey === "sox" ? SOX_COLOR : NOX_COLOR} strokeWidth="2.4" />
          )}

          {/* 선 끝 직접 라벨 (NOx 86% / SOx 45%, 겹침 방지 적용) */}
          {endLabels.map((lbl) => (
            <g key={lbl.id} transform={`translate(${labelAnchorX}, ${lbl.y})`}>
              {isEmerald && (
                <rect x="-4" y="-9" width="76" height="17" rx="6" fill="rgba(10,12,14,0.68)" />
              )}
              <text x="2" y="3.5" fill={lbl.color} className={styles.svgEndLabel}>
                {lbl.text}
              </text>
            </g>
          ))}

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
                {pt.label}
              </text>
            );
          })}
        </svg>

        {/* 어두운 비교 툴팁 카드 (두 시점 값 + 가운데 변화량 알약) */}
        {points[compareIdxA] && points[compareIdxB] && valA !== null && valB !== null && (
          <motion.div
            key={`${compareIdxA}-${compareIdxB}-${primaryKey}`}
            className={styles.compareTooltip}
            initial={reduced ? false : { opacity: 0, scale: 0.92, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: reduced ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className={styles.tooltipRow}>
              <span className={styles.tooltipTime}>{points[compareIdxA].label}</span>
              <strong className={styles.tooltipVal}>{valA.toFixed(1)}%</strong>
            </div>
            <div className={styles.tooltipDeltaChip} data-pos={deltaAB !== null && deltaAB >= 0 ? "true" : "false"}>
              {deltaAB !== null ? `${deltaAB >= 0 ? "+" : ""}${deltaAB.toFixed(1)}%p` : "—"}
            </div>
            <div className={styles.tooltipRow}>
              <span className={styles.tooltipTime}>{points[compareIdxB].label}</span>
              <strong className={styles.tooltipVal}>{valB.toFixed(1)}%</strong>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
}
