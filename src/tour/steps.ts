// 코치마크 튜토리얼 단계 정의.
// 새 단계를 추가하거나 문구를 다듬을 때는 이 파일만 수정하면 된다.

export type TourNavKey = "overview" | "map" | "alerts" | "forecast" | "trends" | "cctv";

export type TourPlacement = "auto" | "bottom" | "top" | "left" | "right" | "center";

export interface TourStep {
  id: string;
  /** 강조할 대상 요소의 CSS 선택자 목록(앞에서부터 화면에 보이는 첫 요소 사용). 없으면 중앙 카드 표시 */
  selectors?: readonly string[];
  /** 주 대상과 함께 동시에 밝힐 보조 요소 선택자 목록(예: 상단 주 메뉴 항목, 트리거 버튼) */
  extraSelectors?: readonly string[];
  /** 이 단계가 활성화되어 있는 동안 자동으로 펼쳐 둘 UI 패널 */
  autoOpen?: "agent" | "profile";
  /** 이 단계가 속한 주 메뉴 탭(필요 시 자동으로 전환) */
  nav?: TourNavKey;
  /** 단계 제목 */
  title: string;
  /** 2~3줄 설명 */
  description: string;
  /** "이 기능으로 할 수 있는 것" 목록 (2~3개) */
  capabilities: readonly string[];
  /** 선호 말풍선 위치 (기본 auto) */
  placement?: TourPlacement;
  /** 마지막 완료 단계 여부 */
  isFinal?: boolean;
}

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: "welcome",
    title: "모키가 안내해 드릴게요",
    description:
      "안녕하세요, 모키예요! 전국 사업장 굴뚝의 NOx·SOx 배출 현황과 60분 뒤 위험 진입 예측을 한눈에 살피는 화면이에요. 핵심 기능을 30초 만에 차근차근 안내해 드릴게요.",
    capabilities: [
      "전국 굴뚝 실시간 위험·초과 현황과 우선 대응 대상 확인",
      "AI 60분 뒤 위험 구간 진입 예측과 판단 근거 TOP 3 보기",
      "지도·경고·AI 사전 예측·추세 분석·AI 에이전트를 한 화면에서 활용",
    ],
    placement: "center",
  },
  {
    id: "main-nav",
    nav: "overview",
    selectors: ['[data-tour="main-nav"]'],
    title: "주 메뉴 (관제 · 지도 · 경고 · AI 사전 예측 · 추세 분석 · CCTV)",
    description:
      "원하는 업무 화면으로 바로 이동하는 6개 메뉴예요. '경고'는 지금 측정값, 'AI 사전 예측'은 60분 뒤 모델 예측이라 둘을 따로 나눴어요. 경고 옆 배지로 주의 이상 사업장 수를 바로 확인할 수 있어요.",
    capabilities: [
      "관제·지도·경고·AI 사전 예측·추세 분석·CCTV 즉시 전환",
      "모바일에서는 하단 탭바로 같은 메뉴 탐색",
      "경고 건수 배지로 이상 사업장 규모 한눈에 파악",
    ],
    placement: "bottom",
  },
  {
    id: "overview-map",
    nav: "overview",
    selectors: ['[data-tour="overview-map"]'],
    title: "전국 관제 지도",
    description:
      "전국 사업장 위치와 현재 배출 단계를 색상 마커로 보여줘요. 위험·초과 마커를 누르면 해당 굴뚝의 상세 분석 창이 바로 열려요.",
    capabilities: [
      "전국 위험·초과 사업장 분포를 지도에서 한눈에 확인",
      "마커 클릭으로 굴뚝 상세 분석 패널 바로 열기",
      "우측 상단 ↗ 버튼으로 전체 지도 화면 이동",
    ],
    placement: "right",
  },
  {
    id: "overview-top5",
    nav: "overview",
    selectors: ['[data-tour="overview-top5"]'],
    title: "우선 확인 상위 5곳",
    description:
      "배출 단계와 허용기준 대비 비율이 가장 높은 사업장 5곳을 자동으로 정렬해 보여줘요. 지금 가장 먼저 살펴야 할 현장을 빠르게 고를 수 있어요.",
    capabilities: [
      "초과·위험 순으로 우선 확인 대상 5곳 즉시 파악",
      "별표 버튼으로 관심 사업장을 즐겨찾기에 등록",
      "하단 버튼으로 경고 메뉴 바로 이동",
    ],
    placement: "left",
  },
  {
    id: "overview-imminent",
    nav: "overview",
    selectors: ['[data-tour="overview-imminent"]'],
    title: "AI 사전 예측",
    description:
      "아직 위험 구간(90%)은 아니지만 60분 안에 진입할 가능성이 있는 굴뚝 수를 계기판으로 집계해요. 높음·보통·낮음 등급 분포를 함께 볼 수 있어요.",
    capabilities: [
      "60분 안 위험 구간(90%) 진입 가능성이 높은 굴뚝 수 한눈에 파악",
      "높음·보통·낮음 진입 가능성 등급별 분포 확인",
      "클릭 시 AI 사전 예측 메뉴로 이동",
    ],
    placement: "left",
  },
  {
    id: "overview-briefing",
    nav: "overview",
    selectors: ['[data-tour="overview-briefing"]'],
    title: "AI 브리핑",
    description:
      "현재 시점의 위험·초과 현황과 주요 변화를 짧은 문장으로 요약해 줘요. 아래 참고 항목을 누르면 AI 에이전트 창이 열려 더 자세히 물어볼 수 있어요.",
    capabilities: [
      "현재 관제 현황의 핵심 요약을 빠르게 확인",
      "참고 항목 클릭으로 AI 에이전트 바로 연결",
      "현황 파악 뒤 후속 질문과 분석 이어가기",
    ],
    placement: "left",
  },
  {
    id: "overview-site-select",
    nav: "overview",
    selectors: ['[data-tour="overview-site-select"]', '[data-tour="overview-top5"]'],
    title: "사업장 선택과 상세 분석",
    description:
      "즐겨찾기한 굴뚝이나 목록에서 사업장을 선택하면 상세 창이 가볍게 열려요. 지금 단계와 최근 24시간 추이, 60분 뒤 AI 예측을 보고, 더 길게 보려면 '추세 분석에서 더 보기'를 누르세요.",
    capabilities: [
      "사업장 클릭으로 굴뚝별 NOx·SOx 최근 24시간 추이 확인",
      "60분 뒤 위험 구간 진입 가능성과 판단 근거 TOP 3 보기",
      "'추세 분석에서 더 보기'로 7일·30일 추이로 이어 보기",
    ],
    placement: "bottom",
  },
  {
    id: "map-view",
    nav: "map",
    selectors: ['[data-tour="map-head-controls"]', '[data-tour="map-mode"]', '[data-tour="map-view"]'],
    extraSelectors: ['[data-tour="nav-map"]'],
    title: "지도",
    description:
      "전국 지도에서 시도·시군·사업장 단위로 확대해 탐색할 수 있어요. 위쪽 버튼으로 기본·일반·위성 지도 배경을 바꾸면 관제 화면 지도에도 함께 반영돼요.",
    capabilities: [
      "전국 → 시도 → 시군 → 사업장 단계별 상세 탐색",
      "관제·일반·위성 지도 배경 전환 및 자동 동기화",
      "시간대 조절로 하루 배출 흐름 되짚어 보기",
    ],
    placement: "bottom",
  },
  {
    id: "alerts-view",
    nav: "alerts",
    selectors: ['[data-tour="alerts-toolbar"]', '[data-tour="alerts-view"]'],
    extraSelectors: ['[data-tour="nav-alerts"]'],
    title: "경고 — 측정이 말하는 지금",
    description:
      "지금 측정값이 허용기준의 70% 이상인 사업장만 모아요. 단계는 측정값으로만 정하고, AI 예측이 함께 있는 곳은 이름 옆에 작은 파란 AI 표시만 붙어요.",
    capabilities: [
      "초과·위험·경고·주의 단계별 필터링",
      "사업장명·지역·코드로 목록 즉시 검색",
      "행 클릭으로 굴뚝 상세 창 바로 열기",
    ],
    placement: "bottom",
  },
  {
    id: "forecast-view",
    nav: "forecast",
    selectors: ['[data-tour="forecast-toolbar"]', '[data-tour="forecast-view"]'],
    extraSelectors: ['[data-tour="nav-forecast"]'],
    title: "AI 사전 예측 — 모델이 본 60분 뒤",
    description:
      "아직 기준의 90%가 아니지만 60분 안에 들어설 것으로 모델이 본 굴뚝을 진입 가능성 순으로 모아요. 판단 근거 1위와 60분 전 예측이 맞았는지도 함께 보여 줘요.",
    capabilities: [
      "진입 예상 · 가능성 높음·보통으로 거르기",
      "60분 안 90% 진입 가능성과 60분 뒤 예상 비율 보기",
      "60분 전 예측 채점(맞춤·놓침·오경보) 확인",
    ],
    placement: "bottom",
  },
  {
    id: "trends-view",
    nav: "trends",
    selectors: ['[data-tour="trends-picker"]', '[data-tour="trends-view"]'],
    extraSelectors: ['[data-tour="nav-trends"]'],
    title: "추세 분석",
    description:
      "전국 모든 사업장을 가나다순으로 골라 굴뚝 하나를 길게 봐요. 6시간부터 30일까지 NOx·SOx 추이와 시각별 측정값 전체를 볼 수 있고, 별표로 즐겨찾기에도 넣을 수 있어요. 굴뚝이 다른 물질도 재면 칩으로 골라 볼 수 있어요(참고용).",
    capabilities: [
      "방향키(↑↓)와 검색으로 전체 사업장 빠르게 넘기기",
      "6시간·12시간·24시간·7일·30일 NOx·SOx 추이 비교",
      "시각별 측정값 표와 별표 즐겨찾기",
    ],
    placement: "right",
  },
  {
    id: "cctv-view",
    nav: "cctv",
    selectors: ['[data-tour="cctv-main-video"]', '[data-tour="cctv-live-monitor"]', '[data-tour="cctv-view"]'],
    extraSelectors: ['[data-tour="nav-cctv"]'],
    title: "CCTV",
    description:
      "굴뚝 카메라 실시간 영상을 가운데 크게 보고, 연기 면적 변화와 경보를 확인하는 화면이에요. 지금은 시연용 화면이에요.",
    capabilities: [
      "실시간 굴뚝 카메라 영상과 현재 연기 면적",
      "최근 5분 연기 면적 그래프와 경보 구간",
      "경보 목록에서 지속 시간·최대 면적·사진 확인",
    ],
    placement: "right",
  },
  {
    id: "top-search",
    nav: "overview",
    selectors: ['[data-tour="top-search"]'],
    title: "전국 사업장 빠른 검색 (Ctrl+K)",
    description:
      "오른쪽 위 돋보기 버튼을 누르거나 어디서든 Ctrl+K를 누르면 전국 사업장 검색 창이 열려요. 사업장 이름·지역·코드로 바로 찾아 상세를 열 수 있어요.",
    capabilities: [
      "단축키 Ctrl+K(Mac은 ⌘K)로 어디서든 검색창 열기",
      "사업장명·지역·코드로 전국 사업장 즉시 찾기",
      "검색 결과 클릭 시 해당 굴뚝 상세 분석 바로 이동",
    ],
    placement: "bottom",
  },
  {
    id: "agent-button",
    nav: "overview",
    selectors: ['#agent-window', '[data-tour="agent-fab"]', '[data-tour="mobile-agent-btn"]'],
    extraSelectors: ['[data-tour="mobile-agent-btn"]', '[data-tour="agent-fab"]'],
    autoOpen: "agent",
    title: "AI에게 묻기",
    description:
      "오른쪽 위 버튼으로 AI 에이전트 창을 열어요. 질문을 입력하면 실시간 데이터 기반의 요약 카드와 표로 답해주고, 필요하면 보고서를 PDF로 저장할 수도 있어요.",
    capabilities: [
      '예시 질문: "지금 위험한 곳 알려줘"',
      '예시 질문: "○○ 사업장 오늘 추세 보여줘"',
      "요약 카드·표 확인 및 분석 보고서 PDF 저장",
    ],
    placement: "left",
  },
  {
    id: "profile-menu",
    nav: "overview",
    selectors: ['[data-tour="profile-dropdown"]', '[data-tour="profile-menu"]'],
    extraSelectors: ['[data-tour="profile-menu"]'],
    autoOpen: "profile",
    title: "프로필 · 화면 설정",
    description:
      "테마(다크·라이트·시스템)와 화면 애니메이션, 세부 그래프 스타일을 바꿀 수 있어요. 사용법을 다시 보고 싶을 때도 이 메뉴에서 튜토리얼을 열 수 있어요.",
    capabilities: [
      "다크·라이트·시스템 테마 및 화면 애니메이션 설정",
      "세부 그래프 스타일 설정 화면으로 이동",
      "'튜토리얼 보기'로 언제든 사용 안내 다시 실행",
    ],
    placement: "left",
  },
  {
    id: "finish",
    nav: "overview",
    title: "이제 시작해 보세요!",
    description:
      "핵심 기능을 모두 둘러봤어요. 궁금한 점이 생기면 오른쪽 위 'AI에게 묻기'나 프로필 메뉴의 '튜토리얼 보기'를 언제든 열어 보세요.",
    capabilities: [
      "관제 화면에서 우선 확인 사업장부터 살펴보기",
      "Ctrl+K로 원하는 사업장 빠르게 검색하기",
      "프로필 메뉴 → 튜토리얼 보기로 언제든 다시 안내받기",
    ],
    placement: "center",
    isFinal: true,
  },
];
