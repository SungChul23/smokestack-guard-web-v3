// 첫 화면 카드 3장 고르기와 숫자(카드노출_추천방향 2장): 숫자는 카드가 실행될 때와 같은 정의로 센다.
import { describe, expect, it } from "vitest";
import type { DayData } from "../data/model";
import { chooseStarters, countNow, drawerCardFor, drawerCardOf, latestNoxRatio, stackStateOf, type Scene } from "./starters";

const H = 30 * 60 * 1000;
const times = Array.from({ length: 50 }, (_, i) => 1_700_000_000_000 + i * H); // 25시간
const series = (nox: (string | null)[], limit = "50", sox: (string | null)[] = []) => ({
  nox: [...Array(50 - nox.length).fill(null), ...nox],
  sox: [...Array(50 - sox.length).fill(null), ...sox],
  noxLimit: limit,
  soxLimit: "100",
});
const day: DayData = {
  times,
  stacks: {
    "A:1": series(["60"]), // 120% 초과
    "A:2": series(["46", "점검중"]), // 마지막 숫자 46 → 92% 근접(문구 칸은 건너뛴다)
    "B:1": series(["20"]), // 40%
    "C:1": series([]), // 값 없음
    "D:1": { ...series([]), nox: ["70", ...Array(49).fill(null)] }, // 하루 전 값만 → 세지 않는다
    "E:1": series(["70", ...Array(6).fill(null)]), // 3시간 전 값(6칸 전)만 → 세지 않는다(12-07: '지금' = 최근 3시간)
    "F:1": series(["46", ...Array(5).fill(null)]), // 2시간 30분 전 값 → 92% 근접으로 센다
  },
};

describe("숫자: 굴뚝별 최근 3시간 안 마지막 NOx 값의 기준 대비", () => {
  it("문구 칸은 건너뛰고 3시간보다 오래된 값은 쓰지 않는다", () => {
    expect(latestNoxRatio(day, "A:2")).toBeCloseTo(92);
    expect(latestNoxRatio(day, "D:1")).toBeNull();
    expect(latestNoxRatio(day, "E:1")).toBeNull();
    expect(latestNoxRatio(day, "F:1")).toBeCloseTo(92);
    expect(latestNoxRatio(day, "없음")).toBeNull();
  });

  it("초과 ≥100%, 근접 90~100% 미만(서버 attention period=latest와 같은 정의)", () => {
    expect(countNow(day)).toEqual({ exceed: 1, near: 2 });
  });
});

describe("고른 굴뚝의 상태", () => {
  it("90% 이상 high · 최근 값 없음 missing · 그 밖 normal · 고르지 않았으면 null", () => {
    expect(stackStateOf(day, "A:1")).toBe("high");
    expect(stackStateOf(day, "C:1")).toBe("missing");
    expect(stackStateOf(day, "B:1")).toBe("normal");
    expect(stackStateOf(day, null)).toBeNull();
  });
});

const scene = (s: Partial<Scene> = {}): Scene => ({ pickedState: null, counts: null, hasFavorites: false, ...s });
const ids = (s: Scene, hour = 14) => chooseStarters(s, hour).map((x) => x.def.id);

describe("첫 화면 카드 고르기", () => {
  it("한 화면에 3장, 같은 group(지금 초과·근접)은 한 장만", () => {
    expect(ids(scene())).toEqual(["s_exceed_now", "s_missing", "s_rank_yday"]);
  });

  it("아침(06~10시)에는 밤사이 바뀐 곳이 먼저(즐겨찾기가 있을 때만)", () => {
    expect(ids(scene({ hasFavorites: true }), 8)).toEqual(["s_overnight", "s_exceed_now", "s_missing"]);
    expect(ids(scene({ hasFavorites: false }), 8)).toEqual(["s_exceed_now", "s_missing", "s_rank_yday"]);
    expect(ids(scene({ hasFavorites: true }), 14)).toEqual(["s_exceed_now", "s_missing", "s_rank_yday"]); // 신호등 카드는 12-14에 뺐다
  });

  it("숫자가 0이면 그 카드를 빼고 같은 group의 다음 후보를 올린다", () => {
    const picked = chooseStarters(scene({ counts: { exceed: 0, near: 2 } }), 14);
    expect(picked.map((x) => [x.def.id, x.count])).toEqual([["s_near_now", 2], ["s_missing", null], ["s_rank_yday", null]]);
    expect(ids(scene({ counts: { exceed: 0, near: 0 } }))).toEqual(["s_missing", "s_rank_yday", "s_exceed_month"]);
  });

  it("굴뚝을 고르면 상태별 카드, 서랍 카드와 같은 카드는 빼고 다음 후보로 채운다", () => {
    expect(ids(scene({ pickedState: "high" }))).toEqual(["p_margin", "p_exceed_month", "p_summary"]);
    // 끊긴 굴뚝은 서랍이 빈 구간 카드라(12-15) 첫 화면의 빈 구간 카드는 빠진다
    expect(ids(scene({ pickedState: "missing" }))).toEqual(["p_device", "p_summary"]);
    // 정상 굴뚝도 서랍에 추이 카드가 있으므로(12-08) 첫 화면에서는 추이를 빼고 다음 후보로 채운다
    expect(ids(scene({ pickedState: "normal" }))).toEqual(["p_compare", "p_region", "p_summary"]);
  });
});

describe("서랍 카드: 늘 1장, 상태에 따라 제목, 물질은 높은 쪽(2026-12-08)", () => {
  const soxDay: DayData = {
    times,
    stacks: {
      "S:1": series(["10"], "50", ["108"]), // NOx 20% · SOx 108% → 초과, 물을 물질은 SOx
      "S:2": series(["10"], "50", ["30"]), // NOx 20% · SOx 30% → 정상, SOx
      "S:3": series(["40"], "50", ["30"]), // NOx 80% · SOx 30% → 정상, NOx
    },
  };

  it("정상 굴뚝도 '최근 어떻게 변했나' 카드가 있고, 굴뚝을 못 골랐으면 없다", () => {
    expect(drawerCardOf("normal")?.id).toBe("d_trend_normal");
    expect(drawerCardOf("high")?.id).toBe("d_trend");
    expect(drawerCardOf("missing")?.id).toBe("d_gaps"); // 12-15: 마지막 정상 수신 카드를 빼고 빈 구간으로
    expect(drawerCardOf(null)).toBeNull();
    expect(drawerCardFor(day, null)).toBeNull();
  });

  it("같은 자리에서 상태만 바뀐다: 90% 이상 '언제부터 올랐나', 정상 '최근 어떻게 변했나', 끊김 '언제부터 끊겼나'", () => {
    expect(drawerCardFor(day, "A:1")?.def.title).toBe("언제부터 올랐나");
    expect(drawerCardFor(day, "B:1")?.def.title).toBe("최근 어떻게 변했나");
    expect(drawerCardFor(day, "C:1")?.def.title).toBe("언제부터 끊겼나");
  });

  it("SOx가 더 높은 굴뚝은 SOx 추이를 묻고 힌트에 물질을 붙인다", () => {
    const high = drawerCardFor(soxDay, "S:1");
    expect(high?.state).toBe("high");
    expect(high?.def.args.pollutant).toBe("sox");
    expect(high?.def.hint).toBe("최근 24시간 추이 · SOx");
    expect(drawerCardFor(soxDay, "S:2")?.def.args.pollutant).toBe("sox");
    expect(drawerCardFor(soxDay, "S:3")?.def.args.pollutant).toBe("nox");
    expect(drawerCardFor(day, "C:1")?.def.args.pollutant).toBe("nox");
    // 원래 카탈로그 정의는 바꾸지 않는다
    expect(drawerCardOf("high")?.args.pollutant).toBe("nox");
  });
});
