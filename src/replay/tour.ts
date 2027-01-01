// 기록 재생용 튜토리얼: CCTV(준비 중) 단계를 빼고, 지금 사이트와 다른 설명만 바꾼다
import { TOUR_STEPS, type TourStep } from "../tour/steps";

const CHANGED: Record<string, Partial<TourStep>> = {
  welcome: {
    description:
      "안녕하세요, 모키예요! 이 사이트는 2026년 12월 10일부터 16일까지 모은 전국 굴뚝 측정 기록을 되풀이해 보여 줘요. 지금의 실시간 정보가 아니에요. 핵심 기능을 차근차근 안내해 드릴게요.",
    capabilities: [
      "재생 중인 시각의 전국 위험·초과 현황과 우선 확인 대상 보기",
      "굴뚝마다 10월 30일부터 쌓인 측정 추이 보기",
      "AI에게 지난 기록과 관련 법령 물어보기",
    ],
  },
  "overview-imminent": {
    title: "AI 사전 예측 (예시 데이터)",
    description:
      "60분 안에 위험 구간(90%)에 들어갈 가능성이 있는 굴뚝 수를 보여 주던 자리예요. 운영 때의 예측 결과가 남아 있지 않아 가상의 사업장과 수치로 화면 구성만 보여 줘요.",
  },
  "forecast-view": {
    title: "AI 사전 예측 (예시 데이터)",
    description:
      "60분 안에 기준의 90%에 들어설 것으로 모델이 본 굴뚝을 진입 가능성 순으로 모으던 화면이에요. 여기 나오는 사업장과 수치는 모두 예시예요.",
  },
  "agent-button": {
    description:
      "오른쪽 위 버튼으로 AI 에이전트 창을 열어요. 질문을 입력하면 재생 중인 기록을 조회해 요약 카드와 표로 답하고, 필요하면 보고서를 PDF로 저장할 수도 있어요.",
  },
};

export const REPLAY_TOUR_STEPS: readonly TourStep[] = TOUR_STEPS.filter((s) => s.id !== "cctv-view").map((s) => ({
  ...s,
  ...CHANGED[s.id],
}));
