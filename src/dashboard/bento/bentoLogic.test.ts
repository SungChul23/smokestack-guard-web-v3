import { describe, expect, it } from "vitest";
import type { DayData, Site, SiteState } from "../../data/model";
import type { StackForecast } from "../../forecast/types";
import {
  BRIEFING_TOPICS,
  CAROUSEL_INTERVAL_MS,
  buildBriefingData,
  buildBriefingQuestionPools,
  buildFavoriteStackEntries,
  buildPollutantPoints,
  seriesSegments,
  computeFreshnessMetrics,
  computeRiskExceedDelta,
  computeRpmSweepRatio,
  gaugeArcPoint,
  nextCarouselIndex,
  paginateItems,
  pickRandomBriefingCitations,
  buildQuickSearch,
  buildTrendSiteList,
  siteSortName,
  resolveNonOverlappingLabels,
  stepIndexByKey,
  topExceedState,
} from "./bentoLogic";

describe("bentoLogic 순수 함수", () => {
  it("신선도 점수와 15개 눈금 막대를 지연 시간에 맞게 계산한다", () => {
    const now = Date.UTC(2026, 11, 3, 7, 33);
    const live = computeFreshnessMetrics(now - 3 * 60000, now);
    expect(live.status).toBe("live");
    expect(live.syncLabel).toBe("3분 전 동기화");
    expect(live.filledTicks).toBeGreaterThanOrEqual(12);
    expect(live.totalTicks).toBe(15);

    const delayed = computeFreshnessMetrics(now - 50 * 60000, now);
    expect(delayed.status).toBe("delayed");
    expect(delayed.filledTicks).toBeLessThan(live.filledTicks);

    const empty = computeFreshnessMetrics(null, now);
    expect(empty.filledTicks).toBe(0);
    expect(empty.syncLabel).toBe("동기화 대기");
  });

  it("위험·초과 사업장 수와 직전 시점 대비 변화를 계산한다", () => {
    const sites: Site[] = [
      { id: "S1", name: "가", sido: "서울", sigungu: "중구", address: "", lon: 127, lat: 37, stacks: [{ key: "S1:1", code: "1" }] },
      { id: "S2", name: "나", sido: "부산", sigungu: "남구", address: "", lon: 129, lat: 35, stacks: [{ key: "S2:1", code: "1" }] },
    ];
    const day: DayData = {
      times: [1000, 2000],
      stacks: {
        "S1:1": { nox: ["85", "95"], sox: [null, null], noxLimit: "100", soxLimit: null },
        "S2:1": { nox: ["105", "105"], sox: [null, null], noxLimit: "100", soxLimit: null },
      },
    };
    const res = computeRiskExceedDelta(sites, day, 1);
    expect(res.current).toBe(2);
    expect(res.previous).toBe(1);
    expect(res.delta).toBe(1);
    expect(res.direction).toBe("up");
  });

  it("최신 칸의 TSP 때문에 위험이 돼도 30분 전 대비 변화는 NOx·SOx끼리 센다(12-16)", () => {
    const sites: Site[] = [
      { id: "S1", name: "가", sido: "서울", sigungu: "중구", address: "", lon: 127, lat: 37, stacks: [{ key: "S1:1", code: "1" }] },
    ];
    const day: DayData = {
      times: [1000, 2000],
      stacks: { "S1:1": { nox: ["50", "50"], sox: [null, null], noxLimit: "100", soxLimit: null, now: { tsp: "19", tspLimit: "20" } } },
    };
    const res = computeRiskExceedDelta(sites, day, 1);
    expect(res.current).toBe(1); // 지금 단계는 5종 기준(TSP 95% → 위험)
    expect(res.delta).toBe(0); // 지난 칸에는 TSP가 없어 늘었다고 하지 않는다
    expect(res.direction).toBe("flat");
  });

  it("NOx·SOx 끝점 라벨이 가까우면 최소 간격 이상으로 위아래 분리한다", () => {
    const out = resolveNonOverlappingLabels(
      [
        { id: "nox", text: "NOx 86%", color: "#4C9AFF", rawY: 50 },
        { id: "sox", text: "SOx 85%", color: "#B48CFF", rawY: 53 },
      ],
      20,
      10,
      180,
    );
    expect(out).toHaveLength(2);
    expect(Math.abs(out[1].y - out[0].y)).toBeGreaterThanOrEqual(20);
  });

  it("기간별(6시간/12시간/24시간) NOx·SOx 비율 점 목록을 자른다", () => {
    const times = Array.from({ length: 48 }, (_, i) => Date.UTC(2026, 11, 3, 0, 0) + i * 1800000);
    const day: DayData = {
      times,
      stacks: {
        "S1:1": {
          nox: times.map((_, i) => String(40 + i)),
          sox: times.map((_, i) => String(30 + i)),
          noxLimit: "100",
          soxLimit: "100",
        },
      },
    };
    expect(buildPollutantPoints(day, "S1:1", 47, "6h")).toHaveLength(12);
    expect(buildPollutantPoints(day, "S1:1", 47, "12h")).toHaveLength(24);
    expect(buildPollutantPoints(day, "S1:1", 47, "24h")).toHaveLength(48);
  });

  it("추세선 조각: 끊긴 칸에서 나누고, 혼자 있는 값은 점, 채우기는 조각마다 따로(12-08)", () => {
    const g = seriesSegments([10, 20, null, 30, null, null, 40, 50], (i) => i * 10, (v) => 100 - v, 100);
    expect(g.dots.map((d) => d.v)).toEqual([30]);
    expect(g.lineD.match(/M /g)).toHaveLength(2);
    expect(g.areaD.match(/Z/g)).toHaveLength(2);
    expect(g.last?.v).toBe(50);
    expect(seriesSegments([null, 7], (i) => i, (v) => v, 0)).toMatchObject({ lineD: "", dots: [{ v: 7 }], last: { v: 7 } });
  });

  it("7일·30일은 그만큼(이력이 짧으면 있는 만큼) 칸을 쓰고 날짜를 붙인다", () => {
    const t0 = Date.UTC(2026, 11, 1, 0, 0);
    const long: DayData = {
      times: Array.from({ length: 400 }, (_, i) => t0 + i * 30 * 60000),
      stacks: { "S1:1": { nox: Array(400).fill("50"), sox: Array(400).fill(null), noxLimit: "100", soxLimit: "100" } },
    };
    expect(buildPollutantPoints(long, "S1:1", 399, "7d")).toHaveLength(336);
    expect(buildPollutantPoints(long, "S1:1", 399, "30d")).toHaveLength(400);
    expect(buildPollutantPoints(long, "S1:1", 399, "7d")[0].date).toMatch(/^\d{2}-\d{2}$/);
  });

  it("즐겨찾기한 사업장 목록만 순서대로 즐겨찾기 바로 변환한다", () => {
    const siteA: Site = { id: "A", name: "온산에너지", sido: "울산", sigungu: "울주군", address: "", lon: 129, lat: 35, stacks: [{ key: "A:1", code: "1" }] };
    const siteB: Site = { id: "B", name: "한빛제철", sido: "경북", sigungu: "포항시", address: "", lon: 129, lat: 36, stacks: [{ key: "B:1", code: "1" }] };
    const states: SiteState[] = [
      { site: siteA, ratio: 88, level: "warn", worstStack: "1" },
      { site: siteB, ratio: 95, level: "risk", worstStack: "1" },
    ];
    const day: DayData = {
      times: [1000, 2000, 3000],
      stacks: {
        "A:1": { nox: ["70", "80", "88"], sox: [null, null, null], noxLimit: "100", soxLimit: null },
        "B:1": { nox: ["90", "92", "95"], sox: [null, null, null], noxLimit: "100", soxLimit: null },
      },
    };
    expect(buildFavoriteStackEntries(states, day, 2, [], new Map())).toHaveLength(0);
    const favs = buildFavoriteStackEntries(states, day, 2, ["B", "A"], new Map());
    expect(favs.map((f) => f.siteId)).toEqual(["B", "A"]);
    expect(favs[0].ratio).toBe(95);
    expect(favs[1].deltaPp).toBe(18);
  });

  it("즐겨찾기 5개 이상을 4개씩 페이지네이션하고 범위를 안전하게 보정한다", () => {
    const items = ["S1", "S2", "S3", "S4", "S5"];
    const p0 = paginateItems(items, 0, 4);
    expect(p0.page).toBe(0);
    expect(p0.totalPages).toBe(2);
    expect(p0.slice).toEqual(["S1", "S2", "S3", "S4"]);

    const p1 = paginateItems(items, 1, 4);
    expect(p1.page).toBe(1);
    expect(p1.slice).toEqual(["S5"]);

    const clamped = paginateItems(items, 9, 4);
    expect(clamped.page).toBe(1);
    expect(clamped.slice).toEqual(["S5"]);

    const empty = paginateItems([], 2, 4);
    expect(empty.page).toBe(0);
    expect(empty.totalPages).toBe(1);
    expect(empty.slice).toEqual([]);
  });

  it("5초 캐러셀 인덱스를 앞뒤로 순환 이동한다", () => {
    expect(CAROUSEL_INTERVAL_MS).toBe(5000);
    expect(nextCarouselIndex(0, 5, 1)).toBe(1);
    expect(nextCarouselIndex(4, 5, 1)).toBe(0);
    expect(nextCarouselIndex(0, 5, -1)).toBe(4);
    expect(nextCarouselIndex(2, 5, -1)).toBe(1);
    expect(nextCarouselIndex(0, 0, 1)).toBe(0);
  });

  it("AI 브리핑 예시 질문 풀은 핸드북 없이 상황·예측·법령 3개 주제로 구성되고 직전 항목을 피해 랜덤 순환한다", () => {
    const siteExceed: Site = {
      id: "EX1",
      name: "태백화력",
      sido: "강원",
      sigungu: "태백시",
      address: "",
      lon: 129,
      lat: 37,
      stacks: [{ key: "EX1:2", code: "2" }],
    };
    const states: SiteState[] = [{ site: siteExceed, ratio: 112, level: "exceed", worstStack: "2" }];

    const six = ["상황", "상황", "예측", "예측", "법령", "법령"];
    const briefing = buildBriefingData(states, [], []);
    expect(briefing.citations.map((c) => c.short)).toEqual(six);

    const pools = buildBriefingQuestionPools(states, [], []);
    for (const topic of BRIEFING_TOPICS) {
      expect(pools[topic].length).toBeGreaterThanOrEqual(4); // 직전 2개를 피하고도 2개를 고를 수 있게
      for (const item of pools[topic]) {
        expect(item.short).toBe(topic);
        expect(item.title).not.toContain("핸드북");
        expect(item.question).not.toContain("핸드북");
      }
    }
    expect(pools["상황"].some((item) => item.title.includes("태백화력"))).toBe(true);
    expect(pools["상황"].some((item) => item.question.includes("강원 지역"))).toBe(true);

    const first = pickRandomBriefingCitations(pools, [], () => 0);
    expect(first.map((c) => c.short)).toEqual(six);
    expect(new Set(first.map((c) => c.id)).size).toBe(6); // 같은 질문이 두 번 나오지 않는다

    const second = pickRandomBriefingCitations(pools, first.map((c) => c.id), () => 0);
    expect(second.map((c) => c.short)).toEqual(six);
    for (const c of second) expect(first.map((x) => x.id)).not.toContain(c.id);

    const third = pickRandomBriefingCitations(pools, second.map((c) => c.id), () => 0.99);
    expect(new Set(third.map((c) => c.id)).size).toBe(6);
    for (const c of third) expect(second.map((x) => x.id)).not.toContain(c.id);
  });

  it("AI 브리핑 예측 질문은 실제 예측 굴뚝·지역으로 만든다(12-08)", () => {
    const fc = (name: string, no: string, region: string, item: "nox" | "sox") =>
      ({ facility_name: name, stack_no: no, region, item, stage: "경고", rule: "model_entry", ratio_pct: 70, entry_prob_60m: 0.8, threshold: 0.4 }) as unknown as StackForecast;
    const pools = buildBriefingQuestionPools([], [fc("울산정유", "5", "울산 울주군", "nox"), fc("포항제철", "12", "경북 포항시", "sox")], []);
    const qs = pools["예측"].map((c) => c.question);
    expect(qs.some((q) => q.includes("울산정유 5번 굴뚝"))).toBe(true);
    expect(qs.some((q) => q.includes("포항제철 12번 굴뚝"))).toBe(true);
    expect(qs.some((q) => q.startsWith("울산 지역"))).toBe(true);
  });

  it("추세 분석 사업장 목록은 전체를 가나다 순으로, (주)·㈜는 빼고 비교하고 검색으로 거른다(12-08)", () => {
    const mk = (id: string, name: string, sido = "충남"): SiteState => ({
      site: { id, name, sido, sigungu: "", address: "", lon: 0, lat: 0, stacks: [] },
      ratio: null,
      level: null,
      worstStack: null,
    });
    const states = Array.from({ length: 30 }, (_, i) => mk(`S${i}`, `하${String(i).padStart(2, "0")}공장`)).concat([
      mk("A", "(주)다라화학"), mk("B", "가나에너지"), mk("C", "㈜나라제철", "울산"),
    ]);
    expect(siteSortName("(주)다라화학")).toBe("다라화학");
    const list = buildTrendSiteList(states, "");
    expect(list).toHaveLength(33); // 24곳으로 자르지 않는다
    expect(list.slice(0, 3).map((s) => s.site.name)).toEqual(["가나에너지", "㈜나라제철", "(주)다라화학"]);
    expect(buildTrendSiteList(states, "울산").map((s) => s.site.id)).toEqual(["C"]);
  });

  it("빠른 검색은 전국에서 찾고 12곳으로 자르지 않는다. 이름이 검색어로 시작하는 곳 먼저(12-08)", () => {
    const mk = (id: string, name: string, sido = "충남"): SiteState => ({
      site: { id, name, sido, sigungu: "", address: "", lon: 0, lat: 0, stacks: [] },
      ratio: null,
      level: null,
      worstStack: null,
    });
    const states = Array.from({ length: 40 }, (_, i) => mk(`S${i}`, `가${String(i).padStart(2, "0")}화학`)).concat([
      mk("H", "(주)화학나라"),
    ]);
    const alerts = states.slice(0, 3);
    const empty = buildQuickSearch(states, alerts, "");
    expect(empty).toMatchObject({ total: 3, searching: false });
    const r = buildQuickSearch(states, alerts, "화학");
    expect(r.total).toBe(41);
    expect(r.rows[0].site.id).toBe("H");
    expect(r.rows).toHaveLength(41);
    expect(buildQuickSearch(states, alerts, "화학", 10).rows).toHaveLength(10);
  });

  it("추세 분석 사업장 목록에서 방향키(위/아래/Home/End) 이동 인덱스를 계산한다", () => {
    expect(stepIndexByKey(0, 5, "ArrowDown")).toBe(1);
    expect(stepIndexByKey(4, 5, "ArrowDown")).toBe(4);
    expect(stepIndexByKey(2, 5, "ArrowUp")).toBe(1);
    expect(stepIndexByKey(0, 5, "ArrowUp")).toBe(0);
    expect(stepIndexByKey(3, 5, "Home")).toBe(0);
    expect(stepIndexByKey(1, 5, "End")).toBe(4);
    expect(stepIndexByKey(1, 5, "Enter")).toBeNull();
    expect(stepIndexByKey(0, 0, "ArrowDown")).toBeNull();
  });

  it("반원 게이지 좌표는 0(왼쪽)·0.5(정중앙 위)·1(오른쪽 끝)을 정확히 계산한다", () => {
    const left = gaugeArcPoint(130, 122, 92, 0);
    expect(left.x).toBeCloseTo(38, 4);
    expect(left.y).toBeCloseTo(122, 4);

    const top = gaugeArcPoint(130, 122, 92, 0.5);
    expect(top.x).toBeCloseTo(130, 4);
    expect(top.y).toBeCloseTo(30, 4);

    const right = gaugeArcPoint(130, 122, 92, 1);
    expect(right.x).toBeCloseTo(222, 4);
    expect(right.y).toBeCloseTo(122, 4);
  });

  it("RPM 세리머니 곡선은 0에서 끝(1.0)까지 찍고 잠깐 머문 뒤 목표 비율로 안착한다", () => {
    const target = 0.25;
    expect(computeRpmSweepRatio(target, 0)).toBe(0);
    expect(computeRpmSweepRatio(target, 0.22)).toBeGreaterThan(0.3);
    expect(computeRpmSweepRatio(target, 0.22)).toBeLessThan(0.7);
    expect(computeRpmSweepRatio(target, 0.44)).toBeCloseTo(1, 5);
    expect(computeRpmSweepRatio(target, 0.47)).toBe(1);
    expect(computeRpmSweepRatio(target, 0.5)).toBe(1);
    const returning = computeRpmSweepRatio(target, 0.77);
    expect(returning).toBeGreaterThan(target);
    expect(returning).toBeLessThan(1);
    expect(computeRpmSweepRatio(target, 1)).toBeCloseTo(target, 5);
  });
  it("AI 브리핑: 초과 중 비율이 가장 높은 사업장, 상승 공지는 굴뚝 번호, 법령 조문은 자료와 맞게(12-08)", () => {
    const mk = (id: string, name: string, ratio: number, code: string): SiteState => ({
      site: { id, name, sido: "강원", sigungu: "", address: "", lon: 129, lat: 37, stacks: [{ key: `${id}:${code}`, code }] },
      ratio,
      level: "exceed",
      worstStack: code,
    });
    const states = [mk("A", "가나발전", 104, "1"), mk("B", "다라화력", 131, "3")];
    expect(topExceedState(states)?.site.name).toBe("다라화력");
    expect(buildBriefingData(states, [], []).tail).toContain("다라화력 (131%)");

    const pools = buildBriefingQuestionPools(states, [], [
      { key: "k", siteId: "C", name: "마바제철", stackCode: "91", level: "warn", ratio: 85, delta: 6 },
    ]);
    expect(pools["상황"].find((c) => c.id === "status-top-exceed-site")?.question).toBe("다라화력 3번 굴뚝 지금 측정값과 추세를 알려줘");
    expect(pools["예측"].find((c) => c.id === "pred-top-rising-site")?.question).toContain("마바제철 91번 굴뚝");
    const law = pools["법령"].map((c) => c.question).join(" ");
    expect(law).not.toContain("제32조");
    expect(law).toContain("제33조(개선명령)");
    expect(law).not.toContain("자체개선");
  });
});

// 타입 참조 확인용
export type _Check = SiteState;

describe("chartYMax / chartYTicks (12-08)", () => {
  it("150% 이하는 150, 넘으면 50 단위로 늘리되 300까지", async () => {
    const { chartYMax, chartYTicks } = await import("./bentoLogic");
    expect(chartYMax([10, null, 149])).toBe(150);
    expect(chartYMax([222])).toBe(250);
    expect(chartYMax([304, 50])).toBe(300);
    expect(chartYTicks(150)).toEqual([0, 50, 100, 150]);
    expect(chartYTicks(250)).toEqual([0, 50, 100, 200, 250]);
    expect(chartYTicks(300)).toEqual([0, 50, 100, 200, 300]);
    expect(chartYTicks(200)).toEqual([0, 50, 100, 200]);
  });
});

describe("빈 칸 이유·빈 구간 (12-09)", () => {
  it("missingReason: 원문 없음 → 미수신, 상태 문구는 그대로, 기준값 없음", async () => {
    const { missingReason } = await import("./bentoLogic");
    expect(missingReason(null, "100", null)).toBe("미수신");
    expect(missingReason("통신불량", "100", null)).toBe("통신불량");
    expect(missingReason("12.5", null, null)).toBe("기준값 없음");
    expect(missingReason("12.5", "100", 12.5)).toBeNull();
  });

  it("missingRuns: 보이는 물질이 모두 빈 칸이 2칸 이상 이어진 곳, 앞뒤 값이 있으면 closed", async () => {
    const { missingRuns } = await import("./bentoLogic");
    const pt = (nox: number | null, sox: number | null) => ({ slot: 0, label: "", date: "", nox, sox });
    const pts = [pt(1, 1), pt(null, null), pt(null, null), pt(null, 2), pt(null, null), pt(3, null), pt(null, null), pt(null, null)];
    expect(missingRuns(pts, ["nox", "sox"])).toEqual([
      { from: 1, to: 2, closed: true },
      { from: 6, to: 7, closed: false },
    ]);
    expect(missingRuns(pts, ["nox"])).toEqual([
      { from: 1, to: 4, closed: true },
      { from: 6, to: 7, closed: false },
    ]);
    expect(missingRuns([pt(null, null), pt(null, null)], ["nox"])).toEqual([]);
  });
});
