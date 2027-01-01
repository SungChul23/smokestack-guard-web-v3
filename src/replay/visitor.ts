// 챗봇 서버가 방문자끼리 대화를 섞지 않게 탭마다 임의 번호를 만든다. 누구인지는 담지 않고, 탭을 닫으면 없어진다.
// 즐겨찾기는 이 브라우저에만 있으므로 질문할 때 함께 보낸다(서버: services/portfolio-replay/lambda_app.py).
import { isReplayMode } from "./clock";
import { readFavorites } from "./favorites";

let id = "";
export function visitorId(): string {
  id ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  return id;
}

/** 에이전트 요청에 덧붙일 머리말. 기록 재생이 아니면 비어 있다 */
export function replayHeaders(): Record<string, string> {
  if (!isReplayMode()) return {};
  const ids = readFavorites().filter((x) => /^[\w:.-]{1,40}$/.test(x)).slice(0, 50);
  return ids.length ? { "x-favorites": ids.join(",") } : {};
}
