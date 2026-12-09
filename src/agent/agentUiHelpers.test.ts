import { describe, expect, it } from "vitest";
import {
  COMPOSER_MAX_HEIGHT,
  charCounterInfo,
  composerMaxHeightFor,
  formatClockTime,
  formatRelativeTime,
  waitingCopy,
} from "./agentUiHelpers";

describe("agentUiHelpers: waitingCopy", () => {
  it("경과 시간에 따라 0초·10초·30초 단계 문구를 돌려준다", () => {
    expect(waitingCopy(0)).toBe("답을 찾고 있어요");
    expect(waitingCopy(9)).toBe("답을 찾고 있어요");
    expect(waitingCopy(10)).toBe("자료를 조회하고 있어요");
    expect(waitingCopy(29)).toBe("자료를 조회하고 있어요");
    expect(waitingCopy(30)).toBe("조금 더 걸리고 있어요");
    expect(waitingCopy(59)).toBe("조금 더 걸리고 있어요");
  });
});

describe("agentUiHelpers: formatRelativeTime", () => {
  const NOW = new Date(2026, 11, 6, 15, 0, 0).getTime(); // 2026-12-06 15:00 local

  it("방금·분 전·시간 전·어제·일 전·날짜 형식을 정확히 반환한다", () => {
    expect(formatRelativeTime(new Date(NOW - 20_000).toISOString(), NOW)).toBe("방금");
    expect(formatRelativeTime(new Date(NOW - 5 * 60_000).toISOString(), NOW)).toBe("5분 전");
    expect(formatRelativeTime(new Date(NOW - 3 * 3_600_000).toISOString(), NOW)).toBe("3시간 전");
    expect(formatRelativeTime(new Date(2026, 11, 5, 10, 30, 0).toISOString(), NOW)).toBe("어제");
    expect(formatRelativeTime(new Date(2026, 11, 2, 10, 0, 0).toISOString(), NOW)).toBe("4일 전");
    expect(formatRelativeTime(new Date(2026, 9, 15, 10, 0, 0).toISOString(), NOW)).toBe("10-15");
  });

  it("잘못된 날짜 문자열에도 오류 없이 안전하게 처리한다", () => {
    expect(formatRelativeTime("", NOW)).toBe("");
    expect(formatRelativeTime("invalid-date", NOW)).toBe("invalid-date");
  });
});

describe("agentUiHelpers: formatClockTime", () => {
  it("24시간제 HH:MM 형식으로 0을 채워 반환한다", () => {
    const t = new Date(2026, 11, 6, 9, 5, 0).getTime();
    expect(formatClockTime(t)).toBe("09:05");
    const t2 = new Date(2026, 11, 6, 14, 32, 0).getTime();
    expect(formatClockTime(t2)).toBe("14:32");
  });
});

describe("agentUiHelpers: charCounterInfo & composerMaxHeightFor", () => {
  it("450자 초과일 때만 카운터를 보이고 500자 초과 여부를 표시한다", () => {
    expect(charCounterInfo(450)).toEqual({ visible: false, text: "450/500", over: false });
    expect(charCounterInfo(451)).toEqual({ visible: true, text: "451/500", over: false });
    expect(charCounterInfo(500)).toEqual({ visible: true, text: "500/500", over: false });
    expect(charCounterInfo(501)).toEqual({ visible: true, text: "501/500", over: true });
    expect(COMPOSER_MAX_HEIGHT).toBe(240);
  });

  it("창 높이의 40%를 입력창 상한으로 계산하고 160~320px로 제한한다", () => {
    expect(composerMaxHeightFor(0)).toBe(240);
    expect(composerMaxHeightFor(300)).toBe(160);
    expect(composerMaxHeightFor(600)).toBe(240);
    expect(composerMaxHeightFor(750)).toBe(300);
    expect(composerMaxHeightFor(1000)).toBe(320);
  });
});
