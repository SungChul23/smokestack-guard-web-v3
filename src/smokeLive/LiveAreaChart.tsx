// 카메라 줄 아래 가로 전체에 깔리는 얇은 최근 5분 연기 면적 그래프 (높이 ~110px).
// - SVG는 width: 100% + preserveAspectRatio="none"으로 오른쪽 빈 공간 없이 가로 전체를 채운다.
// - Y축/X축 눈금과 현재 위치 점은 HTML로 그려 폭이 넓어져도 글자와 점이 찌그러지지 않는다.
// - 무채색 선 + 호박색(amber) 연기 감지 구간 강조만 사용한다.
import { useId, useMemo } from "react";
import { formatAreaPercent, formatKstHm } from "./liveLogic";
import type { LiveSeriesPoint } from "./types";
import styles from "./LiveMonitor.module.css";

const VIEW_W = 1000;
const VIEW_H = 100;
const PAD_Y = 8;
const PLOT_H = VIEW_H - PAD_Y * 2;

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
        xTicks: [] as Array<{ label: string; key: string }>,
        lastPt: null as { xPct: number; yPct: number; active: boolean } | null,
      };
    }

    const times = points.map((p) => Date.parse(p.at));
    const minT = times[0];
    const maxT = Math.max(minT + 1000, times[times.length - 1]);
    const span = maxT - minT;

    const xOf = (t: number) => ((t - minT) / span) * VIEW_W;
    const yOf = (area: number) =>
      PAD_Y + PLOT_H * (1 - Math.max(0, Math.min(maxY, area)) / maxY);

    const coords = points.map((p, i) => `${xOf(times[i]).toFixed(1)},${yOf(p.area).toFixed(1)}`);
    const lp = `M${coords.join(" L")}`;
    const baseY = (PAD_Y + PLOT_H).toFixed(1);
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
        bands.push({ x: x1, w: Math.max(6, x2 - x1), key: `b-${bandStart}` });
        bandStart = null;
      }
    }
    if (bandStart !== null) {
      const x1 = xOf(times[bandStart]);
      const x2 = xOf(times[points.length - 1]);
      bands.push({ x: x1, w: Math.max(6, x2 - x1), key: `b-${bandStart}` });
    }

    // x축 눈금 4개(시작 · 1/3 · 2/3 · 현재)
    const ticks: Array<{ label: string; key: string }> = [];
    const fracs = [0, 1 / 3, 2 / 3, 1];
    for (let i = 0; i < fracs.length; i++) {
      const idx = Math.min(points.length - 1, Math.round(fracs[i] * (points.length - 1)));
      ticks.push({
        label: formatKstHm(points[idx].at),
        key: `xt-${i}`,
      });
    }

    const lastIdx = points.length - 1;
    const lx = xOf(times[lastIdx]);
    const ly = yOf(points[lastIdx].area);

    return {
      yMax: maxY,
      linePath: lp,
      areaPath: ap,
      activeBands: bands,
      xTicks: ticks,
      lastPt: {
        xPct: (lx / VIEW_W) * 100,
        yPct: (ly / VIEW_H) * 100,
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
          <span className={styles.chartHeadSep} aria-hidden="true">
            ·
          </span>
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
        <div className={styles.chartBody}>
          <div className={styles.chartPlotRow}>
            <div className={styles.chartYAxis} aria-hidden="true">
              <span>{`${yMax.toFixed(0)}%`}</span>
              <span>0%</span>
            </div>

            <div className={styles.chartPlotWrap}>
              <svg
                viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
                preserveAspectRatio="none"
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

                {activeBands.map((b) => (
                  <rect
                    key={b.key}
                    x={b.x}
                    y={PAD_Y}
                    width={b.w}
                    height={PLOT_H}
                    className={styles.chartAlertBand}
                  />
                ))}

                <line
                  x1={0}
                  x2={VIEW_W}
                  y1={PAD_Y}
                  y2={PAD_Y}
                  className={styles.chartGridLine}
                  strokeDasharray="3 4"
                  vectorEffect="non-scaling-stroke"
                />
                <line
                  x1={0}
                  x2={VIEW_W}
                  y1={PAD_Y + PLOT_H}
                  y2={PAD_Y + PLOT_H}
                  className={styles.chartGridLine}
                  vectorEffect="non-scaling-stroke"
                />

                {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
                {linePath && (
                  <path
                    d={linePath}
                    className={styles.chartLinePath}
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </svg>

              {lastPt && (
                <span
                  className={lastPt.active ? styles.chartDotAlarm : styles.chartDotNormal}
                  style={{
                    left: `${lastPt.xPct.toFixed(2)}%`,
                    top: `${lastPt.yPct.toFixed(2)}%`,
                  }}
                  aria-hidden="true"
                />
              )}
            </div>
          </div>

          <div className={styles.chartXAxis} aria-hidden="true">
            {xTicks.map((t) => (
              <span key={t.key}>{t.label}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
