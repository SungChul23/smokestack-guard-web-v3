// 카드 폼의 사업장·굴뚝 고르기(12-14): 이름을 적으면 지도 자료(대시보드가 이미 받은 사업장 목록)에서 찾아 보여 주고,
// 목록에서 고른 것만 채운다. 고르면 이름이 아니라 식별자(target: '사업장id' 또는 '사업장id:굴뚝번호')를 계획에 싣는다.
// 메인 화면 '사업장 검색'(bentoLogic.buildQuickSearch)과 같은 기준으로 거른다: 사업장 이름·시도·시군구·id에 글자가 들어 있으면 맞다.
import { create } from "zustand";
import type { Site } from "../../data/model";

interface PlaceState { sites: readonly Site[] }

export const usePlaces = create<PlaceState>(() => ({ sites: [] }));

/** 대시보드가 사업장 목록을 받으면 부른다(카드 폼이 같은 목록에서 고른다) */
export function setPlaces(sites: readonly Site[]): void {
  if (usePlaces.getState().sites !== sites) usePlaces.setState({ sites });
}

export type PlaceKind = "stack" | "site";

export interface PlaceOption {
  /** 서버에 보내는 식별자: 사업장 'siteId', 굴뚝 'siteId:굴뚝번호' */
  target: string;
  /** 폼에 보이고 대화에 남는 이름 */
  label: string;
  /** 위치(시도 시군구) */
  where: string;
}

export const PLACE_LIMIT = 30;

const KO = new Intl.Collator("ko");
const bare = (name: string) => name.replace(/^\s*(\((주|유|재|사|합)\)|㈜|주식회사|유한회사|재단법인|사단법인)\s*/u, "").trim();

export function stackLabel(site: Site, code: string): string {
  return `${site.name} ${code}번 굴뚝`;
}

/** 글자로 사업장(또는 굴뚝)을 찾는다. 굴뚝은 '포스코 61'처럼 끝의 숫자로 굴뚝 번호를 좁힌다. 빈 글자면 빈 목록. */
export function searchPlaces(sites: readonly Site[], query: string, kind: PlaceKind, limit = PLACE_LIMIT): { rows: PlaceOption[]; total: number } {
  let q = query.trim().toLowerCase().replace(/\s*번\s*굴뚝\s*$|\s*굴뚝\s*$/u, "");
  let code: string | null = null;
  if (kind === "stack") {
    const m = q.match(/^(.*\S)\s+(\d+)\s*번?$/u);
    if (m) { q = m[1]; code = m[2]; }
  }
  if (!q) return { rows: [], total: 0 };
  const hit = sites.filter((s) => s.name.toLowerCase().includes(q) || bare(s.name).toLowerCase().includes(q) || `${s.sido} ${s.sigungu}`.toLowerCase().includes(q) || s.id.toLowerCase() === q);
  const starts = (s: Site) => bare(s.name).toLowerCase().startsWith(q) || s.name.toLowerCase().startsWith(q);
  const ordered = hit.sort((a, b) => Number(starts(b)) - Number(starts(a)) || KO.compare(bare(a.name), bare(b.name)) || a.id.localeCompare(b.id));
  const where = (s: Site) => [s.sido, s.sigungu].filter(Boolean).join(" ");
  const rows: PlaceOption[] = [];
  let total = 0;
  for (const s of ordered) {
    if (kind === "site") {
      total += 1;
      if (rows.length < limit) rows.push({ target: s.id, label: s.name, where: where(s) });
      continue;
    }
    const codes = [...s.stacks].map((st) => st.code).filter((c) => code === null || c === code || c.startsWith(code));
    codes.sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
    for (const c of codes) {
      total += 1;
      if (rows.length < limit) rows.push({ target: `${s.id}:${c}`, label: stackLabel(s, c), where: where(s) });
    }
  }
  return { rows, total };
}

/** 이름 칸이 무엇을 고르는가: name_b는 굴뚝, name은 범위(사업장 이름으로 → 사업장, 그 밖 → 굴뚝) */
export function placeKindOf(slot: string, scope: unknown): PlaceKind {
  if (slot === "name_b") return "stack";
  return scope === "site_named" ? "site" : "stack";
}

/** 이름 칸 → 계획에 실을 식별자 칸 */
export const TARGET_OF: Record<string, string> = { name: "target", name_b: "target_b" };
