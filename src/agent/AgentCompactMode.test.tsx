import fs from "node:fs";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installMedia } from "../test/media";
import AgentDock from "./AgentDock";
import AgentWindow from "./AgentWindow";
import { useChat } from "./chatStore";
import { KEYS } from "./prefs";
import { COMPACT_AGENT_QUERY, MOBILE_SHEET_QUERY, WIDE_QUERY } from "./useMediaQuery";

afterEach(() => {
  vi.restoreAllMocks();
  act(() => useChat.setState({ messages: [], pending: false, conversationId: undefined }));
  window.localStorage.clear();
});

describe("모바일·태블릿·터치 AI 에이전트 단순화", () => {
  it("COMPACT_AGENT_QUERY가 맞으면 Mascot을 아예 마운트하지 않고 rAF도 돌리지 않는다", () => {
    const rafSpy = vi.spyOn(window, "requestAnimationFrame");
    installMedia({ [WIDE_QUERY]: true, [COMPACT_AGENT_QUERY]: true });
    window.localStorage.setItem(KEYS.mascot, "on");

    const { container } = render(<AgentDock />);
    expect(container.querySelector('button[class*="mascot"]')).toBeNull();
    expect(container.querySelector('button[class*="launcher"]')).not.toBeNull();
    expect(rafSpy).not.toHaveBeenCalled();
  });

  it("모바일(<=767px)에서는 하단 시트(data-compact=mobile)로 열리고 닫기·대화목록·입력창·전송 버튼만 남긴다", () => {
    installMedia({ [WIDE_QUERY]: false, [COMPACT_AGENT_QUERY]: true, [MOBILE_SHEET_QUERY]: true });
    const onClose = vi.fn();
    render(<AgentWindow onClose={onClose} mascotOn={false} onMascotChange={vi.fn()} />);

    const dialog = screen.getByRole("dialog", { name: "에이전트 대화" });
    expect(dialog.dataset.compact).toBe("mobile");
    expect(dialog.dataset.mode).toBe("compact");

    // 제거된 컨트롤은 DOM에 렌더링되지 않는다
    expect(screen.queryByRole("switch", { name: "화면 돌아다니기" })).toBeNull();
    expect(screen.queryByRole("button", { name: /창 이동 손잡이/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /전체 창으로 넓히기|사이드 창으로 줄이기/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "최근 대화" })).toBeNull();
    expect(screen.queryByRole("button", { name: "새 대화 시작" })).toBeNull();
    expect(screen.queryByRole("button", { name: "무엇을 물어볼 수 있나요" })).toBeNull();
    expect(dialog.querySelectorAll("[data-edge]")).toHaveLength(0);

    // 남길 요소는 그대로 동작한다
    expect(screen.getByRole("button", { name: "창 내리기 (대화는 그대로 남아요)" })).toBeInTheDocument();
    expect(screen.getByRole("log")).toBeInTheDocument();
    expect(screen.getByLabelText("질문 입력")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "보내기" })).toBeInTheDocument();
    expect(screen.getByLabelText("질문 입력")).not.toHaveFocus();
  });

  it("태블릿(768px~1024px 또는 터치 1180px)에서는 오른쪽 패널(data-compact=tablet)로 고정되고 끌기 이동이 막힌다", () => {
    installMedia({ [WIDE_QUERY]: true, [COMPACT_AGENT_QUERY]: true, [MOBILE_SHEET_QUERY]: false });
    window.localStorage.setItem(KEYS.rect, JSON.stringify({ x: 100, y: 60, w: 500, h: 600 }));
    render(<AgentWindow onClose={vi.fn()} mascotOn={false} onMascotChange={vi.fn()} />);

    const dialog = screen.getByRole("dialog", { name: "에이전트 대화" });
    expect(dialog.dataset.compact).toBe("tablet");
    expect(dialog.style.left).toBe("");
    expect(dialog.querySelectorAll("[data-edge]")).toHaveLength(0);

    const header = dialog.firstElementChild as HTMLElement;
    fireEvent.pointerDown(header, { button: 0, clientX: 700, clientY: 30, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 400, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 400, clientY: 200, pointerId: 1 });
    expect(dialog.style.left).toBe("");
  });

  it("화면 크기가 바뀌어 컴팩트 ↔ 데스크톱을 오가도 대화 내용과 작성 중 입력이 그대로 유지된다", async () => {
    const media = installMedia({ [WIDE_QUERY]: true, [COMPACT_AGENT_QUERY]: true, [MOBILE_SHEET_QUERY]: true });
    act(() =>
      useChat.setState({
        messages: [
          { id: 1, who: "user", text: "지금 초과한 굴뚝 있어?" },
          { id: 2, who: "agent", text: "현재 초과 굴뚝은 2곳입니다.", live: true, restored: true },
        ],
      }),
    );

    render(<AgentDock externalOpen onExternalOpenChange={vi.fn()} />);

    const dialog = screen.getByRole("dialog", { name: "에이전트 대화" });
    expect(dialog.dataset.compact).toBe("mobile");
    const input = screen.getByLabelText("질문 입력") as HTMLTextAreaElement;
    await userEvent.type(input, "후속 질문 작성 중");

    // 모바일 → 태블릿 전환
    act(() => media.set(MOBILE_SHEET_QUERY, false));
    expect(dialog.dataset.compact).toBe("tablet");
    expect(within(dialog).getByText("현재 초과 굴뚝은 2곳입니다.")).toBeInTheDocument();
    expect((screen.getByLabelText("질문 입력") as HTMLTextAreaElement).value).toBe("후속 질문 작성 중");

    // 태블릿 → 데스크톱 전환
    act(() => media.set(COMPACT_AGENT_QUERY, false));
    expect(dialog.dataset.compact).toBeUndefined();
    expect(screen.getByRole("switch", { name: "화면 돌아다니기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "전체 창으로 넓히기" })).toBeInTheDocument();
    expect(dialog.querySelectorAll("[data-edge]")).toHaveLength(8);
    expect(within(dialog).getByText("현재 초과 굴뚝은 2곳입니다.")).toBeInTheDocument();
    expect((screen.getByLabelText("질문 입력") as HTMLTextAreaElement).value).toBe("후속 질문 작성 중");
  });

  it("가상 키보드가 올라오면 visualViewport 높이에 맞춰 입력창이 가려지지 않게 높이를 조정한다", () => {
    installMedia({ [WIDE_QUERY]: false, [COMPACT_AGENT_QUERY]: true, [MOBILE_SHEET_QUERY]: true });
    const listeners = new Map<string, () => void>();
    const fakeVV = {
      height: 844,
      offsetTop: 0,
      addEventListener: vi.fn((name: string, fn: () => void) => listeners.set(name, fn)),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
    Object.defineProperty(window, "visualViewport", { configurable: true, value: fakeVV });

    render(<AgentWindow onClose={vi.fn()} mascotOn={false} onMascotChange={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "에이전트 대화" });
    expect(dialog.style.height).toBe("");

    // 가상 키보드 등장(높이 460px로 축소)
    fakeVV.height = 460;
    act(() => {
      listeners.get("resize")?.();
    });
    expect(dialog.style.height).toBe("460px");
    expect(dialog.style.top).toBe("0px");

    // 가상 키보드 닫힘
    fakeVV.height = 844;
    act(() => {
      listeners.get("resize")?.();
    });
    expect(dialog.style.height).toBe("");
  });
});

describe("애플 리퀴드 글래스 CSS 안전장치", () => {
  it("tokens.css에 라이트·다크 리퀴드 글래스 토큰과 폴백(@supports not, prefers-reduced-transparency)이 있고 SVG 굴절 필터는 없다", () => {
    const tokens = fs.readFileSync("src/theme/tokens.css", "utf8");
    const agentCss = fs.readFileSync("src/agent/AgentWindow.module.css", "utf8");
    const dockCss = fs.readFileSync("src/agent/AgentDock.module.css", "utf8");

    expect(tokens).toContain("rgba(255, 255, 255, 0.55)");
    expect(tokens).toContain("rgba(28, 28, 30, 0.55)");
    expect(tokens).toContain("blur(20px) saturate(180%)");
    expect(tokens).toContain("@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))");
    expect(tokens).toContain("@media (prefers-reduced-transparency: reduce)");
    expect(tokens).toContain("@media (prefers-reduced-motion: reduce)");
    expect(tokens + agentCss + dockCss).not.toContain("feDisplacementMap");
    expect(agentCss).toContain("height: 85dvh");
    expect(agentCss).toContain("min-width: 44px");
    expect(agentCss).toContain("min-height: 44px");
  });
});
