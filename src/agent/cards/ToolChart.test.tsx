import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ToolChart, { pathOf, seriesOf } from "./ToolChart";
import type { ToolResultView } from "./ToolTable";

const one: ToolResultView = {
  tool: "trend", status: "ok", title: "가나에너지 굴뚝 1 NOx 30분 추이", summary: {}, meta: {}, notices: [],
  columns: [{ key: "t", label: "시각" }, { key: "value", label: "값", unit: "ppm" }, { key: "ratio_pct", label: "기준 대비", unit: "%" }, { key: "status", label: "상태" }],
  rows: [
    { t: "2026-12-10T09:00:00+09:00", value: 40, ratio_pct: 50, status: "" },
    { t: "2026-12-10T09:30:00+09:00", value: null, ratio_pct: null, status: "점검" },
    { t: "2026-12-10T10:00:00+09:00", value: 96, ratio_pct: 120, status: "" },
  ],
};

const site: ToolResultView = {
  ...one, title: "가나에너지 NOx 굴뚝별 30분 추이",
  columns: [{ key: "t", label: "시각" }, { key: "s_1", label: "굴뚝 1 기준 대비", unit: "%" }, { key: "s_2", label: "굴뚝 2 기준 대비", unit: "%" }],
  rows: [{ t: "2026-12-10T09:00:00+09:00", s_1: 50, s_2: 70 }, { t: "2026-12-10T09:30:00+09:00", s_1: 60, s_2: null }],
};

describe("ToolChart", () => {
  it("굴뚝 하나 추이는 기준 대비 % 한 줄을 그리고, 빈 칸에서 선을 끊는다", () => {
    const { container } = render(<ToolChart result={one} />);
    expect(screen.getByRole("img", { name: /가나에너지 굴뚝 1 NOx 30분 추이 그래프/ })).toBeInTheDocument();
    const paths = container.querySelectorAll("path[data-series]");
    expect(paths).toHaveLength(1);
    expect((paths[0].getAttribute("d") ?? "").match(/M/g)).toHaveLength(2);
    expect(screen.getByText(/허용기준 100%/)).toBeInTheDocument();
  });

  it("사업장 추이는 굴뚝마다 한 줄과 범례를 그린다", () => {
    const { container } = render(<ToolChart result={site} />);
    expect(container.querySelectorAll("path[data-series]")).toHaveLength(2);
    expect(screen.getByText("굴뚝 1")).toBeInTheDocument();
    expect(seriesOf(site).map((s) => s.label)).toEqual(["굴뚝 1", "굴뚝 2"]);
  });

  it("추이가 아니거나 점이 하나면 그리지 않는다", () => {
    expect(render(<ToolChart result={{ ...one, tool: "rank_stacks" }} />).container.firstChild).toBeNull();
    expect(render(<ToolChart result={{ ...one, rows: one.rows.slice(0, 1) }} />).container.firstChild).toBeNull();
  });

  it("경로는 값이 있는 칸끼리만 잇는다", () => {
    expect(pathOf([1, 2, null, 3], (i) => i, (v) => v)).toBe("M0.0,1.0L1.0,2.0M3.0,3.0");
  });
});
