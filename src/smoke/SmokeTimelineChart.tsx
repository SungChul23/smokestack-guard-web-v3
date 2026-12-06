// 카메라 상세 하단 타임라인 차트 (영상 전체 폭 · 흔들림 없는 고정 레이아웃).
// x축: 영상 시간, y축: 연기 면적(% 곡선), 확정 대기/확정 구간 배경 띠, 확정·최대 면적 마커, 클릭·드래그 탐색.
import { useMemo, useRef, type PointerEvent as ReactPointerEvent } from "react";
import {
  computeAreaPct,
  DEFAULT_SMOKE_CONF,
  filterBoxes,
  formatAreaPct,
  formatTimeMMSS,
  formatTimePrecise,
} from "./smokeLogic";
import type { SmokeEpisode, VideoDetection } from "./types";
import styles from "./SmokeWallView.module.css";

interface SmokeTimelineChartProps {
  video: VideoDetection;
  currentTime: number;
  episodes: ReadonlyArray<SmokeEpisode>;
  onSeek: (sec: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
}

const W = 1040;
const H = 148;
const PAD = { l: 50, r: 22, t: 16, b: 26 };
const IW = W - PAD.l - PAD.r;
const IH = H - PAD.t - PAD.b;

export default function SmokeTimelineChart({
  video,
  currentTime,
  episodes,
  onSeek,
  onScrubStart,
  onScrubEnd,
}: SmokeTimelineChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const draggingRef = useRef(false);

  const series = useMemo(() => {
    const pts = video.frames.map((f) => {
      const kept = filterBoxes(f.boxes, DEFAULT_SMOKE_CONF);
      return {
        t: f.t,
        areaPct: computeAreaPct(kept),
      };
    });
    const peakArea = pts.reduce((acc, p) => Math.max(acc, p.areaPct), 0);
    const yMaxArea = Math.max(12, Math.ceil((peakArea + 2) / 5) * 5);
    return { pts, yMaxArea };
  }, [video]);

  const dur = Math.max(1, video.duration);
  const xOf = (t: number) => PAD.l + (Math.max(0, Math.min(dur, t)) / dur) * IW;
  const yArea = (pct: number) =>
    PAD.t + IH * (1 - Math.max(0, Math.min(series.yMaxArea, pct)) / series.yMaxArea);

  const { linePath, areaPath } = useMemo(() => {
    const pts = series.pts;
    if (pts.length === 0) return { linePath: "", areaPath: "" };
    const coords = pts.map((p) => `${xOf(p.t).toFixed(1)},${yArea(p.areaPct).toFixed(1)}`);
    const lp = `M${coords.join(" L")}`;
    const baseY = (PAD.t + IH).toFixed(1);
    const ap = `${lp} L${xOf(pts[pts.length - 1].t).toFixed(1)},${baseY} L${xOf(pts[0].t).toFixed(1)},${baseY} Z`;
    return { linePath: lp, areaPath: ap };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, dur]);

  const timeTicks = useMemo(() => {
    const step = dur <= 30 ? 5 : 10;
    const arr: number[] = [];
    for (let t = 0; t <= dur; t += step) arr.push(t);
    if (arr[arr.length - 1] !== dur) arr.push(dur);
    return arr;
  }, [dur]);

  const seekFromClientX = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const frac = Math.max(0, Math.min(1, (svgX - PAD.l) / IW));
    onSeek(Number((frac * dur).toFixed(2)));
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    draggingRef.current = true;
    onScrubStart?.();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    seekFromClientX(e.clientX);
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    seekFromClientX(e.clientX);
  };

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    onScrubEnd?.();
  };

  const playX = xOf(currentTime);

  return (
    <section
      className={styles.timelineCard}
      data-testid="smoke-timeline-card"
      aria-label="영상 연기 탐지 타임라인 차트"
    >
      <div className={styles.timelineHead}>
        <div className={styles.timelineTitleWrap}>
          <h3 className={styles.panelHeadingSm}>타임라인 분석</h3>
          <span className={styles.timelineHint}>차트를 클릭하거나 끌어 원하는 시점으로 이동하세요</span>
        </div>
        <div className={styles.timelineLegend} aria-label="차트 범례">
          <span className={styles.legendItem}>
            <span className={styles.legendSwatchLine} aria-hidden="true" />
            연기 면적 (%)
          </span>
          <span className={styles.legendItem}>
            <span className={styles.legendSwatchBand} aria-hidden="true" />
            확정 구간
          </span>
          <span className={styles.legendItem}>
            <span className={styles.legendSwatchConfirm} aria-hidden="true" />
            감지 확정
          </span>
          <span className={styles.legendItem}>
            <span className={styles.legendSwatchPeak} aria-hidden="true" />
            최대 면적
          </span>
        </div>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className={styles.timelineSvg}
        data-testid="smoke-timeline-svg"
        role="slider"
        aria-label="영상 타임라인 탐색"
        aria-valuemin={0}
        aria-valuemax={dur}
        aria-valuenow={Number(currentTime.toFixed(1))}
        aria-valuetext={`${formatTimePrecise(currentTime)} / ${formatTimePrecise(dur)}`}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={(e) => {
          const step = 1 / Math.max(1, video.fps);
          if (e.key === "ArrowRight") {
            e.preventDefault();
            onSeek(Math.min(dur, currentTime + step));
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            onSeek(Math.max(0, currentTime - step));
          }
        }}
      >
        <defs>
          <linearGradient id="smokeAreaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fb923c" stopOpacity="0.3" />
            <stop offset="100%" stopColor="#fb923c" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* 배경 플롯 영역 */}
        <rect x={PAD.l} y={PAD.t} width={IW} height={IH} fill="rgba(11, 15, 20, 0.72)" rx="4" />

        {/* 확정 대기 (start → confirmed_at) & 확정 구간 (confirmed_at → end) 배경 띠 */}
        {episodes.map((ep) => {
          const startX = xOf(ep.start);
          const confX = xOf(ep.confirmed_at);
          const endX = xOf(ep.end);
          return (
            <g key={ep.id}>
              {confX > startX && (
                <rect
                  x={startX}
                  y={PAD.t}
                  width={Math.max(2, confX - startX)}
                  height={IH}
                  fill="rgba(250, 204, 21, 0.14)"
                />
              )}
              <rect
                x={confX}
                y={PAD.t}
                width={Math.max(3, endX - confX)}
                height={IH}
                fill="rgba(251, 146, 60, 0.16)"
              />
            </g>
          );
        })}

        {/* 수평 격자선 (면적 기준 0%, 50%, 100%) */}
        {[0, 0.5, 1].map((f) => {
          const val = series.yMaxArea * f;
          const y = yArea(val);
          return (
            <g key={f}>
              <line
                x1={PAD.l}
                x2={PAD.l + IW}
                y1={y}
                y2={y}
                stroke="rgba(148, 163, 184, 0.14)"
                strokeDasharray={f === 0 ? undefined : "3 4"}
              />
              <text x={PAD.l - 8} y={y + 4} textAnchor="end" className={styles.chartTick}>
                {formatAreaPct(val, 1)}
              </text>
            </g>
          );
        })}

        {/* 연기 면적 비율(%) 곡선 + 그라데이션 채우기 */}
        {areaPath && <path d={areaPath} fill="url(#smokeAreaFill)" />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="#fb923c"
            strokeWidth="2.2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* 감지 확정 시점 수직 마커 & 최대 면적 포인트 */}
        {episodes.map((ep) => {
          const confX = xOf(ep.confirmed_at);
          const peakX = xOf(ep.peak_time);
          const peakY = yArea(ep.max_area);
          return (
            <g key={`${ep.id}-markers`}>
              <line
                x1={confX}
                x2={confX}
                y1={PAD.t}
                y2={PAD.t + IH}
                stroke="#f59e0b"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
              <circle cx={confX} cy={PAD.t + 5} r="3.5" fill="#f59e0b" />
              <circle
                cx={peakX}
                cy={peakY}
                r="4.5"
                fill="#ef4444"
                stroke="#fff7ed"
                strokeWidth="1.5"
              />
            </g>
          );
        })}

        {/* x축 시간 눈금 */}
        {timeTicks.map((t) => {
          const tx = xOf(t);
          const anchor = t === 0 ? "start" : t === dur ? "end" : "middle";
          return (
            <text key={t} x={tx} y={H - 8} textAnchor={anchor} className={styles.chartTick}>
              {formatTimeMMSS(t)}
            </text>
          );
        })}

        {/* 현재 재생 위치 세로선 + 상단 핸들 */}
        <line
          x1={playX}
          x2={playX}
          y1={PAD.t - 5}
          y2={PAD.t + IH}
          stroke="#f8fafc"
          strokeWidth="2"
        />
        <polygon
          points={`${playX - 5.5},${PAD.t - 7} ${playX + 5.5},${PAD.t - 7} ${playX},${PAD.t + 1}`}
          fill="#f8fafc"
        />
      </svg>
    </section>
  );
}
