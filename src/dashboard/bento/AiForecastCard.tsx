// 60분 뒤 위험 구간 진입 예측 & 판단 근거 TOP 3 분석 카드
// A-1: 물질 전환 슬라이드·밑줄·숫자 카운트·막대 자람·높이 부드러운 전환
// A-2: 제목 옆 물음표(?) 도움말 말풍선 (호버/클릭/Esc/바깥 클릭 + 뷰포트 자동 보정)
// A-3: 판단 근거 TOP 3 한 줄 표시 (featureLabels.ts 변환표 사용, 기여도 숫자 숨김)
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { formatFactorValue, getFeatureLabel } from "../../forecast/featureLabels";
import {
  aiWarningDescription,
  formatDeltaPp,
  formatForecastClock,
  formatRatioPct,
  holdReasonLabel,
  isAiWarning,
  isAlreadyInRisk,
  isForecastStale,
  isImminentRiskHighlight,
  predDelta,
  riskGradeOf,
} from "../../forecast/forecastLogic";
import { OUTCOME_LABEL, type ForecastItem, type ForecastStatus, type StackForecast } from "../../forecast/types";
import styles from "./BentoDashboard.module.css";

interface AiForecastCardProps {
  siteKey: string;
  forecastPair: { nox: StackForecast | null; sox: StackForecast | null };
  /** 예측 데이터가 없는 굴뚝에서 빈 안내 카드를 표시할지 여부 */
  showEmptyState?: boolean;
  /** 전체 AI 예측 로딩·수신 상태 */
  forecastStatus?: ForecastStatus;
  /** 전체 AI 예측 기준 시각(as_of) */
  forecastAsOf?: string | null;
  /** AI 예측 계산 시각(generated_at). 지연 판단 기준 */
  forecastGeneratedAt?: string | null;
  /** 테스트·고정 시각 검증용 현재 시각(ms) */
  nowMs?: number;
}

const isEffectsOff = () =>
  typeof document !== "undefined" && document.documentElement.dataset.effects === "off";

/** 이전 값에서 새 값으로 짧게 카운트되듯 바뀌는 숫자 표시 (reduced-motion / 테스트에서는 즉시 표시) */
function TransitionMetric({
  value,
  fromValue,
  decimals = 0,
  suffix = "",
  className,
  style,
}: {
  value: number;
  fromValue: number | null;
  decimals?: number;
  suffix?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const reduced = useReducedMotion();
  const skip = !!reduced || isEffectsOff() || import.meta.env.MODE === "test";
  const initialFrom = !skip && fromValue !== null && Number.isFinite(fromValue) ? fromValue : value;
  const [display, setDisplay] = useState(initialFrom);

  useEffect(() => {
    if (skip || initialFrom === value) {
      setDisplay(value);
      return;
    }
    let rafId = 0;
    let cancelled = false;
    let startTime: number | null = null;
    const durationMs = 280;

    const tick = (now: number) => {
      if (cancelled) return;
      if (startTime === null) startTime = now;
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(initialFrom + (value - initialFrom) * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplay(value);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [value, initialFrom, skip]);

  const text = decimals > 0 ? display.toFixed(decimals) : String(Math.round(display));
  return (
    <span className={className} style={{ fontVariantNumeric: "tabular-nums", ...style }}>
      {text}
      {suffix}
    </span>
  );
}

/** 제목 옆 원형 (?) 버튼 + 자동 위치 보정 말풍선 */
function ForecastHelpButton() {
  const reduced = useReducedMotion();
  const popoverId = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; place: "bottom" | "top" }>({
    top: 0,
    left: 0,
    place: "bottom",
  });

  const open = pinned || hovered;

  const updatePosition = useCallback(() => {
    const btn = btnRef.current;
    if (!btn || typeof window === "undefined") return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const popW = Math.min(320, vw - margin * 2);
    const popH = popRef.current?.offsetHeight ?? 260;

    let left = rect.left + rect.width / 2 - popW / 2;
    left = Math.max(margin, Math.min(vw - popW - margin, left));

    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const place: "bottom" | "top" = spaceBelow >= popH + 10 || spaceBelow >= spaceAbove ? "bottom" : "top";
    const top =
      place === "bottom"
        ? Math.min(vh - popH - margin, rect.bottom + 10)
        : Math.max(margin, rect.top - popH - 10);

    setCoords({ top, left, place });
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

  const scheduleHoverClose = () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => setHovered(false), 120);
  };

  const cancelHoverClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={styles.aiHelpBtn}
        aria-label="예측 설명 보기"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-haspopup="dialog"
        onClick={(e) => {
          e.stopPropagation();
          setPinned((v) => {
            const next = !v;
            if (!next) setHovered(false);
            return next;
          });
        }}
        onMouseEnter={() => {
          cancelHoverClose();
          setHovered(true);
        }}
        onMouseLeave={scheduleHoverClose}
        onFocus={() => setHovered(false)}
      >
        ?
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popRef}
            id={popoverId}
            role="dialog"
            aria-label="AI 예측 설명"
            className={styles.aiHelpPopover}
            data-place={coords.place}
            data-reduced={reduced ? "true" : undefined}
            style={{ top: coords.top, left: coords.left }}
            onMouseEnter={cancelHoverClose}
            onMouseLeave={scheduleHoverClose}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.aiHelpTitle}>AI 예측은 이렇게 만들어져요</div>
            <ul className={styles.aiHelpList}>
              <li>
                최근 3시간(30분 간격 6칸)의 측정값 흐름을 머신러닝 모델이 보고,{" "}
                <strong>60분 안에 배출허용기준의 90%(위험 구간)에 들어설 가능성</strong>을 확률로
                계산해요.
              </li>
              <li>
                별도의 예측 모델이 <strong>60분 뒤 기준 대비 비율(%)</strong>도 함께 추정해요.
              </li>
              <li>
                <strong>판단 근거 TOP 3</strong>는 이번 예측에 가장 크게 영향을 준 요인 3가지예요.
                SHAP이라는 방법으로 각 요인이 가능성을 올렸는지(▲)·내렸는지(▼) 계산해 영향이 큰
                순서로 보여 줘요.
              </li>
              <li>
                예측은 참고 정보예요. 최종 단계(정상·주의·경고·위험·초과)는 정해진 판정 규칙이
                정하고, 근거는 원인 확정이 아니라 모델이 본 근거 후보예요.
              </li>
            </ul>
          </div>,
          document.body,
        )}
    </>
  );
}

/** 작은 인라인 원형 (ⓘ) 버튼 + 클릭/호버 말풍선 */
function InlineInfoTip({ label, text }: { label: string; text: string }) {
  const tipId = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const updatePos = useCallback(() => {
    const btn = btnRef.current;
    if (!btn || typeof window === "undefined") return;
    const rect = btn.getBoundingClientRect();
    const margin = 12;
    const popW = Math.min(290, window.innerWidth - margin * 2);
    const popH = popRef.current?.offsetHeight ?? 72;
    const left = Math.max(margin, Math.min(window.innerWidth - popW - margin, rect.left + rect.width / 2 - popW / 2));
    const spaceAbove = rect.top - margin;
    const top =
      spaceAbove >= popH + 8
        ? rect.top - popH - 8
        : Math.min(window.innerHeight - popH - margin, rect.bottom + 8);
    setCoords({ top, left });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePos();
    const raf = requestAnimationFrame(updatePos);
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", updatePos, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", updatePos, true);
    };
  }, [open, updatePos]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={styles.aiInlineInfoBtn}
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        title={text}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
      >
        i
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popRef}
            id={tipId}
            role="tooltip"
            className={styles.aiInlineInfoPopover}
            style={{ top: coords.top, left: coords.left }}
          >
            {text}
          </div>,
          document.body,
        )}
    </>
  );
}

const STAGE_URGENCY: Record<string, number> = { 초과: 5, 위험: 4, 경고: 3, 주의: 2, 정상: 1, "판단 보류": 0 };

/** 기본으로 열 물질 순위: 지금 단계(AI 진입 예상은 '경고'와 '위험' 사이) → 지금 비율. 같으면 NOx */
export function forecastUrgency(fc: StackForecast): number {
  const stage = STAGE_URGENCY[fc.stage] ?? 0;
  const imminent = isImminentRiskHighlight(fc) ? 3.5 : 0;
  return Math.max(stage, imminent) * 1000 + (fc.ratio_pct ?? 0);
}

export default function AiForecastCard({
  siteKey,
  forecastPair,
  showEmptyState = false,
  forecastStatus,
  forecastAsOf,
  forecastGeneratedAt,
  nowMs,
}: AiForecastCardProps) {
  const reduced = useReducedMotion();
  const skipAnim = !!reduced || isEffectsOff() || import.meta.env.MODE === "test";
  const uid = useId();

  const [tickNow, setTickNow] = useState<number>(() => nowMs ?? Date.now());
  useEffect(() => {
    if (nowMs !== undefined) {
      setTickNow(nowMs);
      return;
    }
    const id = window.setInterval(() => setTickNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [nowMs]);
  const effectiveNowMs = nowMs ?? tickNow;

  const availableItems = useMemo<ForecastItem[]>(() => {
    const items: ForecastItem[] = [];
    if (forecastPair.nox) items.push("nox");
    if (forecastPair.sox) items.push("sox");
    return items;
  }, [forecastPair.nox, forecastPair.sox]);

  const [selectedItem, setSelectedItem] = useState<ForecastItem | null>(null);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const prevMetricsRef = useRef<{
    ratio: number | null;
    pred: number | null;
    probPct: number | null;
  }>({ ratio: null, pred: null, probPct: null });

  const innerRef = useRef<HTMLDivElement>(null);
  const tabSwitchedRef = useRef<boolean>(false);
  const [contentHeight, setContentHeight] = useState<number | "auto">("auto");

  useEffect(() => {
    setSelectedItem(null);
    setSlideDir(1);
    tabSwitchedRef.current = false;
    setContentHeight("auto");
    prevMetricsRef.current = { ratio: null, pred: null, probPct: null };
  }, [siteKey]);

  const primaryForecast = useMemo(() => {
    const { nox, sox } = forecastPair;
    if (selectedItem === "nox" && nox) return nox;
    if (selectedItem === "sox" && sox) return sox;
    // 12-08: 더 급한 물질을 먼저 연다(예전에는 SOx에 근거가 있으면 SOx 먼저라, NOx 위험 굴뚝이 SOx 정상으로 열렸다)
    if (nox && sox) return forecastUrgency(sox) > forecastUrgency(nox) ? sox : nox;
    return nox ?? sox;
  }, [forecastPair, selectedItem]);

  // 물질 탭을 바꿀 때만 패널 높이를 부드럽게 전환 (초기 열림 시 불필요한 높이 점프 방지)
  useEffect(() => {
    if (!tabSwitchedRef.current) return;
    const el = innerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height;
      if (h && h > 0) setContentHeight(Math.ceil(h));
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [primaryForecast?.item, siteKey]);

  const handleSelectItem = (nextItem: ForecastItem) => {
    if (!primaryForecast || primaryForecast.item === nextItem) return;
    const currIdx = availableItems.indexOf(primaryForecast.item);
    const nextIdx = availableItems.indexOf(nextItem);
    setSlideDir(nextIdx >= currIdx ? 1 : -1);
    if (!tabSwitchedRef.current && innerRef.current) {
      const currentH = Math.ceil(innerRef.current.getBoundingClientRect().height);
      if (currentH > 0) setContentHeight(currentH);
    }
    tabSwitchedRef.current = true;
    prevMetricsRef.current = {
      ratio: primaryForecast.ratio_pct,
      pred: primaryForecast.pred_ratio_60m,
      probPct:
        primaryForecast.entry_prob_60m !== null
          ? Math.round(primaryForecast.entry_prob_60m * 100)
          : null,
    };
    setSelectedItem(nextItem);
  };

  if (!primaryForecast) {
    if (forecastStatus === "loading") {
      return (
        <section className={styles.aiHeroCard} aria-label="AI 사전 예측 · 60분 뒤">
          <div className={styles.aiHeroTop}>
            <div className={styles.aiEyebrowRow}>
              <span className={styles.aiBadgePill}>
                <span className={styles.aiPulseDot} aria-hidden="true" />
                AI 사전 예측
              </span>
              <div className={styles.aiTitleWithHelp}>
                <h3 className={styles.aiHeroTitle}>AI 사전 예측 · 60분 뒤</h3>
                <ForecastHelpButton />
              </div>
            </div>
          </div>
          <div className={styles.aiEmptyCardBody} role="status">
            <strong className={styles.aiEmptyTitle}>불러오는 중…</strong>
            <p className={styles.aiEmptySub}>최신 AI 예측 결과를 불러오고 있습니다.</p>
          </div>
        </section>
      );
    }

    if (forecastStatus === "empty" || forecastStatus === "error") {
      return (
        <section className={styles.aiHeroCard} aria-label="AI 사전 예측 · 60분 뒤">
          <div className={styles.aiHeroTop}>
            <div className={styles.aiEyebrowRow}>
              <span className={styles.aiBadgePill}>
                <span className={styles.aiPulseDot} aria-hidden="true" />
                AI 사전 예측
              </span>
              <div className={styles.aiTitleWithHelp}>
                <h3 className={styles.aiHeroTitle}>AI 사전 예측 · 60분 뒤</h3>
                <ForecastHelpButton />
              </div>
            </div>
          </div>
          <div className={styles.aiEmptyCardBody} role="status">
            <strong className={styles.aiEmptyTitle}>AI 예측 준비 중</strong>
            <p className={styles.aiEmptySub}>
              예측 결과를 아직 받지 못했습니다. 잠시 뒤 자동으로 다시 시도합니다.
            </p>
          </div>
        </section>
      );
    }

    if (!showEmptyState) return null;
    return (
      <section className={styles.aiHeroCard} aria-label="AI 사전 예측 · 60분 뒤">
        <div className={styles.aiHeroTop}>
          <div className={styles.aiEyebrowRow}>
            <span className={styles.aiBadgePill}>
              <span className={styles.aiPulseDot} aria-hidden="true" />
              AI 사전 예측
            </span>
            <div className={styles.aiTitleWithHelp}>
              <h3 className={styles.aiHeroTitle}>AI 사전 예측 · 60분 뒤</h3>
              <ForecastHelpButton />
            </div>
          </div>
        </div>
        <div className={styles.aiOutcomeStrip}>
          <span>현재 선택한 굴뚝은 AI 예측 대상이 아니거나 최근 실측 이력이 부족합니다.</span>
          <span className={styles.gradeBadge}>예측 없음</span>
        </div>
      </section>
    );
  }

  const fc = primaryForecast;
  const effectiveAsOf = forecastAsOf ?? fc.measured_at ?? null;
  const basisClock = formatForecastClock(effectiveAsOf);
  const canBeStale =
    forecastStatus === "preview"
      ? nowMs !== undefined
      : forecastAsOf !== undefined || nowMs !== undefined;
  const stale = canBeStale && isForecastStale(forecastGeneratedAt, effectiveAsOf, effectiveNowMs);
  const generatedClock = formatForecastClock(forecastGeneratedAt);

  const g = riskGradeOf(fc);
  const delta = predDelta(fc);
  const alreadyRisk = isAlreadyInRisk(fc);
  const alreadyExceeded =
    fc.stage === "초과" || (fc.ratio_pct !== null && Number.isFinite(fc.ratio_pct) && fc.ratio_pct >= 100);
  const aiWarn = isAiWarning(fc);
  const aiWarnDesc = aiWarn ? aiWarningDescription(fc) : null;
  const probPct =
    !alreadyRisk && fc.stage !== "판단 보류" && fc.entry_prob_60m !== null
      ? Math.round(fc.entry_prob_60m * 100)
      : null;
  const maxAbsContrib = Math.max(...fc.shap_top3.map((x) => Math.abs(x.contribution)), 0.001);
  const itemColor = fc.item === "sox" ? "var(--sox)" : "var(--nox)";
  const predColor =
    fc.pred_ratio_60m === null
      ? "var(--text)"
      : fc.pred_ratio_60m >= 90
        ? "#ff6b57"
        : fc.pred_ratio_60m >= 80
          ? "var(--lv-warn)"
          : "var(--accent)";

  const fromMetrics = prevMetricsRef.current;

  return (
    <section className={styles.aiHeroCard} aria-label="AI 사전 예측 · 60분 뒤">
      <div className={styles.aiHeroTop}>
        <div className={styles.aiEyebrowRow}>
          <span className={styles.aiBadgePill}>
            <span className={styles.aiPulseDot} aria-hidden="true" />
            AI 사전 예측
          </span>
          <div className={styles.aiTitleWithHelp}>
            <h3 className={styles.aiHeroTitle}>AI 사전 예측 · 60분 뒤</h3>
            <ForecastHelpButton />
          </div>
        </div>

        <div className={styles.aiHeroTopRight}>
          {!stale && basisClock && (
            <span
              className={styles.aiBasisClock}
              title="측정 자료가 공개되기까지 1시간 남짓 걸려, 기준 시각은 보통 지금보다 1~2시간 전입니다."
            >
              기준 {basisClock}
              {generatedClock && <span className={styles.aiGeneratedClock}> · {generatedClock} 계산</span>}
            </span>
          )}

          {availableItems.length > 0 && (
            <div className={styles.aiTabBar} role="tablist" aria-label="예측 물질 선택">
              {availableItems.map((it) => {
                const active = fc.item === it;
                return (
                  <button
                    key={it}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={styles.aiTabBtn}
                    data-active={active ? "true" : undefined}
                    onClick={() => handleSelectItem(it)}
                  >
                    <span
                      className={styles.pollutantDot}
                      style={{ background: it === "nox" ? "var(--nox)" : "var(--sox)" }}
                    />
                    <span>{it === "nox" ? "NOx" : "SOx"}</span>
                    {active && (
                      <motion.span
                        layoutId={`ai-tab-underline-${uid}`}
                        className={styles.aiTabUnderline}
                        transition={
                          skipAnim
                            ? { duration: 0 }
                            : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
                        }
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {stale && basisClock && (
        <div className={styles.aiStaleBanner} role="status">
          <span aria-hidden="true">⚠</span>
          <span>AI 예측 지연 · 기준 {basisClock}</span>
        </div>
      )}

      {/* 물질 전환 시 높이·슬라이드·숫자·막대가 부드럽게 전환되는 본문 래퍼 */}
      <motion.div
        className={styles.aiAnimatedShell}
        animate={skipAnim ? undefined : { height: contentHeight }}
        transition={skipAnim ? { duration: 0 } : { duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      >
        <div ref={innerRef} className={styles.aiAnimatedInner}>
          <AnimatePresence mode={skipAnim ? "sync" : "wait"} initial={false} custom={slideDir}>
            <motion.div
              key={`${siteKey}-${fc.item}`}
              custom={slideDir}
              className={styles.aiSlideBody}
              initial={skipAnim ? false : { opacity: 0, x: slideDir * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={skipAnim ? undefined : { opacity: 0, x: slideDir * -20 }}
              transition={skipAnim ? { duration: 0 } : { duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            >
              {/* 현재 실측 → 60분 뒤 예상 배너 */}
              <div className={styles.aiSummaryBanner}>
                <div className={styles.aiFlowMetric}>
                  <div className={styles.aiStatBlock}>
                    <span className={styles.aiStatLabel} style={{ color: itemColor }}>
                      <span>현재 실측 ({fc.item === "nox" ? "NOx" : "SOx"}) · </span>
                      {aiWarn ? (
                        <span
                          className={styles.aiWarnStageChip}
                          title={aiWarnDesc ?? undefined}
                          data-ai-warning="true"
                        >
                          AI 사전 예측
                        </span>
                      ) : (
                        <span>{fc.stage}</span>
                      )}
                    </span>
                    {fc.ratio_pct !== null ? (
                      <TransitionMetric
                        value={fc.ratio_pct}
                        fromValue={fromMetrics.ratio}
                        decimals={1}
                        suffix="%"
                        className={styles.aiStatNum}
                      />
                    ) : (
                      <span className={styles.aiStatNum}>—</span>
                    )}
                  </div>

                  <div className={styles.aiArrowBadge}>
                    <span>+60분 예상 →</span>
                    {delta !== null && <span>{formatDeltaPp(delta)}</span>}
                  </div>

                  <div className={styles.aiStatBlock}>
                    <span className={styles.aiStatLabel}>
                      <span>60분 뒤 예상 비율</span>
                      <span className={styles.aiRefTag}>참고값</span>
                      <InlineInfoTip
                        label="60분 뒤 예상 비율 설명"
                        text="AI 회귀 모델이 예상한 60분 뒤 비율입니다. 참고값이며 단계 판정에는 쓰지 않습니다."
                      />
                    </span>
                    {fc.pred_ratio_60m !== null ? (
                      <TransitionMetric
                        value={fc.pred_ratio_60m}
                        fromValue={fromMetrics.pred}
                        decimals={1}
                        suffix="%"
                        className={styles.aiStatNum}
                        style={{ color: predColor }}
                      />
                    ) : (
                      <span className={styles.aiStatNum} style={{ color: predColor }}>
                        —
                      </span>
                    )}
                  </div>
                </div>

                <div className={styles.aiGradeHero}>
                  <div className={styles.aiGradeRow}>
                    {alreadyRisk ? (
                      <span className={styles.aiGradeHeroPill} data-grade="높음">
                        {alreadyExceeded ? "이미 초과" : "이미 위험 구간"}
                      </span>
                    ) : fc.stage === "판단 보류" ? (
                      <span className={styles.aiGradeHeroPill}>{holdReasonLabel(fc.rule)}</span>
                    ) : g ? (
                      <span className={styles.aiGradeHeroPill} data-grade={g}>
                        <span>진입 가능성 · {g}</span>
                        {probPct !== null && (
                          <TransitionMetric
                            value={probPct}
                            fromValue={fromMetrics.probPct}
                            decimals={0}
                            suffix="%"
                            className={styles.aiGradeProb}
                          />
                        )}
                      </span>
                    ) : (
                      <span className={styles.aiGradeHeroPill}>예측 없음</span>
                    )}

                    {!alreadyRisk && fc.stage !== "판단 보류" && g && fc.history_cohort === "partial" && (
                      <span className={styles.aiPartialBadge}>
                        <span>짧은 이력 모델</span>
                        <InlineInfoTip
                          label="짧은 이력 모델 설명"
                          text="최근 측정 기록이 짧아 이력 일부만으로 학습한 모델이 예측했습니다."
                        />
                      </span>
                    )}
                  </div>
                  <span className={styles.cardSub}>
                    {aiWarnDesc
                      ? aiWarnDesc
                      : probPct !== null
                        ? `60분 안 위험 구간(90%) 진입 가능성 ${probPct}%`
                        : "위험 구간(90%) 진입 가능성"}
                  </span>
                </div>
              </div>

              {/* 판단 근거 TOP 3 (한 줄 구성: [올림 ▲ / 내림 ▼] [한글 이름] [값] + 가로 막대) */}
              {fc.shap_top3.length > 0 && (
                <div className={styles.shapSection}>
                  <div className={styles.shapHead}>
                    <span className={styles.shapHeading}>판단 근거 TOP 3</span>
                    <span className={styles.shapLegend}>
                      <span className={styles.shapLegendRisk}>올림 ▲</span>
                      <span className={styles.shapLegendSafe}>내림 ▼</span>
                    </span>
                  </div>

                  <div className={styles.shapList}>
                    {fc.shap_top3.slice(0, 3).map((f, idx) => {
                      const dir = f.contribution >= 0 ? "risk" : "safe";
                      const pct = Math.max(
                        12,
                        Math.min(100, Math.round((Math.abs(f.contribution) / maxAbsContrib) * 100)),
                      );
                      const label = getFeatureLabel(f.feature);
                      const valText = formatFactorValue(f.feature, f.value, f.value_unit);
                      return (
                        <div
                          key={`${f.feature}-${idx}`}
                          className={styles.factorRow}
                          data-dir={dir}
                        >
                          <div className={styles.factorMeta}>
                            <span
                              className={styles.factorArrow}
                              data-dir={dir}
                              aria-label={dir === "risk" ? "가능성 올림" : "가능성 내림"}
                            >
                              {dir === "risk" ? "올림 ▲" : "내림 ▼"}
                            </span>
                            <span className={styles.factorName}>{label}</span>
                            {valText && <strong className={styles.factorVal}>{valText}</strong>}
                          </div>

                          <div className={styles.factorBarTrack} aria-hidden="true">
                            <motion.div
                              className={styles.factorBarFill}
                              data-dir={dir}
                              initial={skipAnim ? { width: `${pct}%` } : { width: "0%" }}
                              animate={{ width: `${pct}%` }}
                              transition={{
                                duration: skipAnim ? 0 : 0.42,
                                delay: skipAnim ? 0 : idx * 0.06,
                                ease: [0.16, 1, 0.3, 1],
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 직전 예측 검증 결과 */}
              {fc.last_outcome && (
                <div className={styles.aiOutcomeStrip}>
                  <span>
                    60분 전 예측: <strong>{OUTCOME_LABEL[fc.last_outcome.result]}</strong> · 실제 최고{" "}
                    <strong>{formatRatioPct(fc.last_outcome.actual_max_ratio)}</strong>
                  </span>
                  <span
                    className={styles.gradeBadge}
                    data-grade={
                      fc.last_outcome.result === "맞춤"
                        ? "낮음"
                        : fc.last_outcome.result === "놓침"
                          ? "높음"
                          : "보통"
                    }
                  >
                    {OUTCOME_LABEL[fc.last_outcome.result]}
                  </span>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </motion.div>
    </section>
  );
}
