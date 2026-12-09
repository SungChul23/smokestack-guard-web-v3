import { describe, expect, it } from "vitest";
import {
  EXTRA_ITEMS,
  ITEM_META,
  ITEM_ORDER,
  extraItemsOf,
  extraRatioOf,
  formatExtraRawPair,
  isExtraItem,
  parseExtraSeriesResponse,
} from "./items";

describe("items: 추가 물질 메타데이터와 순서", () => {
  it("7개 물질 순서와 긴 이름·칩 이름이 표기 규칙과 일치한다", () => {
    expect(ITEM_ORDER).toEqual(["nox", "sox", "tsp", "hcl", "co", "nh3", "hf"]);
    expect(EXTRA_ITEMS).toEqual(["tsp", "hcl", "co", "nh3", "hf"]);
    expect(ITEM_META.nox).toEqual({ id: "nox", longName: "질소산화물 NOx", chipLabel: "NOx" });
    expect(ITEM_META.sox).toEqual({ id: "sox", longName: "황산화물 SOx", chipLabel: "SOx" });
    expect(ITEM_META.tsp).toEqual({ id: "tsp", longName: "총먼지 TSP", chipLabel: "TSP" });
    expect(ITEM_META.hcl).toEqual({ id: "hcl", longName: "염화수소 HCl", chipLabel: "HCl" });
    expect(ITEM_META.co).toEqual({ id: "co", longName: "일산화탄소 CO", chipLabel: "CO" });
    expect(ITEM_META.nh3).toEqual({ id: "nh3", longName: "암모니아 NH3", chipLabel: "NH3" });
    expect(ITEM_META.hf).toEqual({ id: "hf", longName: "불화수소 HF", chipLabel: "HF" });
  });

  it("isExtraItem은 추가 물질 5종만 참으로 본다(NOx·SOx는 제외)", () => {
    for (const k of ["tsp", "hcl", "co", "nh3", "hf"]) expect(isExtraItem(k)).toBe(true);
    for (const k of ["nox", "sox", "pm10", ""]) expect(isExtraItem(k)).toBe(false);
  });

  it("extraItemsOf는 NOx·SOx만 있으면 빈 배열, 추가 물질이 있으면 고정 순서로 중복 없이 반환한다", () => {
    expect(extraItemsOf(undefined)).toEqual([]);
    expect(extraItemsOf(null)).toEqual([]);
    expect(extraItemsOf(["nox", "sox"])).toEqual([]);
    expect(extraItemsOf(["nox", "sox", "co", "tsp", "hcl", "tsp", "unknown"])).toEqual(["tsp", "hcl", "co"]);
    expect(extraItemsOf(["HF", "NH3", "NOX"])).toEqual(["nh3", "hf"]);
  });
});

describe("items: 추가 물질 응답 파싱과 포맷", () => {
  it("/api/series?stack=...&items=tsp 응답을 ExtraItemSeries로 파싱한다", () => {
    const raw = {
      times: [1000, 2000, 3000],
      stacks: {
        "PV-01:2": {
          tsp: ["3.1", null, "기기점검"],
          tspLimit: "20",
        },
      },
      measured_items: ["nox", "sox", "tsp"],
    };
    expect(parseExtraSeriesResponse(raw, "PV-01:2", "tsp")).toEqual({
      item: "tsp",
      times: [1000, 2000, 3000],
      values: ["3.1", null, "기기점검"],
      limit: "20",
    });
    expect(parseExtraSeriesResponse(raw, "PV-99:1", "tsp")).toBeNull();
    expect(parseExtraSeriesResponse(raw, "PV-01:2", "hcl")).toBeNull();
  });

  it("원시 값/기준값 포맷에 단위를 절대 붙이지 않는다", () => {
    expect(formatExtraRawPair("3.1", "20")).toBe("값 3.1 / 기준 20");
    expect(formatExtraRawPair("3.1", null)).toBe("값 3.1");
    expect(formatExtraRawPair(null, "20")).toBe("기준 20");
    expect(formatExtraRawPair("기기점검", "20")).toBe("기준 20");
    expect(formatExtraRawPair(null, null)).toBeNull();
    expect(formatExtraRawPair("3.1", "20")).not.toMatch(/ppm|mg/i);
  });

  it("extraRatioOf는 null·상태 문구·0 기준을 안전하게 null로 처리한다", () => {
    expect(extraRatioOf("8.4", "20")).toBeCloseTo(42, 5);
    expect(extraRatioOf(null, "20")).toBeNull();
    expect(extraRatioOf("기기점검", "20")).toBeNull();
    expect(extraRatioOf("5", "0")).toBeNull();
  });
});
