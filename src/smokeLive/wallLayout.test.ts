import { describe, expect, it } from "vitest";
import {
  computeWallLayout,
  WALL_CHART_HEIGHT,
  WALL_COL_GAP,
  WALL_HEADER_HEIGHT,
  WALL_ROW_GAP,
} from "./wallLayout";

describe("computeWallLayout (viewport-fit CCTV monitor wall)", () => {
  it("1920×1080 데스크톱에서 페이지 세로 스크롤 없이 메인 ~1000px · 작은 ~490px · 로그 360px로 맞춘다", () => {
    const res = computeWallLayout({
      viewportW: 1920,
      viewportH: 1080,
      availableW: 1872,
      availableH: 990,
      secondaryCount: 2,
    });

    expect(res.mode).toBe("fit");
    expect(res.logWidth).toBe(360);
    expect(res.chartHeight).toBe(WALL_CHART_HEIGHT);
    expect(res.mainWidth).toBeGreaterThanOrEqual(960);
    expect(res.mainWidth).toBeLessThanOrEqual(1040);
    expect(res.smallWidth).toBeGreaterThanOrEqual(460);
    expect(res.smallWidth).toBeLessThanOrEqual(520);
    // 16:9 비율 유지
    expect(Math.abs(res.mainWidth / res.mainHeight - 16 / 9)).toBeLessThan(0.03);
    expect(Math.abs(res.smallWidth / res.smallHeight - 16 / 9)).toBeLessThan(0.03);
    // 가로·세로 모두 가용 영역 안에 들어옴
    expect(res.leftWidth + WALL_COL_GAP + res.logWidth).toBeLessThanOrEqual(1872);
    expect(WALL_HEADER_HEIGHT + WALL_ROW_GAP + res.wallHeight).toBeLessThanOrEqual(990);
  });

  it("1440×900 데스크톱에서 페이지 세로 스크롤 없이 메인 ~700px · 작은 ~340px · 로그 340px로 맞춘다", () => {
    const res = computeWallLayout({
      viewportW: 1440,
      viewportH: 900,
      availableW: 1392,
      availableH: 810,
      secondaryCount: 2,
    });

    expect(res.mode).toBe("fit");
    expect(res.logWidth).toBe(340);
    expect(res.mainWidth).toBeGreaterThanOrEqual(680);
    expect(res.mainWidth).toBeLessThanOrEqual(730);
    expect(res.smallWidth).toBeGreaterThanOrEqual(330);
    expect(res.smallWidth).toBeLessThanOrEqual(365);
    expect(res.leftWidth + WALL_COL_GAP + res.logWidth).toBeLessThanOrEqual(1392);
    expect(WALL_HEADER_HEIGHT + WALL_ROW_GAP + res.wallHeight).toBeLessThanOrEqual(810);
  });

  it("낮지만 데스크톱 기준을 충족하는 화면(1920×760)에서도 세로 가용 높이를 넘지 않는다", () => {
    const res = computeWallLayout({
      viewportW: 1920,
      viewportH: 760,
      availableW: 1872,
      availableH: 670,
      secondaryCount: 2,
    });

    expect(res.mode).toBe("fit");
    expect(WALL_HEADER_HEIGHT + WALL_ROW_GAP + res.wallHeight).toBeLessThanOrEqual(670);
  });

  it("가로 1200px 미만 또는 세로 760px 미만이면 stacked 모드로 전환한다", () => {
    expect(
      computeWallLayout({
        viewportW: 1199,
        viewportH: 900,
        availableW: 1150,
        availableH: 810,
      }).mode,
    ).toBe("stacked");

    expect(
      computeWallLayout({
        viewportW: 1440,
        viewportH: 759,
        availableW: 1392,
        availableH: 670,
      }).mode,
    ).toBe("stacked");

    expect(
      computeWallLayout({
        viewportW: 390,
        viewportH: 844,
        availableW: 366,
        availableH: 760,
      }).mode,
    ).toBe("stacked");
  });
});
