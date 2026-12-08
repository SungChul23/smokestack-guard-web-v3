// 코치마크 튜토리얼 단계 정의.
// 새 단계를 추가하거나 문구를 다듬을 때는 이 파일만 수정하면 된다.

export type TourNavKey = "overview" | "map" | "alerts" | "trends" | "cctv";

export type TourPlacement = "auto" | "bottom" | "top" | "left" | "right" | "center";

export interface TourStep {
  id: string;
  /** 강조할 대상 요소의 CSS 선택자 목록(앞에서부터 화면에 보이는 첫 요소 사용). 없으면 중앙 카드 표시 */
  selectors?: readonly string[];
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
      "지도·경고 목록·추세 분석·AI 에이전트를 한 화면에서 활용",
    ],
    placement: "center",
  },
  {
    id: "main-nav",
    nav: "overview",
    selectors: ['[data-tour="main-nav"]'],
    title: "주 메뉴 (관제 · 지도 · 경고 목록 · 추세 분석 · CCTV)",
    description:
      "원하는 업무 화면으로 바로 이동하는 5개 메뉴예요. 현재 보고 있는 메뉴가 강조 표시되고, 경고 목록 옆 배지로 주의 이상 사업장 수를 바로 확인할 수 있어요.",
    capabilities: [
      "관제·지도·경고 목록·추세 분석·CCTV 즉시 전환",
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
      "하단 버튼으로 전체 경고 목록 바로 이동",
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
      "클릭 시 AI 사전 예측 굴뚝만 모아 경고 목록 열기",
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
      "즐겨찾기한 굴뚝이나 목록에서 사업장을 선택하면 상세 분석 창이 열려요. 측정값 추이, 60분 뒤 AI 예측, 판단 근거 TOP 3까지 한곳에서 볼 수 있어요.",
    capabilities: [
      "사업장 클릭으로 굴뚝별 NOx·SOx 측정값 추이 확인",
      "60분 뒤 위험 구간 진입 확률과 예상 비율 보기",
      "판단 근거 TOP 3로 위험도가 올라간 주요 원인 파악",
    ],
    placement: "top",
  },
  {
    id: "map-view",
    nav: "map",
    selectors: ['[data-tour="map-mode"]', '[data-tour="map-view"]'],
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
    title: "경고 목록",
    description:
      "주의(≥70%) 이상이거나 AI 사전 예측에 해당하는 사업장을 표로 모아 보여줘요. 단계 필터와 검색창으로 원하는 사업장을 빠르게 찾을 수 있어요.",
    capabilities: [
      "초과·위험·경고·주의·AI 사전 예측 단계별 필터링",
      "사업장명·지역·코드로 목록 즉시 검색",
      "행 클릭으로 굴뚝 상세 분석 패널 바로 열기",
    ],
    placement: "bottom",
  },
  {
    id: "trends-view",
    nav: "trends",
    selectors: ['[data-tour="trends-picker"]', '[data-tour="trends-view"]'],
    title: "추세 분석",
    description:
      "왼쪽에서 사업장을 고르면 30분 주기 NOx·SOx 실측 추이와 60분 뒤 AI 예측, 최근 측정값 표를 나란히 비교할 수 있어요. 상단 종 아이콘에서는 상승 추세 알림도 모아 볼 수 있어요.",
    capabilities: [
      "방향키(↑↓)로 사업장을 빠르게 넘기며 추세 비교",
      "굴뚝별 NOx·SOx 실측 그래프와 AI 예측 함께 확인",
      "상단 종 모양 알림 아이콘에서 상승 추세 알림 확인",
    ],
    placement: "right",
  },
  {
    id: "cctv-view",
    nav: "cctv",
    selectors: ['[data-tour="cctv-live-monitor"]', '[data-tour="cctv-view"]'],
    title: "CCTV",
    description:
      "굴뚝 영상에서 연기를 감지한 구간과 면적 변화를 타임라인과 이벤트 로그로 확인하는 화면이에요. 지금은 시연용 화면이에요.",
    capabilities: [
      "카메라 영상에서 연기 감지 확정 시각과 지속 시간 확인",
      "타임라인 클릭으로 연기 시작·최대 면적 시점 이동",
      "이벤트 로그로 감지 확정·종료 이력 한눈에 보기",
    ],
    placement: "bottom",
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
    selectors: ['[data-tour="agent-fab"]', '[data-tour="mobile-agent-btn"]'],
    title: "AI에게 묻기",
    description:
      "오른쪽 위 버튼으로 AI 에이전트 창을 열어요. 질문을 입력하면 실시간 데이터 기반의 요약 카드와 표로 답해주고, 필요하면 보고서를 PDF로 저장할 수도 있어요.",
    capabilities: [
      '예시 질문: "지금 위험한 곳 알려줘"',
      '예시 질문: "○○ 사업장 오늘 추세 보여줘"',
      "요약 카드·표 확인 및 분석 보고서 PDF 저장",
    ],
    placement: "bottom",
  },
  {
    id: "profile-menu",
    nav: "overview",
    selectors: ['[data-tour="profile-menu"]'],
    title: "프로필 · 화면 설정",
    description:
      "테마(다크·라이트·시스템)와 화면 애니메이션, 세부 그래프 스타일을 바꿀 수 있어요. 사용법을 다시 보고 싶을 때도 이 메뉴에서 튜토리얼을 열 수 있어요.",
    capabilities: [
      "다크·라이트·시스템 테마 및 화면 애니메이션 설정",
      "세부 그래프 스타일 설정 화면으로 이동",
      "'튜토리얼 보기'로 언제든 사용 안내 다시 실행",
    ],
    placement: "bottom",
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
