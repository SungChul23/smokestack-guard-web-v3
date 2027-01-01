// 메인페이지 "지금 위험·초과 사업장" 옆 측정 기준 시각 칩 + 자동 갱신 링 + 수동 새로고침 + 도움말 팝오버
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useReducedMotion } from "framer-motion";
import { formatSlot } from "../../data/model";
import { isReplayMode } from "../../replay/clock";
import { useOptionalTheme } from "../../theme/theme";
import styles from "./BentoDashboard.module.css";

export interface DataBasisTimestampProps {
  /** 마지막으로 반영된 측정 시각 (UTC epoch ms) */
  measuredMs: number | null;
  /** 테스트·외부 동기화용 현재 시각 오버라이드 (생략 시 클라이언트 시각을 주기 갱신) */
  nowMs?: number;
  /** 히어로 제목줄에 단독 칩으로 배치할 때 앞의 '지금 위험·초과 사업장' 문구를 생략 */
  hideHeading?: boolean;
  /** 히어로 상단 강조 크기(데스크톱 16px, 모바일 전체 폭 17px) */
  prominent?: boolean;
  /** 다음 자동 갱신 예정 시각(epoch ms). 미리보기 등 자동 갱신이 없으면 null/undefined */
  nextRefreshAt?: number | null;
  /** 지금 새로고침·자동 갱신 진행 중인지 */
  refreshing?: boolean;
  /** 갱신으로 측정 시각이 실제로 바뀐 시각(epoch ms) — 바뀔 때 칩을 한 번 반짝임 */
  lastChangedAt?: number | null;
  /** 수동 새로고침 콜백 */
  onRefreshNow?: () => void;
}

const MINUTE_MS = 60_000;
const RING_TICK_MS = 15_000;
const REFRESH_CYCLE_MS = 30 * MINUTE_MS;
const STALE_THRESHOLD_MS = 90 * MINUTE_MS;
const RING_RADIUS = 9;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** 다음 자동 갱신(:17·:47)까지 30분 주기 기준 진행률(0~1)을 계산한다 */
export function computeRefreshRingProgress(nextRefreshAt: number, nowMs: number): number {
  const remaining = Math.max(0, nextRefreshAt - nowMs);
  const ratio = 1 - remaining / REFRESH_CYCLE_MS;
  return Math.max(0.04, Math.min(1, ratio));
}

/** 기준 시각과 현재 시각의 차이를 쉬운 상대 시간 문구로 변환한다 (예: "1시간 54분 전") */
export function formatRelativeElapsed(measuredMs: number | null, nowMs: number): string | null {
  if (measuredMs === null || !Number.isFinite(measuredMs) || !Number.isFinite(nowMs)) {
    return null;
  }
  const diffMs = nowMs - measuredMs;
  if (diffMs < -MINUTE_MS) return null;

  const totalMin = Math.max(0, Math.floor(diffMs / MINUTE_MS));
  if (totalMin < 1) return "방금 전";
  if (totalMin < 60) return `${totalMin}분 전`;

  const totalHours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (totalHours < 24) {
    return remMin > 0 ? `${totalHours}시간 ${remMin}분 전` : `${totalHours}시간 전`;
  }

  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}일 ${remHours}시간 전` : `${days}일 전`;
}

/** 팝오버가 화면 밖으로 잘리지 않도록 뷰포트 안쪽 좌표를 계산한다 */
export function computePopoverPosition(
  anchorRect: { top: number; bottom: number; left: number; width: number },
  viewport: { width: number; height: number },
  popSize: { width: number; height: number },
  margin = 12,
  gap = 10,
): { top: number; left: number; place: "bottom" | "top" } {
  const maxW = Math.max(180, viewport.width - margin * 2);
  const popW = Math.min(popSize.width, maxW);
  const rawLeft = anchorRect.left + anchorRect.width / 2 - popW / 2;
  const left = Math.max(margin, Math.min(viewport.width - popW - margin, rawLeft));

  const spaceBelow = viewport.height - anchorRect.bottom - margin;
  const spaceAbove = anchorRect.top - margin;
  const place: "bottom" | "top" =
    spaceBelow >= popSize.height + gap || spaceBelow >= spaceAbove ? "bottom" : "top";
  const top =
    place === "bottom"
      ? Math.max(margin, Math.min(viewport.height - popSize.height - margin, anchorRect.bottom + gap))
      : Math.max(margin, anchorRect.top - popSize.height - gap);

  return { top, left, place };
}

const supportsFineHover = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(hover: hover) and (pointer: fine)").matches;

export default function DataBasisTimestamp({
  measuredMs,
  nowMs,
  hideHeading = false,
  prominent = false,
  nextRefreshAt = null,
  refreshing = false,
  lastChangedAt = null,
  onRefreshNow,
}: DataBasisTimestampProps) {
  const reduced = useReducedMotion();
  const theme = useOptionalTheme();
  const skipMotion = Boolean(reduced) || (theme ? !theme.effectsEnabled : false);
  const popoverId = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const prevChangedRef = useRef<number | null>(lastChangedAt);

  const [clientNowMs, setClientNowMs] = useState<number>(() => Date.now());
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [flashing, setFlashing] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; place: "bottom" | "top" }>({
    top: 0,
    left: 0,
    place: "bottom",
  });

  // 상대 시간 및 다음 갱신 링 진행률 주기 갱신
  useEffect(() => {
    if (nowMs !== undefined) return;
    setClientNowMs(Date.now());
    const interval = nextRefreshAt !== null ? RING_TICK_MS : MINUTE_MS;
    const id = window.setInterval(() => {
      setClientNowMs(Date.now());
    }, interval);
    return () => window.clearInterval(id);
  }, [nowMs, nextRefreshAt]);

  // 측정 시각이 실제로 바뀌었을 때만 칩을 1초간 한 번 반짝임(애니메이션 줄이기면 생략)
  useEffect(() => {
    if (lastChangedAt === null || lastChangedAt === prevChangedRef.current) return;
    prevChangedRef.current = lastChangedAt;
    if (skipMotion) return;
    setFlashing(true);
    const id = window.setTimeout(() => setFlashing(false), 1050);
    return () => window.clearTimeout(id);
  }, [lastChangedAt, skipMotion]);

  const effectiveNowMs = nowMs ?? clientNowMs;
  const slotText = measuredMs !== null ? formatSlot(measuredMs) : "—";
  // 기록 재생의 측정 시각은 2026년 12월이라 "N분 전"과 지연 판정을 쓰지 않는다
  const replay = isReplayMode();
  const relativeText = replay ? null : formatRelativeElapsed(measuredMs, effectiveNowMs);
  const isStale =
    !replay &&
    measuredMs !== null &&
    Number.isFinite(measuredMs) &&
    Number.isFinite(effectiveNowMs) &&
    effectiveNowMs - measuredMs > STALE_THRESHOLD_MS;
  const open = pinned || hovered;

  const nextRefreshClock =
    nextRefreshAt !== null && Number.isFinite(nextRefreshAt)
      ? formatSlot(nextRefreshAt).slice(-5)
      : null;
  const ringProgress =
    nextRefreshAt !== null && Number.isFinite(nextRefreshAt)
      ? computeRefreshRingProgress(nextRefreshAt, effectiveNowMs)
      : null;

  const updatePosition = useCallback(() => {
    const btn = btnRef.current;
    if (!btn || typeof window === "undefined") return;
    const rect = btn.getBoundingClientRect();
    const popW = popRef.current?.offsetWidth || Math.min(340, window.innerWidth - 24);
    const popH = popRef.current?.offsetHeight || 220;
    setCoords(
      computePopoverPosition(
        rect,
        { width: window.innerWidth, height: window.innerHeight },
        { width: popW, height: popH },
      ),
    );
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setPinned(false);
        setHovered(false);
        btnRef.current?.focus();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setPinned(false);
      setHovered(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const cancelHoverClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleHoverClose = () => {
    if (pinned) return;
    cancelHoverClose();
    closeTimerRef.current = window.setTimeout(() => setHovered(false), 120);
  };

  const chipGroup = (
    <div
      className={styles.basisGroup}
      data-prominent={prominent ? "true" : undefined}
    >
      <span
        className={styles.basisChip}
        data-testid="data-basis-chip"
        data-prominent={prominent ? "true" : undefined}
        data-stale={isStale ? "true" : undefined}
        data-flash={flashing ? "true" : undefined}
      >
        <svg
          width={prominent ? "19" : "15"}
          height={prominent ? "19" : "15"}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={styles.basisClockIcon}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9.5" />
          <path d="M12 7v5l3.2 2" />
        </svg>
        <span className={styles.basisPrefix}>측정 기준</span>
        <time
          className={styles.basisTime}
          dateTime={measuredMs !== null ? new Date(measuredMs).toISOString() : undefined}
        >
          {slotText}
        </time>
        {relativeText && (
          <>
            <span className={styles.basisSep} aria-hidden="true">
              ·
            </span>
            <span className={styles.basisAgo}>{relativeText}</span>
          </>
        )}
      </span>

      <div className={styles.basisActions}>
        {nextRefreshClock && ringProgress !== null && (
          <span
            className={styles.refreshRingWrap}
            data-prominent={prominent ? "true" : undefined}
            role="img"
            aria-label={`다음 갱신 ${nextRefreshClock}`}
            title={`다음 갱신 ${nextRefreshClock}`}
            data-testid="next-refresh-ring"
          >
            <svg
              width={prominent ? "30" : "24"}
              height={prominent ? "30" : "24"}
              viewBox="0 0 24 24"
              className={styles.refreshRingSvg}
              aria-hidden="true"
            >
              <circle
                cx="12"
                cy="12"
                r={RING_RADIUS}
                fill="none"
                stroke="var(--border-strong)"
                strokeWidth="2.4"
              />
              <circle
                cx="12"
                cy="12"
                r={RING_RADIUS}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={RING_CIRCUMFERENCE * (1 - ringProgress)}
                transform="rotate(-90 12 12)"
                className={styles.refreshRingProgress}
              />
            </svg>
          </span>
        )}

        {onRefreshNow && (
          <button
            type="button"
            className={styles.basisRefreshBtn}
            data-prominent={prominent ? "true" : undefined}
            disabled={refreshing}
            aria-label={refreshing ? "새로고침 중" : "지금 새로고침"}
            title={refreshing ? "새로고침 중" : "지금 새로고침"}
            data-spinning={refreshing && !skipMotion ? "true" : undefined}
            onClick={(e) => {
              e.stopPropagation();
              onRefreshNow();
            }}
          >
            <svg
              width={prominent ? "18" : "15"}
              height={prominent ? "18" : "15"}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={styles.basisRefreshIcon}
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
            {prominent && (
              <span className={styles.basisRefreshLabel}>
                {refreshing ? "갱신 중" : "새로고침"}
              </span>
            )}
          </button>
        )}

        <button
          ref={btnRef}
          type="button"
          className={styles.basisHelpBtn}
          data-prominent={prominent ? "true" : undefined}
          aria-label="데이터 기준 시각 설명"
          aria-expanded={open}
          aria-controls={open ? popoverId : undefined}
          aria-haspopup="dialog"
          onClick={(e) => {
            e.stopPropagation();
            cancelHoverClose();
            setPinned((prev) => {
              const next = !prev;
              if (!next) setHovered(false);
              return next;
            });
          }}
          onMouseEnter={() => {
            if (!supportsFineHover()) return;
            cancelHoverClose();
            setHovered(true);
          }}
          onMouseLeave={scheduleHoverClose}
        >
          ?
        </button>
      </div>
    </div>
  );

  return (
    <div className={hideHeading ? styles.basisSoloWrap : styles.totalHeadingRow}>
      {!hideHeading && <span className={styles.totalLabel}>지금 위험·초과 사업장</span>}

      {chipGroup}

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popRef}
            id={popoverId}
            role="dialog"
            aria-label="왜 현재 시각이 아닌가요?"
            className={styles.basisHelpPopover}
            data-place={coords.place}
            data-reduced={reduced ? "true" : undefined}
            style={{ top: coords.top, left: coords.left }}
            onMouseEnter={cancelHoverClose}
            onMouseLeave={scheduleHoverClose}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.basisHelpTitle}>왜 현재 시각이 아닌가요?</div>
            <ul className={styles.basisHelpList}>
              <li>
                이 시각은 지금 시각이 아니라, 굴뚝 측정 데이터가 마지막으로 반영된 시각입니다.
              </li>
              {replay ? (
                <li>
                  수집은 끝났습니다. 2026년 12월 10일부터 16일까지의 기록을 오늘과 같은 요일, 지금과 가까운 시각에 맞춰
                  되풀이해 보여 줍니다. 운영 때처럼 30분마다 다음 측정분으로 넘어갑니다.
                </li>
              ) : (
                <li>
                  측정값이 화면에 반영되기까지 시간이 걸려서, 화면의 값은 지금보다 최소 약 70분
                  이전 상태입니다. 실제 시차는 상황에 따라 이보다 더 길어질 수 있습니다.
                </li>
              )}
              <li>&quot;위험·초과&quot; 판정은 이 기준 시각의 데이터를 바탕으로 합니다.</li>
            </ul>
          </div>,
          document.body,
        )}
    </div>
  );
}
