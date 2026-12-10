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

  it("모바일(<=767px)에서는 하단 시트(data-compact=mobile)로 열리고 최근 대화·새 대화·닫기·대화목록·입력창·전송 버튼만 남긴다", async () => {
    installMedia({ [WIDE_QUERY]: false, [COMPACT_AGENT_QUERY]: true, [MOBILE_SHEET_QUERY]: true });
    act(() =>
      useChat.setState({
        messages: [
          { id: 1, who: "user", text: "지금 초과한 굴뚝 있어?" },
          { id: 2, who: "agent", text: "현재 초과 굴뚝은 2곳입니다.", live: true, restored: true },
        ],
      }),
    );
    const onClose = vi.fn();
    render(<AgentWindow onClose={onClose} mascotOn={false} onMascotChange={vi.fn()} />);

    const dialog = screen.getByRole("dialog", { name: "에이전트 대화" });
    expect(dialog.dataset.compact).toBe("mobile");
    expect(dialog.dataset.mode).toBe("compact");

    // 제거된 컨트롤은 DOM에 렌더링되지 않는다
    expect(screen.queryByRole("switch", { name: "화면 돌아다니기" })).toBeNull();
    expect(screen.queryByRole("button", { name: /창 이동 손잡이/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /전체 창으로 넓히기|사이드 창으로 줄이기/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "무엇을 물어볼 수 있나요" })).toBeNull();
    expect(dialog.querySelectorAll("[data-edge]")).toHaveLength(0);

    // 남길 요소(최근 대화·새 대화·닫기·대화목록·입력창·전송)는 그대로 동작한다
    expect(screen.getByRole("button", { name: "최근 대화" })).toBeInTheDocument();
    const newChatBtn = screen.getByRole("button", { name: "새 대화 시작" });
    expect(newChatBtn).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "창 내리기 (대화는 그대로 남아요)" })).toBeInTheDocument();
    expect(screen.getByRole("log")).toBeInTheDocument();
    expect(screen.getByLabelText("질문 입력")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "보내기" })).toBeInTheDocument();
    expect(screen.getByLabelText("질문 입력")).not.toHaveFocus();

    // 모바일에서 새 대화 버튼이 정상 동작한다
    await userEvent.click(newChatBtn);
    expect(useChat.getState().messages).toHaveLength(0);
    expect(screen.getByText(/이전 대화는 '최근 대화'에서 열 수 있어요/)).toBeInTheDocument();
  });

  it("태블릿(768px~1024px 또는 터치 1180px)에서는 오른쪽 패널(data-compact=tablet)로 고정되고 최근 대화·새 대화는 유지되며 끌기 이동은 막힌다", () => {
    installMedia({ [WIDE_QUERY]: true, [COMPACT_AGENT_QUERY]: true, [MOBILE_SHEET_QUERY]: false });
    window.localStorage.setItem(KEYS.rect, JSON.stringify({ x: 100, y: 60, w: 500, h: 600 }));
    render(<AgentWindow onClose={vi.fn()} mascotOn={false} onMascotChange={vi.fn()} />);

    const dialog = screen.getByRole("dialog", { name: "에이전트 대화" });
    expect(dialog.dataset.compact).toBe("tablet");
    expect(dialog.style.left).toBe("");
    expect(dialog.querySelectorAll("[data-edge]")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "최근 대화" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "새 대화 시작" })).toBeInTheDocument();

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

describe("애플 리퀴드 글래스 2단계 + 모바일·태블릿 타이포 안전장치", () => {
  it("tokens.css에 .glass-float(blur)와 .glass-surface(no blur), 폴백, 대각선 반사, 타이포 스케일이 모두 정의돼 있다", () => {
    const tokens = fs.readFileSync("src/theme/tokens.css", "utf8");
    const indexHtml = fs.readFileSync("index.html", "utf8");
    const agentCss = fs.readFileSync("src/agent/AgentWindow.module.css", "utf8");
    const dockCss = fs.readFileSync("src/agent/AgentDock.module.css", "utf8");
    const bentoCss = fs.readFileSync("src/dashboard/bento/BentoDashboard.module.css", "utf8");
    const noticesCss = fs.readFileSync("src/dashboard/NoticesPage.module.css", "utf8");
    const liveCss = fs.readFileSync("src/smokeLive/LiveMonitor.module.css", "utf8");

    // 2단계 글래스 RGBA 및 블러
    expect(tokens).toContain("rgba(255, 255, 255, 0.55)");
    expect(tokens).toContain("rgba(28, 28, 30, 0.55)");
    expect(tokens).toContain("rgba(255, 255, 255, 0.65)");
    expect(tokens).toContain("rgba(44, 44, 46, 0.6)");
    expect(tokens).toContain("blur(20px) saturate(180%)");
    expect(tokens).toContain("linear-gradient(135deg");
    expect(tokens).toContain(".glass-float");
    expect(tokens).toContain(".glass-surface");

    // .glass-surface에는 backdrop-filter가 없다
    const surfaceRule = tokens.slice(tokens.indexOf(".glass-surface {"), tokens.indexOf("}", tokens.indexOf(".glass-surface {")));
    expect(surfaceRule).not.toContain("backdrop-filter");

    // 폴백 & 접근성 & SVG 굴절 필터 금지
    expect(tokens).toContain("@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))");
    expect(tokens).toContain("@media (prefers-reduced-transparency: reduce)");
    expect(tokens).toContain("@media (prefers-reduced-motion: reduce)");
    expect(tokens + agentCss + dockCss + bentoCss + noticesCss + liveCss).not.toContain("feDisplacementMap");

    // 중첩 backdrop-filter 방지: 모달 backdrop 자체에 blur 없음
    const detailBackdrop = bentoCss.slice(bentoCss.indexOf(".detailBackdrop {"), bentoCss.indexOf("}", bentoCss.indexOf(".detailBackdrop {")));
    const noticesBackdrop = noticesCss.slice(noticesCss.indexOf(".backdrop {"), noticesCss.indexOf("}", noticesCss.indexOf(".backdrop {")));
    const lightboxBackdrop = liveCss.slice(liveCss.indexOf(".lightboxBackdrop {"), liveCss.indexOf("}", liveCss.indexOf(".lightboxBackdrop {")));
    expect(detailBackdrop).not.toContain("backdrop-filter");
    expect(noticesBackdrop).not.toContain("backdrop-filter");
    expect(lightboxBackdrop).not.toContain("backdrop-filter");

    // 뷰포트 메타 + text-size-adjust + 모바일/태블릿 타이포 토큰
    expect(indexHtml).toContain('name="viewport" content="width=device-width, initial-scale=1.0"');
    expect(tokens).toContain("-webkit-text-size-adjust: 100%");
    expect(tokens).toContain("--t-page-title: 20px");
    expect(tokens).toContain("--t-section-title: 16px");
    expect(tokens).toContain("--t-body: 14px");
    expect(tokens).toContain("--t-label: 12px");
    expect(tokens).toContain("--t-stat: 24px");
    expect(tokens).toContain("--t-input: 16px");
    expect(tokens).toContain("--t-page-title: 24px");
    expect(tokens).toContain("--t-section-title: 18px");
    expect(tokens).toContain("--t-body: 15px");
    expect(tokens).toContain("--t-stat: 28px");

    // 에이전트 창 모바일 하단 시트 + 터치 타깃
    expect(agentCss).toContain("height: 85dvh");
    expect(agentCss).toContain("min-width: 44px");
    expect(agentCss).toContain("min-height: 44px");
  });
});
