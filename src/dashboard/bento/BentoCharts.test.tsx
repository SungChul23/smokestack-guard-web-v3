import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DayData, Site } from "../../data/model";
import type { StackForecast } from "../../forecast/types";
import { useChartStyle } from "../../state/chartStyle";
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

describe("PollutantTrendChart NOx·SOx 기준선 고정 테스트 (일반화 전 잠금)", () => {
  it("NOx·SOx·둘 다 모드별로 고정 색(#4C9AFF / #B48CFF) 선과 끝점 라벨이 정확히 그려진다", () => {
    const { container } = render(
      <PollutantTrendChart
        site={DONGHAE_SITE}
        stackCode="1"
        day={makeDay(78, 108)}
        slot={2}
        variant="surface"
        defaultPollutant="both"
      />,
    );

    const hasStroke = (color: string) =>
      Array.from(container.querySelectorAll("path[stroke]")).some(
        (el) => el.getAttribute("stroke") === color,
      );

    expect(hasStroke("#4C9AFF")).toBe(true);
    expect(hasStroke("#B48CFF")).toBe(true);
    expect(screen.getByText("NOx 78%")).toBeInTheDocument();
    expect(screen.getByText("SOx 108%")).toBeInTheDocument();
    expect(screen.queryByText(/다른 물질/)).not.toBeInTheDocument();
    expect(screen.queryByText(/참고용/)).not.toBeInTheDocument();

    const toggleGroup = screen.getByRole("group", { name: "오염물질 선택" });
    fireEvent.click(within(toggleGroup).getByRole("button", { name: "NOx" }));
    expect(hasStroke("#4C9AFF")).toBe(true);
    expect(hasStroke("#B48CFF")).toBe(false);
    expect(screen.getByText("NOx 78%")).toBeInTheDocument();
    expect(screen.queryByText("SOx 108%")).not.toBeInTheDocument();

    fireEvent.click(within(toggleGroup).getByRole("button", { name: "SOx" }));
    expect(hasStroke("#4C9AFF")).toBe(false);
    expect(hasStroke("#B48CFF")).toBe(true);
    expect(screen.queryByText("NOx 78%")).not.toBeInTheDocument();
    expect(screen.getByText("SOx 108%")).toBeInTheDocument();
  });

  it("빈 구간(2칸 이상 null)에는 미수신 띠와 앞뒤를 잇는 점선 브리지를 그린다", () => {
    const base = Date.parse("2026-12-07T14:00:00+09:00");
    const dayWithGap: DayData = {
      times: Array.from({ length: 6 }, (_, i) => base + i * 30 * 60_000),
      stacks: {
        "donghae-1:1": {
          nox: ["50", "55", null, null, "60", "65"],
          sox: ["40", "42", null, null, "45", "48"],
          noxLimit: "100",
          soxLimit: "100",
        },
      },
    };
    const { container } = render(
      <PollutantTrendChart
        site={DONGHAE_SITE}
        stackCode="1"
        day={dayWithGap}
        slot={5}
        variant="surface"
        defaultPollutant="both"
      />,
    );

    expect(screen.getByText("미수신")).toBeInTheDocument();
    const bridges = container.querySelectorAll("line[stroke-dasharray='3 5']");
    expect(bridges.length).toBe(2);
    expect(Array.from(bridges).map((b) => b.getAttribute("stroke"))).toEqual(["#4C9AFF", "#B48CFF"]);
  });

  it("마우스를 올리면 해당 시점의 NOx·SOx 비율과 상태 문구(기기점검)를 툴팁으로 보여 준다", () => {
    const base = Date.parse("2026-12-07T15:00:00+09:00");
    const dayWithStatus: DayData = {
      times: [base, base + 30 * 60_000, base + 60 * 60_000],
      stacks: {
        "donghae-1:1": {
          nox: ["50", "기기점검", "70"],
          sox: ["40", "45", "55"],
          noxLimit: "100",
          soxLimit: "100",
        },
      },
    };
    const { container } = render(
      <PollutantTrendChart
        site={DONGHAE_SITE}
        stackCode="1"
        day={dayWithStatus}
        slot={2}
        variant="surface"
        defaultPollutant="both"
      />,
    );

    const svg = container.querySelector("svg")!;
    Object.defineProperty(svg, "getBoundingClientRect", {
      value: () => ({ left: 0, width: 640, top: 0, height: 216, right: 640, bottom: 216 }),
    });

    // 중간 시점(index 1): x ≈ padL(38) + actualW(504)/2 = 290
    fireEvent.mouseMove(svg, { clientX: 290 });
    expect(screen.getByText("기기점검")).toBeInTheDocument();
    expect(screen.getByText("45.0%")).toBeInTheDocument();

    // 마지막 시점(index 2): x ≈ padL(38) + actualW(504) = 542
    fireEvent.mouseMove(svg, { clientX: 542 });
    const tooltip = container.querySelector('[class*="compareTooltip"]') as HTMLElement;
    expect(tooltip).not.toBeNull();
    expect(within(tooltip).getByText("70.0%")).toBeInTheDocument();
    expect(within(tooltip).getByText("55.0%")).toBeInTheDocument();
    expect(within(tooltip).getByText("+20.0%p")).toBeInTheDocument();
  });
});

describe("PollutantTrendChart 추가 물질 보기 전용", () => {
  const base = Date.parse("2026-12-07T15:00:00+09:00");
  const tspSeries = {
    item: "tsp" as const,
    times: [base, base + 30 * 60_000, base + 60 * 60_000],
    values: ["3.1", "기기점검", "8.4"],
    limit: "20",
  };

  it("extraItems가 비어 있으면 추가 물질 칩 줄을 아예 그리지 않는다", () => {
    render(
      <PollutantTrendChart
        site={DONGHAE_SITE}
        stackCode="1"
        day={makeDay(78, 108)}
        slot={2}
        variant="surface"
        extraItems={[]}
        onSelectExtra={() => {}}
      />,
    );
    expect(screen.queryByRole("group", { name: "다른 물질" })).not.toBeInTheDocument();
    expect(screen.queryByText(/참고용/)).not.toBeInTheDocument();
  });

  it("추가 물질을 고르면 참고용 문구, 단일 선, 2줄 툴팁(단위 없음)을 보여 주고 AI +1h 구간은 숨긴다", () => {
    const onSelectExtra = vi.fn();
    const { container } = render(
      <PollutantTrendChart
        site={DONGHAE_SITE}
        stackCode="1"
        day={makeDay(78, 108)}
        slot={2}
        variant="surface"
        extraItems={["tsp", "hcl"]}
        activeExtra="tsp"
        onSelectExtra={onSelectExtra}
        extraSeries={tspSeries}
        extraStatus="ready"
        extraColor="#22b8cf"
        forecastPair={{
          nox: {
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
            entry_prob_60m: 0.6,
            threshold: 0.5,
            pred_ratio_60m: 89,
            model_id: "N5.2-C",
            history_cohort: "complete",
            shap_top3: [],
            last_outcome: null,
          },
          sox: null,
        }}
      />,
    );

    expect(screen.getByText("참고용 · 단계 판정에 쓰지 않음")).toBeInTheDocument();
    expect(screen.queryByText("지금 → +1h")).not.toBeInTheDocument();
    expect(screen.getByText("42.0%")).toBeInTheDocument();
    expect(screen.getByText("TSP 42%")).toBeInTheDocument();
    const chips = screen.getByRole("group", { name: "다른 물질" });
    expect(within(chips).getByRole("button", { name: /TSP/ })).toHaveAttribute("aria-pressed", "true");
    expect(within(chips).getByRole("button", { name: /HCl/ })).toHaveAttribute("aria-pressed", "false");

    const svg = container.querySelector("svg")!;
    Object.defineProperty(svg, "getBoundingClientRect", {
      value: () => ({ left: 0, width: 640, top: 0, height: 216, right: 640, bottom: 216 }),
    });
    // 마지막 시점(index 2): 8.4 / 20 = 42.0%
    fireEvent.mouseMove(svg, { clientX: 542 });
    const tooltip = container.querySelector('[class*="compareTooltip"]') as HTMLElement;
    expect(tooltip).not.toBeNull();
    expect(within(tooltip).getByText("TSP")).toBeInTheDocument();
    expect(within(tooltip).getByText("42.0%")).toBeInTheDocument();
    expect(within(tooltip).getByText("값 8.4 / 기준 20")).toBeInTheDocument();
    expect(tooltip.textContent).not.toMatch(/ppm|mg/i);

    // NOx 버튼을 누르면 NOx·SOx로 복귀 콜백 호출
    const toggleGroup = screen.getByRole("group", { name: "오염물질 선택" });
    fireEvent.click(within(toggleGroup).getByRole("button", { name: "NOx" }));
    expect(onSelectExtra).toHaveBeenCalledWith(null);
  });

  it("추가 물질 불러오기 실패 시 안내와 다시 시도 버튼을 표시한다", () => {
    const onRetry = vi.fn();
    render(
      <PollutantTrendChart
        site={DONGHAE_SITE}
        stackCode="1"
        day={makeDay(78, 108)}
        slot={2}
        variant="surface"
        extraItems={["tsp"]}
        activeExtra="tsp"
        onSelectExtra={() => {}}
        extraStatus="error"
        onRetryExtra={onRetry}
      />,
    );

    expect(screen.getByText("이 물질을 불러오지 못했습니다")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("PollutantTrendChart 그래프 설정(useChartStyle) 연동", () => {
  it("설정에서 NOx·SOx 색을 바꾸면 선·토글 점·끝점 라벨·공백 점선 색이 즉시 반영되고 기본색으로 복원된다", () => {
    const base = Date.parse("2026-12-07T14:00:00+09:00");
    const dayWithGap: DayData = {
      times: Array.from({ length: 6 }, (_, i) => base + i * 30 * 60_000),
      stacks: {
        "donghae-1:1": {
          nox: ["50", "55", null, null, "60", "72"],
          sox: ["40", "42", null, null, "45", "54"],
          noxLimit: "100",
          soxLimit: "100",
        },
      },
    };
    const { container } = render(
      <PollutantTrendChart
        site={DONGHAE_SITE}
        stackCode="1"
        day={dayWithGap}
        slot={5}
        variant="surface"
        defaultPollutant="both"
      />,
    );

    act(() => {
      useChartStyle.getState().set({ noxColor: "#ff5500", soxColor: "#00cc88" });
    });

    expect(container.querySelector('path[data-line="nox"]')?.getAttribute("stroke")).toBe("#ff5500");
    expect(container.querySelector('path[data-line="sox"]')?.getAttribute("stroke")).toBe("#00cc88");
    const bridges = Array.from(container.querySelectorAll("line[stroke-dasharray='3 5']"));
    expect(bridges.map((b) => b.getAttribute("stroke"))).toEqual(["#ff5500", "#00cc88"]);

    const toggleGroup = screen.getByRole("group", { name: "오염물질 선택" });
    const noxDot = within(toggleGroup).getByRole("button", { name: "NOx" }).querySelector("span") as HTMLElement;
    const soxDot = within(toggleGroup).getByRole("button", { name: "SOx" }).querySelector("span") as HTMLElement;
    expect(noxDot.style.background).toBe("rgb(255, 85, 0)");
    expect(soxDot.style.background).toBe("rgb(0, 204, 136)");

    act(() => {
      useChartStyle.getState().set({ noxColor: null, soxColor: null });
    });
    expect(container.querySelector('path[data-line="nox"]')?.getAttribute("stroke")).toBe("#4C9AFF");
    expect(container.querySelector('path[data-line="sox"]')?.getAttribute("stroke")).toBe("#B48CFF");
  });

  it("굵기·부드러운 곡선·빛·영역·눈금선·기준선·초과영역·바탕·축 글자 설정이 NOx·SOx 차트에 반영된다", () => {
    const { container } = render(
      <PollutantTrendChart
        site={DONGHAE_SITE}
        stackCode="1"
        day={makeDay(78, 108)}
        slot={2}
        variant="surface"
        defaultPollutant="both"
      />,
    );

    act(() => {
      useChartStyle.getState().set({
        lineWidth: 5,
        smooth: true,
        lineGlow: 8,
        areaOn: false,
        gridOn: true,
        gridColor: "#223344",
        levelLinesDashed: false,
        levelRiskColor: "#f97316",
        levelExceedColor: "#be123c",
        zoneColor: "#ff0044",
        innerColor: "#101820",
        textColor: "#ddeeff",
      });
    });

    const noxLine = container.querySelector('path[data-line="nox"]') as SVGElement;
    expect(noxLine.getAttribute("stroke-width")).toBe("5");
    expect(noxLine.getAttribute("d")).toContain("C");
    expect(noxLine.style.filter).toContain("drop-shadow(0 0 8px");
    expect(container.querySelector("path[data-area]")).toBeNull();
    expect(container.querySelector("line[data-grid]")?.getAttribute("stroke")).toBe("#223344");
    expect(container.querySelector('line[data-level-line="risk"]')?.getAttribute("stroke")).toBe("#f97316");
    expect(container.querySelector('line[data-level-line="risk"]')?.getAttribute("stroke-dasharray")).toBeNull();
    expect(container.querySelector('line[data-level-line="exceed"]')?.getAttribute("stroke")).toBe("#be123c");
    expect(container.querySelector('rect[data-zone="exceed"]')?.getAttribute("fill")).toBe("#ff0044");
    expect(container.querySelector("rect[data-inner]")?.getAttribute("fill")).toBe("#101820");
    expect(container.querySelector("text[data-axis]")?.getAttribute("fill")).toBe("#ddeeff");

    act(() => {
      useChartStyle.getState().set({ levelLinesOn: false });
    });
    expect(container.querySelector("line[data-level-line]")).toBeNull();
  });

  it("라이트 모드에서는 +1h 예측 영역과 세로 점선이 흰 배경 위에서도 또렷하게 어두운 톤으로 그려진다", async () => {
    await act(async () => {
      document.documentElement.setAttribute("data-theme", "light");
      await Promise.resolve();
    });
    const fc: StackForecast = {
      site_id: "donghae-1",
      stack_key: "강원특별자치도|동해화력발전(주)|1",
      facility_name: "동해화력발전(주)",
      stack_no: "1",
      region: "강원 동해시",
      item: "nox",
      measured_at: "2026-12-07T16:30:00",
      ratio_pct: 78,
      stage: "경고",
      rule: "model_entry",
      history_ratio: [65, 70, 74, 76, 77, 78],
      entry_prob_60m: 0.62,
      threshold: 0.48,
      pred_ratio_60m: 91.2,
      model_id: "N5.2-C",
      history_cohort: "complete",
      shap_top3: [],
      last_outcome: null,
    };
    const { container } = render(
      <PollutantTrendChart
        site={DONGHAE_SITE}
        stackCode="1"
        day={makeDay(78, 64)}
        slot={2}
        forecastPair={{ nox: fc, sox: null }}
        variant="surface"
        defaultPollutant="both"
      />,
    );

    const zone = container.querySelector("rect[data-forecast-zone]");
    const divider = container.querySelector("line[data-forecast-divider]");
    expect(zone?.getAttribute("fill")).toBe("rgba(15,23,42,0.085)");
    expect(zone?.getAttribute("stroke")).toBe("rgba(15,23,42,0.15)");
    expect(divider?.getAttribute("stroke")).toBe("rgba(15,23,42,0.48)");

    await act(async () => {
      document.documentElement.setAttribute("data-theme", "dark");
      await Promise.resolve();
    });
  });
});



