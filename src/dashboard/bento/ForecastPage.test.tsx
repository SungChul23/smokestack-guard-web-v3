import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SAMPLE_FORECASTS } from "../../forecast/sampleData";
import { OUTCOME_LABEL } from "../../forecast/types";
import ForecastPage from "./ForecastPage";

describe("ForecastPage outcome labels", () => {
  it("maps API '헛경보' to visible '오경보' in summary and row tag while keeping data-result='헛경보' and counts", () => {
    const { container } = render(
      <ForecastPage
        forecasts={SAMPLE_FORECASTS}
        forecastStatus="ready"
        stale={false}
        onOpen={vi.fn()}
        renderStar={() => null}
      />,
    );

    expect(OUTCOME_LABEL["헛경보"]).toBe("오경보");
    expect(screen.getByText("오경보 1")).toBeInTheDocument();
    expect(screen.getByText("오경보")).toBeInTheDocument();
    expect(screen.queryByText(/헛경보/)).not.toBeInTheDocument();

    const falseAlarmNodes = container.querySelectorAll('[data-result="헛경보"]');
    expect(falseAlarmNodes.length).toBeGreaterThanOrEqual(2);
  });
});
