// 외부 라이브러리 없는 커스텀 코치마크 튜토리얼 오버레이
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TOUR_STEPS, type TourNavKey, type TourStep } from "./steps";
import {
  clampMobileSpotlight,
  computeMobileDock,
  computePopoverPosition,
  computeSpotlightRect,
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
  onClose: () => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  if (document.documentElement.dataset.effects === "off") return true;
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
}

export default function CoachTour({
  open,
  steps = TOUR_STEPS,
  currentNav,
  onNavigate,
  onClose,
}: Props) {
  const [stepIndex, setStepIndex] = useState(0);
  const [spotlight, setSpotlight] = useState<RectBox | null>(null);
  const [mobileDock, setMobileDock] = useState<MobileDock>("center");
  const [layout, setLayout] = useState<PopoverLayout>({
    placement: "center",
    top: 80,
    left: 80,
    arrowOffset: 0,
  });

  const popoverRef = useRef<HTMLDivElement>(null);
  const travelDirRef = useRef<1 | -1>(1);
  const lastScrolledStepRef = useRef<string | null>(null);
  const currentNavRef = useRef<TourNavKey>(currentNav);
  currentNavRef.current = currentNav;

  const step = steps[stepIndex] ?? steps[0];
  const total = steps.length;

  // 열릴 때 첫 단계로 초기화
  useEffect(() => {
    if (!open) return;
    setStepIndex(0);
    setSpotlight(null);
    travelDirRef.current = 1;
    lastScrolledStepRef.current = null;
  }, [open]);

  const measureAndPosition = useCallback(
    (targetEl: HTMLElement | null) => {
      if (typeof window === "undefined") return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const vp = { width: vw, height: vh };
      const isMobile = vw <= 760;

      const rawSpot = targetEl
        ? computeSpotlightRect(targetEl.getBoundingClientRect(), vp, isMobile ? 6 : 8)
        : null;
      const dock = computeMobileDock(rawSpot, vp);
      const spot = isMobile && rawSpot ? clampMobileSpotlight(rawSpot, vp, dock) : rawSpot;

      setMobileDock(dock);
      setSpotlight(spot);

      const popRect = popoverRef.current?.getBoundingClientRect();
      const popSize = {
        width: popRect && popRect.width > 0 ? popRect.width : spot ? 550 : 620,
        height: popRect && popRect.height > 0 ? popRect.height : 440,
      };
      setLayout(
        computePopoverPosition(
          spot,
          popSize,
          vp,
          step?.placement ?? "auto",
        ),
      );
    },
    [step?.placement],
  );

  // 탭 전환 + 대상 요소 찾기 + 자동 스크롤 + 없는 요소 자동 건너뛰기
  useEffect(() => {
    if (!open || !step) return;

    // 다른 탭에 있는 단계라면 먼저 탭 전환
    if (step.nav && step.nav !== currentNav) {
      onNavigate(step.nav);
      return;
    }

    // 중앙 카드 단계(대상 없음)
    if (!step.selectors || step.selectors.length === 0) {
      measureAndPosition(null);
      return;
    }

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 12; // AnimatePresence mode="wait"(~250ms) 완료 대기
    let timerId = 0;
    const settleTimers: number[] = [];

    const locate = () => {
      if (cancelled) return;
      const el = findVisibleTargetElement(step.selectors);
      if (el) {
        if (lastScrolledStepRef.current !== step.id) {
          lastScrolledStepRef.current = step.id;
          try {
            const r = el.getBoundingClientRect();
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const isMobile = vw <= 760;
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
                const outOfView = r.top < 72 || r.bottom > vh - 24;
                if (outOfView) {
                  el.scrollIntoView({
                    behavior: "auto",
                    block: "center",
                    inline: "nearest",
                  });
                }
              }
            }
          } catch {
            // jsdom 등 scroll 미지원 환경 무시
          }
        }
        measureAndPosition(el);
        // 탭 전환·레이아웃 정착 직후 위치 보정
        const delays = prefersReducedMotion() ? [0] : [120, 340];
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
        onClose();
      }
    };

    locate();
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      for (const id of settleTimers) window.clearTimeout(id);
    };
  }, [open, step, stepIndex, steps, currentNav, onNavigate, measureAndPosition, onClose]);

  // 말풍선 크기가 렌더링된 뒤 위치 정밀 보정
  useLayoutEffect(() => {
    if (!open || !step) return;
    if (step.nav && step.nav !== currentNav) return;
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
        onClose();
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
        onClose();
      }
    },
    [stepIndex, total, steps, onClose],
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
        onClose();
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
  }, [open, goStep, onClose]);

  if (!open || !step || typeof document === "undefined") return null;

  const isFirst = stepIndex === 0;
  const isLast = Boolean(step.isFinal) || stepIndex === total - 1;
  const showArrow = Boolean(spotlight) && layout.placement !== "center";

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

      {/* 스포트라이트 컷아웃 또는 중앙 어두운 배경 */}
      {spotlight ? (
        <div
          className={styles.spotlight}
          aria-hidden="true"
          style={{
            top: spotlight.top,
            left: spotlight.left,
            width: spotlight.width,
            height: spotlight.height,
          }}
        />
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
        className={`${styles.popover} ${layout.placement === "center" ? styles.popoverCenter : ""}`}
        style={{ top: layout.top, left: layout.left }}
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
            data-tour-action="skip"
            aria-label="건너뛰기"
            onClick={onClose}
          >
            건너뛰기 ✕
          </button>
        </div>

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
