// ML 예측 데이터 로딩 함수.
// 미리보기 모드(isPreviewMode)에서는 샘플 묶음을 반환하고,
// 운영 환경에서는 실제 서버 API(GET /api/forecasts/latest)를 호출한다.
// 운영에서 오류가 나면 샘플로 폴백하지 않고 그대로 던진다.
import { apiGet } from "../api";
import { isPreviewMode } from "../preview/mode";
import { isReplayMode } from "../replay/clock";
import { exampleForecastBundle } from "../replay/data";
import { SAMPLE_FORECASTS } from "./sampleData";
import type { ForecastBundle, StackForecast } from "./types";

function normalizeForecastRow(row: Partial<StackForecast> & Record<string, unknown>): StackForecast {
  return {
    site_id: typeof row.site_id === "string" ? row.site_id : undefined,
    stack_key: String(row.stack_key ?? ""),
    facility_name: String(row.facility_name ?? ""),
    stack_no: String(row.stack_no ?? ""),
    region: String(row.region ?? ""),
    item: row.item === "sox" ? "sox" : "nox",
    measured_at: String(row.measured_at ?? ""),
    ratio_pct: typeof row.ratio_pct === "number" && Number.isFinite(row.ratio_pct) ? row.ratio_pct : null,
    stage: (row.stage as StackForecast["stage"]) ?? "판단 보류",
    rule: String(row.rule ?? "normal"),
    history_ratio: Array.isArray(row.history_ratio)
      ? row.history_ratio.map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null))
      : [],
    entry_prob_60m:
      typeof row.entry_prob_60m === "number" && Number.isFinite(row.entry_prob_60m)
        ? row.entry_prob_60m
        : null,
    threshold:
      typeof row.threshold === "number" && Number.isFinite(row.threshold) ? row.threshold : null,
    pred_ratio_60m:
      typeof row.pred_ratio_60m === "number" && Number.isFinite(row.pred_ratio_60m)
        ? row.pred_ratio_60m
        : null,
    model_id: typeof row.model_id === "string" ? row.model_id : null,
    history_cohort:
      row.history_cohort === "complete" || row.history_cohort === "partial"
        ? row.history_cohort
        : null,
    shap_top3: Array.isArray(row.shap_top3) ? row.shap_top3.map((s) => ({ ...s })) : [],
    last_outcome: row.last_outcome ? { ...row.last_outcome } : null,
  };
}

export async function fetchStackForecasts(accessToken?: string): Promise<ForecastBundle> {
  if (isReplayMode()) return exampleForecastBundle(SAMPLE_FORECASTS);
  if (isPreviewMode()) {
    const forecasts = SAMPLE_FORECASTS.map((row) => ({
      ...row,
      history_ratio: [...row.history_ratio],
      shap_top3: row.shap_top3.map((s) => ({ ...s })),
      last_outcome: row.last_outcome ? { ...row.last_outcome } : null,
    }));
    return {
      as_of: forecasts[0]?.measured_at ?? null,
      generated_at: null,
      rules_version: "v2",
      forecasts,
    };
  }

  if (!accessToken) {
    throw new Error("로그인 정보가 없어 AI 예측 데이터를 조회할 수 없습니다.");
  }

  const raw = await apiGet<Partial<ForecastBundle>>(accessToken, "/api/forecasts/latest");
  const rows = Array.isArray(raw?.forecasts)
    ? raw.forecasts.map((r) => normalizeForecastRow(r as Partial<StackForecast> & Record<string, unknown>))
    : [];

  return {
    as_of: typeof raw?.as_of === "string" ? raw.as_of : null,
    generated_at: typeof raw?.generated_at === "string" ? raw.generated_at : null,
    rules_version: typeof raw?.rules_version === "string" ? raw.rules_version : "v2",
    forecasts: rows,
  };
}
