// 사업장 상세 서랍(4단계 · 설계 추가 4):
// - 맨 위: 크롬형 사업장 탭(최대 6개, × 닫기, 휴대폰 가로 스크롤).
// - 그 아래 머리: 이름 20px + 단계 기호·글자 + ☆ + ×, 시·군 한 줄.
// - 그 아래 내용 탭(role=tablist, ←→·Home/End): 개요 | 추세 | 굴뚝별 | AI에게 묻기.
//   기본은 개요, 초과·위험이면 추세.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { planFromPreset } from "../agent/cards/plan";
import { postPlan } from "../agent/chatStore";
import { drawerCardFor } from "../agent/starters";
import { formatSlot, siteStateAt, type DayData, type Site, type StageExtraItem } from "../data/model";
import { labelOf } from "../logic/status";
import { isPreviewMode } from "../preview/mode"; // PREVIEW-ONLY
import { useSelection } from "../state/selection";
import { CloseIcon } from "./icons";
import LevelMark from "./LevelMark";
import MiniSparkline from "./MiniSparkline";
import {
  defaultDetailTab,
  formatPpmPair,
  levelStreakAt,
  missingSlotsCount,
  pollutantName,
  recentSparkline,
  shortRegion,
  stackRowsAt,
  worstDetailAt,
  type DetailTabKey,
  type PollutantSnapshot,
} from "./siteMetrics";
import {
  aiWarningDescription,
  findStackForecastPair,
  formatForecastWindow,
  isAiWarning,
  primaryForecastForSite,
} from "../forecast/forecastLogic";
import { ForecastBasicStrip, ForecastExpandedAnalysis } from "../forecast/ForecastPanelSection";
import type { StackForecast } from "../forecast/types";
import TrendChart, { formatPct, type TrendForecastPoint } from "./TrendChart";
import styles from "./SiteDetailDrawer.module.css";

const CONTENT_TABS: ReadonlyArray<{ key: DetailTabKey; label: string }> = [
  { key: "overview", label: "개요" },
  { key: "trend", label: "추세" },
  { key: "stacks", label: "굴뚝별" },
  { key: "ai", label: "AI에게 묻기" },
];

export interface SiteAiContext {
  siteId: string;
  siteName: string;
  stackCode: string | null;
  summary: string;
  initialPrompt?: string;
  /** '이 굴뚝으로 묻기'를 누른 때. 바뀔 때만 에이전트 입력칸에 회색 제안을 띄운다 */
  askNonce?: number;
}

interface Props {
  site: Site;
  sites: ReadonlyArray<Site>;
  day: DayData;
  /** 추세 그래프용 전체 이력(운영 환경에서 /api/series로 받아 합친 것. 없으면 day 사용) */
  chartDay?: DayData;
  slot: number;
  onClose: () => void;
  onAskAi?: (ctx: SiteAiContext) => void;
  /** 1시간 예측 목록(없으면 예측 섹션 생략) */
  forecasts?: readonly StackForecast[];
}

export default function SiteDetailDrawer({
  site,
  sites,
  day,
  chartDay,
  slot,
  onClose,
  onAskAi,
  forecasts = [],
}: Props) {
  const openTabs = useSelection((s) => s.openTabs);
  const selectSite = useSelection((s) => s.selectSite);
  const selectStack = useSelection((s) => s.selectStack);
  const closeTab = useSelection((s) => s.closeTab);
  const stackCode = useSelection((s) => s.selectedStackCode);
  const enablePollutant = useSelection((s) => s.enablePollutant);
  const isFavorite = useSelection((s) => s.favorites.includes(site.id));
  const toggleFavorite = useSelection((s) => s.toggleFavorite);

  const state = useMemo(() => siteStateAt(site, day, slot), [site, day, slot]);
  const detail = useMemo(() => worstDetailAt(site, day, slot), [site, day, slot]);
  const streak = useMemo(() => levelStreakAt(site, day, slot), [site, day, slot]);
  const spark = useMemo(() => recentSparkline(site, day, slot, 12), [site, day, slot]);
  const missingCount = useMemo(() => missingSlotsCount(site, day, slot), [site, day, slot]);
  const stackRows = useMemo(() => stackRowsAt(site, day, slot), [site, day, slot]);

  const activeStack = stackCode ?? state.worstStack ?? site.stacks[0]?.code ?? null;

  const forecastPair = useMemo(
    () => findStackForecastPair(forecasts, site.id, activeStack),
    [forecasts, site.id, activeStack],
  );
  const primaryForecast = useMemo(
    () => primaryForecastForSite(forecasts, site.id, activeStack),
    [forecasts, site.id, activeStack],
  );

  // 사업장이 바뀔 때마다 기본 탭 설정 (예측 대상이거나 위험·초과이면 추세 그래프를 바로 보여 준다)
  const [tab, setTab] = useState<DetailTabKey>(() =>
    primaryForecast ? "trend" : defaultDetailTab(state.level),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const prevSiteId = useRef(site.id);
  useEffect(() => {
    if (prevSiteId.current !== site.id) {
      prevSiteId.current = site.id;
      setTab(primaryForecast ? "trend" : defaultDetailTab(state.level));
      rootRef.current?.parentElement?.scrollTo?.({ top: 0 });
    }
  }, [site.id, state.level, primaryForecast]);

  // SOx 회귀 예상점이 있는 굴뚝을 열었을 때 SOx 시리즈가 꺼져 있으면 멱등하게 켜서 점선 예상점이 바로 보이게 한다
  useEffect(() => {
    if (forecastPair.sox?.pred_ratio_60m != null) {
      enablePollutant("sox");
    }
  }, [site.id, activeStack, forecastPair.sox?.pred_ratio_60m, enablePollutant]);

  const trendForecastPoints = useMemo(() => {
    const out: Partial<Record<"nox" | "sox", TrendForecastPoint | null>> = {};
    for (const item of ["nox", "sox"] as const) {
      const row = forecastPair[item];
      if (row && row.pred_ratio_60m !== null && Number.isFinite(row.pred_ratio_60m)) {
        out[item] = {
          predRatio: row.pred_ratio_60m,
          targetTimeLabel: formatForecastWindow(row.measured_at).targetTime,
        };
      }
    }
    return out;
  }, [forecastPair]);

  const tabBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const siteTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  const tabSites = useMemo(() => {
    const ids = openTabs.includes(site.id) ? openTabs : [...openTabs, site.id];
    return ids.map((id) => siteMap.get(id)).filter((s): s is Site => Boolean(s));
  }, [openTabs, site.id, siteMap]);

  const latestSlotText = day.times[slot] !== undefined ? formatSlot(day.times[slot]) : "";
  const measuredClock = latestSlotText.includes(" ") ? latestSlotText.split(" ")[1] : latestSlotText;
  const measuredLabel = measuredClock ? `${measuredClock} 측정` : "";
  const isAiWarnHeader = Boolean(
    primaryForecast &&
      isAiWarning(primaryForecast) &&
      state.level !== "risk" &&
      state.level !== "exceed",
  );
  const aiWarnHeaderDesc =
    isAiWarnHeader && primaryForecast ? aiWarningDescription(primaryForecast) : undefined;
  const displayLevel = isAiWarnHeader ? "warn" : (state.level ?? "gap");
  const levelText = isAiWarnHeader ? "경고 · AI 사전 예측" : state.level ? labelOf(state.level) : "측정 없음";
  const worstRatioText = detail.ratio !== null ? formatPct(detail.ratio) : "—";
  const worstPollutantText = pollutantName(detail.pollutant);
  const preview = isPreviewMode(); // PREVIEW-ONLY

  const onContentTabKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, idx: number) => {
    let next = idx;
    if (e.key === "ArrowRight") next = (idx + 1) % CONTENT_TABS.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + CONTENT_TABS.length) % CONTENT_TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = CONTENT_TABS.length - 1;
    else return;
    e.preventDefault();
    setTab(CONTENT_TABS[next].key);
    tabBtnRefs.current[next]?.focus();
  };

  const onSiteTabKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (tabSites.length <= 1) return;
    let next = idx;
    if (e.key === "ArrowRight") next = (idx + 1) % tabSites.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + tabSites.length) % tabSites.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabSites.length - 1;
    else return;
    e.preventDefault();
    const target = tabSites[next];
    if (target) {
      selectSite(target.id);
      siteTabRefs.current[next]?.focus();
    }
  };

  const aiSummary = `${site.name} (${shortRegion(site)}) · 굴뚝 ${activeStack ?? "—"} · ${levelText}${
    detail.ratio !== null ? ` (${worstPollutantText} ${worstRatioText})` : ""
  }`;
  // 서랍 카드 1장(카드노출_추천방향 3장): 이 굴뚝 상태가 초과·근접이면 '언제부터 올랐나', 값이 끊겼으면 '언제부터 끊겼나', 그 밖 '최근 어떻게 변했나'(12-08).
  // 물질은 이 굴뚝에서 기준 대비가 높은 쪽.
  const picked = { siteId: site.id, stackCode: activeStack ? String(activeStack) : null };
  const activeKey = site.stacks.find((s) => s.code === activeStack)?.key ?? null;
  const drawerCard = drawerCardFor(day, activeKey)?.def ?? null;
  const [quickError, setQuickError] = useState<string | null>(null);
  const runDrawerCard = () => {
    if (!drawerCard) return;
    const made = planFromPreset(drawerCard, picked);
    if ("error" in made) { setQuickError(made.error); return; }
    setQuickError(null);
    triggerAi(); // 에이전트 창을 연다
    postPlan(`${made.summary} — ${site.name}${picked.stackCode ? ` 굴뚝 ${picked.stackCode}` : ""}`, made.plan, "drawer");
  };

  const triggerAi = (prompt?: string) => {
    onAskAi?.({
      siteId: site.id,
      siteName: site.name,
      stackCode: activeStack,
      summary: aiSummary,
      initialPrompt: prompt,
      askNonce: Date.now(),
    });
  };

  return (
    <div ref={rootRef} className={styles.drawerInner}>
      {/* ── 1. 맨 위: 크롬형 사업장 탭 (최대 6개, 가로 스크롤) ── */}
      {tabSites.length > 0 && (
        <div className={styles.siteTabs} role="tablist" aria-label="열린 사업장 탭">
          {tabSites.map((ts, i) => {
            const active = ts.id === site.id;
            const tsState = siteStateAt(ts, day, slot);
            return (
              <div key={ts.id} className={styles.siteTabWrap} data-active={active || undefined}>
                <button
                  ref={(el) => {
                    siteTabRefs.current[i] = el;
                  }}
                  type="button"
                  role="tab"
                  className={styles.siteTabBtn}
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => selectSite(ts.id)}
                  onKeyDown={(e) => onSiteTabKeyDown(e, i)}
                >
                  <LevelMark level={tsState.level ?? "gap"} size={14} />
                  <span className={styles.siteTabName}>{ts.name}</span>
                </button>
                <button
                  type="button"
                  className={styles.siteTabClose}
                  aria-label={`${ts.name} 탭 닫기`}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(ts.id);
                  }}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* ── 2. 머리: 사업장 이름 + 단계·비율 + ☆ + × / 시·군 · 측정 시각 ── */}
      <header className={styles.head}>
        <div className={styles.headTop}>
          <h3 className={styles.siteName}>{site.name}</h3>
          <span
            className={styles.levelBadge}
            data-level={displayLevel}
            data-ai-warning={isAiWarnHeader ? "true" : undefined}
            title={aiWarnHeaderDesc}
          >
            <LevelMark level={displayLevel} size={16} />
            <span>{levelText}</span>
            {detail.ratio !== null && (
              <strong className={styles.levelRatio}>{detail.ratio.toFixed(1)}%</strong>
            )}
          </span>
          <div className={styles.headActions}>
            <button
              type="button"
              className={styles.starBtn}
              aria-pressed={isFavorite}
              aria-label={`${site.name} 즐겨찾기`}
              onClick={() => toggleFavorite(site.id)}
            >
              {isFavorite ? "★" : "☆"}
            </button>
            <button
              type="button"
              className={styles.closeBtn}
              aria-label="상세 패널 닫기"
              title="닫기 (Esc)"
              onClick={onClose}
            >
              <CloseIcon size={24} />
            </button>
          </div>
        </div>
        <div className={styles.headSub}>
          <span className={styles.region}>
            {shortRegion(site)}
            {activeStack ? ` · 굴뚝 ${activeStack}` : ""}
          </span>
          {measuredLabel && <span className={styles.time}>{measuredLabel}</span>}
        </div>
      </header>

      {/* ── 3. 내용 탭 (role=tablist, ←→·Home/End) ── */}
      <div className={styles.contentTabs} role="tablist" aria-label="상세 내용 탭">
        {CONTENT_TABS.map((t, idx) => {
          const selected = tab === t.key;
          return (
            <button
              key={t.key}
              ref={(el) => {
                tabBtnRefs.current[idx] = el;
              }}
              id={`detail-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`detail-panel-${t.key}`}
              tabIndex={selected ? 0 : -1}
              className={styles.contentTab}
              onClick={() => setTab(t.key)}
              onKeyDown={(e) => onContentTabKeyDown(e, idx)}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ── 4. 활성 탭 패널 ── */}
      <div
        key={tab}
        id={`detail-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`detail-tab-${tab}`}
        className={styles.panelBody}
      >
        {tab === "overview" && (
          <div className={styles.overview}>
            <div className={styles.kpiGrid}>
              <div className={styles.kpiCard} data-level={displayLevel} title={aiWarnHeaderDesc}>
                <span className={styles.kpiLabel}>현재 단계 · 최고 비율</span>
                <div className={styles.kpiMain}>
                  <LevelMark level={displayLevel} size={24} />
                  <span className={styles.kpiLevel}>{levelText}</span>
                  <span className={styles.kpiNum}>{worstRatioText}</span>
                </div>
                <span className={styles.kpiSub}>
                  {aiWarnHeaderDesc
                    ? aiWarnHeaderDesc
                    : detail.stackCode
                      ? `굴뚝 ${detail.stackCode} · ${worstPollutantText}`
                      : "유효 측정값 없음"}
                </span>
              </div>

              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>지속 시간 · 결측</span>
                <div className={styles.kpiMain}>
                  <span className={styles.kpiStrong}>
                    {streak.durationLabel || "측정 없음"}
                  </span>
                </div>
                <span className={styles.kpiSub}>
                  {streak.sinceMs !== null
                    ? `${formatSlot(streak.sinceMs).slice(6)}부터 · 측정 없음 ${missingCount}칸`
                    : `오늘 측정 없음 ${missingCount}칸`}
                </span>
              </div>
            </div>

            {primaryForecast && (
              <ForecastBasicStrip
                primary={primaryForecast}
                pair={forecastPair}
                onExpand={() => setTab("trend")}
              />
            )}

            <div className={styles.sparkCard}>
              <div className={styles.sparkHead}>
                <span className={styles.sparkTitle}>최근 6시간 미니 추세</span>
                <span className={styles.sparkDir} data-dir={spark.direction}>
                  {spark.arrow}{" "}
                  {spark.direction === "up" ? "상승 추세" : spark.direction === "down" ? "하강 추세" : "유지"}
                </span>
              </div>
              <MiniSparkline
                points={spark.points}
                level={state.level}
                width={460}
                height={76}
                showThreshold
                className={styles.sparkSvg}
              />
              <div className={styles.sparkFoot}>
                <span>6시간 전</span>
                <span>점선: 기준 100%</span>
                <span>{measuredLabel || "최신 측정"}</span>
              </div>
            </div>

            <div className={styles.overviewFoot}>
              <span className={styles.overviewMeta}>굴뚝 {site.stacks.length}곳</span>
              <button type="button" className={styles.primaryLink} onClick={() => setTab("trend")}>
                추세 자세히 보기 →
              </button>
            </div>
          </div>
        )}

        {tab === "trend" && (
          <div className={styles.trendStack}>
            <TrendChart
              site={site}
              day={chartDay ?? day}
              hideHeader
              animateKey={`${site.id}:${tab}`}
              forecastPoints={trendForecastPoints}
            />
            {primaryForecast && (
              <ForecastExpandedAnalysis
                pair={forecastPair}
                primary={primaryForecast}
                siteKey={`${site.id}:${activeStack ?? ""}`}
                hideChart
              />
            )}
          </div>
        )}

        {tab === "stacks" && (
          <div className={styles.tableWrap}>
            <table className={styles.table} aria-label={`${site.name} 굴뚝별 측정 현황`}>
              <thead>
                <tr>
                  <th scope="col">굴뚝</th>
                  <th scope="col">NOx (현재/기준 · %)</th>
                  <th scope="col">SOx (현재/기준 · %)</th>
                  <th scope="col">TSP·HCl·CO (%)</th>
                  <th scope="col">단계</th>
                </tr>
              </thead>
              <tbody>
                {stackRows.map((r) => {
                  const isCur = r.code === activeStack;
                  const noxPair = formatPpmPair(r.nox.value, r.nox.limit);
                  const soxPair = formatPpmPair(r.sox.value, r.sox.limit);
                  const stackFc = primaryForecastForSite(forecasts, site.id, r.code);
                  const stackAiWarn = Boolean(
                    stackFc &&
                      isAiWarning(stackFc) &&
                      r.worstLevel !== "risk" &&
                      r.worstLevel !== "exceed",
                  );
                  const rowLevel = stackAiWarn ? "warn" : (r.worstLevel ?? "gap");
                  const rowLevelLabel = stackAiWarn
                    ? "경고 · AI 사전 예측"
                    : r.worstLevel
                      ? labelOf(r.worstLevel)
                      : "측정 없음";
                  return (
                    <tr
                      key={r.key}
                      className={styles.stackRow}
                      data-active={isCur || undefined}
                      onClick={() => {
                        selectStack(r.code);
                        setTab("trend");
                      }}
                    >
                      <th scope="row" className={styles.stackCode}>
                        <button
                          type="button"
                          className={styles.stackRowBtn}
                          onClick={(e) => {
                            e.stopPropagation();
                            selectStack(r.code);
                            setTab("trend");
                          }}
                        >
                          굴뚝 {r.code}
                        </button>
                      </th>
                      <td className={styles.numCell}>
                        {r.nox.ratio !== null ? (
                          <>
                            <strong className={styles.cellPct}>{formatPct(r.nox.ratio)}</strong>
                            {noxPair && <span className={styles.cellPpm}>{noxPair}</span>}
                          </>
                        ) : (
                          <span className={styles.cellMuted}>{r.nox.raw ?? "—"}</span>
                        )}
                      </td>
                      <td className={styles.numCell}>
                        {r.sox.ratio !== null ? (
                          <>
                            <strong className={styles.cellPct}>{formatPct(r.sox.ratio)}</strong>
                            {soxPair && <span className={styles.cellPpm}>{soxPair}</span>}
                          </>
                        ) : (
                          <span className={styles.cellMuted}>{r.sox.raw ?? "—"}</span>
                        )}
                      </td>
                      <td className={styles.numCell}>
                        {Object.keys(r.extras).length === 0 ? (
                          <span className={styles.cellMuted}>—</span>
                        ) : (
                          (Object.entries(r.extras) as [StageExtraItem, PollutantSnapshot][]).map(([it, x]) => (
                            <span key={it} className={styles.cellPpm}>
                              {pollutantName(it)} {x.ratio !== null ? formatPct(x.ratio) : (x.raw ?? "—")}
                            </span>
                          ))
                        )}
                      </td>
                      <td className={styles.levelCell}>
                        <span
                          className={styles.tableBadge}
                          data-ai-warning={stackAiWarn ? "true" : undefined}
                          title={stackAiWarn && stackFc ? aiWarningDescription(stackFc) : undefined}
                        >
                          <LevelMark level={rowLevel} size={15} />
                          <span>{rowLevelLabel}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className={styles.tableHint}>굴뚝 줄을 누르면 해당 굴뚝의 추세 그래프로 이동합니다.</p>
          </div>
        )}

        {tab === "ai" && (
          <div className={styles.aiPane}>
            <div className={styles.aiContextCard}>
              <span className={styles.aiContextLabel}>현재 선택 사업장 맥락</span>
              <strong className={styles.aiContextSummary}>{aiSummary}</strong>
            </div>

            {preview && ( // PREVIEW-ONLY
              <div className={styles.aiPreviewNotice} role="status">
                미리보기에서는 사용할 수 없음 · 실제 서버 연결 시 이 사업장 데이터로 바로 질문할 수 있습니다.
              </div>
            )}

            {drawerCard && (
              <button type="button" className={styles.aiStarterBtn} onClick={runDrawerCard} title={drawerCard.hint}>
                <strong>{drawerCard.title}</strong>
                {drawerCard.hint && <small> · {drawerCard.hint}</small>}
              </button>
            )}
            {quickError && <small role="alert">{quickError}</small>}

            <button type="button" className={styles.aiOpenBtn} onClick={() => triggerAi()}>
              이 굴뚝으로 묻기 →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
