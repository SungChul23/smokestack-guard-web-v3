import { describe, expect, it } from "vitest";
import {
  aiWarningDescription,
  buildHistoryTimeLabels,
  featureLabel,
  findStackForecastPair,
  formatDeltaPp,
  formatFeatureValue,
  formatForecastClock,
  formatForecastWindow,
  formatLastOutcomeText,
  formatProbPct,
  formatRatioPct,
  holdReasonDetail,
  holdReasonLabel,
  isAiWarning,
  isAlreadyInRisk,
  isForecastStale,
  isImminentRiskHighlight,
  isRiskPredicted,
  parseKstIsoMs,
  predDelta,
  primaryForecastForSite,
  riskGradeOf,
  summarizeForecasts,
  summarizeRiskGradesByStack,
} from "./forecastLogic";
import { SAMPLE_FORECASTS } from "./sampleData";
import type { StackForecast } from "./types";

describe("forecastLogic", () => {
  it("summarizes sample forecasts with exact counts and no internal jargon", () => {
    const summary = summarizeForecasts(SAMPLE_FORECASTS);
    expect(summary.appliedCount).toBe(10);
    expect(summary.pendingCount).toBe(4);
    expect(summary.holdCount).toBe(2);
    expect(summary.imminentRiskCount).toBe(3);
    expect(summary.imminentSiteIds).toEqual(["PV-17", "PV-10", "PV-06"]);
    expect(summary.measuredTime).toBe("16:30");
    expect(summary.targetTime).toBe("17:30");
  });

  it("identifies already-in-risk stacks (>=90%) and suppresses entry probability & highlight", () => {
    const exceedRow = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-03")!;
    const dangerRow = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-04")!;
    expect(exceedRow.ratio_pct).toBe(104.0);
    expect(exceedRow.rule).toBe("current_exceed");
    expect(exceedRow.entry_prob_60m).toBeNull();
    expect(exceedRow.shap_top3).toEqual([]);
    expect(isAlreadyInRisk(exceedRow)).toBe(true);
    expect(isAiWarning(exceedRow)).toBe(false);
    expect(isRiskPredicted(exceedRow)).toBe(false);
    expect(isImminentRiskHighlight(exceedRow)).toBe(false);
    expect(riskGradeOf(exceedRow)).toBeNull();

    expect(dangerRow.ratio_pct).toBe(95.0);
    expect(dangerRow.rule).toBe("current_danger");
    expect(isAlreadyInRisk(dangerRow)).toBe(true);
    expect(isAiWarning(dangerRow)).toBe(false);
    expect(isImminentRiskHighlight(dangerRow)).toBe(false);

    // Even if a synthetic row had prob set while ratio >= 90%, guard still suppresses it
    const synthetic: StackForecast = {
      ...exceedRow,
      ratio_pct: 91.2,
      stage: "위험",
      rule: "current_danger",
      entry_prob_60m: 0.85,
      threshold: 0.318,
    };
    expect(isAlreadyInRisk(synthetic)).toBe(true);
    expect(isRiskPredicted(synthetic)).toBe(false);
    expect(riskGradeOf(synthetic)).toBeNull();
  });

  it("distinguishes v2 model_entry warnings and highlights all model_entry warnings regardless of current ratio", () => {
    const onsan = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-17" && r.item === "sox")!;
    const pohang = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-10" && r.item === "sox")!;
    const dara = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-06" && r.item === "sox")!;
    const gwangyang = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-07" && r.item === "sox")!;
    const siheung = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-33" && r.item === "sox")!;

    // 45% + model_entry → AI warning & imminent risk highlight
    expect(onsan.stage).toBe("경고");
    expect(onsan.rule).toBe("model_entry");
    expect(isAiWarning(onsan)).toBe(true);
    expect(isRiskPredicted(onsan)).toBe(true);
    expect(isImminentRiskHighlight(onsan)).toBe(true);
    expect(riskGradeOf(onsan)).toBe("높음");
    expect(aiWarningDescription(onsan)).toBe(
      "지금 45.0%지만 AI가 60분 안에 기준의 90% 진입을 예측했습니다",
    );

    // 75% + model_entry → AI warning & imminent risk highlight
    expect(pohang.stage).toBe("경고");
    expect(pohang.rule).toBe("model_entry");
    expect(isAiWarning(pohang)).toBe(true);
    expect(isRiskPredicted(pohang)).toBe(true);
    expect(isImminentRiskHighlight(pohang)).toBe(true);
    expect(riskGradeOf(pohang)).toBe("높음");

    // 80% + model_entry → AI warning & AI 사전 예측 highlight (v3 unified counting)
    expect(dara.stage).toBe("경고");
    expect(dara.rule).toBe("model_entry");
    expect(isAiWarning(dara)).toBe(true);
    expect(isRiskPredicted(dara)).toBe(true);
    expect(isImminentRiskHighlight(dara)).toBe(true);
    expect(riskGradeOf(dara)).toBe("높음");

    // 84% + current_warn (prob < threshold) → measured warning, NOT AI warning
    expect(gwangyang.stage).toBe("경고");
    expect(gwangyang.rule).toBe("current_warn");
    expect(isAiWarning(gwangyang)).toBe(false);
    expect(isImminentRiskHighlight(gwangyang)).toBe(false);
    expect(riskGradeOf(gwangyang)).toBe("보통");

    // 3% 정상 + normal + prob 0.002 → 낮음
    expect(siheung.rule).toBe("normal");
    expect(isAiWarning(siheung)).toBe(false);
    expect(isRiskPredicted(siheung)).toBe(false);
    expect(isImminentRiskHighlight(siheung)).toBe(false);
    expect(riskGradeOf(siheung)).toBe("낮음");

    // Legacy historical record: stage 정상 + rule normal + prob >= threshold still highlights
    const legacyRow: StackForecast = {
      ...onsan,
      stage: "정상",
      rule: "normal",
    };
    expect(isAiWarning(legacyRow)).toBe(false);
    expect(isImminentRiskHighlight(legacyRow)).toBe(true);
  });

  it("assigns 보통 grade when probability is between 50% and 100% of threshold", () => {
    const gwangyang = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-07" && r.item === "sox")!;
    expect(riskGradeOf(gwangyang)).toBe("보통");
  });

  it("formats %p delta, ratios, probabilities, measurement clock, and last outcome", () => {
    const gwangyang = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-07" && r.item === "sox")!;
    const seohae = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-09" && r.item === "sox")!;

    expect(formatDeltaPp(predDelta(gwangyang))).toBe("+4.4%p");
    expect(formatDeltaPp(predDelta(seohae))).toBe("-6.6%p");
    expect(formatDeltaPp(0.01)).toBe("0.0%p");
    expect(formatDeltaPp(null)).toBe("");

    expect(formatRatioPct(45)).toBe("45.0%");
    expect(formatRatioPct(null)).toBe("—");
    expect(formatProbPct(0.4)).toBe("40%");
    expect(formatProbPct(0.002)).toBe("0%");

    const win = formatForecastWindow("2026-12-01T16:30:00");
    expect(win.measuredLabel).toBe("16:30 측정");
    expect(win.targetTime).toBe("17:30");

    expect(buildHistoryTimeLabels("2026-12-01T16:30:00", 6)).toEqual([
      "14:00",
      "14:30",
      "15:00",
      "15:30",
      "16:00",
      "16:30",
    ]);

    expect(
      formatLastOutcomeText({
        predicted_entry: false,
        actual_max_ratio: 76.0,
        result: "맞춤",
      }),
    ).toBe("직전 예측: 진입 안 함 → 실제 76.0%, 맞춤");

    expect(
      formatLastOutcomeText({
        predicted_entry: true,
        actual_max_ratio: 82.4,
        result: "헛경보",
      }),
    ).toBe("직전 예측: 진입 예측 → 실제 82.4%, 오경보");
  });

  it("maps Korean feature labels, units, v2 & legacy hold reasons, and stack NOx/SOx pairs", () => {
    expect(featureLabel("ratio_rolling_max_3h")).toBe("최근 3시간 최고");
    expect(featureLabel("ratio_diff_30m")).toBe("30분 변화");
    expect(featureLabel("headroom_pct")).toBe("기준까지 여유");
    expect(formatFeatureValue(13.8, "%p")).toBe("+13.8%p");
    expect(formatFeatureValue(5, "회")).toBe("5회");
    expect(holdReasonLabel("observation_invalid")).toBe("측정 이상");
    expect(holdReasonLabel("status_not_ok")).toBe("측정 이상");
    expect(holdReasonLabel("insufficient_history")).toBe("이력 부족");
    expect(holdReasonLabel("comm_error")).toBe("통신 불량");
    expect(holdReasonDetail("observation_invalid")).toContain("점검·교정·미수신");
    expect(holdReasonDetail("status_not_ok")).toBe(holdReasonDetail("observation_invalid"));

    const pair = findStackForecastPair(SAMPLE_FORECASTS, "PV-17", "1");
    expect(pair.sox?.entry_prob_60m).toBe(0.4);
    expect(pair.nox?.entry_prob_60m).toBeNull();

    const primary = primaryForecastForSite(SAMPLE_FORECASTS, "PV-17", "1");
    expect(primary?.item).toBe("sox");
  });

  it("checks staleness by generated_at (70m) and falls back to as_of (150m)", () => {
    const asOf = "2026-12-08T16:30:00";
    const asOfMs = parseKstIsoMs(asOf);
    expect(asOfMs).toBe(Date.UTC(2026, 11, 8, 7, 30, 0));
    const gen = "2026-12-08T17:52:00";
    const genMs = parseKstIsoMs(gen) as number;
    const min = 60 * 1000;

    expect(isForecastStale(gen, asOf, genMs + 69 * min)).toBe(false);
    expect(isForecastStale(gen, asOf, genMs + 71 * min)).toBe(true);
    // 공개 자료 지연으로 as_of가 100분 전이어도 계산이 10분 전이면 정상
    expect(isForecastStale("2026-12-08T18:00:00", asOf, (asOfMs as number) + 100 * min)).toBe(false);
    // generated_at 없음 → as_of 150분 기준
    expect(isForecastStale(null, asOf, (asOfMs as number) + 149 * min)).toBe(false);
    expect(isForecastStale(null, asOf, (asOfMs as number) + 151 * min)).toBe(true);
    expect(isForecastStale(null, null, (asOfMs as number) + 600 * min)).toBe(false);
    expect(isForecastStale(null, "not-a-date", (asOfMs as number) + 600 * min)).toBe(false);

    expect(formatForecastClock(asOf)).toBe("16:30");
    expect(formatForecastClock(null)).toBeNull();
  });

  it("handles v3 AI 사전 예측 highlight, stack deduplication, and stack-level risk grades", () => {
    const base = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-06" && r.item === "sox")!;

    // rule: model_entry + ratio_pct: 87 -> true
    const highRatioAi: StackForecast = {
      ...base,
      ratio_pct: 87,
      stage: "경고",
      rule: "model_entry",
      entry_prob_60m: 0.62,
      threshold: 0.481,
    };
    expect(isImminentRiskHighlight(highRatioAi)).toBe(true);

    // rule: current_warn + ratio_pct: 85 -> false
    const measuredWarn: StackForecast = {
      ...base,
      ratio_pct: 85,
      stage: "경고",
      rule: "current_warn",
      entry_prob_60m: 0.25,
      threshold: 0.481,
    };
    expect(isImminentRiskHighlight(measuredWarn)).toBe(false);

    // Same stack with both NOx and SOx model_entry counts as 1 stack in summarizeForecasts
    const bothNoxSox: StackForecast[] = [
      { ...highRatioAi, site_id: "S-DUP", stack_no: "1", item: "nox" },
      { ...highRatioAi, site_id: "S-DUP", stack_no: "1", item: "sox" },
    ];
    expect(summarizeForecasts(bothNoxSox).imminentRiskCount).toBe(1);

    // summarizeRiskGradesByStack: excludes >=90% and 판단 보류, counts 1 highest grade per unique stack
    const gradeRows: StackForecast[] = [
      // Stack A: NOx 낮음, SOx 높음 -> counted once as 높음
      { ...base, site_id: "ST-A", stack_no: "1", item: "nox", ratio_pct: 40, stage: "정상", rule: "normal", entry_prob_60m: 0.05, threshold: 0.4 },
      { ...base, site_id: "ST-A", stack_no: "1", item: "sox", ratio_pct: 72, stage: "경고", rule: "model_entry", entry_prob_60m: 0.55, threshold: 0.4 },
      // Stack B: NOx 보통, SOx 낮음 -> counted once as 보통
      { ...base, site_id: "ST-B", stack_no: "1", item: "nox", ratio_pct: 82, stage: "경고", rule: "current_warn", entry_prob_60m: 0.25, threshold: 0.4 },
      { ...base, site_id: "ST-B", stack_no: "1", item: "sox", ratio_pct: 30, stage: "정상", rule: "normal", entry_prob_60m: 0.02, threshold: 0.4 },
      // Stack C: 낮음
      { ...base, site_id: "ST-C", stack_no: "1", item: "nox", ratio_pct: 20, stage: "정상", rule: "normal", entry_prob_60m: 0.01, threshold: 0.4 },
      // Stack D: SOx already >= 90% (초과), NOx 50% -> whole stack excluded
      { ...base, site_id: "ST-D", stack_no: "1", item: "nox", ratio_pct: 50, stage: "정상", rule: "normal", entry_prob_60m: 0.5, threshold: 0.4 },
      { ...base, site_id: "ST-D", stack_no: "1", item: "sox", ratio_pct: 105, stage: "초과", rule: "current_exceed", entry_prob_60m: null, threshold: null },
      // Stack E: 판단 보류 -> excluded
      { ...base, site_id: "ST-E", stack_no: "1", item: "nox", ratio_pct: null, stage: "판단 보류", rule: "observation_invalid", entry_prob_60m: null, threshold: null },
    ];
    expect(summarizeRiskGradesByStack(gradeRows)).toEqual({ high: 1, mid: 1, low: 1 });
  });
});
