// 채팅 첫 화면 카드 3장 고르기(카드노출_추천방향 2장)와 그 숫자. 모델·추가 조회 없이 지도가 이미 가진 자료로 정한다.
// - 숫자는 카드가 실행될 때와 같은 정의로 센다: 굴뚝마다 최근 3시간 안 마지막 NOx 값의 기준 대비(서버 period=latest, core.LATEST_HOURS).
//   2026-12-07: 24시간 → 3시간. 지도·상단 공지(notices.STALE_SLOTS 6칸)와 같게(화면 '초과 7'인데 에이전트 '13곳', 20시간 전 값이 '지금 초과').
//   초과 ≥100%, 근접 90%~100% 미만. 같은 정의로 셀 수 없는 카드(미수신 등)에는 숫자를 붙이지 않는다.
// - 고른 굴뚝의 상태: high(기준 90% 이상) · missing(최근 3시간 값 없음) · normal. 지도·서랍과 같은 최근 값(latestRatio)으로 본다.
//   서랍 카드는 상태마다 1장(정상도 추이 카드, 2026-12-08)이고 물질은 그 굴뚝에서 기준 대비가 높은 쪽이다.
import { create } from "zustand";
import { latestRatio, STALE_SLOTS } from "../dashboard/notices";
import { ratioOf, type DayData } from "../data/model";
import { DRAWER_CARDS, STARTERS, type PresetDef } from "./cards/catalog";

export type StackState = "high" | "missing" | "normal";
export interface NowCounts { exceed: number; near: number }

const NOW_MS = 3 * 60 * 60 * 1000; // '지금' = 최근 3시간(서버 core.LATEST_HOURS와 같다)

/** 굴뚝의 최근 3시간 안 마지막 NOx 값의 기준 대비(%). 값이 없으면 null */
export function latestNoxRatio(day: DayData, stackKey: string): number | null {
  const s = day.stacks[stackKey];
  const last = day.times.length - 1;
  if (!s || last < 0) return null;
  for (let i = last; i >= 0 && day.times[last] - day.times[i] < NOW_MS; i--) {
    const r = ratioOf(s.nox[i] ?? null, s.noxLimit);
    if (r !== null) return r;
  }
  return null;
}

/** 전국 지금 초과·근접 굴뚝 수(카드 '지금 초과'·'기준 90% 이상'이 실행되는 정의와 같다) */
export function countNow(day: DayData): NowCounts {
  const out = { exceed: 0, near: 0 };
  for (const key of Object.keys(day.stacks)) {
    const r = latestNoxRatio(day, key);
    if (r === null) continue;
    if (r >= 100) out.exceed++;
    else if (r >= 90) out.near++;
  }
  return out;
}

/** 고른 굴뚝의 상태(지도·서랍과 같은 최근 값) */
export function stackStateOf(day: DayData, stackKey: string | null | undefined): StackState | null {
  if (!stackKey) return null;
  const r = latestRatio(day, stackKey);
  if (r === null) return "missing";
  return r >= 90 ? "high" : "normal";
}

/** 서랍이 보여 줄 카드 1장: 90% 이상 '언제부터 올랐나', 끊김 '언제부터 끊겼나', 그 밖 '최근 어떻게 변했나'. 굴뚝을 못 골랐으면 없음 */
export const drawerCardOf = (state: StackState | null): PresetDef | null => (state ? DRAWER_CARDS[state] ?? null : null);

export type DrawerPollutant = "nox" | "sox";

/** 서랍 카드가 물을 물질: 지도·서랍과 같은 최근 칸(최대 3시간)에서 기준 대비가 높은 쪽. 같거나 둘 다 없으면 NOx */
export function drawerPollutantOf(day: DayData, stackKey: string | null | undefined): DrawerPollutant {
  const s = stackKey ? day.stacks[stackKey] : undefined;
  if (!s) return "nox";
  const last = day.times.length - 1;
  for (let i = last; i > last - STALE_SLOTS && i >= 0; i--) {
    const n = ratioOf(s.nox[i] ?? null, s.noxLimit);
    const x = ratioOf(s.sox[i] ?? null, s.soxLimit);
    if (n === null && x === null) continue;
    return x !== null && (n === null || x > n) ? "sox" : "nox";
  }
  return "nox";
}

export interface DrawerCard { def: PresetDef; state: StackState }

/** 고른 굴뚝의 서랍 카드(상태 + 물질을 맞춘 카드). 힌트 끝에 물질을 붙인다('최근 24시간 추이 · SOx') */
export function drawerCardFor(day: DayData, stackKey: string | null | undefined): DrawerCard | null {
  const state = stackStateOf(day, stackKey);
  const base = drawerCardOf(state);
  if (!state || !base) return null;
  const pollutant = state === "missing" ? "nox" : drawerPollutantOf(day, stackKey);
  const label = pollutant === "sox" ? "SOx" : "NOx";
  return {
    state,
    def: { ...base, args: { ...base.args, pollutant }, hint: base.hint ? `${base.hint} · ${label}` : label },
  };
}

export interface Scene {
  /** 지도·서랍에서 굴뚝을 골랐나, 고른 굴뚝의 상태 */
  pickedState: StackState | null;
  /** 지도 자료로 센 숫자(자료가 없으면 null: 숫자를 붙이지 않고 카드도 빼지 않는다) */
  counts: NowCounts | null;
  hasFavorites: boolean;
}

export interface Starter { def: PresetDef; count: number | null }

/** 후보를 위에서부터 보며 조건이 맞는 카드를 최대 n장 고른다. 숫자가 0인 카드와 서랍이 이미 보여 주는 카드는 뺀다. */
export function chooseStarters(scene: Scene, hour: number, n = 3): Starter[] {
  const picked = scene.pickedState !== null;
  const drawer = picked ? drawerCardOf(scene.pickedState) : null;
  const groups = new Set<string>();
  const out: Starter[] = [];
  for (const def of STARTERS) {
    const w = def.when ?? {};
    if (w.picked !== undefined && w.picked !== picked) continue;
    if (w.state && w.state !== scene.pickedState) continue;
    if (w.hours && !(hour >= w.hours[0] && hour < w.hours[1])) continue;
    if (def.needs === "favorites" && !scene.hasFavorites) continue;
    if (def.group && groups.has(def.group)) continue;
    if (drawer && drawer.card === def.card) continue;
    const count = def.count && scene.counts ? scene.counts[def.count] : null;
    if (count === 0) continue;
    if (def.group) groups.add(def.group);
    out.push({ def, count });
    if (out.length >= n) break;
  }
  return out;
}

/** 대시보드가 채워 두고 에이전트 창이 읽는 지금 상황(창이 지도 자료를 따로 받지 않게) */
export const useScene = create<Scene>(() => ({ pickedState: null, counts: null, hasFavorites: false }));
