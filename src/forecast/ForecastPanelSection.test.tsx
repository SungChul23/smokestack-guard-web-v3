import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  ForecastExpandedAnalysis,
  ForecastSummaryStrip,
} from "./ForecastPanelSection";
import { summarizeForecasts } from "./forecastLogic";
import { SAMPLE_FORECASTS } from "./sampleData";
import type { StackForecast } from "./types";

function makeRow(overrides: Partial<StackForecast> = {}): StackForecast {
  return {
    site_id: "PV-10",
    stack_key: "경상북도|포항합금소재(주)|1",
    facility_name: "포항합금소재(주)",
    stack_no: "1",
    region: "경북 포항시",
    item: "sox",
    measured_at: "2026-12-08T16:30:00",
    ratio_pct: 75.0,
    stage: "경고",
    rule: "model_entry",
    history_ratio: [60.2, null, 68.5, null, 72.8, 75.0],
    entry_prob_60m: 0.36,
    threshold: 0.318,
    pred_ratio_60m: 91.8,
    model_id: "S3-C",
    history_cohort: "partial",
    shap_top3: [
      { feature: "ratio_pct", value: 75.0, value_unit: "%", contribution: 0.72 },
      { feature: "headroom_pct", value: 25.0, value_unit: "%p", contribution: -0.19 },
    ],
    last_outcome: {
      predicted_entry: false,
      actual_max_ratio: 74.9,
      result: "맞춤",
    },
    ...overrides,
  };
}

describe("ForecastPanelSection live API states", () => {
  it("ForecastSummaryStrip shows '예측 없음' instead of '준비 중' and renders empty/error/stale states", () => {
    const summary = summarizeForecasts(SAMPLE_FORECASTS);
    const onToggle = vi.fn();

    const { rerender } = render(
      <ForecastSummaryStrip
        summary={null}
        riskFilterOn={false}
        onToggleRiskFilter={onToggle}
        status="empty"
      />,
    );
    expect(screen.getByText("AI 예측 준비 중")).toBeInTheDocument();
    expect(screen.queryByText(/온산그린에너지/)).not.toBeInTheDocument();

    rerender(
      <ForecastSummaryStrip
        summary={null}
        riskFilterOn={false}
        onToggleRiskFilter={onToggle}
        status="error"
      />,
    );
    expect(screen.getByText("AI 예측 준비 중")).toBeInTheDocument();

    rerender(
      <ForecastSummaryStrip
        summary={summary}
        riskFilterOn={false}
        onToggleRiskFilter={onToggle}
        status="ready"
        asOf="2026-12-08T16:30:00"
        generatedAt="2026-12-08T16:52:00"
        nowMs={Date.UTC(2026, 11, 8, 9, 5, 0)}
      />,
    );
    expect(screen.getByText(/예측 없음/)).toBeInTheDocument();
    expect(screen.queryByText(/준비 중/)).not.toBeInTheDocument();
    expect(screen.getByText(/AI 예측 지연 · 기준 16:30/)).toBeInTheDocument();
  });

  it("ForecastExpandedAnalysis shows empty/error, stale banner, 짧은 이력 모델, 올림/내림, and 60분 전 예측", () => {
    const { rerender } = render(
      <ForecastExpandedAnalysis
        pair={{ nox: null, sox: null }}
        primary={null}
        siteKey="PV-10:1"
        status="empty"
      />,
    );
    expect(screen.getByText("AI 예측 준비 중")).toBeInTheDocument();
    expect(screen.queryByText(/온산그린에너지/)).not.toBeInTheDocument();

    const row = makeRow();
    rerender(
      <ForecastExpandedAnalysis
        pair={{ nox: null, sox: row }}
        primary={row}
        siteKey="PV-10:1"
        status="ready"
        asOf="2026-12-08T16:30:00"
        generatedAt="2026-12-08T16:52:00"
        nowMs={Date.UTC(2026, 11, 8, 9, 5, 0)}
      />,
    );

    expect(screen.getByText("AI 예측 지연 · 기준 16:30")).toBeInTheDocument();
    expect(screen.getByText("짧은 이력 모델")).toBeInTheDocument();
    expect(screen.getAllByText("올림 ▲").length).toBeGreaterThan(0);
    expect(screen.getAllByText("내림 ▼").length).toBeGreaterThan(0);
    expect(screen.getByText(/60분 전 예측: 맞춤 · 실제 최고 74\.9%/)).toBeInTheDocument();
  });

  it("renders API last_outcome result '헛경보' visibly as '오경보' while keeping data-result='헛경보'", () => {
    const row = makeRow({
      last_outcome: {
        predicted_entry: true,
        actual_max_ratio: 82.4,
        result: "헛경보",
      },
    });
    const { container } = render(
      <ForecastExpandedAnalysis
        pair={{ nox: null, sox: row }}
        primary={row}
        siteKey="PV-10:1"
        status="ready"
      />,
    );

    expect(screen.getByText(/60분 전 예측: 오경보 · 실제 최고 82\.4%/)).toBeInTheDocument();
    expect(screen.getByText("⚠ 오경보")).toBeInTheDocument();
    expect(screen.queryByText(/헛경보/)).not.toBeInTheDocument();
    expect(container.querySelector('[data-result="헛경보"]')).not.toBeNull();
  });
});
