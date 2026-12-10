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

describe("LiveMonitor (monitor wall layout, no mute, upgraded lightbox, unified log)", () => {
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

  it("메인 1대 + 작은 2대 + 가로 전체 5분 그래프 + 오른쪽 연기 감지 기록을 그리고 음소거 버튼은 없다", async () => {
    render(<LiveMonitor />);

    const mainSlot = await screen.findByTestId("main-camera-slot");
    const tile1 = within(mainSlot).getByTestId("camera-tile-preview-cam-1");
    expect(tile1).toHaveAttribute("data-variant", "main");

    // 1번(broadcasting: true)에만 LIVE 배지 + 지연 표시 + 호박색 연기 감지 상태
    const liveBadge1 = await within(tile1).findByTestId("live-badge-preview-cam-1");
    expect(tile1).toHaveAttribute("data-alarm", "true");
    expect(liveBadge1).toHaveTextContent("LIVE");
    expect(liveBadge1).toHaveTextContent(/지연 \d/);
    expect(within(tile1).getByText("연기 감지", { selector: "[role='status']" })).toBeInTheDocument();

    // 5분 그래프는 카메라 줄 아래 가로 전체에 놓인다
    const chart = screen.getByTestId("live-area-chart");
    expect(chart).toBeInTheDocument();
    expect(chart).toHaveTextContent("Kooksfabriek 1");

    // 음소거 버튼이 없어야 한다
    expect(screen.queryByRole("button", { name: /소리|음소거/ })).toBeNull();

    // 헤더 오른쪽 요약: "3대 중 1대 송출 중"
    expect(screen.getByTestId("cctv-live-summary")).toHaveTextContent("LIVE");
    expect(screen.getByTestId("cctv-live-summary")).toHaveTextContent("3대 중 1대 송출 중");

    // 작은 2대에는 LIVE 배지가 없다
    const secondaryGrid = screen.getByTestId("secondary-cameras-grid");
    const tile2 = within(secondaryGrid).getByTestId("camera-tile-preview-cam-2");
    const tile3 = within(secondaryGrid).getByTestId("camera-tile-preview-cam-3");
    expect(tile2).toHaveAttribute("data-variant", "secondary");
    expect(tile3).toHaveAttribute("data-variant", "secondary");
    expect(within(tile2).queryByTestId("live-badge-preview-cam-2")).toBeNull();
    expect(within(tile3).queryByTestId("live-badge-preview-cam-3")).toBeNull();
    expect(await within(tile2).findAllByText("송출 준비 중")).toHaveLength(2);
    expect(await within(tile3).findByText(/제공자 방송 대기 중 · 마지막/)).toBeInTheDocument();

    // 오른쪽 "연기 감지 기록": 회색 건수 표시 + 진행 중 최상단 + 사진 없는 항목은 썸네일 칸 숨김
    const alertList = screen.getByTestId("unified-alert-list");
    const items = await within(alertList).findAllByRole("listitem");
    expect(items.length).toBeGreaterThanOrEqual(4);
    expect(screen.getByTestId("log-event-count")).toHaveTextContent(`${items.length}건`);
    expect(items[0]).toHaveAttribute("data-ongoing", "true");
    expect(within(alertList).queryByText("사진 없음")).toBeNull();

    const itemsWithThumb = items.filter(
      (item) => within(item).queryByRole("button", { name: /경보 사진 크게 보기/ }) !== null,
    );
    const itemsWithoutThumb = items.filter(
      (item) => within(item).queryByRole("button", { name: /경보 사진 크게 보기/ }) === null,
    );
    expect(itemsWithThumb.length).toBeGreaterThan(0);
    expect(itemsWithoutThumb.length).toBeGreaterThan(0);

    // 카메라 전체 화면 아이콘 클릭 → 모달 열림 → ✕ 아이콘 닫기
    const expandBtn = within(tile2).getByRole("button", { name: "Kooksfabriek 2 전체 화면" });
    fireEvent.click(expandBtn);
    const expandDialog = screen.getByRole("dialog", { name: "Kooksfabriek 2 전체 화면" });
    expect(expandDialog).toBeInTheDocument();
    expect(within(expandDialog).queryByText("닫기")).toBeNull();
    fireEvent.click(within(expandDialog).getByRole("button", { name: "전체 화면 닫기" }));
    expect(screen.queryByRole("dialog", { name: "Kooksfabriek 2 전체 화면" })).toBeNull();
  });

  it("라이트박스: 사진 있는 기록만 ←/→ 넘기기 · 처음/끝 비활성 · '이 카메라 보기' 전환 · Esc/바깥 클릭/✕ 닫기 및 포커스 복귀", async () => {
    render(<LiveMonitor />);

    const alertList = await screen.findByTestId("unified-alert-list");
    const thumbBtns = await within(alertList).findAllByRole("button", {
      name: /경보 사진 크게 보기/,
    });
    expect(thumbBtns.length).toBeGreaterThanOrEqual(2);

    // 썸네일 클릭은 메인 카메라를 바꾸지 않고 라이트박스만 연다
    const secondThumb = thumbBtns[1];
    fireEvent.click(secondThumb);
    expect(
      within(screen.getByTestId("main-camera-slot")).getByTestId("camera-tile-preview-cam-1"),
    ).toBeInTheDocument();

    const dialog = screen.getByRole("dialog", { name: "경보 사진 크게 보기" });
    expect(dialog).toBeInTheDocument();
    // 글자 "닫기" 버튼은 없고 아이콘 버튼(title="닫기 (Esc)")만 있다
    expect(within(dialog).queryByText("닫기")).toBeNull();
    expect(within(dialog).getByRole("button", { name: "사진 닫기" })).toHaveAttribute(
      "title",
      "닫기 (Esc)",
    );

    const counter = within(dialog).getByTestId("lightbox-counter");
    const total = thumbBtns.length;
    expect(counter).toHaveTextContent(`2 / ${total}`);

    // ← 키로 1번 사진 이동 → 처음이므로 이전 버튼 비활성
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(counter).toHaveTextContent(`1 / ${total}`);
    expect(within(dialog).getByRole("button", { name: "이전 사진" })).toBeDisabled();

    // → 키로 마지막 사진까지 이동 → 끝이므로 다음 버튼 비활성
    for (let i = 1; i < total; i++) {
      fireEvent.keyDown(window, { key: "ArrowRight" });
    }
    expect(counter).toHaveTextContent(`${total} / ${total}`);
    expect(within(dialog).getByRole("button", { name: "다음 사진" })).toBeDisabled();

    // Esc로 닫히고 원래 썸네일 버튼으로 포커스가 돌아온다
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "경보 사진 크게 보기" })).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(secondThumb);
    });

    // 바깥 어두운 영역 클릭으로 닫기
    fireEvent.click(thumbBtns[0]);
    expect(screen.getByRole("dialog", { name: "경보 사진 크게 보기" })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("snapshot-lightbox-backdrop"));
    expect(screen.queryByRole("dialog", { name: "경보 사진 크게 보기" })).toBeNull();

    // 다른 카메라 사진에서 "이 카메라 보기" 클릭 → 그 카메라가 메인이 되고 라이트박스 닫힘
    const cam3Thumb = within(alertList).getAllByRole("button", {
      name: /Hoogovens 6&7 .* 경보 사진 크게 보기/,
    })[0];
    fireEvent.click(cam3Thumb);
    const dlg3 = screen.getByRole("dialog", { name: "경보 사진 크게 보기" });
    fireEvent.click(within(dlg3).getByRole("button", { name: "이 카메라 보기" }));
    expect(screen.queryByRole("dialog", { name: "경보 사진 크게 보기" })).toBeNull();
    expect(
      within(screen.getByTestId("main-camera-slot")).getByTestId("camera-tile-preview-cam-3"),
    ).toBeInTheDocument();
  });

  it("라이트박스 사진 로드 실패 시 안내와 '다시 불러오기' 버튼을 표시한다", async () => {
    render(<LiveMonitor />);

    const alertList = await screen.findByTestId("unified-alert-list");
    const firstThumb = (
      await within(alertList).findAllByRole("button", { name: /경보 사진 크게 보기/ })
    )[0];
    fireEvent.click(firstThumb);

    const dialog = screen.getByRole("dialog", { name: "경보 사진 크게 보기" });
    const img = within(dialog).getByRole("img");
    fireEvent.error(img);

    expect(await within(dialog).findByText("사진을 불러오지 못했습니다")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "다시 불러오기" })).toBeInTheDocument();
  });

  it("작은 화면 또는 로그 줄을 클릭하면 메인 카메라와 자리를 바꾸고, 새 메인 카메라만 /series를 조회한다", async () => {
    const seriesSpy = vi.spyOn(api, "fetchLiveSeries");

    render(<LiveMonitor />);

    await waitFor(() => {
      expect(seriesSpy).toHaveBeenCalledWith("preview-cam-1", 5);
    });
    expect(seriesSpy).not.toHaveBeenCalledWith("preview-cam-2", 5);
    expect(seriesSpy).not.toHaveBeenCalledWith("preview-cam-3", 5);

    // 작은 화면(Kooksfabriek 2) 클릭 → 메인으로 교체
    const secondaryGrid = screen.getByTestId("secondary-cameras-grid");
    fireEvent.click(
      within(secondaryGrid).getByRole("button", { name: "Kooksfabriek 2 메인 화면으로 전환" }),
    );

    await waitFor(() => {
      expect(seriesSpy).toHaveBeenCalledWith("preview-cam-2", 5);
    });
    expect(
      within(screen.getByTestId("main-camera-slot")).getByTestId("camera-tile-preview-cam-2"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("secondary-cameras-grid")).getByTestId("camera-tile-preview-cam-1"),
    ).toBeInTheDocument();

    // 로그 줄 클릭 → 메인만 교체하고 라이트박스는 열리지 않는다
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
    expect(screen.queryByRole("dialog", { name: "경보 사진 크게 보기" })).toBeNull();
  });

  it("제목 옆 물음표(?) 팝오버가 FrisseWind·IJmuiden 안내와 모델명을 표시하고 Esc·바깥 클릭으로 닫힌다", async () => {
    render(<LiveMonitor />);
    await screen.findByTestId("main-camera-slot");

    const helpBtn = screen.getByRole("button", { name: "CCTV 실시간 연기 분석 안내" });
    expect(screen.queryByTestId("cctv-help-popover")).toBeNull();

    fireEvent.click(helpBtn);
    const popover = screen.getByTestId("cctv-help-popover");
    expect(popover).toBeInTheDocument();
    expect(within(popover).getByText("이 화면은 한국 굴뚝이 아닙니다.")).toBeInTheDocument();
    expect(popover).toHaveTextContent(/IJmuiden/);
    expect(popover).toHaveTextContent(/FrisseWind/);
    expect(popover).toHaveTextContent(/Tata Steel/);
    expect(within(popover).getByTestId("cctv-help-model")).toHaveTextContent("smoke-preview-v2");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("cctv-help-popover")).toBeNull();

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
      await screen.findByText("아직 감지된 연기가 없습니다 · 세 카메라 모두 분석 중"),
    ).toBeInTheDocument();
  });

  it("LIVE 타일(메인·작은 타일)에 viewers가 1 이상이면 눈 아이콘·숫자·aria-label을 표시하고, 0·없음·비LIVE에는 표시하지 않는다", async () => {
    vi.spyOn(api, "fetchLiveCameras").mockResolvedValue([
      { id: "c1", name: "Cam Main" },
      { id: "c2", name: "Cam Small Live" },
      { id: "c3", name: "Cam Small Zero" },
      { id: "c4", name: "Cam Paused" },
    ]);
    vi.spyOn(api, "fetchLiveStatus").mockImplementation(async (cam) => {
      if (cam === "c1") {
        return {
          camera: "c1",
          paused: false,
          broadcasting: true,
          lag_seconds: 3,
          area: 1.2,
          viewers: 3,
        };
      }
      if (cam === "c2") {
        return {
          camera: "c2",
          paused: false,
          broadcasting: true,
          lag_seconds: 2,
          area: 0.8,
          viewers: 2,
        };
      }
      if (cam === "c3") {
        return {
          camera: "c3",
          paused: false,
          broadcasting: true,
          area: 0.5,
          viewers: 0,
        };
      }
      return {
        camera: "c4",
        paused: true,
        broadcasting: false,
        viewers: 4,
      };
    });
    vi.spyOn(api, "fetchLiveEvents").mockResolvedValue([]);
    vi.spyOn(api, "fetchLiveSeries").mockResolvedValue([]);

    render(<LiveMonitor />);

    // 메인 LIVE 타일: 지연 + 눈 아이콘 + 3 + aria-label/title
    const badge1 = await screen.findByTestId("live-badge-c1");
    expect(badge1).toHaveTextContent("지연 3초");
    const viewers1 = within(badge1).getByTestId("live-viewers-c1");
    expect(viewers1).toHaveTextContent("3");
    expect(viewers1).toHaveAttribute("aria-label", "지금 이 카메라를 보는 화면 3개");
    expect(viewers1).toHaveAttribute("title", "지금 이 카메라를 보는 화면 3개");
    expect(viewers1.querySelector("svg")).not.toBeNull();

    // 작은 LIVE 타일: 지연 숨김, 눈 아이콘 + 2 표시
    const badge2 = await screen.findByTestId("live-badge-c2");
    expect(badge2).not.toHaveTextContent("지연");
    const viewers2 = within(badge2).getByTestId("live-viewers-c2");
    expect(viewers2).toHaveTextContent("2");
    expect(viewers2).toHaveAttribute("aria-label", "지금 이 카메라를 보는 화면 2개");
    expect(viewers2.querySelector("svg")).not.toBeNull();

    // LIVE지만 viewers: 0 → 표시하지 않음
    const badge3 = await screen.findByTestId("live-badge-c3");
    expect(within(badge3).queryByTestId("live-viewers-c3")).toBeNull();

    // LIVE가 아님(paused: true, viewers: 4) → 표시하지 않음
    expect(screen.queryByTestId("live-viewers-c4")).toBeNull();
  });

  it("상단 요약 합계: 3대 중 둘만 viewers 값이 있으면 그 둘의 합을 표시하고, 옛 서버(모두 없음)는 시청 수를 표시하지 않는다", async () => {
    vi.spyOn(api, "fetchLiveCameras").mockResolvedValue([
      { id: "c1", name: "Cam 1" },
      { id: "c2", name: "Cam 2" },
      { id: "c3", name: "Cam 3" },
    ]);
    vi.spyOn(api, "fetchLiveStatus").mockImplementation(async (cam) => {
      if (cam === "c1") {
        return { camera: "c1", paused: false, broadcasting: true, viewers: 3 };
      }
      if (cam === "c2") {
        return { camera: "c2", paused: false, broadcasting: false, viewers: 2 };
      }
      // 3번 카메라는 viewers 없음 (옛 서버 형태)
      return { camera: "c3", paused: true };
    });
    vi.spyOn(api, "fetchLiveEvents").mockResolvedValue([]);
    vi.spyOn(api, "fetchLiveSeries").mockResolvedValue([]);

    const { unmount } = render(<LiveMonitor />);

    const total = await screen.findByTestId("cctv-total-viewers");
    expect(total).toHaveTextContent("5");
    expect(total).toHaveAttribute("title", "카메라별 보는 화면 수의 합");
    expect(total.querySelector("svg")).not.toBeNull();

    unmount();

    // 옛 서버 응답: 세 카메라 모두 viewers 없음 → 타일·상단 요약 모두 시청 수 미표시
    vi.spyOn(api, "fetchLiveStatus").mockImplementation(async (cam) => ({
      camera: cam,
      paused: false,
      broadcasting: cam === "c1",
    }));

    render(<LiveMonitor />);

    const summary = await screen.findByTestId("cctv-live-summary");
    expect(summary).toHaveTextContent("3대 중 1대 송출 중");
    expect(screen.queryByTestId("cctv-total-viewers")).toBeNull();
    expect(screen.queryByTestId("live-viewers-c1")).toBeNull();
  });
});

