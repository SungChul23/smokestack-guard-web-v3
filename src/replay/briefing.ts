// 기록 재생에서 AI 브리핑 문구와 예시 질문을 고친다.
// - 지난 기록이 실제 회사에 대한 지금의 권고처럼 읽히지 않게 과거형으로 쓴다.
// - 저장된 AI 판정이 없으므로 예측과 판정 근거 질문은 답할 수 있는 추세 질문으로 바꾼다.
import type { BriefingCitation, BriefingData } from "../dashboard/bento/bentoLogic";
import { topExceedState } from "../dashboard/bento/bentoLogic";
import { countByLevel, type SiteState } from "../data/model";

const TREND_QUESTIONS: BriefingCitation[] = [
  { id: "replay-trend-rise", short: "예측", title: "3시간 동안 오른 굴뚝", question: "최근 3시간 동안 빠르게 오른 굴뚝을 알려줘" },
  { id: "replay-trend-yesterday", short: "예측", title: "어제 초과가 많았던 굴뚝", question: "어제 기준 초과가 가장 많았던 굴뚝 5곳을 알려줘" },
  { id: "replay-trend-week", short: "예측", title: "최근 7일 초과 사업장", question: "최근 7일 동안 기준을 넘은 사업장을 알려줘" },
  { id: "replay-trend-sido", short: "예측", title: "시도별 평균 비교", question: "어제 시도별 NOx 기준 대비 평균을 비교해 줘" },
];
const NEEDS_MODEL = new Set(["status-top-risk-cause"]);

/** 화면에 보이는 주제 이름. 재생에서는 예측 대신 추세다 */
export const replayTopicLabel = (short: string) => (short === "예측" ? "추세" : short);

export function toReplayBriefing(data: BriefingData, states: readonly SiteState[]): BriefingData {
  const counts = countByLevel([...states]);
  const top = topExceedState(states);
  const pools = {
    ...data.questionPools,
    상황: data.questionPools.상황.filter((q) => !NEEDS_MODEL.has(q.id)),
    예측: TREND_QUESTIONS,
  };
  const some = counts.exceed + counts.risk > 0;
  return {
    ...data,
    lead: "재생 중인 기록에서는 ",
    highlight: some ? `초과 ${counts.exceed}곳, 위험 ${counts.risk}곳` : "기준의 90%를 넘은 곳이 없었습니다.",
    tail: some
      ? `이 있었습니다.${top ? ` 기준 대비 가장 높았던 곳은 ${top.site.name}(${Math.round(top.ratio ?? 0)}%)입니다.` : ""}`
      : "",
    questionPools: pools,
    citations: data.citations.filter((c) => c.short !== "예측" && !NEEDS_MODEL.has(c.id)).concat(TREND_QUESTIONS.slice(0, 2)),
  };
}
