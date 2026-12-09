import {
  OUTCOME_LABEL,
  type ForecastItem,
  type ForecastOutcome,
  type ForecastSummary,
  type RiskGrade,
  type StackForecast,
} from "./types";

/** SHAP 요인 코드 → 한국어 라벨 */
export const FEATURE_LABELS: Readonly<Record<string, string>> = {
  ratio_pct: "측정 비율",
  headroom_pct: "기준까지 여유",
  ratio_lag_30m: "30분 전 비율",
  ratio_lag_60m: "60분 전 비율",
  ratio_lag_90m: "90분 전 비율",
  ratio_lag_120m: "120분 전 비율",
  ratio_lag_150m: "150분 전 비율",
  ratio_diff_30m: "30분 변화",
  ratio_diff_60m: "60분 변화",
  ratio_acceleration: "변화 가속",
  ratio_rolling_mean_1h: "최근 1시간 평균",
  ratio_rolling_mean_3h: "최근 3시간 평균",
  ratio_rolling_std_3h: "최근 3시간 변동",
  ratio_rolling_max_3h: "최근 3시간 최고",
  ratio_range_3h: "최근 3시간 폭",
  ratio_slope_3h: "3시간 추세",
  rise_count_3h: "3시간 상승 횟수",
  hour_sin: "시간대",
  hour_cos: "시간대",
  month_sin: "계절",
  month_cos: "계절",
  day_of_week: "요일",
};

export function featureLabel(feature: string): string {
  return FEATURE_LABELS[feature] ?? feature;
}

export function holdReasonLabel(rule: string): string {
  switch (rule) {
    case "observation_invalid":
    case "status_not_ok":
      return "측정 이상";
    case "insufficient_history":
      return "이력 부족";
    case "comm_error":
      return "통신 불량";
    default:
      return "판단 보류";
  }
}

export function holdReasonDetail(rule: string): string {
  switch (rule) {
    case "observation_invalid":
    case "status_not_ok":
      return "계측기 점검·교정·미수신 등으로 측정값이 정상이 아니어서 판정과 1시간 뒤 예측을 보류했습니다.";
    case "insufficient_history":
      return "최근 3시간 유효 이력이 부족해 1시간 뒤 위험 진입 여부를 산출할 수 없습니다.";
    case "comm_error":
      return "측정소 통신 지연·누락이 감지되어 판단을 보류했습니다.";
    default:
      return "유효 데이터 조건을 충족하지 못해 판단을 보류했습니다.";
  }
}

/** 현재 비율이 90% 이상(위험·초과)인지 여부 — 이미 위험 구간이면 진입 확률·SHAP을 표시하지 않는다 */
export function isAlreadyInRisk(row: StackForecast): boolean {
  if (row.stage === "위험" || row.stage === "초과") return true;
  return row.ratio_pct !== null && Number.isFinite(row.ratio_pct) && row.ratio_pct >= 90;
}

/** 모델 분류 임계값 이상으로 60분 내 위험(90%) 진입이 예측되는지 여부 (이미 위험 구간 제외) */
export function isRiskPredicted(row: StackForecast): boolean {
  if (row.stage === "판단 보류" || isAlreadyInRisk(row)) return false;
  if (row.entry_prob_60m === null || row.threshold === null) return false;
  return row.entry_prob_60m >= row.threshold;
}

/** AI 분류 모델의 진입 예측(rule === "model_entry")으로 경고 단계가 된 경우 */
export function isAiWarning(row: StackForecast): boolean {
  return row.rule === "model_entry";
}

/** AI 예측으로 경고 단계가 된 굴뚝의 상세 설명 문구 */
export function aiWarningDescription(row: StackForecast): string {
  return `지금 ${formatRatioPct(row.ratio_pct)}지만 AI가 60분 안에 기준의 90% 진입을 예측했습니다`;
}

/**
 * 지도·목록·상단 요약 강조 대상(AI 사전 예측):
 * v2 규칙에서 AI가 60분 안 위험 구간(90%) 진입을 예측해 경고로 올린 굴뚝(`rule === "model_entry"`)을
 * 비율 구간과 관계없이 모두 포함한다. 옛 데이터(stage가 정상·주의로 남은 레코드)도 함께 호환한다.
 */
export function isImminentRiskHighlight(row: StackForecast): boolean {
  if (row.rule === "model_entry") return true;
  if (row.stage !== "정상" && row.stage !== "주의") return false;
  return isRiskPredicted(row);
}

/** 굴뚝 고유 키(site_id:stack_no 우선, 없으면 stack_key 또는 시설명:굴뚝번호) */
function forecastStackKey(row: StackForecast): string {
  if (row.site_id) return `${row.site_id}:${row.stack_no}`;
  return row.stack_key || `${row.facility_name}:${row.stack_no}`;
}

const RISK_GRADE_RANK: Record<RiskGrade, number> = {
  낮음: 1,
  보통: 2,
  높음: 3,
};

/**
 * 지금 90% 미만 굴뚝의 60분 안 진입 가능성 등급(높음·보통·낮음)을 굴뚝 단위로 집계한다.
 * - 이미 위험·초과(>=90%)이거나 판단 보류인 굴뚝은 제외한다.
 * - 같은 굴뚝의 NOx·SOx 중 더 높은 등급 1개만 센다.
 */
export function summarizeRiskGradesByStack(rows: readonly StackForecast[]): {
  high: number;
  mid: number;
  low: number;
} {
  const alreadyRiskStacks = new Set<string>();
  for (const r of rows) {
    if (isAlreadyInRisk(r)) {
      alreadyRiskStacks.add(forecastStackKey(r));
    }
  }

  const bestByStack = new Map<string, RiskGrade>();
  for (const r of rows) {
    const key = forecastStackKey(r);
    if (alreadyRiskStacks.has(key)) continue;
    const g = riskGradeOf(r);
    if (!g) continue;
    const prev = bestByStack.get(key);
    if (!prev || RISK_GRADE_RANK[g] > RISK_GRADE_RANK[prev]) {
      bestByStack.set(key, g);
    }
  }

  let high = 0;
  let mid = 0;
  let low = 0;
  for (const g of bestByStack.values()) {
    if (g === "높음") high += 1;
    else if (g === "보통") mid += 1;
    else low += 1;
  }
  return { high, mid, low };
}

/**
 * 위험 진입 예측 등급 (등급이 주, 퍼센트가 보조).
 * 임계값 이상이면 "높음", 임계값의 50% 이상이면 "보통", 그 아래는 "낮음".
 * 이미 위험 구간·판단 보류·예측 null이면 null 반환.
 */
export function riskGradeOf(row: StackForecast): RiskGrade | null {
  if (row.stage === "판단 보류" || isAlreadyInRisk(row)) return null;
  if (row.entry_prob_60m === null || row.threshold === null) return null;
  if (row.entry_prob_60m >= row.threshold) return "높음";
  if (row.entry_prob_60m >= row.threshold * 0.5) return "보통";
  return "낮음";
}

/** 비율: 소수 1자리 (예: 45.0%) */
export function formatRatioPct(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return "—";
  return `${val.toFixed(1)}%`;
}

/** 확률: 정수 % (예: 40%, 0%) */
export function formatProbPct(prob: number | null): string {
  if (prob === null || !Number.isFinite(prob)) return "—";
  return `${Math.round(prob * 100)}%`;
}

/** 예상 비율 - 측정 비율 차이(%p) */
export function predDelta(row: StackForecast): number | null {
  if (row.pred_ratio_60m === null || row.ratio_pct === null) return null;
  return row.pred_ratio_60m - row.ratio_pct;
}

/** 차이를 %p 단위로 포맷 (예: "+4.4%p", "-6.6%p") */
export function formatDeltaPp(delta: number | null): string {
  if (delta === null || !Number.isFinite(delta)) return "";
  if (Math.abs(delta) < 0.05) return "0.0%p";
  const sign = delta > 0 ? "+" : "-";
  return `${sign}${Math.abs(delta).toFixed(1)}%p`;
}

export function formatFeatureValue(value: number, unit: string): string {
  if (!Number.isFinite(value)) return "—";
  if (unit === "회" || unit === "요일") return `${Math.round(value)}${unit}`;
  if (unit === "%p" || unit === "%p/h") {
    const sign = value > 0 ? "+" : "";
    return `${sign}${value.toFixed(1)}${unit}`;
  }
  if (unit === "%") return `${value.toFixed(1)}%`;
  return unit ? `${value.toFixed(1)} ${unit}` : `${value.toFixed(1)}`;
}

/** "2026-12-01T16:30:00" → "16:30" & +60분 "17:30" */
export function formatForecastWindow(measuredAt: string): {
  measuredTime: string;
  targetTime: string;
  measuredLabel: string;
} {
  const m = measuredAt.match(/T(\d{2}):(\d{2})/);
  if (!m) {
    return { measuredTime: "--:--", targetTime: "--:--", measuredLabel: "측정 시각 없음" };
  }
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  const totalMin = (hh * 60 + mm + 60) % (24 * 60);
  const tH = String(Math.floor(totalMin / 60)).padStart(2, "0");
  const tM = String(totalMin % 60).padStart(2, "0");
  const measuredTime = `${m[1]}:${m[2]}`;
  const targetTime = `${tH}:${tM}`;
  return {
    measuredTime,
    targetTime,
    measuredLabel: `${measuredTime} 측정`,
  };
}

/** 최근 6칸(30분 간격, 오래된 것 → 최신 측정) 시각 라벨 생성 */
export function buildHistoryTimeLabels(measuredAt: string, count = 6): string[] {
  const m = measuredAt.match(/T(\d{2}):(\d{2})/);
  if (!m) return Array.from({ length: count }, (_, i) => `-${(count - 1 - i) * 30}m`);
  const endMin = Number(m[1]) * 60 + Number(m[2]);
  return Array.from({ length: count }, (_, i) => {
    const offset = (count - 1 - i) * 30;
    const min = ((endMin - offset) % (24 * 60) + 24 * 60) % (24 * 60);
    const h = String(Math.floor(min / 60)).padStart(2, "0");
    const mm = String(min % 60).padStart(2, "0");
    return `${h}:${mm}`;
  });
}

/** 지난 예측 채점 문구: "직전 예측: 진입 안 함 → 실제 76.0%, 맞춤" */
export function formatLastOutcomeText(outcome: ForecastOutcome): string {
  const predText = outcome.predicted_entry ? "진입 예측" : "진입 안 함";
  const actualText =
    outcome.actual_max_ratio !== null ? `실제 ${outcome.actual_max_ratio.toFixed(1)}%` : "실제 값 없음";
  return `직전 예측: ${predText} → ${actualText}, ${OUTCOME_LABEL[outcome.result]}`;
}

/** 상단 1줄 요약 지표 집계 (AI 사전 예측은 같은 굴뚝 NOx·SOx 중복 없이 굴뚝 단위로 1곳으로 센다) */
export function summarizeForecasts(rows: readonly StackForecast[]): ForecastSummary {
  const measuredAt = rows[0]?.measured_at ?? null;
  const win = measuredAt
    ? formatForecastWindow(measuredAt)
    : { measuredTime: "--:--", targetTime: "--:--", measuredLabel: "측정 시각 없음" };

  let appliedCount = 0;
  let pendingCount = 0;
  let holdCount = 0;
  const imminentSiteSet = new Set<string>();
  const imminentStackSet = new Set<string>();

  for (const r of rows) {
    if (r.stage === "판단 보류") {
      holdCount += 1;
      continue;
    }
    if (isAlreadyInRisk(r)) {
      // 이미 위험 구간(>=90%)은 진입 예측 대상이 아님
      continue;
    }
    if (isImminentRiskHighlight(r)) {
      imminentStackSet.add(forecastStackKey(r));
      if (r.site_id) imminentSiteSet.add(r.site_id);
    }
    if (r.entry_prob_60m !== null) {
      appliedCount += 1;
    } else {
      pendingCount += 1;
    }
  }

  return {
    measuredAt,
    measuredTime: win.measuredTime,
    targetTime: win.targetTime,
    appliedCount,
    pendingCount,
    holdCount,
    imminentRiskCount: imminentStackSet.size,
    imminentSiteIds: Array.from(imminentSiteSet),
  };
}

/** 특정 사업장·굴뚝의 NOx·SOx 예측 레코드를 나란히 조회 */
export function findStackForecastPair(
  rows: readonly StackForecast[],
  siteId: string,
  stackNo: string | null,
): Record<ForecastItem, StackForecast | null> {
  const siteRows = rows.filter((r) => r.site_id === siteId);
  if (siteRows.length === 0) return { nox: null, sox: null };

  const exact = stackNo ? siteRows.filter((r) => r.stack_no === stackNo) : [];
  const pool = exact.length > 0 ? exact : siteRows;

  return {
    nox: pool.find((r) => r.item === "nox") ?? null,
    sox: pool.find((r) => r.item === "sox") ?? null,
  };
}

/** 특정 사업장에서 가장 우선 보여 줄 대표 예측 레코드 (곧 위험 진입 예상 > 활성 예측 > 이미 위험 구간 > 판단 보류 > 준비 중) */
export function primaryForecastForSite(
  rows: readonly StackForecast[],
  siteId: string,
  stackNo?: string | null,
): StackForecast | null {
  const siteRows = rows.filter((r) => r.site_id === siteId);
  if (siteRows.length === 0) return null;

  const exact = stackNo ? siteRows.filter((r) => r.stack_no === stackNo) : [];
  const pool = exact.length > 0 ? exact : siteRows;

  const scoreOf = (r: StackForecast): number => {
    if (isImminentRiskHighlight(r)) return 500 + (r.entry_prob_60m ?? 0) * 100;
    if (isRiskPredicted(r)) return 400 + (r.entry_prob_60m ?? 0) * 100;
    if (r.entry_prob_60m !== null) return 300 + r.entry_prob_60m * 100;
    if (isAlreadyInRisk(r)) return 200;
    if (r.stage === "판단 보류") return 100;
    return 10;
  };

  return [...pool].sort((a, b) => scoreOf(b) - scoreOf(a))[0] ?? null;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
/** 계산 시각(generated_at)이 이보다 오래되면 지연: 추론은 30분마다라 두 번 연속 빠졌다는 뜻 */
const FORECAST_GENERATED_STALE_MS = 70 * 60 * 1000;
/** generated_at이 없을 때만 쓰는 기준: 공개 자료 반영이 늦어 as_of는 평소에도 82~112분 전이다 */
const FORECAST_ASOF_STALE_MS = 150 * 60 * 1000;

/**
 * KST 기준 ISO 문자열(오프셋 없음, 예: "2026-12-08T16:30:00")을 UTC epoch ms로 변환한다.
 * 타임존 오프셋(Z 또는 ±HH:MM)이 이미 붙어 있으면 그대로 Date.parse한다.
 */
export function parseKstIsoMs(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== "string") return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;

  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  const m = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/,
  );
  if (!m) return null;

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = m[6] ? Number(m[6]) : 0;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  const ms = Date.UTC(year, month - 1, day, hour, minute, second) - KST_OFFSET_MS;
  return Number.isFinite(ms) ? ms : null;
}

/**
 * AI 예측이 늦었는지 판별한다(계약 forecasts-latest 약속 6, 2026-12-08).
 * - 계산 시각(generated_at)이 있으면: 지금 − generated_at > 70분이면 지연.
 * - generated_at이 없으면: 지금 − as_of > 150분이면 지연(as_of는 공개 자료 지연으로 평소 1~2시간 전이라 기준이 넉넉하다).
 * - 둘 다 없거나 읽을 수 없으면 지연이 아니다.
 */
export function isForecastStale(
  generatedAt: string | null | undefined,
  asOf: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!Number.isFinite(nowMs)) return false;
  const genMs = parseKstIsoMs(generatedAt);
  if (genMs !== null) return nowMs - genMs > FORECAST_GENERATED_STALE_MS;
  const asOfMs = parseKstIsoMs(asOf);
  if (asOfMs === null) return false;
  return nowMs - asOfMs > FORECAST_ASOF_STALE_MS;
}

/** ISO 문자열에서 "HH:MM" 추출 (예: "2026-12-08T16:30:00" → "16:30") */
export function formatForecastClock(iso: string | null | undefined): string | null {
  if (!iso || typeof iso !== "string") return null;
  const m = iso.match(/[T ](\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : null;
}

