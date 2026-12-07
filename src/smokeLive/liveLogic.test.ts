import { describe, expect, it } from "vitest";
import {
  formatAreaPercent,
  formatDuration,
  formatEndedBy,
  formatKstTime,
  resolveLiveState,
  sortLiveEvents,
  statusBadgeLabel,
} from "./liveLogic";
import type { LiveEvent, LiveStatus } from "./types";

const BASE_STATUS: LiveStatus = {
  run_id: "run-1",
  at: "2026-12-07T01:23:45Z",
  last_frame_at: "2026-12-07T01:23:44Z",
  lag_seconds: 0.4,
  area: 4.2,
  active: false,
  event_id: null,
  broadcasting: true,
  model_name: "smoke-v1",
  paused: false,
};

describe("smokeLive liveLogic", () => {
  it("resolves all 4 display states and badge labels accurately", () => {
    expect(resolveLiveState(BASE_STATUS, true)).toBe("error");
    expect(statusBadgeLabel("error")).toBe("연결 실패");

    expect(resolveLiveState({ ...BASE_STATUS, paused: true, broadcasting: true }, false)).toBe("paused");
    expect(statusBadgeLabel("paused")).toBe("분석 일시 중지");

    expect(resolveLiveState({ ...BASE_STATUS, paused: false, broadcasting: false }, false)).toBe("preparing");
    expect(resolveLiveState(null, false)).toBe("preparing");
    expect(statusBadgeLabel("preparing")).toBe("영상 준비 중");

    expect(resolveLiveState({ ...BASE_STATUS, paused: false, broadcasting: true }, false)).toBe("live");
    expect(statusBadgeLabel("live")).toBe("● 실시간 분석 중");
  });

  it("formats UTC ISO timestamps into KST HH:MM:SS including midnight rollover", () => {
    expect(formatKstTime("2026-12-07T01:23:45Z")).toBe("10:23:45");
    expect(formatKstTime("2026-12-07T15:05:09Z")).toBe("00:05:09");
    expect(formatKstTime("invalid")).toBe("--:--:--");
    expect(formatKstTime(null)).toBe("--:--:--");
  });

  it("formats durations cleanly in Korean", () => {
    expect(formatDuration(9)).toBe("9.0초");
    expect(formatDuration(12.34)).toBe("12.3초");
    expect(formatDuration(72)).toBe("1분 12초");
    expect(formatDuration(60)).toBe("1분 0초");
    expect(formatDuration(undefined)).toBe("—");
  });

  it("maps ended_by codes to Korean labels", () => {
    expect(formatEndedBy("off")).toBe("정상 종료");
    expect(formatEndedBy("gap")).toBe("분석 끊김");
    expect(formatEndedBy("stopped")).toBe("분석 중지");
    expect(formatEndedBy(undefined)).toBe("—");
  });

  it("sorts events with ongoing(confirmed) first, then confirmed_at newest first", () => {
    const events: LiveEvent[] = [
      {
        event_id: "e-old",
        state: "ended",
        start_at: "2026-12-07T01:00:00Z",
        confirmed_at: "2026-12-07T01:00:02Z",
        area_at_confirm: 3.0,
        snapshot_url: null,
        ended_by: "off",
      },
      {
        event_id: "e-new-ended",
        state: "ended",
        start_at: "2026-12-07T02:00:00Z",
        confirmed_at: "2026-12-07T02:00:02Z",
        area_at_confirm: 4.1,
        snapshot_url: null,
        ended_by: "gap",
      },
      {
        event_id: "e-ongoing",
        state: "confirmed",
        start_at: "2026-12-07T01:30:00Z",
        confirmed_at: "2026-12-07T01:30:02Z",
        area_at_confirm: 5.5,
        snapshot_url: null,
      },
    ];

    const sorted = sortLiveEvents(events);
    expect(sorted.map((e) => e.event_id)).toEqual(["e-ongoing", "e-new-ended", "e-old"]);
    // 원본 배열을 변형하지 않는다
    expect(events[0].event_id).toBe("e-old");
  });

  it("clamps and formats area percentages", () => {
    expect(formatAreaPercent(4.26)).toBe("4.3%");
    expect(formatAreaPercent(-2)).toBe("0.0%");
    expect(formatAreaPercent(120)).toBe("100.0%");
  });
});
