// ML 예측 데이터 로딩 함수.
// 지금은 샘플 데이터를 반환하며, 추후 실서버 API(예: GET /api/forecasts/latest)로 이 함수만 교체하면 화면 수정 없이 연결된다.
import { SAMPLE_FORECASTS } from "./sampleData";
import type { StackForecast } from "./types";

export async function fetchStackForecasts(): Promise<StackForecast[]> {
  // 향후 API 연동 시:
  // const res = await fetch(`${API_BASE}/api/forecasts/latest`, { headers: { Authorization: `Bearer ${token}` } });
  // if (!res.ok) throw new Error(`예측 데이터 조회 실패 (${res.status})`);
  // return (await res.json()) as StackForecast[];
  return SAMPLE_FORECASTS.map((row) => ({
    ...row,
    history_ratio: [...row.history_ratio],
    shap_top3: row.shap_top3.map((s) => ({ ...s })),
    last_outcome: row.last_outcome ? { ...row.last_outcome } : null,
  }));
}
