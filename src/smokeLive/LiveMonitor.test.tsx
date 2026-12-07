import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import * as api from "./api";
import { resetFakeLive } from "./fakeLive";
import LiveMonitor from "./LiveMonitor";

describe("LiveMonitor", () => {
  beforeEach(() => {
    resetFakeLive(Date.now());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("미리보기 데이터로 상태 배지 · 현재 연기 면적 · 경보 목록 · 하단 문구를 그린다", async () => {
    render(<LiveMonitor />);

    // 처음 15초는 "영상 준비 중"
    expect(await screen.findByText("영상 준비 중")).toBeInTheDocument();
    expect(screen.getByText("영상 준비 중 (보통 20초 안에 시작)")).toBeInTheDocument();

    // 영상 준비 중에도 현재 면적 · 그래프 · 경보 목록이 보인다
    const areaEl = screen.getByTestId("live-current-area");
    expect(areaEl.textContent).toMatch(/^\d+\.\d%$/);
    expect(screen.getByRole("heading", { name: "최근 5분 연기 면적" })).toBeInTheDocument();

    const alertList = screen.getByRole("list");
    const items = await within(alertList).findAllByRole("listitem");
    expect(items.length).toBeGreaterThan(0);

    // 썸네일 클릭 시 확대 라이트박스가 열리고 닫기 버튼으로 닫힌다
    const firstThumb = within(alertList).getAllByRole("button", { name: /경보 사진 크게 보기/ })[0];
    fireEvent.click(firstThumb);
    const dialog = screen.getByRole("dialog", { name: "경보 사진 크게 보기" });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "사진 닫기" }));
    expect(screen.queryByRole("dialog", { name: "경보 사진 크게 보기" })).toBeNull();

    // 하단 고정 문구
    expect(
      screen.getByText("연구 시연 · 수증기에 반응할 수 있음 · 연기 자동 감지 · 초당 2회 판독"),
    ).toBeInTheDocument();
  });

  it("15초 뒤 미리보기 상태가 실시간으로 전환되고, 미리보기 안내 화면을 보여 준다", async () => {
    vi.useFakeTimers();
    const t0 = new Date("2026-12-07T02:00:00Z").getTime();
    vi.setSystemTime(t0);
    resetFakeLive(t0);

    render(<LiveMonitor />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(screen.getByText("영상 준비 중")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(16_000);
    });
    expect(screen.getByText("● 실시간 분석 중")).toBeInTheDocument();
    expect(screen.getByText("미리보기: 실제 영상은 운영에서만 재생됩니다")).toBeInTheDocument();
  });

  it("탭 숨김 시 시청 신호를 멈추고, 다시 보이면 30초를 기다리지 않고 즉시 1회 보낸다", async () => {
    vi.useFakeTimers();
    const signalSpy = vi.spyOn(api, "sendViewerSignal").mockResolvedValue(undefined);

    const { unmount } = render(<LiveMonitor />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(signalSpy).toHaveBeenCalledTimes(1);

    // 30초 경과 → 2번째 신호
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(signalSpy).toHaveBeenCalledTimes(2);

    // 탭 숨김 → 60초가 지나도 신호를 보내지 않는다
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(signalSpy).toHaveBeenCalledTimes(2);

    // 탭 다시 보임 → 즉시 1회 전송
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(signalSpy).toHaveBeenCalledTimes(3);

    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(signalSpy).toHaveBeenCalledTimes(3);
  });

  it("상태 API 실패 시 연결 실패 화면과 재시도 버튼을 표시한다", async () => {
    vi.spyOn(api, "fetchLiveStatus").mockRejectedValueOnce(new Error("network"));
    render(<LiveMonitor />);

    expect(await screen.findByText("연결 실패")).toBeInTheDocument();
    expect(screen.getByText("연결 실패 · 잠시 뒤 다시 시도")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "재시도" })).toBeInTheDocument();
  });
});
