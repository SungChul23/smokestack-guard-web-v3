// 예측 판단 근거(SHAP) 피처 영문 칼럼 → 화면용 한글 이름·단위 변환표
// 실제 예측 API 연결 시 그대로 재사용한다.

export type FeatureFormatKind =
  | "pct"
  | "pp"
  | "signed_pp"
  | "signed_slope_30m"
  | "rise_count"
  | "name_only";

export interface FeatureLabelSpec {
  readonly label: string;
  readonly kind: FeatureFormatKind;
}

export const FEATURE_LABEL_SPECS: Readonly<Record<string, FeatureLabelSpec>> = {
  ratio_pct: { label: "지금 비율", kind: "pct" },
  headroom_pct: { label: "위험선(90%)까지 남은 폭", kind: "pp" },
  ratio_lag_30m: { label: "30분 전 비율", kind: "pct" },
  ratio_lag_60m: { label: "1시간 전 비율", kind: "pct" },
  ratio_lag_90m: { label: "1시간 30분 전 비율", kind: "pct" },
  ratio_lag_120m: { label: "2시간 전 비율", kind: "pct" },
  ratio_lag_150m: { label: "2시간 30분 전 비율", kind: "pct" },
  ratio_diff_30m: { label: "30분 사이 변화", kind: "signed_pp" },
  ratio_diff_60m: { label: "1시간 사이 변화", kind: "signed_pp" },
  ratio_acceleration: { label: "오르는 속도의 변화", kind: "signed_pp" },
  ratio_rolling_mean_1h: { label: "최근 1시간 평균", kind: "pct" },
  ratio_rolling_mean_3h: { label: "최근 3시간 평균", kind: "pct" },
  ratio_rolling_std_3h: { label: "최근 3시간 출렁임", kind: "pp" },
  ratio_rolling_max_3h: { label: "최근 3시간 최고", kind: "pct" },
  ratio_range_3h: { label: "최근 3시간 폭(최고−최저)", kind: "pp" },
  ratio_slope_3h: { label: "최근 3시간 추세(30분당)", kind: "signed_slope_30m" },
  rise_count_3h: { label: "최근 3시간 오른 횟수", kind: "rise_count" },
  hour_sin: { label: "시간대", kind: "name_only" },
  hour_cos: { label: "시간대", kind: "name_only" },
  day_of_week: { label: "요일", kind: "name_only" },
  month_sin: { label: "계절(월)", kind: "name_only" },
  month_cos: { label: "계절(월)", kind: "name_only" },
};

/** 소수점 끝이 .0이면 정수로 깔끔하게 표시 (예: 95.0 → "95", 88.2 → "88.2") */
function formatCompactNumber(v: number): string {
  const rounded = Math.round(v * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** 영문 피처 칼럼명을 화면용 한글 이름으로 바꾼다. 표에 없으면 원래 이름을 그대로 반환한다. */
export function getFeatureLabel(column: string): string {
  return FEATURE_LABEL_SPECS[column]?.label ?? column;
}

/**
 * 영문 피처 칼럼명과 숫자 값을 화면용 표시 문자열로 바꾼다.
 * - hour_sin, hour_cos, day_of_week, month_sin, month_cos 등은 값 없이 빈 문자열("")을 반환한다.
 * - 표에 없는 칼럼은 fallbackUnit을 붙여 안전하게 표시한다.
 */
export function formatFactorValue(column: string, value: number, fallbackUnit = ""): string {
  const spec = FEATURE_LABEL_SPECS[column];
  if (!spec) {
    if (!Number.isFinite(value)) return "";
    const num = formatCompactNumber(value);
    return fallbackUnit ? `${num}${fallbackUnit}` : num;
  }

  if (spec.kind === "name_only") return "";
  if (!Number.isFinite(value)) return "";

  switch (spec.kind) {
    case "pct":
      return `${formatCompactNumber(value)}%`;
    case "pp":
      return `${formatCompactNumber(value)}%p`;
    case "signed_pp": {
      const sign = value > 0 ? "+" : value < 0 ? "-" : "";
      return `${sign}${formatCompactNumber(Math.abs(value))}%p`;
    }
    case "signed_slope_30m": {
      const sign = value > 0 ? "+" : value < 0 ? "-" : "";
      return `${sign}${formatCompactNumber(Math.abs(value))}%p/30분`;
    }
    case "rise_count":
      return `5번 중 ${Math.round(value)}번`;
  }
}
