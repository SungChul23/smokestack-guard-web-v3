import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "../api";
import * as api from "./api";
import { resetFakeLive } from "./fakeLive";
import LiveMonitor from "./LiveMonitor";

type ObserverCallback = (entries: Array<{ target: Element; isIntersecting: boolean }>) => void;

function installMockIntersectionObserver() {
  const observed = new Map<Element, ObserverCallback>();
  let latestCb: ObserverCallback | null = null;

  class MockIntersectionObserver {
    private cb: ObserverCallback;
    constructor(cb: ObserverCallback) {
      this.cb = cb;
      latestCb = cb;
    }
    observe(target: Element) {
      observed.set(target, this.cb);
    }
    unobserve(target: Element) {
      observed.delete(target);
    }
    disconnect() {
      observed.clear();
    }
  }

  Object.defineProperty(globalThis, "IntersectionObserver", {
    value: MockIntersectionObserver,
    configurable: true,
    writable: true,
  });

  return {
    trigger(cameraId: string, isIntersecting: boolean) {
      for (const [el, cb] of observed.entries()) {
        if (el.getAttribute("data-camera-id") === cameraId) {
          cb([{ target: el, isIntersecting }]);
        }
      }
    },
    hasCallback: () => latestCb !== null,
  };
}

describe("LiveMonitor (1-main + 2-small layout, LIVE badges, FrisseWind popover, unified log)", () => {
  const originalIO = globalThis.IntersectionObserver;

  beforeEach(() => {
    resetFakeLive(new Date("2026-12-08T05:30:00Z").getTime());
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    Object.defineProperty(globalThis, "IntersectionObserver", {
      value: originalIO,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
  });

  it("큰 메인 1대(감지 중 · LIVE · 지연 · 5분 그래프) + 작은 2대(준비 중 · 일시 중지) + 오른쪽 연기 감지 기록을 그린다", async () => {
    render(<LiveMonitor />);

    // 초기 메인은 첫 번째 카메라(preview-cam-1)
    const mainSlot = await screen.findByTestId("main-camera-slot");
    const tile1 = within(mainSlot).getByTestId("camera-tile-preview-cam-1");
    expect(tile1).toHaveAttribute("data-variant", "main");

    // 1번(broadcasting: true)에만 LIVE 배지 + 지연 표시 + 호박색 연기 감지 상태
    const liveBadge1 = await within(tile1).findByTestId("live-badge-preview-cam-1");
    expect(tile1).toHaveAttribute("data-alarm", "true");
    expect(liveBadge1).toHaveTextContent("LIVE");
    expect(liveBadge1).toHaveTextContent(/지연 \d/);
    expect(within(tile1).getByText("연기 감지", { selector: "[role='status']" })).toBeInTheDocument();
    expect(within(tile1).getByTestId("live-area-chart")).toBeInTheDocument();

    // 헤더 오른쪽 요약: "3대 중 1대 송출 중"
    expect(screen.getByTestId("cctv-live-summary")).toHaveTextContent("LIVE");
    expect(screen.getByTestId("cctv-live-summary")).toHaveTextContent("3대 중 1대 송출 중");

    // 아래 작은 2대(preview-cam-2 송출 준비 중, preview-cam-3 분석 일시 중지)에는 LIVE 배지가 없다
    const secondaryGrid = screen.getByTestId("secondary-cameras-grid");
    const tile2 = within(secondaryGrid).getByTestId("camera-tile-preview-cam-2");
    const tile3 = within(secondaryGrid).getByTestId("camera-tile-preview-cam-3");
    expect(tile2).toHaveAttribute("data-variant", "secondary");
    expect(tile3).toHaveAttribute("data-variant", "secondary");
    expect(within(tile2).queryByTestId("live-badge-preview-cam-2")).toBeNull();
    expect(within(tile3).queryByTestId("live-badge-preview-cam-3")).toBeNull();
    expect(await within(tile2).findAllByText("송출 준비 중")).toHaveLength(2);
    expect(await within(tile3).findByText(/분석 일시 중지 · 마지막/)).toBeInTheDocument();

    // 오른쪽 "연기 감지 기록": 진행 중이 최상단, 사진이 없는 행은 썸네일 칸 자체를 숨김("사진 없음" 텍스트 없음)
    const alertList = screen.getByTestId("unified-alert-list");
    const items = await within(alertList).findAllByRole("listitem");
    expect(items.length).toBeGreaterThanOrEqual(4);
    expect(items[0]).toHaveAttribute("data-ongoing", "true");
    expect(within(alertList).queryByText("사진 없음")).toBeNull();

    // 썸네일이 있는 항목과 없는 항목이 함께 존재하며, 없는 항목엔 썸네일 버튼이 없다
    const itemsWithThumb = items.filter(
      (item) => within(item).queryByRole("button", { name: /경보 사진 크게 보기/ }) !== null,
    );
    const itemsWithoutThumb = items.filter(
      (item) => within(item).queryByRole("button", { name: /경보 사진 크게 보기/ }) === null,
    );
    expect(itemsWithThumb.length).toBeGreaterThan(0);
    expect(itemsWithoutThumb.length).toBeGreaterThan(0);

    // 썸네일 클릭 시 라이트박스가 열리고 Esc로 닫힌다
    const firstThumb = within(alertList).getAllByRole("button", { name: /경보 사진 크게 보기/ })[0];
    fireEvent.click(firstThumb);
    const dialog = screen.getByRole("dialog", { name: "경보 사진 크게 보기" });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText("Kooksfabriek 1")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "경보 사진 크게 보기" })).toBeNull();

    // 전체 화면 아이콘 버튼 클릭 시 확대 모달이 열리고 닫힌다
    const expandBtn = within(tile2).getByRole("button", { name: "Kooksfabriek 2 전체 화면" });
    fireEvent.click(expandBtn);
    const expandDialog = screen.getByRole("dialog", { name: "Kooksfabriek 2 전체 화면" });
    expect(expandDialog).toBeInTheDocument();
    fireEvent.click(within(expandDialog).getByRole("button", { name: "전체 화면 닫기" }));
    expect(screen.queryByRole("dialog", { name: "Kooksfabriek 2 전체 화면" })).toBeNull();
  });

  it("작은 화면 또는 로그 줄을 클릭하면 메인 카메라와 자리를 바꾸고, 새 메인 카메라만 /series를 조회한다", async () => {
    const seriesSpy = vi.spyOn(api, "fetchLiveSeries");

    render(<LiveMonitor />);

    // 초기 메인 = preview-cam-1만 시계열 조회
    await waitFor(() => {
      expect(seriesSpy).toHaveBeenCalledWith("preview-cam-1", 5);
    });
    expect(seriesSpy).not.toHaveBeenCalledWith("preview-cam-2", 5);
    expect(seriesSpy).not.toHaveBeenCalledWith("preview-cam-3", 5);

    // 작은 화면(Kooksfabriek 2) 클릭 → 메인으로 교체되고 기존 메인(Kooksfabriek 1)은 작은 화면으로 이동
    const secondaryGrid = screen.getByTestId("secondary-cameras-grid");
    fireEvent.click(within(secondaryGrid).getByRole("button", { name: "Kooksfabriek 2 메인 화면으로 전환" }));

    await waitFor(() => {
      expect(seriesSpy).toHaveBeenCalledWith("preview-cam-2", 5);
    });
    const mainSlotAfterCam2 = screen.getByTestId("main-camera-slot");
    expect(within(mainSlotAfterCam2).getByTestId("camera-tile-preview-cam-2")).toBeInTheDocument();
    expect(
      within(screen.getByTestId("secondary-cameras-grid")).getByTestId("camera-tile-preview-cam-1"),
    ).toBeInTheDocument();

    // 연기 감지 기록에서 Hoogovens 6&7 줄 클릭 → preview-cam-3가 메인으로 교체
    const logList = screen.getByTestId("unified-alert-list");
    const cam3RowBtn = within(logList).getAllByRole("button", {
      name: /Hoogovens 6&7 .* 메인 화면으로 전환/,
    })[0];
    fireEvent.click(cam3RowBtn);

    await waitFor(() => {
      expect(seriesSpy).toHaveBeenCalledWith("preview-cam-3", 5);
    });
    expect(
      within(screen.getByTestId("main-camera-slot")).getByTestId("camera-tile-preview-cam-3"),
    ).toBeInTheDocument();
  });

  it("제목 옆 물음표(?) 팝오버가 FrisseWind·IJmuiden 안내와 모델명을 표시하고 Esc·바깥 클릭으로 닫힌다", async () => {
    render(<LiveMonitor />);
    await screen.findByTestId("main-camera-slot");

    const helpBtn = screen.getByRole("button", { name: "CCTV 실시간 연기 분석 안내" });
    expect(screen.queryByTestId("cctv-help-popover")).toBeNull();

    // 클릭으로 열기
    fireEvent.click(helpBtn);
    const popover = screen.getByTestId("cctv-help-popover");
    expect(popover).toBeInTheDocument();
    expect(within(popover).getByText("이 화면은 한국 굴뚝이 아닙니다.")).toBeInTheDocument();
    expect(popover).toHaveTextContent(/IJmuiden/);
    expect(popover).toHaveTextContent(/FrisseWind/);
    expect(popover).toHaveTextContent(/Tata Steel/);
    expect(within(popover).getByTestId("cctv-help-model")).toHaveTextContent("smoke-preview-v2");

    // Esc로 닫기
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("cctv-help-popover")).toBeNull();

    // 다시 열고 바깥 클릭으로 닫기
    fireEvent.click(helpBtn);
    expect(screen.getByTestId("cctv-help-popover")).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId("cctv-help-popover")).toBeNull();
  });

  it("송출 중인 카메라가 0대일 때 LIVE 배지를 표시하지 않고 헤더에 '송출 대기'를 표시한다", async () => {
    vi.spyOn(api, "fetchLiveCameras").mockResolvedValue([
      { id: "c1", name: "Cam A" },
      { id: "c2", name: "Cam B" },
    ]);
    vi.spyOn(api, "fetchLiveStatus").mockImplementation(async (cam) =>
      cam === "c1"
        ? { camera: "c1", paused: false, broadcasting: false, active: false, area: 0.5 }
        : { camera: "c2", paused: true },
    );
    vi.spyOn(api, "fetchLiveEvents").mockResolvedValue([]);
    vi.spyOn(api, "fetchLiveSeries").mockResolvedValue([]);

    render(<LiveMonitor />);

    const summary = await screen.findByTestId("cctv-live-summary");
    expect(summary).toHaveTextContent("송출 대기");
    expect(summary).not.toHaveTextContent("LIVE");
    expect(screen.queryByTestId("live-badge-c1")).toBeNull();
    expect(screen.queryByTestId("live-badge-c2")).toBeNull();
  });

  it("화면에 보이는 카메라(IntersectionObserver)만 시청 신호를 30초 주기로 보내고, 이탈·탭 숨김 시 중단한다", async () => {
    vi.useFakeTimers();
    const io = installMockIntersectionObserver();
    const signalSpy = vi.spyOn(api, "sendViewerSignal").mockResolvedValue(undefined);
    const statusSpy = vi.spyOn(api, "fetchLiveStatus");

    const { unmount } = render(<LiveMonitor />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(signalSpy).not.toHaveBeenCalled();

    act(() => {
      io.trigger("preview-cam-1", true);
      io.trigger("preview-cam-2", true);
      io.trigger("preview-cam-3", false);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(signalSpy).toHaveBeenCalledTimes(2);
    expect(signalSpy.mock.calls.map((c) => c[1])).toEqual(["preview-cam-1", "preview-cam-2"]);
    expect(signalSpy.mock.calls[0][0]).toBe(signalSpy.mock.calls[1][0]);

    act(() => {
      io.trigger("preview-cam-2", false);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(signalSpy).toHaveBeenCalledTimes(3);
    expect(signalSpy.mock.calls[2][1]).toBe("preview-cam-1");

    const statusCountBeforeHide = statusSpy.mock.calls.length;
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(signalSpy).toHaveBeenCalledTimes(3);
    expect(statusSpy.mock.calls.length).toBe(statusCountBeforeHide);

    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(signalSpy).toHaveBeenCalledTimes(4);
    expect(signalSpy.mock.calls[3][1]).toBe("preview-cam-1");
    expect(statusSpy.mock.calls.length).toBeGreaterThan(statusCountBeforeHide);

    unmount();
  });

  it("같은 event_id는 5초 폴링에서 새 snapshot_url이 와도 첫 주소를 유지하고 onError 시에만 바꾼다", async () => {
    vi.useFakeTimers();
    let pollNum = 0;

    vi.spyOn(api, "fetchLiveCameras").mockResolvedValue([{ id: "c1", name: "Cam One" }]);
    vi.spyOn(api, "fetchLiveStatus").mockResolvedValue({
      camera: "c1",
      paused: false,
      broadcasting: true,
      active: true,
      area: 4.5,
      model_name: "m1",
    });
    vi.spyOn(api, "fetchLiveSeries").mockResolvedValue([]);
    vi.spyOn(api, "fetchLiveEvents").mockImplementation(async () => {
      pollNum += 1;
      const sig = pollNum === 1 ? "sig-first" : "sig-refreshed";
      return [
        {
          event_id: "evt-pin-1",
          state: "confirmed",
          start_at: "2026-12-08T05:00:00Z",
          confirmed_at: "2026-12-08T05:00:02Z",
          area_at_confirm: 3.3,
          snapshot_url: `https://cdn.example/evt-pin-1.jpg?sig=${sig}`,
        },
      ];
    });

    render(<LiveMonitor />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    const img = screen.getByRole("img", { name: /Cam One .* 스냅샷/ }) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("https://cdn.example/evt-pin-1.jpg?sig=sig-first");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_100);
    });
    expect(pollNum).toBeGreaterThanOrEqual(2);
    expect(img.getAttribute("src")).toBe("https://cdn.example/evt-pin-1.jpg?sig=sig-first");

    fireEvent.error(img);
    expect(img.getAttribute("src")).toBe("https://cdn.example/evt-pin-1.jpg?sig=sig-refreshed");
  });

  it("503 not_configured 응답이면 시연 준비 중 안내를 표시한다", async () => {
    vi.spyOn(api, "fetchLiveCameras").mockRejectedValueOnce(
      new ApiError(503, "not_configured", "smoke live not configured"),
    );

    render(<LiveMonitor />);
    expect(await screen.findByText("시연 준비 중")).toBeInTheDocument();
  });

  it("경보가 하나도 없으면 차분한 빈 상태 문구를 표시한다", async () => {
    vi.spyOn(api, "fetchLiveEvents").mockResolvedValue([]);

    render(<LiveMonitor />);
    expect(
      await screen.findByText("최근 연기 감지 기록이 없습니다 — 세 카메라 모두 분석 중입니다."),
    ).toBeInTheDocument();
  });
});
