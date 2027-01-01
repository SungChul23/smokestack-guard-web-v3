// 옵시디언 벤토 관제 대시보드 (6개 상단 메뉴 + 공유 layoutId 굴뚝 상세 오버레이 + framer-motion)
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "framer-motion";
import AgentDock from "../../agent/AgentDock";
import type { AgentPrefill, AgentSiteContext } from "../../agent/AgentWindow";
import { planFromPreset } from "../../agent/cards/plan";
import { postPlan } from "../../agent/chatStore";
import { drawerCardFor } from "../../agent/starters";
import {
  extraRatioOf,
  formatExtraRawPair,
  ITEM_META,
  type ExtraItem,
  type ExtraItemSeries,
} from "../../data/items";
import {
  formatSlot,
  STAGE_EXTRA_ITEMS,
  extraRatioAt,
  ratioOf,
  stackRatioAt,
  type DayData,
  type GeoRegion,
  type Site,
  type SiteState,
} from "../../data/model";
import type { ExtraSeriesStatus } from "../../data/useExtraItemSeries";
import {
  aiWarningDescription,
  findStackForecastPair,
  formatForecastClock,
  isAiWarning,
  isForecastStale,
  primaryForecastForSite,
  riskGradeOf,
  summarizeRiskGradesByStack,
} from "../../forecast/forecastLogic";
import type { ForecastStatus, ForecastSummary, StackForecast } from "../../forecast/types";
import { ALERT_LEVELS, labelOf, type LevelKey } from "../../logic/status";
import MapPanel from "../../map/MapPanel";
import { MAP_MODES, readMapMode, writeMapMode, type MapMode } from "../../map/naver/mode";
import LiveMonitor from "../../smokeLive/LiveMonitor";
import { useActiveStyle } from "../../state/chartStyle";
import { useSelection } from "../../state/selection";
import { useTheme } from "../../theme/theme";
import CoachTour from "../../tour/CoachTour";
import type { TourStep } from "../../tour/steps";
import { useDraggableDialog } from "./useDraggableDialog";
import { OverviewSkeleton, PageSkeleton } from "./OverviewSkeleton";
import FirstVisitBanner from "../../tour/FirstVisitBanner";
import { hasSeenTourPrompt, markTourPromptSeen } from "../../tour/tourLogic";
import { userDisplayName, userInitial } from "../freshness";
import { AlertIcon, CloseIcon, SearchIcon, StarIcon } from "../icons";
import { latestRatio, type Notice } from "../notices";
import { shortRegion } from "../siteMetrics";
import AiForecastCard from "./AiForecastCard";
import { toReplayBriefing, replayTopicLabel } from "../../replay/briefing";
import { appNow, formatReplaySlot, isReplayMode, REPLAY_LABEL } from "../../replay/clock";
import { CctvSoon, ExampleForecastDialog, ExampleForecastNote, ExampleTag, NoForecastNote, ReplayStrip } from "../../replay/ReplayParts";
import { REPLAY_TOUR_STEPS } from "../../replay/tour";
import DataBasisTimestamp from "./DataBasisTimestamp";
import ForecastPage from "./ForecastPage";
import StackChips from "./StackChips";
import {
  AnimatedNumber,
  DAY_PERIODS,
  HISTORY_PERIODS,
  ImminentRiskGauge,
  PollutantTrendChart,
  WatchlistSparkline,
} from "./BentoCharts";
import {
  CAROUSEL_INTERVAL_MS,
  buildBriefingData,
  buildQuickSearch,
  buildTrendSiteList,
  buildFavoriteStackEntries,
  computeRiskExceedDelta,
  missingReason,
  nextCarouselIndex,
  paginateItems,
  pickRandomBriefingCitations,
  stepIndexByKey,
  type BriefingCitation,
} from "./bentoLogic";
import styles from "./BentoDashboard.module.css";

export type BentoNavKey = "overview" | "map" | "alerts" | "forecast" | "trends" | "cctv";

const NAV_ITEMS: ReadonlyArray<{ key: BentoNavKey; label: string; mobileLabel: string }> = [
  { key: "overview", label: "관제", mobileLabel: "관제" },
  { key: "map", label: "지도", mobileLabel: "지도" },
  // 12-08: 경고(측정이 말하는 지금)와 AI 사전 예측(모델이 본 60분 뒤)을 메뉴부터 나눈다
  { key: "alerts", label: "경고", mobileLabel: "경고" },
  { key: "forecast", label: "AI 사전 예측", mobileLabel: "AI 예측" },
  { key: "trends", label: "추세 분석", mobileLabel: "추세" },
  { key: "cctv", label: "CCTV", mobileLabel: "CCTV" },
];

function NavIcon({ kind }: { kind: BentoNavKey }) {
  switch (kind) {
    case "overview":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "map":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1 1 13 0c0 5.4-6.5 11-6.5 11Z" />
          <circle cx="12" cy="10" r="2.3" />
        </svg>
      );
    case "alerts":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </svg>
      );
    case "forecast":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21" />
          <circle cx="12" cy="12" r="6" />
          <path d="m12 9 1 2 2 1-2 1-1 2-1-2-2-1 2-1Z" />
        </svg>
      );
    case "trends":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 19h18" />
          <path d="m4 14 5-5 4 3 7-7" />
        </svg>
      );
    case "cctv":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2.5" y="6" width="13.5" height="12" rx="2" />
          <path d="m16 10 5.5-3v10L16 14" />
        </svg>
      );
  }
}

const SPARK_ANGLES = [0, 60, 120, 180, 240, 300] as const;

function FavoriteStarButton({
  active,
  label,
  onToggle,
}: {
  active: boolean;
  label: string;
  onToggle: () => void;
}) {
  const reduced = useReducedMotion();
  const [burstKey, setBurstKey] = useState(0);

  return (
    <button
      type="button"
      className={styles.favStarBtn}
      aria-label={label}
      aria-pressed={active}
      title={active ? "즐겨찾기 해제" : "즐겨찾기 추가"}
      onClick={(e) => {
        e.stopPropagation();
        if (!active) setBurstKey((k) => k + 1);
        onToggle();
      }}
    >
      <motion.span
        key={active ? `on-${burstKey}` : "off"}
        style={{ display: "inline-flex", alignItems: "center", justifyContent: "center" }}
        initial={false}
        animate={
          active && burstKey > 0 && !reduced
            ? { scale: [1, 1.42, 0.9, 1.1, 1], rotate: [0, -16, 10, 0] }
            : { scale: 1, rotate: 0 }
        }
        transition={{ duration: 0.44, ease: [0.16, 1, 0.3, 1] }}
      >
        <StarIcon filled={active} />
      </motion.span>
      <AnimatePresence>
        {active && burstKey > 0 && !reduced && (
          <motion.span
            key={`ring-${burstKey}`}
            className={styles.favBurstRing}
            aria-hidden="true"
            initial={{ scale: 0.45, opacity: 0.95 }}
            animate={{ scale: 1.85, opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.48, ease: "easeOut" }}
          />
        )}
      </AnimatePresence>
      {active &&
        burstKey > 0 &&
        !reduced &&
        SPARK_ANGLES.map((deg) => {
          const rad = (deg * Math.PI) / 180;
          const dx = Math.cos(rad) * 20;
          const dy = Math.sin(rad) * 20;
          return (
            <motion.span
              key={`spark-${burstKey}-${deg}`}
              className={styles.favSparkDot}
              aria-hidden="true"
              initial={{ x: 0, y: 0, scale: 1, opacity: 1 }}
              animate={{ x: dx, y: dy, scale: 0, opacity: 0 }}
              transition={{ duration: 0.48, ease: "easeOut" }}
            />
          );
        })}
    </button>
  );
}

const LEVEL_COLORS: Record<LevelKey, string> = {
  ok: "var(--lv-ok)",
  caution: "var(--lv-caution)",
  warn: "var(--lv-warn)",
  risk: "var(--lv-risk)",
  exceed: "var(--lv-exceed)",
};


export interface BentoDashboardProps {
  email?: string;
  userName?: string;
  onLogout: () => void;
  ready: { sites: Site[]; day: DayData; geo: GeoRegion[] } | null;
  /** 선택 굴뚝의 전체 이력이 합쳐진 DayData (운영 환경, 없으면 ready.day 사용) */
  chartDay?: DayData | null;
  statusNote?: string;
  /** 처음 데이터를 받는 중(스켈레톤). 연결 실패는 false라 안내 문구를 보인다 */
  loading?: boolean;
  /** 운영 자동 갱신 활성 여부(미리보기·개발은 false) */
  autoRefresh?: boolean;
  /** 첫 로딩 말고 자동 갱신·재시도·수동 새로고침 중인지 */
  refreshing?: boolean;
  /** 다음 자동 갱신 예정 시각(epoch ms) */
  nextRefreshAt?: number | null;
  /** 갱신 중 측정 시각이 실제로 바뀐 시각(epoch ms) */
  lastChangedAt?: number | null;
  /** 지금 한 번 즉시 새로고침 */
  onRefreshNow?: () => void;
  slot: number;
  onSlot: (next: number | null) => void;
  states: SiteState[];
  latestStates: SiteState[];
  latestCounts: Record<"caution" | "warn" | "risk" | "exceed", number> | null;
  latestMs: number | null;
  /** 화면이 "지금"으로 쓰는 칸(마지막 칸이 일부만 찼으면 그 앞, 12-09) */
  latestSlot?: number;
  /** 마지막 칸이 일부만 찼을 때: 그 칸 시각·굴뚝 수·평소 굴뚝 수 */
  partialLatest?: { ms: number; count: number; full: number } | null;
  freshnessNowMs?: number;
  risingNotices: Notice[];
  forecasts: StackForecast[];
  forecastSummary: ForecastSummary | null;
  forecastStatus?: ForecastStatus;
  forecastAsOf?: string | null;
  /** AI 예측 계산 시각(generated_at). 지연 판단 기준 */
  forecastGeneratedAt?: string | null;
  imminentRiskIds: ReadonlySet<string>;
  forecastBySiteId: ReadonlyMap<string, StackForecast>;
  onOpenNoticesPage: () => void;
  onOpenChartSettings: () => void;
  agentOpen: boolean;
  onAgentOpenChange: (open: boolean) => void;
  agentContext?: AgentSiteContext | null;
  onAskAi?: (ctx: AgentSiteContext) => void;
  onTrendStackKeyChange?: (key: string | null) => void;
  /** 상세 팝업·추세 분석용 추가 물질 목록(비어 있으면 칩 줄을 그리지 않는다) */
  extraItems?: readonly ExtraItem[];
  activeExtra?: ExtraItem | null;
  onSelectExtra?: (item: ExtraItem | null) => void;
  extraSeries?: ExtraItemSeries | null;
  extraStatus?: ExtraSeriesStatus;
  onRetryExtra?: () => void;
}

/** AI 사전 예측 표시 색(12-08: 경고 주황과 헷갈리지 않게 파랑, 경고 목록 탭 점과 같은 색) */
const AI_FORECAST_BLUE = "#4C9AFF";

/** 기록 재생은 쌓인 기록 전체를 볼 수 있다 */
const REPLAY_PERIODS = [...HISTORY_PERIODS, "all"] as const;

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

export default function BentoDashboard({
  email,
  userName,
  onLogout,
  ready,
  chartDay,
  statusNote,
  loading = false,
  autoRefresh = false,
  refreshing = false,
  nextRefreshAt = null,
  lastChangedAt = null,
  onRefreshNow,
  slot,
  onSlot,
  states,
  latestStates,
  latestCounts,
  latestMs,
  latestSlot,
  partialLatest,
  freshnessNowMs,
  risingNotices,
  forecasts,
  forecastSummary,
  forecastStatus,
  forecastAsOf,
  forecastGeneratedAt,
  imminentRiskIds,
  forecastBySiteId,
  onOpenNoticesPage,
  onOpenChartSettings,
  agentOpen,
  onAgentOpenChange,
  agentContext = null,
  onAskAi,
  onTrendStackKeyChange,
  extraItems,
  activeExtra = null,
  onSelectExtra,
  extraSeries = null,
  extraStatus = "idle",
  onRetryExtra,
}: BentoDashboardProps) {
  const reduced = useReducedMotion();
  const { preference, setPreference, effectsEnabled, setEffectsEnabled } = useTheme();
  const { style: chartStyle } = useActiveStyle();
  const resolvedExtraColor = chartStyle.extraColor ?? "var(--extra-item)";
  const pollutantCssVars = useMemo(() => {
    const vars: Record<string, string> = {};
    if (chartStyle.noxColor) vars["--nox"] = chartStyle.noxColor;
    if (chartStyle.soxColor) vars["--sox"] = chartStyle.soxColor;
    if (chartStyle.extraColor) vars["--extra-item"] = chartStyle.extraColor;
    return Object.keys(vars).length > 0 ? (vars as React.CSSProperties) : undefined;
  }, [chartStyle.noxColor, chartStyle.soxColor, chartStyle.extraColor]);
  const skipMotion = Boolean(reduced) || !effectsEnabled;

  // 새 측정분이 실제로 도착했을 때만 3초간 우하단 토스트 표시(애니메이션 줄이기에서도 토스트는 유지)
  const [refreshToast, setRefreshToast] = useState<string | null>(null);
  const prevChangedAtRef = useRef<number | null>(lastChangedAt);
  const latestMsRef = useRef<number | null>(latestMs);
  latestMsRef.current = latestMs;

  useEffect(() => {
    if (lastChangedAt === null || lastChangedAt === prevChangedAtRef.current) return;
    prevChangedAtRef.current = lastChangedAt;
    const ms = latestMsRef.current;
    const clock = ms !== null ? formatSlot(ms).slice(-5) : null;
    setRefreshToast(clock ? `${clock} 측정분으로 갱신됨` : "새 측정분으로 갱신됨");
    const id = window.setTimeout(() => setRefreshToast(null), 3000);
    return () => window.clearTimeout(id);
  }, [lastChangedAt]);

  const replay = isReplayMode();
  const [exampleTarget, setExampleTarget] = useState<{ siteId: string; stackNo: string } | null>(null);
  const closeExample = useCallback(() => setExampleTarget(null), []);
  const [nav, setNav] = useState<BentoNavKey>("overview");
  const [forecastNowMs, setForecastNowMs] = useState<number>(appNow);
  useEffect(() => {
    const id = window.setInterval(() => setForecastNowMs(appNow()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const overviewForecastAsOf = forecastAsOf ?? forecasts[0]?.measured_at ?? null;
  const overviewForecastClock = formatForecastClock(overviewForecastAsOf);
  const overviewForecastStale =
    forecastStatus !== "preview" &&
    forecastAsOf !== undefined &&
    isForecastStale(forecastGeneratedAt, overviewForecastAsOf, forecastNowMs);

  const [heroSiteId, setHeroSiteId] = useState<string | null>(null);
  const [heroSlideIdx, setHeroSlideIdx] = useState<number>(0);
  const [heroSlideDir, setHeroSlideDir] = useState<1 | -1>(1);
  const [heroPaused, setHeroPaused] = useState<boolean>(false);
  const [favPage, setFavPage] = useState<number>(0);
  const [favDir, setFavDir] = useState<1 | -1>(1);
  const [trendSiteId, setTrendSiteId] = useState<string | null>(null);
  const [alertSearch, setAlertSearch] = useState("");
  const [alertLevelFilter, setAlertLevelFilter] = useState<LevelKey | "all">("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);
  const [mapMode, setMapMode] = useState<MapMode>(() => readMapMode());
  const [tickNow, setTickNow] = useState(appNow);
  const [detailOrigin, setDetailOrigin] = useState<{ dx: number; dy: number; seq: number }>({
    dx: 0,
    dy: 28,
    seq: 0,
  });
  // 굴뚝 상세 창 끌어 옮기기(데스크톱). 새로 열 때마다 가운데로
  const detailDrag = useDraggableDialog(detailOrigin.seq);
  // 창을 끌거나 크기를 바꾸다 바깥에서 손을 떼도 닫히지 않게: 바깥에서 누르기 시작했을 때만 닫는다
  const backdropDownRef = useRef(false);
  const [agentPrefill, setAgentPrefill] = useState<AgentPrefill | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const [showFirstVisit, setShowFirstVisit] = useState(() => !hasSeenTourPrompt());

  const profileRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const prefillSeqRef = useRef<number>(0);
  const tourReturnNavRef = useRef<BentoNavKey>("overview");
  const tourOpenedPanelRef = useRef<"agent" | "profile" | null>(null);

  const selectedSiteId = useSelection((s) => s.selectedSiteId);
  const selectedStackCode = useSelection((s) => s.selectedStackCode);
  const selectSite = useSelection((s) => s.selectSite);
  const clearSelection = useSelection((s) => s.clearSelection);
  const favorites = useSelection((s) => s.favorites);
  const toggleFavorite = useSelection((s) => s.toggleFavorite);
  const statusFilter = useSelection((s) => s.statusFilter);
  const toggleStatus = useSelection((s) => s.toggleStatus);
  const clearStatusFilter = useSelection((s) => s.clearStatusFilter);

  // 1분마다 동기화 시각 갱신
  useEffect(() => {
    if (freshnessNowMs !== undefined) return;
    const id = window.setInterval(() => setTickNow(appNow()), 60000);
    return () => window.clearInterval(id);
  }, [freshnessNowMs]);

  const startTour = () => {
    tourReturnNavRef.current = nav;
    tourOpenedPanelRef.current = null;
    markTourPromptSeen();
    setShowFirstVisit(false);
    setProfileOpen(false);
    setSearchOpen(false);
    clearSelection();
    onAgentOpenChange(false);
    setTourOpen(true);
  };

  const handleTourStepChange = useCallback(
    (step: TourStep | null) => {
      const target = step?.autoOpen ?? null;
      if (target === "agent") {
        if (tourOpenedPanelRef.current === "profile") setProfileOpen(false);
        // 데스크톱에서는 AI 에이전트 창을 직접 펼쳐 보여주고, 모바일(≤760px)은 하단 시트 충돌 방지를 위해 버튼만 강조
        if (typeof window === "undefined" || window.innerWidth > 760) {
          onAgentOpenChange(true);
          tourOpenedPanelRef.current = "agent";
        } else {
          tourOpenedPanelRef.current = null;
        }
        return;
      }
      if (target === "profile") {
        if (tourOpenedPanelRef.current === "agent") onAgentOpenChange(false);
        setProfileOpen(true);
        tourOpenedPanelRef.current = "profile";
        return;
      }
      if (tourOpenedPanelRef.current === "agent") {
        onAgentOpenChange(false);
      } else if (tourOpenedPanelRef.current === "profile") {
        setProfileOpen(false);
      }
      tourOpenedPanelRef.current = null;
    },
    [onAgentOpenChange],
  );

  const closeTour = () => {
    if (tourOpenedPanelRef.current === "agent") onAgentOpenChange(false);
    if (tourOpenedPanelRef.current === "profile") setProfileOpen(false);
    tourOpenedPanelRef.current = null;
    setTourOpen(false);
    setNav(tourReturnNavRef.current);
  };

  const dismissFirstVisit = () => {
    markTourPromptSeen();
    setShowFirstVisit(false);
  };

  // Ctrl+K 검색 및 Esc 닫기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (tourOpen) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (e.key === "Escape") {
        if (searchOpen) setSearchOpen(false);
        else if (profileOpen) setProfileOpen(false);
        else if (selectedSiteId && !agentOpen) clearSelection();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tourOpen, searchOpen, profileOpen, selectedSiteId, agentOpen, clearSelection]);

  useEffect(() => {
    if (searchOpen) {
      setSearchQuery("");
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [searchOpen]);

  // 프로필 바깥 클릭 닫기 (튜토리얼이 프로필 메뉴를 펼쳐 설명하는 동안은 유지)
  useEffect(() => {
    if (!profileOpen || tourOpen) return;
    const onDown = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [profileOpen, tourOpen]);

  // 지도 종류 설정 동기화
  const handleMapModeChange = (next: MapMode) => {
    setMapMode(next);
    writeMapMode(next);
    window.dispatchEvent(new CustomEvent("tms-map-mode-change", { detail: next }));
  };

  // 정렬된 경고/전체 사업장 목록
  const sortedAlerts = useMemo(() => {
    const order: Record<LevelKey, number> = { exceed: 4, risk: 3, warn: 2, caution: 1, ok: 0 };
    return [...states]
      .filter((st) => st.level && st.level !== "ok")
      .sort((a, b) => {
        const d = order[b.level!] - order[a.level!];
        if (d !== 0) return d;
        return (b.ratio ?? 0) - (a.ratio ?? 0);
      });
  }, [states]);

  const top5Alerts = useMemo(() => sortedAlerts.slice(0, 5), [sortedAlerts]);

  // 5초 자동 순환 우선 확인 캐러셀 목록 (경고 상위 5곳, 없으면 전체 상위 5곳)
  const heroCarouselStates = useMemo(
    () => (top5Alerts.length > 0 ? top5Alerts : states.slice(0, 5)),
    [top5Alerts, states],
  );
  const safeHeroSlideIdx = heroCarouselStates.length > 0 ? heroSlideIdx % heroCarouselStates.length : 0;

  // 대표 선택 굴뚝 (관제 첫 화면 초록 강조 카드 및 추세 기본값용)
  const heroState = useMemo(() => {
    if (!ready) return null;
    if (heroSiteId) {
      const found = states.find((s) => s.site.id === heroSiteId);
      if (found) return found;
    }
    return sortedAlerts[0] ?? states[0] ?? null;
  }, [ready, heroSiteId, states, sortedAlerts]);

  const activeHeroState = heroCarouselStates[safeHeroSlideIdx] ?? heroState;

  // 5초마다 다음 우선 확인 굴뚝으로 자동 전환 (마우스 올림·상세 열림·타 탭에서는 일시정지)
  useEffect(() => {
    if (nav !== "overview" || selectedSiteId || heroPaused || heroCarouselStates.length <= 1) return;
    const id = window.setInterval(() => {
      setHeroSlideDir(1);
      setHeroSlideIdx((prev) => nextCarouselIndex(prev, heroCarouselStates.length, 1));
    }, CAROUSEL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [nav, selectedSiteId, heroPaused, heroCarouselStates.length]);

  const stepHeroCarousel = (step: 1 | -1) => {
    if (heroCarouselStates.length <= 1) return;
    setHeroSlideDir(step);
    setHeroSlideIdx((prev) => nextCarouselIndex(prev, heroCarouselStates.length, step));
  };

  const jumpHeroCarousel = (targetIdx: number) => {
    if (targetIdx === safeHeroSlideIdx || targetIdx < 0 || targetIdx >= heroCarouselStates.length) return;
    setHeroSlideDir(targetIdx > safeHeroSlideIdx ? 1 : -1);
    setHeroSlideIdx(targetIdx);
  };

  // 추세 분석 페이지 좌측 사업장 선택 목록 (경고 우선 + 정상 보충 최대 24곳)
  // 12-08: 24곳으로 자르던 것을 전체 사업장 가나다 순 + 검색으로
  const [trendSearch, setTrendSearch] = useState("");
  const trendSiteList = useMemo(() => buildTrendSiteList(states, trendSearch), [states, trendSearch]);
  const trendPickerRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  // 추세 분석 페이지 선택 사업장
  const trendState = useMemo(() => {
    if (!ready) return null;
    if (trendSiteId) {
      const found = states.find((s) => s.site.id === trendSiteId);
      if (found) return found;
    }
    // 처음에는 가장 급한 곳(가나다 첫 사업장이 아니라)
    return heroState ?? sortedAlerts[0] ?? trendSiteList[0] ?? states[0] ?? null;
  }, [ready, trendSiteId, states, trendSiteList, heroState, sortedAlerts]);

  const [trendStackCode, setTrendStackCode] = useState<string>("");
  // 상세 팝업의 '추세 분석에서 더 보기'로 들어오면 보던 굴뚝을 그대로 연다(사업장 기본 굴뚝으로 바꾸지 않게)
  const pendingTrendStackRef = useRef<string | null>(null);
  useEffect(() => {
    if (!trendState) return;
    const pending = pendingTrendStackRef.current;
    pendingTrendStackRef.current = null;
    const def = trendState.worstStack ?? trendState.site.stacks[0]?.code ?? "1";
    setTrendStackCode(pending && trendState.site.stacks.some((st) => st.code === pending) ? pending : def);
  }, [trendState?.site.id]);
  // 사업장을 바꾼 첫 그림에서는 위 효과가 돌기 전이라 직전 굴뚝 번호가 남아 있다(새 사업장:옛 번호로 404, 12-08).
  // 그 사업장에 없는 번호면 그 사업장 기본 굴뚝을 쓴다.
  const trendStackEff =
    trendState && trendState.site.stacks.some((st) => st.code === trendStackCode)
      ? trendStackCode
      : (trendState?.worstStack ?? trendState?.site.stacks[0]?.code ?? "1");

  // 사업장을 바꾸면 오른쪽 본문을 맨 위(그래프)로 올린다(12-08: 표 끝까지 내린 채 바꾸면 새 그래프가 안 보였다)
  const trendsMainRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = trendsMainRef.current;
    if (nav !== "trends" || !el) return;
    if (el.scrollTop > 0) el.scrollTo?.({ top: 0, behavior: reduced ? "auto" : "smooth" });
    // 좁은 화면(한 줄로 쌓임)에서는 페이지가 스크롤되므로 본문 머리가 위로 지나갔으면 다시 보이게
    if (el.getBoundingClientRect().top < 0) el.scrollIntoView?.({ block: "start", behavior: reduced ? "auto" : "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trendState?.site.id]);

  // 추세 분석에 들어오면 고른 사업장이 목록에서 보이게(전체 목록이라 길다)
  useEffect(() => {
    if (nav !== "trends" || !trendState) return;
    const id = window.setTimeout(() => {
      trendPickerRefs.current.get(trendState.site.id)?.scrollIntoView?.({ block: "nearest" });
    }, 60);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav]);

  // 추세 분석 페이지에서 방향키(↑↓ / Home / End)로 사업장 이동
  useEffect(() => {
    if (nav !== "trends" || trendSiteList.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (selectedSiteId || searchOpen || profileOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
      const curIdx = trendState
        ? trendSiteList.findIndex((st) => st.site.id === trendState.site.id)
        : 0;
      const nextIdx = stepIndexByKey(curIdx < 0 ? 0 : curIdx, trendSiteList.length, e.key);
      if (nextIdx === null || nextIdx === curIdx) return;
      e.preventDefault();
      const nextSite = trendSiteList[nextIdx];
      if (!nextSite) return;
      setTrendSiteId(nextSite.site.id);
      const btn = trendPickerRefs.current.get(nextSite.site.id);
      btn?.scrollIntoView({ block: "nearest", inline: "center", behavior: reduced ? "auto" : "smooth" });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [nav, trendSiteList, trendState, selectedSiteId, searchOpen, profileOpen, reduced]);

  // 상세 오버레이 대상 사업장
  const selectedSite = useMemo(
    () => (ready && selectedSiteId ? ready.sites.find((s) => s.id === selectedSiteId) ?? null : null),
    [ready, selectedSiteId],
  );
  const selectedState = useMemo(
    () => (selectedSiteId ? states.find((s) => s.site.id === selectedSiteId) ?? null : null),
    [states, selectedSiteId],
  );
  const activeDetailStackCode =
    selectedStackCode ?? selectedState?.worstStack ?? selectedSite?.stacks[0]?.code ?? "1";

  const openSiteDetail = (
    siteId: string,
    stackCode?: string | null,
    sourceEl?: HTMLElement | null,
  ) => {
    let nextDx = 0;
    let nextDy = 28;
    if (sourceEl && typeof window !== "undefined") {
      const rect = sourceEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const rawDx = rect.left + rect.width / 2 - window.innerWidth / 2;
        const rawDy = rect.top + rect.height / 2 - window.innerHeight / 2;
        nextDx = Math.max(-360, Math.min(360, rawDx));
        nextDy = Math.max(-240, Math.min(240, rawDy));
      }
    }
    setDetailOrigin((prev) => ({ dx: nextDx, dy: nextDy, seq: prev.seq + 1 }));
    setHeroSiteId(siteId);
    selectSite(siteId, stackCode ?? undefined);
  };

  // 현재 시각 기준 · 위험 변화 · 즐겨찾기 전체 + 4개 페이지네이션 · AI 브리핑
  const nowMs = freshnessNowMs ?? tickNow;

  const riskDelta = useMemo(
    // 큰 숫자도 아래 네 칸처럼 최신 칸 기준(지도 시간 슬라이더와 무관, 2026-12-08)
    () => (ready && ready.day.times.length > 0 ? computeRiskExceedDelta(ready.sites, ready.day, latestSlot ?? ready.day.times.length - 1) : null),
    [ready, latestSlot],
  );

  const allFavoriteEntries = useMemo(
    () => (ready ? buildFavoriteStackEntries(states, ready.day, slot, favorites, forecastBySiteId, 100) : []),
    [ready, states, slot, favorites, forecastBySiteId],
  );

  const favPagination = useMemo(
    () => paginateItems(allFavoriteEntries, favPage, 4),
    [allFavoriteEntries, favPage],
  );

  useEffect(() => {
    if (favPagination.page !== favPage) setFavPage(favPagination.page);
  }, [favPagination.page, favPage]);

  const stepFavPage = (step: 1 | -1) => {
    if (favPagination.totalPages <= 1) return;
    setFavDir(step);
    setFavPage((prev) => nextCarouselIndex(prev, favPagination.totalPages, step));
  };

  // 브리핑은 '지금'을 묻는 질문이라 지도 시간 슬라이더가 아니라 최신 칸 상태로 만든다
  const headerAiBtnRef = useRef<HTMLButtonElement>(null);
  const briefing = useMemo(
    () =>
      replay
        ? toReplayBriefing(buildBriefingData(latestStates, [], risingNotices), latestStates)
        : buildBriefingData(latestStates, forecasts, risingNotices),
    [replay, latestStates, forecasts, risingNotices],
  );

  const briefingPoolsRef = useRef(briefing.questionPools);
  briefingPoolsRef.current = briefing.questionPools;
  const [briefingPaused, setBriefingPaused] = useState(false);
  const [briefingTick, setBriefingTick] = useState(0);
  const [briefingCitations, setBriefingCitations] = useState<BriefingCitation[]>(() =>
    pickRandomBriefingCitations(briefing.questionPools),
  );

  // 데이터 갱신 시 현재 표시 중인 예시 질문의 최신 사업장명 등을 동기화
  useEffect(() => {
    setBriefingCitations((prev) => {
      const used = new Set<string>();
      return prev.map((item) => {
        const pool = briefing.questionPools[item.short];
        const next = pool.find((p) => p.id === item.id) ?? pool.find((p) => !used.has(p.id)) ?? item;
        used.add(next.id);
        return next;
      });
    });
  }, [briefing.questionPools]);

  // 5초마다(우선 확인 5개 굴뚝 캐러셀과 동일 주기) 상황·예측·법령 예시 질문 랜덤 순환
  useEffect(() => {
    if (!ready || nav !== "overview" || selectedSiteId || agentOpen || briefingPaused) return;
    const id = window.setInterval(() => {
      setBriefingCitations((prev) =>
        pickRandomBriefingCitations(
          briefingPoolsRef.current,
          prev.map((c) => c.id),
        ),
      );
      setBriefingTick((t) => t + 1);
    }, CAROUSEL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [ready, nav, selectedSiteId, agentOpen, briefingPaused]);

  const openAgentWithQuestion = (question: string, briefing?: BriefingCitation["briefing"]) => {
    prefillSeqRef.current += 1;
    setAgentPrefill({
      text: question,
      seq: prefillSeqRef.current,
      briefing,
    });
    onAgentOpenChange(true);
  };

  // 지금 90% 미만 굴뚝 단위 60분 안 진입 가능성 등급 집계 (같은 굴뚝 NOx·SOx 중 높은 등급 1개만)
  const gradeCounts = useMemo(() => summarizeRiskGradesByStack(forecasts), [forecasts]);

  // 경고 목록 탭별 건수 집계 (검색어가 있으면 검색 결과 기준, 60분 진입 예상은 실측 정상 굴뚝도 포함)
  const alertTabCounts = useMemo(() => {
    const q = alertSearch.trim().toLowerCase();
    const matchesSearch = (st: SiteState) =>
      !q ||
      st.site.name.toLowerCase().includes(q) ||
      st.site.sido.toLowerCase().includes(q) ||
      st.site.sigungu.toLowerCase().includes(q) ||
      st.site.address.toLowerCase().includes(q) ||
      st.site.id.toLowerCase().includes(q);
    const base = (q ? states : sortedAlerts).filter(matchesSearch);
    const counts = { all: base.length, exceed: 0, risk: 0, warn: 0, caution: 0 };
    for (const st of base) {
      if (st.level === "exceed") counts.exceed++;
      else if (st.level === "risk") counts.risk++;
      else if (st.level === "warn") counts.warn++;
      else if (st.level === "caution") counts.caution++;
    }
    return counts;
  }, [states, sortedAlerts, alertSearch]);

  // 경고 목록 페이지 필터링
  const filteredAlertPageRows = useMemo(() => {
    const q = alertSearch.trim().toLowerCase();
    // 경고 메뉴는 측정 단계만(12-08). AI 사전 예측은 따로 메뉴가 있다.
    const base = q ? states : sortedAlerts;
    return base.filter((st) => {
      if (alertLevelFilter !== "all" && st.level !== alertLevelFilter) {
        return false;
      }
      if (!q) return true;
      return (
        st.site.name.toLowerCase().includes(q) ||
        st.site.sido.toLowerCase().includes(q) ||
        st.site.sigungu.toLowerCase().includes(q) ||
        st.site.address.toLowerCase().includes(q) ||
        st.site.id.toLowerCase().includes(q)
      );
    });
  }, [states, sortedAlerts, alertSearch, alertLevelFilter]);

  // 빠른 검색 결과
  const quickSearch = useMemo(
    () => buildQuickSearch(latestStates, sortedAlerts, searchQuery),
    [latestStates, sortedAlerts, searchQuery],
  );
  const quickSearchRows = quickSearch.rows;

  const displayName = userDisplayName(userName, email);
  const initial = userInitial(displayName);
  const hasUnreadAlert = risingNotices.length > 0 || (latestCounts?.exceed ?? 0) > 0;

  const cardMotion = (idx: number) => ({
    initial: reduced ? false : { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: reduced ? 0 : 0.25, delay: reduced ? 0 : idx * 0.04, ease: [0.16, 1, 0.3, 1] as const },
  });

  const detailForecastPair = useMemo(
    () => (selectedSite ? findStackForecastPair(forecasts, selectedSite.id, activeDetailStackCode) : { nox: null, sox: null }),
    [forecasts, selectedSite, activeDetailStackCode],
  );

  const heroForecastPair = useMemo(
    () =>
      activeHeroState
        ? findStackForecastPair(
            forecasts,
            activeHeroState.site.id,
            activeHeroState.worstStack ?? activeHeroState.site.stacks[0]?.code ?? null,
          )
        : { nox: null, sox: null },
    [forecasts, activeHeroState],
  );

  const trendForecastPair = useMemo(
    () => (trendState ? findStackForecastPair(forecasts, trendState.site.id, trendStackEff) : { nox: null, sox: null }),
    [forecasts, trendState, trendStackEff],
  );

  // 추세 분석 탭에서 보는 굴뚝도 운영 환경에서는 전체 이력(/api/series?stack=...)을 요청할 수 있게 알린다
  const activeTrendStackCode = trendState ? trendStackEff : null;
  useEffect(() => {
    if (!onTrendStackKeyChange) return;
    if (nav === "trends" && trendState && activeTrendStackCode) {
      const key = trendState.site.stacks.find((s) => s.code === activeTrendStackCode)?.key ?? `${trendState.site.id}:${activeTrendStackCode}`;
      onTrendStackKeyChange(key);
    } else {
      onTrendStackKeyChange(null);
    }
  }, [nav, trendState, activeTrendStackCode, onTrendStackKeyChange]);

  // 전체 이력이 합쳐진 chartDay가 있을 때 현재 선택 시각(slot)에 해당하는 인덱스로 맞춘다
  const activeChartDay = chartDay ?? ready?.day ?? null;
  const activeChartSlot = useMemo(() => {
    if (!ready || !activeChartDay || activeChartDay === ready.day) return slot;
    const targetMs = ready.day.times[slot];
    if (targetMs === undefined) return activeChartDay.times.length - 1;
    const idx = activeChartDay.times.findIndex((t) => t >= targetMs);
    return idx >= 0 ? idx : activeChartDay.times.length - 1;
  }, [ready, activeChartDay, slot]);

  // 상세 오버레이용 서랍 카드 1장: 늘 같은 자리에, 굴뚝 상태에 따라 제목만 바뀐다(90% 이상 '언제부터 올랐나', 끊김 '언제부터 끊겼나', 그 밖 '최근 어떻게 변했나').
  // 물질은 그 굴뚝에서 기준 대비가 높은 쪽(SOx만 높은 굴뚝에 NOx 추이를 묻지 않게, 2026-12-08)
  const activeDetailStackKey = useMemo(() => {
    if (!selectedSite) return null;
    return selectedSite.stacks.find((s) => s.code === activeDetailStackCode)?.key ?? `${selectedSite.id}:${activeDetailStackCode}`;
  }, [selectedSite, activeDetailStackCode]);
  const detailDrawer = useMemo(() => {
    if (!ready || !activeDetailStackKey) return null;
    const card = drawerCardFor(ready.day, activeDetailStackKey);
    if (!card) return null;
    const tone = card.state === "high" ? ((latestRatio(ready.day, activeDetailStackKey) ?? 0) >= 100 ? "exceed" : "risk") : undefined;
    return { ...card, tone };
  }, [ready, activeDetailStackKey]);
  const detailDrawerCard = detailDrawer?.def ?? null;
  const detailDrawerTone = detailDrawer?.tone;
  const [detailCardError, setDetailCardError] = useState<string | null>(null);
  useEffect(() => {
    setDetailCardError(null);
  }, [selectedSite?.id, activeDetailStackCode]);

  const askForSelectedSite = () => {
    if (!selectedSite) return;
    if (onAskAi) {
      const lvLabel = selectedState?.level ? labelOf(selectedState.level) : "측정 없음";
      onAskAi({
        siteId: selectedSite.id,
        siteName: selectedSite.name,
        stackCode: activeDetailStackCode,
        summary: `${selectedSite.name} (${shortRegion(selectedSite)}) · 굴뚝 ${activeDetailStackCode} · ${lvLabel}`,
        askNonce: Date.now(),
      });
      return;
    }
    prefillSeqRef.current += 1;
    setAgentPrefill({
      text: `${selectedSite.name} ${activeDetailStackCode}번 굴뚝 `, // 입력칸 미리 쓰기는 '사업장 N번 굴뚝'(12-07)
      seq: prefillSeqRef.current,
    });
    onAgentOpenChange(true);
  };

  const runDetailDrawerCard = () => {
    if (!selectedSite || !detailDrawerCard) return;
    const picked = { siteId: selectedSite.id, stackCode: activeDetailStackCode ? String(activeDetailStackCode) : null };
    const made = planFromPreset(detailDrawerCard, picked);
    if ("error" in made) {
      setDetailCardError(made.error);
      return;
    }
    setDetailCardError(null);
    askForSelectedSite();
    postPlan(
      `${made.summary} — ${selectedSite.name}${picked.stackCode ? ` 굴뚝 ${picked.stackCode}` : ""}`,
      made.plan,
      "drawer",
    );
  };

  return (
    <LayoutGroup>
      <div className={styles.app} style={pollutantCssVars}>
        <a className={styles.skip} href="#main">
          본문으로 건너뛰기
        </a>

        {/* ── [2] 상단 알약 내비게이션 바 ── */}
        <header className={styles.topBar}>
          <button
            type="button"
            className={styles.logoPill}
            onClick={() => setNav("overview")}
            aria-label="관제 홈으로 이동"
          >
            <span className={styles.logoMark} aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 20h16" />
                <path d="M7 20V9h4v11" />
                <path d="M13 20v-7h4v7" />
                <path d="M9 6c0-1.5 1.2-2.2 2.2-2.2S13.5 3 14.5 2" />
              </svg>
            </span>
            <span className={styles.logoWord}>아리랑</span>
          </button>

          <nav className={styles.navPillGroup} data-tour="main-nav" aria-label="주 메뉴">
            {NAV_ITEMS.map((item) => {
              const active = nav === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={styles.navBtn}
                  data-tour={`nav-${item.key}`}
                  aria-current={active ? "page" : undefined}
                  aria-label={item.label}
                  onClick={() => setNav(item.key)}
                >
                  {active && (
                    <motion.span
                      layoutId="bento-nav-pill"
                      className={styles.navActivePill}
                      transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 32 }}
                    />
                  )}
                  <span className={styles.navBtnLabel}>
                    <span className={styles.navIconWrap}>
                      <NavIcon kind={item.key} />
                      {item.key === "alerts" && sortedAlerts.length > 0 && (
                        <span className={styles.navMobileBadge}>{sortedAlerts.length}</span>
                      )}
                    </span>
                    <span className={styles.navLabelDesktop}>{item.label}</span>
                    <span className={styles.navLabelMobile}>{item.mobileLabel}</span>
                    {item.key === "alerts" && sortedAlerts.length > 0 && (
                      <span className={styles.navCountBadge}>{sortedAlerts.length}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className={styles.topActions}>
            {/* 에이전트 여는 버튼: 데스크톱·모바일 모두 상단 바에 둔다(떠 있는 버튼과 그 자리 여백을 없앰, 2026-12-08) */}
            <button
              ref={headerAiBtnRef}
              type="button"
              className={styles.aiAskBtn}
              data-tour="mobile-agent-btn"
              aria-label="AI에게 묻기"
              aria-controls="agent-window"
              aria-expanded={agentOpen}
              onClick={() => onAgentOpenChange(true)}
            >
              <img src="/mascot.png" alt="" width={22} height={23} className={styles.aiAskIcon} />
              <span className={styles.aiAskLabelLong}>AI에게 묻기</span>
              <span className={styles.aiAskLabelShort}>AI</span>
            </button>

            {/* 12-08: 동그라미 대신 검색창 모양(직사각형) + 단축키 안내. 좁은 화면은 아이콘만 */}
            <button
              type="button"
              className={styles.searchPill}
              data-tour="top-search"
              aria-label="전국 사업장 검색 (Ctrl+K)"
              title="전국 사업장 검색 (Ctrl+K)"
              aria-keyshortcuts="Control+K Meta+K"
              onClick={() => setSearchOpen(true)}
            >
              <SearchIcon />
              <span className={styles.searchPillText}>사업장 검색</span>
              <kbd className={styles.searchPillKbd}>{IS_MAC ? "⌘ K" : "Ctrl K"}</kbd>
            </button>

            <button
              type="button"
              className={styles.circleBtn}
              aria-label="상승 추세 알림 보기"
              title="상승 추세 알림 보기"
              onClick={onOpenNoticesPage}
            >
              <AlertIcon />
              {hasUnreadAlert && <span className={styles.notifDot} aria-hidden="true" />}
            </button>

            <div className={styles.profileMenuWrap} ref={profileRef}>
              <motion.button
                type="button"
                className={styles.profilePill}
                data-tour="profile-menu"
                data-open={profileOpen ? "true" : undefined}
                aria-label={`사용자 메뉴 (${displayName}님)`}
                aria-expanded={profileOpen}
                whileHover={reduced ? undefined : { y: -1 }}
                whileTap={reduced ? undefined : { scale: 0.95 }}
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 28 }}
                onClick={() => setProfileOpen((v) => !v)}
              >
                <motion.span
                  className={styles.avatarCircle}
                  aria-hidden="true"
                  animate={reduced ? undefined : { scale: profileOpen ? 1.06 : 1 }}
                  transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 22 }}
                >
                  {initial}
                </motion.span>
                <motion.svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                  animate={reduced ? undefined : { rotate: profileOpen ? 180 : 0 }}
                  transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 24 }}
                >
                  <path d="m6 9 6 6 6-6" />
                </motion.svg>
              </motion.button>

              <AnimatePresence>
                {profileOpen && (
                  <motion.div
                    key="profile-dropdown"
                    className={styles.profileDropdown}
                    data-tour="profile-dropdown"
                    role="menu"
                    aria-label="프로필 및 설정"
                    style={{ transformOrigin: "top right" }}
                    initial={reduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.94 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { type: "spring", stiffness: 440, damping: 30, mass: 0.8 }
                    }
                  >
                    <div className={styles.profileUserHead}>
                      <span className={styles.avatarCircle} aria-hidden="true">
                        {initial}
                      </span>
                      <div className={styles.profileUserInfo}>
                        <div className={styles.profileUserName}>{displayName}님</div>
                        {email && <div className={styles.profileUserEmail}>{email}</div>}
                      </div>
                    </div>

                    <div className={styles.profileDivider} />

                    <div className={styles.profileSectionTitle}>설정</div>

                    <div className={styles.profileSettingBlock}>
                      <div className={styles.profileSettingLabel}>테마 모드</div>
                      <div className={styles.profileThemeGrid} role="group" aria-label="테마 선택">
                        {(
                          [
                            { key: "dark", label: "다크" },
                            { key: "light", label: "라이트" },
                            { key: "system", label: "시스템" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            className={styles.profileSegBtn}
                            aria-pressed={preference === opt.key}
                            onClick={() => setPreference(opt.key)}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className={styles.profileSettingRow}>
                      <span className={styles.profileSettingLabel}>화면 애니메이션</span>
                      <button
                        type="button"
                        className={styles.profileToggleBtn}
                        aria-pressed={effectsEnabled}
                        onClick={() => setEffectsEnabled(!effectsEnabled)}
                      >
                        {effectsEnabled ? "켜짐" : "꺼짐"}
                      </button>
                    </div>

                    <button
                      type="button"
                      className={styles.profileActionBtn}
                      onClick={() => {
                        setProfileOpen(false);
                        onOpenChartSettings();
                      }}
                    >
                      <span>세부 그래프 스타일 설정</span>
                      <span aria-hidden="true">→</span>
                    </button>

                    <button
                      type="button"
                      className={styles.profileActionBtn}
                      onClick={startTour}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="12" cy="12" r="10" />
                          <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
                        </svg>
                        <span>튜토리얼 보기</span>
                      </span>
                      <span aria-hidden="true">→</span>
                    </button>

                    {!replay && (
                      <>
                        <div className={styles.profileDivider} />
                        <button
                          type="button"
                          className={styles.profileLogoutBtn}
                          onClick={() => {
                            setProfileOpen(false);
                            onLogout();
                          }}
                        >
                          로그아웃
                        </button>
                      </>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {autoRefresh && refreshing && !skipMotion && (
            <div
              className={styles.refreshBarTrack}
              aria-hidden="true"
              data-testid="refresh-progress-bar"
            >
              <div className={styles.refreshBarRunner} />
            </div>
          )}
        </header>

        {/* ── 메인 페이지 영역 ── */}
        {replay && <ReplayStrip measuredMs={latestMs} />}
        <main id="main" className={styles.pageHost}>
          {!ready && loading ? (
            nav === "overview" ? <OverviewSkeleton /> : <PageSkeleton />
          ) : !ready ? (
            <div className={styles.bentoCard} style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
              <p style={{ color: "var(--text-2)", margin: 0 }}>{statusNote ?? "데이터를 불러오는 중…"}</p>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={nav}
                className={styles.pageMotion}
                initial={reduced ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduced ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: reduced ? 0 : 0.25, ease: [0.16, 1, 0.3, 1] }}
              >
                {/* ═══════ 1. 관제 (첫 화면) ═══════ */}
                {nav === "overview" && (
                  <div className={styles.overviewGrid}>
                    {/* Row 1: Hero Bento (KPI + 측정 기준 시각 + 초록 강조 선택 굴뚝 추세) */}
                    <motion.section className={styles.heroCard} {...cardMotion(0)} aria-label="관제 요약 및 선택 굴뚝 추세">
                      <div className={styles.heroTopBar}>
                        <div className={styles.heroTopLeft}>
                          <h1 className={styles.heroTitle}>전국 굴뚝 관제 현황</h1>
                        </div>
                        <div className={styles.heroBasisSlot}>
                          <DataBasisTimestamp
                            measuredMs={ready.day.times[slot] ?? null}
                            nowMs={freshnessNowMs}
                            hideHeading
                            prominent
                            nextRefreshAt={autoRefresh ? nextRefreshAt : null}
                            refreshing={refreshing}
                            lastChangedAt={lastChangedAt}
                            onRefreshNow={onRefreshNow}
                          />
                          {partialLatest && (
                            <span
                              className={styles.partialSlotNote}
                              role="note"
                              title="공단 공개 자료가 일부 굴뚝만 올라왔습니다. 충분히 들어온 마지막 시각을 기준으로 셉니다."
                            >
                              {formatSlot(partialLatest.ms).slice(-5)}은 {partialLatest.count.toLocaleString()}/{partialLatest.full.toLocaleString()}곳만 값 있음
                            </span>
                          )}
                        </div>
                        <div className={styles.heroTopActions}>
                          <button
                            type="button"
                            className={styles.roundIconBtn}
                            title="추세 분석 전체 보기"
                            aria-label="추세 분석 페이지로 이동"
                            onClick={() => setNav("trends")}
                          >
                            ↗
                          </button>
                        </div>
                      </div>

                      <div className={styles.heroSplit}>
                        {/* 좌측: 위험·초과 큰 숫자 + 4단계 안쪽 칸 */}
                        <div className={styles.heroKpiCol}>
                          <div className={styles.totalBlock}>
                            <span className={styles.totalLabel} title="사업장마다 가장 높은 굴뚝의 최신 측정값 기준">
                              {replay ? "재생 시각의 위험·초과 사업장" : "지금 위험·초과 사업장"}
                            </span>
                            <div className={styles.totalNumberRow}>
                              <span className={styles.bigHeroNum}>
                                <AnimatedNumber value={riskDelta?.current ?? 0} fromZero delay={0.08} duration={0.9} />
                                <span className={styles.bigHeroUnit}>곳</span>
                              </span>
                              {riskDelta && (
                                <span className={styles.deltaPill} data-dir={riskDelta.direction}>
                                  {riskDelta.direction === "up" ? "↗" : riskDelta.direction === "down" ? "↙" : "•"}{" "}
                                  {riskDelta.badgeText}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className={styles.stageGrid4} role="region" aria-label="단계별 사업장 수">
                            {ALERT_LEVELS.map((lv, idx) => {
                              const nextMin = ALERT_LEVELS[idx + 1]?.min;
                              const range = nextMin !== undefined ? `${lv.min}~${nextMin - 1}%` : `${lv.min}% 이상`;
                              const rangeDetail =
                                nextMin !== undefined ? `${lv.min}% 이상 ${nextMin}% 미만` : `${lv.min}% 이상`;
                              const count = latestCounts ? latestCounts[lv.key as keyof typeof latestCounts] : 0;
                              const active = statusFilter.includes(lv.key);
                              return (
                                <button
                                  key={lv.key}
                                  type="button"
                                  className={styles.stageTile}
                                  data-level={lv.key}
                                  aria-pressed={active}
                                  onClick={() => toggleStatus(lv.key)}
                                  title={`지금 가장 높은 굴뚝이 기준의 ${rangeDetail}인 사업장 수 · 누르면 지도·목록을 이 단계로 거름`}
                                >
                                  <div className={styles.stageTileHead}>
                                    <span className={styles.stageStripe} style={{ background: LEVEL_COLORS[lv.key] }} />
                                    <span className={styles.stageTileLabel}>{lv.label}</span>
                                    <span className={styles.stageTileMin}>{range}</span>
                                  </div>
                                  <div className={styles.stageTileNum} data-role="count">
                                    <AnimatedNumber value={count} fromZero delay={0.14 + idx * 0.08} duration={0.85} />
                                    <span className={styles.stageTileUnit}>곳</span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                          <p className={styles.stageGridNote}>
                            최신 측정분 기준 · 사업장마다 가장 높은 굴뚝 하나로 셉니다 · 누르면 그 단계만 거릅니다
                          </p>
                        </div>

                        {/* 우측: 5초마다 자동 순환하는 우선 확인 굴뚝 추세 카드 캐러셀 */}
                        {activeHeroState && (
                          <div
                            className={styles.heroCarouselWrap}
                            onMouseEnter={() => setHeroPaused(true)}
                            onMouseLeave={() => setHeroPaused(false)}
                            aria-label="우선 확인 굴뚝 5초 자동 순환 추세"
                          >
                            <div className={styles.heroCarouselBar}>
                              <div className={styles.heroCarouselMeta}>
                                <span className={styles.heroCarouselRank}>
                                  <span
                                    className={styles.heroCarouselRankDot}
                                    style={{
                                      background: LEVEL_COLORS[activeHeroState.level ?? "ok"],
                                    }}
                                    aria-hidden="true"
                                  />
                                  <span>
                                    #{safeHeroSlideIdx + 1} {labelOf(activeHeroState.level ?? "ok")}
                                  </span>
                                  <span style={{ opacity: 0.72 }}>
                                    · {safeHeroSlideIdx + 1} / {heroCarouselStates.length}
                                  </span>
                                </span>
                                <span className={styles.heroCarouselHint}>
                                  {heroPaused ? "일시정지" : "5초 자동 순환"}
                                </span>
                              </div>

                              {heroCarouselStates.length > 1 && (
                                <div className={styles.heroCarouselControls}>
                                  <div className={styles.heroCarouselDots} role="tablist" aria-label="순환 카드 선택">
                                    {heroCarouselStates.map((st, idx) => {
                                      const isCurrent = idx === safeHeroSlideIdx;
                                      return (
                                        <button
                                          key={st.site.id}
                                          type="button"
                                          className={styles.heroCarouselDot}
                                          aria-current={isCurrent ? "true" : undefined}
                                          aria-label={`${idx + 1}번 ${st.site.name} 보기`}
                                          onClick={() => jumpHeroCarousel(idx)}
                                        >
                                          <span className={styles.heroCarouselDotTrack}>
                                            {isCurrent && (
                                              <motion.span
                                                key={`dot-${st.site.id}-${heroPaused ? "p" : "r"}`}
                                                className={styles.heroCarouselDotFill}
                                                initial={reduced || heroPaused ? { scaleX: 1 } : { scaleX: 0 }}
                                                animate={{ scaleX: 1 }}
                                                transition={
                                                  reduced || heroPaused
                                                    ? { duration: 0 }
                                                    : { duration: 5, ease: "linear" }
                                                }
                                              />
                                            )}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <div className={styles.heroCarouselNav}>
                                    <button
                                      type="button"
                                      className={styles.heroCarouselNavBtn}
                                      aria-label="이전 우선 확인 굴뚝"
                                      onClick={() => stepHeroCarousel(-1)}
                                    >
                                      ‹
                                    </button>
                                    <button
                                      type="button"
                                      className={styles.heroCarouselNavBtn}
                                      aria-label="다음 우선 확인 굴뚝"
                                      onClick={() => stepHeroCarousel(1)}
                                    >
                                      ›
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>

                            <motion.div
                              key={activeHeroState.site.id}
                              className={styles.heroCarouselSlide}
                              initial={reduced ? false : { opacity: 0.25, x: heroSlideDir * 24 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ duration: reduced ? 0 : 0.32, ease: [0.22, 1, 0.36, 1] }}
                            >
                              <PollutantTrendChart
                                site={activeHeroState.site}
                                stackCode={activeHeroState.worstStack ?? activeHeroState.site.stacks[0]?.code ?? "1"}
                                day={ready.day}
                                slot={slot}
                                forecastPair={heroForecastPair}
                                variant="emerald"
                                defaultPeriod="12h"
                                defaultPollutant="both"
                                height={156}
                                onOpenDetail={() =>
                                  openSiteDetail(activeHeroState.site.id, activeHeroState.worstStack)
                                }
                              />
                            </motion.div>
                          </div>
                        )}
                      </div>
                    </motion.section>

                    {/* Row 2: 즐겨찾기한 굴뚝 가로 줄 (4개 페이지네이션 + 모바일 전체 가로 스와이프) */}
                    <motion.section className={styles.watchlistBar} data-tour="overview-site-select" {...cardMotion(1)} aria-label="즐겨찾기한 굴뚝">
                      <div className={styles.watchHeadMobileRow}>
                        <span className={styles.watchHeading}>
                          <span className={styles.watchStarGold} aria-hidden="true">
                            <StarIcon filled />
                          </span>
                          <span>즐겨찾기한 굴뚝</span>
                          {allFavoriteEntries.length > 0 && (
                            <span className={styles.watchCountBadge}>{allFavoriteEntries.length}곳</span>
                          )}
                        </span>
                        <button
                          type="button"
                          className={styles.watchMobileLink}
                          onClick={() => setNav("alerts")}
                        >
                          전체 보기 ›
                        </button>
                      </div>

                      {allFavoriteEntries.length > 0 ? (
                        <>
                          {/* 데스크톱·태블릿: 4개씩 페이지 슬라이드 전환 */}
                          <div className={`${styles.watchItemsWrap} ${styles.watchItemsDesktop}`}>
                            <AnimatePresence mode="wait" initial={false}>
                              <motion.div
                                key={`fav-page-${favPagination.page}`}
                                className={styles.watchItems}
                                initial={reduced ? false : { opacity: 0, x: favDir * 24 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={reduced ? undefined : { opacity: 0, x: favDir * -20 }}
                                transition={{ duration: reduced ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
                              >
                                {favPagination.slice.map((w) => {
                                  const col = LEVEL_COLORS[w.level];
                                  return (
                                    <div key={w.siteId} className={styles.watchItemWrap}>
                                    <motion.button
                                      type="button"
                                      className={styles.watchItem}
                                      whileHover={reduced ? undefined : { y: -1 }}
                                      whileTap={reduced ? undefined : { scale: 0.97 }}
                                      onClick={(e) => openSiteDetail(w.siteId, w.stackCode, e.currentTarget)}
                                    >
                                      <span
                                        className={styles.watchAvatar}
                                        style={{ background: col }}
                                        aria-hidden="true"
                                      >
                                        {w.shortCode}
                                      </span>
                                      <span className={styles.watchInfo}>
                                        <span className={styles.watchName}>{w.name}</span>
                                        <span className={styles.watchMetric}>
                                          <strong>{Math.round(w.ratio)}%</strong>
                                          <span
                                            className={styles.watchDelta}
                                            style={{ color: w.deltaPp >= 0 ? "var(--lv-risk)" : "var(--lv-ok)" }}
                                          >
                                            {w.deltaPp >= 0 ? `+${w.deltaPp.toFixed(1)}` : w.deltaPp.toFixed(1)}%p
                                          </span>
                                        </span>
                                      </span>
                                      <WatchlistSparkline values={w.spark} color={col} />
                                    </motion.button>
                                    <button
                                      type="button"
                                      className={styles.watchUnstar}
                                      aria-label={`${w.name} 즐겨찾기 해제`}
                                      title="즐겨찾기 해제"
                                      onClick={() => toggleFavorite(w.siteId)}
                                    >
                                      <StarIcon filled />
                                    </button>
                                    </div>
                                  );
                                })}
                              </motion.div>
                            </AnimatePresence>
                          </div>

                          {/* 모바일: 전체 즐겨찾기 가로 스와이프 스트립 */}
                          <div className={styles.watchItemsMobile}>
                            {allFavoriteEntries.map((w) => {
                              const col = LEVEL_COLORS[w.level];
                              return (
                                <div key={`m-${w.siteId}`} className={styles.watchItemWrap}>
                                <button
                                  type="button"
                                  className={styles.watchItem}
                                  onClick={(e) => openSiteDetail(w.siteId, w.stackCode, e.currentTarget)}
                                >
                                  <span
                                    className={styles.watchAvatar}
                                    style={{ background: col }}
                                    aria-hidden="true"
                                  >
                                    {w.shortCode}
                                  </span>
                                  <span className={styles.watchInfo}>
                                    <span className={styles.watchName}>{w.name}</span>
                                    <span className={styles.watchMetric}>
                                      <strong>{Math.round(w.ratio)}%</strong>
                                      <span
                                        className={styles.watchDelta}
                                        style={{ color: w.deltaPp >= 0 ? "var(--lv-risk)" : "var(--lv-ok)" }}
                                      >
                                        {w.deltaPp >= 0 ? `+${w.deltaPp.toFixed(1)}` : w.deltaPp.toFixed(1)}%p
                                      </span>
                                    </span>
                                  </span>
                                  <WatchlistSparkline values={w.spark} color={col} />
                                </button>
                                <button
                                  type="button"
                                  className={styles.watchUnstar}
                                  aria-label={`${w.name} 즐겨찾기 해제`}
                                  title="즐겨찾기 해제"
                                  onClick={() => toggleFavorite(w.siteId)}
                                >
                                  <StarIcon filled />
                                </button>
                                </div>
                              );
                            })}
                          </div>
                        </>
                      ) : (
                        <div className={styles.watchEmptyWrap}>
                          <span className={styles.watchEmptyText}>
                            별표(★)를 눌러 자주 보는 굴뚝을 여기에 고정하세요
                          </span>
                          <div className={styles.watchQuickPins}>
                            {top5Alerts.slice(0, 3).map((st) => (
                              <button
                                key={st.site.id}
                                type="button"
                                className={styles.watchQuickPinBtn}
                                onClick={() => toggleFavorite(st.site.id)}
                              >
                                <span className={styles.watchStarGold} aria-hidden="true">
                                  <StarIcon filled={false} />
                                </span>
                                <span>+ {st.site.name}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className={styles.watchPagerGroup} role="group" aria-label="즐겨찾기 페이지 이동">
                        {favPagination.totalPages > 1 && (
                          <>
                            <button
                              type="button"
                              className={styles.watchPagerBtn}
                              aria-label="이전 즐겨찾기 4개 보기"
                              onClick={() => stepFavPage(-1)}
                            >
                              ‹
                            </button>
                            <span className={styles.watchPageText}>
                              {favPagination.page + 1}/{favPagination.totalPages}
                            </span>
                          </>
                        )}
                        <button
                          type="button"
                          className={styles.watchPagerBtn}
                          aria-label={
                            favPagination.totalPages > 1
                              ? "다음 즐겨찾기 4개 보기"
                              : "즐겨찾기 5개 이상 등록 시 다음 페이지 활성화"
                          }
                          title={
                            favPagination.totalPages > 1
                              ? "다음 즐겨찾기 보기"
                              : "즐겨찾기가 5개 이상이면 다음 목록을 볼 수 있습니다"
                          }
                          disabled={favPagination.totalPages <= 1}
                          onClick={() => stepFavPage(1)}
                        >
                          ›
                        </button>
                      </div>
                    </motion.section>

                    {/* Row 3: 하단 4열 벤토 (지도 크게 + 우선 확인 상위 5곳 + 60분 진입 게이지 + AI 브리핑) */}
                    <div className={styles.bottomRow}>
                      {/* 3-1. 지도 (크게) */}
                      <motion.section className={`${styles.bentoCard} ${styles.bentoCardHover}`} data-tour="overview-map" {...cardMotion(2)} aria-label="전국 관제 지도">
                        <div className={styles.cardHead}>
                          <div>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                              <h2 className={styles.cardTitle}>전국 관제 지도</h2>
                              <span className={styles.mapModeBadge}>
                                {MAP_MODES.find((m) => m.key === mapMode)?.label ?? "기본"}
                              </span>
                            </div>
                            <span className={styles.cardSub}>위험·초과 굴뚝을 누르면 상세가 열립니다</span>
                          </div>
                          <button
                            type="button"
                            className={styles.roundIconBtn}
                            aria-label="지도 전체 화면으로 이동"
                            title="지도 페이지로 이동"
                            onClick={() => setNav("map")}
                          >
                            ↗
                          </button>
                        </div>
                        <div className={styles.mapBentoBody}>
                          <MapPanel
                            states={states}
                            geo={ready.geo}
                            times={ready.day.times}
                            slot={slot}
                            onSlot={onSlot}
                            imminentRiskIds={imminentRiskIds}
                            forecastBySiteId={forecastBySiteId}
                            mapMode={mapMode}
                            onModeFallback={() => setMapMode("control")}
                            compact
                          />
                        </div>
                      </motion.section>

                      {/* 3-2. 우선 확인 상위 5곳 */}
                      <motion.section className={`${styles.bentoCard} ${styles.bentoCardHover}`} data-tour="overview-top5" {...cardMotion(3)} aria-label="우선 확인 상위 5곳">
                        <div className={styles.cardHead}>
                          <div>
                            <h2 className={styles.cardTitle}>우선 확인 상위 5곳</h2>
                            <span className={styles.cardSub}>단계·비율 순 정렬</span>
                          </div>
                          <span className={styles.cardSub} style={{ fontVariantNumeric: "tabular-nums" }}>
                            총 {sortedAlerts.length}곳
                          </span>
                        </div>

                        <div className={styles.priorityList} role="list" aria-label="우선 확인 목록">
                          {top5Alerts.length > 0 ? (
                            top5Alerts.map((st) => {
                                      const lv = st.level;
                                      const fc = forecastBySiteId.get(st.site.id);
                                      const grade = fc ? riskGradeOf(fc) : null;
                                      const aiFlag = imminentRiskIds.has(st.site.id);
                                      const isFav = favorites.includes(st.site.id);
                                      return (
                                        <div key={st.site.id} className={styles.priorityRowWrap} role="listitem">
                                          <motion.button
                                            type="button"
                                            className={styles.priorityRow}
                                            whileHover={reduced ? undefined : { y: -1 }}
                                            whileTap={reduced ? undefined : { scale: 0.985 }}
                                            onClick={(e) => openSiteDetail(st.site.id, st.worstStack, e.currentTarget)}
                                          >
                                            <span className={styles.prioritySiteCol}>
                                              <span className={styles.priorityName}>
                                                {st.site.name}
                                                {aiFlag && (
                                                  <span className={styles.aiMiniTag} title="AI 사전 예측: 60분 안 90% 진입 예상">
                                                    AI
                                                  </span>
                                                )}
                                              </span>
                                              <span className={styles.priorityMeta}>
                                                {shortRegion(st.site)} · 굴뚝 {st.worstStack ?? "1"}
                                                {grade ? ` · 진입 ${grade}` : ""}
                                              </span>
                                            </span>
                                            {lv ? (
                                              <span className={styles.stageTag} style={{ color: LEVEL_COLORS[lv] }}>
                                                <span className={styles.stageDot} style={{ background: LEVEL_COLORS[lv] }} />
                                                {labelOf(lv)}
                                              </span>
                                            ) : null}
                                    <span className={styles.priorityRatio}>
                                      {st.ratio !== null ? `${Math.round(st.ratio)}%` : "—"}
                                    </span>
                                  </motion.button>
                                  <FavoriteStarButton
                                    active={isFav}
                                    label={`${st.site.name} 즐겨찾기`}
                                    onToggle={() => toggleFavorite(st.site.id)}
                                  />
                                </div>
                              );
                            })
                          ) : (
                            <p className={styles.cardSub}>현재 주의 이상 사업장이 없습니다.</p>
                          )}
                        </div>

                        <button
                          type="button"
                          className={styles.viewAllBtn}
                          onClick={() => setNav("alerts")}
                        >
                          전체 {sortedAlerts.length}곳 보기 →
                        </button>
                      </motion.section>

                      {/* 3-3. AI 사전 예측 (60분 안 위험 구간 진입 가능성 게이지) */}
                      <motion.section className={`${styles.bentoCard} ${styles.bentoCardHover}`} data-tour="overview-imminent" {...cardMotion(4)} aria-label="AI 사전 예측">
                        <div className={styles.cardHead}>
                          <div>
                            <h2 className={styles.cardTitle}>AI 사전 예측 {replay && <ExampleTag />}</h2>
                            <span className={styles.cardSub}>60분 안 위험 구간(90%) 진입 가능성</span>
                            {forecasts.length > 0 && !overviewForecastStale && overviewForecastClock && (
                              <div className={styles.aiBasisClock}>기준 {overviewForecastClock}</div>
                            )}
                          </div>
                          <button
                            type="button"
                            className={styles.roundIconBtn}
                            aria-label="AI 사전 예측 목록 보기"
                            onClick={() => setNav("forecast")}
                          >
                            ↗
                          </button>
                        </div>

                        {forecasts.length === 0 && forecastStatus === "loading" ? (
                          <div className={styles.aiEmptyCardBody} role="status">
                            <strong className={styles.aiEmptyTitle}>불러오는 중…</strong>
                            <p className={styles.aiEmptySub}>최신 AI 예측 결과를 불러오고 있습니다.</p>
                          </div>
                        ) : forecasts.length === 0 && (forecastStatus === "empty" || forecastStatus === "error") ? (
                          <div className={styles.aiEmptyCardBody} role="status">
                            <strong className={styles.aiEmptyTitle}>AI 예측 준비 중</strong>
                            <p className={styles.aiEmptySub}>
                              예측 결과를 아직 받지 못했습니다. 잠시 뒤 자동으로 다시 시도합니다.
                            </p>
                          </div>
                        ) : (
                          <>
                            {overviewForecastStale && overviewForecastClock && (
                              <div className={styles.aiStaleBanner} role="status">
                                <span aria-hidden="true">⚠</span>
                                <span>AI 예측 지연 · 기준 {overviewForecastClock}</span>
                              </div>
                            )}
                            <ImminentRiskGauge
                              imminentCount={forecastSummary?.imminentRiskCount ?? 0}
                              totalApplied={forecastSummary?.appliedCount ?? 0}
                              highCount={gradeCounts.high}
                              midCount={gradeCounts.mid}
                              lowCount={gradeCounts.low}
                              onClickFilter={() => setNav("forecast")}
                            />
                          </>
                        )}
                      </motion.section>

                      {/* 3-4. AI 브리핑 (Industry Insights 대응) */}
                      <motion.section className={`${styles.bentoCard} ${styles.bentoCardHover}`} data-tour="overview-briefing" {...cardMotion(5)} aria-label="AI 브리핑">
                        <div className={styles.cardHead}>
                          <h2 className={styles.cardTitle}>AI 브리핑</h2>
                          <button
                            type="button"
                            className={styles.roundIconBtn}
                            aria-label="AI 에이전트 열기"
                            title="AI 에이전트 서랍 열기"
                            onClick={() => onAgentOpenChange(true)}
                          >
                            ↗
                          </button>
                        </div>

                        <div className={styles.briefingBody}>
                          <p className={styles.briefingParagraph}>
                            {briefing.lead}
                            <strong>{briefing.highlight}</strong>
                            {briefing.tail}
                          </p>

                          <div
                            className={styles.citationRow}
                            data-testid="briefing-citations"
                            onMouseEnter={() => setBriefingPaused(true)}
                            onMouseLeave={() => setBriefingPaused(false)}
                            onFocus={() => setBriefingPaused(true)}
                            onBlur={(e) => {
                              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                                setBriefingPaused(false);
                              }
                            }}
                          >
                            {briefingCitations.map((c, idx) => (
                              <div key={`slot-${idx}`} className={styles.citationSlot}>
                                <AnimatePresence initial={false}>
                                  <motion.button
                                    key={`${idx}-${c.id}-${briefingTick}`}
                                    type="button"
                                    className={styles.citationChip}
                                    aria-label={`${replay ? replayTopicLabel(c.short) : c.short} 예시 질문: ${c.title}`}
                                    title={c.question}
                                    initial={reduced ? false : { opacity: 0, y: "100%", rotateX: -58 }}
                                    animate={{ opacity: 1, y: "0%", rotateX: 0 }}
                                    exit={
                                      reduced
                                        ? undefined
                                        : { opacity: 0, y: "-100%", rotateX: 58, pointerEvents: "none" }
                                    }
                                    transition={
                                      reduced
                                        ? { duration: 0 }
                                        : {
                                            duration: 0.36,
                                            delay: idx * 0.05,
                                            ease: [0.22, 1, 0.36, 1],
                                          }
                                    }
                                    onClick={() => openAgentWithQuestion(c.question, c.briefing)}
                                  >
                                    <span className={styles.citationTag} data-topic={c.short}>
                                      {replay ? replayTopicLabel(c.short) : c.short}
                                    </span>
                                    <span className={styles.citationTitle}>{c.title}</span>
                                    <span className={styles.citationArrow} aria-hidden="true">
                                      ›
                                    </span>
                                  </motion.button>
                                </AnimatePresence>
                              </div>
                            ))}
                          </div>
                        </div>
                      </motion.section>
                    </div>
                  </div>
                )}

                {/* ═══════ 2. 지도 페이지 ═══════ */}
                {nav === "map" && (
                  <div className={`${styles.bentoCard} ${styles.fullMapCard}`} data-tour="map-view">
                    <div className={styles.cardHead}>
                      <div>
                        <h1 className={styles.heroTitle}>전국 굴뚝 관제 지도</h1>
                        <span className={styles.cardSub}>
                          지역을 누르면 확대, 굴뚝을 누르면 상세가 열립니다
                        </span>
                      </div>
                      <div className={styles.mapHeadControls} data-tour="map-head-controls">
                        {/* 12-08: 첫 화면 단계 4칸과 같은 필터(statusFilter) — 어느 쪽에서 눌러도 양쪽이 같이 바뀐다 */}
                        <div className={styles.mapLevelGroup} role="group" aria-label="지도에 보일 단계">
                          {ALERT_LEVELS.map((lv) => {
                            const active = statusFilter.includes(lv.key);
                            const count = latestCounts ? latestCounts[lv.key as keyof typeof latestCounts] : 0;
                            return (
                              <button
                                key={lv.key}
                                type="button"
                                className={styles.mapLevelBtn}
                                data-level={lv.key}
                                aria-pressed={active}
                                title={`${lv.label}(기준 ${lv.min}% 이상) 사업장만 지도에 보기`}
                                onClick={() => toggleStatus(lv.key)}
                              >
                                <span className={styles.stageDot} style={{ background: LEVEL_COLORS[lv.key] }} />
                                {lv.label}
                                <span className={styles.mapLevelCount}>{count}</span>
                              </button>
                            );
                          })}
                          {statusFilter.length > 0 && (
                            <button type="button" className={styles.mapLevelClear} onClick={clearStatusFilter}>
                              선택 해제
                            </button>
                          )}
                        </div>
                        <div className={styles.mapModeSegGroup} role="group" aria-label="지도 배경 선택" data-tour="map-mode">
                          {MAP_MODES.map((m) => {
                            const active = mapMode === m.key;
                            return (
                              <button
                                key={m.key}
                                type="button"
                                className={styles.mapModeSegBtn}
                                aria-pressed={active}
                                onClick={() => handleMapModeChange(m.key)}
                              >
                                {active && (
                                  <motion.span
                                    layoutId="map-mode-active"
                                    className={styles.mapModeSegActiveBg}
                                    transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 32 }}
                                  />
                                )}
                                <span className={styles.mapModeSegLabel}>{m.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                    <div className={styles.mapBentoBody}>
                      <MapPanel
                        states={states}
                        geo={ready.geo}
                        times={ready.day.times}
                        slot={slot}
                        onSlot={onSlot}
                        imminentRiskIds={imminentRiskIds}
                        forecastBySiteId={forecastBySiteId}
                        mapMode={mapMode}
                        onModeFallback={() => setMapMode("control")}
                      />
                    </div>
                  </div>
                )}

                {/* ═══════ 3. 경고 목록 페이지 ═══════ */}
                {nav === "alerts" && (
                  <div className={`${styles.bentoCard} ${styles.alertsPageGrid}`} data-tour="alerts-view">
                    <div className={styles.filterToolbar} data-tour="alerts-toolbar">
                      <div>
                        <h1 className={styles.heroTitle}>경고 ({filteredAlertPageRows.length}곳)</h1>
                        <span className={styles.cardSub}>측정값 기준 주의(70%) 이상 · 굴뚝을 누르면 상세가 열립니다</span>
                      </div>

                      <div className={styles.searchInputBox}>
                        <SearchIcon />
                        <input
                          type="search"
                          aria-label="경고 검색"
                          placeholder="사업장명 · 지역 · 코드 검색"
                          value={alertSearch}
                          onChange={(e) => setAlertSearch(e.target.value)}
                        />
                      </div>

                      <div className={styles.alertFilterBar} role="group" aria-label="단계 필터">
                        {(
                          [
                            { key: "all", label: "전체 경고", dot: "var(--accent)" },
                            { key: "exceed", label: "초과 ≥100%", dot: "var(--lv-exceed)" },
                            { key: "risk", label: "위험 ≥90%", dot: "var(--lv-risk)" },
                            { key: "warn", label: "경고 ≥80%", dot: "var(--lv-warn)" },
                            { key: "caution", label: "주의 ≥70%", dot: "var(--lv-caution)" },
                          ] as const
                        ).map((f) => {
                          const active = alertLevelFilter === f.key;
                          const count = alertTabCounts[f.key];
                          return (
                            <motion.button
                              key={f.key}
                              type="button"
                              className={styles.alertFilterBtn}
                              aria-pressed={active}
                              whileHover={reduced ? undefined : { y: -1 }}
                              whileTap={reduced ? undefined : { scale: 0.97 }}
                              onClick={() => setAlertLevelFilter(f.key)}
                            >
                              {active && (
                                <motion.span
                                  layoutId="alerts-filter-active"
                                  className={styles.alertFilterActiveBg}
                                  transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 32 }}
                                />
                              )}
                              <span className={styles.alertFilterInner}>
                                <span
                                  className={styles.alertFilterDot}
                                  style={{ background: f.dot }}
                                  aria-hidden="true"
                                />
                                <span>{f.label}</span>
                                <span className={styles.alertFilterCount}>{count}</span>
                              </span>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>

                    <div className={styles.alertsDesktopTable}>
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.div
                          key={`alerts-table-${alertLevelFilter}`}
                          initial={reduced ? false : { opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={reduced ? undefined : { opacity: 0, y: -4 }}
                          transition={{ duration: reduced ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                        >
                          <table className={styles.alertTable}>
                            <thead>
                              <tr>
                                <th>사업장 / 굴뚝</th>
                                <th>지역</th>
                                <th>단계</th>
                                <th>NOx</th>
                                <th>SOx</th>
                                {/* 12-16: 서비스 조회 물질 5종 */}
                                {STAGE_EXTRA_ITEMS.map((i) => (
                                  <th key={i}>{ITEM_META[i].chipLabel}</th>
                                ))}
                                <th style={{ textAlign: "right" }}>즐겨찾기</th>
                              </tr>
                            </thead>
                            <tbody>
                              {filteredAlertPageRows.map((st) => {
                                const code = st.worstStack ?? st.site.stacks[0]?.code ?? "1";
                                const s = ready.day.stacks[`${st.site.id}:${code}`];
                                const noxR = s ? ratioOf(s.nox[slot] ?? null, s.noxLimit) : null;
                                const soxR = s ? ratioOf(s.sox[slot] ?? null, s.soxLimit) : null;
                                const lv = st.level;
                                const aiFlag = imminentRiskIds.has(st.site.id);
                                const isFav = favorites.includes(st.site.id);
                                return (
                                  <tr
                                    key={st.site.id}
                                    className={styles.alertTableRow}
                                    onClick={(e) => openSiteDetail(st.site.id, code, e.currentTarget)}
                                  >
                                    <td>
                                      <div style={{ fontWeight: 600 }}>
                                        {st.site.name}
                                        {aiFlag && (
                                          <span className={styles.aiMiniTag} title="AI 사전 예측: 60분 안 90% 진입 예상 (AI 사전 예측 메뉴)">
                                            AI
                                          </span>
                                        )}
                                      </div>
                                      <div style={{ fontSize: 13.5, color: "var(--text-2)" }}>
                                        굴뚝 {code} · {st.site.id}
                                      </div>
                                    </td>
                                    <td style={{ color: "var(--text-2)" }}>{shortRegion(st.site)}</td>
                                    <td>
                                      {lv ? (
                                        <span className={styles.stageTag} style={{ color: LEVEL_COLORS[lv] }}>
                                          <span className={styles.stageDot} style={{ background: LEVEL_COLORS[lv] }} />
                                          {labelOf(lv)}
                                        </span>
                                      ) : (
                                        <span style={{ color: "var(--text-2)" }}>공백</span>
                                      )}
                                    </td>
                                    <td style={{ color: "var(--nox)", fontWeight: 600 }}>
                                      {noxR !== null ? `${noxR.toFixed(1)}%` : "—"}
                                    </td>
                                    <td style={{ color: "var(--sox)", fontWeight: 600 }}>
                                      {soxR !== null ? `${soxR.toFixed(1)}%` : "—"}
                                    </td>
                                    {STAGE_EXTRA_ITEMS.map((i) => {
                                      const r = extraRatioAt(s, i, slot);
                                      return (
                                        <td key={i} style={{ fontWeight: 600 }}>
                                          {r !== null ? `${r.toFixed(1)}%` : "—"}
                                        </td>
                                      );
                                    })}
                                    <td style={{ textAlign: "right" }}>
                                      <div style={{ display: "inline-flex", justifyContent: "flex-end" }}>
                                        <FavoriteStarButton
                                          active={isFav}
                                          label={`${st.site.name} 즐겨찾기`}
                                          onToggle={() => toggleFavorite(st.site.id)}
                                        />
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </motion.div>
                      </AnimatePresence>
                    </div>

                    {/* 모바일 전용 컴팩트 카드 리스트 (잘림·줄바꿈 깨짐 없음) */}
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={`alerts-mobile-${alertLevelFilter}`}
                        className={styles.alertsMobileList}
                        role="list"
                        aria-label="경고 목록 카드"
                        initial={reduced ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduced ? undefined : { opacity: 0, y: -4 }}
                        transition={{ duration: reduced ? 0 : 0.18 }}
                      >
                        {filteredAlertPageRows.map((st) => {
                          const code = st.worstStack ?? st.site.stacks[0]?.code ?? "1";
                          const s = ready.day.stacks[`${st.site.id}:${code}`];
                          const noxR = s ? ratioOf(s.nox[slot] ?? null, s.noxLimit) : null;
                          const soxR = s ? ratioOf(s.sox[slot] ?? null, s.soxLimit) : null;
                          const lv = st.level;
                          const aiFlag = imminentRiskIds.has(st.site.id);
                          const isFav = favorites.includes(st.site.id);
                          return (
                            <div key={st.site.id} className={styles.alertMobileCard} role="listitem">
                              <div className={styles.alertMobileTop}>
                                <button
                                  type="button"
                                  className={styles.alertMobileMainBtn}
                                  onClick={(e) => openSiteDetail(st.site.id, code, e.currentTarget)}
                                >
                                  <div className={styles.alertMobileTitleRow}>
                                    <span className={styles.alertMobileName}>
                                      {st.site.name}
                                      {aiFlag && (
                                        <span className={styles.aiMiniTag} title="AI 사전 예측: 60분 안 90% 진입 예상">
                                          AI
                                        </span>
                                      )}
                                    </span>
                                    {lv ? (
                                      <span className={styles.stageTag} style={{ color: LEVEL_COLORS[lv] }}>
                                        <span className={styles.stageDot} style={{ background: LEVEL_COLORS[lv] }} />
                                        {labelOf(lv)}
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className={styles.alertMobileSub}>
                                    {shortRegion(st.site)} · 굴뚝 {code}
                                  </div>
                                </button>
                                <FavoriteStarButton
                                  active={isFav}
                                  label={`${st.site.name} 즐겨찾기`}
                                  onToggle={() => toggleFavorite(st.site.id)}
                                />
                              </div>

                              <button
                                type="button"
                                className={styles.alertMobileMetrics}
                                onClick={(e) => openSiteDetail(st.site.id, code, e.currentTarget)}
                              >
                                <span className={styles.alertMobileMetricPill}>
                                  <span style={{ color: "var(--text-2)" }}>NOx</span>
                                  <strong style={{ color: "var(--nox)" }}>
                                    {noxR !== null ? `${noxR.toFixed(1)}%` : "—"}
                                  </strong>
                                </span>
                                <span className={styles.alertMobileMetricPill}>
                                  <span style={{ color: "var(--text-2)" }}>SOx</span>
                                  <strong style={{ color: "var(--sox)" }}>
                                    {soxR !== null ? `${soxR.toFixed(1)}%` : "—"}
                                  </strong>
                                </span>
                                {STAGE_EXTRA_ITEMS.map((i) => {
                                  const r = extraRatioAt(s, i, slot);
                                  return r === null ? null : (
                                    <span key={i} className={styles.alertMobileMetricPill}>
                                      <span style={{ color: "var(--text-2)" }}>{ITEM_META[i].chipLabel}</span>
                                      <strong>{`${r.toFixed(1)}%`}</strong>
                                    </span>
                                  );
                                })}
                              </button>
                            </div>
                          );
                        })}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                )}

                {/* ═══════ 4. AI 사전 예측 페이지 (12-08: 경고 목록의 AI 탭을 메뉴로 분리) ═══════ */}
                {nav === "forecast" && (
                  <ForecastPage
                    forecasts={forecasts}
                    forecastStatus={forecastStatus}
                    stale={overviewForecastStale}
                    notice={replay ? <ExampleForecastNote /> : undefined}
                    onOpen={(siteId, stackNo, el) =>
                      replay ? setExampleTarget({ siteId, stackNo }) : openSiteDetail(siteId, stackNo, el)
                    }
                    renderStar={(siteId, name) =>
                      replay ? null : (
                        <FavoriteStarButton
                          active={favorites.includes(siteId)}
                          label={`${name} 즐겨찾기`}
                          onToggle={() => toggleFavorite(siteId)}
                        />
                      )
                    }
                  />
                )}

                {/* ═══════ 5. 추세 분석 페이지 ═══════ */}
                {nav === "trends" && trendState && (
                  <div className={styles.trendsLayout} data-tour="trends-view">
                    <section className={styles.bentoCard} aria-label="사업장 선택" data-tour="trends-picker">
                      <div className={styles.cardHead}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <h2 className={styles.cardTitle} style={{ whiteSpace: "nowrap" }}>사업장 선택</h2>
                          <span className={styles.kbdHint} title="위/아래 방향키로 사업장 전환">
                            ↑↓ 방향키
                          </span>
                        </div>
                        <span className={styles.cardSub} style={{ whiteSpace: "nowrap" }} title="가나다순">{trendSiteList.length}곳</span>
                      </div>
                      <div className={`${styles.searchInputBox} ${styles.trendSearchBox}`}>
                        <SearchIcon />
                        <input
                          type="search"
                          aria-label="추세 분석 사업장 검색"
                          placeholder="가나다순 · 이름·지역 검색"
                          value={trendSearch}
                          onChange={(e) => setTrendSearch(e.target.value)}
                        />
                      </div>
                      {trendSiteList.length === 0 && (
                        <p className={styles.cardSub} role="status">'{trendSearch.trim()}'에 맞는 사업장이 없습니다.</p>
                      )}
                      <div className={styles.sitePickerList} role="listbox" aria-label="추세 분석 사업장 목록">
                        {trendSiteList.map((st) => {
                          const active = trendState.site.id === st.site.id;
                          return (
                            <button
                              key={st.site.id}
                              ref={(el) => {
                                if (el) trendPickerRefs.current.set(st.site.id, el);
                                else trendPickerRefs.current.delete(st.site.id);
                              }}
                              type="button"
                              className={styles.sitePickerBtn}
                              aria-pressed={active}
                              onClick={(e) => {
                                setTrendSiteId(st.site.id);
                                e.currentTarget.scrollIntoView({
                                  block: "nearest",
                                  inline: "center",
                                  behavior: reduced ? "auto" : "smooth",
                                });
                              }}
                            >
                              <span className={styles.sitePickerMeta}>
                                <div className={styles.sitePickerName}>{st.site.name}</div>
                                <div className={styles.sitePickerRegion}>{shortRegion(st.site)}</div>
                              </span>
                              <strong className={styles.sitePickerRatio}>
                                {st.ratio !== null ? `${Math.round(st.ratio)}%` : "—"}
                              </strong>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    <section ref={trendsMainRef} className={`${styles.bentoCard} ${styles.trendsMainCard}`} aria-label="NOx SOx 추세 분석">
                      <div className={styles.cardHead} style={{ marginBottom: 0 }}>
                        <div>
                          <h1 className={styles.heroTitle}>{trendState.site.name} 추세 분석</h1>
                          <span className={styles.cardSub}>
                            {replay ? "30분 주기 실측 추세, 10월 30일부터 재생 중인 시각까지" : "30분 주기 실측 추세 · 1시간 뒤 예측"}
                          </span>
                        </div>
                        <div className={styles.trendHeadActions}>
                          {/* 앞 6개만 보이던 것을 번호 묶음으로(12-07: 7번째부터는 고를 수 없었다) */}
                          <StackChips stacks={trendState.site.stacks} active={trendStackEff} onSelect={setTrendStackCode} />
                          <FavoriteStarButton
                            active={favorites.includes(trendState.site.id)}
                            label={`${trendState.site.name} 즐겨찾기`}
                            onToggle={() => toggleFavorite(trendState.site.id)}
                          />
                        </div>
                      </div>

                      <PollutantTrendChart
                        key={`trend-${trendState.site.id}-${trendStackEff}`}
                        site={trendState.site}
                        stackCode={trendStackEff}
                        day={activeChartDay ?? ready.day}
                        periods={replay ? REPLAY_PERIODS : HISTORY_PERIODS}
                        slot={activeChartSlot}
                        forecastPair={trendForecastPair}
                        variant="surface"
                        defaultPeriod="12h"
                        defaultPollutant="both"
                        height={240}
                        extraItems={extraItems}
                        activeExtra={activeExtra}
                        onSelectExtra={onSelectExtra}
                        extraSeries={extraSeries}
                        extraStatus={extraStatus}
                        onRetryExtra={onRetryExtra}
                        extraColor={resolvedExtraColor}
                      />

                      {/* ML 60분 뒤 위험 구간 진입 예측 & SHAP Top 3 근거 카드 */}
                      {replay ? (
                        <NoForecastNote onOpenExample={() => { clearSelection(); setNav("forecast"); }} />
                      ) : (
                        <AiForecastCard
                          siteKey={`trend-${trendState.site.id}:${trendStackEff}`}
                          forecastPair={trendForecastPair}
                          forecastStatus={forecastStatus}
                          forecastAsOf={forecastAsOf}
                          forecastGeneratedAt={forecastGeneratedAt}
                          showEmptyState
                        />
                      )}

                      {/* 시각별 측정값: 안쪽 스크롤 없이 오늘 전체를 최신부터(12-08, 3칸만 보이던 것) */}
                      <div className={styles.trendTableWrap}>
                        {activeExtra ? (
                          <table className={styles.alertTable}>
                            <thead>
                              <tr>
                                <th>시각</th>
                                <th style={{ color: resolvedExtraColor }}>
                                  {ITEM_META[activeExtra].longName} 비율
                                </th>
                                <th>측정값 / 기준 (참고용)</th>
                              </tr>
                            </thead>
                            <tbody>
                              {extraStatus === "loading" ? (
                                <tr>
                                  <td colSpan={3} style={{ color: "var(--text-2)" }}>불러오는 중…</td>
                                </tr>
                              ) : extraStatus === "error" ? (
                                <tr>
                                  <td colSpan={3} style={{ color: "var(--text-2)" }}>이 물질을 불러오지 못했습니다</td>
                                </tr>
                              ) : !extraSeries || extraSeries.times.length === 0 ? (
                                <tr>
                                  <td colSpan={3} style={{ color: "var(--text-2)" }}>표시할 측정 자료가 없습니다</td>
                                </tr>
                              ) : (() => {
                                const dayStartMs = ready.day.times[0] ?? 0;
                                const dayEndMs = ready.day.times[slot] ?? Number.MAX_SAFE_INTEGER;
                                const rowIndices: number[] = [];
                                for (let i = extraSeries.times.length - 1; i >= 0; i--) {
                                  const t = extraSeries.times[i];
                                  if (t >= dayStartMs && t <= dayEndMs) rowIndices.push(i);
                                }
                                const displayIndices =
                                  rowIndices.length > 0
                                    ? rowIndices
                                    : Array.from(
                                        { length: Math.min(48, extraSeries.times.length) },
                                        (_, k) => extraSeries.times.length - 1 - k,
                                      );
                                return displayIndices.map((i) => {
                                  const raw = extraSeries.values[i] ?? null;
                                  const r = extraRatioOf(raw, extraSeries.limit);
                                  const note = missingReason(raw, extraSeries.limit, r);
                                  const rawPair = formatExtraRawPair(raw, extraSeries.limit);
                                  return (
                                    <tr key={extraSeries.times[i]}>
                                      <td>{formatSlot(extraSeries.times[i])}</td>
                                      <td style={{ color: resolvedExtraColor, fontWeight: 600 }}>
                                        {r !== null ? `${r.toFixed(1)}%` : (note ?? "—")}
                                      </td>
                                      <td style={{ color: "var(--text-2)", fontVariantNumeric: "tabular-nums" }}>
                                        {rawPair ?? "—"}
                                      </td>
                                    </tr>
                                  );
                                });
                              })()}
                            </tbody>
                          </table>
                        ) : (
                          <table className={styles.alertTable}>
                            <thead>
                              <tr>
                                <th>시각</th>
                                <th style={{ color: "var(--nox)" }}>NOx 비율</th>
                                <th style={{ color: "var(--sox)" }}>SOx 비율</th>
                                {STAGE_EXTRA_ITEMS.map((it) => (
                                  <th key={it}>{ITEM_META[it].chipLabel} 비율</th>
                                ))}
                                <th>최대 비율</th>
                              </tr>
                            </thead>
                            <tbody>
                              {Array.from({ length: slot + 1 }, (_, idx) => slot - idx)
                                .filter((i) => i >= 0)
                                .map((i) => {
                                  const code = trendStackEff;
                                  const s = ready.day.stacks[`${trendState.site.id}:${code}`];
                                  const n = s ? ratioOf(s.nox[i] ?? null, s.noxLimit) : null;
                                  const x = s ? ratioOf(s.sox[i] ?? null, s.soxLimit) : null;
                                  const mx = stackRatioAt(s, i); // 서비스 조회 물질 5종 중 큰 값
                                  return (
                                    <tr key={i}>
                                      <td>{formatSlot(ready.day.times[i])}</td>
                                      <td style={{ color: "var(--nox)", fontWeight: 600 }}>{n !== null ? `${n.toFixed(1)}%` : "—"}</td>
                                      <td style={{ color: "var(--sox)", fontWeight: 600 }}>{x !== null ? `${x.toFixed(1)}%` : "—"}</td>
                                      {STAGE_EXTRA_ITEMS.map((it) => {
                                        const r = extraRatioAt(s, it, i);
                                        return (
                                          <td key={it} style={{ fontWeight: 600 }}>
                                            {r !== null ? `${r.toFixed(1)}%` : "—"}
                                          </td>
                                        );
                                      })}
                                      <td style={{ fontWeight: 600 }}>{mx !== null ? `${mx.toFixed(1)}%` : "—"}</td>
                                    </tr>
                                  );
                                })}
                            </tbody>
                          </table>
                        )}
                      </div>
                    </section>
                  </div>
                )}

                {/* ═══════ 6. CCTV (실시간 라이브만, 12-08 녹화 시연 뺌) 페이지 ═══════ */}
                {nav === "cctv" && (
                  <div className={styles.cctvTabWrap} data-tour="cctv-view">
                    {replay ? <CctvSoon /> : <LiveMonitor />}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </main>

        {/* ── [7] 클릭 위치 기준 GPU 팝아웃 굴뚝 상세 오버레이 ── */}
        {ready && selectedSite && (
          <div
            key={`detail-backdrop-${selectedSite.id}-${detailOrigin.seq}`}
            className={`${styles.detailBackdrop} ${reduced ? "" : styles.detailBackdropIn}`}
            onPointerDown={(e) => {
              backdropDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget && backdropDownRef.current) clearSelection();
              backdropDownRef.current = false;
            }}
          >
            <aside
              id="trend"
              style={{
                ...(reduced
                  ? null
                  : ({
                      "--origin-x": `${Math.round(detailOrigin.dx * 0.4)}px`,
                      "--origin-y": `${Math.round(detailOrigin.dy * 0.4)}px`,
                    } as React.CSSProperties)),
                ...detailDrag.style,
              }}
              className={`${styles.detailOverlayCard} ${reduced ? "" : styles.detailCardPopIn}`}
              role="dialog"
              aria-modal="true"
              aria-label={`${selectedSite.name} 상세 분석`}
            >
                <div className={styles.detailOverlayHead} {...detailDrag.handleProps}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <h2 className={styles.detailSiteName}>{selectedSite.name}</h2>
                      {(() => {
                        const detailPrimaryFc = primaryForecastForSite(
                          forecasts,
                          selectedSite.id,
                          activeDetailStackCode,
                        );
                        const detailAiWarn = Boolean(
                          detailPrimaryFc &&
                            isAiWarning(detailPrimaryFc) &&
                            selectedState?.level !== "risk" &&
                            selectedState?.level !== "exceed",
                        );
                        // 측정 단계와 AI 예측을 한 칸에 섞지 않는다(12-08): 측정 단계는 늘, AI는 옆에 따로
                        return (
                          <>
                            {selectedState?.level && (
                              <span className={styles.stageTag} style={{ color: LEVEL_COLORS[selectedState.level] }}>
                                <span className={styles.stageDot} style={{ background: LEVEL_COLORS[selectedState.level] }} />
                                {labelOf(selectedState.level)}
                              </span>
                            )}
                            {detailAiWarn && detailPrimaryFc && (
                              <span
                                className={styles.stageTag}
                                data-ai-warning="true"
                                title={aiWarningDescription(detailPrimaryFc)}
                              >
                                <span className={styles.stageDot} style={{ background: AI_FORECAST_BLUE }} />
                                AI 사전 예측
                              </span>
                            )}
                          </>
                        );
                      })()}
                    </div>
                    <div className={styles.cardSub}>
                      {selectedSite.address || shortRegion(selectedSite)} · 굴뚝 {activeDetailStackCode}
                    </div>
                    {replay && latestMs !== null && (
                      <div className={styles.cardSub}>{REPLAY_LABEL}, 측정 시각 {formatReplaySlot(latestMs)}</div>
                    )}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <FavoriteStarButton
                      active={favorites.includes(selectedSite.id)}
                      label={`${selectedSite.name} 즐겨찾기`}
                      onToggle={() => toggleFavorite(selectedSite.id)}
                    />
                    <button
                      type="button"
                      className={styles.primaryActionBtn}
                      onClick={askForSelectedSite}
                    >
                      AI에게 묻기
                    </button>
                    <button
                      type="button"
                      className={styles.roundIconBtn}
                      aria-label="상세 닫기"
                      onClick={clearSelection}
                    >
                      <CloseIcon size={18} />
                    </button>
                  </div>
                </div>

                <div className={styles.detailOverlayBody}>
                  {/* 굴뚝 선택 칩 */}
                  {selectedSite.stacks.length > 1 && (
                    <StackChips stacks={selectedSite.stacks} active={activeDetailStackCode} onSelect={(code) => selectSite(selectedSite.id, code)} />
                  )}

                  {/* 상태별 빠른 카드 1장 (늘 표시, 상태에 따라 제목·물질만 바뀜. 90% 이상이면 단계 색 점) */}
                  {detailDrawerCard && (
                    <div className={styles.detailCardWrap}>
                      <button
                        type="button"
                        className={styles.detailDrawerCardBtn}
                        onClick={runDetailDrawerCard}
                        title={detailDrawerCard.hint}
                      >
                        <span className={styles.detailDrawerCardText}>
                          <strong>
                            {detailDrawerTone && (
                              <span className={styles.detailDrawerCardDot} data-tone={detailDrawerTone} aria-hidden="true" />
                            )}
                            {detailDrawerCard.title}
                          </strong>
                          {detailDrawerCard.hint && <small>{detailDrawerCard.hint}</small>}
                        </span>
                        <span className={styles.detailDrawerCardArrow} aria-hidden="true">›</span>
                      </button>
                      {detailCardError && (
                        <p className={styles.detailDrawerCardErr} role="alert">{detailCardError}</p>
                      )}
                    </div>
                  )}

                  {/* 팝업은 가볍게: 지금 + 24시간 + AI 카드(12-08). 7일·30일과 비교는 추세 분석에서 */}
                  <PollutantTrendChart
                    key={`detail-${selectedSite.id}-${activeDetailStackCode}`}
                    site={selectedSite}
                    stackCode={activeDetailStackCode}
                    day={activeChartDay ?? ready.day}
                    periods={DAY_PERIODS}
                    slot={activeChartSlot}
                    forecastPair={detailForecastPair}
                    variant="surface"
                    defaultPeriod="24h"
                    defaultPollutant="both"
                    height={230}
                    extraItems={extraItems}
                    activeExtra={activeExtra}
                    onSelectExtra={onSelectExtra}
                    extraSeries={extraSeries}
                    extraStatus={extraStatus}
                    onRetryExtra={onRetryExtra}
                    extraColor={resolvedExtraColor}
                    hideSiteName
                  />

                  {/* ML 60분 뒤 위험 구간 진입 예측 & SHAP Top 3 하이라이트 카드 */}
                  {replay ? (
                    <NoForecastNote onOpenExample={() => { clearSelection(); setNav("forecast"); }} />
                  ) : (
                    <AiForecastCard
                      siteKey={`detail-${selectedSite.id}:${activeDetailStackCode}`}
                      forecastPair={detailForecastPair}
                      forecastStatus={forecastStatus}
                      forecastAsOf={forecastAsOf}
                      forecastGeneratedAt={forecastGeneratedAt}
                    />
                  )}

                  <button
                    type="button"
                    className={styles.detailMoreBtn}
                    onClick={() => {
                      pendingTrendStackRef.current = activeDetailStackCode;
                      setTrendSiteId(selectedSite.id);
                      setTrendStackCode(activeDetailStackCode);
                      clearSelection();
                      setNav("trends");
                    }}
                  >
                    <span>
                      <strong>추세 분석에서 더 보기</strong>
                      <small>7일·30일 추이, 시각별 측정값 전체</small>
                    </span>
                    <span aria-hidden="true">→</span>
                  </button>
                </div>
            </aside>
          </div>
        )}

        {/* ── 빠른 검색 모달 (Ctrl+K) ── */}
        <AnimatePresence>
          {searchOpen && (
            <motion.div
              className={styles.detailBackdrop}
              initial={reduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reduced ? undefined : { opacity: 0 }}
              onClick={(e) => {
                if (e.target === e.currentTarget) setSearchOpen(false);
              }}
            >
              <motion.div
                className={styles.searchModalCard}
                role="dialog"
                aria-modal="true"
                aria-label="전국 사업장 검색"
                initial={reduced ? false : { opacity: 0, y: -10, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduced ? undefined : { opacity: 0, y: -6, scale: 0.97 }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
                  <SearchIcon />
                  <input
                    ref={searchInputRef}
                    type="search"
                    placeholder="사업장 이름 · 지역 · 코드 검색…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    style={{
                      flex: 1,
                      border: 0,
                      background: "transparent",
                      color: "var(--text)",
                      font: "inherit",
                      outline: "none",
                    }}
                  />
                  <button type="button" className={styles.roundIconBtn} aria-label="검색 닫기" onClick={() => setSearchOpen(false)}>
                    <CloseIcon size={16} />
                  </button>
                </div>
                <div style={{ padding: 12, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
                  <p className={styles.cardSub} role="status" style={{ margin: "0 4px 4px" }}>
                    {quickSearch.searching
                      ? quickSearch.total === 0
                        ? `'${searchQuery.trim()}'에 맞는 사업장이 없습니다.`
                        : `전국 ${latestStates.length}곳 중 ${quickSearch.total}곳`
                      : `지금 경고 사업장 ${quickSearch.total}곳 · 이름·지역·코드로 전국 ${latestStates.length}곳을 찾습니다`}
                  </p>
                  {quickSearchRows.map((st) => (
                    <button
                      key={st.site.id}
                      type="button"
                      className={styles.priorityRow}
                      onClick={(e) => {
                        setSearchOpen(false);
                        openSiteDetail(st.site.id, st.worstStack, e.currentTarget);
                      }}
                    >
                      <span className={styles.prioritySiteCol}>
                        <span className={styles.priorityName}>{st.site.name}</span>
                        <span className={styles.priorityMeta}>{shortRegion(st.site)} · {st.site.id}</span>
                      </span>
                      <span className={styles.stageTag} style={{ color: st.level ? LEVEL_COLORS[st.level] : "var(--text-2)" }}>
                        {st.level ? labelOf(st.level) : "공백"}
                      </span>
                      <span className={styles.priorityRatio}>{st.ratio !== null ? `${Math.round(st.ratio)}%` : "—"}</span>
                    </button>
                  ))}
                  {quickSearch.total > quickSearchRows.length && (
                    <p className={styles.cardSub} style={{ margin: "4px", textAlign: "center" }}>
                      외 {quickSearch.total - quickSearchRows.length}곳 · 더 구체적으로 입력해 주세요
                    </p>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── 에이전트 창·마스코트 (여는 버튼은 상단 바 'AI에게 묻기') ── */}
        <AgentDock
          externalOpen={agentOpen}
          onExternalOpenChange={onAgentOpenChange}
          hideFloatingOnMobile
          hideLauncher
          returnFocusRef={tourOpen ? undefined : headerAiBtnRef}
          drawerOpen={Boolean(selectedSite)}
          siteContext={agentContext}
          prefill={agentPrefill}
        />

        {replay && <ExampleForecastDialog forecasts={forecasts} target={exampleTarget} onClose={closeExample} />}

        {/* ── 첫 방문 사용자 1회 튜토리얼 안내 배너 ── */}
        <FirstVisitBanner
          visible={Boolean(ready) && showFirstVisit && !tourOpen && !selectedSite && !searchOpen && !agentOpen && nav !== "cctv"}
          onStart={startTour}
          onDismiss={dismissFirstVisit}
        />

        {/* ── 새 측정분 도착 알림 토스트 (우하단, 3초) ── */}
        <AnimatePresence>
          {refreshToast && (
            <motion.div
              key="refresh-toast"
              role="status"
              aria-live="polite"
              className={styles.refreshToast}
              initial={skipMotion ? false : { opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={skipMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
              transition={skipMotion ? { duration: 0 } : { duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            >
              <span className={styles.refreshToastDot} aria-hidden="true" />
              <span>{refreshToast}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── 코치마크 튜토리얼 오버레이 ── */}
        <CoachTour
          open={tourOpen}
          currentNav={nav}
          onNavigate={setNav}
          steps={replay ? REPLAY_TOUR_STEPS : undefined}
          onStepChange={handleTourStepChange}
          onClose={closeTour}
        />
      </div>
    </LayoutGroup>
  );
}
