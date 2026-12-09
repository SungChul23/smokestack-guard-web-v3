import { describe, expect, it } from "vitest";
import type { DayData } from "../data/model";
import { effectiveLatestSlot, slotCoverage } from "./latestSlot";

function day(cols: Array<Array<string | null>>): DayData {
  // cols[stack][slot]
  const n = cols[0].length;
  const stacks: DayData["stacks"] = {};
  cols.forEach((c, k) => {
    stacks[`S${k}:1`] = { nox: c, sox: new Array(n).fill(null), noxLimit: "100", soxLimit: "100" };
  });
  return { times: Array.from({ length: n }, (_, i) => i * 1_800_000), stacks };
}

describe("effectiveLatestSlot (12-09 공단 일부만 내려준 밤)", () => {
  it("마지막 칸이 다 찼으면 마지막 칸", () => {
    const d = day([["1", "2"], ["1", "2"], ["1", "2"]]);
    expect(effectiveLatestSlot(d)).toEqual({ slot: 1, last: 1, partial: null });
  });

  it("마지막 칸이 절반도 안 차면 충분히 찬 마지막 칸으로, 일부 칸 정보를 남긴다", () => {
    const d = day([
      ["1", "2", null, "4"],
      ["1", "2", null, null],
      ["1", "2", null, null],
      ["1", null, null, null],
    ]);
    expect(slotCoverage(d)).toEqual([4, 3, 0, 1]);
    expect(effectiveLatestSlot(d)).toEqual({ slot: 1, last: 3, partial: { count: 1, full: 4 } });
  });

  it("'미수신' 같은 상태 문구는 값으로 세지 않는다", () => {
    const d = day([
      ["1", "2", "미수신"],
      ["1", "2", "미수신"],
      ["1", "2", "3"],
    ]);
    expect(slotCoverage(d)).toEqual([3, 3, 1]);
    expect(effectiveLatestSlot(d)).toEqual({ slot: 1, last: 2, partial: { count: 1, full: 3 } });
  });

  it("값이 하나도 없으면 마지막 칸", () => {
    const d = day([[null, null]]);
    expect(effectiveLatestSlot(d).slot).toBe(1);
  });
});
