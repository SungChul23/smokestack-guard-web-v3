import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DataBasisTimestamp, {
  computePopoverPosition,
  computeRefreshRingProgress,
  formatRelativeElapsed,
} from "./DataBasisTimestamp";

describe("DataBasisTimestamp", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("상대 시간을 분·시간·일 단위로 계산한다", () => {
    const base = Date.UTC(2026, 11, 7, 7, 30); // KST 16:30
    expect(formatRelativeElapsed(null, base)).toBeNull();
    expect(formatRelativeElapsed(base, base + 20_000)).toBe("방금 전");
    expect(formatRelativeElapsed(base, base + 45 * 60_000)).toBe("45분 전");
    expect(formatRelativeElapsed(base, base + 60 * 60_000)).toBe("1시간 전");
    expect(formatRelativeElapsed(base, base + 114 * 60_000)).toBe("1시간 54분 전");
    expect(formatRelativeElapsed(base, base + 25 * 60 * 60_000)).toBe("1일 1시간 전");
    expect(formatRelativeElapsed(base, base - 5 * 60_000)).toBeNull();
  });

  it("다음 갱신까지 30분 주기 기준 링 진행률을 계산한다", () => {
    const next = Date.UTC(2026, 11, 7, 1, 17); // KST 10:17
    expect(computeRefreshRingProgress(next, next - 30 * 60_000)).toBeCloseTo(0.04, 2);
    expect(computeRefreshRingProgress(next, next - 15 * 60_000)).toBeCloseTo(0.5, 2);
    expect(computeRefreshRingProgress(next, next)).toBe(1);
  });

  it("팝오버 좌표가 좁은 화면과 가장자리에서도 잘리지 않게 보정한다", () => {
    const posRightEdge = computePopoverPosition(
      { top: 100, bottom: 126, left: 360, width: 26 },
      { width: 390, height: 844 },
      { width: 340, height: 210 },
    );
    expect(posRightEdge.left).toBeGreaterThanOrEqual(12);
    expect(posRightEdge.left + 340).toBeLessThanOrEqual(390 - 12);
    expect(posRightEdge.place).toBe("bottom");

    const posNearBottom = computePopoverPosition(
      { top: 760, bottom: 786, left: 100, width: 26 },
      { width: 390, height: 844 },
      { width: 340, height: 210 },
    );
    expect(posNearBottom.place).toBe("top");
    expect(posNearBottom.top).toBeGreaterThanOrEqual(12);
  });

  it("측정 기준 칩과 상대 시간을 표시하고 1분마다 자동 갱신한다", () => {
    vi.useFakeTimers();
    const measured = Date.UTC(2026, 11, 7, 7, 30); // 12-07 16:30 KST
    vi.setSystemTime(measured + 114 * 60_000); // 1시간 54분 뒤

    render(<DataBasisTimestamp measuredMs={measured} />);

    expect(screen.getByText("지금 위험·초과 사업장")).toBeTruthy();
    expect(screen.getByText("측정 기준")).toBeTruthy();
    expect(screen.getByText("12-07 16:30")).toBeTruthy();
    expect(screen.getByText("1시간 54분 전")).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText("1시간 55분 전")).toBeTruthy();
  });

  it("다음 갱신 링·수동 새로고침 버튼·새 데이터 반짝임을 표시하고 미리보기에선 링을 숨긴다", () => {
    vi.useFakeTimers();
    const measured = Date.UTC(2026, 11, 7, 1, 0); // KST 10:00
    const nextRefreshAt = Date.UTC(2026, 11, 7, 1, 17); // KST 10:17
    const onRefreshNow = vi.fn();

    // 미리보기(nextRefreshAt=null): 링 숨김, 수동 새로고침 버튼은 동작
    const { rerender } = render(
      <DataBasisTimestamp
        measuredMs={measured}
        nowMs={measured + 5 * 60_000}
        nextRefreshAt={null}
        onRefreshNow={onRefreshNow}
      />,
    );
    expect(screen.queryByTestId("next-refresh-ring")).toBeNull();
    const refreshBtn = screen.getByRole("button", { name: "지금 새로고침" });
    fireEvent.click(refreshBtn);
    expect(onRefreshNow).toHaveBeenCalledTimes(1);

    // 운영(nextRefreshAt 있음, refreshing=true): 링 + "다음 갱신 10:17" 표시, 버튼 비활성화
    rerender(
      <DataBasisTimestamp
        measuredMs={measured}
        nowMs={measured + 5 * 60_000}
        nextRefreshAt={nextRefreshAt}
        refreshing
        onRefreshNow={onRefreshNow}
      />,
    );
    const ring = screen.getByTestId("next-refresh-ring");
    expect(ring.getAttribute("title")).toBe("다음 갱신 10:17");
    const spinningBtn = screen.getByRole("button", { name: "새로고침 중" });
    expect((spinningBtn as HTMLButtonElement).disabled).toBe(true);
    expect(spinningBtn.getAttribute("data-spinning")).toBe("true");

    // 새 측정분 도착(lastChangedAt 변경): 칩 1초 반짝임 후 해제
    rerender(
      <DataBasisTimestamp
        measuredMs={measured + 30 * 60_000}
        nowMs={measured + 35 * 60_000}
        nextRefreshAt={nextRefreshAt + 30 * 60_000}
        refreshing={false}
        lastChangedAt={measured + 35 * 60_000}
        onRefreshNow={onRefreshNow}
      />,
    );
    expect(screen.getByTestId("data-basis-chip").getAttribute("data-flash")).toBe("true");
    act(() => {
      vi.advanceTimersByTime(1100);
    });
    expect(screen.getByTestId("data-basis-chip").getAttribute("data-flash")).toBeNull();
  });

  it("prominent 모드에서는 새로고침 버튼에 보이는 라벨(새로고침/갱신 중)을 함께 표시한다", () => {
    const measured = Date.UTC(2026, 11, 7, 1, 0);
    const onRefreshNow = vi.fn();
    const { rerender } = render(
      <DataBasisTimestamp
        measuredMs={measured}
        nowMs={measured + 5 * 60_000}
        prominent
        onRefreshNow={onRefreshNow}
      />,
    );
    const btn = screen.getByRole("button", { name: "지금 새로고침" });
    expect(btn.textContent).toContain("새로고침");
    fireEvent.click(btn);
    expect(onRefreshNow).toHaveBeenCalledTimes(1);

    rerender(
      <DataBasisTimestamp
        measuredMs={measured}
        nowMs={measured + 5 * 60_000}
        prominent
        refreshing
        onRefreshNow={onRefreshNow}
      />,
    );
    const busyBtn = screen.getByRole("button", { name: "새로고침 중" });
    expect(busyBtn.textContent).toContain("갱신 중");
  });

  it("도움말 버튼 클릭·재클릭·바깥 클릭·ESC 키로 팝오버를 열고 닫으며 정확한 문구를 표시한다", () => {
    const measured = Date.UTC(2026, 11, 7, 7, 30);
    render(<DataBasisTimestamp measuredMs={measured} nowMs={measured + 114 * 60_000} />);

    const btn = screen.getByRole("button", { name: "데이터 기준 시각 설명" });
    expect(btn.getAttribute("aria-expanded")).toBe("false");

    // 클릭으로 고정 열기
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    const dialog = screen.getByRole("dialog", { name: "왜 현재 시각이 아닌가요?" });
    expect(dialog.textContent).toContain("왜 현재 시각이 아닌가요?");
    expect(dialog.textContent).toContain(
      "이 시각은 지금 시각이 아니라, 굴뚝 측정 데이터가 마지막으로 반영된 시각입니다.",
    );
    expect(dialog.textContent).toContain(
      "측정값이 화면에 반영되기까지 시간이 걸려서, 화면의 값은 지금보다 최소 약 70분 이전 상태입니다. 실제 시차는 상황에 따라 이보다 더 길어질 수 있습니다.",
    );
    expect(dialog.textContent).toContain(
      '"위험·초과" 판정은 이 기준 시각의 데이터를 바탕으로 합니다.',
    );
    expect(dialog.textContent).not.toMatch(/API|수신|서버|최대 70분|70분 이내/);

    // 다시 클릭하면 닫힘
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("dialog")).toBeNull();

    // 다시 열어서 바깥 클릭으로 닫기
    fireEvent.click(btn);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();

    // 다시 열어서 ESC 키로 닫기
    fireEvent.click(btn);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(btn.getAttribute("aria-expanded")).toBe("false");
  });
});
