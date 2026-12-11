// CCTV 탭: 한 화면에 들어오는 관제실 벽면 모니터 배치.
// - 데스크톱(>=1200px, 세로 >=760px): [메인 16:9 | 작은 2대 위아래] + 아래 가로 전체 5분 그래프 / 오른쪽 같은 높이 연기 감지 기록
// - 좁거나 낮은 화면: 세로 쌓기(메인 → 작은 2대 → 그래프 → 기록)
// - API·폴링 주기(상태 2초 · 경보 5초 · 선택 카메라만 시계열 5초)·시청 신호(IntersectionObserver + 30초)·
//   탭 숨김 중단·재생 토큰 1회 조회·event_id 스냅샷 URL 고정 로직은 그대로 유지한다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isPreviewMode } from "../preview/mode";
import {
  fetchLiveCameras,
  fetchLiveEvents,
  fetchLiveSeries,
  fetchLiveStatus,
  fetchPlaybackToken,
  sendViewerSignal,
} from "./api";
import CameraTile from "./CameraTile";
import LiveAreaChart from "./LiveAreaChart";
import {
  formatAreaPercent,
  formatKstHm,
  isNotConfiguredError,
  isUnknownCameraError,
  mergeUnifiedEvents,
  pickModelName,
  replacePinnedSnapshotUrl,
  resolveLiveState,
  syncPinnedSnapshotUrls,
} from "./liveLogic";
import LivePlayer from "./LivePlayer";
import SnapshotLightbox from "./SnapshotLightbox";
import type { LightboxPhotoItem } from "./SnapshotLightbox";
import type {
  LiveCamera,
  LiveDisplayState,
  LiveEvent,
  LiveSeriesPoint,
  LiveStatus,
  UnifiedLiveEvent,
} from "./types";
import UnifiedAlertLog from "./UnifiedAlertLog";
import styles from "./LiveMonitor.module.css";

const STATUS_POLL_MS = 2_000;
const SERIES_POLL_MS = 5_000;
const EVENTS_POLL_MS = 5_000;
const VIEWER_SIGNAL_MS = 30_000;
const MAX_UNIFIED_EVENTS = 30;

type CamerasLoadState = "loading" | "ready" | "not_configured" | "error";

function createSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function restoreFocusSafely(el: HTMLElement | null) {
  if (!el || !el.isConnected) return;
  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(() => {
      if (el.isConnected) el.focus();
    });
  } else {
    el.focus();
  }
}

export default function LiveMonitor() {
  const [camerasState, setCamerasState] = useState<CamerasLoadState>("loading");
  const [cameras, setCameras] = useState<LiveCamera[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [expandedCameraId, setExpandedCameraId] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);

  const [statusMap, setStatusMap] = useState<Record<string, LiveStatus | null>>({});
  const [statusErrorMap, setStatusErrorMap] = useState<Record<string, boolean>>({});
  const [unknownCameraMap, setUnknownCameraMap] = useState<Record<string, boolean>>({});
  const [eventsByCamera, setEventsByCamera] = useState<Record<string, LiveEvent[]>>({});
  const [seriesByCamera, setSeriesByCamera] = useState<Record<string, LiveSeriesPoint[]>>({});
  const [playbackUrlMap, setPlaybackUrlMap] = useState<Record<string, string | null>>({});
  const [playerEndedWaitMap, setPlayerEndedWaitMap] = useState<Record<string, boolean>>({});
  const [visibleMap, setVisibleMap] = useState<Record<string, boolean>>({});

  const [pinnedUrls, setPinnedUrls] = useState<Record<string, string>>({});
  const [newEventIds, setNewEventIds] = useState<Set<string>>(() => new Set());
  const [lightboxEventId, setLightboxEventId] = useState<string | null>(null);

  const [isPageHidden, setIsPageHidden] = useState<boolean>(
    () => typeof document !== "undefined" && document.visibilityState === "hidden",
  );

  const aliveRef = useRef(true);
  const sessionIdRef = useRef<string>(createSessionId());
  const tokenFetchingRef = useRef<Set<string>>(new Set());
  const viewerTimersRef = useRef<Map<string, number>>(new Map());
  const tileNodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const observerRef = useRef<IntersectionObserver | null>(null);
  const seenEventsSeededRef = useRef(false);
  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const infoAnchorRef = useRef<HTMLDivElement | null>(null);
  const lightboxReturnFocusRef = useRef<HTMLElement | null>(null);
  const expandReturnFocusRef = useRef<HTMLElement | null>(null);
  const expandCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const preview = isPreviewMode();

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // 탭 가시성 감지 (숨김 시 폴링·시청 신호 모두 중단)
  useEffect(() => {
    const onVisChange = () => {
      setIsPageHidden(document.visibilityState === "hidden");
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisChange);
    };
  }, []);

  // 카메라 목록 로드
  const loadCameras = useCallback(async () => {
    setCamerasState("loading");
    try {
      const list = await fetchLiveCameras();
      if (!aliveRef.current) return;
      setCameras(list);
      setCamerasState("ready");
      setSelectedCameraId((prev) => {
        if (prev && list.some((c) => c.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      if (!aliveRef.current) return;
      if (isNotConfiguredError(err)) {
        setCamerasState("not_configured");
      } else {
        setCamerasState("error");
      }
    }
  }, []);

  useEffect(() => {
    void loadCameras();
  }, [loadCameras]);

  // 개별 카메라 상태 조회
  const loadStatusForCamera = useCallback(async (cameraId: string) => {
    try {
      const next = await fetchLiveStatus(cameraId);
      if (!aliveRef.current) return;
      setStatusMap((prev) => ({ ...prev, [cameraId]: next }));
      setStatusErrorMap((prev) => (prev[cameraId] ? { ...prev, [cameraId]: false } : prev));
      setUnknownCameraMap((prev) => (prev[cameraId] ? { ...prev, [cameraId]: false } : prev));
      setPlayerEndedWaitMap((prev) => (prev[cameraId] ? { ...prev, [cameraId]: false } : prev));
    } catch (err) {
      if (!aliveRef.current) return;
      if (isNotConfiguredError(err)) {
        setCamerasState("not_configured");
        return;
      }
      if (isUnknownCameraError(err)) {
        setUnknownCameraMap((prev) => ({ ...prev, [cameraId]: true }));
        return;
      }
      setStatusErrorMap((prev) => ({ ...prev, [cameraId]: true }));
    }
  }, []);

  // 개별 카메라 경보 조회
  const loadEventsForCamera = useCallback(async (cameraId: string) => {
    try {
      const next = await fetchLiveEvents(cameraId, 20);
      if (!aliveRef.current) return;
      setEventsByCamera((prev) => ({ ...prev, [cameraId]: next }));
    } catch (err) {
      if (!aliveRef.current) return;
      if (isNotConfiguredError(err)) {
        setCamerasState("not_configured");
      }
    }
  }, []);

  // 전체 카메라 상태(2초) · 경보(5초) 폴링 — 탭 숨김 시 완전 중단, 복귀 시 즉시 1회
  useEffect(() => {
    if (camerasState !== "ready" || cameras.length === 0 || isPageHidden) {
      return;
    }

    const fetchAllStatuses = () => {
      for (const cam of cameras) {
        void loadStatusForCamera(cam.id);
      }
    };

    const fetchAllEvents = () => {
      for (const cam of cameras) {
        void loadEventsForCamera(cam.id);
      }
    };

    fetchAllStatuses();
    fetchAllEvents();

    const statusTimer = window.setInterval(fetchAllStatuses, STATUS_POLL_MS);
    const eventsTimer = window.setInterval(fetchAllEvents, EVENTS_POLL_MS);

    return () => {
      window.clearInterval(statusTimer);
      window.clearInterval(eventsTimer);
    };
  }, [camerasState, cameras, isPageHidden, loadStatusForCamera, loadEventsForCamera]);

  // 시계열(5초): 메인(선택) 카메라 1대만 조회
  useEffect(() => {
    if (camerasState !== "ready" || !selectedCameraId || isPageHidden) {
      return;
    }

    let cancelled = false;
    const camId = selectedCameraId;

    const loadSelectedSeries = async () => {
      try {
        const next = await fetchLiveSeries(camId, 5);
        if (!cancelled && aliveRef.current) {
          setSeriesByCamera((prev) => ({ ...prev, [camId]: next }));
        }
      } catch (err) {
        if (!cancelled && aliveRef.current && isNotConfiguredError(err)) {
          setCamerasState("not_configured");
        }
      }
    };

    void loadSelectedSeries();
    const timer = window.setInterval(() => void loadSelectedSeries(), SERIES_POLL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [camerasState, selectedCameraId, isPageHidden]);

  // IntersectionObserver로 화면에 보이는 카메라 타일만 추적
  useEffect(() => {
    if (camerasState !== "ready" || cameras.length === 0) {
      return;
    }

    if (typeof IntersectionObserver === "undefined") {
      const allVisible: Record<string, boolean> = {};
      for (const cam of cameras) allVisible[cam.id] = true;
      setVisibleMap(allVisible);
      return;
    }

    const io = new IntersectionObserver(
      (entries) => {
        if (!aliveRef.current) return;
        setVisibleMap((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const entry of entries) {
            const camId = entry.target.getAttribute("data-camera-id");
            if (!camId) continue;
            const vis = Boolean(entry.isIntersecting);
            if (next[camId] !== vis) {
              next[camId] = vis;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      { threshold: 0.1 },
    );

    observerRef.current = io;
    tileNodesRef.current.forEach((node) => {
      io.observe(node);
    });

    return () => {
      io.disconnect();
      observerRef.current = null;
    };
  }, [camerasState, cameras]);

  const registerTileRef = useCallback((cameraId: string, el: HTMLElement | null) => {
    const prevEl = tileNodesRef.current.get(cameraId);
    if (prevEl && prevEl !== el) {
      observerRef.current?.unobserve(prevEl);
      tileNodesRef.current.delete(cameraId);
    }
    if (el) {
      tileNodesRef.current.set(cameraId, el);
      observerRef.current?.observe(el);
    }
  }, []);

  // 시청 신호: 화면에 보이는 카메라만 즉시 1회 + 30초마다 전송, 화면 밖/탭 숨김 시 중단
  useEffect(() => {
    const timers = viewerTimersRef.current;
    const validIds = new Set(cameras.map((c) => c.id));

    timers.forEach((timerId, camId) => {
      if (camerasState !== "ready" || isPageHidden || !validIds.has(camId) || !visibleMap[camId]) {
        window.clearInterval(timerId);
        timers.delete(camId);
      }
    });

    if (camerasState !== "ready" || isPageHidden) {
      return;
    }

    const viewSessionId = sessionIdRef.current;
    for (const cam of cameras) {
      if (visibleMap[cam.id] && !timers.has(cam.id)) {
        const camId = cam.id;
        const sendNow = () => {
          void sendViewerSignal(viewSessionId, camId).catch(() => {
            // 시청 신호 일시 실패는 다음 주기에서 자동 복구
          });
        };
        sendNow();
        const timerId = window.setInterval(sendNow, VIEWER_SIGNAL_MS);
        timers.set(camId, timerId);
      }
    }
  }, [camerasState, cameras, visibleMap, isPageHidden]);

  useEffect(() => {
    const timers = viewerTimersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearInterval(timerId));
      timers.clear();
    };
  }, []);

  // 카메라별 표시 상태 계산
  const displayStateMap = useMemo(() => {
    const map: Record<string, LiveDisplayState> = {};
    for (const cam of cameras) {
      const raw = resolveLiveState(statusMap[cam.id] ?? null, Boolean(statusErrorMap[cam.id]));
      map[cam.id] = playerEndedWaitMap[cam.id] && raw === "live" ? "preparing" : raw;
    }
    return map;
  }, [cameras, statusMap, statusErrorMap, playerEndedWaitMap]);

  // 카메라별 재생 토큰: "live" 진입 시 1회만 조회(보는 중 재요청 없음), 비실시간 전환 시 초기화
  useEffect(() => {
    if (camerasState !== "ready") return;

    for (const cam of cameras) {
      const camId = cam.id;
      const state = displayStateMap[camId];
      const currentUrl = playbackUrlMap[camId];

      if (state !== "live") {
        if (currentUrl !== null && currentUrl !== undefined) {
          setPlaybackUrlMap((prev) => ({ ...prev, [camId]: null }));
        }
        continue;
      }

      if (
        (currentUrl === null || currentUrl === undefined) &&
        !tokenFetchingRef.current.has(camId)
      ) {
        tokenFetchingRef.current.add(camId);
        fetchPlaybackToken(camId)
          .then((res) => {
            if (!aliveRef.current) return;
            setPlaybackUrlMap((prev) => ({ ...prev, [camId]: res.url ?? "" }));
          })
          .catch((err) => {
            if (!aliveRef.current) return;
            if (isNotConfiguredError(err)) {
              setCamerasState("not_configured");
              return;
            }
            setPlaybackUrlMap((prev) => ({ ...prev, [camId]: null }));
          })
          .finally(() => {
            tokenFetchingRef.current.delete(camId);
          });
      }
    }
  }, [camerasState, cameras, displayStateMap, playbackUrlMap]);

  // 통합 경보 목록(3대 통합, 진행 중 우선 · 최신순, 최대 30건)
  const unifiedEvents = useMemo(
    () => mergeUnifiedEvents(eventsByCamera, cameras, MAX_UNIFIED_EVENTS),
    [eventsByCamera, cameras],
  );

  // 사진이 있는 경보만 추려 라이트박스 앞/뒤 넘기기에 사용
  const photoItems = useMemo<LightboxPhotoItem[]>(() => {
    const out: LightboxPhotoItem[] = [];
    for (const ev of unifiedEvents) {
      const url = pinnedUrls[ev.event_id] ?? ev.snapshot_url ?? null;
      if (url) {
        out.push({ event: ev, imgUrl: url });
      }
    }
    return out;
  }, [unifiedEvents, pinnedUrls]);

  const latestUrlByEventId = useMemo(() => {
    const map: Record<string, string | null> = {};
    for (const ev of unifiedEvents) {
      map[ev.event_id] = ev.snapshot_url;
    }
    return map;
  }, [unifiedEvents]);

  // event_id별 스냅샷 URL 고정 + 새로 도착한 경보 감지
  useEffect(() => {
    setPinnedUrls((prev) => syncPinnedSnapshotUrls(prev, unifiedEvents));

    if (unifiedEvents.length === 0) return;
    if (!seenEventsSeededRef.current) {
      seenEventsSeededRef.current = true;
      for (const ev of unifiedEvents) {
        seenEventIdsRef.current.add(ev.event_id);
      }
      return;
    }

    const arrived: string[] = [];
    for (const ev of unifiedEvents) {
      if (!seenEventIdsRef.current.has(ev.event_id)) {
        seenEventIdsRef.current.add(ev.event_id);
        arrived.push(ev.event_id);
      }
    }
    if (arrived.length > 0) {
      setNewEventIds((prev) => {
        const next = new Set(prev);
        for (const id of arrived) next.add(id);
        return next;
      });
    }
  }, [unifiedEvents]);

  const handleSnapshotError = useCallback(
    (eventId: string) => {
      const latestUrl = latestUrlByEventId[eventId];
      setPinnedUrls((prev) => replacePinnedSnapshotUrl(prev, eventId, latestUrl));
    },
    [latestUrlByEventId],
  );

  // 물음표 안내 팝오버 바깥 클릭 닫기
  useEffect(() => {
    if (!infoOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (infoAnchorRef.current && !infoAnchorRef.current.contains(e.target as Node)) {
        setInfoOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [infoOpen]);

  const closeExpandModal = useCallback(() => {
    setExpandedCameraId(null);
    restoreFocusSafely(expandReturnFocusRef.current);
    expandReturnFocusRef.current = null;
  }, []);

  const closeLightbox = useCallback(() => {
    setLightboxEventId(null);
    restoreFocusSafely(lightboxReturnFocusRef.current);
    lightboxReturnFocusRef.current = null;
  }, []);

  const handleOpenLightbox = useCallback(
    (ev: UnifiedLiveEvent, _imgUrl: string, triggerEl: HTMLElement | null) => {
      lightboxReturnFocusRef.current = triggerEl;
      setLightboxEventId(ev.event_id);
    },
    [],
  );

  const handleViewCameraFromLightbox = useCallback((cameraId: string) => {
    setSelectedCameraId(cameraId);
    setLightboxEventId(null);
    lightboxReturnFocusRef.current = null;
  }, []);

  const handleOpenExpand = useCallback((cameraId: string, triggerEl: HTMLElement | null) => {
    expandReturnFocusRef.current = triggerEl;
    setExpandedCameraId(cameraId);
  }, []);

  // 확대 모달 / 물음표 팝오버 Esc 닫기 (라이트박스는 자체 Esc 처리)
  useEffect(() => {
    if (lightboxEventId || (!expandedCameraId && !infoOpen)) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (expandedCameraId) {
          closeExpandModal();
        } else if (infoOpen) {
          setInfoOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxEventId, expandedCameraId, infoOpen, closeExpandModal]);

  // 카메라 전체 화면 모달 열림 시 스크롤 잠금 및 닫기 버튼 초점 이동
  useEffect(() => {
    if (!expandedCameraId) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    expandCloseBtnRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [expandedCameraId]);

  const handlePlayerEnded = useCallback(
    (cameraId: string) => {
      setPlaybackUrlMap((prev) => ({ ...prev, [cameraId]: null }));
      setPlayerEndedWaitMap((prev) => ({ ...prev, [cameraId]: true }));
      void loadStatusForCamera(cameraId);
    },
    [loadStatusForCamera],
  );

  const handleRetryCamera = useCallback(
    (cameraId: string) => {
      setStatusErrorMap((prev) => ({ ...prev, [cameraId]: false }));
      setUnknownCameraMap((prev) => ({ ...prev, [cameraId]: false }));
      setPlayerEndedWaitMap((prev) => ({ ...prev, [cameraId]: false }));
      void loadStatusForCamera(cameraId);
      void loadEventsForCamera(cameraId);
    },
    [loadStatusForCamera, loadEventsForCamera],
  );

  // 메인 1대 + 오른쪽 작은 2대(서버 순서를 유지하며 메인만 분리)
  const mainCamera = useMemo(() => {
    if (cameras.length === 0) return null;
    return cameras.find((c) => c.id === selectedCameraId) ?? cameras[0];
  }, [cameras, selectedCameraId]);

  const secondaryCameras = useMemo(() => {
    if (!mainCamera) return [];
    return cameras.filter((c) => c.id !== mainCamera.id);
  }, [cameras, mainCamera]);

  const expandedCamera = useMemo(
    () => cameras.find((c) => c.id === expandedCameraId) ?? null,
    [cameras, expandedCameraId],
  );

  const modelName = useMemo(
    () => pickModelName(statusMap as Record<string, LiveStatus | undefined>, cameras),
    [statusMap, cameras],
  );

  const liveBroadcastingCount = useMemo(
    () =>
      cameras.filter(
        (c) => displayStateMap[c.id] === "live" && Boolean(statusMap[c.id]?.broadcasting),
      ).length,
    [cameras, displayStateMap, statusMap],
  );

  const totalViewers = useMemo(() => {
    let sum = 0;
    let hasAny = false;
    for (const cam of cameras) {
      const v = statusMap[cam.id]?.viewers;
      if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
        sum += Math.floor(v);
        hasAny = true;
      }
    }
    return hasAny ? sum : null;
  }, [cameras, statusMap]);

  return (
    <section
      className={styles.monitorSection}
      data-tour="cctv-live-monitor"
      data-testid="smoke-live-monitor"
      aria-label="CCTV 실시간 연기 분석"
    >
      {/* ── 상단 바: 제목 + 물음표 안내 팝오버 · 오른쪽 끝 LIVE 송출 요약 ── */}
      <header className={styles.monitorHeader}>
        <div className={styles.titleGroup} ref={infoAnchorRef}>
          <h2 className={styles.monitorTitle}>CCTV · 실시간 연기 분석</h2>
          <button
            type="button"
            className={styles.helpBtn}
            onClick={() => setInfoOpen((prev) => !prev)}
            aria-label="CCTV 실시간 연기 분석 안내"
            aria-expanded={infoOpen}
            aria-haspopup="dialog"
            title="이 화면은 한국 굴뚝이 아닙니다. 네덜란드 Tata Steel 공개 라이브 연구 시연 안내 보기"
          >
            ?
          </button>

          {infoOpen && (
            <div
              className={styles.helpPopover}
              role="dialog"
              aria-label="실시간 연기 분석 안내"
              data-testid="cctv-help-popover"
            >
              <p className={styles.helpLead}>이 화면은 한국 굴뚝이 아닙니다.</p>
              <p className={styles.helpBody}>
                네덜란드 IJmuiden(에이마위던)의 Tata Steel 제철소를 시민 단체 FrisseWind가 공개
                라이브로 비추는 영상입니다.
              </p>
              <p className={styles.helpBody}>
                이 영상을 실시간으로 받아 AI(YOLO)로 연기처럼 보이는 영역을 찾아 표시하고, 일정
                크기 이상이 이어지면 &ldquo;연기 감지&rdquo;로 기록합니다.
              </p>
              <ul className={styles.helpList}>
                <li>면적 %는 화면에서 연기로 보이는 비율이며 배출 농도나 법정 기준과 무관합니다.</li>
                <li>
                  흰 수증기는 연기로 보지 않도록 학습해, 회색·갈색 같은 <strong>유색 연기</strong>에만
                  반응합니다. (학습에 쓴 카메라 기준 수증기 오인 약 2%)
                </li>
                <li>국내 굴뚝 관제(TMS 측정값)와는 연결되지 않습니다.</li>
              </ul>
              {modelName && (
                <p className={styles.helpModelMeta} data-testid="cctv-help-model">
                  분석 모델: {modelName}
                </p>
              )}
            </div>
          )}
        </div>

        {camerasState === "ready" && (
          <div
            className={styles.headerLiveSummary}
            data-live={liveBroadcastingCount > 0 ? "true" : "false"}
            data-testid="cctv-live-summary"
          >
            {liveBroadcastingCount > 0 ? (
              <>
                <span className={styles.liveRedDot} aria-hidden="true" />
                <span className={styles.headerLiveWord}>LIVE</span>
                <span className={styles.headerLiveCount}>
                  {cameras.length}대 중 {liveBroadcastingCount}대 송출 중
                </span>
              </>
            ) : (
              <>
                <span className={styles.preparingGrayDot} aria-hidden="true" />
                <span className={styles.headerStandbyText}>송출 대기</span>
              </>
            )}
            {totalViewers !== null && (
              <span
                className={styles.headerViewers}
                title="카메라별 보는 화면 수의 합"
                aria-label={`카메라별 보는 화면 수의 합 ${totalViewers}개`}
                data-testid="cctv-total-viewers"
              >
                <svg
                  className={styles.eyeIcon}
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                <span className={styles.headerViewersLabel}>전체 시청</span>
                <strong className={styles.headerViewersNum}>{totalViewers}</strong>
              </span>
            )}
          </div>
        )}
      </header>

      {/* ── 503 시연 준비 중 / 카메라 목록 로드 실패 / 로딩 상태 ── */}
      {camerasState === "not_configured" && (
        <div
          className={styles.stateNoticePanel}
          data-state="not-configured"
          data-tour="cctv-main-video"
          role="status"
        >
          <p className={styles.stateNoticeTitle}>시연 준비 중</p>
          <p className={styles.stateNoticeSub}>
            실시간 연기 분석 카메라가 아직 연결되지 않았습니다. 환경 구성이 끝나면 자동으로
            표시됩니다.
          </p>
        </div>
      )}

      {camerasState === "error" && (
        <div
          className={styles.stateNoticePanel}
          data-state="error"
          data-tour="cctv-main-video"
          role="alert"
        >
          <p className={styles.stateNoticeTitle}>카메라 목록을 불러오지 못했습니다</p>
          <p className={styles.stateNoticeSub}>잠시 뒤 다시 시도해 주세요.</p>
          <button type="button" className={styles.retryBtn} onClick={() => void loadCameras()}>
            재시도
          </button>
        </div>
      )}

      {camerasState === "loading" && (
        <div
          className={styles.stateNoticePanel}
          data-state="loading"
          data-tour="cctv-main-video"
          role="status"
        >
          <div className={styles.preparingBarTrack} aria-hidden="true">
            <div className={styles.preparingBarFill} />
          </div>
          <p className={styles.stateNoticeTitle}>카메라 목록 불러오는 중</p>
        </div>
      )}

      {/* ── 본문: 왼쪽 큰 메인 1대 + 가로 전체 5분 그래프 + 아래 작은 2대 / 오른쪽 연기 감지 기록 ── */}
      {camerasState === "ready" && (
        <div className={styles.wallLayout} data-testid="cctv-wall-layout">
          <div className={styles.wallMainCol}>
            {!mainCamera ? (
              <div className={styles.stateNoticePanel} data-tour="cctv-main-video" role="status">
                <p className={styles.stateNoticeTitle}>표시할 카메라가 없습니다</p>
              </div>
            ) : (
              <>
                <div
                  className={styles.mainStageWrap}
                  data-testid="main-camera-slot"
                  data-tour="cctv-main-video"
                >
                  <CameraTile
                    key={mainCamera.id}
                    camera={mainCamera}
                    variant="main"
                    status={statusMap[mainCamera.id] ?? null}
                    displayState={displayStateMap[mainCamera.id] ?? "preparing"}
                    unknownCamera={Boolean(unknownCameraMap[mainCamera.id])}
                    playbackUrl={playbackUrlMap[mainCamera.id] ?? null}
                    visible={Boolean(visibleMap[mainCamera.id])}
                    expandedActive={expandedCameraId === mainCamera.id}
                    preview={preview}
                    onSelect={() => setSelectedCameraId(mainCamera.id)}
                    onExpand={(el) => handleOpenExpand(mainCamera.id, el)}
                    onRetry={() => handleRetryCamera(mainCamera.id)}
                    onPlayerEnded={() => handlePlayerEnded(mainCamera.id)}
                    tileRef={(el) => registerTileRef(mainCamera.id, el)}
                  />
                </div>

                <LiveAreaChart
                  cameraName={mainCamera.name}
                  points={seriesByCamera[mainCamera.id] ?? []}
                  currentArea={statusMap[mainCamera.id]?.area}
                  active={Boolean(statusMap[mainCamera.id]?.active)}
                />

                {secondaryCameras.length > 0 && (
                  <div className={styles.secondaryGrid} data-testid="secondary-cameras-grid">
                    {secondaryCameras.map((cam) => (
                      <CameraTile
                        key={cam.id}
                        camera={cam}
                        variant="secondary"
                        status={statusMap[cam.id] ?? null}
                        displayState={displayStateMap[cam.id] ?? "preparing"}
                        unknownCamera={Boolean(unknownCameraMap[cam.id])}
                        playbackUrl={playbackUrlMap[cam.id] ?? null}
                        visible={Boolean(visibleMap[cam.id])}
                        expandedActive={expandedCameraId === cam.id}
                        preview={preview}
                        onSelect={() => setSelectedCameraId(cam.id)}
                        onExpand={(el) => handleOpenExpand(cam.id, el)}
                        onRetry={() => handleRetryCamera(cam.id)}
                        onPlayerEnded={() => handlePlayerEnded(cam.id)}
                        tileRef={(el) => registerTileRef(cam.id, el)}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div className={styles.logRail}>
            <UnifiedAlertLog
              events={unifiedEvents}
              pinnedUrls={pinnedUrls}
              newEventIds={newEventIds}
              selectedCameraId={mainCamera?.id ?? null}
              cameraCount={cameras.length}
              onSelectCamera={(camId) => setSelectedCameraId(camId)}
              onOpenLightbox={handleOpenLightbox}
              onSnapshotError={handleSnapshotError}
            />
          </div>
        </div>
      )}

      {/* ── 카메라 전체 화면(확대) 모달 (44×44 ✕ 닫기 · Esc · 바깥 클릭 · 포커스 복귀) ── */}
      {expandedCamera && (
        <div
          className={styles.lightboxBackdrop}
          data-testid="expand-camera-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeExpandModal();
          }}
        >
          <div
            className={styles.expandDialog}
            role="dialog"
            aria-modal="true"
            aria-label={`${expandedCamera.name} 전체 화면`}
          >
            <div className={styles.lightboxHead}>
              <div className={styles.expandHeadLeft}>
                <strong className={styles.expandTitle}>{expandedCamera.name}</strong>
                {displayStateMap[expandedCamera.id] === "live" &&
                  Boolean(statusMap[expandedCamera.id]?.broadcasting) && (
                    <span className={styles.livePillInline}>
                      <span className={styles.liveRedDot} aria-hidden="true" />
                      <span>LIVE</span>
                    </span>
                  )}
                {statusMap[expandedCamera.id]?.active && (
                  <span className={styles.smokeAlarmBadge}>연기 감지</span>
                )}
                <span className={styles.monoText}>
                  {formatAreaPercent(statusMap[expandedCamera.id]?.area)}
                </span>
              </div>
              <button
                ref={expandCloseBtnRef}
                type="button"
                className={styles.modalIconCloseBtn}
                onClick={closeExpandModal}
                aria-label="전체 화면 닫기"
                title="닫기 (Esc)"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div
              className={styles.expandVideoStage}
              data-state={displayStateMap[expandedCamera.id] ?? "preparing"}
            >
              {displayStateMap[expandedCamera.id] === "live" ? (
                <LivePlayer
                  src={
                    preview || playbackUrlMap[expandedCamera.id] === ""
                      ? null
                      : playbackUrlMap[expandedCamera.id] ?? null
                  }
                  onEnded={() => handlePlayerEnded(expandedCamera.id)}
                  paused={false}
                  cameraName={expandedCamera.name}
                />
              ) : displayStateMap[expandedCamera.id] === "paused" ? (
                <div className={styles.videoOverlayState} data-state="paused" role="status">
                  <span className={styles.pausedIcon} aria-hidden="true">
                    ⏸
                  </span>
                  <p className={styles.videoStateTitle}>제공자 측 방송 준비 전</p>
                  <p className={styles.videoStateSub}>
                    {statusMap[expandedCamera.id]?.at
                      ? `마지막 송출 ${formatKstHm(statusMap[expandedCamera.id]?.at)} · 제공자 측에서 아직 방송을 켜지 않았습니다.`
                      : "제공자 측에서 아직 방송을 켜지 않았습니다. 방송이 시작되면 자동으로 연결됩니다."}
                  </p>
                </div>
              ) : displayStateMap[expandedCamera.id] === "error" ? (
                <div className={styles.videoOverlayState} data-state="error" role="alert">
                  <p className={styles.videoStateTitle}>연결 실패 · 잠시 뒤 다시 시도</p>
                </div>
              ) : (
                <div className={styles.videoOverlayState} data-state="preparing" role="status">
                  <div className={styles.preparingBarTrack} aria-hidden="true">
                    <div className={styles.preparingBarFill} />
                  </div>
                  <p className={styles.videoStateTitle}>송출 준비 중</p>
                  <p className={styles.videoStateSub}>보통 20초 안팎이면 영상이 시작됩니다.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── 경보 사진 확대 라이트박스 ── */}
      {lightboxEventId && photoItems.length > 0 && (
        <SnapshotLightbox
          items={photoItems}
          currentEventId={lightboxEventId}
          onNavigate={setLightboxEventId}
          onViewCamera={handleViewCameraFromLightbox}
          onSnapshotError={handleSnapshotError}
          onClose={closeLightbox}
        />
      )}
    </section>
  );
}
