import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import AiForecastCard from "./AiForecastCard";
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

  it("rule === model_entry일 때 '경고 · AI 예측' 배지와 사유 문구를 표시하고 current_warn에는 표시하지 않는다", () => {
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

    const badge = screen.getByText("경고 · AI 예측");
    expect(badge).toBeInTheDocument();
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
    expect(screen.queryByText("경고 · AI 예측")).not.toBeInTheDocument();
  });
});
