import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../preview/mode", () => ({
  isPreviewMode: vi.fn(),
}));

vi.mock("../api", () => ({
  apiGet: vi.fn(),
}));

import { apiGet } from "../api";
import { isPreviewMode } from "../preview/mode";
import { fetchStackForecasts } from "./api";
import { SAMPLE_FORECASTS } from "./sampleData";

const mockIsPreviewMode = vi.mocked(isPreviewMode);
const mockApiGet = vi.mocked(apiGet);

afterEach(() => {
  vi.clearAllMocks();
});

describe("fetchStackForecasts", () => {
  it("미리보기 모드에서는 샘플 묶음(ForecastBundle)을 반환하고 서버 API를 부르지 않는다", async () => {
    mockIsPreviewMode.mockReturnValue(true);

    const bundle = await fetchStackForecasts();

    expect(mockApiGet).not.toHaveBeenCalled();
    expect(bundle.rules_version).toBe("v2");
    expect(bundle.generated_at).toBeNull();
    expect(bundle.as_of).toBe(SAMPLE_FORECASTS[0].measured_at);
    expect(bundle.forecasts).toHaveLength(SAMPLE_FORECASTS.length);
    // 방어적 복제 확인
    expect(bundle.forecasts[0]).not.toBe(SAMPLE_FORECASTS[0]);
  });

  it("운영 모드에서는 apiGet(/api/forecasts/latest)을 호출하고 없는 history_ratio·shap_top3·last_outcome을 기본값으로 채운다", async () => {
    mockIsPreviewMode.mockReturnValue(false);
    mockApiGet.mockResolvedValueOnce({
      as_of: "2026-12-08T16:30:00",
      generated_at: "2026-12-08T16:52:41",
      rules_version: "v2",
      forecasts: [
        {
          site_id: "PV-17",
          stack_no: "1",
          stack_key: "울산광역시|온산그린에너지(주)|1",
          facility_name: "온산그린에너지(주)",
          region: "울산 울주군",
          item: "nox",
          measured_at: "2026-12-08T16:30:00",
          ratio_pct: 72.4,
          stage: "경고",
          rule: "model_entry",
          entry_prob_60m: 0.62,
          threshold: 0.481,
          pred_ratio_60m: 84.1,
          model_id: "N5.2-C",
          history_cohort: "complete",
          // 서버 응답에 history_ratio 없음 + 알 수 없는 추가 필드
          extra_server_field: "ignored",
        },
      ],
    });

    const bundle = await fetchStackForecasts("real-access-token");

    expect(mockApiGet).toHaveBeenCalledTimes(1);
    expect(mockApiGet).toHaveBeenCalledWith("real-access-token", "/api/forecasts/latest");
    expect(bundle.as_of).toBe("2026-12-08T16:30:00");
    expect(bundle.generated_at).toBe("2026-12-08T16:52:41");
    expect(bundle.rules_version).toBe("v2");
    expect(bundle.forecasts).toHaveLength(1);
    expect(bundle.forecasts[0].history_ratio).toEqual([]);
    expect(bundle.forecasts[0].shap_top3).toEqual([]);
    expect(bundle.forecasts[0].last_outcome).toBeNull();
    expect(bundle.forecasts[0].entry_prob_60m).toBe(0.62);
  });

  it("운영 모드에서 API 오류가 나면 샘플로 폴백하지 않고 오류를 그대로 던진다", async () => {
    mockIsPreviewMode.mockReturnValue(false);
    mockApiGet.mockRejectedValueOnce(new Error("503 Service Unavailable"));

    await expect(fetchStackForecasts("real-access-token")).rejects.toThrow(
      "503 Service Unavailable",
    );
  });

  it("운영 모드에서 로그인 토큰이 없으면 오류를 던진다", async () => {
    mockIsPreviewMode.mockReturnValue(false);

    await expect(fetchStackForecasts(undefined)).rejects.toThrow(/로그인 정보/);
    expect(mockApiGet).not.toHaveBeenCalled();
  });
});
