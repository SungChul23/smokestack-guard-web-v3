// 기록 재생에는 로그인이 없다. 즐겨찾기는 이 브라우저에만 저장한다.
import { useEffect } from "react";
import { useSelection } from "../state/selection";

export const FAVORITES_KEY = "airang.favorites.v1";

export function readFavorites(): string[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(FAVORITES_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 200) : [];
  } catch {
    return [];
  }
}

export function useLocalFavorites(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    useSelection.getState().setFavorites(readFavorites());
    return useSelection.subscribe((s, prev) => {
      if (s.favorites === prev.favorites) return;
      try {
        window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(s.favorites));
      } catch {
        /* 저장하지 못해도 이 화면에서는 그대로 쓴다 */
      }
    });
  }, [enabled]);
}
