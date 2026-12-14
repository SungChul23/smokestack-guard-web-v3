import { describe, expect, it } from "vitest";
import type { Site } from "../../data/model";
import { cardById } from "./catalog";
import { buildPlan, initForm, pickPlace, setValue, validate } from "./plan";
import { placeKindOf, searchPlaces } from "./places";

const site = (id: string, name: string, codes: string[], sido = "경상북도", sigungu = "포항시"): Site => ({
  id, name, sido, sigungu, address: "", lon: 0, lat: 0, stacks: codes.map((code) => ({ key: `${id}:${code}`, code })),
});
const SITES = [site("A1", "㈜포스코 포항제철소", ["61", "6", "12"]), site("B2", "포스코퓨처엠", ["1"], "전라남도", "광양시"), site("C3", "㈜디케이씨", ["6"], "경상북도", "경주시")];

describe("사업장·굴뚝 고르기(12-14)", () => {
  it("사업장 이름 일부로 굴뚝 후보를 모두 보여 주고, 끝의 숫자로 굴뚝 번호를 좁힌다", () => {
    const all = searchPlaces(SITES, "포스코", "stack");
    expect(all.rows.map((r) => r.target)).toEqual(["A1:6", "A1:12", "A1:61", "B2:1"]);
    expect(searchPlaces(SITES, "포스코 61", "stack").rows.map((r) => r.label)).toEqual(["㈜포스코 포항제철소 61번 굴뚝"]);
    expect(searchPlaces(SITES, "포스코 6번 굴뚝", "stack").rows.map((r) => r.target)).toEqual(["A1:6", "A1:61"]);
  });

  it("사업장을 고를 때는 사업장만, 지역 이름으로도 찾는다", () => {
    expect(searchPlaces(SITES, "경주", "site").rows).toEqual([{ target: "C3", label: "㈜디케이씨", where: "경상북도 경주시" }]);
    expect(searchPlaces(SITES, "  ", "site").rows).toEqual([]);
  });

  it("무엇을 고를지는 범위가 정한다(사업장 이름으로 → 사업장, 비교할 굴뚝 → 굴뚝)", () => {
    expect(placeKindOf("name", "site_named")).toBe("site");
    expect(placeKindOf("name", "stack_named")).toBe("stack");
    expect(placeKindOf("name_b", "site_named")).toBe("stack");
  });

  it("적기만 하고 고르지 않으면 실행하지 않고, 고르면 이름 대신 식별자를 싣는다", () => {
    const card = cardById("value")!;
    let f = setValue(initForm(card, null), "name", "포스코");
    expect(validate(card, f, null)).toContain("이름은 목록에서 골라 주십시오.");
    f = pickPlace(f, "name", searchPlaces(SITES, "포스코 61", "stack").rows[0]);
    expect(validate(card, f, null)).toEqual([]);
    const plan = buildPlan(card, f, null);
    expect(plan.args.target).toBe("A1:61");
    expect(plan.args.name).toBe("㈜포스코 포항제철소 61번 굴뚝");
    f = setValue(f, "name", "포스코 6"); // 고친 뒤에는 다시 골라야 한다
    expect(validate(card, f, null)).toContain("이름은 목록에서 골라 주십시오.");
  });

  it("비교할 굴뚝은 target_b로 싣는다", () => {
    const card = cardById("compare")!;
    let f = setValue(initForm(card, { siteId: "C3", stackCode: "6" }), "compare_by", "target");
    f = pickPlace(f, "name_b", searchPlaces(SITES, "포스코퓨처엠", "stack").rows[0]);
    const plan = buildPlan(card, f, { siteId: "C3", stackCode: "6" });
    expect(plan.args.target).toBe("C3:6");
    expect(plan.args.target_b).toBe("B2:1");
  });
});
