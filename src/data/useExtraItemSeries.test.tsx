import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api";
import type { ExtraItemSeries } from "./items";
import {
  clearExtraSeriesCache,
  useExtraItemSeries,
  type ExtraSeriesFetcher,
} from "./useExtraItemSeries";

const TSP_SERIES: ExtraItemSeries = {
  item: "tsp",
  times: [1000, 2000, 3000],
  values: ["4.0", "5.5", "6.2"],
  limit: "20",
};

const HCL_SERIES: ExtraItemSeries = {
  item: "hcl",
  times: [1000, 2000, 3000],
  values: ["1.2", "1.4", "1.8"],
  limit: "10",
};

beforeEach(() => clearExtraSeriesCache());

describe("useExtraItemSeries: 추가 물질 지연 요청과 캐시", () => {
  it("추가 물질이 선택되지 않으면(null) 요청하지 않고 idle 상태를 유지한다", () => {
    const fetcher = vi.fn<ExtraSeriesFetcher>().mockResolvedValue(TSP_SERIES);
    const { result } = renderHook(() => useExtraItemSeries(fetcher, "PV-01:2", null, 3000));
    expect(result.current.status).toBe("idle");
    expect(result.current.data).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("같은 (stackKey, item, latest)는 한 번만 요청하고 캐시로 재사용한다", async () => {
    const fetcher = vi.fn<ExtraSeriesFetcher>().mockImplementation(async (_k, item) =>
      item === "tsp" ? TSP_SERIES : HCL_SERIES,
    );
    const { result, rerender } = renderHook(
      ({ item }: { item: "tsp" | "hcl" | null }) => useExtraItemSeries(fetcher, "PV-01:2", item, 3000),
      { initialProps: { item: "tsp" as "tsp" | "hcl" | null } },
    );

    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.data).toBe(TSP_SERIES);

    rerender({ item: "hcl" });
    await waitFor(() => expect(result.current.data).toBe(HCL_SERIES));

    // 다시 tsp로 돌아오면 네트워크 요청 없이 즉시 캐시 사용
    rerender({ item: "tsp" });
    expect(result.current.status).toBe("ready");
    expect(result.current.data).toBe(TSP_SERIES);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("최신 시각(latest)이 바뀌면 30분 갱신에 맞춰 새로 요청한다", async () => {
    const fetcher = vi.fn<ExtraSeriesFetcher>().mockResolvedValue(TSP_SERIES);
    const { rerender } = renderHook(
      ({ latest }) => useExtraItemSeries(fetcher, "PV-01:2", "tsp", latest),
      { initialProps: { latest: 3000 } },
    );
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));

    rerender({ latest: 4800 });
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  });

  it("404(no_data) 응답은 오류가 아니라 empty 상태로 조용히 처리한다", async () => {
    const fetcher = vi.fn<ExtraSeriesFetcher>().mockRejectedValue(new ApiError(404, "no_data", "no data"));
    const { result } = renderHook(() => useExtraItemSeries(fetcher, "PV-01:2", "hf", 3000));
    await waitFor(() => expect(result.current.status).toBe("empty"));
    expect(result.current.data).toBeNull();
  });

  it("400·5xx·네트워크 실패는 error 상태가 되고 retry로 다시 받을 수 있다", async () => {
    const fetcher = vi
      .fn<ExtraSeriesFetcher>()
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce(TSP_SERIES);
    const { result } = renderHook(() => useExtraItemSeries(fetcher, "PV-01:2", "tsp", 3000));
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.data).toBeNull();

    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.data).toBe(TSP_SERIES);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
