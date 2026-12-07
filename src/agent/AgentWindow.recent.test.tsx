import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installMedia } from "../test/media";
import { WIDE_QUERY } from "./useMediaQuery";

const listConversationsMock = vi.fn();

vi.mock("./chatStore", async () => {
  const actual = await vi.importActual<typeof import("./chatStore")>("./chatStore");
  return {
    ...actual,
    CARD_URL: "https://mock.agent.test",
    listConversations: (...args: unknown[]) => listConversationsMock(...args),
  };
});

import AgentWindow from "./AgentWindow";
import { useChat } from "./chatStore";

beforeEach(() => {
  installMedia({ [WIDE_QUERY]: true });
  listConversationsMock.mockReset();
});

afterEach(() => {
  act(() => useChat.setState({ messages: [], pending: false, conversationId: undefined }));
});

describe("에이전트 창 UX: 최근 대화 목록 상태", () => {
  it("불러오는 동안 스켈레톤 3줄을 보여 주고, 완료 후 상대 시각과 현재 대화를 강조한다", async () => {
    let resolveList!: (v: unknown) => void;
    listConversationsMock.mockImplementationOnce(
      () => new Promise((resolve) => { resolveList = resolve; }),
    );
    act(() => useChat.setState({ conversationId: "conv-now" }));
    render(<AgentWindow onClose={vi.fn()} mascotOn={false} onMascotChange={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "최근 대화" }));
    const drawer = screen.getByRole("dialog", { name: "최근 대화" });
    const skels = within(drawer).getByLabelText("최근 대화 불러오는 중");
    expect(skels.children).toHaveLength(3);

    const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000).toISOString();
    await act(async () => {
      resolveList({
        enabled: true,
        items: [
          { conversation_id: "conv-now", title: "광양 92번 굴뚝", started_at: twoHoursAgo, last_at: twoHoursAgo, turns: 2 },
          { conversation_id: "conv-old", title: "어제 NOx 순위", started_at: twoHoursAgo, last_at: twoHoursAgo, turns: 4 },
        ],
      });
    });

    await waitFor(() => expect(within(drawer).getByText("광양 92번 굴뚝")).toBeInTheDocument());
    const currentBtn = within(drawer).getByRole("button", { name: /광양 92번 굴뚝/ });
    expect(currentBtn).toHaveAttribute("aria-current", "true");
    expect(currentBtn).toBeDisabled();
    expect(within(drawer).getByText("2시간 전 · 4턴")).toBeInTheDocument();
  });

  it("저장된 대화가 없으면 '아직 남은 대화가 없어요' 안내를 보여 준다", async () => {
    listConversationsMock.mockResolvedValueOnce({ enabled: true, items: [] });
    render(<AgentWindow onClose={vi.fn()} mascotOn={false} onMascotChange={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "최근 대화" }));
    expect(await screen.findByText("아직 남은 대화가 없어요")).toBeInTheDocument();
  });

  it("목록 불러오기 실패 시 안내와 '다시 시도' 버튼을 띄우고 누르면 다시 조회한다", async () => {
    listConversationsMock
      .mockRejectedValueOnce(new Error("500"))
      .mockResolvedValueOnce({ enabled: true, items: [] });

    render(<AgentWindow onClose={vi.fn()} mascotOn={false} onMascotChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "최근 대화" }));

    expect(await screen.findByText("목록을 불러오지 못했어요.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("아직 남은 대화가 없어요")).toBeInTheDocument();
    expect(listConversationsMock).toHaveBeenCalledTimes(2);
  });
});
