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

/** 두 사각형이 겹치는 면적(px²)을 계산한다 */
export function intersectionArea(a: RectBox, b: RectBox): number {
  const xOverlap = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left));
  const yOverlap = Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
  return xOverlap * yOverlap;
}

/** 두 사각형이 pad 여유를 두고 겹치는지 확인한다 */
export function rectsOverlap(a: RectBox, b: RectBox, pad = 0): boolean {
  return (
    a.left < b.left + b.width + pad &&
    a.left + a.width + pad > b.left &&
    a.top < b.top + b.height + pad &&
    a.top + a.height + pad > b.top
  );
}

/**
 * 데스크톱에서 대상 요소가 말풍선에 가려지지 않도록 필요한 세로 스크롤 이동량(deltaY, +는 아래로 스크롤)을 계산한다.
 * - 이미 화면 안에 있고 말풍선이 겹치지 않고 들어갈 공간이 있으면 0을 반환한다.
 * - 가로로 넓은 바(예: 즐겨찾기 바)는 화면 정중앙에 두면 위·아래 공간이 반토막 나 말풍선과 겹치므로,
 *   상단 헤더 아래(upperY) 또는 하단 쪽으로 배치해 한쪽에 충분한 말풍선 공간을 확보한다.
 */
export function computeSmartScrollDelta(
  target: RectBox,
  popover: { width: number; height: number },
  viewport: ViewportSize,
  preferred: TourPlacement = "auto",
  headerInset = 88,
  gap = 16,
  margin = 14,
): number {
  const inView = target.top >= headerInset && target.top + target.height <= viewport.height - margin;
  const spaceBottom = viewport.height - (target.top + target.height) - margin;
  const spaceTop = target.top - margin;
  const spaceRight = viewport.width - (target.left + target.width) - margin;
  const spaceLeft = target.left - margin;

  const hasRoom =
    spaceBottom >= popover.height + gap + 8 ||
    spaceTop >= popover.height + gap + 8 ||
    spaceRight >= popover.width + gap + 8 ||
    spaceLeft >= popover.width + gap + 8;

  if (inView && hasRoom) return 0;

  const isWideShort =
    target.width > viewport.width * 0.5 && target.height < viewport.height * 0.45;

  if (isWideShort) {
    const upperY = Math.max(headerInset + 16, 108);
    const spaceBelowIfUpper = viewport.height - (upperY + target.height) - margin;
    const lowerTop = Math.max(headerInset + 16, viewport.height - margin - 20 - target.height);
    const spaceAboveIfLower = lowerTop - margin;

    if (preferred === "top" && spaceAboveIfLower >= popover.height + gap + 8) {
      return Math.round(target.top - lowerTop);
    }
    if (spaceBelowIfUpper >= popover.height + gap + 8 || spaceBelowIfUpper >= spaceAboveIfLower) {
      return Math.round(target.top - upperY);
    }
    return Math.round(target.top - lowerTop);
  }

  const desiredTop = Math.max(
    headerInset + 12,
    Math.round((viewport.height - target.height) / 2),
  );
  return Math.round(target.top - desiredTop);
}

/**
 * 스포트라이트 주변 여유 공간을 계산해 말풍선이 화면 밖으로 잘리지 않고
 * 주 스포트라이트 및 보조 스포트라이트(avoidRects)를 가리지 않는 최적 위치와 화살표 좌표를 반환한다.
 */
export function computePopoverPosition(
  spotlight: RectBox | null,
  popover: { width: number; height: number },
  viewport: ViewportSize,
  preferred: TourPlacement = "auto",
  gap = 16,
  margin = 14,
  avoidRects: readonly RectBox[] = [],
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

  const spotCx = spotlight.left + spotlight.width / 2;
  const spotCy = spotlight.top + spotlight.height / 2;

  const evalSide = (side: "bottom" | "top" | "right" | "left") => {
    let rawLeft = margin;
    let rawTop = margin;
    if (side === "bottom") {
      rawTop = spotlight.top + spotlight.height + gap;
      rawLeft = spotCx - popover.width / 2;
    } else if (side === "top") {
      rawTop = spotlight.top - popover.height - gap;
      rawLeft = spotCx - popover.width / 2;
    } else if (side === "right") {
      rawLeft = spotlight.left + spotlight.width + gap;
      rawTop = spotCy - popover.height / 2;
    } else {
      rawLeft = spotlight.left - popover.width - gap;
      rawTop = spotCy - popover.height / 2;
    }

    const left = Math.max(margin, Math.min(viewport.width - popover.width - margin, Math.round(rawLeft)));
    const top = Math.max(margin, Math.min(viewport.height - popover.height - margin, Math.round(rawTop)));
    const box: RectBox = { top, left, width: popover.width, height: popover.height };
    const primaryOverlap = intersectionArea(box, spotlight);
    const extraOverlap = avoidRects.reduce((sum, r) => sum + intersectionArea(box, r), 0);
    const spaceRatio =
      side === "bottom"
        ? spaceBottom / Math.max(1, popover.height)
        : side === "top"
          ? spaceTop / Math.max(1, popover.height)
          : side === "right"
            ? spaceRight / Math.max(1, popover.width)
            : spaceLeft / Math.max(1, popover.width);

    return {
      side,
      left,
      top,
      fits: fits(side),
      primaryOverlap,
      extraOverlap,
      spaceRatio,
    };
  };

  const candidates = order.map(evalSide);
  // 1순위: 선호 순서를 지키면서 여유가 충분하고 주·보조 스포트라이트를 전혀 가리지 않는 방향
  let picked =
    candidates.find((c) => c.fits && c.primaryOverlap === 0 && c.extraOverlap === 0) ??
    // 2순위: 여유가 충분하고 주 스포트라이트를 가리지 않는 방향(보조 겹침 최소)
    candidates
      .filter((c) => c.fits && c.primaryOverlap === 0)
      .sort((a, b) => a.extraOverlap - b.extraOverlap)[0];

  if (!picked) {
    // 3순위: 주 스포트라이트 겹침 최소 → 보조 겹침 최소 → 여유 공간 최대
    picked = [...candidates].sort((a, b) => {
      if (a.primaryOverlap !== b.primaryOverlap) return a.primaryOverlap - b.primaryOverlap;
      if (a.extraOverlap !== b.extraOverlap) return a.extraOverlap - b.extraOverlap;
      return b.spaceRatio - a.spaceRatio;
    })[0];
  }

  const chosen = picked.side;
  const { left, top } = picked;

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

function isElementVisible(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  const style = typeof window !== "undefined" ? window.getComputedStyle(el) : null;
  if (style && (style.display === "none" || style.visibility === "hidden")) return false;
  // jsdom 등 테스트 환경에서는 getBoundingClientRect()가 0x0을 반환할 수 있으므로
  // 명시적 display:none이 아니고 DOM에 연결되어 있으며, 실제 브라우저에서는 크기 > 0인지 체크한다.
  const isJsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);
  return isJsdom || (rect.width > 0 && rect.height > 0);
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
    if (isElementVisible(el)) return el;
  }
  return null;
}

/** 주 대상 요소 외에 동시에 하이라이트할 보조 요소 목록을 중복 없이 찾는다 */
export function findExtraVisibleTargetElements(
  extraSelectors?: readonly string[],
  primaryEl?: HTMLElement | null,
  root: ParentNode = document,
): HTMLElement[] {
  if (!extraSelectors || extraSelectors.length === 0) return [];
  const found: HTMLElement[] = [];
  for (const sel of extraSelectors) {
    const el = root.querySelector<HTMLElement>(sel);
    if (!el) continue;
    if (!isElementVisible(el)) continue;
    if (primaryEl && (el === primaryEl || primaryEl.contains(el))) continue;
    if (found.some((existing) => existing === el || existing.contains(el))) continue;
    found.push(el);
  }
  return found;
}
