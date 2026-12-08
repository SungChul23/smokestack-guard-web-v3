// CCTV 탭 상단 "실시간 라이브" 큰 모니터 1대 (spec 105).
// - 상태 2초, 시계열 5초, 경보 5초 주기로 갱신
// - 시청 신호: 진입 즉시 1회 + 30초마다, 탭 숨김 시 중단, 다시 보이면 즉시 1회 후 30초 재개
// - 재생 토큰: "실시간" 진입 시 1회만 조회(보는 중 재요청 없음), 준비 중→실시간 전환 시 재조회
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isPreviewMode } from "../preview/mode";
import {
  fetchLiveEvents,
  fetchLiveSeries,
  fetchLiveStatus,
  fetchPlaybackToken,
  sendViewerSignal,
} from "./api";
import {
  formatAreaPercent,
  formatDuration,
  formatEndedBy,
  formatKstTime,
  resolveLiveState,
  sortLiveEvents,
  statusBadgeLabel,
} from "./liveLogic";
import LivePlayer from "./LivePlayer";
import type { LiveDisplayState, LiveEvent, LiveSeriesPoint, LiveStatus } from "./types";
import styles from "./LiveMonitor.module.css";

const STATUS_POLL_MS = 2_000;
const SERIES_POLL_MS = 5_000;
const EVENTS_POLL_MS = 5_000;
const VIEWER_SIGNAL_MS = 30_000;

const CHART_W = 640;
const CHART_H = 148;
const CHART_PAD = { l: 48, r: 16, t: 14, b: 28 };
const CHART_IW = CHART_W - CHART_PAD.l - CHART_PAD.r;
const CHART_IH = CHART_H - CHART_PAD.t - CHART_PAD.b;

function createSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 최근 5분 연기 면적 SVG 그래프 (경보 구간 배경 음영 포함) */
function LiveAreaChart({ points }: { points: readonly LiveSeriesPoint[] }) {
  const { yMax, linePath, areaPath, activeBands, xTicks, lastPt } = useMemo(() => {
    const peak = points.reduce((acc, p) => Math.max(acc, p.area), 0);
    const maxY = Math.max(12, Math.ceil((peak + 2) / 5) * 5);

    if (points.length === 0) {
      return {
        yMax: maxY,
        linePath: "",
        areaPath: "",
        activeBands: [] as Array<{ x: number; w: number; key: string }>,
        xTicks: [] as Array<{ x: number; label: string; anchor: "start" | "middle" | "end" }>,
        lastPt: null as { x: number; y: number; active: boolean } | null,
      };
    }

    const times = points.map((p) => Date.parse(p.at));
    const minT = times[0];
    const maxT = Math.max(minT + 1000, times[times.length - 1]);
    const span = maxT - minT;

    const xOf = (t: number) => CHART_PAD.l + ((t - minT) / span) * CHART_IW;
    const yOf = (area: number) =>
      CHART_PAD.t + CHART_IH * (1 - Math.max(0, Math.min(maxY, area)) / maxY);

    const coords = points.map((p, i) => `${xOf(times[i]).toFixed(1)},${yOf(p.area).toFixed(1)}`);
    const lp = `M${coords.join(" L")}`;
    const baseY = (CHART_PAD.t + CHART_IH).toFixed(1);
    const ap = `${lp} L${xOf(times[times.length - 1]).toFixed(1)},${baseY} L${xOf(times[0]).toFixed(1)},${baseY} Z`;

    // 연속된 active 구간을 배경 띠로 묶는다
    const bands: Array<{ x: number; w: number; key: string }> = [];
    let bandStart: number | null = null;
    for (let i = 0; i < points.length; i++) {
      if (points[i].active) {
        if (bandStart === null) bandStart = i;
      } else if (bandStart !== null) {
        const x1 = xOf(times[bandStart]);
        const x2 = xOf(times[i - 1]);
        bands.push({ x: x1, w: Math.max(3, x2 - x1), key: `b-${bandStart}` });
        bandStart = null;
      }
    }
    if (bandStart !== null) {
      const x1 = xOf(times[bandStart]);
      const x2 = xOf(times[points.length - 1]);
      bands.push({ x: x1, w: Math.max(3, x2 - x1), key: `b-${bandStart}` });
    }

    // x축 눈금 4개(시작 · 1/3 · 2/3 · 현재)
    const ticks: Array<{ x: number; label: string; anchor: "start" | "middle" | "end" }> = [];
    const fracs = [0, 1 / 3, 2 / 3, 1];
    for (const f of fracs) {
      const idx = Math.min(points.length - 1, Math.round(f * (points.length - 1)));
      ticks.push({
        x: xOf(times[idx]),
        label: formatKstTime(points[idx].at),
        anchor: f === 0 ? "start" : f === 1 ? "end" : "middle",
      });
    }

    const lastIdx = points.length - 1;
    return {
      yMax: maxY,
      linePath: lp,
      areaPath: ap,
      activeBands: bands,
      xTicks: ticks,
      lastPt: {
        x: xOf(times[lastIdx]),
        y: yOf(points[lastIdx].area),
        active: points[lastIdx].active,
      },
    };
  }, [points]);

  return (
    <div className={styles.chartCard} aria-label="최근 5분 연기 면적 그래프">
      <div className={styles.chartHead}>
        <h3 className={styles.subHeading}>최근 5분 연기 면적</h3>
        <div className={styles.chartLegend} aria-label="그래프 범례">
          <span className={styles.legendItem}>
            <span className={styles.legendLine} aria-hidden="true" />
            면적 (%)
          </span>
          <span className={styles.legendItem}>
            <span className={styles.legendBand} aria-hidden="true" />
            경보 구간
          </span>
        </div>
      </div>

      {points.length === 0 ? (
        <div className={styles.chartEmpty}>최근 5분 시계열 데이터를 기다리는 중입니다.</div>
      ) : (
        <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} className={styles.chartSvg} role="img" aria-label="최근 5분 연기 면적 추이">
          <defs>
            <linearGradient id="smokeLiveAreaFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fb923c" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#fb923c" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          <rect
            x={CHART_PAD.l}
            y={CHART_PAD.t}
            width={CHART_IW}
            height={CHART_IH}
            className={styles.chartPlotBg}
            rx="6"
          />

          {activeBands.map((b) => (
            <rect
              key={b.key}
              x={b.x}
              y={CHART_PAD.t}
              width={b.w}
              height={CHART_IH}
              className={styles.chartAlertBand}
            />
          ))}

          {[0, 0.5, 1].map((f) => {
            const v = yMax * f;
            const y = CHART_PAD.t + CHART_IH * (1 - f);
            return (
              <g key={f}>
                <line
                  x1={CHART_PAD.l}
                  x2={CHART_PAD.l + CHART_IW}
                  y1={y}
                  y2={y}
                  className={styles.chartGridLine}
                  strokeDasharray={f === 0 ? undefined : "3 4"}
                />
                <text x={CHART_PAD.l - 8} y={y + 4} textAnchor="end" className={styles.chartTick}>
                  {`${v.toFixed(0)}%`}
                </text>
              </g>
            );
          })}

          {areaPath && <path d={areaPath} fill="url(#smokeLiveAreaFill)" />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="#fb923c"
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {lastPt && (
            <circle
              cx={lastPt.x}
              cy={lastPt.y}
              r="4"
              fill={lastPt.active ? "#ef4444" : "#fb923c"}
              stroke="#ffffff"
              strokeWidth="1.5"
            />
          )}

          {xTicks.map((t, idx) => (
            <text
              key={`${t.label}-${idx}`}
              x={t.x}
              y={CHART_H - 7}
              textAnchor={t.anchor}
              className={styles.chartTick}
            >
              {t.label}
            </text>
          ))}
        </svg>
      )}
    </div>
  );
}

export default function LiveMonitor() {
  const [status, setStatus] = useState<LiveStatus | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [series, setSeries] = useState<LiveSeriesPoint[]>([]);
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const [playerEndedWait, setPlayerEndedWait] = useState(false);
  const [lightboxEvent, setLightboxEvent] = useState<LiveEvent | null>(null);

  const aliveRef = useRef(true);
  const tokenFetchingRef = useRef(false);
  const sessionIdRef = useRef<string>(createSessionId());
  const preview = isPreviewMode();

  const loadStatus = useCallback(async () => {
    try {
      const next = await fetchLiveStatus();
      if (!aliveRef.current) return;
      setStatus(next);
      setStatusError(false);
      setPlayerEndedWait(false);
    } catch {
      if (!aliveRef.current) return;
      setStatusError(true);
    }
  }, []);

  const loadSeries = useCallback(async () => {
    try {
      const next = await fetchLiveSeries(5);
      if (!aliveRef.current) return;
      setSeries(next);
    } catch {
      // 시계열 일시 오류 시 기존 그래프를 유지한다
    }
  }, []);

  const loadEvents = useCallback(async () => {
    try {
      const next = await fetchLiveEvents(20);
      if (!aliveRef.current) return;
      setEvents(next);
    } catch {
      // 경보 목록 일시 오류 시 기존 목록을 유지한다
    }
  }, []);

  // 폴링 주기: 상태 2초, 시계열 5초, 경보 5초
  useEffect(() => {
    aliveRef.current = true;
    void loadStatus();
    void loadSeries();
    void loadEvents();

    const statusTimer = window.setInterval(() => void loadStatus(), STATUS_POLL_MS);
    const seriesTimer = window.setInterval(() => void loadSeries(), SERIES_POLL_MS);
    const eventsTimer = window.setInterval(() => void loadEvents(), EVENTS_POLL_MS);

    return () => {
      aliveRef.current = false;
      window.clearInterval(statusTimer);
      window.clearInterval(seriesTimer);
      window.clearInterval(eventsTimer);
    };
  }, [loadStatus, loadSeries, loadEvents]);

  // 시청 신호: 열자마자 1회 + 30초마다, 탭 숨김 시 정지, 다시 보이면 즉시 1회 후 30초 재개
  useEffect(() => {
    const viewSessionId = sessionIdRef.current;
    let viewerTimer: number | null = null;

    const sendNow = () => {
      void sendViewerSignal(viewSessionId).catch(() => {
        // 시청 신호 실패는 다음 주기에서 자동 복구
      });
    };

    const stopLoop = () => {
      if (viewerTimer !== null) {
        window.clearInterval(viewerTimer);
        viewerTimer = null;
      }
    };

    const startLoop = () => {
      stopLoop();
      sendNow();
      viewerTimer = window.setInterval(sendNow, VIEWER_SIGNAL_MS);
    };

    if (document.visibilityState !== "hidden") {
      startLoop();
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        stopLoop();
      } else {
        startLoop();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      stopLoop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  const rawDisplayState: LiveDisplayState = resolveLiveState(status, statusError);
  const displayState: LiveDisplayState =
    playerEndedWait && rawDisplayState === "live" ? "preparing" : rawDisplayState;

  // 재생 주소(토큰): "실시간" 진입 시 1회만 받고, 보는 중에는 다시 받지 않는다.
  // "영상 준비 중" 등 비실시간 상태를 거치면 초기화되어 다음 실시간 전환 시 새로 받는다.
  useEffect(() => {
    if (displayState !== "live") {
      setPlaybackUrl(null);
      return;
    }
    if (playbackUrl !== null || tokenFetchingRef.current) {
      return;
    }

    let cancelled = false;
    tokenFetchingRef.current = true;
    fetchPlaybackToken()
      .then((res) => {
        if (!cancelled && aliveRef.current) {
          setPlaybackUrl(res.url ?? "");
        }
      })
      .catch(() => {
        if (!cancelled && aliveRef.current) {
          setPlaybackUrl(null);
        }
      })
      .finally(() => {
        tokenFetchingRef.current = false;
      });

    return () => {
      cancelled = true;
    };
  }, [displayState, playbackUrl]);

  // 라이트박스 Esc 닫기
  useEffect(() => {
    if (!lightboxEvent) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxEvent(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxEvent]);

  const handlePlayerEnded = useCallback(() => {
    setPlaybackUrl(null);
    setPlayerEndedWait(true);
    void loadStatus();
  }, [loadStatus]);

  const handleRetry = () => {
    setStatusError(false);
    setPlayerEndedWait(false);
    void loadStatus();
    void loadSeries();
    void loadEvents();
  };

  const sortedEvents = useMemo(() => sortLiveEvents(events).slice(0, 20), [events]);

  const currentArea = status?.area ?? (series.length > 0 ? series[series.length - 1].area : 0);
  const isSmokeActive = Boolean(status?.active);
  const badgeText = statusBadgeLabel(displayState);

  const renderVideoSlot = () => {
    if (displayState === "error") {
      return (
        <div className={styles.videoOverlayState} data-state="error" role="alert">
          <p className={styles.videoStateTitle}>연결 실패 · 잠시 뒤 다시 시도</p>
          <p className={styles.videoStateSub}>실시간 분석 서버 응답을 받지 못했습니다.</p>
          <button type="button" className={styles.retryBtn} onClick={handleRetry}>
            재시도
          </button>
        </div>
      );
    }

    if (displayState === "paused") {
      return (
        <div className={styles.videoOverlayState} data-state="paused" role="status">
          <p className={styles.videoStateTitle}>
            분석 일시 중지 · 마지막 분석 {formatKstTime(status?.at)}
          </p>
          <p className={styles.videoStateSub}>분석 신호가 재개되면 자동으로 영상과 상태가 복구됩니다.</p>
        </div>
      );
    }

    if (displayState === "preparing") {
      return (
        <div className={styles.videoOverlayState} data-state="preparing" role="status">
          <span className={styles.spinner} aria-hidden="true" />
          <p className={styles.videoStateTitle}>영상 준비 중 (보통 20초 안에 시작)</p>
          <p className={styles.videoStateSub}>시청 신호를 보냈습니다. 송출이 켜지면 자동으로 재생됩니다.</p>
        </div>
      );
    }

    // displayState === "live"
    if (preview || playbackUrl === "") {
      return <LivePlayer src={null} onEnded={handlePlayerEnded} />;
    }

    if (playbackUrl === null) {
      return (
        <div className={styles.videoOverlayState} data-state="preparing" role="status">
          <span className={styles.spinner} aria-hidden="true" />
          <p className={styles.videoStateTitle}>영상 준비 중 (보통 20초 안에 시작)</p>
          <p className={styles.videoStateSub}>재생 주소를 불러오는 중입니다.</p>
        </div>
      );
    }

    return <LivePlayer src={playbackUrl} onEnded={handlePlayerEnded} />;
  };

  return (
    <section
      className={styles.monitorSection}
      data-tour="cctv-live-monitor"
      data-testid="smoke-live-monitor"
      aria-label="실시간 라이브"
    >
      {/* ── 상단 바: 제목 · 상태 배지 · 현재 연기 면적 ── */}
      <header className={styles.monitorHeader}>
        <div className={styles.headerLeft}>
          <div className={styles.titleRow}>
            <h2 className={styles.monitorTitle}>실시간 라이브</h2>
            <span className={styles.liveBadge} data-state={displayState}>
              {badgeText}
            </span>
          </div>
          <p className={styles.headerMeta}>
            실시간 굴뚝 카메라 1대 · 기준 시각{" "}
            <span className={styles.monoText}>{formatKstTime(status?.at)}</span>
          </p>
        </div>

        <div className={styles.areaMetricBox} data-active={isSmokeActive ? "true" : undefined}>
          <div className={styles.areaMetricLabelRow}>
            <span className={styles.areaMetricLabel}>현재 연기 면적</span>
            {isSmokeActive ? (
              <span className={styles.activeTag}>연기 감지 중</span>
            ) : (
              <span className={styles.idleTag}>정상 감시 중</span>
            )}
          </div>
          <div className={styles.areaMetricValue} data-testid="live-current-area">
            {formatAreaPercent(currentArea)}
          </div>
        </div>
      </header>

      {/* ── 본문(12-08): 가운데 큰 16:9 영상 → 아래 왼쪽 최근 5분 그래프 + 오른쪽 경보 목록 ── */}
      <div className={styles.videoHero}>
        <div className={styles.videoStage} data-state={displayState}>
          {renderVideoSlot()}
        </div>
      </div>

      <div className={styles.monitorGrid}>
        <div className={styles.mediaCol}>
          <LiveAreaChart points={series} />
        </div>

        <aside className={styles.eventsPanel} aria-label="실시간 경보 목록">
          <div className={styles.eventsHead}>
            <h3 className={styles.subHeading}>경보 목록</h3>
            <span className={styles.eventsCount}>최신 {sortedEvents.length}건</span>
          </div>

          <div className={styles.eventsList} role="list">
            {sortedEvents.length === 0 ? (
              <p className={styles.eventsEmpty}>최근 경보 이력이 없습니다.</p>
            ) : (
              sortedEvents.map((ev) => {
                const ongoing = ev.state === "confirmed";
                const peakVal = ev.max_area ?? ev.area_at_confirm;
                const kstConfirmed = formatKstTime(ev.confirmed_at);
                return (
                  <div
                    key={ev.event_id}
                    role="listitem"
                    className={styles.eventItem}
                    data-ongoing={ongoing ? "true" : undefined}
                  >
                    <div className={styles.eventMain}>
                      <div className={styles.eventTopLine}>
                        <span
                          className={ongoing ? styles.eventOngoingLabel : styles.eventReasonLabel}
                        >
                          {ongoing ? "진행 중" : formatEndedBy(ev.ended_by)}
                        </span>
                        <span className={styles.eventClock}>{kstConfirmed}</span>
                      </div>

                      <div className={styles.eventStatsRow}>
                        <span>
                          지속{" "}
                          <strong>{ongoing ? "진행 중" : formatDuration(ev.duration_s)}</strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          최대{" "}
                          <strong className={styles.eventPeakText}>
                            {formatAreaPercent(peakVal)}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {ev.snapshot_url ? (
                      <button
                        type="button"
                        className={styles.thumbBtn}
                        onClick={() => setLightboxEvent(ev)}
                        aria-label={`${kstConfirmed} 경보 사진 크게 보기`}
                      >
                        <img
                          src={ev.snapshot_url}
                          alt={`${kstConfirmed} 연기 감지 스냅샷`}
                          className={styles.thumbImg}
                          referrerPolicy="no-referrer"
                        />
                      </button>
                    ) : (
                      <div className={styles.thumbEmpty} aria-hidden="true">
                        사진 없음
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>

      {/* ── 하단 고정 문구 ── */}
      <footer className={styles.monitorFooter}>
        연구 시연 · 수증기에 반응할 수 있음 · 연기 자동 감지 · 초당 2회 판독
      </footer>

      {/* ── 경보 사진 확대 라이트박스 ── */}
      {lightboxEvent && lightboxEvent.snapshot_url && (
        <div
          className={styles.lightboxBackdrop}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxEvent(null);
          }}
        >
          <div
            className={styles.lightboxDialog}
            role="dialog"
            aria-modal="true"
            aria-label="경보 사진 크게 보기"
          >
            <div className={styles.lightboxHead}>
              <div className={styles.lightboxMeta}>
                <strong>{formatKstTime(lightboxEvent.confirmed_at)} 경보 스냅샷</strong>
                <span>
                  {lightboxEvent.state === "confirmed"
                    ? "진행 중"
                    : `${formatEndedBy(lightboxEvent.ended_by)} · 지속 ${formatDuration(lightboxEvent.duration_s)}`}
                  {" · "}최대 {formatAreaPercent(lightboxEvent.max_area ?? lightboxEvent.area_at_confirm)}
                </span>
              </div>
              <button
                type="button"
                className={styles.lightboxCloseBtn}
                onClick={() => setLightboxEvent(null)}
                aria-label="사진 닫기"
              >
                닫기
              </button>
            </div>
            <img
              src={lightboxEvent.snapshot_url}
              alt={`${formatKstTime(lightboxEvent.confirmed_at)} 연기 감지 확대 스냅샷`}
              className={styles.lightboxImg}
              referrerPolicy="no-referrer"
            />
          </div>
        </div>
      )}
    </section>
  );
}
