import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import AiForecastCard, { forecastUrgency } from "./AiForecastCard";
import type { StackForecast } from "../../forecast/types";

function makeForecast(overrides: Partial<StackForecast> = {}): StackForecast {
  return {
    site_id: "S001",
    stack_key: "울산광역시|온산그린에너지(주)|1",
    facility_name: "온산그린에너지(주)",
    stack_no: "1",
    region: "울산광역시",
    item: "nox",
    measured_at: "2026-12-07T16:30:00",
    ratio_pct: 84.5,
    stage: "경고",
    rule: "current_warn",
    history_ratio: [72, 75, 78, 80, 82, 84.5],
    entry_prob_60m: 0.78,
    threshold: 0.5,
    pred_ratio_60m: 92.4,
    model_id: "S3-C",
    history_cohort: "complete",
    shap_top3: [
      {
        feature: "ratio_diff_30m",
        value: 5.2,
        value_unit: "%p",
        contribution: 0.412,
      },
      {
        feature: "rise_count_3h",
        value: 4,
        value_unit: "회",
        contribution: 0.251,
      },
      {
        feature: "hour_sin",
        value: 0.86,
        value_unit: "",
        contribution: -0.135,
      },
    ],
    last_outcome: null,
    ...overrides,
  };
}

describe("AiForecastCard — A-1 탭 전환 · A-2 (?) 도움말 · A-3 판단 근거 TOP 3", () => {
  it("물음표(?) 버튼 클릭으로 도움말 말풍선이 열리고 Esc / 바깥 클릭으로 닫힌다", () => {
    render(
      <AiForecastCard
        siteKey="S001:1"
        forecastPair={{ nox: makeForecast(), sox: null }}
      />,
    );

    const helpBtn = screen.getByRole("button", { name: "예측 설명 보기" });
    expect(helpBtn).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(helpBtn);
    expect(helpBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("AI 예측은 이렇게 만들어져요")).toBeInTheDocument();
    expect(
      screen.getByText(/최근 3시간\(30분 간격 6칸\)의 측정값 흐름을 머신러닝 모델이 보고/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/예측은 참고 정보예요\. 최종 단계\(정상·주의·경고·위험·초과\)는/),
    ).toBeInTheDocument();

    // Esc로 닫기
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("AI 예측은 이렇게 만들어져요")).not.toBeInTheDocument();

    // 다시 열고 바깥 클릭으로 닫기
    fireEvent.click(helpBtn);
    expect(screen.getByText("AI 예측은 이렇게 만들어져요")).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByText("AI 예측은 이렇게 만들어져요")).not.toBeInTheDocument();
  });

  it("판단 근거 TOP 3를 변환표 기준 한글·단위로 한 줄씩 표시하고 기여도 숫자는 노출하지 않는다", () => {
    render(
      <AiForecastCard
        siteKey="S001:1"
        forecastPair={{ nox: makeForecast(), sox: null }}
      />,
    );

    expect(screen.getByText("판단 근거 TOP 3")).toBeInTheDocument();
    expect(screen.getByText("30분 사이 변화")).toBeInTheDocument();
    expect(screen.getByText("+5.2%p")).toBeInTheDocument();
    expect(screen.getByText("최근 3시간 오른 횟수")).toBeInTheDocument();
    expect(screen.getByText("5번 중 4번")).toBeInTheDocument();
    expect(screen.getByText("시간대")).toBeInTheDocument();

    // hour_sin은 값 없이 이름만 표시(0.86이 보이지 않아야 함)
    expect(screen.queryByText("0.86")).not.toBeInTheDocument();
    // 기여도 원숫자(+0.41 등) 노출 금지
    expect(screen.queryByText(/0\.412/)).not.toBeInTheDocument();
    expect(screen.queryByText(/0\.251/)).not.toBeInTheDocument();
  });

  it("표에 없는 칼럼은 원래 이름으로 표시하고, 같은 한글 이름(hour_sin + hour_cos)도 합치지 않는다", () => {
    const fc = makeForecast({
      shap_top3: [
        { feature: "hour_sin", value: 0.5, value_unit: "", contribution: 0.3 },
        { feature: "hour_cos", value: -0.5, value_unit: "", contribution: 0.2 },
        { feature: "mystery_col", value: 7.5, value_unit: "%", contribution: 0.1 },
      ],
    });
    render(<AiForecastCard siteKey="S001:1" forecastPair={{ nox: fc, sox: null }} />);

    expect(screen.getAllByText("시간대")).toHaveLength(2);
    expect(screen.getByText("mystery_col")).toBeInTheDocument();
    expect(screen.getByText("7.5%")).toBeInTheDocument();
  });

  it("측정하는 물질(NOx·SOx) 탭을 전환하면 해당 물질의 예측과 근거로 바뀐다", () => {
    const nox = makeForecast({ item: "nox", pred_ratio_60m: 92.4, entry_prob_60m: 0.78 });
    const sox = makeForecast({
      item: "sox",
      ratio_pct: 61.0,
      stage: "정상",
      pred_ratio_60m: 66.5,
      entry_prob_60m: 0.14,
      shap_top3: [
        {
          feature: "headroom_pct",
          value: 29.0,
          value_unit: "%p",
          contribution: -0.35,
        },
      ],
    });

    render(<AiForecastCard siteKey="S001:1" forecastPair={{ nox, sox }} />);

    const noxTab = screen.getByRole("tab", { name: "NOx" });
    const soxTab = screen.getByRole("tab", { name: "SOx" });

    // NOx 탭 클릭 시 NOx 판단 근거 표시
    fireEvent.click(noxTab);
    expect(noxTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("30분 사이 변화")).toBeInTheDocument();

    // SOx 탭 클릭 시 SOx 판단 근거로 전환
    fireEvent.click(soxTab);
    expect(soxTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("위험선(90%)까지 남은 폭")).toBeInTheDocument();
    expect(screen.getByText("29%p")).toBeInTheDocument();
  });

  it("rule === model_entry일 때 'AI 사전 예측' 배지와 사유 문구를 표시하고 current_warn에는 표시하지 않는다", () => {
    const modelEntry = makeForecast({
      item: "sox",
      ratio_pct: 45.0,
      stage: "경고",
      rule: "model_entry",
      entry_prob_60m: 0.4,
      threshold: 0.318,
    });
    const { rerender } = render(
      <AiForecastCard siteKey="PV-17:1" forecastPair={{ nox: null, sox: modelEntry }} />,
    );

    // 카드 머리에도 'AI 사전 예측'이 있어 배지는 data-ai-warning으로 찾는다(12-08: '경고 ·'를 뺌)
    const badge = document.querySelector('[data-ai-warning="true"]') as HTMLElement;
    expect(badge).toHaveTextContent("AI 사전 예측");
    expect(badge).toHaveAttribute(
      "title",
      "지금 45.0%지만 AI가 60분 안에 기준의 90% 진입을 예측했습니다",
    );
    expect(
      screen.getByText("지금 45.0%지만 AI가 60분 안에 기준의 90% 진입을 예측했습니다"),
    ).toBeInTheDocument();

    const measuredWarn = makeForecast({
      item: "sox",
      ratio_pct: 84.0,
      stage: "경고",
      rule: "current_warn",
      entry_prob_60m: 0.29,
      threshold: 0.318,
    });
    rerender(
      <AiForecastCard siteKey="PV-07:2" forecastPair={{ nox: null, sox: measuredWarn }} />,
    );
    expect(document.querySelector('[data-ai-warning="true"]')).toBeNull();
  });

  it("status가 empty 또는 error이고 데이터가 없으면 'AI 예측 준비 중'을 표시하고 샘플 사업장명을 보이지 않는다", () => {
    const { rerender } = render(
      <AiForecastCard
        siteKey="S001:1"
        forecastPair={{ nox: null, sox: null }}
        forecastStatus="empty"
      />,
    );
    expect(screen.getByText("AI 예측 준비 중")).toBeInTheDocument();
    expect(
      screen.getByText("예측 결과를 아직 받지 못했습니다. 잠시 뒤 자동으로 다시 시도합니다."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/온산그린에너지/)).not.toBeInTheDocument();

    rerender(
      <AiForecastCard
        siteKey="S001:1"
        forecastPair={{ nox: null, sox: null }}
        forecastStatus="error"
      />,
    );
    expect(screen.getByText("AI 예측 준비 중")).toBeInTheDocument();
    expect(screen.queryByText(/온산그린에너지/)).not.toBeInTheDocument();

    rerender(
      <AiForecastCard
        siteKey="S001:1"
        forecastPair={{ nox: null, sox: null }}
        forecastStatus="loading"
      />,
    );
    expect(screen.getByText("불러오는 중…")).toBeInTheDocument();
  });

  it("계산 시각(generated_at)이 70분 넘게 지났으면 지연 배너('AI 예측 지연 · 기준 16:30')를 표시하고 예측값도 유지한다", () => {
    const asOf = "2026-12-08T16:30:00";
    const generatedAt = "2026-12-08T16:52:00";
    // KST 18:03 = UTC 09:03 (계산 뒤 71분) → 지연
    const staleNow = Date.UTC(2026, 11, 8, 9, 3, 0);
    // KST 18:01 = 기준 뒤 91분이지만 계산 뒤 69분 → 정상(공개 자료 지연은 지연이 아니다)
    const freshNow = Date.UTC(2026, 11, 8, 9, 1, 0);

    const { rerender } = render(
      <AiForecastCard
        siteKey="S001:1"
        forecastPair={{ nox: makeForecast({ measured_at: asOf }), sox: null }}
        forecastStatus="ready"
        forecastAsOf={asOf}
        forecastGeneratedAt={generatedAt}
        nowMs={staleNow}
      />,
    );

    expect(screen.getByText("AI 예측 지연 · 기준 16:30")).toBeInTheDocument();
    expect(screen.getByText("92.4%")).toBeInTheDocument();

    rerender(
      <AiForecastCard
        siteKey="S001:1"
        forecastPair={{ nox: makeForecast({ measured_at: asOf }), sox: null }}
        forecastStatus="ready"
        forecastAsOf={asOf}
        forecastGeneratedAt={generatedAt}
        nowMs={freshNow}
      />,
    );
    expect(screen.queryByText(/AI 예측 지연/)).not.toBeInTheDocument();
    expect(screen.getByText(/기준 16:30/)).toBeInTheDocument();
    expect(screen.getByText("· 16:52 계산")).toBeInTheDocument();
  });

  it("짧은 이력 모델 배지, 60분 뒤 예상 비율 ⓘ, 예측 없음, SHAP 올림/내림, 직전 예측 결과를 정확히 표시한다", () => {
    const partialFc = makeForecast({
      item: "sox",
      history_cohort: "partial",
      last_outcome: {
        predicted_entry: false,
        actual_max_ratio: 74.9,
        result: "맞춤",
      },
    });
    const { rerender } = render(
      <AiForecastCard siteKey="S001:1" forecastPair={{ nox: null, sox: partialFc }} />,
    );

    // 짧은 이력 모델 배지 + ⓘ 설명
    expect(screen.getByText("짧은 이력 모델")).toBeInTheDocument();
    const partialInfoBtn = screen.getByRole("button", { name: "짧은 이력 모델 설명" });
    fireEvent.click(partialInfoBtn);
    expect(
      screen.getByText("최근 측정 기록이 짧아 이력 일부만으로 학습한 모델이 예측했습니다."),
    ).toBeInTheDocument();

    // 60분 뒤 예상 비율 ⓘ 설명
    const predInfoBtn = screen.getByRole("button", { name: "60분 뒤 예상 비율 설명" });
    fireEvent.click(predInfoBtn);
    expect(
      screen.getByText("AI 회귀 모델이 예상한 60분 뒤 비율입니다. 참고값이며 단계 판정에는 쓰지 않습니다."),
    ).toBeInTheDocument();

    // SHAP 방향 표시
    expect(screen.getAllByText("올림 ▲").length).toBeGreaterThan(0);
    expect(screen.getAllByText("내림 ▼").length).toBeGreaterThan(0);

    // 60분 전 예측 표시
    expect(screen.getByText(/60분 전 예측:/)).toBeInTheDocument();
    expect(screen.getByText(/74\.9%/)).toBeInTheDocument();

    // 모델 미적용(entry_prob_60m === null) → '예측 없음' 및 last_outcome null이면 미표시
    const noModelFc = makeForecast({
      stage: "정상",
      rule: "normal",
      ratio_pct: 52.0,
      entry_prob_60m: null,
      threshold: null,
      pred_ratio_60m: null,
      shap_top3: [],
      last_outcome: null,
    });
    rerender(
      <AiForecastCard siteKey="S002:1" forecastPair={{ nox: noModelFc, sox: null }} />,
    );
    expect(screen.getByText("예측 없음")).toBeInTheDocument();
    expect(screen.queryByText(/예측 준비 중/)).not.toBeInTheDocument();
    expect(screen.queryByText(/60분 전 예측:/)).not.toBeInTheDocument();

    // API 값 '헛경보'는 화면에 '오경보'로만 표시한다
    const falseAlarmFc = makeForecast({
      item: "sox",
      last_outcome: {
        predicted_entry: true,
        actual_max_ratio: 82.4,
        result: "헛경보",
      },
    });
    rerender(
      <AiForecastCard siteKey="S003:1" forecastPair={{ nox: null, sox: falseAlarmFc }} />,
    );
    expect(screen.getAllByText("오경보").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/헛경보/)).not.toBeInTheDocument();
  });

  it("카드 제목은 'AI 사전 예측 · 60분 뒤'이며 이미 초과/위험 굴뚝은 '위험 유지'·'법정 위험' 없이 참고값과 상태 배지를 표시한다", () => {
    const exceedFc = makeForecast({
      ratio_pct: 104.0,
      stage: "초과",
      rule: "current_exceed",
      entry_prob_60m: null,
      threshold: null,
      pred_ratio_60m: 112.0,
      shap_top3: [],
    });
    const { rerender } = render(
      <AiForecastCard siteKey="PV-03:1" forecastPair={{ nox: exceedFc, sox: null }} />,
    );

    expect(screen.getByText("AI 사전 예측 · 60분 뒤")).toBeInTheDocument();
    expect(screen.getByText("112.0%")).toBeInTheDocument();
    expect(screen.getByText("참고값")).toBeInTheDocument();
    expect(screen.getByText("이미 초과")).toBeInTheDocument();
    expect(screen.queryByText(/위험 유지/)).not.toBeInTheDocument();
    expect(screen.queryByText(/법정 위험/)).not.toBeInTheDocument();

    const dangerFc = makeForecast({
      ratio_pct: 95.0,
      stage: "위험",
      rule: "current_danger",
      entry_prob_60m: null,
      threshold: null,
      pred_ratio_60m: null,
      shap_top3: [],
    });
    rerender(
      <AiForecastCard siteKey="PV-04:1" forecastPair={{ nox: dangerFc, sox: null }} />,
    );

    expect(screen.getByText("이미 위험 구간")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.queryByText(/위험 유지/)).not.toBeInTheDocument();
    expect(screen.queryByText(/법정 위험/)).not.toBeInTheDocument();
  });
});


describe("기본으로 여는 물질(12-08)", () => {
  const fc = (item: "nox" | "sox", stage: StackForecast["stage"], ratio: number, rule = "measured") =>
    ({ item, stage, ratio_pct: ratio, rule, entry_prob_60m: null, threshold: null, shap_top3: [] }) as unknown as StackForecast;
  it("NOx 위험·SOx 정상이면 NOx (에스피환경 96.2% / 0.0%)", () => {
    expect(forecastUrgency(fc("nox", "위험", 96.2))).toBeGreaterThan(forecastUrgency(fc("sox", "정상", 0)));
  });
  it("단계가 같으면 비율이 높은 쪽, AI 진입 예상은 경고보다 앞", () => {
    expect(forecastUrgency(fc("nox", "정상", 40))).toBeGreaterThan(forecastUrgency(fc("sox", "정상", 24.3)));
    expect(forecastUrgency(fc("sox", "정상", 60, "model_entry"))).toBeGreaterThan(forecastUrgency(fc("nox", "경고", 85)));
    expect(forecastUrgency(fc("nox", "위험", 92))).toBeGreaterThan(forecastUrgency(fc("sox", "정상", 60, "model_entry")));
  });
});
