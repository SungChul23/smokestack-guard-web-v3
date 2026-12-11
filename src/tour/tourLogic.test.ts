import { describe, expect, it } from "vitest";
import { TOUR_STEPS, type TourStep } from "./steps";
import {
  clampMobileSpotlight,
  computeMobileDock,
  computePopoverPosition,
  computeSmartScrollDelta,
  computeSpotlightRect,
  findNextReachableStepIndex,
  hasSeenTourPrompt,
  intersectionArea,
  markTourPromptSeen,
  TOUR_PROMPT_SEEN_KEY,
} from "./tourLogic";

describe("tourLogic — 스포트라이트 · 말풍선 배치 · 단계 건너뛰기 · 첫 방문 저장", () => {
  it("스포트라이트 좌표는 대상 사각형에 패딩을 더하고 뷰포트 안으로 클램프한다", () => {
    const spot = computeSpotlightRect(
      { top: 2, left: 2, width: 200, height: 60 },
      { width: 1280, height: 800 },
      8,
    );
    expect(spot.left).toBe(4);
    expect(spot.top).toBe(4);
    expect(spot.width).toBe(206);
    expect(spot.height).toBe(66);
  });

  it("말풍선은 선호 위치에 공간이 충분하면 그쪽에, 부족하면 반대편에 배치하고 화면 안으로 클램프한다", () => {
    const vp = { width: 1280, height: 800 };
    // 상단 가까이 있는 대상 → 아래쪽(bottom) 배치
    const topSpot = { top: 20, left: 400, width: 200, height: 48 };
    const bottomLayout = computePopoverPosition(topSpot, { width: 360, height: 240 }, vp, "bottom");
    expect(bottomLayout.placement).toBe("bottom");
    expect(bottomLayout.top).toBeGreaterThanOrEqual(topSpot.top + topSpot.height);

    // 화면 맨 아래 있는 대상 → 선호가 bottom이어도 공간 부족해 top으로 자동 전환
    const lowSpot = { top: 720, left: 950, width: 160, height: 50 };
    const flipped = computePopoverPosition(lowSpot, { width: 360, height: 240 }, vp, "bottom");
    expect(flipped.placement).toBe("top");
    expect(flipped.left + 360).toBeLessThanOrEqual(vp.width - 14);
    expect(flipped.top).toBeGreaterThanOrEqual(14);
  });

  it("가로로 넓은 바가 화면 정중앙이나 위쪽에 가려질 때 computeSmartScrollDelta가 겹치지 않는 상단 대역으로 스크롤량을 계산한다", () => {
    const vp = { width: 1440, height: 900 };
    const popover = { width: 550, height: 450 };
    // 6번(하단)에서 7번(즐겨찾기 바)으로 올라올 때: 바가 화면 위로 벗어나 있음
    const offscreenBar = { top: -120, left: 40, width: 1360, height: 64 };
    const delta = computeSmartScrollDelta(offscreenBar, popover, vp, "bottom");
    const newTop = offscreenBar.top - delta;
    expect(newTop).toBeGreaterThanOrEqual(96);
    expect(newTop).toBeLessThanOrEqual(180);
    // 이동 후 말풍선 배치 시 스포트라이트와 전혀 겹치지 않아야 한다
    const spot = computeSpotlightRect({ ...offscreenBar, top: newTop }, vp, 8);
    const pos = computePopoverPosition(spot, popover, vp, "bottom");
    expect(
      intersectionArea(
        { top: pos.top, left: pos.left, width: popover.width, height: popover.height },
        spot,
      ),
    ).toBe(0);
  });

  it("보조 스포트라이트(avoidRects)가 있을 때 말풍선이 주·보조 스포트라이트를 모두 피하는 방향을 선택한다", () => {
    const vp = { width: 1440, height: 900 };
    const primary = { top: 100, left: 820, width: 560, height: 56 };
    const navMenu = { top: 14, left: 540, width: 96, height: 42 };
    const pos = computePopoverPosition(
      primary,
      { width: 520, height: 420 },
      vp,
      "bottom",
      16,
      14,
      [navMenu],
    );
    const popBox = { top: pos.top, left: pos.left, width: 520, height: 420 };
    expect(intersectionArea(popBox, primary)).toBe(0);
    expect(intersectionArea(popBox, navMenu)).toBe(0);
  });

  it("스포트라이트가 없으면 화면 정중앙에 배치한다", () => {
    const centered = computePopoverPosition(null, { width: 400, height: 300 }, { width: 1200, height: 800 });
    expect(centered.placement).toBe("center");
    expect(centered.left).toBe(400);
    expect(centered.top).toBe(250);
  });

  it("현재 탭에서 대상 요소가 없는 단계는 자동으로 건너뛴다", () => {
    const sampleSteps: TourStep[] = [
      { id: "s0", title: "환영", description: "", capabilities: [] },
      { id: "s1", nav: "overview", selectors: ["#missing"], title: "없는 요소", description: "", capabilities: [] },
      { id: "s2", nav: "overview", selectors: ["#present"], title: "있는 요소", description: "", capabilities: [] },
      { id: "s3", nav: "map", selectors: ["#other-tab"], title: "다른 탭", description: "", capabilities: [] },
    ];

    const next = findNextReachableStepIndex(
      sampleSteps,
      0,
      1,
      "overview",
      (s) => s.id === "s2",
    );
    expect(next).toBe(2);

    // 다른 탭에 속한 단계는 탭 전환 후 확인하도록 건너뛰지 않고 선택된다
    const nextTab = findNextReachableStepIndex(
      sampleSteps,
      2,
      1,
      "overview",
      () => false,
    );
    expect(nextTab).toBe(3);
  });

  it("첫 방문 안내 localStorage 플래그를 읽고 기록한다", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    };
    expect(hasSeenTourPrompt(storage)).toBe(false);
    markTourPromptSeen(storage);
    expect(mem.get(TOUR_PROMPT_SEEN_KEY)).toBe("1");
    expect(hasSeenTourPrompt(storage)).toBe(true);
  });

  it("실제 튜토리얼 단계 정의가 환영으로 시작해 완료로 끝나며 탭별 다중 하이라이트와 자동 펼침 설정을 포함한다", () => {
    expect(TOUR_STEPS.length).toBeGreaterThanOrEqual(14);
    expect(TOUR_STEPS[0].id).toBe("welcome");
    expect(TOUR_STEPS[TOUR_STEPS.length - 1].isFinal).toBe(true);
    expect(TOUR_STEPS[TOUR_STEPS.length - 1].title).toBe("이제 시작해 보세요!");

    expect(TOUR_STEPS.find((s) => s.id === "map-view")?.extraSelectors).toContain('[data-tour="nav-map"]');
    expect(TOUR_STEPS.find((s) => s.id === "alerts-view")?.extraSelectors).toContain('[data-tour="nav-alerts"]');
    expect(TOUR_STEPS.find((s) => s.id === "trends-view")?.extraSelectors).toContain('[data-tour="nav-trends"]');

    const cctv = TOUR_STEPS.find((s) => s.nav === "cctv");
    expect(cctv?.description).toContain("지금은 시연용 화면이에요");
    expect(cctv?.selectors?.[0]).toBe('[data-tour="cctv-main-video"]');
    expect(cctv?.extraSelectors).toContain('[data-tour="nav-cctv"]');

    const ai = TOUR_STEPS.find((s) => s.id === "agent-button");
    expect(ai?.autoOpen).toBe("agent");
    expect(ai?.capabilities.join(" ")).toContain("지금 위험한 곳 알려줘");
    expect(ai?.capabilities.join(" ")).toContain("○○ 사업장 오늘 추세 보여줘");

    const profile = TOUR_STEPS.find((s) => s.id === "profile-menu");
    expect(profile?.autoOpen).toBe("profile");
  });

  it("모바일 도킹은 하단 탭바 강조 시 상단(top), 상단/중단 대상 시 하단(bottom), 대상 없을 시 중앙(center)을 반환하고 큰 카드 스포트라이트를 클램프한다", () => {
    const mobileVp = { width: 390, height: 844 };
    expect(computeMobileDock(null, mobileVp)).toBe("center");
    // 하단 탭바
    expect(
      computeMobileDock({ top: 778, left: 4, width: 382, height: 62 }, mobileVp),
    ).toBe("top");
    // 상단 검색 버튼
    expect(
      computeMobileDock({ top: 8, left: 240, width: 48, height: 48 }, mobileVp),
    ).toBe("bottom");

    // 긴 전체 카드(지도/CCTV 등)는 하단 시트와 겹치지 않게 상단 가시 영역으로 클램프된다
    const tallCard = { top: 64, left: 6, width: 378, height: 620 };
    const clamped = clampMobileSpotlight(tallCard, mobileVp, "bottom");
    expect(clamped.top + clamped.height).toBeLessThanOrEqual(Math.round(mobileVp.height * 0.44));
    expect(clamped.height).toBeGreaterThanOrEqual(96);
  });
});
