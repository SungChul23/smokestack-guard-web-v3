import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { DayData, Site } from "../../data/model";
import { installMedia } from "../../test/media";
import { PollutantTrendChart, pickHeadlineReading } from "./BentoCharts";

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
});
