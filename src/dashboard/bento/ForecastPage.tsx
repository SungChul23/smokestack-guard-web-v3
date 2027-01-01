// AI 사전 예측 메뉴(12-08). 경고 메뉴가 "측정이 말하는 지금"이라면 여기는 "모델이 본 60분 뒤"다.
// 실측 단계는 넣지 않는다. 굴뚝을 누르면 상세 팝업(지금 + 24시간 + AI 카드)이 열린다.
import { useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { formatFactorValue, getFeatureLabel } from "../../forecast/featureLabels";
import { formatForecastWindow, formatProbPct, formatRatioPct } from "../../forecast/forecastLogic";
import { OUTCOME_LABEL, type ForecastStatus, type StackForecast } from "../../forecast/types";
import { useOptionalTheme } from "../../theme/theme";
import {
  buildForecastStackRows,
  countForecastFilters,
  filterForecastRows,
  filterRowsByOutcome,
  summarizeLastOutcomes,
  type ForecastPageFilter,
  type OutcomeFilter,
  type ForecastStackRow,
} from "./forecastPageLogic";
import styles from "./BentoDashboard.module.css";
import fp from "./ForecastPage.module.css";

const FILTERS: ReadonlyArray<{ key: ForecastPageFilter; label: string; hint: string }> = [
  { key: "entry", label: "진입 예상", hint: "AI가 60분 안 기준의 90% 진입을 예측한 굴뚝(AI 사전 예측)" },
  { key: "likely", label: "가능성 높음·보통", hint: "진입 예상 + 진입 가능성이 임계값의 절반 이상인 굴뚝" },
];

const ITEM_LABEL = { nox: "NOx", sox: "SOx" } as const;

// 12-10: 맞춤은 뺐다. 확인할 건 틀린 예측(놓침·오경보)이다
const OUTCOME_FILTERS: ReadonlyArray<OutcomeFilter> = ["놓침", "헛경보"];
const OUTCOME_EMPTY: Record<OutcomeFilter, string> = {
  맞춤: "60분 전 예측이 맞은 굴뚝이 없습니다.",
  놓침: "60분 전 예측이 놓친 굴뚝이 없습니다.",
  헛경보: "60분 전 예측이 오경보였던 굴뚝이 없습니다.",
};

export interface ForecastPageProps {
  forecasts: readonly StackForecast[];
  forecastStatus?: ForecastStatus;
  /** 계산이 두 번 넘게 밀렸다 */
  stale: boolean;
  onOpen: (siteId: string, stackNo: string, el: HTMLElement) => void;
  renderStar: (siteId: string, name: string) => ReactNode;
  /** 목록 위 안내(기록 재생의 "예시 데이터" 표시) */
  notice?: ReactNode;
}

function TopReason({ fc }: { fc: StackForecast }) {
  const top = fc.shap_top3[0];
  if (!top) return <span className={fp.muted}>—</span>;
  const up = top.contribution >= 0;
  const val = formatFactorValue(top.feature, top.value, top.value_unit);
  return (
    <span className={fp.reason} title={fc.shap_top3.map((f) => getFeatureLabel(f.feature)).join(" · ")}>
      <span className={up ? fp.reasonUp : fp.reasonDown} aria-label={up ? "올림" : "내림"}>
        {up ? "▲" : "▼"}
      </span>
      <span className={fp.reasonText}>
        {getFeatureLabel(top.feature)}
        {val && <span className={fp.muted}> {val}</span>}
      </span>
      {fc.shap_top3.length > 1 && <span className={fp.muted}>+{fc.shap_top3.length - 1}</span>}
    </span>
  );
}

function ProbCell({ row }: { row: ForecastStackRow }) {
  if (row.alreadyInRisk && row.prob === null) {
    return <span className={fp.muted}>이미 90% 이상</span>;
  }
  if (row.prob === null) {
    return <span className={fp.muted}>{row.primary.stage === "판단 보류" ? "판단 보류" : "준비 중"}</span>;
  }
  const pct = Math.round(row.prob * 100);
  return (
    <span className={fp.prob}>
      <span className={fp.probBar} aria-hidden="true">
        <span style={{ width: `${Math.min(100, pct)}%` }} data-entry={row.entry ? "1" : undefined} />
      </span>
      <strong>{formatProbPct(row.prob)}</strong>
      {row.grade && (
        <span className={styles.gradeBadge} data-grade={row.grade}>
          {row.grade}
        </span>
      )}
    </span>
  );
}

function OutcomeTag({ fc }: { fc: StackForecast }) {
  const o = fc.last_outcome;
  if (!o) return <span className={fp.muted}>—</span>;
  return (
    <span className={fp.outcome} data-result={o.result} title={`60분 전 ${o.predicted_entry ? "진입 예측" : "진입 안 함"}`}>
      {OUTCOME_LABEL[o.result]}
    </span>
  );
}

export default function ForecastPage({ forecasts, forecastStatus, stale, onOpen, renderStar, notice }: ForecastPageProps) {
  const reduced = useReducedMotion();
  const theme = useOptionalTheme();
  const skipMotion = Boolean(reduced) || (theme ? !theme.effectsEnabled : false);
  const [filter, setFilter] = useState<ForecastPageFilter>("entry");
  const [query, setQuery] = useState("");
  // 채점 칩을 누르면 그 결과만 본다. 다시 누르거나 위 필터를 누르면 풀린다
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter | null>(null);

  const rows = useMemo(() => buildForecastStackRows(forecasts), [forecasts]);
  const counts = useMemo(() => countForecastFilters(rows), [rows]);
  const outcomes = useMemo(() => summarizeLastOutcomes(forecasts), [forecasts]);
  const visible = useMemo(
    () => (outcomeFilter ? filterRowsByOutcome(rows, outcomeFilter, query) : filterForecastRows(rows, filter, query)),
    [rows, filter, query, outcomeFilter],
  );
  const windowText = forecasts[0] ? formatForecastWindow(forecasts[0].measured_at) : null;
  const scored = outcomes.맞춤 + outcomes.놓침 + outcomes.헛경보;

  const notReady = forecastStatus === "loading" || forecastStatus === "empty" || forecastStatus === "error";

  return (
    <div className={`${styles.bentoCard} ${fp.page}`} data-tour="forecast-view">
      {notice}
      <div className={fp.head} data-tour="forecast-toolbar">
        <div>
          <h1 className={styles.heroTitle}>
            <span className={fp.titleDot} aria-hidden="true" />
            AI 사전 예측
          </h1>
          <span className={styles.cardSub}>
            {windowText
              ? `${windowText.measuredTime} 측정 기준 → ${windowText.targetTime}까지 기준의 90%에 들어설지 모델이 본 결과`
              : "모델이 본 60분 뒤"}
            {stale && <span className={fp.staleTag}>AI 예측 지연</span>}
          </span>
        </div>

        {scored > 0 && (
          <div className={fp.outcomeSummary} role="group" aria-label="60분 전 예측 채점 (누르면 걸러 봄)">
            <span className={fp.outcomeSummaryLabel}>60분 전 예측 채점</span>
            {OUTCOME_FILTERS.map((r) => {
              const active = outcomeFilter === r;
              return (
                <button
                  key={r}
                  type="button"
                  className={fp.outcome}
                  data-result={r}
                  aria-pressed={active}
                  title={active ? "다시 누르면 필터를 풉니다" : `${OUTCOME_LABEL[r]}인 예측만 보기`}
                  onClick={() => setOutcomeFilter(active ? null : r)}
                >
                  <span>{OUTCOME_LABEL[r]}</span>{" "}
                  <span className={fp.outcomeCount}>{outcomes[r]}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className={fp.toolbar}>
        <div className={styles.alertFilterBar} role="group" aria-label="AI 예측 필터">
          {FILTERS.map((f) => {
            const active = outcomeFilter === null && filter === f.key;
            return (
              <motion.button
                key={f.key}
                type="button"
                className={styles.alertFilterBtn}
                aria-pressed={active}
                title={f.hint}
                whileHover={skipMotion ? undefined : { y: -1 }}
                whileTap={skipMotion ? undefined : { scale: 0.97 }}
                onClick={() => {
                  setFilter(f.key);
                  setOutcomeFilter(null);
                }}
              >
                {active && (
                  <motion.span
                    layoutId="forecast-filter-active"
                    className={`${styles.alertFilterActiveBg} ${fp.activeBg}`}
                    transition={
                      skipMotion ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 32 }
                    }
                  />
                )}
                <span className={styles.alertFilterInner}>
                  <span
                    className={styles.alertFilterDot}
                    style={{ background: "var(--ai-blue, #4C9AFF)" }}
                    aria-hidden="true"
                  />
                  <span>{f.label}</span>
                  <span className={styles.alertFilterCount}>{counts[f.key]}</span>
                </span>
              </motion.button>
            );
          })}
        </div>
        <div className={styles.searchInputBox}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            aria-label="AI 예측 검색"
            placeholder="사업장명 · 지역 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`forecast-list-${outcomeFilter ?? filter}`}
          className={fp.listMotion}
          initial={skipMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={skipMotion ? undefined : { opacity: 0, y: -4 }}
          transition={{ duration: skipMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
        >
          {notReady && rows.length === 0 ? (
            <p className={fp.empty} role="status">
              {forecastStatus === "loading" ? "AI 예측을 불러오는 중입니다." : "AI 예측 준비 중입니다."}
            </p>
          ) : visible.length === 0 ? (
            <p className={fp.empty} role="status">
              {query.trim()
                ? `'${query.trim()}'에 맞는 굴뚝이 없습니다. 다른 사업장은 추세 분석에서 볼 수 있습니다.`
                : outcomeFilter
                  ? OUTCOME_EMPTY[outcomeFilter]
                  : filter === "entry"
                  ? "지금은 60분 안 진입이 예상되는 굴뚝이 없습니다."
                  : "지금은 진입 가능성이 높거나 보통인 굴뚝이 없습니다."}
            </p>
          ) : (
            <div className={fp.list} role="list" aria-label="AI 사전 예측 목록">
              <div className={fp.listHead} aria-hidden="true">
                <span>사업장 / 굴뚝</span>
                <span>물질 · 지금</span>
                <span>60분 안 90% 진입 가능성</span>
                <span>60분 뒤 예상</span>
                <span>판단 근거 1위</span>
                <span>직전 예측</span>
                <span />
              </div>
              {visible.map((row) => {
                const fc = row.primary;
                return (
                  <div key={row.key} className={fp.row} role="listitem" data-entry={row.entry ? "1" : undefined}>
                    <button type="button" className={fp.rowMain} onClick={(e) => onOpen(row.siteId, row.stackNo, e.currentTarget)}>
                      <span className={fp.site}>
                        <strong>{row.name}</strong>
                        <small>
                          {row.region} · 굴뚝 {row.stackNo}
                        </small>
                      </span>
                      <span className={fp.now}>
                        <span style={{ color: `var(--${fc.item})`, fontWeight: 700 }}>{ITEM_LABEL[fc.item]}</span>{" "}
                        {formatRatioPct(fc.ratio_pct)}
                      </span>
                      <ProbCell row={row} />
                      <span className={fp.pred}>
                        {fc.pred_ratio_60m !== null ? formatRatioPct(fc.pred_ratio_60m) : <span className={fp.muted}>—</span>}
                      </span>
                      <TopReason fc={fc} />
                      <OutcomeTag fc={fc} />
                    </button>
                    <span className={fp.star}>{renderStar(row.siteId, row.name)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      <p className={fp.foot}>
        진입 가능성은 분류 모델, 60분 뒤 예상은 회귀 모델 값입니다. 회귀 예상은 참고값이며 판정에는 쓰지 않습니다. 측정 단계는 '경고' 메뉴에서 봅니다.
      </p>
    </div>
  );
}
