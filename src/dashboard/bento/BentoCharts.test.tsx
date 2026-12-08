import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { DayData, Site } from "../../data/model";
import type { StackForecast } from "../../forecast/types";
import { installMedia } from "../../test/media";
import { ImminentRiskGauge, PollutantTrendChart, pickHeadlineReading } from "./BentoCharts";

const DONGHAE_SITE: Site = {
  id: "donghae-1",
  name: "동해화력발전(주)",
  sido: "강원특별자치도",
  sigungu: "동해시",
  address: "강원특별자치도 동해시 공단로 1",
  lon: 129.11,
  lat: 37.52,
  stacks: [{ key: "donghae-1:1", code: "1" }],
};

function makeDay(nox: number | null, sox: number | null): DayData {
  const base = Date.parse("2026-12-07T15:30:00+09:00");
  return {
    times: [base, base + 30 * 60_000, base + 60 * 60_000],
    stacks: {
      "donghae-1:1": {
        nox: nox !== null ? [String(nox - 4), String(nox - 2), String(nox)] : [null, null, null],
        sox: sox !== null ? [String(sox - 6), String(sox - 3), String(sox)] : [null, null, null],
        noxLimit: "100",
        soxLimit: "100",
      },
    },
  };
}

beforeEach(() => {
  installMedia({ "(max-width: 640px)": false, "(prefers-reduced-motion: reduce)": true });
  document.documentElement.dataset.effects = "off";
});

describe("pickHeadlineReading", () => {
  it("둘 다 모드에서 NOx·SOx 중 높은 비율과 해당 물질을 반환한다", () => {
    const pts = [
      { nox: 74, sox: 102 },
      { nox: 78, sox: 108 },
    ];
    expect(pickHeadlineReading(pts, "both")).toEqual({ value: 108, pollutant: "sox" });
    expect(pickHeadlineReading(pts, "nox")).toEqual({ value: 78, pollutant: "nox" });
    expect(pickHeadlineReading(pts, "sox")).toEqual({ value: 108, pollutant: "sox" });
  });

  it("한 물질만 있으면 그 값을 반환하고 둘 다 없으면 null을 반환한다", () => {
    expect(pickHeadlineReading([{ nox: 64, sox: null }], "both")).toEqual({
      value: 64,
      pollutant: "nox",
    });
    expect(pickHeadlineReading([{ nox: null, sox: 91 }], "both")).toEqual({
      value: 91,
      pollutant: "sox",
    });
    expect(pickHeadlineReading([{ nox: null, sox: null }], "both")).toEqual({
      value: null,
      pollutant: null,
    });
  });
});

describe("PollutantTrendChart 상단 큰 숫자와 물질 표시", () => {
  it("동해화력발전 굴뚝 1(NOx 78, SOx 108)은 둘 다 모드에서 108.0%·SOx를, NOx 선택 시 78.0%를 보여 준다", () => {
    const { container } = render(
      <PollutantTrendChart
        site={DONGHAE_SITE}
        stackCode="1"
        day={makeDay(78, 108)}
        slot={2}
        variant="emerald"
        defaultPollutant="both"
      />,
    );

    const soxTag = container.querySelector('[data-pollutant="sox"]');
    expect(soxTag).not.toBeNull();
    expect(soxTag).toHaveTextContent("SOx");
    expect(screen.getByText("108.0%")).toBeInTheDocument();

    const toggleGroup = screen.getByRole("group", { name: "오염물질 선택" });
    fireEvent.click(within(toggleGroup).getByRole("button", { name: "NOx" }));

    expect(screen.getByText("78.0%")).toBeInTheDocument();
    const noxTag = container.querySelector('[data-pollutant="nox"]');
    expect(noxTag).not.toBeNull();
    expect(noxTag).toHaveTextContent("NOx");
  });

  it("예측값이 없으면 '지금 → +1h' 구간을 그리지 않고, 한 물질이라도 pred_ratio_60m이 있으면 표시한다", () => {
    const { rerender } = render(
      <PollutantTrendChart
        site={DONGHAE_SITE}
        stackCode="1"
        day={makeDay(78, 108)}
        slot={2}
        variant="emerald"
        defaultPollutant="both"
      />,
    );
    expect(screen.queryByText("지금 → +1h")).not.toBeInTheDocument();

    const nullForecast: StackForecast = {
      site_id: "donghae-1",
      stack_key: "강원|동해|1",
      facility_name: "동해화력발전(주)",
      stack_no: "1",
      region: "강원 동해시",
      item: "nox",
      measured_at: "2026-12-07T16:30:00",
      ratio_pct: 78,
      stage: "주의",
      rule: "current_caution",
      history_ratio: [74, 76, 78],
      entry_prob_60m: null,
      threshold: null,
      pred_ratio_60m: null,
      model_id: "N5.2-C",
      history_cohort: "complete",
      shap_top3: [],
      last_outcome: null,
    };
    rerender(
      <PollutantTrendChart
        site={DONGHAE_SITE}
        stackCode="1"
        day={makeDay(78, 108)}
        slot={2}
        variant="emerald"
        defaultPollutant="both"
        forecastPair={{ nox: nullForecast, sox: null }}
      />,
    );
    expect(screen.queryByText("지금 → +1h")).not.toBeInTheDocument();

    rerender(
      <PollutantTrendChart
        site={DONGHAE_SITE}
        stackCode="1"
        day={makeDay(78, 108)}
        slot={2}
        variant="emerald"
        defaultPollutant="both"
        forecastPair={{ nox: { ...nullForecast, pred_ratio_60m: 86.5 }, sox: null }}
      />,
    );
    expect(screen.getByText("지금 → +1h")).toBeInTheDocument();
  });
});

describe("PollutantTrendChart 세로축 고정·기간 (2026-12-08)", () => {
  const lineYs = (c: HTMLElement) =>
    Array.from(c.querySelectorAll("line[stroke-dasharray='4 4']")).map((l) => Number(l.getAttribute("y1")));

  it("150% 이하면 축은 0~150%이고 기준선 높이가 같다", () => {
    const low = render(<PollutantTrendChart site={DONGHAE_SITE} stackCode="1" day={makeDay(50, null)} slot={2} />);
    const lowYs = lineYs(low.container);
    low.unmount();
    const { container } = render(<PollutantTrendChart site={DONGHAE_SITE} stackCode="1" day={makeDay(140, null)} slot={2} />);
    expect(lineYs(container)).toEqual(lowYs);
    for (const t of ["0%", "50%", "100%", "150%"]) expect(screen.getByText(t)).toBeInTheDocument();
  });

  it("넘으면 300%까지만 늘리고 ▲ 표시는 없다. 숫자는 실제 값", () => {
    const { container } = render(<PollutantTrendChart site={DONGHAE_SITE} stackCode="1" day={makeDay(222, null)} slot={2} />);
    expect(screen.getByText("250%")).toBeInTheDocument();
    expect(container.textContent).not.toContain("넘음");
    expect(screen.getByText("222.0%")).toBeInTheDocument();
    cleanup();
    render(<PollutantTrendChart site={DONGHAE_SITE} stackCode="1" day={makeDay(904, null)} slot={2} />);
    expect(screen.getByText("300%")).toBeInTheDocument();
    expect(screen.getByText("904.0%")).toBeInTheDocument();
  });

  it("첫 화면 기본은 6·12·24시간(전체 없음), 이력이 있는 곳은 7일·30일까지", () => {
    const { rerender } = render(<PollutantTrendChart site={DONGHAE_SITE} stackCode="1" day={makeDay(50, null)} slot={2} />);
    const tabs = () => screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs()).toEqual(["6시간", "12시간", "24시간"]);
    rerender(
      <PollutantTrendChart site={DONGHAE_SITE} stackCode="1" day={makeDay(50, null)} slot={2} periods={["6h", "12h", "24h", "7d", "30d"]} />,
    );
    expect(tabs()).toEqual(["6시간", "12시간", "24시간", "7일", "30일"]);
  });
});

describe("ImminentRiskGauge", () => {
  it("분모('/ N곳') 없이 AI 사전 예측 굴뚝 수와 진입 가능성 등급, 하단 버튼을 표시한다", () => {
    const { container } = render(
      <ImminentRiskGauge
        imminentCount={3}
        totalApplied={10}
        highCount={3}
        midCount={2}
        lowCount={5}
        onClickFilter={() => {}}
      />,
    );

    expect(container.textContent).not.toMatch(/\/\s*\d+곳/);
    expect(screen.getByText("진입 가능성 등급")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "AI 사전 예측 3곳 보기 →" })).toBeInTheDocument();
  });
});
