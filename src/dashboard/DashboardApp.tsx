// 관제 화면 진입점. 기존 데이터 계층(useDashboardData·useFavoritesSync·useSelection·fetchStackForecasts)과
// v2 에이전트 연동(setAgentToken·useScene·useStackHistory·withHistory)을 연결해 옵시디언 벤토 UI에 공급한다.
import { effectiveLatestSlot } from "./latestSlot";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgentSiteContext } from "../agent/AgentWindow";
import { setAgentToken } from "../agent/chatStore";
import { setPlaces } from "../agent/cards/places";
import { countNow, stackStateOf, useScene } from "../agent/starters";
import { apiGet } from "../api";
import {
  extraItemsOf,
  parseExtraSeriesResponse,
  type ExtraItem,
} from "../data/items";
import { allSiteStates, countByLevel } from "../data/model";
import { makeLoader, useDashboardData, usesApi, type DashboardData } from "../data/useDay";
import { useExtraItemSeries, type ExtraSeriesFetcher } from "../data/useExtraItemSeries";
import { useFavoritesSync } from "../data/useFavorites";
import {
  useStackHistory,
  withHistory,
  type SeriesDayData,
} from "../data/useStackHistory";
import { fetchStackForecasts } from "../forecast/api";
import { primaryForecastForSite, summarizeForecasts } from "../forecast/forecastLogic";
import { fillHistory } from "../forecast/history";
import type { ForecastStatus, StackForecast } from "../forecast/types";
import { getPreviewExtraSeries, previewMeasuredItems } from "../preview/fakeData"; // PREVIEW-ONLY
import { isPreviewMode, PREVIEW_FRESHNESS_OFFSET_MS } from "../preview/mode"; // PREVIEW-ONLY
import { appNow, isReplayMode } from "../replay/clock";
import { fetchReplaySeries } from "../replay/data";
import { useLocalFavorites } from "../replay/favorites";
import { setSmokeLiveToken } from "../smokeLive/api";
import { useSelection } from "../state/selection";
import ChartStylePanel from "./ChartStylePanel";
import NoticesPage from "./NoticesPage";
import { buildRisingNotices, type Notice } from "./notices";
import BentoDashboard from "./bento/BentoDashboard";
import type { ShellProps } from "./Shell";

type Props = Pick<ShellProps, "email" | "userName" | "onLogout"> & {
  /** 데이터 읽는 방법. 시험에서 가짜 데이터를 넣을 때만 쓴다. */
  load?: () => Promise<DashboardData>;
  /** 서버 API를 부를 로그인 토큰(운영) */
  accessToken?: string;
};

export default function DashboardApp({ load, accessToken, ...props }: Props) {
  const tokenRef = useRef(accessToken);
  tokenRef.current = accessToken;
  const loader = useMemo(() => load ?? makeLoader(() => tokenRef.current), [load]);
  const live = !load && usesApi();
  const replay = isReplayMode();
  const state = useDashboardData(loader, live);
  useEffect(() => {
    setAgentToken(accessToken);
    setSmokeLiveToken(accessToken);
  }, [accessToken]); // 에이전트·실시간 라이브 요청에도 같은 로그인 토큰을 붙인다
  useFavoritesSync(accessToken, live && !replay);
  useLocalFavorites(replay);

  const favoriteNotice = useSelection((s) => s.favoriteNotice);
  const favorites = useSelection((s) => s.favorites);
  const selectedSiteId = useSelection((s) => s.selectedSiteId);
  const selectedStackCode = useSelection((s) => s.selectedStackCode);
  const selectSite = useSelection((s) => s.selectSite);

  const [slotPick, setSlotPick] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [noticesPageOpen, setNoticesPageOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentSiteContext, setAgentSiteContext] = useState<AgentSiteContext | null>(null);
  const [trendStackKey, setTrendStackKey] = useState<string | null>(null);
  const previewMode = isPreviewMode();
  const sampleForecasts = previewMode || replay; // 예측이 예시 수치다
  const [rawForecasts, setRawForecasts] = useState<StackForecast[]>([]);
  const [forecastStatus, setForecastStatus] = useState<ForecastStatus>(
    sampleForecasts ? "preview" : "loading",
  );
  const [forecastAsOf, setForecastAsOf] = useState<string | null>(null);
  // 계산 시각: 'AI 예측 지연'은 이 시각으로 판단한다(as_of는 공개 자료 지연으로 평소 1~2시간 전)
  const [forecastGeneratedAt, setForecastGeneratedAt] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const FORECAST_POLL_MS = 5 * 60 * 1000;

    const loadForecasts = () => {
      fetchStackForecasts(tokenRef.current)
        .then((bundle) => {
          if (!alive) return;
          setRawForecasts(bundle.forecasts);
          setForecastAsOf(bundle.as_of);
          setForecastGeneratedAt(bundle.generated_at);
          setForecastStatus(
            sampleForecasts ? "preview" : bundle.forecasts.length > 0 ? "ready" : "empty",
          );
        })
        .catch(() => {
          if (!alive) return;
          // 오류 시 기존에 화면에 있던 예측 데이터(rawForecasts, forecastAsOf)는 지우지 않는다.
          setForecastStatus(sampleForecasts ? "preview" : "error");
        });
    };

    loadForecasts();

    if (previewMode) {
      return () => {
        alive = false;
      };
    }

    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      loadForecasts();
    }, FORECAST_POLL_MS);

    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [accessToken, previewMode, sampleForecasts]);

  const ready = state.status === "ready" ? state.data : null;

  const forecasts = useMemo(
    () => (forecastStatus === "preview" ? rawForecasts : fillHistory(rawForecasts, ready?.day ?? null)),
    [forecastStatus, rawForecasts, ready],
  );

  const forecastSummary = useMemo(
    () => (forecasts.length > 0 ? summarizeForecasts(forecasts) : null),
    [forecasts],
  );
  const imminentRiskIds = useMemo(
    () => new Set(forecastSummary?.imminentSiteIds ?? []),
    [forecastSummary],
  );
  const forecastBySiteId = useMemo(() => {
    const map = new Map<string, StackForecast>();
    const ids = new Set<string>();
    for (const f of forecasts) {
      if (f.site_id) ids.add(f.site_id);
    }
    for (const id of ids) {
      const p = primaryForecastForSite(forecasts, id);
      if (p) map.set(id, p);
    }
    return map;
  }, [forecasts]);

  const firstTime = useRef<number | null>(null);
  useEffect(() => {
    const first = ready?.day.times[0] ?? null;
    const prev = firstTime.current;
    firstTime.current = first;
    if (prev === null || first === null || prev === first) return;
    const shift = Math.round((first - prev) / (30 * 60 * 1000));
    // 재생이 수요일 밤에서 목요일 처음으로 돌아가면 shift가 크게 음수다
    const count = ready?.day.times.length ?? 0;
    setSlotPick((p) => (p === null || p - shift < 0 || p - shift >= count ? null : p - shift));
  }, [ready]);

  // 기본 칸: 마지막 칸이 일부만 찼으면(공단이 일부 굴뚝만 내려준 때) 충분히 찬 마지막 칸(12-09)
  useEffect(() => { if (ready) setPlaces(ready.sites); }, [ready]); // 카드 폼의 사업장·굴뚝 고르기가 같은 목록을 쓴다(12-14)
  const latestInfo = useMemo(() => (ready ? effectiveLatestSlot(ready.day) : null), [ready]);
  const slot = ready ? Math.min(slotPick ?? latestInfo?.slot ?? ready.day.times.length - 1, ready.day.times.length - 1) : 0;

  const states = useMemo(() => (ready ? allSiteStates(ready.sites, ready.day, slot) : []), [ready, slot]);
  const selected = ready?.sites.find((s) => s.id === selectedSiteId) ?? null;

  // 에이전트에 알릴 지금 선택: 상세 서랍이 보여 주는 굴뚝과 같게(고른 굴뚝 → 가장 높은 굴뚝 → 첫 굴뚝) 정한다.
  const agentContextNow = useMemo<AgentSiteContext | null>(() => {
    if (!selected) return null;
    const worst = states.find((s) => s.site.id === selected.id)?.worstStack ?? null;
    const code = selectedStackCode ?? worst ?? selected.stacks[0]?.code ?? null;
    const asked = agentSiteContext?.siteId === selected.id ? agentSiteContext : null;
    return {
      siteId: selected.id,
      siteName: selected.name,
      stackCode: code,
      summary: asked && asked.stackCode === code ? asked.summary : `굴뚝 ${code ?? "—"}`,
      initialPrompt: asked?.initialPrompt,
      askNonce: asked?.askNonce,
    };
  }, [selected, selectedStackCode, states, agentSiteContext]);

  // 에이전트 첫 화면 카드 3장이 쓸 지금 상황: 고른 굴뚝의 상태, 지도 자료로 센 지금 초과·근접 굴뚝 수, 즐겨찾기 여부
  const nowCounts = useMemo(() => (ready ? countNow(ready.day) : null), [ready]);
  useEffect(() => {
    const key =
      selected && agentContextNow?.stackCode
        ? selected.stacks.find((s) => s.code === agentContextNow.stackCode)?.key ?? null
        : null;
    useScene.setState({
      pickedState: ready && key ? stackStateOf(ready.day, key) : null,
      counts: nowCounts,
      hasFavorites: favorites.length > 0,
    });
  }, [ready, selected, agentContextNow?.stackCode, nowCounts, favorites]);

  // 굴뚝을 누르면 그 굴뚝의 쌓인 전체 시계열을 받아 추세 그래프 기간을 넓힌다(운영만). 미리보기·받기 전에는 하루치로 그린다.
  const fetchSeries = useMemo(
    () =>
      live
        ? (key: string, items?: ExtraItem) => {
            if (replay) return fetchReplaySeries(key);
            const token = tokenRef.current;
            if (!token) return Promise.reject(new Error("로그인 정보가 없다"));
            const base = `/api/series?stack=${encodeURIComponent(key)}`;
            const path = items ? `${base}&items=${encodeURIComponent(items)}` : base;
            return apiGet<SeriesDayData>(token, path);
          }
        : null,
    [live, replay],
  );
  const detailStackKey = selected
    ? (selected.stacks.find((s) => s.code === (selectedStackCode ?? agentContextNow?.stackCode)) ?? selected.stacks[0])?.key ?? null
    : null;
  const chartStackKey = detailStackKey ?? trendStackKey;
  const latestDayTime = ready?.day.times[ready.day.times.length - 1];
  const history = useStackHistory(fetchSeries, chartStackKey, latestDayTime);
  const chartDay = useMemo(() => (ready ? withHistory(ready.day, chartStackKey, history) : null), [ready, chartStackKey, history]);

  // 추가 물질 5종(보기 전용): measured_items에서 칩 목록을 읽고, 칩을 누른 물질만 지연 요청한다.
  const measuredItems = live ? history?.measured_items : previewMode ? previewMeasuredItems(chartStackKey) : undefined;
  const extraItems = useMemo(() => extraItemsOf(measuredItems), [measuredItems]);
  const [extraPick, setExtraPick] = useState<{ stackKey: string; item: ExtraItem } | null>(null);
  const activeExtra: ExtraItem | null =
    extraPick && extraPick.stackKey === chartStackKey && extraItems.includes(extraPick.item)
      ? extraPick.item
      : null;
  const handleSelectExtra = useCallback(
    (item: ExtraItem | null) => {
      if (!item || !chartStackKey) {
        setExtraPick(null);
        return;
      }
      setExtraPick({ stackKey: chartStackKey, item });
    },
    [chartStackKey],
  );

  const previewTimesRef = useRef<readonly number[]>([]);
  previewTimesRef.current = ready?.day.times ?? [];
  const fetchExtraSeries = useMemo<ExtraSeriesFetcher | null>(() => {
    if (fetchSeries) {
      return async (key, item) => {
        const raw = await fetchSeries(key, item);
        return parseExtraSeriesResponse(raw, key, item);
      };
    }
    if (previewMode) {
      return async (key, item) => getPreviewExtraSeries(key, item, previewTimesRef.current);
    }
    return null;
  }, [fetchSeries, previewMode]);
  const extraState = useExtraItemSeries(fetchExtraSeries, chartStackKey, activeExtra, latestDayTime);

  const latestStates = useMemo(
    () => (ready && latestInfo && ready.day.times.length > 0 ? allSiteStates(ready.sites, ready.day, latestInfo.slot) : []),
    [ready, latestInfo],
  );
  const latestCounts = useMemo(() => (ready ? countByLevel(latestStates) : null), [ready, latestStates]);
  const risingNotices = useMemo(() => (ready ? buildRisingNotices(ready.sites, ready.day) : []), [ready]);
  const pick = (n: Notice) => selectSite(n.siteId, n.stackCode);

  const times = ready?.day.times ?? [];
  const latestMs = times.length > 0 ? times[latestInfo?.slot ?? times.length - 1] : null;
  const partialLatest =
    latestInfo?.partial && times.length > 0
      ? { ms: times[latestInfo.last], count: latestInfo.partial.count, full: latestInfo.partial.full }
      : null;
  const freshnessNowMs = isPreviewMode() && latestMs !== null ? latestMs + PREVIEW_FRESHNESS_OFFSET_MS : undefined; // PREVIEW-ONLY

  const statusNote =
    state.status === "unavailable" ? `데이터 연결 전 (${state.reason})` : "데이터를 불러오는 중…";

  return (
    <>
      {favoriteNotice && (
        <p
          role="status"
          style={{
            position: "fixed",
            left: "50%",
            bottom: 24,
            transform: "translateX(-50%)",
            zIndex: 110,
            margin: 0,
            padding: "10px 18px",
            borderRadius: 999,
            background: "var(--panel-solid)",
            color: "var(--text)",
            border: "1px solid var(--accent)",
            fontSize: 14,
            boxShadow: "var(--shadow-panel)",
          }}
        >
          {favoriteNotice}
        </p>
      )}

      <ChartStylePanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      {ready && (
        <NoticesPage
          open={noticesPageOpen}
          items={risingNotices}
          sites={ready.sites}
          day={ready.day}
          latestMs={latestMs}
          freshnessNowMs={replay ? appNow() : freshnessNowMs}
          favoriteIds={favorites}
          mode="rising"
          detailOpen={Boolean(selectedSiteId)}
          onClose={() => setNoticesPageOpen(false)}
          onPick={pick}
        />
      )}

      <BentoDashboard
        {...props}
        ready={ready}
        chartDay={chartDay}
        statusNote={statusNote}
        loading={state.status === "loading"}
        autoRefresh={live}
        refreshing={state.refreshing}
        nextRefreshAt={state.nextRefreshAt}
        lastChangedAt={state.lastChangedAt}
        onRefreshNow={state.refreshNow}
        slot={slot}
        onSlot={setSlotPick}
        states={states}
        latestStates={latestStates}
        latestCounts={latestCounts}
        latestMs={latestMs}
        latestSlot={latestInfo?.slot ?? 0}
        partialLatest={partialLatest}
        freshnessNowMs={freshnessNowMs}
        risingNotices={risingNotices}
        forecasts={forecasts}
        forecastSummary={forecastSummary}
        forecastStatus={forecastStatus}
        forecastAsOf={forecastAsOf}
        forecastGeneratedAt={forecastGeneratedAt}
        imminentRiskIds={imminentRiskIds}
        forecastBySiteId={forecastBySiteId}
        onOpenNoticesPage={() => setNoticesPageOpen(true)}
        onOpenChartSettings={() => setSettingsOpen(true)}
        agentOpen={agentOpen}
        onAgentOpenChange={setAgentOpen}
        agentContext={agentContextNow}
        onAskAi={(ctx) => {
          setAgentSiteContext(ctx);
          setAgentOpen(true);
        }}
        onTrendStackKeyChange={setTrendStackKey}
        extraItems={extraItems}
        activeExtra={activeExtra}
        onSelectExtra={handleSelectExtra}
        extraSeries={extraState.data}
        extraStatus={extraState.status}
        onRetryExtra={extraState.retry}
      />
    </>
  );
}
