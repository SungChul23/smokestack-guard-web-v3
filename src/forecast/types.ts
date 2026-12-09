export type ForecastItem = "nox" | "sox";

export type ForecastStage = "정상" | "주의" | "경고" | "위험" | "초과" | "판단 보류";

export type HistoryCohort = "complete" | "partial";

export type OutcomeResult = "맞춤" | "놓침" | "헛경보" | "채점 불가";

/** 채점 결과 API 값 → 화면 표시용 이름표 (API 계약 값 "헛경보"는 바꾸지 않는다) */
export const OUTCOME_LABEL: Readonly<Record<OutcomeResult, string>> = {
  맞춤: "맞춤",
  놓침: "놓침",
  헛경보: "오경보",
  "채점 불가": "채점 불가",
};

export type RiskGrade = "높음" | "보통" | "낮음";

export interface ShapFactor {
  feature: string;
  value: number;
  value_unit: string;
  contribution: number;
}

export interface ForecastOutcome {
  predicted_entry: boolean;
  actual_max_ratio: number | null;
  result: OutcomeResult;
}

export interface StackForecast {
  /** 실시간 관제 사업장 ID와 매칭하기 위한 키(운영 API 연동 시 site_id 또는 stack_key로 매핑) */
  site_id?: string;
  stack_key: string; // "울산광역시|온산그린에너지(주)|1"
  facility_name: string;
  stack_no: string;
  region: string;
  item: ForecastItem;
  measured_at: string; // "2026-12-01T16:30:00" (KST)
  ratio_pct: number | null; // 측정 비율
  stage: ForecastStage;
  rule: string; // "normal" | "current_caution" | "model_entry" | "observation_invalid" ...
  history_ratio: (number | null)[]; // 최근 6칸, 오래된 것 → 최신 측정
  entry_prob_60m: number | null; // 분류 확률 (이미 위험·초과이면 null)
  threshold: number | null; // 분류 임계값
  pred_ratio_60m: number | null; // 회귀 예상 비율
  model_id: string | null; // "S5.1-C"
  history_cohort: HistoryCohort | null;
  shap_top3: ShapFactor[]; // 없으면 []
  last_outcome: ForecastOutcome | null;
}

export interface ForecastSummary {
  measuredAt: string | null;
  measuredTime: string;
  targetTime: string;
  /** AI 예측 적용 건수 (분류 확률이 산출된 대상) */
  appliedCount: number;
  /** 모델 준비 중 건수 (판단 보류·이미 위험 구간 제외, 예측값 null) */
  pendingCount: number;
  /** 판단 보류 건수 */
  holdCount: number;
  /** 현재 정상·주의 단계이지만 1시간 내 위험(90%) 진입이 예상되는 굴뚝 수 */
  imminentRiskCount: number;
  /** 위 조건에 해당하는 사업장 ID 목록 */
  imminentSiteIds: string[];
}

export interface ForecastBundle {
  as_of: string | null;
  generated_at: string | null;
  rules_version: string;
  forecasts: StackForecast[];
}

export type ForecastStatus = "preview" | "loading" | "ready" | "empty" | "error";

