import { describe, expect, it } from "vitest";
import { ApiError } from "../api";
import {
  formatAreaPercent,
  formatDuration,
  formatEndedBy,
  formatKstHm,
  formatKstTime,
  isNotConfiguredError,
  isUnknownCameraError,
  mergeUnifiedEvents,
  pickModelName,
  replacePinnedSnapshotUrl,
  resolveLiveState,
  sortLiveEvents,
  statusBadgeLabel,
  syncPinnedSnapshotUrls,
} from "./liveLogic";
import type { LiveCamera, LiveEvent, LiveStatus } from "./types";

const BASE_STATUS: LiveStatus = {
  camera: "c1",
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
  it("resolves all 4 display states including minimal paused-only status", () => {
    expect(resolveLiveState(BASE_STATUS, true)).toBe("error");
    expect(statusBadgeLabel("error")).toBe("연결 실패");

    expect(resolveLiveState({ ...BASE_STATUS, paused: true, broadcasting: true }, false)).toBe("paused");
    expect(resolveLiveState({ camera: "c3", paused: true }, false)).toBe("paused");
    expect(statusBadgeLabel("paused")).toBe("제공자 방송 대기 중");

    expect(resolveLiveState({ ...BASE_STATUS, paused: false, broadcasting: false }, false)).toBe("preparing");
    expect(resolveLiveState(null, false)).toBe("preparing");
    expect(statusBadgeLabel("preparing")).toBe("영상 준비 중");

    expect(resolveLiveState({ ...BASE_STATUS, paused: false, broadcasting: true }, false)).toBe("live");
    expect(statusBadgeLabel("live")).toBe("● 실시간 분석 중");
  });

  it("formats UTC ISO timestamps into KST HH:MM:SS and HH:MM including midnight rollover", () => {
    expect(formatKstTime("2026-12-07T01:23:45Z")).toBe("10:23:45");
    expect(formatKstTime("2026-12-07T15:05:09Z")).toBe("00:05:09");
    expect(formatKstHm("2026-12-07T15:05:09Z")).toBe("00:05");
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

  it("sorts events with ongoing(confirmed) first, then end_at/confirmed_at newest first", () => {
    const events: LiveEvent[] = [
      {
        event_id: "e-old",
        state: "ended",
        start_at: "2026-12-07T01:00:00Z",
        confirmed_at: "2026-12-07T01:00:02Z",
        end_at: "2026-12-07T01:02:00Z",
        area_at_confirm: 3.0,
        snapshot_url: null,
        ended_by: "off",
      },
      {
        event_id: "e-new-ended",
        state: "ended",
        start_at: "2026-12-07T02:00:00Z",
        confirmed_at: "2026-12-07T02:00:02Z",
        end_at: "2026-12-07T02:03:00Z",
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

  it("merges events from 3 cameras, puts ongoing first, newest next, and caps at 30", () => {
    const cameras: LiveCamera[] = [
      { id: "a", name: "Cam A" },
      { id: "b", name: "Cam B" },
      { id: "c", name: "Cam C" },
    ];

    const makeEnded = (id: string, minute: number): LiveEvent => ({
      event_id: id,
      state: "ended",
      start_at: `2026-12-07T01:${String(minute).padStart(2, "0")}:00Z`,
      confirmed_at: `2026-12-07T01:${String(minute).padStart(2, "0")}:02Z`,
      end_at: `2026-12-07T01:${String(minute).padStart(2, "0")}:30Z`,
      area_at_confirm: 3.1,
      snapshot_url: null,
    });

    const eventsByCamera: Record<string, LiveEvent[]> = {
      a: Array.from({ length: 15 }, (_, i) => makeEnded(`a-${i}`, i)),
      b: [
        {
          event_id: "b-ongoing",
          state: "confirmed",
          start_at: "2026-12-07T01:01:00Z",
          confirmed_at: "2026-12-07T01:01:02Z",
          area_at_confirm: 4.5,
          snapshot_url: null,
        },
        ...Array.from({ length: 12 }, (_, i) => makeEnded(`b-${i}`, i + 10)),
      ],
      c: Array.from({ length: 12 }, (_, i) => makeEnded(`c-${i}`, i + 20)),
    };

    const merged = mergeUnifiedEvents(eventsByCamera, cameras, 30);
    expect(merged).toHaveLength(30);
    // 진행 중 이벤트가 최상단
    expect(merged[0].event_id).toBe("b-ongoing");
    expect(merged[0].cameraId).toBe("b");
    expect(merged[0].cameraName).toBe("Cam B");
    expect(merged[0].cameraIndex).toBe(1);
    // 그다음 종료 이벤트 중 가장 최신(c-11, minute=31)
    expect(merged[1].event_id).toBe("c-11");
    expect(merged[1].cameraIndex).toBe(2);
  });

  it("pins snapshot_url per event_id across polls and replaces only on explicit error refresh", () => {
    const poll1: LiveEvent[] = [
      {
        event_id: "ev-1",
        state: "confirmed",
        start_at: "2026-12-07T01:00:00Z",
        confirmed_at: "2026-12-07T01:00:02Z",
        area_at_confirm: 3.2,
        snapshot_url: "https://signed.example/ev-1?sig=first",
      },
      {
        event_id: "ev-2",
        state: "ended",
        start_at: "2026-12-07T00:50:00Z",
        confirmed_at: "2026-12-07T00:50:02Z",
        area_at_confirm: 2.8,
        snapshot_url: null,
      },
    ];

    const pinned1 = syncPinnedSnapshotUrls({}, poll1);
    expect(pinned1).toEqual({ "ev-1": "https://signed.example/ev-1?sig=first" });

    // 5초 뒤 새 서명 URL이 내려와도 기존 URL을 유지한다
    const poll2: LiveEvent[] = [
      { ...poll1[0], snapshot_url: "https://signed.example/ev-1?sig=second" },
    ];
    const pinned2 = syncPinnedSnapshotUrls(pinned1, poll2);
    expect(pinned2["ev-1"]).toBe("https://signed.example/ev-1?sig=first");

    // img onError 시에만 최신 URL로 교체한다
    const pinnedAfterErr = replacePinnedSnapshotUrl(
      pinned2,
      "ev-1",
      "https://signed.example/ev-1?sig=second",
    );
    expect(pinnedAfterErr["ev-1"]).toBe("https://signed.example/ev-1?sig=second");

    // 목록에서 사라진 event_id는 정리한다
    const pinnedEmpty = syncPinnedSnapshotUrls(pinnedAfterErr, []);
    expect(pinnedEmpty).toEqual({});
  });

  it("classifies 503 not_configured, 404 unknown_camera, and picks model name", () => {
    expect(isNotConfiguredError(new ApiError(503, "not_configured", "nope"))).toBe(true);
    expect(isNotConfiguredError(new ApiError(500, "internal", "err"))).toBe(false);
    expect(isUnknownCameraError(new ApiError(404, "unknown_camera", "missing"))).toBe(true);
    expect(isUnknownCameraError(new Error("generic"))).toBe(false);

    const cams: LiveCamera[] = [
      { id: "c1", name: "Cam 1" },
      { id: "c2", name: "Cam 2" },
    ];
    expect(
      pickModelName(
        {
          c1: { paused: true },
          c2: { paused: false, model_name: "smoke-yolo-v3" },
        },
        cams,
      ),
    ).toBe("smoke-yolo-v3");
  });

  it("clamps and formats area percentages", () => {
    expect(formatAreaPercent(4.26)).toBe("4.3%");
    expect(formatAreaPercent(-2)).toBe("0.0%");
    expect(formatAreaPercent(120)).toBe("100.0%");
  });
});
