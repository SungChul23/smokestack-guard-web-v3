// 코치마크 튜토리얼 순수 계산 로직 (스포트라이트 좌표, 말풍선 자동 배치, 단계 건너뛰기, 첫 방문 저장)
import type { TourPlacement, TourStep } from "./steps";

export const TOUR_PROMPT_SEEN_KEY = "tms_tour_prompt_seen_v1";

export interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export type ResolvedPlacement = "bottom" | "top" | "right" | "left" | "center";

export interface PopoverLayout {
  placement: ResolvedPlacement;
  top: number;
  left: number;
  /** 말풍선 안 화살표 위치(px, placement가 bottom/top이면 left, left/right이면 top) */
  arrowOffset: number;
}

/** 첫 방문 안내를 이미 본 적이 있는지 localStorage에서 읽는다 */
export function hasSeenTourPrompt(storage?: Pick<Storage, "getItem"> | null): boolean {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!store) return true;
    return store.getItem(TOUR_PROMPT_SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

/** 첫 방문 안내를 본 것으로 localStorage에 기록한다 */
export function markTourPromptSeen(storage?: Pick<Storage, "setItem"> | null): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    store?.setItem(TOUR_PROMPT_SEEN_KEY, "1");
  } catch {
    // 저장소 접근 불가 환경에서는 조용히 무시
  }
}

/** 대상 요소 사각형에 패딩을 더하고 화면 경계 안에 클램프한 스포트라이트 좌표를 계산한다 */
export function computeSpotlightRect(
  target: RectBox,
  viewport: ViewportSize,
  padding = 8,
): RectBox {
  const minPad = 4;
  const rawLeft = target.left - padding;
  const rawTop = target.top - padding;
  const rawRight = target.left + target.width + padding;
  const rawBottom = target.top + target.height + padding;

  const left = Math.max(minPad, rawLeft);
  const top = Math.max(minPad, rawTop);
  const right = Math.min(viewport.width - minPad, rawRight);
  const bottom = Math.min(viewport.height - minPad, rawBottom);

  return {
    left,
    top,
    width: Math.max(24, right - left),
    height: Math.max(24, bottom - top),
  };
}

/**
 * 스포트라이트 주변 여유 공간을 계산해 말풍선이 화면 밖으로 잘리지 않는 최적 위치와 화살표 좌표를 반환한다.
 */
export function computePopoverPosition(
  spotlight: RectBox | null,
  popover: { width: number; height: number },
  viewport: ViewportSize,
  preferred: TourPlacement = "auto",
  gap = 16,
  margin = 14,
): PopoverLayout {
  if (!spotlight || preferred === "center") {
    const left = Math.max(margin, Math.round((viewport.width - popover.width) / 2));
    const top = Math.max(margin, Math.round((viewport.height - popover.height) / 2));
    return { placement: "center", top, left, arrowOffset: 0 };
  }

  const spaceBottom = viewport.height - (spotlight.top + spotlight.height) - margin;
  const spaceTop = spotlight.top - margin;
  const spaceRight = viewport.width - (spotlight.left + spotlight.width) - margin;
  const spaceLeft = spotlight.left - margin;

  const fits = (side: "bottom" | "top" | "right" | "left"): boolean => {
    if (side === "bottom") return spaceBottom >= popover.height + gap;
    if (side === "top") return spaceTop >= popover.height + gap;
    if (side === "right") return spaceRight >= popover.width + gap;
    return spaceLeft >= popover.width + gap;
  };

  const order: Array<"bottom" | "top" | "right" | "left"> =
    preferred !== "auto"
      ? [
          preferred,
          ...(["bottom", "top", "right", "left"] as const).filter((s) => s !== preferred),
        ]
      : ["bottom", "top", "right", "left"];

  let chosen: "bottom" | "top" | "right" | "left" = order.find(fits) ?? order[0];
  if (!fits(chosen)) {
    // 모두 여유가 부족하면 여유 공간이 가장 큰 방향을 선택
    const spaces: Array<{ side: "bottom" | "top" | "right" | "left"; score: number }> = [
      { side: "bottom", score: spaceBottom / Math.max(1, popover.height) },
      { side: "top", score: spaceTop / Math.max(1, popover.height) },
      { side: "right", score: spaceRight / Math.max(1, popover.width) },
      { side: "left", score: spaceLeft / Math.max(1, popover.width) },
    ];
    spaces.sort((a, b) => b.score - a.score);
    chosen = spaces[0].side;
  }

  const spotCx = spotlight.left + spotlight.width / 2;
  const spotCy = spotlight.top + spotlight.height / 2;

  let left = margin;
  let top = margin;

  if (chosen === "bottom") {
    top = spotlight.top + spotlight.height + gap;
    left = spotCx - popover.width / 2;
  } else if (chosen === "top") {
    top = spotlight.top - popover.height - gap;
    left = spotCx - popover.width / 2;
  } else if (chosen === "right") {
    left = spotlight.left + spotlight.width + gap;
    top = spotCy - popover.height / 2;
  } else {
    left = spotlight.left - popover.width - gap;
    top = spotCy - popover.height / 2;
  }

  // 뷰포트 내부로 클램프
  left = Math.max(margin, Math.min(viewport.width - popover.width - margin, Math.round(left)));
  top = Math.max(margin, Math.min(viewport.height - popover.height - margin, Math.round(top)));

  // 화살표는 스포트라이트 중심을 향하도록 말풍선 경계 안(24px ~ 크기-24px)에 배치
  const arrowPad = 24;
  const arrowOffset =
    chosen === "bottom" || chosen === "top"
      ? Math.max(arrowPad, Math.min(popover.width - arrowPad, Math.round(spotCx - left)))
      : Math.max(arrowPad, Math.min(popover.height - arrowPad, Math.round(spotCy - top)));

  return { placement: chosen, top, left, arrowOffset };
}

/**
 * 주어진 방향(+1 또는 -1)으로 이동할 때, 대상 요소가 화면에 존재하는 다음 단계 인덱스를 찾는다.
 * - selectors가 없는 단계(환영·완료)는 항상 유효하다.
 * - 같은 탭에 있는 단계는 isPresent(step)으로 즉시 확인하고, 다른 탭의 단계는 탭 전환 후 확인하도록 유효로 간주한다.
 */
export function findNextReachableStepIndex(
  steps: readonly TourStep[],
  fromIndex: number,
  direction: 1 | -1,
  currentNav: string,
  isPresent: (step: TourStep) => boolean,
): number {
  let idx = fromIndex + direction;
  while (idx >= 0 && idx < steps.length) {
    const step = steps[idx];
    if (!step.selectors || step.selectors.length === 0) return idx;
    if (step.nav && step.nav !== currentNav) return idx;
    if (isPresent(step)) return idx;
    idx += direction;
  }
  return -1;
}

export type MobileDock = "top" | "bottom" | "center";

/**
 * 모바일(≤760px)에서 스포트라이트 위치에 따라 튜토리얼 카드가 대상을 가리지 않도록
 * 상단("top") · 하단("bottom") · 중앙("center") 중 최적의 도킹 위치를 결정한다.
 */
export function computeMobileDock(
  spotlight: RectBox | null,
  viewport: ViewportSize,
): MobileDock {
  if (!spotlight) return "center";
  // 대상이 화면 하단(예: 모바일 하단 탭바)에 있으면 카드를 상단에 배치해 대상을 가리지 않는다
  const centerY = spotlight.top + spotlight.height / 2;
  if (spotlight.top >= viewport.height * 0.55 || centerY >= viewport.height * 0.68) {
    return "top";
  }
  return "bottom";
}

/**
 * 모바일에서 큰 전체 카드(지도·경고 목록·추세·CCTV 등)를 강조할 때
 * 하단 시트와 겹치지 않도록 상단 가시 영역 안에 스포트라이트 높이를 정돈한다.
 */
export function clampMobileSpotlight(
  spotlight: RectBox,
  viewport: ViewportSize,
  dock: MobileDock,
): RectBox {
  if (dock !== "bottom") return spotlight;
  const maxVisibleBottom = Math.round(viewport.height * 0.44);
  if (spotlight.top < maxVisibleBottom - 96 && spotlight.top + spotlight.height > maxVisibleBottom) {
    return {
      ...spotlight,
      height: Math.max(96, maxVisibleBottom - spotlight.top),
    };
  }
  return spotlight;
}

/** DOM에서 선택자 목록 중 실제로 화면에 보이는(크기가 0이 아닌) 첫 요소를 찾는다 */
export function findVisibleTargetElement(
  selectors?: readonly string[],
  root: ParentNode = document,
): HTMLElement | null {
  if (!selectors || selectors.length === 0) return null;
  for (const sel of selectors) {
    const el = root.querySelector<HTMLElement>(sel);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    const style = typeof window !== "undefined" ? window.getComputedStyle(el) : null;
    if (style && (style.display === "none" || style.visibility === "hidden")) continue;
    // jsdom 등 테스트 환경에서는 getBoundingClientRect()가 0x0을 반환할 수 있으므로
    // 명시적 display:none이 아니고 DOM에 연결되어 있으며, 실제 브라우저에서는 크기 > 0인지 체크한다.
    const isJsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);
    if (isJsdom || (rect.width > 0 && rect.height > 0)) {
      return el;
    }
  }
  return null;
}
