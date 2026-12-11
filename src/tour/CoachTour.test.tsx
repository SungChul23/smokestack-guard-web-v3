import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { REDUCED_QUERY } from "../agent/useMediaQuery";
import { installMedia } from "../test/media";
import CoachTour from "./CoachTour";
import FirstVisitBanner, { MOKI_GREETING_TITLE } from "./FirstVisitBanner";
import { TOUR_STEPS, type TourNavKey, type TourStep } from "./steps";
import { hasSeenTourPrompt, markTourPromptSeen, TOUR_PROMPT_SEEN_KEY } from "./tourLogic";

const MINI_STEPS: readonly TourStep[] = [
  {
    id: "welcome",
    title: TOUR_STEPS[0].title,
    description: TOUR_STEPS[0].description,
    capabilities: ["기능 A", "기능 B"],
    placement: "center",
  },
  {
    id: "step-missing",
    nav: "overview",
    selectors: ['[data-tour="does-not-exist"]'],
    title: "존재하지 않는 대상",
    description: "화면에서 숨겨진 요소입니다.",
    capabilities: ["건너뛰어야 함"],
  },
  {
    id: "step-overview-box",
    nav: "overview",
    selectors: ['[data-tour="box-overview"]'],
    title: "관제 카드",
    description: "관제 화면의 핵심 카드입니다.",
    capabilities: ["요약 보기"],
  },
  {
    id: "step-map-box",
    nav: "map",
    selectors: ['[data-tour="box-map"]'],
    extraSelectors: ['[data-tour="nav-map"]'],
    autoOpen: "profile",
    title: "지도 화면",
    description: "지도로 자동 이동해 보여줍니다.",
    capabilities: ["지역 탐색"],
  },
  {
    id: "step-finish",
    nav: "overview",
    title: "이제 시작해 보세요!",
    description: "안내가 끝났습니다.",
    capabilities: ["시작하기"],
    placement: "center",
    isFinal: true,
  },
];

function TourHarness({ initialNav = "alerts" as TourNavKey }: { initialNav?: TourNavKey }) {
  const [nav, setNav] = useState<TourNavKey>(initialNav);
  const [open, setOpen] = useState(false);
  const [returnNav, setReturnNav] = useState<TourNavKey>(initialNav);
  const [showBanner, setShowBanner] = useState(() => !hasSeenTourPrompt());

  const start = () => {
    setReturnNav(nav);
    markTourPromptSeen();
    setShowBanner(false);
    setOpen(true);
  };

  const close = () => {
    setOpen(false);
    setNav(returnNav);
  };

  const dismiss = () => {
    markTourPromptSeen();
    setShowBanner(false);
  };

  const [activeTourStepId, setActiveTourStepId] = useState<string>("none");

  return (
    <div>
      <div data-testid="active-nav">{nav}</div>
      <div data-testid="active-tour-step">{activeTourStepId}</div>
      <button type="button" data-tour="nav-map" onClick={() => setNav("map")}>
        지도
      </button>
      <button type="button" onClick={start}>
        튜토리얼 보기
      </button>
      {nav === "overview" && <div data-tour="box-overview">관제 박스</div>}
      {nav === "map" && <div data-tour="box-map">지도 박스</div>}
      <FirstVisitBanner visible={showBanner && !open} onStart={start} onDismiss={dismiss} />
      <CoachTour
        open={open}
        steps={MINI_STEPS}
        currentNav={nav}
        onNavigate={setNav}
        onStepChange={(s) => setActiveTourStepId(s?.id ?? "none")}
        onClose={close}
      />
    </div>
  );
}

describe("CoachTour & FirstVisitBanner", () => {
  beforeEach(() => {
    window.localStorage.removeItem(TOUR_PROMPT_SEEN_KEY);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("첫 방문 모키 인사는 한 번만 표시되고 '다음에'를 누르면 localStorage에 저장되어 다시 뜨지 않는다", async () => {
    const { unmount } = render(<TourHarness />);
    expect(screen.getByRole("dialog", { name: "모키의 첫 방문 인사" })).toBeInTheDocument();
    expect(screen.getByText(MOKI_GREETING_TITLE)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "다음에" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "모키의 첫 방문 인사" })).not.toBeInTheDocument();
    });
    expect(window.localStorage.getItem(TOUR_PROMPT_SEEN_KEY)).toBe("1");

    unmount();
    render(<TourHarness />);
    expect(screen.queryByRole("dialog", { name: "모키의 첫 방문 인사" })).not.toBeInTheDocument();
  });

  it("첫 방문 모키 인사는 Esc 키로도 닫힌다", async () => {
    render(<TourHarness />);
    expect(screen.getByRole("dialog", { name: "모키의 첫 방문 인사" })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "모키의 첫 방문 인사" })).not.toBeInTheDocument();
    });
    expect(window.localStorage.getItem(TOUR_PROMPT_SEEN_KEY)).toBe("1");
  });

  it("prefers-reduced-motion: reduce 환경에서도 모키 인사 카드와 버튼이 정상 표시·동작한다", async () => {
    installMedia({ [REDUCED_QUERY]: true });
    render(<TourHarness />);

    expect(screen.getByRole("dialog", { name: "모키의 첫 방문 인사" })).toBeInTheDocument();
    expect(screen.getByText(MOKI_GREETING_TITLE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "둘러보기 시작" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다음에" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "다음에" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "모키의 첫 방문 인사" })).not.toBeInTheDocument();
    });
  });

  it("둘러보기 시작 · 다음 · 이전 · 없는 대상 자동 건너뛰기 · 탭 자동 전환 · 완료 시 원래 탭 복원을 수행한다", async () => {
    render(<TourHarness initialNav="alerts" />);

    fireEvent.click(screen.getByRole("button", { name: "둘러보기 시작" }));
    expect(screen.getByRole("heading", { name: "모키가 안내해 드릴게요" })).toBeInTheDocument();
    expect(screen.getByAltText("마스코트 모키")).toHaveAttribute("src", "/mascot.png");
    expect(screen.getByRole("button", { name: "이전" })).toBeDisabled();

    // 다음 클릭 → step-missing은 DOM에 없으므로 건너뛰고 바로 관제 카드(overview 탭)로 전환
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    act(() => {
      vi.advanceTimersByTime(600);
    });
    vi.useRealTimers();

    expect(screen.getByTestId("active-nav")).toHaveTextContent("overview");
    expect(screen.getByRole("heading", { name: "관제 카드" })).toBeInTheDocument();

    // 키보드 → 로 지도 단계로 이동(탭 자동 전환 + 주/보조 다중 스포트라이트 + onStepChange 호출)
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByTestId("active-nav")).toHaveTextContent("map");
    expect(screen.getByRole("heading", { name: "지도 화면" })).toBeInTheDocument();
    expect(screen.getByTestId("active-tour-step")).toHaveTextContent("step-map-box");
    expect(document.querySelectorAll('[data-tour-spotlight="primary"]').length).toBe(1);
    expect(document.querySelectorAll('[data-tour-spotlight="extra"]').length).toBe(1);

    // 키보드 ← 로 관제 카드 단계로 되돌아가기
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByRole("heading", { name: "관제 카드" })).toBeInTheDocument();

    // 다시 앞으로 2번 이동 → 마지막 완료 단계
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByRole("heading", { name: "이제 시작해 보세요!" })).toBeInTheDocument();

    // 완료 클릭 → 튜토리얼 닫히고 시작 전 탭(alerts)으로 복원
    fireEvent.click(screen.getByRole("button", { name: "완료" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("active-nav")).toHaveTextContent("alerts");
    expect(screen.getByTestId("active-tour-step")).toHaveTextContent("none");
  });

  it("Esc 또는 닫기 클릭으로 즉시 종료하고 원래 탭으로 돌아간다", async () => {
    window.localStorage.setItem(TOUR_PROMPT_SEEN_KEY, "1");
    render(<TourHarness initialNav="trends" />);
    fireEvent.click(screen.getByRole("button", { name: "튜토리얼 보기" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("active-nav")).toHaveTextContent("trends");

    // 다시 열고 닫기 버튼 클릭
    fireEvent.click(screen.getByRole("button", { name: "튜토리얼 보기" }));
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("active-nav")).toHaveTextContent("trends");
  });
});
