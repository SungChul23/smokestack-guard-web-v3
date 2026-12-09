import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import type { IvsPlayerGlobal, IvsPlayerInstance } from "./ivsPlayer";
import LivePlayer from "./LivePlayer";

const loadIvsPlayerMock = vi.fn<() => Promise<IvsPlayerGlobal>>();

vi.mock("./ivsPlayerLoader", () => ({
  loadIvsPlayer: () => loadIvsPlayerMock(),
}));

function makeFakeIvs(supported = true) {
  const listeners = new Map<string, Set<(payload?: unknown) => void>>();
  const player: IvsPlayerInstance = {
    attachHTMLVideoElement: vi.fn(),
    load: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    setMuted: vi.fn(),
    addEventListener: vi.fn((event, cb) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(cb);
    }),
    removeEventListener: vi.fn((event, cb) => {
      listeners.get(event)?.delete(cb);
    }),
    delete: vi.fn(),
  };

  const ivs: IvsPlayerGlobal = {
    isPlayerSupported: supported,
    create: vi.fn(() => player),
    PlayerEventType: { ERROR: "PlayerError" },
    PlayerState: { ENDED: "Ended" },
  };

  const emit = (event: string, payload?: unknown) => {
    listeners.get(event)?.forEach((cb) => cb(payload));
  };

  return { ivs, player, emit };
}

describe("LivePlayer (Amazon IVS integration, always muted)", () => {
  beforeEach(() => {
    loadIvsPlayerMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("src가 있으면 attachHTMLVideoElement · setMuted(true) · load · play를 호출하고 음소거 버튼을 렌더링하지 않는다", async () => {
    const { ivs, player } = makeFakeIvs(true);
    loadIvsPlayerMock.mockResolvedValue(ivs);
    const onEnded = vi.fn();

    const { rerender } = render(
      <LivePlayer src="https://example.live/stream.m3u8?token=t1" onEnded={onEnded} />,
    );

    await waitFor(() => {
      expect(player.load).toHaveBeenCalledWith("https://example.live/stream.m3u8?token=t1");
    });
    expect(player.attachHTMLVideoElement).toHaveBeenCalledTimes(1);
    expect(player.setMuted).toHaveBeenCalledWith(true);
    expect(player.play).toHaveBeenCalledTimes(1);

    // 음소거/소리 켜기 버튼이 존재하지 않아야 한다
    expect(screen.queryByRole("button", { name: /소리|음소거/ })).toBeNull();

    rerender(<LivePlayer src="https://example.live/stream.m3u8?token=t2" onEnded={onEnded} />);
    await waitFor(() => {
      expect(player.load).toHaveBeenCalledWith("https://example.live/stream.m3u8?token=t2");
    });
  });

  it("paused가 true로 바뀌면 player.pause()를, false로 돌아오면 player.play()를 호출한다", async () => {
    const { ivs, player } = makeFakeIvs(true);
    loadIvsPlayerMock.mockResolvedValue(ivs);

    const { rerender } = render(
      <LivePlayer
        src="https://example.live/stream.m3u8?token=t1"
        onEnded={vi.fn()}
        paused={false}
        cameraName="Kooksfabriek 1"
      />,
    );

    await waitFor(() => {
      expect(player.play).toHaveBeenCalledTimes(1);
    });

    rerender(
      <LivePlayer
        src="https://example.live/stream.m3u8?token=t1"
        onEnded={vi.fn()}
        paused={true}
        cameraName="Kooksfabriek 1"
      />,
    );
    expect(player.pause).toHaveBeenCalledTimes(1);

    rerender(
      <LivePlayer
        src="https://example.live/stream.m3u8?token=t1"
        onEnded={vi.fn()}
        paused={false}
        cameraName="Kooksfabriek 1"
      />,
    );
    expect(player.play).toHaveBeenCalledTimes(2);
  });

  it("ERROR 또는 ENDED 이벤트가 오면 onEnded를 호출한다", async () => {
    const { ivs, player, emit } = makeFakeIvs(true);
    loadIvsPlayerMock.mockResolvedValue(ivs);
    const onEnded = vi.fn();

    render(<LivePlayer src="https://example.live/stream.m3u8?token=t1" onEnded={onEnded} />);

    await waitFor(() => {
      expect(player.play).toHaveBeenCalledTimes(1);
    });

    act(() => {
      emit(ivs.PlayerEventType.ERROR, { code: 500 });
    });
    expect(onEnded).toHaveBeenCalledTimes(1);

    act(() => {
      emit(ivs.PlayerState.ENDED);
    });
    expect(onEnded).toHaveBeenCalledTimes(2);
  });

  it("컴포넌트가 해제되면 player.delete()로 정리한다", async () => {
    const { ivs, player } = makeFakeIvs(true);
    loadIvsPlayerMock.mockResolvedValue(ivs);

    const { unmount } = render(
      <LivePlayer src="https://example.live/stream.m3u8?token=t1" onEnded={vi.fn()} />,
    );

    await waitFor(() => {
      expect(player.load).toHaveBeenCalledTimes(1);
    });

    unmount();
    expect(player.delete).toHaveBeenCalledTimes(1);
  });

  it("src가 비어 있으면(미리보기) 스크립트를 불러오지 않고 안내 화면을 보여 준다", () => {
    render(<LivePlayer src={null} onEnded={vi.fn()} />);
    expect(loadIvsPlayerMock).not.toHaveBeenCalled();
    expect(screen.getByText("미리보기: 실제 영상은 운영에서만 재생됩니다")).toBeInTheDocument();
  });

  it("브라우저 미지원이면 안내 문구를 표시한다", async () => {
    const { ivs } = makeFakeIvs(false);
    loadIvsPlayerMock.mockResolvedValue(ivs);

    render(<LivePlayer src="https://example.live/stream.m3u8?token=t1" onEnded={vi.fn()} />);

    expect(
      await screen.findByText("이 브라우저에서는 영상을 재생할 수 없습니다"),
    ).toBeInTheDocument();
  });
});
