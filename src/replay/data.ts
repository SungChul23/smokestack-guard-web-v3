// 기록 재생 데이터 읽기. 서버 대신 CloudFront의 정적 JSON(/replay-data/)을 읽어 운영 API와 같은 모양으로 만든다.
// 파일은 services/portfolio-replay/build_data.py가 만든다(날짜별 48칸, 굴뚝별 전체 기록).
import type { DayData, GeoRegion, Raw, Site, StackSeries } from "../data/model";
import type { SeriesDayData } from "../data/useStackHistory";
import type { ForecastBundle, StackForecast } from "../forecast/types";
import { replayLatestSlot, replayNow, SLOT_MS } from "./clock";

export const REPLAY_DATA = "/replay-data";
export const REPLAY_SLOTS = 48;
const DAY_MS = 24 * 60 * 60 * 1000;
const KST_MS = 9 * 60 * 60 * 1000;

const kept = new Map<string, Promise<unknown>>();
/** 시험용 */
export function clearReplayCache() {
  kept.clear();
}

async function readJson<T>(path: string): Promise<T> {
  const res = await fetch(`${REPLAY_DATA}/${path}`, { headers: { Accept: "application/json" } });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.includes("json")) throw new Error(`기록을 읽지 못했습니다 (${res.status})`);
  return (await res.json()) as T;
}

/** 바뀌지 않는 파일이라 한 번 받은 것을 다시 쓴다. 실패는 기억하지 않는다 */
function getJson<T>(path: string): Promise<T> {
  let hit = kept.get(path) as Promise<T> | undefined;
  if (!hit) {
    hit = readJson<T>(path);
    kept.set(path, hit);
    hit.catch(() => kept.delete(path));
  }
  return hit;
}

export const kstDate = (ms: number) => new Date(ms + KST_MS).toISOString().slice(0, 10);

type Cells = Record<string, Raw[] | Raw | undefined>;

/** 날짜 파일 두 개를 이어 latest까지 48칸을 잘라 낸다. latest 뒤의 칸은 화면에 나가지 않는다 */
export function windowOf(files: readonly DayData[], latest: number, count = REPLAY_SLOTS): DayData {
  const times = Array.from({ length: count }, (_, i) => latest - SLOT_MS * (count - 1 - i));
  const stacks: Record<string, Cells> = {};
  for (const file of files) {
    const shift = Math.round((file.times[0] - times[0]) / SLOT_MS);
    for (const [key, series] of Object.entries(file.stacks)) {
      const out = (stacks[key] ??= {});
      for (const [name, cells] of Object.entries(series as unknown as Cells)) {
        if (!Array.isArray(cells)) {
          if (cells !== null && cells !== undefined) out[name] = cells; // 기준값은 가장 최근 것
          else out[name] ??= null;
          continue;
        }
        const row = (out[name] ??= new Array<Raw>(count).fill(null)) as Raw[];
        for (let i = 0; i < cells.length; i++) {
          const at = i + shift;
          if (at >= 0 && at < count) row[at] = cells[i];
        }
      }
    }
  }
  return { times, stacks: stacks as unknown as Record<string, StackSeries> };
}

export async function loadReplayDay(latest: number = replayLatestSlot()): Promise<DayData> {
  const first = latest - SLOT_MS * (REPLAY_SLOTS - 1);
  const dates = [...new Set([kstDate(first), kstDate(latest)])];
  const files = await Promise.all(dates.map((d) => getJson<DayData>(`days/${d}.json`)));
  return windowOf(files, latest);
}

export async function loadReplayData(
  loadGeo: () => Promise<GeoRegion[]>,
): Promise<{ sites: Site[]; day: DayData; geo: GeoRegion[] }> {
  const [sites, day, geo] = await Promise.all([getJson<Site[]>("sites.json"), loadReplayDay(), loadGeo()]);
  return { sites, day, geo };
}

interface SeriesFile {
  start: number;
  count: number;
  stack: Cells;
  measured_items: string[];
}

/** 굴뚝 키 → 파일 이름(UTF-8 16진수). 만드는 쪽은 build_data.series_name */
export function seriesPath(key: string): string {
  const hex = Array.from(new TextEncoder().encode(key), (b) => b.toString(16).padStart(2, "0")).join("");
  return `series/${hex}.json`;
}

/** /api/series와 같은 모양. 재생 시점(latest) 뒤의 기록은 잘라 낸다 */
export async function fetchReplaySeries(key: string, latest: number = replayLatestSlot()): Promise<SeriesDayData> {
  const file = await getJson<SeriesFile>(seriesPath(key));
  const count = Math.max(0, Math.min(file.count, Math.floor((latest - file.start) / SLOT_MS) + 1));
  const stack: Cells = {};
  for (const [name, cells] of Object.entries(file.stack)) stack[name] = Array.isArray(cells) ? cells.slice(0, count) : cells;
  return {
    times: Array.from({ length: count }, (_, i) => file.start + SLOT_MS * i),
    stacks: { [key]: stack as unknown as StackSeries },
    measured_items: file.measured_items,
  };
}

// ── 예시 예측 ─────────────────────────────────────────────
// 운영 때의 예측 결과와 모델이 남아 있지 않다. 예측 화면은 예시 수치로 보여 주고,
// 실제 회사에 대한 예측으로 읽히지 않게 사업장 이름을 모두 "예시 사업장 N"으로 바꾼다.

const isoKst = (ms: number) => new Date(ms + KST_MS).toISOString().slice(0, 19);

export function toExampleForecasts(rows: readonly StackForecast[], latest: number): StackForecast[] {
  const order = new Map<string, number>();
  for (const r of rows) {
    const id = r.site_id ?? r.facility_name;
    if (!order.has(id)) order.set(id, order.size + 1);
  }
  return rows.map((r) => {
    const n = order.get(r.site_id ?? r.facility_name)!;
    const name = `예시 사업장 ${n}`;
    return {
      ...r,
      site_id: `EX-${String(n).padStart(2, "0")}`,
      facility_name: name,
      region: "예시 지역",
      stack_key: `예시 지역|${name}|${r.stack_no}`,
      measured_at: isoKst(latest),
      model_id: null,
      history_ratio: [...r.history_ratio],
      shap_top3: r.shap_top3.map((s) => ({ ...s })),
      last_outcome: r.last_outcome ? { ...r.last_outcome } : null,
    };
  });
}

export function exampleForecastBundle(rows: readonly StackForecast[], realMs: number = Date.now()): ForecastBundle {
  const latest = replayLatestSlot(realMs);
  return { as_of: isoKst(latest), generated_at: isoKst(replayNow(realMs)), rules_version: "example", forecasts: toExampleForecasts(rows, latest) };
}
