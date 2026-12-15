// 외부 라이브러리 없는 커스텀 코치마크 튜토리얼 오버레이
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TOUR_STEPS, type TourNavKey, type TourStep } from "./steps";
import {
  clampMobileSpotlight,
  computeMobileDock,
  computePopoverPosition,
  computeSmartScrollDelta,
  computeSpotlightRect,
  findExtraVisibleTargetElements,
  findNextReachableStepIndex,
  findVisibleTargetElement,
  type MobileDock,
  type PopoverLayout,
  type RectBox,
} from "./tourLogic";
import styles from "./CoachTour.module.css";

interface Props {
  open: boolean;
  steps?: readonly TourStep[];
  currentNav: TourNavKey;
  onNavigate: (nav: TourNavKey) => void;
  onStepChange?: (step: TourStep | null) => void;
  onClose: () => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  if (document.documentElement.dataset.effects === "off") return true;
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
}

function findVerticalScrollContainer(el: HTMLElement): HTMLElement | null {
  let cur = el.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const st = window.getComputedStyle(cur);
    if (/(auto|scroll|overlay)/.test(st.overflowY) && cur.scrollHeight > cur.clientHeight + 2) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

export default function CoachTour({
  open,
  steps = TOUR_STEPS,
  currentNav,
  onNavigate,
  onStepChange,
  onClose,
}: Props) {
  const maskId = useId();
  const [stepIndex, setStepIndex] = useState(0);
  const [spotlight, setSpotlight] = useState<RectBox | null>(null);
  const [extraSpotlights, setExtraSpotlights] = useState<RectBox[]>([]);
  const [mobileDock, setMobileDock] = useState<MobileDock>("center");
  const [layout, setLayout] = useState<PopoverLayout>({
    placement: "center",
    top: 80,
    left: 80,
    arrowOffset: 0,
  });
  const [positionedStepId, setPositionedStepId] = useState<string | null>(null);

  const popoverRef = useRef<HTMLDivElement>(null);
  const travelDirRef = useRef<1 | -1>(1);
  const lastScrolledStepRef = useRef<string | null>(null);
  const currentNavRef = useRef<TourNavKey>(currentNav);
  currentNavRef.current = currentNav;

  // 상위 콜백 레퍼런스가 렌더마다 바뀌어도 locate/onStepChange 효과가 불필요하게 재실행되지 않도록 ref로 유지
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;
  const onStepChangeRef = useRef(onStepChange);
  onStepChangeRef.current = onStepChange;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const step = steps[stepIndex] ?? steps[0];
  const total = steps.length;

  // 열릴 때 첫 단계로 초기화
  useEffect(() => {
    if (!open) return;
    setStepIndex(0);
    setSpotlight(null);
    setExtraSpotlights([]);
    setPositionedStepId(null);
    travelDirRef.current = 1;
    lastScrolledStepRef.current = null;
  }, [open]);

  // 현재 단계 변경을 상위 대시보드에 알려 필요 시 AI 창/프로필 메뉴 등을 펼치고 닫는다
  useEffect(() => {
    if (!open) {
      onStepChangeRef.current?.(null);
      return;
    }
    if (!step) return;
    if (step.nav && step.nav !== currentNav) return;
    onStepChangeRef.current?.(step);
  }, [open, step, currentNav]);

  useEffect(() => {
    return () => {
      onStepChangeRef.current?.(null);
    };
  }, []);

  const measureAndPosition = useCallback(
    (targetEl: HTMLElement | null) => {
      if (typeof window === "undefined") return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const vp = { width: vw, height: vh };
      const isMobile = vw <= 760;
      const pad = isMobile ? 6 : 8;

      const rawSpot = targetEl
        ? computeSpotlightRect(targetEl.getBoundingClientRect(), vp, pad)
        : null;
      const dock = computeMobileDock(rawSpot, vp);
      const spot = isMobile && rawSpot ? clampMobileSpotlight(rawSpot, vp, dock) : rawSpot;

      const extraEls =
        targetEl && step?.extraSelectors
          ? findExtraVisibleTargetElements(step.extraSelectors, targetEl)
          : [];
      const extraRects = extraEls.map((el) =>
        computeSpotlightRect(el.getBoundingClientRect(), vp, isMobile ? 4 : 6),
      );

      setMobileDock(dock);
      setSpotlight(spot);
      setExtraSpotlights(extraRects);

      const popRect = popoverRef.current?.getBoundingClientRect();
      const defaultW = step?.id === "cctv-view" && !isMobile ? 344 : spot ? 550 : 620;
      const popSize = {
        width: popRect && popRect.width > 0 ? popRect.width : defaultW,
        height: popRect && popRect.height > 0 ? popRect.height : 450,
      };
      setLayout(
        computePopoverPosition(
          spot,
          popSize,
          vp,
          step?.placement ?? "auto",
          16,
          14,
          extraRects,
        ),
      );
      setPositionedStepId(step?.id ?? null);
    },
    [step?.id, step?.placement, step?.extraSelectors],
  );

  // 탭 전환 + 대상 요소 찾기 + 자동 스크롤 + 없는 요소 자동 건너뛰기
  useEffect(() => {
    if (!open || !step) return;

    // 다른 탭에 있는 단계라면 이전 탭 스포트라이트를 먼저 비우고 탭 전환
    if (step.nav && step.nav !== currentNav) {
      setSpotlight(null);
      setExtraSpotlights([]);
      setPositionedStepId(null);
      onNavigateRef.current(step.nav);
      return;
    }

    // 중앙 카드 단계(대상 없음)
    if (!step.selectors || step.selectors.length === 0) {
      measureAndPosition(null);
      return;
    }

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 14; // AnimatePresence mode="wait"(~250ms) 및 펼침 패널 마운트 대기(~560ms)
    let timerId = 0;
    const settleTimers: number[] = [];

    const locate = () => {
      if (cancelled) return;
      const isMobile = typeof window !== "undefined" && window.innerWidth <= 760;

      // autoOpen 단계(AI 창·프로필 메뉴)는 데스크톱에서 펼쳐진 패널(첫 번째 선택자)이 마운트될 때까지 잠시 대기
      if (step.autoOpen && !isMobile && step.selectors && step.selectors.length > 1 && attempts < 12) {
        const primaryOpenedEl = findVisibleTargetElement([step.selectors[0]]);
        if (!primaryOpenedEl) {
          attempts += 1;
          timerId = window.setTimeout(locate, 40);
          return;
        }
      }

      const el = findVisibleTargetElement(step.selectors);
      if (el) {
        if (lastScrolledStepRef.current !== step.id) {
          lastScrolledStepRef.current = step.id;
          try {
            const r = el.getBoundingClientRect();
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const pos = window.getComputedStyle(el).position;

            if (pos !== "fixed") {
              if (isMobile) {
                // 모바일: 대상이 화면 상단 가시 영역에 오도록 가장 가까운 스크롤 컨테이너를 상단 정렬한다
                const needScroll = r.top < 10 || r.top > vh * 0.32;
                if (needScroll) {
                  el.scrollIntoView({
                    behavior: "auto",
                    block: "start",
                    inline: "nearest",
                  });
                }
              } else {
                const popRect = popoverRef.current?.getBoundingClientRect();
                const popSize = {
                  width: popRect && popRect.width > 0 ? popRect.width : 550,
                  height: popRect && popRect.height > 0 ? popRect.height : 460,
                };
                const deltaY = computeSmartScrollDelta(
                  { top: r.top, left: r.left, width: r.width, height: r.height },
                  popSize,
                  { width: vw, height: vh },
                  step.placement ?? "auto",
                );
                if (Math.abs(deltaY) > 4) {
                  const scroller = findVerticalScrollContainer(el);
                  const isJsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);
                  if (scroller) {
                    scroller.scrollTop += deltaY;
                  } else if (!isJsdom && typeof window.scrollBy === "function") {
                    window.scrollBy({ top: deltaY, behavior: "auto" });
                  }
                }
              }
            }
          } catch {
            // jsdom 등 scroll 미지원 환경 무시
          }
        }
        measureAndPosition(el);
        // 탭 전환·레이아웃 정착·자동 펼침 패널 애니메이션 직후 위치 보정
        const delays = prefersReducedMotion()
          ? step.autoOpen
            ? [0, 60]
            : [0]
          : step.autoOpen
            ? [80, 240, 420]
            : [120, 340];
        for (const ms of delays) {
          settleTimers.push(
            window.setTimeout(() => {
              if (!cancelled) {
                const latestEl = findVisibleTargetElement(step.selectors);
                if (latestEl) measureAndPosition(latestEl);
              }
            }, ms),
          );
        }
        return;
      }

      attempts += 1;
      if (attempts < maxAttempts) {
        timerId = window.setTimeout(locate, 40);
        return;
      }

      // 대상 요소를 끝내 찾지 못하면 자동으로 다음(또는 이전) 유효 단계로 건너뛴다
      const dir = travelDirRef.current;
      const fallbackIdx = findNextReachableStepIndex(
        steps,
        stepIndex,
        dir,
        currentNavRef.current,
        (candidate) => Boolean(findVisibleTargetElement(candidate.selectors)),
      );
      if (fallbackIdx >= 0) {
        setStepIndex(fallbackIdx);
      } else {
        onCloseRef.current();
      }
    };

    locate();
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      for (const id of settleTimers) window.clearTimeout(id);
    };
  }, [open, step, stepIndex, steps, currentNav, measureAndPosition]);

  // 말풍선 크기가 렌더링된 뒤 위치 정밀 보정
  useLayoutEffect(() => {
    if (!open || !step) return;
    if (step.nav && step.nav !== currentNav) return;
    if (step.autoOpen && typeof window !== "undefined" && window.innerWidth > 760 && step.selectors?.[0]) {
      const openedEl = findVisibleTargetElement([step.selectors[0]]);
      if (!openedEl) return;
    }
    const el = step.selectors ? findVisibleTargetElement(step.selectors) : null;
    if (step.selectors && !el) return;
    measureAndPosition(el);
  }, [open, step, stepIndex, currentNav, measureAndPosition]);

  // 리사이즈·스크롤 시 스포트라이트와 말풍선 좌표 실시간 추적
  useEffect(() => {
    if (!open || !step) return;
    let rafId = 0;
    const onViewportChange = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const el = step.selectors ? findVisibleTargetElement(step.selectors) : null;
        if (step.selectors && !el) return;
        measureAndPosition(el);
      });
    };
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [open, step, measureAndPosition]);

  const goStep = useCallback(
    (direction: 1 | -1) => {
      travelDirRef.current = direction;
      if (direction === 1 && stepIndex >= total - 1) {
        onCloseRef.current();
        return;
      }
      const nextIdx = findNextReachableStepIndex(
        steps,
        stepIndex,
        direction,
        currentNavRef.current,
        (candidate) => Boolean(findVisibleTargetElement(candidate.selectors)),
      );
      if (nextIdx >= 0) {
        setStepIndex(nextIdx);
      } else if (direction === 1) {
        onCloseRef.current();
      }
    },
    [stepIndex, total, steps],
  );

  // 열리거나 단계가 바뀔 때 말풍선에 포커스 이동
  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      popoverRef.current?.focus({ preventScroll: true });
    }, 30);
    return () => window.clearTimeout(id);
  }, [open, stepIndex]);

  // 키보드 조작 (→ / Enter 다음, ← 이전, Esc 종료, Tab 포커스 트랩)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        goStep(1);
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goStep(-1);
        return;
      }
      if (e.key === "Enter") {
        const active = document.activeElement as HTMLElement | null;
        const isOtherBtn =
          active?.tagName === "BUTTON" && active.dataset.tourAction !== "next";
        if (!isOtherBtn) {
          e.preventDefault();
          goStep(1);
        }
        return;
      }
      if (e.key === "Tab" && popoverRef.current) {
        const focusables = Array.from(
          popoverRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || document.activeElement === popoverRef.current) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, goStep]);

  if (!open || !step || typeof document === "undefined") return null;

  const isFirst = stepIndex === 0;
  const isLast = Boolean(step.isFinal) || stepIndex === total - 1;
  const showArrow = Boolean(spotlight) && layout.placement !== "center";
  const allSpotlights = spotlight ? [spotlight, ...extraSpotlights] : [];
  const isCompactStep = step.id === "cctv-view";

  const arrowStyle: React.CSSProperties | undefined =
    layout.placement === "bottom" || layout.placement === "top"
      ? { left: `${layout.arrowOffset}px` }
      : layout.placement === "left" || layout.placement === "right"
        ? { top: `${layout.arrowOffset}px` }
        : undefined;

  const content = (
    <div className={styles.tourRoot} data-tour-overlay="true">
      {/* 배경 클릭 차단 */}
      <div
        className={styles.clickShield}
        aria-hidden="true"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      />

      {/* 다중 스포트라이트 SVG 마스크 배경 + 강조 테두리 링, 또는 중앙 어두운 배경 */}
      {allSpotlights.length > 0 ? (
        <>
          <svg
            className={styles.backdropSvg}
            aria-hidden="true"
            data-testid="tour-spotlight-mask"
          >
            <defs>
              <mask id={maskId}>
                <rect x="0" y="0" width="100%" height="100%" fill="white" />
                {allSpotlights.map((rect, idx) => (
                  <rect
                    key={idx}
                    x={rect.left}
                    y={rect.top}
                    width={rect.width}
                    height={rect.height}
                    rx={16}
                    ry={16}
                    fill="black"
                  />
                ))}
              </mask>
            </defs>
            <rect
              x="0"
              y="0"
              width="100%"
              height="100%"
              fill="rgba(5, 8, 13, 0.72)"
              mask={`url(#${maskId})`}
            />
          </svg>
          {allSpotlights.map((rect, idx) => (
            <div
              key={`${step.id}-${idx}`}
              className={idx === 0 ? styles.spotlightRing : styles.spotlightRingExtra}
              data-tour-spotlight={idx === 0 ? "primary" : "extra"}
              aria-hidden="true"
              style={{
                top: rect.top,
                left: rect.left,
                width: rect.width,
                height: rect.height,
              }}
            />
          ))}
        </>
      ) : (
        <div className={styles.backdropDim} aria-hidden="true" />
      )}

      {/* 스크린리더용 단계 변경 안내 */}
      <div className={styles.srOnly} aria-live="polite" aria-atomic="true">
        {`사용법 안내 ${stepIndex + 1}단계 / ${total}단계: ${step.title}`}
      </div>

      {/* 말풍선 카드 */}
      <div
        ref={popoverRef}
        key={step.id}
        role="dialog"
        aria-modal="true"
        aria-labelledby="coach-tour-title"
        aria-describedby="coach-tour-desc"
        tabIndex={-1}
        data-mobile-dock={mobileDock}
        className={`${styles.popover} ${layout.placement === "center" ? styles.popoverCenter : ""} ${isCompactStep ? styles.popoverCompact : ""}`}
        style={{
          top: layout.top,
          left: layout.left,
          visibility: positionedStepId === step.id ? "visible" : "hidden",
        }}
      >
        {showArrow && (
          <span
            className={styles.arrow}
            data-placement={layout.placement}
            style={arrowStyle}
            aria-hidden="true"
          />
        )}

        <div className={styles.headRow}>
          <div className={step.id === "welcome" ? styles.welcomeHeadGroup : undefined}>
            {step.id === "welcome" && (
              <img
                src="/mascot.png"
                alt="마스코트 모키"
                className={styles.welcomeMokiAvatar}
                width={56}
                height={56}
              />
            )}
            <div>
              <div className={styles.stepBadge}>
                <span>사용법 안내</span>
                <span>
                  {stepIndex + 1} / {total}
                </span>
              </div>
              <h2 id="coach-tour-title" className={styles.title}>
                {step.title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            className={styles.skipBtn}
            data-tour-action="close"
            aria-label="닫기"
            onClick={onClose}
          >
            닫기 ✕
          </button>
        </div>

        <div className={styles.body}>
          <p id="coach-tour-desc" className={styles.description}>
            {step.description}
          </p>

          {step.capabilities.length > 0 && (
            <div className={styles.capBox}>
              <h3 className={styles.capHeading}>이 기능으로 할 수 있는 것</h3>
              <ul className={styles.capList}>
                {step.capabilities.map((cap, idx) => (
                  <li key={idx}>{cap}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className={styles.footerRow}>
          <div
            className={styles.dots}
            role="group"
            aria-label={`진행률 ${stepIndex + 1} / ${total}`}
          >
            {steps.map((s, idx) => (
              <span
                key={s.id}
                aria-hidden="true"
                className={`${styles.dot} ${
                  idx === stepIndex ? styles.dotActive : idx < stepIndex ? styles.dotDone : ""
                }`}
              />
            ))}
          </div>

          <div className={styles.mobileProgressTrack} aria-hidden="true">
            <span
              className={styles.mobileProgressFill}
              style={{ width: `${Math.round(((stepIndex + 1) / total) * 100)}%` }}
            />
          </div>

          <div className={styles.navBtns}>
            <button
              type="button"
              className={styles.prevBtn}
              data-tour-action="prev"
              disabled={isFirst}
              onClick={() => goStep(-1)}
            >
              이전
            </button>
            <button
              type="button"
              className={styles.nextBtn}
              data-tour-action="next"
              onClick={() => (isLast ? onClose() : goStep(1))}
            >
              {isLast ? "완료" : "다음"}
            </button>
          </div>
        </div>

        <div className={styles.kbdHintRow} aria-hidden="true">
          <span>← 이전 · → / Enter 다음</span>
          <span>Esc 닫기</span>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}
