import { describe, expect, it } from "vitest";
import {
  buildHistoryTimeLabels,
  featureLabel,
  findStackForecastPair,
  formatDeltaPp,
  formatFeatureValue,
  formatForecastWindow,
  formatLastOutcomeText,
  formatProbPct,
  formatRatioPct,
  holdReasonLabel,
  isAlreadyInRisk,
  isImminentRiskHighlight,
  isRiskPredicted,
  predDelta,
  primaryForecastForSite,
  riskGradeOf,
  summarizeForecasts,
} from "./forecastLogic";
import { SAMPLE_FORECASTS } from "./sampleData";
import type { StackForecast } from "./types";

describe("forecastLogic", () => {
  it("summarizes sample forecasts with exact counts and no internal jargon", () => {
    const summary = summarizeForecasts(SAMPLE_FORECASTS);
    expect(summary.appliedCount).toBe(10);
    expect(summary.pendingCount).toBe(4);
    expect(summary.holdCount).toBe(2);
    expect(summary.imminentRiskCount).toBe(2);
    expect(summary.imminentSiteIds).toEqual(["PV-17", "PV-10"]);
    expect(summary.measuredTime).toBe("16:30");
    expect(summary.targetTime).toBe("17:30");
  });

  it("identifies already-in-risk stacks (>=90%) and suppresses entry probability & highlight", () => {
    const exceedRow = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-03")!;
    expect(exceedRow.ratio_pct).toBe(104.0);
    expect(exceedRow.entry_prob_60m).toBeNull();
    expect(exceedRow.shap_top3).toEqual([]);
    expect(isAlreadyInRisk(exceedRow)).toBe(true);
    expect(isRiskPredicted(exceedRow)).toBe(false);
    expect(isImminentRiskHighlight(exceedRow)).toBe(false);
    expect(riskGradeOf(exceedRow)).toBeNull();

    // Even if a synthetic row had prob set while ratio >= 90%, guard still suppresses it
    const synthetic: StackForecast = {
      ...exceedRow,
      ratio_pct: 91.2,
      stage: "위험",
      entry_prob_60m: 0.85,
      threshold: 0.318,
    };
    expect(isAlreadyInRisk(synthetic)).toBe(true);
    expect(isRiskPredicted(synthetic)).toBe(false);
    expect(riskGradeOf(synthetic)).toBeNull();
  });

  it("highlights ONLY 정상·주의 stacks with entry probability >= threshold", () => {
    const onsan = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-17" && r.item === "sox")!;
    const pohang = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-10" && r.item === "sox")!;
    const dara = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-06" && r.item === "sox")!;
    const siheung = SAMPLE_FORECASTS.find((r) => r.site_id === "PV-33" && r.item === "sox")!;

    // 45% 정상 + prob 0.40 -> representative imminent risk highlight
    expect(isRiskPredicted(onsan)).toBe(true);
    expect(isImminentRiskHighlight(onsan)).toBe(true);
    expect(riskGradeOf(onsan)).toBe("높음");

    // 75% 주의 + prob 0.36 -> imminent risk highlight
    expect(isRiskPredicted(pohang)).toBe(true);
    expect(isImminentRiskHighlight(pohang)).toBe(true);
    expect(riskGradeOf(pohang)).toBe("높음");

    // 80% 경고 + prob 0.46 -> risk predicted, but NOT normal/caution early-warning highlight
    expect(isRiskPredicted(dara)).toBe(true);
    expect(isImminentRiskHighlight(dara)).toBe(false);
    expect(riskGradeOf(dara)).toBe("높음");

    // 3% 정상 + prob 0.002 -> 낮음
    expect(isRiskPredicted(siheung)).toBe(false);
    expect(isImminentRiskHighlight(siheung)).toBe(false);
    expect(riskGradeOf(siheung)).toBe("낮음");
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
  });

  it("maps Korean feature labels, units, hold reasons, and stack NOx/SOx pairs", () => {
    expect(featureLabel("ratio_rolling_max_3h")).toBe("최근 3시간 최고");
    expect(featureLabel("ratio_diff_30m")).toBe("30분 변화");
    expect(featureLabel("headroom_pct")).toBe("기준까지 여유");
    expect(formatFeatureValue(13.8, "%p")).toBe("+13.8%p");
    expect(formatFeatureValue(5, "회")).toBe("5회");
    expect(holdReasonLabel("status_not_ok")).toBe("점검 중");
    expect(holdReasonLabel("insufficient_history")).toBe("이력 부족");

    const pair = findStackForecastPair(SAMPLE_FORECASTS, "PV-17", "1");
    expect(pair.sox?.entry_prob_60m).toBe(0.4);
    expect(pair.nox?.entry_prob_60m).toBeNull();

    const primary = primaryForecastForSite(SAMPLE_FORECASTS, "PV-17", "1");
    expect(primary?.item).toBe("sox");
  });
});
