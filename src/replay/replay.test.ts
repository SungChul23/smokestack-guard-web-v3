import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildBriefingData } from "../dashboard/bento/bentoLogic";
import type { DayData } from "../data/model";
import { SAMPLE_FORECASTS } from "../forecast/sampleData";
import { toReplayBriefing } from "./briefing";
import { formatReplaySlot, replayLatestSlot, replayNow, SLOT_MS } from "./clock";
import { clearReplayCache, fetchReplaySeries, kstDate, loadReplayDay, seriesPath, toExampleForecasts, windowOf } from "./data";
import { REPLAY_TOUR_STEPS } from "./tour";

const at = (iso: string) => Date.parse(iso);

describe("재생 시계", () => {
  it("같은 요일과 시각의 12월 기록으로 옮긴다", () => {
    expect(formatReplaySlot(replayNow(at("2027-01-01T16:30:00+09:00")))).toBe("2026-12-11(금) 16:30");
    expect(formatReplaySlot(replayNow(at("2027-03-10T00:00:00+09:00")))).toBe("2026-12-16(수) 00:00");
    expect(formatReplaySlot(replayNow(at("2026-12-09T10:00:00+09:00")))).toBe("2026-12-16(수) 10:00"); // 재생 기간 전 시각
  });
  it("새 칸은 17분 뒤에 나타난다", () => {
    expect(formatReplaySlot(replayLatestSlot(at("2027-01-01T16:16:59+09:00")))).toBe("2026-12-11(금) 15:30");
    expect(formatReplaySlot(replayLatestSlot(at("2027-01-01T16:17:00+09:00")))).toBe("2026-12-11(금) 16:00");
  });
  it("목요일 0시 직후에는 전날 마지막 칸을 쓴다", () => {
    expect(formatReplaySlot(replayLatestSlot(at("2027-01-07T00:05:00+09:00")))).toBe("2026-12-09(수) 23:30");
  });
});

/** 날짜 파일: 값은 그날의 칸 번호 + base */
const dayFile = (date: string, base: number, limit: number | null): DayData =>
  ({
    times: Array.from({ length: 48 }, (_, i) => at(`${date}T00:00:00+09:00`) + i * SLOT_MS),
    stacks: { "가|나|1": { nox: Array.from({ length: 48 }, (_, i) => base + i), noxLimit: limit } },
  }) as unknown as DayData;
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

describe("재생 데이터", () => {
  beforeEach(clearReplayCache);
  afterEach(() => vi.unstubAllGlobals());

  it("두 날짜 파일을 이어 최신 칸까지 48칸만 남긴다", () => {
    const latest = at("2026-12-11T16:00:00+09:00");
    const w = windowOf([dayFile("2026-12-10", 0, 50), dayFile("2026-12-11", 100, null)], latest);
    const nox = (w.stacks["가|나|1"] as unknown as { nox: number[]; noxLimit: number }).nox;
    expect(w.times).toHaveLength(48);
    expect(w.times[47]).toBe(latest);
    expect(nox[0]).toBe(33); // 12-10 16:30
    expect(nox[47]).toBe(132); // 12-11 16:00, 그 뒤 기록은 없다
    expect(Math.max(...nox)).toBe(132);
    expect((w.stacks["가|나|1"] as unknown as { noxLimit: number }).noxLimit).toBe(50); // 빈 기준값은 앞의 값을 유지
  });

  it("필요한 날짜 파일만 한 번씩 받는다", async () => {
    const fetchMock = vi.fn(async (url: string) => json(dayFile(url.slice(-15, -5), 0, 1)));
    vi.stubGlobal("fetch", fetchMock);
    await loadReplayDay(at("2026-12-11T16:00:00+09:00"));
    await loadReplayDay(at("2026-12-11T23:30:00+09:00"));
    expect(fetchMock.mock.calls.map((c) => c[0]).sort()).toEqual(["/replay-data/days/2026-12-10.json", "/replay-data/days/2026-12-11.json"]);
    expect(kstDate(at("2026-12-11T00:00:00+09:00"))).toBe("2026-12-11");
  });

  it("굴뚝 기록은 재생 시점 뒤를 잘라 낸다", async () => {
    const start = at("2026-10-30T00:00:00+09:00");
    vi.stubGlobal("fetch", vi.fn(async () => json({ start, count: 5, stack: { nox: [1, 2, 3, 4, 5], noxLimit: 9 }, measured_items: ["nox"] })));
    const s = await fetchReplaySeries("가|나|1", start + SLOT_MS * 2);
    expect(s.times).toHaveLength(3);
    expect((s.stacks["가|나|1"] as unknown as { nox: number[] }).nox).toEqual([1, 2, 3]);
    expect(seriesPath("가|1")).toBe("series/eab0807c31.json");
  });
});

describe("예시 예측과 문구", () => {
  it("예시 예측에는 견본의 사업장 이름과 번호가 남지 않는다", () => {
    const rows = toExampleForecasts(SAMPLE_FORECASTS, at("2026-12-11T16:00:00+09:00"));
    expect(rows).toHaveLength(SAMPLE_FORECASTS.length);
    for (const r of rows) {
      expect(r.facility_name).toMatch(/^예시 사업장 \d+$/);
      expect(r.site_id).toMatch(/^EX-/);
      expect(r.measured_at).toBe("2026-12-11T16:00:00");
    }
    const text = JSON.stringify(rows);
    for (const r of SAMPLE_FORECASTS) expect(text).not.toContain(r.facility_name);
  });
  it("브리핑 질문에 AI 예측이나 판정을 묻는 것이 없다", () => {
    const b = toReplayBriefing(buildBriefingData([], [], []), []);
    const all = Object.values(b.questionPools).flat().concat(b.citations);
    expect(all.filter((q) => /예측|판정|전망/.test(q.question))).toEqual([]);
    expect(b.lead + b.highlight + b.tail).not.toMatch(/예측|권고|현재/);
  });
  it("튜토리얼에서 CCTV 단계를 뺀다", () => {
    expect(REPLAY_TOUR_STEPS.some((s) => s.id === "cctv-view")).toBe(false);
    expect(REPLAY_TOUR_STEPS.length).toBeGreaterThan(8);
  });
});

describe("방문자 번호와 즐겨찾기 머리말", () => {
  it("탭 안에서는 같은 번호를 쓰고, 서버가 받는 모양이다", async () => {
    const { visitorId } = await import("./visitor");
    expect(visitorId()).toMatch(/^[0-9a-f]{32}$/);
    expect(visitorId()).toBe(visitorId());
  });
  it("기록 재생에서만 즐겨찾기를 보내고 이상한 값은 뺀다", async () => {
    const { replayHeaders } = await import("./visitor");
    window.localStorage.setItem("airang.favorites.v1", JSON.stringify(["T0001", "나쁜 값\n", "T0002"]));
    expect(replayHeaders()).toEqual({});
    vi.stubEnv("VITE_REPLAY", "1");
    expect(replayHeaders()).toEqual({ "x-favorites": "T0001,T0002" });
    vi.unstubAllEnvs();
  });
});
