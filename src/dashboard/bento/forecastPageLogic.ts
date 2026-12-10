// AI 사전 예측 메뉴(12-08) 계산: 굴뚝 단위로 묶고, 거르고, 정렬하고, 직전 예측 채점을 센다.
// 실측 단계(경고 메뉴)와 섞지 않는다. 여기서는 모델이 본 60분 뒤만 다룬다.
import {
  isAlreadyInRisk,
  isImminentRiskHighlight,
  riskGradeOf,
} from "../../forecast/forecastLogic";
import type { OutcomeResult, RiskGrade, StackForecast } from "../../forecast/types";

// 12-08: '예측 전체'(약 2,900줄)는 뺐다. 그리기만 무겁고 굴뚝 하나 찾기는 추세 분석·검색이 한다
export type ForecastPageFilter = "entry" | "likely";

export interface ForecastStackRow {
  key: string;
  siteId: string;
  stackNo: string;
  name: string;
  region: string;
  /** 이 굴뚝에서 먼저 보여 줄 물질 (진입 예상 > 확률 높은 쪽) */
  primary: StackForecast;
  nox: StackForecast | null;
  sox: StackForecast | null;
  /** AI가 60분 안 90% 진입을 예측했다 (rule = model_entry) */
  entry: boolean;
  grade: RiskGrade | null;
  /** 두 물질 중 큰 진입 확률 (없으면 null) */
  prob: number | null;
  /** 지금 이미 90% 이상이라 진입 예측 대상이 아니다 */
  alreadyInRisk: boolean;
}

const GRADE_RANK: Record<RiskGrade, number> = { 높음: 3, 보통: 2, 낮음: 1 };

function rowScore(fc: StackForecast): number {
  const entry = isImminentRiskHighlight(fc) ? 10 : 0;
  return entry + (fc.entry_prob_60m ?? -1);
}

/** 예측 레코드(굴뚝 × 물질)를 굴뚝 한 줄로 묶는다. site_id 없는 레코드는 화면 사업장과 이을 수 없어 뺀다. */
export function buildForecastStackRows(forecasts: readonly StackForecast[]): ForecastStackRow[] {
  const groups = new Map<string, { nox: StackForecast | null; sox: StackForecast | null; first: StackForecast }>();
  for (const fc of forecasts) {
    if (!fc.site_id) continue;
    const key = `${fc.site_id}:${fc.stack_no}`;
    const g = groups.get(key) ?? { nox: null, sox: null, first: fc };
    if (fc.item === "nox") g.nox = fc;
    else g.sox = fc;
    groups.set(key, g);
  }

  const rows: ForecastStackRow[] = [];
  for (const [key, g] of groups) {
    const items = [g.nox, g.sox].filter((x): x is StackForecast => x !== null);
    const primary = [...items].sort((a, b) => rowScore(b) - rowScore(a))[0] ?? g.first;
    let grade: RiskGrade | null = null;
    let prob: number | null = null;
    for (const fc of items) {
      const gr = riskGradeOf(fc);
      if (gr && (!grade || GRADE_RANK[gr] > GRADE_RANK[grade])) grade = gr;
      if (fc.entry_prob_60m !== null && (prob === null || fc.entry_prob_60m > prob)) prob = fc.entry_prob_60m;
    }
    rows.push({
      key,
      siteId: g.first.site_id as string,
      stackNo: g.first.stack_no,
      name: g.first.facility_name,
      region: g.first.region,
      primary,
      nox: g.nox,
      sox: g.sox,
      entry: items.some(isImminentRiskHighlight),
      grade,
      prob,
      alreadyInRisk: items.some(isAlreadyInRisk),
    });
  }
  return rows.sort(compareForecastRows);
}

/** 진입 예상 → 진입 확률 높은 순 → 이미 90% 이상 → 예측 없음, 같으면 가나다 */
export function compareForecastRows(a: ForecastStackRow, b: ForecastStackRow): number {
  if (a.entry !== b.entry) return a.entry ? -1 : 1;
  const pa = a.prob ?? -1;
  const pb = b.prob ?? -1;
  if (pa !== pb) return pb - pa;
  if (a.alreadyInRisk !== b.alreadyInRisk) return a.alreadyInRisk ? -1 : 1;
  return a.name.localeCompare(b.name, "ko") || a.stackNo.localeCompare(b.stackNo, "ko", { numeric: true });
}

/** 필터: 진입 예상(모델이 경고로 올림) / 가능성 높음·보통(진입 예상 포함) */
/** 채점 칩으로 거를 수 있는 결과 ("채점 불가"는 칩이 없다) */
export type OutcomeFilter = "맞춤" | "놓침" | "헛경보";

function matchesQuery(r: ForecastStackRow, q: string): boolean {
  if (!q) return true;
  return (
    r.name.toLowerCase().includes(q) ||
    r.region.toLowerCase().includes(q) ||
    r.siteId.toLowerCase().includes(q)
  );
}

/**
 * 직전 예측 채점 결과로 거른다. 채점 칩 숫자(summarizeLastOutcomes)가 물질 단위라
 * 목록도 물질 단위로 펼친다: 같은 굴뚝에서 NOx·SOx가 둘 다 맞으면 두 줄이고, 각 줄의 primary가 그 물질이다.
 * 진입 예상·가능성 필터와는 따로 동작한다(놓침은 대개 진입 예상 목록에 없다).
 */
export function filterRowsByOutcome(
  rows: readonly ForecastStackRow[],
  result: OutcomeFilter,
  query: string,
): ForecastStackRow[] {
  const q = query.trim().toLowerCase();
  const out: ForecastStackRow[] = [];
  for (const r of rows) {
    if (!matchesQuery(r, q)) continue;
    for (const fc of [r.nox, r.sox]) {
      if (fc && fc.last_outcome?.result === result) {
        out.push({ ...r, key: `${r.key}:${fc.item}`, primary: fc });
      }
    }
  }
  return out;
}

export function filterForecastRows(
  rows: readonly ForecastStackRow[],
  filter: ForecastPageFilter,
  query: string,
): ForecastStackRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => {
    if (filter === "entry" ? !r.entry : !(r.entry || r.grade === "높음" || r.grade === "보통")) return false;
    return matchesQuery(r, q);
  });
}

export function countForecastFilters(rows: readonly ForecastStackRow[]): Record<ForecastPageFilter, number> {
  let entry = 0;
  let likely = 0;
  for (const r of rows) {
    if (r.entry) entry += 1;
    if (r.entry || r.grade === "높음" || r.grade === "보통") likely += 1;
  }
  return { entry, likely };
}

/** 60분 전 예측이 실제로 맞았는지(물질별 레코드 기준) */
export function summarizeLastOutcomes(forecasts: readonly StackForecast[]): Record<OutcomeResult, number> {
  const out: Record<OutcomeResult, number> = { 맞춤: 0, 놓침: 0, 헛경보: 0, "채점 불가": 0 };
  for (const fc of forecasts) {
    if (!fc.site_id || !fc.last_outcome) continue;
    out[fc.last_outcome.result] += 1;
  }
  return out;
}
