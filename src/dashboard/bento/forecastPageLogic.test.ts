import { describe, expect, it } from "vitest";
import type { StackForecast } from "../../forecast/types";
import {
  buildForecastStackRows,
  countForecastFilters,
  filterForecastRows,
  summarizeLastOutcomes,
} from "./forecastPageLogic";

function fc(over: Partial<StackForecast>): StackForecast {
  return {
    site_id: "S1",
    stack_key: "x|가|1",
    facility_name: "가나화학",
    stack_no: "1",
    region: "울산 남구",
    item: "nox",
    measured_at: "2026-12-08T16:30:00",
    ratio_pct: 40,
    stage: "정상",
    rule: "normal",
    history_ratio: [],
    entry_prob_60m: 0.05,
    threshold: 0.4,
    pred_ratio_60m: 42,
    model_id: "N5.2-C",
    history_cohort: "complete",
    shap_top3: [],
    last_outcome: null,
    ...over,
  };
}

describe("buildForecastStackRows", () => {
  it("NOx·SOx를 굴뚝 한 줄로 묶고, 진입 예상 쪽을 대표로 둔다", () => {
    const rows = buildForecastStackRows([
      fc({ item: "nox", entry_prob_60m: 0.1 }),
      fc({ item: "sox", entry_prob_60m: 0.5, rule: "model_entry", stage: "경고" }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].primary.item).toBe("sox");
    expect(rows[0].entry).toBe(true);
    expect(rows[0].prob).toBe(0.5);
    expect(rows[0].grade).toBe("높음");
  });

  it("진입 예상 → 확률 순 → 이미 90% 이상 순으로 정렬하고 site_id 없는 레코드는 뺀다", () => {
    const rows = buildForecastStackRows([
      fc({ site_id: "A", facility_name: "다", entry_prob_60m: 0.3 }),
      fc({ site_id: "B", facility_name: "나", entry_prob_60m: null, ratio_pct: 95, stage: "위험" }),
      fc({ site_id: "C", facility_name: "가", entry_prob_60m: 0.2, rule: "model_entry", stage: "경고" }),
      fc({ site_id: undefined, facility_name: "없음" }),
    ]);
    expect(rows.map((r) => r.siteId)).toEqual(["C", "A", "B"]);
    expect(rows[2].alreadyInRisk).toBe(true);
  });
});

describe("filterForecastRows / countForecastFilters", () => {
  const rows = buildForecastStackRows([
    fc({ site_id: "A", facility_name: "울산화학", rule: "model_entry", stage: "경고", entry_prob_60m: 0.6 }),
    fc({ site_id: "B", facility_name: "포항제철", region: "경북 포항시", entry_prob_60m: 0.25 }),
    fc({ site_id: "C", facility_name: "당진발전", region: "충남 당진시", entry_prob_60m: 0.01 }),
  ]);

  it("필터별 건수", () => {
    expect(countForecastFilters(rows)).toEqual({ entry: 1, likely: 2 });
  });

  it("진입 예상·가능성·전체와 검색", () => {
    expect(filterForecastRows(rows, "entry", "").map((r) => r.siteId)).toEqual(["A"]);
    expect(filterForecastRows(rows, "likely", "").map((r) => r.siteId)).toEqual(["A", "B"]);
    expect(filterForecastRows(rows, "likely", "포항").map((r) => r.siteId)).toEqual(["B"]);
    expect(filterForecastRows(rows, "likely", "당진")).toEqual([]); // 가능성 낮음은 목록에 없다
  });
});

describe("summarizeLastOutcomes", () => {
  it("물질별 직전 예측 채점을 API 값(헛경보 포함) 그대로 세고 표시 이름표만 오경보로 바꾼다", () => {
    const out = summarizeLastOutcomes([
      fc({ last_outcome: { predicted_entry: true, actual_max_ratio: 92, result: "맞춤" } }),
      fc({ item: "sox", last_outcome: { predicted_entry: true, actual_max_ratio: 60, result: "헛경보" } }),
      fc({ site_id: "B", last_outcome: { predicted_entry: false, actual_max_ratio: 95, result: "놓침" } }),
      fc({ site_id: "C" }),
    ]);
    expect(out).toEqual({ 맞춤: 1, 놓침: 1, 헛경보: 1, "채점 불가": 0 });
  });
});
