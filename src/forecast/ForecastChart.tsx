// 최근 3시간(30분 간격 6점) 비율 선 그래프 + 1시간 뒤 예상점(점선) + 70/80/90/100% 기준선.
// 70/80/90/100% 라벨은 오른쪽 전용 거터에 배치해 예측선·수치와 절대 겹치지 않는다.
import {
  buildHistoryTimeLabels,
  formatDeltaPp,
  formatForecastWindow,
  formatRatioPct,
  predDelta,
} from "./forecastLogic";
import type { StackForecast } from "./types";
import styles from "./ForecastPanelSection.module.css";

interface Props {
  row: StackForecast;
  /** 확장 패널용 큰 그래프 크기 */
  large?: boolean;
}

const THRESHOLDS = [
  { value: 100, label: "100 초과", color: "var(--lv-exceed)" },
  { value: 90, label: "90 위험", color: "var(--lv-risk)" },
  { value: 80, label: "80 경고", color: "var(--lv-warn)" },
  { value: 70, label: "70 주의", color: "var(--lv-caution)" },
] as const;

export default function ForecastChart({ row, large = false }: Props) {
  const W = large ? 580 : 468;
  const H = large ? 236 : 196;
  const PAD_L = 44;
  const PAD_R = 66;
  const PAD_T = 26;
  const PAD_B = 30;

  const hist = row.history_ratio.slice(-6);
  const timeLabels = buildHistoryTimeLabels(row.measured_at, hist.length);
  const { measuredTime, targetTime } = formatForecastWindow(row.measured_at);
  const itemText = row.item === "sox" ? "SOx" : "NOx";

  const numericVals = [
    ...hist.filter((v): v is number => v !== null && Number.isFinite(v)),
    ...(row.pred_ratio_60m !== null ? [row.pred_ratio_60m] : []),
  ];
  const maxVal = numericVals.length > 0 ? Math.max(...numericVals) : 100;
  const yMax = Math.max(120, Math.ceil((maxVal + 18) / 10) * 10);
  const yMin = 0;

  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  // 0..5는 최근 3시간(30분 간격), +60분 예측점은 index 7에 배치해 시간 비례 유지
  const totalSpan = 7;
  const xAt = (slot: number) => PAD_L + (slot / totalSpan) * plotW;
  const yAt = (val: number) => {
    const clamped = Math.max(yMin, Math.min(yMax, val));
    return PAD_T + (1 - (clamped - yMin) / (yMax - yMin)) * plotH;
  };

  // null 구간에서 선 끊김 처리
  const segments: Array<Array<{ x: number; y: number; val: number; idx: number }>> = [];
  let currentSeg: Array<{ x: number; y: number; val: number; idx: number }> = [];
  hist.forEach((v, idx) => {
    if (v !== null && Number.isFinite(v)) {
      currentSeg.push({ x: xAt(idx), y: yAt(v), val: v, idx });
    } else if (currentSeg.length > 0) {
      segments.push(currentSeg);
      currentSeg = [];
    }
  });
  if (currentSeg.length > 0) segments.push(currentSeg);

  const lastValid = [...hist]
    .map((val, idx) => ({ val, idx }))
    .reverse()
    .find((p) => p.val !== null && Number.isFinite(p.val));

  const lastX = xAt(5);
  const predX = xAt(7);
  const hasPred = row.pred_ratio_60m !== null && Number.isFinite(row.pred_ratio_60m);
  const predY = hasPred ? yAt(row.pred_ratio_60m!) : null;
  const deltaText = hasPred ? formatDeltaPp(predDelta(row)) : "";
  const yTicks = [0, 35, 70, 100];

  return (
    <div className={styles.chartWrap}>
      <div className={styles.chartLegend}>
        <span className={styles.legendItem}>
          <span className={styles.legendSolid} aria-hidden="true" />
          <span>{measuredTime} 측정까지 최근 3시간</span>
        </span>
        {hasPred && (
          <span className={styles.legendItem}>
            <span className={styles.legendDashed} aria-hidden="true" />
            <span>
              {targetTime} 예상 ({formatRatioPct(row.pred_ratio_60m)}
              {deltaText ? `, ${deltaText}` : ""})
            </span>
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={styles.chartSvg}
        role="img"
        aria-label={`${row.facility_name} 굴뚝 ${row.stack_no} ${itemText} ${measuredTime} 측정 기준 최근 3시간 및 ${targetTime} 예상 그래프`}
      >
        {/* 예측 구간(+60분) 음영 */}
        <rect
          x={lastX}
          y={PAD_T}
          width={W - PAD_R - lastX}
          height={plotH}
          fill="rgba(167, 139, 250, 0.08)"
        />
        <line
          x1={lastX}
          x2={lastX}
          y1={PAD_T}
          y2={H - PAD_B}
          stroke="rgba(167, 139, 250, 0.45)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* Y축 보조 격자 */}
        {yTicks.map((t) => (
          <g key={t}>
            <line
              x1={PAD_L}
              x2={W - PAD_R}
              y1={yAt(t)}
              y2={yAt(t)}
              stroke="rgba(255, 255, 255, 0.06)"
              strokeWidth="1"
            />
            <text
              x={PAD_L - 8}
              y={yAt(t) + 4}
              textAnchor="end"
              fill="var(--text-3)"
              fontSize="11"
              className={styles.svgMono}
            >
              {t}%
            </text>
          </g>
        ))}

        {/* 70 / 80 / 90 / 100% 단계 기준선 — 오른쪽 전용 거터에 라벨 배치해 겹침 없음 */}
        {THRESHOLDS.map((th) => {
          const y = yAt(th.value);
          return (
            <g key={th.value}>
              <line
                x1={PAD_L}
                x2={W - PAD_R}
                y1={y}
                y2={y}
                stroke={th.color}
                strokeOpacity={th.value >= 90 ? 0.68 : 0.42}
                strokeWidth={th.value === 90 || th.value === 100 ? 1.25 : 1}
                strokeDasharray={th.value === 100 ? "5 3" : "3 4"}
              />
              <text
                x={W - PAD_R + 7}
                y={y + 3.5}
                textAnchor="start"
                fill={th.color}
                fillOpacity={0.92}
                fontSize="11"
                fontWeight="600"
                className={styles.svgMono}
              >
                {th.label}
              </text>
            </g>
          );
        })}

        {/* 결측(null) 칸 표시 */}
        {hist.map((v, idx) =>
          v === null ? (
            <g key={`gap-${idx}`}>
              <line
                x1={xAt(idx)}
                x2={xAt(idx)}
                y1={PAD_T + 8}
                y2={H - PAD_B - 6}
                stroke="rgba(250, 204, 21, 0.35)"
                strokeWidth="1"
                strokeDasharray="2 3"
              />
              <text
                x={xAt(idx)}
                y={H - PAD_B - 10}
                textAnchor="middle"
                fill="var(--lv-caution)"
                fillOpacity="0.88"
                fontSize="10.5"
              >
                결측
              </text>
            </g>
          ) : null,
        )}

        {/* 최근 3시간 실측 선 */}
        {segments.map((seg, sIdx) => {
          if (seg.length < 2) return null;
          const d = seg.map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");
          return (
            <path
              key={sIdx}
              d={d}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}

        {/* 최근 3시간 실측 점 */}
        {hist.map((v, idx) => {
          if (v === null || !Number.isFinite(v)) return null;
          const isLatest = idx === hist.length - 1;
          return (
            <g key={`pt-${idx}`}>
              <circle
                cx={xAt(idx)}
                cy={yAt(v)}
                r={isLatest ? 5 : 3.5}
                fill={isLatest ? "var(--accent)" : "var(--panel-solid)"}
                stroke="var(--accent)"
                strokeWidth={isLatest ? 2.2 : 1.8}
              />
            </g>
          );
        })}

        {/* 1시간 뒤 회귀 예상점 (점선 연결, 값이 없으면 생략) */}
        {hasPred && predY !== null && (
          <g>
            {lastValid && (
              <line
                x1={xAt(lastValid.idx)}
                y1={yAt(lastValid.val!)}
                x2={predX}
                y2={predY}
                stroke="var(--series-2)"
                strokeWidth="2.3"
                strokeDasharray="6 4"
              />
            )}
            <circle cx={predX} cy={predY} r="9" fill="rgba(167, 139, 250, 0.22)" />
            <circle
              cx={predX}
              cy={predY}
              r="4.8"
              fill="var(--panel-solid)"
              stroke="var(--series-2)"
              strokeWidth="2.5"
            />
            <text
              x={predX - 2}
              y={Math.max(16, predY - 12)}
              textAnchor="end"
              fill="#e9d5ff"
              fontSize="12"
              fontWeight="700"
              className={styles.svgMono}
            >
              예상 {formatRatioPct(row.pred_ratio_60m)}
            </text>
          </g>
        )}

        {/* X축 시각 라벨 */}
        {[0, 2, 4, 5].map((idx) => (
          <text
            key={`xl-${idx}`}
            x={xAt(idx)}
            y={H - 10}
            textAnchor="middle"
            fill={idx === 5 ? "var(--text)" : "var(--text-3)"}
            fontWeight={idx === 5 ? "700" : "400"}
            fontSize="11"
            className={styles.svgMono}
          >
            {timeLabels[idx]}
          </text>
        ))}
        <text
          x={predX}
          y={H - 10}
          textAnchor="middle"
          fill="#c4b5fd"
          fontWeight="700"
          fontSize="11"
          className={styles.svgMono}
        >
          {targetTime}
        </text>
      </svg>
    </div>
  );
}
