// 추이 도구 결과(tool "trend")를 '기준 대비 %' 선 그래프로 그린다(G-5, 12-15). 표(ToolTable)는 그대로 두고 그 위에 붙인다.
// - 굴뚝 하나: ratio_pct 칸 한 줄. 사업장: 굴뚝별 칸(s_*, 단위 %)마다 한 줄.
// - 값이 없는 칸에서는 선을 끊는다. 100%(허용기준) 선을 함께 그린다.
// - 값은 도구가 계산한 그대로 쓰고, 화면은 모양만 그린다.
import { cell, type ToolResultView } from "./ToolTable";
import styles from "./ToolChart.module.css";

const W = 640, H = 220, PAD = { l: 44, r: 12, t: 12, b: 28 };
const IW = W - PAD.l - PAD.r, IH = H - PAD.t - PAD.b;
const COLORS = ["var(--accent)", "var(--series-2)", "var(--extra-item)", "var(--siren-blue)", "var(--lv-caution)", "var(--text-2)"];
const DASH = ["", "6 4", "2 3"];

export interface Series { key: string; label: string; values: (number | null)[] }

/** 그릴 선들: 굴뚝 하나면 ratio_pct, 사업장이면 % 단위 굴뚝 칸(s_*). 그릴 게 없으면 빈 목록 */
export function seriesOf(r: ToolResultView): Series[] {
  if (r.tool !== "trend" || r.rows.length < 2) return [];
  const pct = r.columns.filter((c) => c.unit === "%" && (c.key === "ratio_pct" || c.key.startsWith("s_")));
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return pct
    .map((c) => ({ key: c.key, label: c.key === "ratio_pct" ? c.label : c.label.replace(/ 기준 대비.*$/, ""), values: r.rows.map((row) => num(row[c.key])) }))
    .filter((s) => s.values.some((v) => v !== null));
}

/** 값이 있는 칸끼리 이은 경로(빈 칸에서 끊는다) */
export function pathOf(values: (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = "", pen = false;
  values.forEach((v, i) => {
    if (v === null) { pen = false; return; }
    d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    pen = true;
  });
  return d;
}

export default function ToolChart({ result }: { result: ToolResultView }) {
  const series = seriesOf(result);
  if (!series.length) return null;
  const n = result.rows.length;
  const top = Math.max(110, ...series.flatMap((s) => s.values.filter((v): v is number => v !== null))) * 1.05;
  const x = (i: number) => PAD.l + (n === 1 ? IW / 2 : (i / (n - 1)) * IW);
  const y = (v: number) => PAD.t + IH - (Math.max(0, v) / top) * IH;
  const ticks = [0, 50, 100, ...(top > 160 ? [Math.round(top / 1.05 / 50) * 50] : [])].filter((t, i, a) => a.indexOf(t) === i && t <= top);
  const xl = [0, Math.floor((n - 1) / 2), n - 1].filter((i, k, a) => a.indexOf(i) === k);
  const label = `${result.title} 그래프: 기준 대비 %, ${series.length}개 선, ${n}개 시점`;
  return (
    <figure className={styles.wrap}>
      <svg viewBox={`0 0 ${W} ${H}`} className={styles.svg} role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className={t === 100 ? styles.limit : styles.grid} />
            <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" className={styles.axis}>{t}%</text>
          </g>
        ))}
        {xl.map((i) => (
          <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} className={styles.axis}>
            {cell(result.rows[i]?.t)}
          </text>
        ))}
        {series.map((s, k) => (
          <path key={s.key} d={pathOf(s.values, x, y)} fill="none" stroke={COLORS[k % COLORS.length]}
            strokeDasharray={DASH[Math.floor(k / COLORS.length) % DASH.length] || undefined} className={styles.line} data-series={s.key} />
        ))}
      </svg>
      <figcaption className={styles.legend}>
        {series.length > 1 && series.map((s, k) => (
          <span key={s.key}><i style={{ background: COLORS[k % COLORS.length] }} aria-hidden="true" />{s.label}</span>
        ))}
        <span className={styles.note}>{series.length === 1 ? `${series[0].label} · ` : ""}가로 점선 = 허용기준 100%</span>
      </figcaption>
    </figure>
  );
}
