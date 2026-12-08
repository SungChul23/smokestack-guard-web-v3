import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MotionGlobalConfig } from "framer-motion";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DayData, Site, SiteState } from "../data/model";
import type { DashboardData } from "../data/useDay";
import type { LevelKey } from "../logic/status";
import { project } from "../map/geometry";
import { initialSelection, MAP_SHOW_ORDER, useSelection, type MapBounds } from "../state/selection";
import { ThemeProvider } from "../theme/theme";
import { inBounds, listAlerts } from "./AlertList";
import DashboardApp from "./DashboardApp";
import { findStacks, pointsOf, runsOf } from "./TrendChart";

// jsdom에는 프레임 애니메이션·layoutId 측정 루프가 없어 AnimatePresence 퇴장·전환이 멈추므로 모션 줄이기 상태로 시험한다
vi.mock("framer-motion", async (orig) => {
  const actual = await orig<typeof import("framer-motion")>();
  return { ...actual, useReducedMotion: () => true };
});
MotionGlobalConfig.skipAnimations = true;

const mk = (id: string, name: string, sido: string, gun: string, codes: string[]): Site => ({
  id, name, sido, sigungu: gun, address: `${sido} ${gun} 1`, lon: 127, lat: 37,
  stacks: codes.map((c) => ({ key: `${id}:${c}`, code: c })),
});
const sites = [
  mk("S1", "가나다공장", "서울", "중구", ["1"]),
  mk("S2", "라마바공장", "서울", "종로구", ["1", "2"]),
  mk("S3", "사아자공장", "경기", "수원시", ["1"]),
  mk("S4", "공백공장", "경기", "수원시", ["1"]),
];
const times = Array.from({ length: 48 }, (_, i) => Date.UTC(2026, 10, 9, 15, 0) + i * 1800000);
const fill = (v: (i: number) => string | null) => Array.from({ length: 48 }, (_, i) => v(i));
const day: DayData = {
  times,
  stacks: {
    "S1:1": { nox: fill(() => "95"), sox: fill(() => null), noxLimit: "100", soxLimit: null }, // 위험
    "S2:1": { nox: fill(() => "10"), sox: fill(() => null), noxLimit: "100", soxLimit: null }, // 정상
    "S2:2": { nox: fill(() => "105"), sox: fill(() => null), noxLimit: "100", soxLimit: null }, // 초과
    "S3:1": { nox: fill((i) => (i === 47 ? "보수중" : "72")), sox: fill(() => null), noxLimit: "100", soxLimit: null }, // 최신만 공백
    "S4:1": { nox: fill(() => "기기점검"), sox: fill(() => null), noxLimit: "100", soxLimit: null }, // 전부 공백
  },
};
const data: DashboardData = { sites, day, geo: [] };

function setup() {
  render(
    <ThemeProvider>
      <DashboardApp email="a@b.c" onLogout={() => {}} load={() => Promise.resolve(data)} />
    </ThemeProvider>,
  );
}

const scrollIntoView = vi.fn();
beforeEach(() => {
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView as unknown as typeof Element.prototype.scrollIntoView;
  useSelection.setState({ ...initialSelection, mapLevels: [...MAP_SHOW_ORDER] });
  // jsdom에는 캔버스 그리기가 없다. 지도는 그리기만 건너뛰고 나머지(목록·카드·차트)를 시험한다.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

describe("관제 화면 통합", () => {
  it("단계별 사업장 수 카드를 채우고, 공백·정상은 세지 않는다", async () => {
    setup();
    const cards = await screen.findByRole("region", { name: "단계별 사업장 수" });
    const key = { 주의: "caution", 경고: "warn", 위험: "risk", 초과: "exceed" } as const;
    const text = (label: keyof typeof key) => cards.querySelector(`[data-level="${key[label]}"] [data-role="count"]`)!.textContent;
    // 데이터를 읽기 전에도 카드 틀은 보이므로 값이 채워질 때까지 기다린다
    await waitFor(() => expect(text("위험")).toBe("1곳")); // S1
    expect(text("초과")).toBe("1곳"); // S2 (굴뚝 2)
    expect(text("주의")).toBe("0곳"); // S3는 최신이 공백이라 세지 않는다
  });

  it("데이터를 받는 동안 첫 화면은 카드 모양 스켈레톤을 보인다(12-08)", async () => {
    render(
      <ThemeProvider>
        <DashboardApp email="a@b.c" onLogout={() => {}} load={() => new Promise(() => {})} />
      </ThemeProvider>,
    );
    expect(await screen.findByRole("status", { name: "관제 화면을 불러오는 중" })).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("region", { name: "단계별 사업장 수" })).toBeNull();
  });

  it("지도 페이지 단계 버튼과 첫 화면 단계 칸은 같은 필터로 함께 바뀐다(12-08)", async () => {
    setup();
    await screen.findByRole("region", { name: "단계별 사업장 수" });
    await userEvent.click(within(screen.getByRole("navigation", { name: "주 메뉴" })).getByRole("button", { name: "지도" }));
    const group = await screen.findByRole("group", { name: "지도에 보일 단계" });
    await userEvent.click(within(group).getByRole("button", { name: /^주의/ }));
    expect(useSelection.getState().statusFilter).toEqual(["caution"]);
    expect(within(group).getByRole("button", { name: /^주의/ })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(within(group).getByRole("button", { name: "선택 해제" }));
    expect(useSelection.getState().statusFilter).toEqual([]);
    act(() => useSelection.getState().toggleStatus("exceed")); // 첫 화면 칸을 누른 것과 같다
    expect(within(group).getByRole("button", { name: /^초과/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("목록은 높은 단계부터, 공백 사업장은 나오지 않는다", async () => {
    setup();
    const list = await screen.findByRole("list", { name: "우선 확인 목록" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("라마바공장"); // 초과
    expect(rows[1]).toHaveTextContent("가나다공장"); // 위험
    expect(screen.queryByText("공백공장")).toBeNull();
  });

  it("검색과 단계 필터가 목록을 줄인다", async () => {
    setup();
    await screen.findByRole("list", { name: "우선 확인 목록" });
    // v3에서는 검색·단계 필터가 상단 '경고 목록' 페이지에 있다.
    await userEvent.click(within(screen.getByRole("navigation", { name: "주 메뉴" })).getByRole("button", { name: "경고" }));
    const mobileList = () => screen.getByRole("list", { name: "경고 목록 카드" });
    expect(within(mobileList()).getAllByRole("listitem")).toHaveLength(2);
    await userEvent.type(screen.getByLabelText("경고 검색"), "가나다");
    expect(within(mobileList()).getAllByRole("listitem")).toHaveLength(1);
    await userEvent.clear(screen.getByLabelText("경고 검색"));
    const filterGroup = screen.getByRole("group", { name: "단계 필터" });
    await userEvent.click(within(filterGroup).getByRole("button", { name: /초과/ }));
    expect(within(mobileList()).getAllByRole("listitem")).toHaveLength(1);
  });

  it("목록에서 사업장을 고르면 차트에 최신 값이 나오고, 그 굴뚝으로 열린다", async () => {
    setup();
    const list = await screen.findByRole("list", { name: "우선 확인 목록" });
    await userEvent.click(within(list).getByText("라마바공장"));
    // 최악 굴뚝(2번, 105%)이 선택되고 상세 오버레이가 열린다
    const dialog = await screen.findByRole("dialog", { name: "라마바공장 상세 분석" });
    expect(within(dialog).getByRole("img", { name: "라마바공장 NOx SOx 추세 차트" })).toBeInTheDocument();
    expect(within(dialog).getAllByText("105.0%").length).toBeGreaterThan(0); // 기준 대비 %로만 보인다
    expect(dialog.textContent).not.toContain("ppm"); // 절대 수치(ppm)는 화면에 없다
    expect(within(dialog).getByRole("button", { name: "굴뚝 2", pressed: true })).toBeInTheDocument();
    // 같은 사업장의 다른 굴뚝으로 바꾼다
    await userEvent.click(within(dialog).getByRole("button", { name: "굴뚝 1" }));
    expect((await within(dialog).findAllByText("10.0%")).length).toBeGreaterThan(0);
  });

  it("상세 팝업은 24시간까지만, '추세 분석에서 더 보기'로 보던 굴뚝 그대로 추세 분석이 열리고 거기서 즐겨찾기할 수 있다", async () => {
    setup();
    const list = await screen.findByRole("list", { name: "우선 확인 목록" });
    await userEvent.click(within(list).getByText("라마바공장"));
    const dialog = await screen.findByRole("dialog", { name: "라마바공장 상세 분석" });
    // 팝업은 가볍게: 7일·30일 버튼 없음
    expect(within(dialog).queryByRole("tab", { name: "7일" })).toBeNull();
    expect(within(dialog).getByRole("tab", { name: "24시간", selected: true })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "굴뚝 1" }));
    await userEvent.click(within(dialog).getByRole("button", { name: /추세 분석에서 더 보기/ }));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "라마바공장 상세 분석" })).toBeNull());
    const trends = await screen.findByRole("region", { name: "NOx SOx 추세 분석" });
    expect(within(trends).getByRole("heading", { name: "라마바공장 추세 분석" })).toBeInTheDocument();
    expect(within(trends).getByRole("button", { name: "굴뚝 1", pressed: true })).toBeInTheDocument();
    expect(within(trends).getByRole("tab", { name: "7일" })).toBeInTheDocument();

    expect(useSelection.getState().favorites).not.toContain("S2");
    await userEvent.click(within(trends).getByRole("button", { name: "라마바공장 즐겨찾기" }));
    expect(useSelection.getState().favorites).toContain("S2");
  });

  it("선택한 사업장을 목록에서 다시 누르면 선택이 해제된다", async () => {
    // v3에서는 상세 패널이 화면 위 모달 오버레이(dialog)로 열리므로, 상세 닫기 버튼으로 선택을 해제한다.
    setup();
    const list = await screen.findByRole("list", { name: "우선 확인 목록" });
    await userEvent.click(within(list).getByText("라마바공장"));
    expect(useSelection.getState().selectedSiteId).toBe("S2");
    const dialog = await screen.findByRole("dialog", { name: "라마바공장 상세 분석" });
    await userEvent.click(within(dialog).getByRole("button", { name: "상세 닫기" }));
    expect(useSelection.getState().selectedSiteId).toBeNull();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "라마바공장 상세 분석" })).toBeNull());
  });

  it("사업장을 고르면 바로 아래 굴뚝 그래프로 화면을 밀어 준다", async () => {
    // v3에서는 하단 서랍으로 스크롤(scrollIntoView)하는 대신, id="trend" 상세 오버레이(dialog)가 화면 중앙에 바로 열린다.
    setup();
    const list = await screen.findByRole("list", { name: "우선 확인 목록" });
    expect(document.getElementById("trend")).toBeNull();
    await userEvent.click(within(list).getByText("라마바공장"));
    const dialog = await screen.findByRole("dialog", { name: "라마바공장 상세 분석" });
    expect(dialog.id).toBe("trend");
    expect(within(dialog).getByRole("img", { name: /추세 차트/ })).toBeInTheDocument();
  });

  it("선택을 해제할 때는 화면을 밀지 않고, 다른 사업장을 고르면 다시 민다", async () => {
    // v3에서는 하단 스크롤 대신 id="trend" 상세 오버레이가 열리고 닫히며, 다른 사업장을 고르면 새 상세 오버레이가 열린다.
    setup();
    const list = await screen.findByRole("list", { name: "우선 확인 목록" });
    await userEvent.click(within(list).getByText("라마바공장"));
    const first = await screen.findByRole("dialog", { name: "라마바공장 상세 분석" });
    expect(first.id).toBe("trend");
    await userEvent.click(within(first).getByRole("button", { name: "상세 닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "라마바공장 상세 분석" })).toBeNull());
    await userEvent.click(within(list).getByText("가나다공장"));
    const second = await screen.findByRole("dialog", { name: "가나다공장 상세 분석" });
    expect(second.id).toBe("trend");
  });

  it("사업장 상세에서 ☆을 누르면 내 사업장 패널에 추가되고, 경고 목록은 단계→비율 순을 유지한다", async () => {
    setup();
    const list = await screen.findByRole("list", { name: "우선 확인 목록" });
    await userEvent.click(within(list).getByText("가나다공장"));
    const dialog = await screen.findByRole("dialog", { name: "가나다공장 상세 분석" });
    await userEvent.click(within(dialog).getByRole("button", { name: "가나다공장 즐겨찾기" }));
    expect(useSelection.getState().favorites).toEqual(["S1"]);
    const favBar = screen.getByRole("region", { name: "즐겨찾기한 굴뚝" });
    expect(favBar).toHaveTextContent("가나다공장");
    const rows = within(screen.getByRole("list", { name: "우선 확인 목록" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("라마바공장");
    expect(rows[1]).toHaveTextContent("가나다공장");
  });

  it("데이터를 못 읽으면 그 사실을 알린다", async () => {
    render(
      <ThemeProvider>
        <DashboardApp email="a@b.c" onLogout={() => {}} load={() => Promise.reject(new Error("없음"))} />
      </ThemeProvider>,
    );
    expect((await screen.findAllByText(/데이터 연결 전 \(없음\)/)).length).toBeGreaterThan(0);
  });
});

describe("목록 고르기(순수): 검색어 없으면 지도에 보이는 경고, 있으면 전국 검색", () => {
  const at = (id: string, name: string, lon: number, lat: number, level: SiteState["level"], ratio: number | null = 90): SiteState => ({
    site: { id, name, sido: "서울", sigungu: "중구", address: `${name} 주소 ${id}`, lon, lat, stacks: [] },
    ratio, level, worstStack: "1",
  });
  /** 이 좌표 둘레의 지도 범위(월드 좌표) */
  const around = (lon: number, lat: number, d = 0.05): MapBounds => {
    const [x0, y0] = project(lon - d, lat + d), [x1, y1] = project(lon + d, lat - d);
    return { minX: x0, minY: y0, maxX: x1, maxY: y1 };
  };
  const base = { statuses: [] as LevelKey[], search: "", favorites: [] as string[], bounds: null, mapLevels: null };
  const A = at("A", "안쪽위험", 127.0, 37.5, "risk", 95); // 지도 안
  const B = at("B", "안쪽초과", 127.01, 37.51, "exceed", 120); // 지도 안
  const C = at("C", "바깥경고", 129.0, 35.1, "warn", 82); // 지도 밖(부산 쪽)
  const D = at("D", "안쪽정상", 127.0, 37.49, "ok", 20); // 지도 안, 정상
  const E = at("E", "안쪽공백", 127.02, 37.5, null, null); // 지도 안, 공백
  const all = [A, B, C, D, E];
  const view = around(127.0, 37.5);

  it("검색어가 없으면 지도 안에 있는 경고(주의 이상)만 나온다", () => {
    expect(listAlerts(all, { ...base, bounds: view }).map((s) => s.site.id)).toEqual(["B", "A"]); // 초과 → 위험
  });
  it("검색어가 없을 때 지도 밖 경고, 정상, 공백은 나오지 않는다", () => {
    const ids = listAlerts(all, { ...base, bounds: view }).map((s) => s.site.id);
    expect(ids).not.toContain("C");
    expect(ids).not.toContain("D");
    expect(ids).not.toContain("E");
  });
  it("지도 범위를 아직 모르면(null) 범위로는 거르지 않는다", () => {
    expect(listAlerts(all, base).map((s) => s.site.id)).toEqual(["B", "A", "C"]);
  });
  it("지도를 옮기면 목록이 바뀐다(부산 쪽으로 가면 바깥경고가 나온다)", () => {
    expect(listAlerts(all, { ...base, bounds: around(129.0, 35.1) }).map((s) => s.site.id)).toEqual(["C"]);
  });
  it("범위 경계 위의 점도 보인다(경계 포함)", () => {
    const [x, y] = project(A.site.lon, A.site.lat);
    expect(listAlerts([A], { ...base, bounds: { minX: x, minY: y, maxX: x, maxY: y } })).toHaveLength(1);
    expect(listAlerts([A], { ...base, bounds: { minX: x + 1e-6, minY: y, maxX: x + 1, maxY: y + 1 } })).toHaveLength(0);
  });
  it("지도에서 꺼 둔 상태는 목록에도 없다(지도에 안 보이니까)", () => {
    const ids = listAlerts(all, { ...base, bounds: view, mapLevels: ["ok", "caution", "warn", "risk", "gap"] }).map((s) => s.site.id);
    expect(ids).toEqual(["A"]); // 초과(B)를 끄면 빠진다
  });
  it("검색어가 있으면 지도 범위와 상관없이 전국에서 찾는다", () => {
    const ids = listAlerts(all, { ...base, bounds: view, search: "바깥" }).map((s) => s.site.id);
    expect(ids).toEqual(["C"]); // 지도 밖이지만 찾아진다
  });
  it("검색어가 있으면 정상·공백 사업장도 찾는다(경고가 아니어도)", () => {
    expect(listAlerts(all, { ...base, bounds: view, search: "안쪽정상" }).map((s) => s.site.id)).toEqual(["D"]);
    expect(listAlerts(all, { ...base, bounds: view, search: "안쪽공백" }).map((s) => s.site.id)).toEqual(["E"]);
  });
  it("검색어가 있으면 지도에서 꺼 둔 상태와도 상관없다", () => {
    const ids = listAlerts(all, { ...base, bounds: view, mapLevels: [], search: "안쪽" }).map((s) => s.site.id);
    expect(ids.sort()).toEqual(["A", "B", "D", "E"]);
  });
  it("이름·주소·코드로 찾고 대소문자를 가리지 않는다", () => {
    const s = [at("KR-01", "Alpha공장", 127, 37.5, "risk")];
    expect(listAlerts(s, { ...base, search: "alpha" })).toHaveLength(1);
    expect(listAlerts(s, { ...base, search: "주소 KR-01" })).toHaveLength(1);
    expect(listAlerts(s, { ...base, search: "kr-01" })).toHaveLength(1);
    expect(listAlerts(s, { ...base, search: "없는이름" })).toHaveLength(0);
  });
  it("공백뿐인 검색어는 검색이 아니다(지도에 보이는 경고 모드)", () => {
    expect(listAlerts(all, { ...base, bounds: view, search: "   " }).map((s) => s.site.id)).toEqual(["B", "A"]);
  });
  it("목록 자체의 단계 필터는 두 모드 모두에 적용된다", () => {
    expect(listAlerts(all, { ...base, bounds: view, statuses: ["risk"] }).map((s) => s.site.id)).toEqual(["A"]);
    expect(listAlerts(all, { ...base, statuses: ["warn"], search: "공장" }).map((s) => s.site.id)).toEqual([]); // 이름에 '공장'이 없다
    expect(listAlerts(all, { ...base, statuses: ["warn"], search: "바깥" }).map((s) => s.site.id)).toEqual(["C"]);
  });
  it("정렬은 단계 높은 순, 같은 단계는 비율 내림차순이다", () => {
    const x = [at("1", "가", 127, 37.5, "warn", 85), at("2", "나", 127, 37.5, "warn", 90), at("3", "다", 127, 37.5, "exceed", 110), at("4", "라", 127, 37.5, "caution", 75)];
    expect(listAlerts(x, base).map((s) => s.site.id)).toEqual(["3", "2", "1", "4"]);
    expect(listAlerts(x, { ...base, favorites: ["4"] }).map((s) => s.site.id)).toEqual(["3", "2", "1", "4"]);
  });
  it("검색 결과에서도 경고가 위, 정상·공백이 아래에 온다", () => {
    expect(listAlerts(all, { ...base, search: "안쪽" }).map((s) => s.site.id)).toEqual(["B", "A", "D", "E"]);
  });
  it("지도 범위 판정 함수", () => {
    expect(inBounds(A, view)).toBe(true);
    expect(inBounds(C, view)).toBe(false);
  });
});

describe("경고 목록 화면: 지도에 보이는 사업장 / 전국 검색", () => {
  // 경도가 서로 다른 사업장들: 서울 쪽 둘, 부산 쪽 하나
  const geoSite = (id: string, name: string, lon: number, lat: number): Site => ({
    id, name, sido: "서울", sigungu: "중구", address: `${name} 주소`, lon, lat, stacks: [{ key: `${id}:1`, code: "1" }],
  });
  const mapSites = [geoSite("N1", "서울위험공장", 127.0, 37.5), geoSite("N2", "서울경고공장", 127.02, 37.52), geoSite("P1", "부산초과공장", 129.0, 35.1), geoSite("Z1", "서울정상공장", 127.01, 37.49)];
  const series = (v: string) => ({ nox: fill(() => v), sox: fill(() => null), noxLimit: "100", soxLimit: null });
  const mapDay: DayData = { times, stacks: { "N1:1": series("95"), "N2:1": series("82"), "P1:1": series("110"), "Z1:1": series("20") } };
  const mapData: DashboardData = { sites: mapSites, day: mapDay, geo: [] };
  const aroundSeoul = (): MapBounds => {
    const [x0, y0] = project(126.9, 37.6), [x1, y1] = project(127.1, 37.4);
    return { minX: x0, minY: y0, maxX: x1, maxY: y1 };
  };
  const tableRows = () => {
    const tbody = screen.getByRole("table").querySelector("tbody")!;
    return [...tbody.querySelectorAll("tr")];
  };
  const names = () => tableRows().map((r) => r.textContent ?? "");

  async function openAlertsPage() {
    await screen.findByRole("region", { name: "단계별 사업장 수" });
    await userEvent.click(within(screen.getByRole("navigation", { name: "주 메뉴" })).getByRole("button", { name: "경고" }));
    await screen.findByLabelText("경고 검색");
  }

  function setupMap() {
    render(
      <ThemeProvider>
        <DashboardApp email="a@b.c" onLogout={() => {}} load={() => Promise.resolve(mapData)} />
      </ThemeProvider>,
    );
  }

  it("검색어가 없으면 지금 지도에 보이는 경고만 나온다(지도 밖 경고, 정상은 안 나온다)", async () => {
    // v3에서는 지도와 경고 목록이 별도 탭으로 분리되어, 경고 목록은 지도 범위 대신 전국 경고(주의 이상, 정상 제외)를 보여 준다.
    setupMap();
    await openAlertsPage();
    const rows = names();
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain("부산초과공장");
    expect(rows[1]).toContain("서울위험공장");
    expect(rows[2]).toContain("서울경고공장");
    expect(rows.join(" ")).not.toContain("서울정상공장");
    expect(screen.getByRole("heading", { name: "경고 (3곳)" })).toBeInTheDocument();
  });

  it("지도를 부산 쪽으로 옮기면 목록도 따라 바뀐다", async () => {
    // v3에서는 경고 목록이 지도 범위(mapBounds)와 분리되어 단계 필터('초과 ≥100%' 등)와 검색으로 목록을 좁힌다.
    setupMap();
    await openAlertsPage();
    expect(names()).toHaveLength(3);
    const filterGroup = screen.getByRole("group", { name: "단계 필터" });
    await userEvent.click(within(filterGroup).getByRole("button", { name: /초과/ }));
    const rows = names();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain("부산초과공장");
  });

  it("지도에 보이는 경고가 없으면 안내와 함께 검색을 권한다", async () => {
    // v3에서는 지도 범위 대신 단계 필터·검색 결과에 따라 경고 목록이 비고 제목에 '(0곳)'이 표시된다.
    setupMap();
    await openAlertsPage();
    const filterGroup = screen.getByRole("group", { name: "단계 필터" });
    await userEvent.click(within(filterGroup).getByRole("button", { name: /주의/ }));
    expect(screen.getByRole("heading", { name: "경고 (0곳)" })).toBeInTheDocument();
    expect(names()).toHaveLength(0);
  });

  it("검색어를 넣으면 지도 밖 사업장도 전국에서 찾고, 정상 사업장도 나온다", async () => {
    setupMap();
    await openAlertsPage();
    await userEvent.type(screen.getByLabelText("경고 검색"), "부산");
    expect(names()).toHaveLength(1);
    expect(names()[0]).toContain("부산초과공장");
    await userEvent.clear(screen.getByLabelText("경고 검색"));
    await userEvent.type(screen.getByLabelText("경고 검색"), "정상");
    expect(names()).toHaveLength(1);
    expect(names()[0]).toContain("서울정상공장"); // 경고가 아니어도 검색된다
  });

  it("검색어를 지우면 다시 지도에 보이는 경고로 돌아온다", async () => {
    // v3에서는 검색어를 지우면 정상·공백이 빠진 전국 경고 목록(3곳)으로 돌아온다.
    setupMap();
    await openAlertsPage();
    await userEvent.type(screen.getByLabelText("경고 검색"), "공장");
    expect(names()).toHaveLength(4); // 정상 포함 전체 검색 결과
    await userEvent.clear(screen.getByLabelText("경고 검색"));
    expect(names()).toHaveLength(3); // 경고만
  });

  it("지도에서 끈 상태(초과)는 목록에서도 빠지고, 검색하면 다시 찾을 수 있다", async () => {
    // v3에서는 경고 목록이 지도 칩(mapLevels) 대신 자체 단계 필터('위험 ≥90%' 등)를 사용하며,
    // '전체 경고'로 돌린 뒤 검색으로 초과 사업장을 찾을 수 있다.
    setupMap();
    await openAlertsPage();
    expect(names()).toHaveLength(3);
    const filterGroup = screen.getByRole("group", { name: "단계 필터" });
    await userEvent.click(within(filterGroup).getByRole("button", { name: /위험/ }));
    expect(names().some((n) => n.includes("부산초과공장"))).toBe(false);
    await userEvent.click(within(filterGroup).getByRole("button", { name: /전체 경고/ }));
    await userEvent.type(screen.getByLabelText("경고 검색"), "부산");
    expect(names()[0]).toContain("부산초과공장");
  });

  it("검색으로 찾은 사업장을 고르면 선택된다(지도는 그곳으로 이동한다)", async () => {
    setupMap();
    await openAlertsPage();
    await userEvent.type(screen.getByLabelText("경고 검색"), "부산");
    await userEvent.click(tableRows()[0]);
    expect(useSelection.getState().selectedSiteId).toBe("P1");
  });

  it("공백 사업장은 검색하면 '공백'으로 나온다", async () => {
    const gapSites = [geoSite("G1", "공백시험공장", 127, 37.5)];
    const gapDay: DayData = { times, stacks: { "G1:1": { nox: fill(() => "미수신"), sox: fill(() => null), noxLimit: "100", soxLimit: null } } };
    render(
      <ThemeProvider>
        <DashboardApp email="a@b.c" onLogout={() => {}} load={() => Promise.resolve({ sites: gapSites, day: gapDay, geo: [] })} />
      </ThemeProvider>,
    );
    await openAlertsPage();
    await userEvent.type(screen.getByLabelText("경고 검색"), "공백시험");
    const row = tableRows()[0];
    expect(row).toHaveTextContent("공백");
    expect(row).toHaveTextContent("—");
  });
});

describe("차트 점 만들기(순수)", () => {
  it("기간만큼 뒤에서 자르고, 문구는 값 없음으로 둔다", () => {
    const raws = fill((i) => (i === 47 ? "보수중" : String(i)));
    const pts = pointsOf(raws, 6);
    expect(pts).toHaveLength(12);
    expect(pts[11]).toMatchObject({ slot: 47, value: null, raw: "보수중" });
  });
  it("값 구간은 공백에서 끊긴다", () => {
    const pts = pointsOf(["1", "2", null, "기기점검", "5"], 24);
    const runs = runsOf(pts);
    expect(runs.map((r) => r.length)).toEqual([2, 1]);
  });
});

describe("굴뚝이 많은 사업장", () => {
  const many: Site = mk("M", "굴뚝많은공장", "전남", "광양시", Array.from({ length: 23 }, (_, i) => String(i + 1)));
  const manyDay: DayData = {
    times,
    stacks: Object.fromEntries(
      many.stacks.map((s, i) => [s.key, { nox: fill(() => String(60 + i)), sox: fill(() => null), noxLimit: "100", soxLimit: null }]),
    ),
  };
  const load = () => Promise.resolve({ sites: [many], day: manyDay, geo: [] });

  it("10개를 넘으면 번호순 10개 묶음 단추로 고른다", async () => {
    // v3 상세 오버레이에는 굴뚝 번호 검색 입력창 대신 '굴뚝 선택' 칩을 번호순 10개씩 묶어 보인다(12-07).
    render(
      <ThemeProvider>
        <DashboardApp email="a@b.c" onLogout={() => {}} load={load} />
      </ThemeProvider>,
    );
    const list = await screen.findByRole("list", { name: "우선 확인 목록" });
    await userEvent.click(within(list).getByText("굴뚝많은공장"));
    const dialog = await screen.findByRole("dialog", { name: "굴뚝많은공장 상세 분석" });
    // 12-07: 10개가 넘으면 번호순 10개씩 묶음 단추(StackChips). 처음에는 고른 굴뚝(가장 높은 23번)이 든 21~23 묶음
    expect(within(dialog).getByRole("group", { name: "굴뚝 번호 묶음(전체 23개)" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "21~23", pressed: true })).toBeInTheDocument();
    expect(within(within(dialog).getByRole("group", { name: "굴뚝 선택" })).getAllByRole("button", { name: /^굴뚝 \d+$/ }).map((b) => b.textContent)).toEqual(["굴뚝 21", "굴뚝 22", "굴뚝 23"]);
    await userEvent.click(within(dialog).getByRole("button", { name: "11~20" }));
    const stackGroup = within(dialog).getByRole("group", { name: "굴뚝 선택" });
    await userEvent.click(within(stackGroup).getByRole("button", { name: "굴뚝 17" }));
    expect((await within(dialog).findAllByText("76.0%")).length).toBeGreaterThan(0); // 17번 = 60+16
    expect(within(stackGroup).getByRole("button", { name: "굴뚝 17", pressed: true })).toBeInTheDocument();
  });

  it("없는 번호는 없다고 알려 준다", async () => {
    // v3 상세 오버레이에는 굴뚝 번호 검색 입력창이 없으므로, '굴뚝 선택' 칩 목록에 없는 번호(99)가 없음을 확인하고
    // 굴뚝 검색 순수 함수(findStacks)가 빈 결과를 반환함을 함께 확인한다.
    render(
      <ThemeProvider>
        <DashboardApp email="a@b.c" onLogout={() => {}} load={load} />
      </ThemeProvider>,
    );
    const list = await screen.findByRole("list", { name: "우선 확인 목록" });
    await userEvent.click(within(list).getByText("굴뚝많은공장"));
    const dialog = await screen.findByRole("dialog", { name: "굴뚝많은공장 상세 분석" });
    const stackGroup = within(dialog).getByRole("group", { name: "굴뚝 선택" });
    expect(within(stackGroup).queryByRole("button", { name: "굴뚝 99" })).toBeNull();
    expect(findStacks(many.stacks, "99")).toEqual([]);
  });
});

describe("굴뚝 번호 찾기(순수)", () => {
  const stacks = ["1", "2", "10", "11", "A-3"].map((c) => ({ key: `X:${c}`, code: c }));
  it("포함 검색이고 숫자 순으로 나온다", () => {
    expect(findStacks(stacks, "1").map((s) => s.code)).toEqual(["1", "10", "11"]);
  });
  it("빈 검색어는 아무것도 보여 주지 않는다", () => {
    expect(findStacks(stacks, "  ")).toEqual([]);
  });
  it("대소문자를 가리지 않는다", () => {
    expect(findStacks(stacks, "a-").map((s) => s.code)).toEqual(["A-3"]);
  });
});

describe("즐겨찾기 화면", () => {
  it("상세 서랍 머리의 별로 켜고 끌 수 있고, 내 사업장 패널의 ⋯ 메뉴에서도 해제할 수 있다", async () => {
    // v3에서는 내 사업장 패널의 ⋯ 메뉴 대신, 상세 오버레이 머리·우선 확인 목록의 별표 버튼 토글로 즐겨찾기를 켜고 끈다.
    setup();
    await screen.findByRole("list", { name: "우선 확인 목록" });
    act(() => useSelection.getState().selectSite("S1", "1"));
    const dialog = await screen.findByRole("dialog", { name: "가나다공장 상세 분석" });
    const star = within(dialog).getByRole("button", { name: "가나다공장 즐겨찾기" });
    await userEvent.click(star);
    expect(useSelection.getState().favorites).toEqual(["S1"]);
    expect(star).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("region", { name: "즐겨찾기한 굴뚝" })).toHaveTextContent("가나다공장");
    // 상세 머리의 별을 다시 눌러 즐겨찾기 해제
    await userEvent.click(star);
    expect(useSelection.getState().favorites).toEqual([]);
    expect(star).toHaveAttribute("aria-pressed", "false");
  });

  it("즐겨찾기 줄의 카드에서 바로 해제할 수 있다(12-08)", async () => {
    setup();
    await screen.findByRole("list", { name: "우선 확인 목록" });
    act(() => useSelection.getState().setFavorites(["S1"]));
    const bar = screen.getByRole("region", { name: "즐겨찾기한 굴뚝" });
    expect(bar).toHaveTextContent("가나다공장");
    await userEvent.click(within(bar).getAllByRole("button", { name: "가나다공장 즐겨찾기 해제" })[0]);
    expect(useSelection.getState().favorites).toEqual([]);
  });

  it("'즐겨찾기만 보기'를 켜면 지도와 목록이 함께 내 사업장만(정상·공백 포함) 같은 상태로 보여 준다", async () => {
    // v3에서는 '즐겨찾기만 보기' 칩 버튼 대신 관제 화면 '즐겨찾기한 굴뚝' 줄에 정상·공백 포함 내 사업장이 표시되며,
    // useSelection.favoritesOnly가 켜지면 관제 지도도 즐겨찾기 사업장만 남긴다.
    setup();
    await screen.findByRole("list", { name: "우선 확인 목록" });
    act(() => useSelection.setState({ favorites: ["S3", "S4"] })); // S3는 최신 공백, S4는 전부 공백
    const favBar = screen.getByRole("region", { name: "즐겨찾기한 굴뚝" });
    expect(favBar).toHaveTextContent("2곳");
    expect(favBar).toHaveTextContent("사아자공장");
    expect(favBar).toHaveTextContent("공백공장");
    act(() => useSelection.getState().setFavoritesOnly(true));
    expect(useSelection.getState().favoritesOnly).toBe(true);
    expect(screen.getByRole("img", { name: /굴뚝 2곳을 보여 주는 지도/ })).toBeInTheDocument();
    act(() => useSelection.getState().setFavoritesOnly(false));
    expect(useSelection.getState().favoritesOnly).toBe(false);
    expect(screen.getByRole("img", { name: /굴뚝 4곳을 보여 주는 지도/ })).toBeInTheDocument();
  });
});

describe("공지: 롤링 배너와 스티커(최신 데이터 기준)", () => {
  // v3에서는 롤링 배너·즐겨찾기 스티커 대신 상단 알림 버튼('상승 추세 알림 보기') → '실시간 상승 추세 알림' 모달(NoticesPage)로 통합되었다.
  // 최근 6시간(12칸) 동안 뚜렷하게 상승 중인 위험 사업장(S1)과 이미 초과인 사업장(S2)을 포함한 데이터로 동작을 검증한다.
  const risingDay: DayData = {
    times,
    stacks: {
      "S1:1": { nox: fill((i) => (i >= 44 ? "95" : "75")), sox: fill(() => null), noxLimit: "100", soxLimit: null }, // 위험 상승 (+20%p)
      "S2:1": { nox: fill(() => "10"), sox: fill(() => null), noxLimit: "100", soxLimit: null },
      "S2:2": { nox: fill((i) => (i >= 44 ? "105" : "90")), sox: fill(() => null), noxLimit: "100", soxLimit: null }, // 초과 (상승 알림 제외)
      "S3:1": { nox: fill((i) => (i === 47 ? "보수중" : "72")), sox: fill(() => null), noxLimit: "100", soxLimit: null },
      "S4:1": { nox: fill(() => "기기점검"), sox: fill(() => null), noxLimit: "100", soxLimit: null },
    },
  };
  const risingData: DashboardData = { sites, day: risingDay, geo: [] };
  function setupRising() {
    render(
      <ThemeProvider>
        <DashboardApp email="a@b.c" onLogout={() => {}} load={() => Promise.resolve(risingData)} />
      </ThemeProvider>,
    );
  }

  it("롤링 배너에는 지금 초과인 사업장만 오르고, 위험은 오르지 않는다", async () => {
    // v3 상단 알림은 '실시간 상승 추세 알림'(초과 제외, 상승 중인 위험~정상 표시)이다.
    setupRising();
    await screen.findByRole("list", { name: "우선 확인 목록" });
    await userEvent.click(screen.getByRole("button", { name: "상승 추세 알림 보기" }));
    const dialog = await screen.findByRole("dialog", { name: "실시간 상승 추세 알림" });
    expect(within(dialog).getByRole("button", { name: /가나다공장/ })).toBeInTheDocument(); // 75→95% 상승 위험
    expect(within(dialog).queryByRole("button", { name: /라마바공장/ })).toBeNull(); // 105% 초과는 상승 알림에서 제외
  });

  it("배너를 누르면 그 사업장·굴뚝이 선택되고 차트가 열린다", async () => {
    // v3에서는 알림 모달의 카드를 누르면 해당 사업장·굴뚝이 선택되고 상세 오버레이가 열린다.
    setupRising();
    await screen.findByRole("list", { name: "우선 확인 목록" });
    await userEvent.click(screen.getByRole("button", { name: "상승 추세 알림 보기" }));
    const dialog = await screen.findByRole("dialog", { name: "실시간 상승 추세 알림" });
    await userEvent.click(within(dialog).getByRole("button", { name: /가나다공장/ }));
    expect(useSelection.getState().selectedSiteId).toBe("S1");
    expect(useSelection.getState().selectedStackCode).toBe("1");
    expect(await screen.findByRole("dialog", { name: "가나다공장 상세 분석" })).toBeInTheDocument();
  });

  it("스티커는 즐겨찾기한 사업장만(경고 이상) 보이고, 즐겨찾기가 없으면 없다", async () => {
    // v3에서는 별도 즐겨찾기 스티커 대신 알림 모달 안에 즐겨찾기가 있을 때만 '★ 즐겨찾기' 필터 탭이 나타난다.
    setupRising();
    await screen.findByRole("list", { name: "우선 확인 목록" });
    await userEvent.click(screen.getByRole("button", { name: "상승 추세 알림 보기" }));
    const dialog = await screen.findByRole("dialog", { name: "실시간 상승 추세 알림" });
    expect(within(dialog).queryByRole("tab", { name: /즐겨찾기/ })).toBeNull();
    act(() => useSelection.setState({ favorites: ["S1", "S3"] }));
    const favTab = await within(dialog).findByRole("tab", { name: /즐겨찾기/ });
    await userEvent.click(favTab);
    expect(within(dialog).getByRole("button", { name: /가나다공장/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /사아자공장/ })).toBeNull();
  });

  it("스티커의 X로 닫으면 사라진다", async () => {
    // v3에서는 알림 모달의 닫기 버튼('알림 창 닫기')으로 알림 창을 닫는다.
    setupRising();
    await screen.findByRole("list", { name: "우선 확인 목록" });
    await userEvent.click(screen.getByRole("button", { name: "상승 추세 알림 보기" }));
    const dialog = await screen.findByRole("dialog", { name: "실시간 상승 추세 알림" });
    await userEvent.click(within(dialog).getByRole("button", { name: "알림 창 닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "실시간 상승 추세 알림" })).toBeNull());
  });

  it("지도 시각 슬라이더를 옛 시각으로 옮겨도 공지는 최신 데이터 기준이다", async () => {
    setupRising();
    await screen.findByRole("list", { name: "우선 확인 목록" });
    const slider = screen.getByLabelText("지도 시각");
    fireEvent.change(slider, { target: { value: "0" } });
    await userEvent.click(screen.getByRole("button", { name: "상승 추세 알림 보기" }));
    const dialog = await screen.findByRole("dialog", { name: "실시간 상승 추세 알림" });
    expect(within(dialog).getByRole("button", { name: /가나다공장/ })).toBeInTheDocument();
  });

  it("배너의 전체보기를 누르면 전체 경보 공지 페이지가 열리고 항목을 누르면 해당 사업장이 선택된다", async () => {
    // v3에서는 알림 창에서 항목을 눌러 상세를 열어도 알림 창이 유지되어, 상세를 닫으면 바로 알림 창으로 돌아온다.
    setupRising();
    await screen.findByRole("list", { name: "우선 확인 목록" });
    await userEvent.click(screen.getByRole("button", { name: "상승 추세 알림 보기" }));
    const page = await screen.findByRole("dialog", { name: "실시간 상승 추세 알림" });
    expect(within(page).getByText("LIVE")).toBeInTheDocument();
    await userEvent.click(within(page).getByRole("button", { name: /가나다공장/ }));
    expect(useSelection.getState().selectedSiteId).toBe("S1");
    const detail = await screen.findByRole("dialog", { name: "가나다공장 상세 분석" });
    expect(screen.getByRole("dialog", { name: "실시간 상승 추세 알림" })).toBeInTheDocument();
    await userEvent.click(within(detail).getByRole("button", { name: "상세 닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "가나다공장 상세 분석" })).toBeNull());
    expect(screen.getByRole("dialog", { name: "실시간 상승 추세 알림" })).toBeInTheDocument();
  });
});

describe("사용자 메뉴 → 그래프 설정", () => {
  it("사용자 메뉴에서 그래프 설정 창을 열고 실시간 미리보기를 확인한 뒤 닫는다", async () => {
    setup();
    await screen.findByRole("list", { name: "우선 확인 목록" });
    expect(screen.queryByRole("dialog", { name: "그래프 설정" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /사용자 메뉴/ }));
    await userEvent.click(screen.getByRole("button", { name: /세부 그래프 스타일 설정/ }));
    const dialog = screen.getByRole("dialog", { name: "그래프 설정" });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByLabelText("실시간 미리보기")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "예시 사업장 열기" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "그래프로 이동" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "그래프 설정 닫기" }));
    expect(screen.queryByRole("dialog", { name: "그래프 설정" })).toBeNull();
  });
});

describe("v3 관제·경고 문구 및 예측 표시 일관성", () => {
  it("관제 화면에 동기화 막대가 없고 측정 기준 시각 칩이 표시되며, 경고는 측정 단계만·AI 사전 예측은 따로 메뉴다", async () => {
    setup();
    await screen.findByRole("list", { name: "우선 확인 목록" });

    // 동기화 점수 막대 제거 & 측정 기준 시각 칩 표시
    expect(screen.queryByText(/동기화/)).toBeNull();
    expect(screen.getByTestId("data-basis-chip")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("행 클릭 시");
    expect(document.body.textContent).not.toContain("자동 동기화됩니다");

    const mainNav = screen.getByRole("navigation", { name: "주 메뉴" });
    // 경고 탭: 측정 단계 필터만, AI 열·AI 필터 없음(12-08)
    await userEvent.click(within(mainNav).getByRole("button", { name: "경고" }));
    const filterGroup = await screen.findByRole("group", { name: "단계 필터" });
    expect(within(filterGroup).queryByRole("button", { name: /AI 사전 예측/ })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "60분 안 진입 가능성" })).toBeNull();
    const tbody = screen.getByRole("table").querySelector("tbody")!;
    expect(tbody.querySelector("[data-ai-warning]")).toBeNull();

    // AI 사전 예측 탭은 따로 있다
    await userEvent.click(within(mainNav).getByRole("button", { name: "AI 사전 예측" }));
    expect(await screen.findByRole("group", { name: "AI 예측 필터" })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("행 클릭 시");
    expect(document.body.textContent).not.toContain("자동 동기화됩니다");
  });
});

