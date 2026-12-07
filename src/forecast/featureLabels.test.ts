import { describe, expect, it } from "vitest";
import {
  FEATURE_LABEL_SPECS,
  formatFactorValue,
  getFeatureLabel,
} from "./featureLabels";

describe("featureLabels — 예측 판단 근거 영문 칼럼 → 한글·단위 변환표", () => {
  it("22개 기본 피처 칼럼이 모두 한글 이름과 형식으로 매핑되어 있다", () => {
    expect(Object.keys(FEATURE_LABEL_SPECS)).toHaveLength(22);

    expect(getFeatureLabel("ratio_pct")).toBe("지금 비율");
    expect(getFeatureLabel("headroom_pct")).toBe("위험선(90%)까지 남은 폭");
    expect(getFeatureLabel("ratio_lag_30m")).toBe("30분 전 비율");
    expect(getFeatureLabel("ratio_lag_60m")).toBe("1시간 전 비율");
    expect(getFeatureLabel("ratio_lag_90m")).toBe("1시간 30분 전 비율");
    expect(getFeatureLabel("ratio_lag_120m")).toBe("2시간 전 비율");
    expect(getFeatureLabel("ratio_lag_150m")).toBe("2시간 30분 전 비율");
    expect(getFeatureLabel("ratio_diff_30m")).toBe("30분 사이 변화");
    expect(getFeatureLabel("ratio_diff_60m")).toBe("1시간 사이 변화");
    expect(getFeatureLabel("ratio_acceleration")).toBe("오르는 속도의 변화");
    expect(getFeatureLabel("ratio_rolling_mean_1h")).toBe("최근 1시간 평균");
    expect(getFeatureLabel("ratio_rolling_mean_3h")).toBe("최근 3시간 평균");
    expect(getFeatureLabel("ratio_rolling_std_3h")).toBe("최근 3시간 출렁임");
    expect(getFeatureLabel("ratio_rolling_max_3h")).toBe("최근 3시간 최고");
    expect(getFeatureLabel("ratio_range_3h")).toBe("최근 3시간 폭(최고−최저)");
    expect(getFeatureLabel("ratio_slope_3h")).toBe("최근 3시간 추세(30분당)");
    expect(getFeatureLabel("rise_count_3h")).toBe("최근 3시간 오른 횟수");
    expect(getFeatureLabel("hour_sin")).toBe("시간대");
    expect(getFeatureLabel("hour_cos")).toBe("시간대");
    expect(getFeatureLabel("day_of_week")).toBe("요일");
    expect(getFeatureLabel("month_sin")).toBe("계절(월)");
    expect(getFeatureLabel("month_cos")).toBe("계절(월)");
  });

  it("단위·부호·횟수 형식을 명세대로 변환한다", () => {
    expect(formatFactorValue("ratio_pct", 88.2)).toBe("88.2%");
    expect(formatFactorValue("ratio_lag_30m", 80)).toBe("80%");
    expect(formatFactorValue("headroom_pct", 1.8)).toBe("1.8%p");
    expect(formatFactorValue("ratio_rolling_std_3h", 3.4)).toBe("3.4%p");
    expect(formatFactorValue("ratio_diff_30m", 4.5)).toBe("+4.5%p");
    expect(formatFactorValue("ratio_diff_60m", -2.1)).toBe("-2.1%p");
    expect(formatFactorValue("ratio_acceleration", 1.2)).toBe("+1.2%p");
    expect(formatFactorValue("ratio_slope_3h", 2.3)).toBe("+2.3%p/30분");
    expect(formatFactorValue("ratio_slope_3h", -0.8)).toBe("-0.8%p/30분");
    expect(formatFactorValue("rise_count_3h", 4)).toBe("5번 중 4번");
  });

  it("시간대·요일·계절(월) 등 이름만 표시하는 칼럼은 빈 값을 반환한다", () => {
    expect(formatFactorValue("hour_sin", 0.707)).toBe("");
    expect(formatFactorValue("hour_cos", -0.707)).toBe("");
    expect(formatFactorValue("day_of_week", 3)).toBe("");
    expect(formatFactorValue("month_sin", 0.5)).toBe("");
    expect(formatFactorValue("month_cos", 0.866)).toBe("");
  });

  it("표에 없는 미지의 칼럼명은 깨지지 않고 원래 이름과 안전 값을 그대로 돌려준다", () => {
    expect(getFeatureLabel("custom_new_feature")).toBe("custom_new_feature");
    expect(formatFactorValue("custom_new_feature", 12.5, "ppm")).toBe("12.5ppm");
    expect(formatFactorValue("custom_new_feature", 12.5)).toBe("12.5");
  });
});
