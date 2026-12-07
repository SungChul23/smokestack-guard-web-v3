// 굴뚝 선택 칩(12-07): 번호순, 10개가 넘으면 10개씩 묶음 단추. 포스코 포항제철소처럼 굴뚝이 많은 사업장에서 칩이 화면을 덮고 순서가 섞이던 것.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { StackRef } from "../../data/model";
import StackChips, { groupLabel, groupStacks, sortStacks } from "./StackChips";

const refs = (codes: string[]): StackRef[] => codes.map((c) => ({ key: `S:${c}`, code: c }));
const chipNames = () => screen.getAllByRole("button", { name: /^굴뚝 / }).map((b) => b.textContent);

describe("번호순과 묶음", () => {
  it("문자 순서가 아니라 번호순('2' < '10', '15-2'는 15 다음)", () => {
    expect(sortStacks(refs(["10", "2", "15-2", "1", "15"])).map((s) => s.code)).toEqual(["1", "2", "10", "15", "15-2"]);
  });

  it("10개씩 묶고, 묶음 이름은 첫 번호~끝 번호", () => {
    const g = groupStacks(refs(Array.from({ length: 23 }, (_, i) => String(i + 1))));
    expect(g.map((x) => x.length)).toEqual([10, 10, 3]);
    expect(g.map(groupLabel)).toEqual(["1~10", "11~20", "21~23"]);
    expect(groupLabel(refs(["377"]))).toBe("377");
  });
});

describe("칩", () => {
  it("10개 이하면 묶음 단추 없이 번호순 칩", () => {
    render(<StackChips stacks={refs(["3", "1", "2"])} active="1" onSelect={() => {}} />);
    expect(screen.queryByRole("group", { name: /굴뚝 번호 묶음/ })).toBeNull();
    expect(chipNames()).toEqual(["굴뚝 1", "굴뚝 2", "굴뚝 3"]);
  });

  it("10개가 넘으면 고른 굴뚝의 묶음을 열고, 다른 묶음을 누르면 그 칩만", () => {
    const onSelect = vi.fn();
    const codes = ["66", "3", "377", "40", "51", "339", "52", "37", "6", "4", "1", "2", "5"]; // 자료 순서(번호순 아님)
    render(<StackChips stacks={refs(codes)} active="377" onSelect={onSelect} />);
    expect(screen.getByRole("group", { name: "굴뚝 번호 묶음(전체 13개)" })).toBeTruthy();
    // 번호순: 1 2 3 4 5 6 37 40 51 52 | 66 339 377
    expect(screen.getByRole("button", { name: "66~377" }).getAttribute("aria-pressed")).toBe("true");
    expect(chipNames()).toEqual(["굴뚝 66", "굴뚝 339", "굴뚝 377"]);
    fireEvent.click(screen.getByRole("button", { name: "1~52" }));
    expect(chipNames()).toEqual(["굴뚝 1", "굴뚝 2", "굴뚝 3", "굴뚝 4", "굴뚝 5", "굴뚝 6", "굴뚝 37", "굴뚝 40", "굴뚝 51", "굴뚝 52"]);
    fireEvent.click(screen.getByRole("button", { name: "굴뚝 4" }));
    expect(onSelect).toHaveBeenCalledWith("4");
  });
});
