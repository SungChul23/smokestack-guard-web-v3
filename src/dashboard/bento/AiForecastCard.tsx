// ML 60분 뒤 위험 구간 진입 예측 & SHAP Top 3 기여도 분석 카드
// 굴뚝 상세 오버레이와 추세 분석 페이지에서 동일한 고임팩트 ML 예측 UI를 공유한다.
import { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  featureLabel,
  formatDeltaPp,
  formatFeatureValue,
  formatRatioPct,
  holdReasonLabel,
  isAlreadyInRisk,
  isImminentRiskHighlight,
  predDelta,
  riskGradeOf,
} from "../../forecast/forecastLogic";
import type { StackForecast } from "../../forecast/types";
import styles from "./BentoDashboard.module.css";

interface AiForecastCardProps {
  siteKey: string;
  forecastPair: { nox: StackForecast | null; sox: StackForecast | null };
  /** 예측 데이터가 없는 굴뚝에서 빈 안내 카드를 표시할지 여부 */
  showEmptyState?: boolean;
}

export default function AiForecastCard({
  siteKey,
  forecastPair,
  showEmptyState = false,
}: AiForecastCardProps) {
  const reduced = useReducedMotion();
  const [selectedItem, setSelectedItem] = useState<"nox" | "sox" | null>(null);

  useEffect(() => {
    setSelectedItem(null);
  }, [siteKey]);

  const primaryForecast = useMemo(() => {
    const { nox, sox } = forecastPair;
    if (selectedItem === "nox" && nox) return nox;
    if (selectedItem === "sox" && sox) return sox;
    if (sox && isImminentRiskHighlight(sox)) return sox;
    if (nox && isImminentRiskHighlight(nox)) return nox;
    if (sox && sox.shap_top3.length > 0) return sox;
    if (nox && nox.shap_top3.length > 0) return nox;
    return sox ?? nox;
  }, [forecastPair, selectedItem]);

  if (!primaryForecast) {
    if (!showEmptyState) return null;
    return (
      <section className={styles.aiHeroCard} aria-label="ML 60분 뒤 위험 구간 진입 예측">
        <div className={styles.aiHeroTop}>
          <div className={styles.aiEyebrowRow}>
            <span className={styles.aiBadgePill}>
              <span className={styles.aiPulseDot} aria-hidden="true" />
              ML 선제 예측 · 60분 후
            </span>
            <h3 className={styles.aiHeroTitle}>60분 뒤 위험 구간 진입 예측</h3>
          </div>
        </div>
        <div className={styles.aiOutcomeStrip}>
          <span>현재 선택한 굴뚝은 ML 예측 산출 대기 중이거나 최근 실측 이력이 부족합니다.</span>
          <span className={styles.gradeBadge}>준비 중</span>
        </div>
      </section>
    );
  }

  const fc = primaryForecast;
  const g = riskGradeOf(fc);
  const delta = predDelta(fc);
  const alreadyRisk = isAlreadyInRisk(fc);
  const maxAbsContrib = Math.max(
    ...fc.shap_top3.map((x) => Math.abs(x.contribution)),
    0.001,
  );
  const itemColor = fc.item === "sox" ? "var(--sox)" : "var(--nox)";
  const predColor =
    fc.pred_ratio_60m === null
      ? "var(--text)"
      : fc.pred_ratio_60m >= 90
        ? "#ff6b57"
        : fc.pred_ratio_60m >= 80
          ? "var(--lv-warn)"
          : "var(--accent)";

  return (
    <section className={styles.aiHeroCard} aria-label="AI 60분 뒤 위험 구간 진입 예측">
      <div className={styles.aiHeroTop}>
        <div className={styles.aiEyebrowRow}>
          <span className={styles.aiBadgePill}>
            <span className={styles.aiPulseDot} aria-hidden="true" />
            ML 선제 예측 · 60분 후
          </span>
          <h3 className={styles.aiHeroTitle}>60분 뒤 위험 구간 진입 예측</h3>
        </div>

        {forecastPair.nox && forecastPair.sox && (
          <div className={styles.aiItemSwitch} role="group" aria-label="AI 예측 물질 선택">
            {(["nox", "sox"] as const).map((it) => (
              <button
                key={it}
                type="button"
                className={styles.aiItemBtn}
                aria-pressed={fc.item === it}
                onClick={() => setSelectedItem(it)}
              >
                <span
                  className={styles.pollutantDot}
                  style={{ background: it === "nox" ? "var(--nox)" : "var(--sox)" }}
                />
                {it.toUpperCase()}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 현재 실측 → 60분 뒤 ML 예상 배너 */}
      <div className={styles.aiSummaryBanner}>
        <div className={styles.aiFlowMetric}>
          <div className={styles.aiStatBlock}>
            <span className={styles.aiStatLabel} style={{ color: itemColor }}>
              현재 실측 ({fc.item.toUpperCase()}) · {fc.stage}
            </span>
            <span className={styles.aiStatNum}>{formatRatioPct(fc.ratio_pct)}</span>
          </div>

          <div className={styles.aiArrowBadge}>
            <span>ML +60분 →</span>
            {delta !== null && <span>{formatDeltaPp(delta)}</span>}
          </div>

          <div className={styles.aiStatBlock}>
            <span className={styles.aiStatLabel}>60분 뒤 ML 예상 비율</span>
            <span className={styles.aiStatNum} style={{ color: predColor }}>
              {fc.pred_ratio_60m !== null
                ? formatRatioPct(fc.pred_ratio_60m)
                : alreadyRisk
                  ? "위험 유지"
                  : "산출 중"}
            </span>
          </div>
        </div>

        <div className={styles.aiGradeHero}>
          {alreadyRisk ? (
            <span className={styles.aiGradeHeroPill} data-grade="높음">
              이미 위험 구간
            </span>
          ) : fc.stage === "판단 보류" ? (
            <span className={styles.aiGradeHeroPill}>{holdReasonLabel(fc.rule)}</span>
          ) : g ? (
            <span className={styles.aiGradeHeroPill} data-grade={g}>
              진입 위험 · {g}
            </span>
          ) : (
            <span className={styles.aiGradeHeroPill}>예측 준비 중</span>
          )}
          <span className={styles.cardSub}>법정 위험 기준 90% 도달 예측</span>
        </div>
      </div>

      {/* SHAP Top 3 기여도 시각화 */}
      {fc.shap_top3.length > 0 && (
        <div className={styles.shapSection}>
          <div className={styles.shapHead}>
            <span className={styles.shapHeading}>
              ML 모델이 이렇게 예측한 핵심 근거 (SHAP Top 3)
            </span>
            <span className={styles.shapLegend}>
              <span style={{ color: "#ff6b57" }}>▲ 위험 쪽 기여</span>
              <span style={{ color: "var(--accent)" }}>▼ 안전 쪽 기여</span>
            </span>
          </div>

          <div className={styles.shapList}>
            {fc.shap_top3.map((f, idx) => {
              const dir = f.contribution >= 0 ? "risk" : "safe";
              const pct = Math.max(
                16,
                Math.min(100, Math.round((Math.abs(f.contribution) / maxAbsContrib) * 100)),
              );
              return (
                <div key={f.feature} className={styles.shapCard} data-dir={dir}>
                  <div className={styles.shapCardTop}>
                    <div className={styles.shapTitleGroup}>
                      <span className={styles.shapRank}>#{idx + 1}</span>
                      <span className={styles.shapFeatureName}>{featureLabel(f.feature)}</span>
                    </div>
                    <div className={styles.shapMetricGroup}>
                      <span className={styles.shapValueText}>
                        {formatFeatureValue(f.value, f.value_unit)}
                      </span>
                      <span className={styles.shapDirTag} data-dir={dir}>
                        {dir === "risk" ? "▲ 위험 쪽" : "▼ 안전 쪽"}
                      </span>
                    </div>
                  </div>
                  <div className={styles.shapBarTrack} aria-hidden="true">
                    <motion.div
                      className={styles.shapBarFill}
                      data-dir={dir}
                      initial={reduced ? { width: `${pct}%` } : { width: "0%" }}
                      animate={{ width: `${pct}%` }}
                      transition={{
                        duration: reduced ? 0 : 0.65,
                        delay: reduced ? 0 : idx * 0.08,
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

      {/* 직전 ML 예측 검증 결과 */}
      {fc.last_outcome && (
        <div className={styles.aiOutcomeStrip}>
          <span>
            직전 예측 검증:{" "}
            <strong>{fc.last_outcome.predicted_entry ? "위험 진입 예상" : "진입 안 함"}</strong> →
            실제 최고 <strong>{formatRatioPct(fc.last_outcome.actual_max_ratio)}</strong>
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
            {fc.last_outcome.result}
          </span>
        </div>
      )}
    </section>
  );
}
