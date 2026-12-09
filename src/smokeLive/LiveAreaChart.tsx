// 메인 카메라 바로 아래에 붙는 얇은 최근 5분 연기 면적 그래프 (높이 ~120px).
// - 카드로 분리하지 않고 메인 카메라 컨테이너 하단에 자연스럽게 이어진다.
// - 무채색 선 + 호박색(amber) 연기 감지 구간 강조만 사용한다.
import { useId, useMemo } from "react";
import { formatAreaPercent, formatKstHm } from "./liveLogic";
import type { LiveSeriesPoint } from "./types";
import styles from "./LiveMonitor.module.css";

const CHART_W = 760;
const CHART_H = 84;
const CHART_PAD = { l: 44, r: 12, t: 8, b: 22 };
const CHART_IW = CHART_W - CHART_PAD.l - CHART_PAD.r;
const CHART_IH = CHART_H - CHART_PAD.t - CHART_PAD.b;

export interface LiveAreaChartProps {
  cameraName: string;
  points: readonly LiveSeriesPoint[];
  currentArea?: number;
  active?: boolean;
}

export default function LiveAreaChart({
  cameraName,
  points,
  currentArea,
  active = false,
}: LiveAreaChartProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const gradId = `smokeAreaFill-${uid}`;

  const { yMax, linePath, areaPath, activeBands, xTicks, lastPt } = useMemo(() => {
    const peak = points.reduce((acc, p) => Math.max(acc, p.area), 0);
    const maxY = Math.max(10, Math.ceil((peak + 2) / 5) * 5);

    if (points.length === 0) {
      return {
        yMax: maxY,
        linePath: "",
        areaPath: "",
        activeBands: [] as Array<{ x: number; w: number; key: string }>,
        xTicks: [] as Array<{ x: number; label: string; anchor: "start" | "middle" | "end" }>,
        lastPt: null as { x: number; y: number; active: boolean } | null,
      };
    }

    const times = points.map((p) => Date.parse(p.at));
    const minT = times[0];
    const maxT = Math.max(minT + 1000, times[times.length - 1]);
    const span = maxT - minT;

    const xOf = (t: number) => CHART_PAD.l + ((t - minT) / span) * CHART_IW;
    const yOf = (area: number) =>
      CHART_PAD.t + CHART_IH * (1 - Math.max(0, Math.min(maxY, area)) / maxY);

    const coords = points.map((p, i) => `${xOf(times[i]).toFixed(1)},${yOf(p.area).toFixed(1)}`);
    const lp = `M${coords.join(" L")}`;
    const baseY = (CHART_PAD.t + CHART_IH).toFixed(1);
    const ap = `${lp} L${xOf(times[times.length - 1]).toFixed(1)},${baseY} L${xOf(times[0]).toFixed(1)},${baseY} Z`;

    // 연속된 active 구간을 호박색 배경 띠로 묶는다
    const bands: Array<{ x: number; w: number; key: string }> = [];
    let bandStart: number | null = null;
    for (let i = 0; i < points.length; i++) {
      if (points[i].active) {
        if (bandStart === null) bandStart = i;
      } else if (bandStart !== null) {
        const x1 = xOf(times[bandStart]);
        const x2 = xOf(times[i - 1]);
        bands.push({ x: x1, w: Math.max(3, x2 - x1), key: `b-${bandStart}` });
        bandStart = null;
      }
    }
    if (bandStart !== null) {
      const x1 = xOf(times[bandStart]);
      const x2 = xOf(times[points.length - 1]);
      bands.push({ x: x1, w: Math.max(3, x2 - x1), key: `b-${bandStart}` });
    }

    // x축 눈금 4개(시작 · 1/3 · 2/3 · 현재)
    const ticks: Array<{ x: number; label: string; anchor: "start" | "middle" | "end" }> = [];
    const fracs = [0, 1 / 3, 2 / 3, 1];
    for (const f of fracs) {
      const idx = Math.min(points.length - 1, Math.round(f * (points.length - 1)));
      ticks.push({
        x: xOf(times[idx]),
        label: formatKstHm(points[idx].at),
        anchor: f === 0 ? "start" : f === 1 ? "end" : "middle",
      });
    }

    const lastIdx = points.length - 1;
    return {
      yMax: maxY,
      linePath: lp,
      areaPath: ap,
      activeBands: bands,
      xTicks: ticks,
      lastPt: {
        x: xOf(times[lastIdx]),
        y: yOf(points[lastIdx].area),
        active: points[lastIdx].active,
      },
    };
  }, [points]);

  const resolvedArea =
    currentArea ?? (points.length > 0 ? points[points.length - 1].area : 0);

  return (
    <div
      className={styles.chartStrip}
      data-testid="live-area-chart"
      aria-label={`${cameraName} 최근 5분 연기 면적 그래프`}
    >
      <div className={styles.chartHead}>
        <div className={styles.chartTitleGroup}>
          <span className={styles.chartTitle}>최근 5분 연기 면적</span>
          <span className={styles.chartCamLabel}>{cameraName}</span>
          <span
            className={styles.chartCurrentVal}
            data-active={active ? "true" : undefined}
            data-testid="selected-camera-area"
          >
            {formatAreaPercent(resolvedArea)}
          </span>
        </div>

        <div className={styles.chartLegend} aria-label="그래프 범례">
          <span className={styles.legendItem}>
            <span className={styles.legendLine} aria-hidden="true" />
            면적
          </span>
          <span className={styles.legendItem}>
            <span className={styles.legendBand} aria-hidden="true" />
            연기 감지
          </span>
        </div>
      </div>

      {points.length === 0 ? (
        <div className={styles.chartEmpty}>최근 5분 시계열 데이터를 기다리는 중입니다.</div>
      ) : (
        <svg
          viewBox={`0 0 ${CHART_W} ${CHART_H}`}
          className={styles.chartSvg}
          role="img"
          aria-label={`${cameraName} 최근 5분 연기 면적 추이`}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" className={styles.chartGradStopTop} />
              <stop offset="100%" className={styles.chartGradStopBot} />
            </linearGradient>
          </defs>

          <rect
            x={CHART_PAD.l}
            y={CHART_PAD.t}
            width={CHART_IW}
            height={CHART_IH}
            className={styles.chartPlotBg}
            rx="4"
          />

          {activeBands.map((b) => (
            <rect
              key={b.key}
              x={b.x}
              y={CHART_PAD.t}
              width={b.w}
              height={CHART_IH}
              className={styles.chartAlertBand}
            />
          ))}

          {[0, 1].map((f) => {
            const v = yMax * f;
            const y = CHART_PAD.t + CHART_IH * (1 - f);
            return (
              <g key={f}>
                <line
                  x1={CHART_PAD.l}
                  x2={CHART_PAD.l + CHART_IW}
                  y1={y}
                  y2={y}
                  className={styles.chartGridLine}
                  strokeDasharray={f === 0 ? undefined : "3 4"}
                />
                <text x={CHART_PAD.l - 8} y={y + 4} textAnchor="end" className={styles.chartTick}>
                  {`${v.toFixed(0)}%`}
                </text>
              </g>
            );
          })}

          {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
          {linePath && <path d={linePath} className={styles.chartLinePath} />}

          {lastPt && (
            <circle
              cx={lastPt.x}
              cy={lastPt.y}
              r="3.8"
              className={lastPt.active ? styles.chartDotAlarm : styles.chartDotNormal}
            />
          )}

          {xTicks.map((t, idx) => (
            <text
              key={`${t.label}-${idx}`}
              x={t.x}
              y={CHART_H - 5}
              textAnchor={t.anchor}
              className={styles.chartTick}
            >
              {t.label}
            </text>
          ))}
        </svg>
      )}
    </div>
  );
}
