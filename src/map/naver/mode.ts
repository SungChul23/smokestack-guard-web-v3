// 지도 종류 선택과 이 브라우저에만 저장하는 값. 저장소를 못 써도 동작한다(저장 실패는 무시).
// 12-08: 처음 기본값은 네이버 일반 지도(지명·공장 위치가 보이게). 네이버를 못 쓰면 MapPanel이 기본 지도로 바꾼다.
export type MapMode = "control" | "normal" | "satellite";
export const MODE_KEY = "tms-map-mode";
export const MAP_MODES: ReadonlyArray<{ key: MapMode; label: string; aria: string; title: string }> = [
  { key: "control", label: "기본", aria: "기본 지도", title: "기본 벡터 관제" },
  { key: "normal", label: "일반", aria: "일반 지도", title: "네이버 일반 지도" },
  { key: "satellite", label: "위성", aria: "위성 지도", title: "네이버 위성 지도" },
];

export const DEFAULT_MAP_MODE: MapMode = "normal";

export function readMapMode(): MapMode {
  try {
    const v = window.localStorage.getItem(MODE_KEY);
    return v === "control" || v === "normal" || v === "satellite" ? v : DEFAULT_MAP_MODE;
  } catch {
    return DEFAULT_MAP_MODE;
  }
}

export function writeMapMode(mode: MapMode): void {
  try {
    window.localStorage.setItem(MODE_KEY, mode); // 기본 지도도 적어 둔다(기본값이 네이버라서)
  } catch {
    /* 저장소를 못 써도 동작한다 */
  }
}
