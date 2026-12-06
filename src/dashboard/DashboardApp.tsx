// 관제 화면 진입점. 기존 데이터 계층(useDashboardData·useFavoritesSync·useSelection·fetchStackForecasts)은
// 한 줄도 바꾸지 않고 그대로 호출해 새 옵시디언 벤토 UI에 공급한다.
import { useEffect, useMemo, useRef, useState } from "react";
import { allSiteStates, countByLevel } from "../data/model";
import { makeLoader, useDashboardData, usesApi, type DashboardData } from "../data/useDay";
import { useFavoritesSync } from "../data/useFavorites";
import { isPreviewMode, PREVIEW_FRESHNESS_OFFSET_MS } from "../preview/mode"; // PREVIEW-ONLY
import { useSelection } from "../state/selection";
import { fetchStackForecasts } from "../forecast/api";
import { primaryForecastForSite, summarizeForecasts } from "../forecast/forecastLogic";
import type { StackForecast } from "../forecast/types";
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
  const state = useDashboardData(loader, live);
  useFavoritesSync(accessToken, live);

  const favoriteNotice = useSelection((s) => s.favoriteNotice);
  const favorites = useSelection((s) => s.favorites);
  const selectedSiteId = useSelection((s) => s.selectedSiteId);
  const selectSite = useSelection((s) => s.selectSite);

  const [slotPick, setSlotPick] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [noticesPageOpen, setNoticesPageOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);
  const [forecasts, setForecasts] = useState<StackForecast[]>([]);

  useEffect(() => {
    let alive = true;
    fetchStackForecasts()
      .then((rows) => {
        if (alive) setForecasts(rows);
      })
      .catch(() => {
        if (alive) setForecasts([]);
      });
    return () => {
      alive = false;
    };
  }, []);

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

  const ready = state.status === "ready" ? state.data : null;

  const firstTime = useRef<number | null>(null);
  useEffect(() => {
    const first = ready?.day.times[0] ?? null;
    const prev = firstTime.current;
    firstTime.current = first;
    if (prev === null || first === null || prev === first) return;
    const shift = Math.round((first - prev) / (30 * 60 * 1000));
    setSlotPick((p) => (p === null || p - shift < 0 ? null : p - shift));
  }, [ready]);

  const slot = ready ? Math.min(slotPick ?? ready.day.times.length - 1, ready.day.times.length - 1) : 0;

  const states = useMemo(() => (ready ? allSiteStates(ready.sites, ready.day, slot) : []), [ready, slot]);
  const latestStates = useMemo(
    () => (ready && ready.day.times.length > 0 ? allSiteStates(ready.sites, ready.day, ready.day.times.length - 1) : []),
    [ready],
  );
  const latestCounts = useMemo(() => (ready ? countByLevel(latestStates) : null), [ready, latestStates]);
  const risingNotices = useMemo(() => (ready ? buildRisingNotices(ready.sites, ready.day) : []), [ready]);
  const pick = (n: Notice) => selectSite(n.siteId, n.stackCode);

  const times = ready?.day.times ?? [];
  const latestMs = times.length > 0 ? times[times.length - 1] : null;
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
          freshnessNowMs={freshnessNowMs}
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
        statusNote={statusNote}
        slot={slot}
        onSlot={setSlotPick}
        states={states}
        latestStates={latestStates}
        latestCounts={latestCounts}
        latestMs={latestMs}
        freshnessNowMs={freshnessNowMs}
        risingNotices={risingNotices}
        forecasts={forecasts}
        forecastSummary={forecastSummary}
        imminentRiskIds={imminentRiskIds}
        forecastBySiteId={forecastBySiteId}
        onOpenNoticesPage={() => setNoticesPageOpen(true)}
        onOpenChartSettings={() => setSettingsOpen(true)}
        agentOpen={agentOpen}
        onAgentOpenChange={setAgentOpen}
      />
    </>
  );
}
