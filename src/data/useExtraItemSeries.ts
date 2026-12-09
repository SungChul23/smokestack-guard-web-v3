// 추가 물질 1종의 시계열(/api/series?stack=<key>&items=<item>) 지연 요청·캐시 훅.
// - 사용자가 추가 물질 칩을 눌렀을 때만 요청한다.
// - (stackKey, item, latest)로 캐시해 같은 칩을 다시 누르면 즉시 표시하고, 30분 최신 시각이 바뀌면 새로 받는다.
// - 404(no_data)는 자료 없음(empty)으로, 그 밖의 오류(400·5xx·네트워크)는 error + 다시 시도로 처리한다.
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../api";
import type { ExtraItem, ExtraItemSeries } from "./items";

export type ExtraSeriesFetcher = (stackKey: string, item: ExtraItem) => Promise<ExtraItemSeries | null>;
export type ExtraSeriesStatus = "idle" | "loading" | "ready" | "empty" | "error";

export interface ExtraSeriesState {
  status: ExtraSeriesStatus;
  data: ExtraItemSeries | null;
  retry: () => void;
}

const MAX_KEPT = 40;
/** null은 404(no_data) 또는 빈 시계열로 확인된 경우 */
const kept = new Map<string, ExtraItemSeries | null>();

/** 시험용 캐시 초기화 */
export function clearExtraSeriesCache() {
  kept.clear();
}

function remember(id: string, value: ExtraItemSeries | null) {
  kept.delete(id);
  kept.set(id, value);
  while (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value as string);
}

export function useExtraItemSeries(
  fetcher: ExtraSeriesFetcher | null,
  stackKey: string | null,
  item: ExtraItem | null,
  latest: number | undefined,
): ExtraSeriesState {
  const id = stackKey && item && latest !== undefined ? `${stackKey}|${item}@${latest}` : null;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    id: string;
    attempt: number;
    status: "ready" | "empty" | "error";
    data: ExtraItemSeries | null;
  } | null>(null);

  const retry = useCallback(() => {
    if (id) kept.delete(id);
    setAttempt((n) => n + 1);
  }, [id]);

  useEffect(() => {
    if (!fetcher || !stackKey || !item || !id) return;
    if (kept.has(id)) return;
    let alive = true;
    fetcher(stackKey, item)
      .then((data) => {
        const normalized = data && data.times.length > 0 ? data : null;
        remember(id, normalized);
        if (!alive) return;
        setResult({
          id,
          attempt,
          status: normalized ? "ready" : "empty",
          data: normalized,
        });
      })
      .catch((err) => {
        if (!alive) return;
        if (err instanceof ApiError && err.status === 404) {
          remember(id, null);
          setResult({ id, attempt, status: "empty", data: null });
          return;
        }
        setResult({ id, attempt, status: "error", data: null });
      });
    return () => {
      alive = false;
    };
  }, [fetcher, stackKey, item, id, attempt]);

  if (!id || !fetcher) {
    return { status: "idle", data: null, retry };
  }

  if (kept.has(id)) {
    const cached = kept.get(id) ?? null;
    return { status: cached ? "ready" : "empty", data: cached, retry };
  }

  if (result && result.id === id && result.attempt === attempt) {
    return { status: result.status, data: result.data, retry };
  }

  return { status: "loading", data: null, retry };
}
