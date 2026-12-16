import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { allSiteStates, countByLevel, type DayData, type Site } from "./model";
import { stackRowsAt, worstDetailAt } from "../dashboard/siteMetrics";
import { PollutantTrendChart } from "../dashboard/bento/BentoCharts";
import { extraItemsOf, extraRatioOf } from "./items";
import {
  createPreviewDay,
  getPreviewExtraSeries,
  PREVIEW_SITES,
  previewMeasuredItems,
} from "../preview/fakeData";
import { installMedia } from "../test/media";

beforeEach(() => {
  installMedia({ "(max-width: 640px)": false, "(prefers-reduced-motion: reduce)": true });
  document.documentElement.dataset.effects = "off";
});

describe("단계 물질 — 서비스 조회 물질 5종(12-16)", () => {
  it("TSP가 기준의 300%면 사업장 단계·집계·최악 물질에 들어가고, NH3·HF는 넘어도 쓰지 않는다", () => {
    const sites: Site[] = [
      {
        id: "S-1",
        name: "테스트에너지",
        sido: "충남",
        sigungu: "당진시",
        address: "충청남도 당진시 테스트로 1",
        lat: 36.9,
        lon: 126.6,
        stacks: [{ key: "S-1:1", code: "1" }],
      },
    ];
    const baseTimes = [Date.UTC(2026, 3, 10, 0, 0), Date.UTC(2026, 3, 10, 0, 30)];

    // tsp: 60 / 기준 20 = 300%. nh3: 50 / 10 = 500%(서비스가 조회하지 않는 물질이라 서버가 주지 않지만, 와도 무시)
    const dayWithExtra = {
      times: baseTimes,
      stacks: {
        "S-1:1": {
          nox: ["20", "25"],
          noxLimit: "100",
          sox: ["10", "12"],
          soxLimit: "100",
          tsp: ["60", "60"],
          tspLimit: "20",
          nh3: ["50", "50"],
          nh3Limit: "10",
        },
      },
    } as unknown as DayData;

    const states = allSiteStates(sites, dayWithExtra, 1);
    expect(states[0].ratio).toBe(300);
    expect(states[0].level).toBe("exceed");

    const counts = countByLevel(states);
    expect(counts.exceed).toBe(1);
    expect(counts.risk + counts.warn + counts.caution).toBe(0);

    const worst = worstDetailAt(sites[0], dayWithExtra, 1);
    expect(worst.pollutant).toBe("tsp");
    expect(worst.ratio).toBe(300);
    expect(worst.level).toBe("exceed");

    const rows = stackRowsAt(sites[0], dayWithExtra, 1);
    expect(rows[0].worstRatio).toBe(300);
    expect(rows[0].worstLevel).toBe("exceed");
    expect(Object.keys(rows[0].extras)).toEqual(["tsp"]);

    // 추가 물질 비율 자체는 300%임을 교차 확인
    expect(extraRatioOf("60", "20")).toBe(300);
  });

  it("미리보기 데이터: NOx·SOx만 재는 굴뚝은 추가 물질이 비어 있고, PV-01:2는 4종을 가진다", () => {
    expect(previewMeasuredItems("PV-01:1")).toEqual(["nox", "sox"]);
    expect(extraItemsOf(previewMeasuredItems("PV-01:1"))).toEqual([]);
    expect(extraItemsOf(previewMeasuredItems("PV-03:1"))).toEqual([]);

    expect(extraItemsOf(previewMeasuredItems("PV-01:2"))).toEqual([
      "tsp",
      "hcl",
      "co",
      "nh3",
    ]);
    expect(extraItemsOf(previewMeasuredItems("PV-02:1"))).toEqual(["tsp", "hcl"]);
    expect(extraItemsOf(previewMeasuredItems("PV-04:1"))).toEqual(["tsp", "hf"]);

    const day = createPreviewDay();
    const tspSeries = getPreviewExtraSeries("PV-01:2", "tsp", day.times);
    expect(tspSeries).not.toBeNull();
    expect(tspSeries?.limit).toBe("20");
    // 결측 구간(null 및 상태 문구)이 0으로 채워지지 않고 유지되는지 확인
    expect(tspSeries?.values.some((v) => v === null)).toBe(true);

    const hclSeries = getPreviewExtraSeries("PV-01:2", "hcl", day.times);
    expect(hclSeries?.values.some((v) => v === "기기점검")).toBe(true);
  });

  it("NOx·SOx만 재는 굴뚝의 차트에는 '다른 물질' 칩 영역이 DOM에 전혀 생기지 않는다", () => {
    const day = createPreviewDay();
    const onlyNoxSoxSite = PREVIEW_SITES.find((s) => s.id === "PV-03")!;
    const stack = onlyNoxSoxSite.stacks[0];
    const extras = extraItemsOf(previewMeasuredItems(stack.key));
    expect(extras).toEqual([]);

    const { container } = render(
      <PollutantTrendChart
        site={onlyNoxSoxSite}
        stackCode={stack.code}
        day={day}
        slot={day.times.length - 1}
        variant="surface"
        extraItems={extras}
      />,
    );

    expect(screen.queryByRole("group", { name: "다른 물질" })).toBeNull();
    expect(container.textContent).not.toContain("다른 물질");
    expect(container.textContent).not.toContain("참고용 · 단계 판정에 쓰지 않음");
  });
});
