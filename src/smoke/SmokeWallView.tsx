// 메인 CCTV 모니터 벽 ("CCTV" 탭).
// 3대 카메라(CAM 01~03) 모니터 + 확정 연기 구간 분석 표(confirmed_at, start, end/ended_by, duration,
// max_area/peak_time, mean_area/area_integral, growth_rate) + 구조화 이벤트 로그.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { fetchSmokeCameras } from "./api";
import CameraCanvas from "./CameraCanvas";
import CameraDetailView from "./CameraDetailView";
import {
  buildEpisodeEvents,
  computeAreaPct,
  DEFAULT_SMOKE_CONF,
  extractEpisodes,
  filterBoxes,
  formatAreaPct,
  formatDemoClock,
  formatEndedBy,
  formatEventSummary,
  formatTimePrecise,
  getFrameAtTime,
  getStatusAtTime,
  recentAreaHistory,
  wrapVideoTime,
} from "./smokeLogic";
import type { Camera, SmokeEpisode, SmokeTimelineEvent } from "./types";
import styles from "./SmokeWallView.module.css";

interface SelectedDetail {
  cameraId: string;
  startSec: number;
  startPaused: boolean;
  openKey: number;
}

/** 30초 미니 스파크라인 SVG */
function MiniSparkline({ values, active }: { values: ReadonlyArray<number>; active: boolean }) {
  const maxV = Math.max(12, ...values);
  const w = 78;
  const h = 22;
  const pts = values
    .map((v, i) => {
      const x = (i / Math.max(1, values.length - 1)) * w;
      const y = h - 2 - (Math.min(maxV, Math.max(0, v)) / maxV) * (h - 5);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={styles.sparkSvg} aria-hidden="true">
      <line x1="0" x2={w} y1={h - 2} y2={h - 2} stroke="rgba(148, 163, 184, 0.2)" strokeWidth="1" />
      <polyline
        fill="none"
        stroke={active ? "#fb923c" : "#64748b"}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

export default function SmokeWallView() {
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<SelectedDetail | null>(null);
  const [cameraFilter, setCameraFilter] = useState<string>("ALL");
  const [wallPlaying, setWallPlaying] = useState<boolean>(true);
  const [elapsedSec, setElapsedSec] = useState<number>(0);

  const baseClockMsRef = useRef<number>(Date.now());
  const openSeqRef = useRef<number>(0);
  const lastWallTickRef = useRef<number | null>(null);

  const reducedMotion = useMemo(() => {
    if (typeof window === "undefined") return false;
    const osReduced = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    const appOff = document.documentElement.getAttribute("data-effects") === "off";
    return osReduced || appOff;
  }, []);

  // 데이터 로드 (3대 카메라)
  useEffect(() => {
    let alive = true;
    fetchSmokeCameras()
      .then((list) => {
        if (alive) setCameras(list.slice(0, 3));
      })
      .catch(() => {
        if (alive) setCameras([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  // 관제 벽 재생 틱: 상세 화면을 열었거나 일시정지 중에는 완전히 멈춰 불필요한 렌더·시간 튐을 차단한다
  useEffect(() => {
    if (!wallPlaying || selectedDetail !== null) {
      lastWallTickRef.current = null;
      return;
    }
    lastWallTickRef.current = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const prev = lastWallTickRef.current ?? now;
      lastWallTickRef.current = now;
      const dt = Math.min(0.4, (now - prev) / 1000);
      setElapsedSec((s) => s + dt);
    }, 200);
    return () => window.clearInterval(id);
  }, [wallPlaying, selectedDetail]);

  // 카메라별 N=3 확정 에피소드 및 이벤트 로그 사전 계산
  const cameraAnalysis = useMemo(() => {
    return cameras.map((cam) => {
      const episodes = extractEpisodes(cam.video, DEFAULT_SMOKE_CONF);
      const events = buildEpisodeEvents(cam.camera_id, cam.name, episodes);
      return { cam, episodes, events };
    });
  }, [cameras]);

  // 카메라별 현재 프레임 상태
  const cameraStates = useMemo(() => {
    return cameraAnalysis.map(({ cam, episodes, events }) => {
      const t = wrapVideoTime(cam.initial_offset_sec + elapsedSec, cam.video.duration);
      const frame = getFrameAtTime(cam.video, t);
      const boxes = filterBoxes(frame.boxes, DEFAULT_SMOKE_CONF);
      const areaPct = computeAreaPct(boxes);
      const { status, episode } = getStatusAtTime(episodes, t, boxes.length > 0);
      const sparkValues = recentAreaHistory(cam.video, t, DEFAULT_SMOKE_CONF, 25, 24);
      return { cam, t, boxes, areaPct, status, episode, episodes, events, sparkValues };
    });
  }, [cameraAnalysis, elapsedSec]);

  // 필터링된 에피소드 & 이벤트 목록
  const filteredEpisodes = useMemo(() => {
    const rows: Array<{ cameraId: string; cameraName: string; ep: SmokeEpisode }> = [];
    for (const { cam, episodes } of cameraAnalysis) {
      if (cameraFilter !== "ALL" && cam.camera_id !== cameraFilter) continue;
      for (const ep of episodes) {
        rows.push({ cameraId: cam.camera_id, cameraName: cam.name, ep });
      }
    }
    return rows;
  }, [cameraAnalysis, cameraFilter]);

  const filteredEvents = useMemo(() => {
    const out: SmokeTimelineEvent[] = [];
    for (const { cam, events } of cameraAnalysis) {
      if (cameraFilter !== "ALL" && cam.camera_id !== cameraFilter) continue;
      out.push(...events);
    }
    return out;
  }, [cameraAnalysis, cameraFilter]);

  const confirmedCount = useMemo(
    () => cameraStates.filter((s) => s.status === "confirmed").length,
    [cameraStates],
  );

  const demoClockText = formatDemoClock(baseClockMsRef.current + Math.floor(elapsedSec) * 1000);

  const openCameraDetail = (cameraId: string, startSec: number, startPaused = false) => {
    openSeqRef.current += 1;
    setSelectedDetail({
      cameraId,
      startSec,
      startPaused,
      openKey: openSeqRef.current,
    });
  };

  // 선택된 카메라 상세 화면 (frozen initialTimeSec 전달 → 틱 간섭 0%)
  const selectedCam = selectedDetail
    ? cameras.find((c) => c.camera_id === selectedDetail.cameraId) ?? null
    : null;

  if (selectedDetail && selectedCam) {
    return (
      <CameraDetailView
        key={`${selectedCam.camera_id}-${selectedDetail.openKey}`}
        camera={selectedCam}
        initialTimeSec={selectedDetail.startSec}
        initialPaused={selectedDetail.startPaused}
        reducedMotion={reducedMotion}
        onBack={() => setSelectedDetail(null)}
      />
    );
  }

  return (
    <div className={styles.page} data-testid="smoke-wall-view">
      {/* ── 상단 관제 바 (신뢰도 임계값 제거 · 3대 관제 요약 + 벽 일시정지) ── */}
      <div className={styles.topBar}>
        <div className={styles.topLeft}>
          <span className={styles.demoBadge}>영상 연기 탐지 · N=3 연속 확정</span>
          <span className={styles.summaryStat}>
            연기 감지 확정{" "}
            <strong data-active={confirmedCount > 0 ? "true" : undefined}>
              {confirmedCount}대
            </strong>{" "}
            / {cameras.length}대
          </span>
        </div>

        <div className={styles.topRight}>
          <button
            type="button"
            className={`${styles.ctrlBtn} ${wallPlaying ? styles.ctrlBtnPrimary : ""}`}
            onClick={() => setWallPlaying((p) => !p)}
            aria-pressed={!wallPlaying}
          >
            {wallPlaying ? "❚❚ 전체 일시정지" : "▶ 전체 재생"}
          </button>

          <div className={styles.demoClockBox} aria-label={`데모 재생 시계 ${demoClockText}`}>
            <span className={styles.demoClockTag}>데모</span>
            <span className={styles.demoClockTime}>{demoClockText}</span>
          </div>
        </div>
      </div>

      {/* ── 메인 영역: 왼쪽(3대 CCTV + 확정 연기 구간 분석 표) + 오른쪽(구조화 이벤트 로그) ── */}
      <div className={styles.wallBody}>
        <div className={styles.wallMainCol}>
          {/* 3대 CCTV 모니터 행 */}
          <section className={styles.cameraGrid} data-layout="3col" aria-label="CCTV 카메라 3대">
            {cameraStates.map(({ cam, t, boxes, areaPct, status, sparkValues }, idx) => {
              const isConfirmed = status === "confirmed";
              const isPending = status === "pending";
              const statusLabel = isConfirmed
                ? "연기 감지 확정"
                : isPending
                  ? "확정 대기"
                  : "감지 없음";

              return (
                <button
                  key={cam.camera_id}
                  type="button"
                  className={styles.camTile}
                  style={{ "--tile-idx": idx } as CSSProperties}
                  data-detected={isConfirmed ? "true" : undefined}
                  data-pending={isPending ? "true" : undefined}
                  data-camera-id={cam.camera_id}
                  aria-label={`${cam.camera_id} ${cam.name}, ${statusLabel}, 면적 ${formatAreaPct(areaPct)}. 클릭하여 상세 분석 열기`}
                  onClick={() => openCameraDetail(cam.camera_id, t, false)}
                >
                  <div className={styles.camCanvasLayer}>
                    <CameraCanvas
                      sceneVariant={cam.scene_variant}
                      currentTime={t}
                      boxes={boxes}
                      showBoxes
                      videoUrl={cam.video.video_url}
                      reducedMotion={reducedMotion}
                    />
                  </div>

                  {isConfirmed && <span className={styles.scanSweep} aria-hidden="true" />}

                  <div className={styles.tileTopHud}>
                    <span className={styles.tileTitle}>
                      <span className={styles.tileTitleCode}>{cam.camera_id}</span> · {cam.name}
                    </span>
                    <span
                      className={styles.statusBadge}
                      data-state={isConfirmed ? "detected" : isPending ? "pending" : "clear"}
                    >
                      <span className={isConfirmed ? styles.statusGlyphPulse : undefined} aria-hidden="true">
                        {isConfirmed ? "⚠" : isPending ? "●" : "—"}
                      </span>
                      <span>{statusLabel}</span>
                    </span>
                  </div>

                  <div className={styles.tileBottomHud}>
                    <div className={styles.tileMetricLeft}>
                      <span className={styles.tileAreaLabel}>덩어리 {boxes.length}개</span>
                      <span className={styles.tileAreaVal} data-detected={isConfirmed ? "true" : undefined}>
                        {formatAreaPct(areaPct)}
                      </span>
                      <span className={styles.tileTime}>
                        {formatTimePrecise(t)} / {formatTimePrecise(cam.video.duration)}
                      </span>
                    </div>
                    <div className={styles.sparkWrap}>
                      <MiniSparkline values={sparkValues} active={isConfirmed || isPending} />
                    </div>
                  </div>
                </button>
              );
            })}
          </section>

          {/* 확정 연기 구간 분석 표 (요청된 모든 파이프라인 필드 표시) */}
          <section className={styles.episodeCard} aria-label="확정 연기 구간 분석">
            <div className={styles.episodeHead}>
              <div className={styles.episodeTitleGroup}>
                <h2 className={styles.panelHeading}>확정 연기 구간 분석</h2>
                <span className={styles.logMeta}>
                  {filteredEpisodes.length}개 구간 · 항목 클릭 시 해당 시각 상세 이동
                </span>
              </div>
              <div className={styles.camFilterGroup} role="group" aria-label="카메라 필터">
                <button
                  type="button"
                  className={styles.filterBtn}
                  aria-pressed={cameraFilter === "ALL"}
                  onClick={() => setCameraFilter("ALL")}
                >
                  전체
                </button>
                {cameras.map((cam) => (
                  <button
                    key={cam.camera_id}
                    type="button"
                    className={styles.filterBtn}
                    aria-pressed={cameraFilter === cam.camera_id}
                    onClick={() => setCameraFilter(cam.camera_id)}
                  >
                    {cam.camera_id}
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.episodeTableWrap}>
              <table className={styles.episodeTable}>
                <thead>
                  <tr>
                    <th scope="col">카메라</th>
                    <th scope="col">감지 확정</th>
                    <th scope="col">실제 시작</th>
                    <th scope="col">종료 · 사유</th>
                    <th scope="col">지속 시간</th>
                    <th scope="col">최대 면적 · 시각</th>
                    <th scope="col">평균 · 면적×시간</th>
                    <th scope="col">성장 속도</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEpisodes.map(({ cameraId, cameraName, ep }) => (
                    <tr
                      key={ep.id}
                      className={styles.episodeRow}
                      onClick={() => openCameraDetail(cameraId, ep.confirmed_at, true)}
                    >
                      <td>
                        <button
                          type="button"
                          className={styles.episodeRowBtn}
                          onClick={(e) => {
                            e.stopPropagation();
                            openCameraDetail(cameraId, ep.confirmed_at, true);
                          }}
                        >
                          <span className={styles.epCamCode}>{cameraId}</span>
                          <span className={styles.epCamName}>{cameraName}</span>
                        </button>
                      </td>
                      <td className={styles.epStrong}>
                        <span className={styles.epConfirmMark}>⚠ {formatTimePrecise(ep.confirmed_at)}</span>
                        <span className={styles.epSub}>
                          덩어리 {ep.confirmed_blobs}개 · {formatAreaPct(ep.confirmed_area, 1)}
                        </span>
                      </td>
                      <td>
                        <span>{formatTimePrecise(ep.start)}</span>
                        <span className={styles.epSub}>N=3 이전</span>
                      </td>
                      <td>
                        <span>{formatTimePrecise(ep.end)}</span>
                        <span
                          className={styles.epReason}
                          data-reason={ep.ended_by}
                        >
                          {formatEndedBy(ep.ended_by)}
                        </span>
                      </td>
                      <td className={styles.epStrong}>{ep.duration.toFixed(1)}초</td>
                      <td>
                        <span className={styles.epPeak}>{formatAreaPct(ep.max_area, 2)}</span>
                        <span className={styles.epSub}>{formatTimePrecise(ep.peak_time)}</span>
                      </td>
                      <td>
                        <span>평균 {formatAreaPct(ep.mean_area, 1)}</span>
                        <span className={styles.epSub}>{ep.area_integral.toFixed(1)} %·초</span>
                      </td>
                      <td className={styles.epGrowth}>+{ep.growth_rate.toFixed(2)}%/초</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* 오른쪽 패널: 구조화된 이벤트 로그 */}
        <aside className={styles.logPanel} aria-label="연기 탐지 이벤트 로그">
          <div className={styles.logHead}>
            <h2 className={styles.panelHeading}>이벤트 로그</h2>
            <span className={styles.logMeta}>
              {cameraFilter === "ALL" ? "전체 3대" : cameraFilter} · {filteredEvents.length}건
            </span>
          </div>

          <div className={styles.logList} role="list">
            {filteredEvents.length === 0 ? (
              <p className={styles.logEmpty}>기록된 연기 이벤트가 없습니다.</p>
            ) : (
              filteredEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  role="listitem"
                  className={styles.logItem}
                  data-kind={ev.kind}
                  onClick={() => openCameraDetail(ev.cameraId, ev.t, true)}
                >
                  <div className={styles.logLineTop}>
                    <span className={styles.logClock}>{formatTimePrecise(ev.t)}</span>
                    <span className={styles.logCam}>
                      {ev.cameraId} · {ev.cameraName}
                    </span>
                  </div>
                  <div className={styles.logLineBody}>
                    {ev.kind === "confirmed" && (
                      <span className={styles.logWarnIcon} aria-hidden="true">⚠ </span>
                    )}
                    <span className={styles[`logKind_${ev.kind}`]}>{formatEventSummary(ev)}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </aside>
      </div>

      {/* 하단 안내 */}
      <div className={styles.wallFootNote}>
        <span>
          공개 영상 데이터셋(Project RISE) 기반 N=3 확정 파이프라인 시연 화면입니다.
        </span>
        <span>카메라·구간·로그 클릭 시 상세 플레이어로 이동</span>
      </div>
    </div>
  );
}
