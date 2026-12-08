import { describe, expect, it } from "vitest";
import type { DayData } from "../data/model";
import { parseKstIsoMs } from "./forecastLogic";
import { fillHistory } from "./history";
import type { StackForecast } from "./types";

function makeRow(overrides: Partial<StackForecast> = {}): StackForecast {
  return {
    site_id: "S01",
    stack_key: "울산광역시|테스트발전(주)|1",
    facility_name: "테스트발전(주)",
    stack_no: "1",
    region: "울산 남구",
    item: "nox",
    measured_at: "2026-12-08T16:30:00",
    ratio_pct: 72.0,
    stage: "주의",
    rule: "current_caution",
    history_ratio: [],
    entry_prob_60m: 0.35,
    threshold: 0.48,
    pred_ratio_60m: 78.0,
    model_id: "N5.2-C",
    history_cohort: "complete",
    shap_top3: [],
    last_outcome: null,
    ...overrides,
  };
}

function makeTimes(kstIsos: string[]): number[] {
  return kstIsos.map((s) => {
    const ms = parseKstIsoMs(s);
    if (ms === null) throw new Error(`invalid iso: ${s}`);
    return ms;
  });
}

describe("fillHistory", () => {
  const times = makeTimes([
    "2026-12-08T13:30:00",
    "2026-12-08T14:00:00",
    "2026-12-08T14:30:00",
    "2026-12-08T15:00:00",
    "2026-12-08T15:30:00",
    "2026-12-08T16:00:00",
    "2026-12-08T16:30:00",
    "2026-12-08T17:00:00",
  ]);

  const day: DayData = {
    times,
    stacks: {
      "S01:1": {
        nox: ["50", "55", "60", "기기점검", "68", null, "72", "99"],
        sox: ["20", "25", "30", "35", "가동중지", "45", "50", "60"],
        noxLimit: "100",
        soxLimit: "50",
      },
    },
  };

  it("measured_at 이하 최근 6칸을 오래된 순으로 채우고 상태 문구·빈 칸은 null로 변환한다", () => {
    const [noxFilled, soxFilled] = fillHistory(
      [makeRow({ item: "nox" }), makeRow({ item: "sox" })],
      day,
    );

    // 14:00 ~ 16:30 (13:30과 17:00 제외)
    expect(noxFilled.history_ratio).toEqual([55, 60, null, 68, null, 72]);
    // SOx 기준 50 → [50%, 60%, 70%, null, 90%, 100%]
    expect(soxFilled.history_ratio).toEqual([50, 60, 70, null, 90, 100]);
  });

  it("6칸 미만만 존재하면 존재하는 칸만 반환한다", () => {
    const [filled] = fillHistory(
      [makeRow({ measured_at: "2026-12-08T14:30:00" })],
      day,
    );
    expect(filled.history_ratio).toEqual([50, 55, 60]);
  });

  it("day가 null이거나 굴뚝 키가 없으면 빈 배열 []을 반환한다", () => {
    const row = makeRow({ history_ratio: [10, 20] });
    expect(fillHistory([row], null)[0].history_ratio).toEqual([]);
    expect(fillHistory([makeRow({ site_id: "UNKNOWN" })], day)[0].history_ratio).toEqual([]);
    expect(fillHistory([makeRow({ site_id: undefined })], day)[0].history_ratio).toEqual([]);
  });

  it("measured_at이 day 범위와 동떨어져 있으면 빈 배열 []을 반환한다", () => {
    const [otherDay] = fillHistory(
      [makeRow({ measured_at: "2026-12-01T16:30:00" })],
      day,
    );
    const [nextDay] = fillHistory(
      [makeRow({ measured_at: "2026-12-09T16:30:00" })],
      day,
    );
    expect(otherDay.history_ratio).toEqual([]);
    expect(nextDay.history_ratio).toEqual([]);
  });
});
