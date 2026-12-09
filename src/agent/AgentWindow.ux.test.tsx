import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installMedia } from "../test/media";
import AgentWindow, { PLACEHOLDERS } from "./AgentWindow";
import Mascot from "./Mascot";
import { useChat } from "./chatStore";
import { WIDE_QUERY } from "./useMediaQuery";

function open(props: Partial<React.ComponentProps<typeof AgentWindow>> = {}) {
  return render(
    <AgentWindow onClose={vi.fn()} mascotOn={false} onMascotChange={vi.fn()} {...props} />,
  );
}

beforeEach(() => {
  installMedia({ [WIDE_QUERY]: true });
});

afterEach(() => {
  vi.useRealTimers();
  act(() => useChat.setState({ messages: [], pending: false, conversationId: undefined }));
});

describe("에이전트 창 UX: 입력 중 표시와 시간별 안내 문구", () => {
  it("pending 동안 점 3개 표시와 0초→10초→30초 문구가 바뀌고 마스코트도 생각 상태를 보인다", () => {
    vi.useFakeTimers();
    act(() => useChat.setState({ pending: true }));
    const { container } = open();

    expect(screen.getByText("답을 찾고 있어요")).toBeInTheDocument();
    expect(container.querySelector('[data-thinking="1"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: "보내기" })).toBeDisabled();

    act(() => { vi.advanceTimersByTime(10_000); });
    expect(screen.getByText("자료를 조회하고 있어요")).toBeInTheDocument();

    act(() => { vi.advanceTimersByTime(20_000); });
    expect(screen.getByText("조금 더 걸리고 있어요")).toBeInTheDocument();

    act(() => useChat.setState({ pending: false }));
    expect(screen.queryByText("조금 더 걸리고 있어요")).toBeNull();
    expect(container.querySelector('[data-thinking="1"]')).toBeNull();
    expect(screen.getByRole("button", { name: "보내기" })).not.toBeDisabled();
  });

  it("돌아다니는 마스코트도 pending 상태에 따라 data-thinking을 켜고 끈다", () => {
    act(() => useChat.setState({ pending: true }));
    render(<Mascot visible onOpen={vi.fn()} />);
    const btn = screen.getByRole("button", { name: "에이전트 열기" });
    expect(btn.dataset.thinking).toBe("1");

    act(() => useChat.setState({ pending: false }));
    expect(btn.dataset.thinking).toBeUndefined();
  });
});

describe("에이전트 창 UX: 헤더 버튼과 새 대화 토스트", () => {
  it("최근 대화·새 대화 버튼은 짧은 글자를 함께 표시하고 기존 aria-label을 유지한다", () => {
    open();
    const recentBtn = screen.getByRole("button", { name: "최근 대화" });
    const newBtn = screen.getByRole("button", { name: "새 대화 시작" });
    expect(recentBtn).toHaveTextContent("최근 대화");
    expect(newBtn).toHaveTextContent("새 대화");
    expect(newBtn).toBeDisabled();
  });

  it("새 대화를 누르면 2초간 토스트를 띄운 뒤 사라진다", () => {
    vi.useFakeTimers();
    act(() => useChat.setState({ messages: [{ id: 1, who: "user", text: "안녕" }], conversationId: "c1" }));
    open();

    fireEvent.click(screen.getByRole("button", { name: "새 대화 시작" }));
    expect(screen.getByText("새 대화를 시작했어요 · 이전 대화는 '최근 대화'에서 열 수 있어요")).toBeInTheDocument();

    act(() => { vi.advanceTimersByTime(2100); });
    expect(screen.queryByText("새 대화를 시작했어요 · 이전 대화는 '최근 대화'에서 열 수 있어요")).toBeNull();
  });
});

describe("에이전트 창 UX: 위로 올려 읽는 중 새 답변 알약", () => {
  function fakeLog(el: HTMLElement, top: number) {
    let st = top;
    Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => 2000 });
    Object.defineProperty(el, "clientHeight", { configurable: true, get: () => 400 });
    Object.defineProperty(el, "scrollTop", { configurable: true, get: () => st, set: (v: number) => { st = v; } });
    el.scrollTo = vi.fn((arg: ScrollToOptions | number) => {
      st = typeof arg === "number" ? arg : (arg.top ?? st);
    }) as typeof el.scrollTo;
  }

  it("위로 올려 읽는 중 새 에이전트 답이 오면 강제로 내리지 않고 '새 답변 ↓' 알약을 띄운다", () => {
    act(() =>
      useChat.setState({
        messages: [
          { id: 1, who: "user", text: "질문 1", restored: true },
          { id: 2, who: "agent", text: "답변 1", live: true, restored: true },
        ],
      }),
    );
    open();
    const log = screen.getByRole("log");
    fakeLog(log, 120);
    fireEvent.scroll(log);

    act(() =>
      useChat.setState((s) => ({
        messages: [...s.messages, { id: 3, who: "agent", text: "새 답변 본문", live: true }],
      })),
    );

    expect(log.scrollTop).toBe(120);
    const pill = screen.getByRole("button", { name: "새 답변 ↓" });
    expect(pill).toBeInTheDocument();

    fireEvent.click(pill);
    expect(screen.queryByRole("button", { name: "새 답변 ↓" })).toBeNull();
  });
});

describe("에이전트 창 UX: 입력창과 답변 복사", () => {
  it("모바일 폭(640px 이하)에서는 창을 열 때 입력칸에 자동 포커스를 주지 않는다", () => {
    installMedia({ [WIDE_QUERY]: false });
    open();
    expect(screen.getByLabelText("질문 입력")).not.toHaveFocus();
  });

  it("450자를 넘기면 글자 수 카운터가 표시된다", () => {
    open();
    const input = screen.getByLabelText("질문 입력");
    fireEvent.change(input, { target: { value: "가".repeat(450) } });
    expect(screen.queryByText("450/500")).toBeNull();

    fireEvent.change(input, { target: { value: "가".repeat(455) } });
    expect(screen.getByText("455/500")).toBeInTheDocument();
  });

  it("에이전트 답변의 복사 버튼은 본문 텍스트만 복사하고 1.5초간 '복사됨'으로 바뀐다", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    open();
    act(() =>
      useChat.setState({
        messages: [{ id: 10, who: "agent", text: "질소산화물 기준은 50ppm입니다.", live: true }],
      }),
    );

    const dialog = screen.getByRole("dialog", { name: "에이전트 대화" });
    const copyBtn = within(dialog).getByRole("button", { name: "답변 복사" });
    await act(async () => {
      fireEvent.click(copyBtn);
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledWith("질소산화물 기준은 50ppm입니다.");
    expect(within(dialog).getByRole("button", { name: "복사됨" })).toBeInTheDocument();

    act(() => { vi.advanceTimersByTime(1600); });
    expect(within(dialog).getByRole("button", { name: "답변 복사" })).toBeInTheDocument();
  });

  it("입력창 예시 문구(PLACEHOLDERS)에 실제 업체명 '포스코'가 포함되지 않고 가상 사업장을 사용한다", () => {
    expect(PLACEHOLDERS.some((p) => p.includes("포스코"))).toBe(false);
    expect(PLACEHOLDERS[0]).toContain("가나에너지");
  });

  it("닫기 대신 최소화 버튼으로 대화 유지 안내를 표시하고, 입력칸은 길어지면 최대 높이에서 스크롤된다", () => {
    open();
    const minBtn = screen.getByRole("button", { name: "창 내리기 (대화는 그대로 남아요)" });
    expect(minBtn).toHaveAttribute("title", "창 내리기 (대화는 그대로 남아요)");

    const input = screen.getByLabelText("질문 입력") as HTMLTextAreaElement;
    expect(input.rows).toBe(2);
    Object.defineProperty(input, "scrollHeight", { configurable: true, value: 360 });
    fireEvent.change(input, { target: { value: "긴 질문\n".repeat(12) } });
    expect(input.style.height).toBe("240px");
    expect(input.style.overflowY).toBe("auto");
  });
});
