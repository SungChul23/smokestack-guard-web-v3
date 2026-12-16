// 추가 물질 5종(TSP·HCl·CO·NH3·HF) 메타데이터 및 보기 전용 시계열 도우미.
// - model.ts의 Pollutant("nox" | "sox")는 건드리지 않는다. StackSeries의 TSP·HCl·CO 칸은 model.ts가 정의한다.
// - 이 파일의 시계열은 굴뚝을 눌렀을 때 불러오는 그래프용(보기 전용)이다. 단계·경고·집계는
//   /api/day의 서비스 조회 물질 5종(model.ts STAGE_ITEMS)으로 정하고, NH3·HF는 쓰지 않는다(12-16).
// - 원시 측정값 옆에 단위(ppm, mg/Sm³ 등)는 미확정이므로 절대 붙이지 않는다.
import { parseNumber, ratioOf, type Pollutant, type Raw } from "./model";

export type ExtraItem = "tsp" | "hcl" | "co" | "nh3" | "hf";
export type ViewItem = Pollutant | ExtraItem;

export const EXTRA_ITEMS: readonly ExtraItem[] = ["tsp", "hcl", "co", "nh3", "hf"] as const;
export const ITEM_ORDER: readonly ViewItem[] = ["nox", "sox", "tsp", "hcl", "co", "nh3", "hf"] as const;

export interface ItemMeta {
  readonly id: ViewItem;
  /** 긴 표기(표 제목·안내·접근성 이름) */
  readonly longName: string;
  /** 짧은 표기(칩·그래프 라벨·툴팁) */
  readonly chipLabel: string;
}

/** 7개 물질 이름의 단일 정의 */
export const ITEM_META: Readonly<Record<ViewItem, ItemMeta>> = {
  nox: { id: "nox", longName: "질소산화물 NOx", chipLabel: "NOx" },
  sox: { id: "sox", longName: "황산화물 SOx", chipLabel: "SOx" },
  tsp: { id: "tsp", longName: "총먼지 TSP", chipLabel: "TSP" },
  hcl: { id: "hcl", longName: "염화수소 HCl", chipLabel: "HCl" },
  co: { id: "co", longName: "일산화탄소 CO", chipLabel: "CO" },
  nh3: { id: "nh3", longName: "암모니아 NH3", chipLabel: "NH3" },
  hf: { id: "hf", longName: "불화수소 HF", chipLabel: "HF" },
};

const EXTRA_ITEM_SET = new Set<string>(EXTRA_ITEMS);

export function isExtraItem(value: string): value is ExtraItem {
  return EXTRA_ITEM_SET.has(value);
}

/**
 * 서버 /api/series 응답의 measured_items에서 추가 물질 5종만 고정 순서(ITEM_ORDER)로 추려 낸다.
 * NOx·SOx만 있거나 값이 없으면 빈 배열(화면은 칩 줄을 그리지 않는다).
 */
export function extraItemsOf(measuredItems: readonly string[] | null | undefined): ExtraItem[] {
  if (!measuredItems || measuredItems.length === 0) return [];
  const present = new Set<ExtraItem>();
  for (const raw of measuredItems) {
    if (typeof raw !== "string") continue;
    const normalized = raw.trim().toLowerCase();
    if (isExtraItem(normalized)) present.add(normalized);
  }
  return EXTRA_ITEMS.filter((item) => present.has(item));
}

/** 추가 물질 1종의 시계열(StackSeries와 분리해 보관한다) */
export interface ExtraItemSeries {
  readonly item: ExtraItem;
  readonly times: number[];
  readonly values: Raw[];
  readonly limit: Raw;
}

/**
 * GET /api/series?stack=<key>&items=<item> 응답을 ExtraItemSeries로 파싱한다.
 * 서버 응답 형식: { times: number[], stacks: { [key]: { [item]: Raw[], [`${item}Limit`]: Raw } }, measured_items?: string[] }
 */
export function parseExtraSeriesResponse(
  raw: unknown,
  stackKey: string,
  item: ExtraItem,
): ExtraItemSeries | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as {
    times?: unknown;
    stacks?: Record<string, Record<string, unknown> | undefined>;
  };
  if (!Array.isArray(obj.times)) return null;
  const times = obj.times.filter((t): t is number => typeof t === "number" && Number.isFinite(t));
  const stackObj = obj.stacks?.[stackKey];
  if (!stackObj || typeof stackObj !== "object") return null;
  const rawValues = stackObj[item];
  if (!Array.isArray(rawValues)) return null;
  const values: Raw[] = rawValues.map((v) =>
    v === null || v === undefined ? null : typeof v === "string" ? v : String(v),
  );
  const rawLimit = stackObj[`${item}Limit`];
  const limit: Raw =
    rawLimit === null || rawLimit === undefined
      ? null
      : typeof rawLimit === "string"
        ? rawLimit
        : String(rawLimit);
  return { item, times, values, limit };
}

/** 원시 측정값과 기준값을 단위 없이 "값 3.1 / 기준 20" 형태로 만든다 */
export function formatExtraRawPair(raw: Raw, limit: Raw): string | null {
  const valText = parseNumber(raw) !== null && raw !== null ? raw.trim() : null;
  const limText = parseNumber(limit) !== null && limit !== null ? limit.trim() : null;
  if (valText !== null && limText !== null) return `값 ${valText} / 기준 ${limText}`;
  if (valText !== null) return `값 ${valText}`;
  if (limText !== null) return `기준 ${limText}`;
  return null;
}

/** 추가 물질 비율(%) 계산: NOx·SOx와 동일한 ratioOf 규칙을 재사용한다 */
export function extraRatioOf(raw: Raw, limit: Raw): number | null {
  return ratioOf(raw, limit);
}
