/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 화면 데이터 출처: api(서버) | dev(로컬 dev-data). 없으면 운영 빌드는 api, 개발은 dev */
  readonly VITE_DATA_SOURCE?: "api" | "dev";
  /** 네이버 지도 인증 키(ncpKeyId). 저장소에 쓰지 않고 환경 변수로만 받는다. 없으면 네이버 지도 선택이 꺼진다 */
  readonly VITE_NAVER_MAP_KEY_ID?: string;
  /** 에이전트 서버 주소(/agent/ask). 비어 있으면 운영 빌드는 API와 같은 호스트, 로컬·미리보기는 미연결 */
  readonly VITE_AGENT_URL?: string;
  /** 카드 실행 서버 주소(/agent/card). 비어 있으면 VITE_AGENT_URL을 따른다 */
  readonly VITE_CARD_URL?: string;
  /** 로컬 개발(npm run dev)에서 로그인 없이 관제 화면으로 바로 들어가기("1"). 운영 빌드에서는 제거된다 */
  readonly VITE_DEV_LOGIN?: string;
  /** "1"이면 기록 재생(포폴용) 빌드: 로그인 없이 2026년 12월 기록을 되풀이해 보여 준다(src/replay/) */
  readonly VITE_REPLAY?: string;
}

