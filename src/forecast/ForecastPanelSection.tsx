// 실시간 관제 통합 AI 1시간 예측 UI:
// 1) ForecastSummaryStrip: 상단 1줄 요약 + 클릭 필터("곧 위험 구간 진입 예상 N곳")
// 2) ForecastBasicStrip: 개요 탭용 1줄 위험 진입 예측 스트립
// 3) ForecastExpandedAnalysis: 굴뚝 상세의 핵심 임팩트 영역 —
//    AI 스포트라이트 카드(NOx·SOx 스위처 + 1시간 변화 헤드라인 + 반원 아크 게이지 + SHAP 3대 요인 + 지난 예측 검증)
import { useEffect, useState } from "react";
import ForecastChart from "./ForecastChart";
import { formatFactorValue, getFeatureLabel } from "./featureLabels";
import {
  aiWarningDescription,
  formatDeltaPp,
  formatForecastClock,
  formatForecastWindow,
  formatProbPct,
  formatRatioPct,
  holdReasonDetail,
  holdReasonLabel,
  isAiWarning,
  isAlreadyInRisk,
  isForecastStale,
  isImminentRiskHighlight,
  predDelta,
  riskGradeOf,
} from "./forecastLogic";
import {
  OUTCOME_LABEL,
  type ForecastItem,
  type ForecastStatus,
  type ForecastSummary,
  type RiskGrade,
  type StackForecast,
} from "./types";
import styles from "./ForecastPanelSection.module.css";

interface SummaryProps {
  summary: ForecastSummary | null;
  riskFilterOn: boolean;
  onToggleRiskFilter: () => void;
  status?: ForecastStatus;
  asOf?: string | null;
  /** 계산 시각(generated_at). 지연 판단 기준(없으면 as_of 150분) */
  generatedAt?: string | null;
  nowMs?: number;
}

export function ForecastSummaryStrip({
  summary,
  riskFilterOn,
  onToggleRiskFilter,
  status,
  asOf,
  generatedAt,
  nowMs,
}: SummaryProps) {
  const [tickNow, setTickNow] = useState<number>(() => nowMs ?? Date.now());
  useEffect(() => {
    if (nowMs !== undefined) {
      setTickNow(nowMs);
      return;
    }
    const id = window.setInterval(() => setTickNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [nowMs]);

  if (!summary) {
    if (status === "loading") {
      return (
        <div className={styles.summaryBar} role="status" aria-label="1시간 AI 예측 요약">
          <div className={styles.summaryLeft}>
            <span className={styles.summaryDot} aria-hidden="true" />
            <span>불러오는 중…</span>
          </div>
        </div>
      );
    }
    if (status === "empty" || status === "error") {
      return (
        <div className={styles.summaryBar} role="status" aria-label="1시간 AI 예측 요약">
          <div className={styles.summaryLeft}>
            <span className={styles.summaryDot} aria-hidden="true" />
            <strong className={styles.summaryStrong}>AI 예측 준비 중</strong>
            <span className={styles.summarySep} aria-hidden="true">·</span>
            <span>예측 결과를 아직 받지 못했습니다. 잠시 뒤 자동으로 다시 시도합니다.</span>
          </div>
        </div>
      );
    }
    return null;
  }

  const effectiveAsOf = asOf ?? summary.measuredAt;
  const basisClock = formatForecastClock(effectiveAsOf);
  const canBeStale =
    status === "preview" ? nowMs !== undefined : asOf !== undefined || nowMs !== undefined;
  const stale = canBeStale && isForecastStale(generatedAt, effectiveAsOf, nowMs ?? tickNow);

  return (
    <div className={styles.summaryBar} role="region" aria-label="1시간 AI 예측 요약">
      <div className={styles.summaryLeft}>
        <span className={styles.summaryDot} aria-hidden="true" />
        {stale && basisClock && (
          <span className={styles.staleBadge} role="status">
            ⚠ AI 예측 지연 · 기준 {basisClock}
          </span>
        )}
        <span>
          AI 예측 적용 <strong className={styles.summaryStrong}>{summary.appliedCount}곳</strong>
        </span>
        <span className={styles.summarySep} aria-hidden="true">·</span>
        <span>
          예측 없음 <strong className={styles.summaryStrong}>{summary.pendingCount}</strong>
        </span>
        <span className={styles.summarySep} aria-hidden="true">·</span>
        <span>
          판단 보류 <strong className={styles.summaryStrong}>{summary.holdCount}</strong>
        </span>
        <span className={styles.summarySep} aria-hidden="true">·</span>
        <span className={styles.summaryTime}>
          {!stale && basisClock ? `기준 ${basisClock} · ` : ""}
          {summary.measuredTime} 측정 → {summary.targetTime} 예상
        </span>
      </div>

      <button
        type="button"
        className={styles.imminentBtn}
        aria-pressed={riskFilterOn}
        onClick={onToggleRiskFilter}
        title={
          riskFilterOn
            ? "필터를 해제하고 전체 지도로 돌아갑니다"
            : "현재 정상·주의 단계이지만 1시간 내 위험 진입이 예상되는 굴뚝만 지도로 모아 봅니다"
        }
      >
        <span className={styles.imminentWarnIcon} aria-hidden="true">⚠</span>
        <span>
          AI 사전 예측{" "}
          <strong className={styles.imminentCount}>{summary.imminentRiskCount}곳</strong>
        </span>
        {riskFilterOn && <span className={styles.imminentResetTag}>필터 중 ×</span>}
      </button>
    </div>
  );
}

interface BasicStripProps {
  primary: StackForecast | null;
  pair: Record<ForecastItem, StackForecast | null>;
  onExpand?: () => void;
}

export function ForecastBasicStrip({ primary, pair, onExpand }: BasicStripProps) {
  if (!primary) return null;

  const itemName = primary.item === "sox" ? "SOx" : "NOx";
  const already = isAlreadyInRisk(primary);
  const isHold = primary.stage === "판단 보류";
  const grade = riskGradeOf(primary);
  const highlight = isImminentRiskHighlight(primary);
  const aiWarn = isAiWarning(primary);
  const { targetTime } = formatForecastWindow(primary.measured_at);

  const pendingOther: ForecastItem | null =
    pair.nox && !isAlreadyInRisk(pair.nox) && pair.nox.stage !== "판단 보류" && pair.nox.entry_prob_60m === null && primary.item !== "nox"
      ? "nox"
      : pair.sox && !isAlreadyInRisk(pair.sox) && pair.sox.stage !== "판단 보류" && pair.sox.entry_prob_60m === null && primary.item !== "sox"
        ? "sox"
        : null;

  return (
    <div
      className={styles.basicStrip}
      data-highlight={highlight ? "true" : undefined}
      data-state={already ? "already" : isHold ? "hold" : grade ? "active" : "pending"}
      role="region"
      aria-label="1시간 위험 진입 예측 요약"
    >
      <div className={styles.basicLeft}>
        <span className={styles.basicTag}>{itemName} 예측</span>

        {already ? (
          <span className={styles.alreadyText}>이미 위험 구간</span>
        ) : isHold ? (
          <span className={styles.holdText}>판단 보류 · {holdReasonLabel(primary.rule)}</span>
        ) : grade ? (
          <>
            {aiWarn && (
              <span
                className={styles.stageTag}
                data-stage="경고"
                data-ai-warning="true"
                title={aiWarningDescription(primary)}
              >
                경고 · AI 사전 예측
              </span>
            )}
            <span className={styles.basicLabel}>위험 진입</span>
            <span className={styles.gradeBadge} data-grade={grade}>
              {highlight && <span aria-hidden="true">⚠</span>}
              {grade}
            </span>
            <span className={styles.probSub}>
              {formatProbPct(primary.entry_prob_60m)} · {targetTime}까지
            </span>
          </>
        ) : (
          <span className={styles.pendingText}>{itemName} 예측 없음</span>
        )}

        {pendingOther && !grade && (
          <span className={styles.probSub}>
            · {pendingOther === "nox" ? "NOx" : "SOx"} 예측 없음
          </span>
        )}
      </div>

      {onExpand && (
        <button type="button" className={styles.expandHintBtn} onClick={onExpand}>
          {already || isHold ? "상세 →" : "요인 보기 →"}
        </button>
      )}
    </div>
  );
}

/** 반원(180°) 아크 게이지: 확률 막대 + 임계값 눈금 + 중앙 등급·확률 */
function RiskArcGauge({
  prob,
  threshold,
  grade,
}: {
  prob: number;
  threshold: number;
  grade: RiskGrade;
}) {
  const clampedProb = Math.min(1, Math.max(0, prob));
  const clampedThr = Math.min(0.95, Math.max(0.05, threshold));
  const cx = 100;
  const cy = 94;
  const r = 74;
  const arcLen = Math.PI * r;
  const dashOffset = arcLen * (1 - clampedProb);

  // 임계값 눈금 좌표 (왼쪽 180° = 0%, 오른쪽 0° = 100%)
  const thrAngle = Math.PI * (1 - clampedThr);
  const tx1 = cx + (r - 10) * Math.cos(thrAngle);
  const ty1 = cy - (r - 10) * Math.sin(thrAngle);
  const tx2 = cx + (r + 10) * Math.cos(thrAngle);
  const ty2 = cy - (r + 10) * Math.sin(thrAngle);

  const gradId = grade === "높음" ? "arc-high" : grade === "보통" ? "arc-mid" : "arc-low";

  return (
    <div className={styles.arcWrap} aria-label={`위험 진입 가능성 ${formatProbPct(prob)}, 등급 ${grade}, 진입 예측 기준 ${formatProbPct(threshold)}`}>
      <svg viewBox="0 0 200 116" className={styles.arcSvg} role="img" aria-hidden="true">
        <defs>
          <linearGradient id="arc-high" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#fb923c" />
            <stop offset="55%" stopColor="#ef4444" />
            <stop offset="100%" stopColor="#e11d74" />
          </linearGradient>
          <linearGradient id="arc-mid" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#facc15" />
            <stop offset="100%" stopColor="#fb923c" />
          </linearGradient>
          <linearGradient id="arc-low" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#22c55e" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
        </defs>

        {/* 배경 트랙 */}
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          className={styles.arcTrack}
          strokeWidth="13"
          strokeLinecap="round"
        />

        {/* 채워진 확률 아크 */}
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth="13"
          strokeLinecap="round"
          strokeDasharray={arcLen}
          strokeDashoffset={dashOffset}
          className={styles.arcFill}
        />

        {/* 임계값 마커 */}
        <line
          x1={tx1}
          y1={ty1}
          x2={tx2}
          y2={ty2}
          stroke="#facc15"
          strokeWidth="3"
          strokeLinecap="round"
        />

        {/* 중앙 등급 + 확률 */}
        <text x={cx} y={cy - 24} textAnchor="middle" className={styles.arcGradeText} data-grade={grade}>
          {grade}
        </text>
        <text x={cx} y={cy - 2} textAnchor="middle" className={styles.arcProbText}>
          가능성 {formatProbPct(prob)}
        </text>

        {/* 양 끝 눈금 */}
        <text x={cx - r} y={cy + 16} textAnchor="middle" className={styles.arcEndTick}>0%</text>
        <text x={cx + r} y={cy + 16} textAnchor="middle" className={styles.arcEndTick}>100%</text>
      </svg>

      <div className={styles.arcMeta}>
        <span className={styles.arcThrDot} aria-hidden="true" />
        <span>
          진입 예측 기준 <strong>{formatProbPct(threshold)}</strong>
          {prob >= threshold ? " 이상 · 진입 예상" : " 미만 · 기준 하회"}
        </span>
      </div>
    </div>
  );
}

interface ExpandedProps {
  pair: Record<ForecastItem, StackForecast | null>;
  primary: StackForecast | null;
  siteKey: string;
  /** 상위 추세 그래프(TrendChart)에 예상점이 통합돼 있을 때 중복 미니 그래프를 숨긴다 */
  hideChart?: boolean;
  status?: ForecastStatus;
  asOf?: string | null;
  /** 계산 시각(generated_at). 지연 판단 기준(없으면 as_of 150분) */
  generatedAt?: string | null;
  nowMs?: number;
}

export function ForecastExpandedAnalysis({
  pair,
  primary,
  siteKey,
  hideChart = false,
  status,
  asOf,
  generatedAt,
  nowMs,
}: ExpandedProps) {
  const defaultItem: ForecastItem = primary?.item ?? (pair.sox ? "sox" : "nox");
  const [selectedItem, setSelectedItem] = useState<ForecastItem>(defaultItem);
  const [tickNow, setTickNow] = useState<number>(() => nowMs ?? Date.now());
  const [predTipOpen, setPredTipOpen] = useState(false);
  const [partialTipOpen, setPartialTipOpen] = useState(false);

  useEffect(() => {
    if (nowMs !== undefined) {
      setTickNow(nowMs);
      return;
    }
    const id = window.setInterval(() => setTickNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [nowMs]);

  // 사업장/굴뚝이 바뀌면 대표 예측 항목으로 맞춤
  useEffect(() => {
    setSelectedItem(primary?.item ?? (pair.sox ? "sox" : "nox"));
    setPredTipOpen(false);
    setPartialTipOpen(false);
  }, [siteKey, primary?.item, pair.sox]);

  const active = pair[selectedItem] ?? primary;
  if (!active) {
    if (status === "loading") {
      return (
        <div className={styles.spotlightCard} data-tone="pending" role="status">
          <div className={styles.noticeBanner} data-tone="hold">
            <strong>불러오는 중…</strong>
            <span>최신 AI 예측 결과를 불러오고 있습니다.</span>
          </div>
        </div>
      );
    }
    if (status === "empty" || status === "error") {
      return (
        <div className={styles.spotlightCard} data-tone="pending" role="status">
          <div className={styles.noticeBanner} data-tone="hold">
            <strong>AI 예측 준비 중</strong>
            <span>예측 결과를 아직 받지 못했습니다. 잠시 뒤 자동으로 다시 시도합니다.</span>
          </div>
        </div>
      );
    }
    return (
      <div className={styles.spotlightCard} data-tone="pending">
        <div className={styles.noticeBanner} data-tone="hold">
          <strong>이 굴뚝의 AI 예측 없음</strong>
          <span>예측 대상 굴뚝이 준비되면 자동으로 채워집니다.</span>
        </div>
      </div>
    );
  }

  const effectiveAsOf = asOf ?? active.measured_at;
  const basisClock = formatForecastClock(effectiveAsOf);
  const canBeStale =
    status === "preview" ? nowMs !== undefined : asOf !== undefined || nowMs !== undefined;
  const stale = canBeStale && isForecastStale(generatedAt, effectiveAsOf, nowMs ?? tickNow);

  const win = formatForecastWindow(active.measured_at);
  const already = isAlreadyInRisk(active);
  const isHold = active.stage === "판단 보류";
  const grade = riskGradeOf(active);
  const highlight = isImminentRiskHighlight(active);
  const aiWarn = isAiWarning(active);
  const aiWarnDesc = aiWarn ? aiWarningDescription(active) : null;
  const activeItemLabel = active.item === "sox" ? "SOx" : "NOx";
  const deltaPp = predDelta(active);
  const deltaText = formatDeltaPp(deltaPp);
  const maxAbsShap = Math.max(0.2, ...active.shap_top3.map((f) => Math.abs(f.contribution)));

  const cardTone = already
    ? "already"
    : isHold
      ? "hold"
      : grade === "높음"
        ? "high"
        : grade === "보통"
          ? "medium"
          : grade === "낮음"
            ? "low"
            : "pending";

  const verdictHeadline = already
    ? `이미 위험 구간(${formatRatioPct(active.ratio_pct)})에 진입했습니다`
    : isHold
      ? `판단 보류 · ${holdReasonLabel(active.rule)}`
      : grade === "높음"
        ? `1시간 내 위험 구간(90%) 진입 예상`
        : grade === "보통"
          ? `상승 주의 · 위험 구간 근접 가능`
          : grade === "낮음"
            ? `1시간 내 위험 진입 가능성 낮음`
            : `${activeItemLabel} 예측 없음`;

  const verdictSub = already
    ? `${win.measuredLabel} 기준 이미 90% 이상이라 진입 가능성 대신 실시간 추세를 집중 관제합니다.`
    : isHold
      ? holdReasonDetail(active.rule)
      : aiWarnDesc
        ? aiWarnDesc
        : grade && active.entry_prob_60m !== null && active.threshold !== null
          ? `${win.targetTime}까지 ${activeItemLabel} 기준 90% 도달 가능성을 예측했습니다.`
          : `해당 항목의 1시간 예측이 연결되면 진입 가능성과 주요 요인이 자동으로 표시됩니다.`;

  return (
    <section
      className={styles.spotlightCard}
      data-tone={cardTone}
      aria-label="1시간 AI 예측 상세 분석"
    >
      {/* ── 상단 바: AI 배지 + 제목 + 시각 + NOx/SOx 빠른 전환 ── */}
      <div className={styles.spotlightTop}>
        <div className={styles.spotlightTitleGroup}>
          <span className={styles.aiChip}>
            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M8 1.2 9.6 5.6 14 7.2 9.6 8.8 8 13.2 6.4 8.8 2 7.2 6.4 5.6 8 1.2Z" />
            </svg>
            AI 1시간 예측
          </span>
          <span className={styles.windowBadge}>
            {!stale && basisClock ? `기준 ${basisClock} · ` : ""}
            {win.measuredTime} → {win.targetTime}
          </span>
        </div>

        {/* NOx · SOx 컴팩트 스위처 */}
        <div className={styles.itemSwitch} role="group" aria-label="예측 항목 전환">
          {(["nox", "sox"] as const).map((item) => {
            const row = pair[item];
            const label = item === "nox" ? "NOx" : "SOx";
            const isSel = active.item === item;
            const rowGrade = row ? riskGradeOf(row) : null;
            const rowHi = row ? isImminentRiskHighlight(row) : false;
            return (
              <button
                key={item}
                type="button"
                className={styles.itemSwitchBtn}
                data-active={isSel ? "true" : undefined}
                data-highlight={rowHi ? "true" : undefined}
                aria-pressed={isSel}
                disabled={!row}
                onClick={() => row && setSelectedItem(item)}
              >
                <span className={styles.itemDot} data-item={item} aria-hidden="true" />
                <span className={styles.switchName}>{label}</span>
                <span className={styles.switchVal}>
                  {row ? formatRatioPct(row.ratio_pct) : "—"}
                </span>
                {rowHi && <span className={styles.switchWarn} aria-label="위험 진입 예상">⚠</span>}
                {!rowHi && row && !rowGrade && !isAlreadyInRisk(row) && row.stage !== "판단 보류" && (
                  <span className={styles.switchPending}>예측 없음</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {stale && basisClock && (
        <div className={styles.staleBanner} role="status">
          <span aria-hidden="true">⚠</span>
          <span>AI 예측 지연 · 기준 {basisClock}</span>
        </div>
      )}

      {/* ── 핵심 임팩트 히어로 영역: 좌측 판정 + 변화폭, 우측 반원 아크 게이지 ── */}
      <div className={styles.heroBox} data-has-gauge={!already && !isHold && grade ? "true" : undefined}>
        <div className={styles.heroLeft}>
          <div className={styles.verdictRow}>
            {highlight && <span className={styles.verdictPulseDot} aria-hidden="true" />}
            <span className={styles.verdictItemTag} data-item={active.item}>
              {activeItemLabel}
            </span>
            <span
              className={styles.stageTag}
              data-stage={active.stage}
              data-ai-warning={aiWarn ? "true" : undefined}
              title={aiWarnDesc ?? undefined}
            >
              {aiWarn ? "경고 · AI 사전 예측" : `현재 ${active.stage}`}
            </span>
            {!already && !isHold && grade && active.history_cohort === "partial" && (
              <span className={styles.partialChip}>
                <span>짧은 이력 모델</span>
                <button
                  type="button"
                  className={styles.infoIconBtn}
                  aria-label="짧은 이력 모델 설명"
                  aria-expanded={partialTipOpen}
                  title="최근 측정 기록이 짧아 이력 일부만으로 학습한 모델이 예측했습니다."
                  onClick={() => setPartialTipOpen((v) => !v)}
                >
                  i
                </button>
              </span>
            )}
          </div>

          {partialTipOpen && (
            <p className={styles.inlineTipNote} role="tooltip">
              최근 측정 기록이 짧아 이력 일부만으로 학습한 모델이 예측했습니다.
            </p>
          )}

          <h4 className={styles.verdictHeadline} data-tone={cardTone}>
            {verdictHeadline}
          </h4>

          {/* 현재 → 1시간 뒤 예상 비율 대형 숫자 비교 */}
          <div className={styles.trajectoryRow}>
            <div className={styles.trajBlock}>
              <span className={styles.trajLabel}>현재 ({win.measuredTime})</span>
              <strong className={styles.trajCurrent}>{formatRatioPct(active.ratio_pct)}</strong>
            </div>

            {active.pred_ratio_60m !== null && (
              <>
                <span className={styles.trajArrow} aria-hidden="true">→</span>
                <div className={styles.trajBlock}>
                  <span className={styles.trajLabel}>
                    <span>1시간 뒤 ({win.targetTime})</span>
                    <button
                      type="button"
                      className={styles.infoIconBtn}
                      aria-label="60분 뒤 예상 비율 설명"
                      aria-expanded={predTipOpen}
                      title="AI 회귀 모델이 예상한 60분 뒤 비율입니다. 참고값이며 단계 판정에는 쓰지 않습니다."
                      onClick={() => setPredTipOpen((v) => !v)}
                    >
                      i
                    </button>
                  </span>
                  <strong
                    className={styles.trajPred}
                    data-danger={active.pred_ratio_60m >= 90 ? "true" : undefined}
                  >
                    {formatRatioPct(active.pred_ratio_60m)}
                  </strong>
                </div>
                {deltaText && (
                  <span
                    className={styles.deltaPill}
                    data-dir={deltaPp !== null && deltaPp > 0 ? "up" : deltaPp !== null && deltaPp < 0 ? "down" : "flat"}
                  >
                    {deltaPp !== null && deltaPp > 0 ? "▲ " : deltaPp !== null && deltaPp < 0 ? "▼ " : ""}
                    {deltaText}
                  </span>
                )}
              </>
            )}
          </div>

          {predTipOpen && (
            <p className={styles.inlineTipNote} role="tooltip">
              AI 회귀 모델이 예상한 60분 뒤 비율입니다. 참고값이며 단계 판정에는 쓰지 않습니다.
            </p>
          )}

          <p className={styles.verdictDesc}>{verdictSub}</p>
        </div>

        {/* 우측: 반원 아크 게이지 (이미 위험/보류/예측 없음이 아닐 때) */}
        {!already && !isHold && grade && active.entry_prob_60m !== null && active.threshold !== null && (
          <div className={styles.heroRight}>
            <RiskArcGauge
              prob={active.entry_prob_60m}
              threshold={active.threshold}
              grade={grade}
            />
          </div>
        )}
      </div>

      {/* 상위 TrendChart가 없는 단독 사용 시에만 미니 그래프 표시 */}
      {!hideChart && (
        <div className={styles.analysisBlock}>
          <div className={styles.blockHead}>
            <h5 className={styles.blockTitle}>최근 3시간 비율 · 1시간 뒤 예상 ({activeItemLabel})</h5>
            <span className={styles.blockMeta}>{win.measuredLabel}</span>
          </div>
          <ForecastChart row={active} large />
        </div>
      )}

      {/* ── 왜 이렇게 예측했나 (SHAP 상위 3개 요인, log-odds이므로 % 금지) ── */}
      {!already && !isHold && grade && active.shap_top3.length > 0 && (
        <div className={styles.shapSection}>
          <div className={styles.shapSectionHead}>
            <div className={styles.shapTitleWrap}>
              <h5 className={styles.blockTitle}>왜 이렇게 예측했나</h5>
              <span className={styles.blockMeta}>영향 큰 요인 상위 3개</span>
            </div>
            <div className={styles.shapLegend} aria-hidden="true">
              <span className={styles.shapDirSafe}>내림 ▼</span>
              <span className={styles.shapLegendSep}>|</span>
              <span className={styles.shapDirRisk}>올림 ▲</span>
            </div>
          </div>

          <div className={styles.shapCards}>
            {active.shap_top3.slice(0, 3).map((factor, idx) => {
              const isRisk = factor.contribution >= 0;
              const halfPct = Math.min(48, Math.max(8, (Math.abs(factor.contribution) / maxAbsShap) * 48));
              return (
                <div key={`${factor.feature}-${idx}`} className={styles.shapItem} data-dir={isRisk ? "risk" : "safe"}>
                  <div className={styles.shapTopRow}>
                    <span className={styles.shapRank}>{idx + 1}</span>
                    <span className={styles.shapName}>{getFeatureLabel(factor.feature)}</span>
                    {formatFactorValue(factor.feature, factor.value, factor.value_unit) && (
                      <strong className={styles.shapMetric}>
                        {formatFactorValue(factor.feature, factor.value, factor.value_unit)}
                      </strong>
                    )}
                    <span className={styles.shapDirChip} data-dir={isRisk ? "risk" : "safe"}>
                      {isRisk ? "올림 ▲" : "내림 ▼"}
                    </span>
                  </div>

                  <div className={styles.shapBarTrack} aria-hidden="true">
                    <div className={styles.shapZero} />
                    <div
                      className={styles.shapBar}
                      data-dir={isRisk ? "risk" : "safe"}
                      style={{ width: `${halfPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── 하단: 지난 예측 검증 한 줄 ── */}
      {active.last_outcome && (
        <div className={styles.outcomeFooter}>
          <span className={styles.outcomeLabel}>
            <span className={styles.outcomeDot} data-result={active.last_outcome.result} aria-hidden="true" />
            60분 전 예측: {OUTCOME_LABEL[active.last_outcome.result]} · 실제 최고{" "}
            {formatRatioPct(active.last_outcome.actual_max_ratio)}
          </span>
          <span className={styles.outcomeBadge} data-result={active.last_outcome.result}>
            {active.last_outcome.result === "맞춤"
              ? `✓ ${OUTCOME_LABEL["맞춤"]}`
              : active.last_outcome.result === "헛경보"
                ? `⚠ ${OUTCOME_LABEL["헛경보"]}`
                : `✕ ${OUTCOME_LABEL["놓침"]}`}
          </span>
        </div>
      )}
    </section>
  );
}
