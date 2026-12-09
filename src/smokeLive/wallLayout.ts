// CCTV 모니터 벽 한 화면 맞춤 크기 계산 순수 로직.
// - 데스크톱(가로 >= 1200px, 세로 >= 760px):
//   [메인 16:9] + [오른쪽 작은 2대 위아래 16:9] + [아래 가로 전체 5분 그래프(~110px)] + [오른쪽 로그(같은 높이)]
//   가 페이지 세로 스크롤 없이 한 화면(100dvh) 안에 딱 맞게 들어가도록 치수를 계산한다.
// - 그보다 좁거나 낮으면 stacked 모드로 전환해 세로 스크롤을 허용한다.

export const WALL_MIN_DESKTOP_W = 1200;
export const WALL_MIN_DESKTOP_H = 760;
export const WALL_CHART_HEIGHT = 110;
export const WALL_HEADER_HEIGHT = 36;
export const WALL_COL_GAP = 12;
export const WALL_ROW_GAP = 10;
export const WALL_SMALL_GAP = 10;

export interface WallLayoutInput {
  /** 브라우저 뷰포트 가로(px) */
  viewportW: number;
  /** 브라우저 뷰포트 세로(px) */
  viewportH: number;
  /** CCTV 탭 영역 가용 가로(px) */
  availableW: number;
  /** CCTV 탭 영역 가용 세로(px) */
  availableH: number;
  /** 보조(작은) 카메라 대수 (기본 2대) */
  secondaryCount?: number;
}

export interface WallLayoutResult {
  /** true이면 한 화면 고정 배치(페이지 세로 스크롤 없음) */
  mode: "fit" | "stacked";
  /** 오른쪽 로그 패널 너비(px) */
  logWidth: number;
  /** 메인 카메라 가로·세로(16:9, px) */
  mainWidth: number;
  mainHeight: number;
  /** 작은 카메라 가로·세로(16:9, px) */
  smallWidth: number;
  smallHeight: number;
  /** 왼쪽 열(카메라 줄 + 그래프) 총 너비(px) */
  leftWidth: number;
  /** 왼쪽 열(카메라 줄 + 그래프) 및 오른쪽 로그 공통 높이(px) */
  wallHeight: number;
  /** 그래프 높이(px) */
  chartHeight: number;
}

const ASPECT = 16 / 9;

export function computeWallLayout(input: WallLayoutInput): WallLayoutResult {
  const { viewportW, viewportH, availableW, availableH, secondaryCount = 2 } = input;
  const logWidth = viewportW >= 1600 ? 360 : 340;

  if (viewportW < WALL_MIN_DESKTOP_W || viewportH < WALL_MIN_DESKTOP_H) {
    return {
      mode: "stacked",
      logWidth,
      mainWidth: 0,
      mainHeight: 0,
      smallWidth: 0,
      smallHeight: 0,
      leftWidth: 0,
      wallHeight: 0,
      chartHeight: WALL_CHART_HEIGHT,
    };
  }

  // 상단 제목 줄 + 여백을 뺀 본문 가용 높이
  const bodyMaxH = Math.max(320, availableH - WALL_HEADER_HEIGHT - WALL_ROW_GAP);
  // 카메라 줄 최대 높이 = 본문 높이 - 그래프(110px) - 간격
  const camMaxH = Math.max(200, bodyMaxH - WALL_CHART_HEIGHT - WALL_ROW_GAP);
  // 왼쪽 열 최대 가로 = 전체 가용 가로 - 로그 너비 - 열 간격
  const leftMaxW = Math.max(540, availableW - logWidth - WALL_COL_GAP);

  const hasSecondary = secondaryCount > 0;
  let maxHByWidth: number;
  if (hasSecondary) {
    // mainW + smallGap + smallW <= leftMaxW
    // mainW = mainH * 16/9, smallW = ((mainH - smallGap) / 2) * 16/9
    // => mainH * (8/3) + smallGap - smallGap * (8/9) <= leftMaxW
    maxHByWidth = (leftMaxW - WALL_SMALL_GAP + (WALL_SMALL_GAP * ASPECT) / 2) / (ASPECT * 1.5);
  } else {
    maxHByWidth = leftMaxW / ASPECT;
  }

  const mainHeight = Math.max(200, Math.floor(Math.min(camMaxH, maxHByWidth)));
  const mainWidth = Math.round(mainHeight * ASPECT);

  const smallHeight = hasSecondary ? Math.max(96, Math.floor((mainHeight - WALL_SMALL_GAP) / 2)) : 0;
  const smallWidth = hasSecondary ? Math.round(smallHeight * ASPECT) : 0;

  // 정수 반올림 오차로 leftMaxW를 1~2px 넘지 않도록 보정
  const rawLeftWidth = hasSecondary ? mainWidth + WALL_SMALL_GAP + smallWidth : mainWidth;
  const leftWidth = Math.min(leftMaxW, rawLeftWidth);
  const wallHeight = mainHeight + WALL_ROW_GAP + WALL_CHART_HEIGHT;

  return {
    mode: "fit",
    logWidth,
    mainWidth,
    mainHeight,
    smallWidth,
    smallHeight,
    leftWidth,
    wallHeight,
    chartHeight: WALL_CHART_HEIGHT,
  };
}
