// 카메라 상세 화면 (모달이 아닌 페이지 안 전환).
// 안정적인 재생·일시정지·프레임 이동·타임라인 탐색 + N=3 확정 연기 구간 상세 지표 + 이벤트 로그.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CameraCanvas from "./CameraCanvas";
import {
  buildEpisodeEvents,
  computeAreaPct,
  DEFAULT_SMOKE_CONF,
  extractEpisodes,
  filterBoxes,
  formatAreaPct,
  formatEndedBy,
  formatEventSummary,
  formatTimePrecise,
  getFrameAtTime,
  getFrameIndexAtTime,
  getStatusAtTime,
  summarizeVideo,
  wrapVideoTime,
} from "./smokeLogic";
import SmokeTimelineChart from "./SmokeTimelineChart";
import type { Camera } from "./types";
import styles from "./SmokeWallView.module.css";

interface CameraDetailViewProps {
  camera: Camera;
  /** 상세 진입 시 최초 1회만 사용하는 시작 시각(초) */
  initialTimeSec: number;
  /** 이벤트 로그/구간 클릭 진입 시 즉시 정지 상태로 열지 여부 */
  initialPaused?: boolean;
  reducedMotion: boolean;
  onBack: () => void;
}

const SPEEDS = [0.5, 1, 2] as const;

export default function CameraDetailView({
  camera,
  initialTimeSec,
  initialPaused = false,
  reducedMotion,
  onBack,
}: CameraDetailViewProps) {
  const { video } = camera;
  const [currentTime, setCurrentTime] = useState(() => wrapVideoTime(initialTimeSec, video.duration));
  const [playing, setPlaying] = useState(() => !initialPaused);
  const [scrubbing, setScrubbing] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [showBoxes, setShowBoxes] = useState(true);
  const [selectedEpIdx, setSelectedEpIdx] = useState<number>(0);

  const lastTickRef = useRef<number | null>(null);
  const playingRef = useRef(playing);
  playingRef.current = playing;

  // Esc 키로 전체 카메라 복귀 + Space 재생/일시정지
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === "Escape") {
        e.preventDefault();
        onBack();
        return;
      }
      if (e.key === " " && tag !== "INPUT" && tag !== "BUTTON" && tag !== "TEXTAREA") {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  // 독립 재생 루프: playing이 true이고 타임라인 드래그 중이 아닐 때만 안정적으로 단조 증가한다
  useEffect(() => {
    if (!playing || scrubbing) {
      lastTickRef.current = null;
      return;
    }
    lastTickRef.current = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const prev = lastTickRef.current ?? now;
      lastTickRef.current = now;
      const dt = Math.min(0.2, (now - prev) / 1000) * speed;
      setCurrentTime((t) => wrapVideoTime(t + dt, video.duration));
    }, 50);
    return () => window.clearInterval(id);
  }, [playing, scrubbing, speed, video.duration]);

  const episodes = useMemo(() => extractEpisodes(video, DEFAULT_SMOKE_CONF), [video]);
  const events = useMemo(
    () => buildEpisodeEvents(camera.camera_id, camera.name, episodes),
    [camera.camera_id, camera.name, episodes],
  );
  const summary = useMemo(() => summarizeVideo(video, DEFAULT_SMOKE_CONF), [video]);

  const frame = useMemo(() => getFrameAtTime(video, currentTime), [video, currentTime]);
  const frameIdx = useMemo(() => getFrameIndexAtTime(video, currentTime), [video, currentTime]);
  const keptBoxes = useMemo(() => filterBoxes(frame.boxes, DEFAULT_SMOKE_CONF), [frame.boxes]);
  const areaPct = useMemo(() => computeAreaPct(keptBoxes), [keptBoxes]);
  const { status, episode: activeEpisode } = useMemo(
    () => getStatusAtTime(episodes, currentTime, keptBoxes.length > 0),
    [episodes, currentTime, keptBoxes.length],
  );

  // 현재 재생 중인 구간이 있으면 그 구간을, 아니면 사용자가 선택한 구간(또는 첫 구간)을 안정적으로 표시
  const displayedEpisode = useMemo(() => {
    if (activeEpisode) return activeEpisode;
    if (episodes.length === 0) return null;
    const safeIdx = Math.max(0, Math.min(episodes.length - 1, selectedEpIdx));
    return episodes[safeIdx];
  }, [activeEpisode, episodes, selectedEpIdx]);

  const displayedEpIdx = displayedEpisode
    ? Math.max(0, episodes.findIndex((e) => e.id === displayedEpisode.id))
    : 0;

  const togglePlay = useCallback(() => {
    setPlaying((p) => !p);
  }, []);

  const stepFrame = useCallback(
    (delta: number) => {
      setPlaying(false);
      const stepSec = 1 / Math.max(1, video.fps);
      setCurrentTime((t) => {
        const currentIdx = Math.round(t / stepSec);
        const nextIdx = Math.max(0, Math.min(video.frames.length - 1, currentIdx + delta));
        return Number((nextIdx * stepSec).toFixed(2));
      });
    },
    [video.fps, video.frames.length],
  );

  const handleSeek = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(video.duration, Number(sec.toFixed(2))));
      setCurrentTime(clamped);
    },
    [video.duration],
  );

  const handleJumpToEvent = useCallback(
    (sec: number, epId?: string) => {
      setPlaying(false);
      setCurrentTime(Math.max(0, Math.min(video.duration, Number(sec.toFixed(2)))));
      if (epId) {
        const idx = episodes.findIndex((e) => e.id === epId);
        if (idx >= 0) setSelectedEpIdx(idx);
      }
    },
    [episodes, video.duration],
  );

  const statusLabel =
    status === "confirmed"
      ? "연기 감지 확정"
      : status === "pending"
        ? "확정 대기 (N=3)"
        : "감지 없음";

  const statusDataAttr = status === "confirmed" ? "detected" : status === "pending" ? "pending" : "clear";

  return (
    <div className={styles.page} data-testid="smoke-detail-view">
      {/* 상단 돌아가기 & 카메라 정보 바 (신뢰도 임계값 제거) */}
      <div className={styles.detailTopBar}>
        <div className={styles.detailBackGroup}>
          <button
            type="button"
            className={styles.backBtn}
            onClick={onBack}
            title="전체 카메라로 돌아가기 (Esc)"
          >
            ← 전체 카메라
          </button>
          <div>
            <h2 className={styles.detailHeading}>
              {camera.camera_id} · {camera.name}
            </h2>
            <div className={styles.detailSubtitle}>{video.title}</div>
          </div>
        </div>

        <div className={styles.topRight}>
          <span className={styles.summaryStat}>
            확정 구간 <strong>{summary.episodeCount}건</strong> · 총 연기{" "}
            <strong>{summary.totalSmokeSec.toFixed(1)}초</strong>
          </span>
          <span className={styles.demoBadge}>N=3 연속 확정</span>
        </div>
      </div>

      {/* 본문 7:3 분할 */}
      <div className={styles.detailStage}>
        {/* 왼쪽 큰 영상 플레이어 (7) */}
        <section className={styles.playerCard} aria-label="영상 플레이어">
          <div className={styles.playerViewport}>
            <div className={styles.camCanvasLayer}>
              <CameraCanvas
                sceneVariant={camera.scene_variant}
                currentTime={currentTime}
                boxes={keptBoxes}
                showBoxes={showBoxes}
                videoUrl={video.video_url}
                large
                reducedMotion={reducedMotion}
              />
            </div>

            {status === "confirmed" && <span className={styles.scanSweep} aria-hidden="true" />}

            <div className={styles.tileTopHud}>
              <span className={styles.tileTitle}>
                <span className={styles.tileTitleCode}>{camera.camera_id}</span> · {camera.name}
              </span>
              <span className={styles.statusBadge} data-state={statusDataAttr}>
                <span className={status === "confirmed" ? styles.statusGlyphPulse : undefined} aria-hidden="true">
                  {status === "confirmed" ? "⚠" : status === "pending" ? "●" : "—"}
                </span>
                <span>{statusLabel}</span>
              </span>
            </div>
          </div>

          <div className={styles.playerControls}>
            <div className={styles.ctrlGroup}>
              <button
                type="button"
                className={`${styles.ctrlBtn} ${styles.ctrlBtnPrimary}`}
                data-testid="detail-play-toggle"
                aria-pressed={!playing}
                onClick={togglePlay}
              >
                {playing ? "❚❚ 일시정지" : "▶ 재생"}
              </button>

              <button
                type="button"
                className={styles.ctrlBtn}
                onClick={() => stepFrame(-1)}
                aria-label="이전 프레임으로 이동"
              >
                ◀ -1프레임
              </button>
              <button
                type="button"
                className={styles.ctrlBtn}
                onClick={() => stepFrame(1)}
                aria-label="다음 프레임으로 이동"
              >
                +1프레임 ▶
              </button>

              <div className={styles.speedGroup} role="group" aria-label="재생 속도">
                {SPEEDS.map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    className={styles.speedBtn}
                    aria-pressed={speed === sp}
                    onClick={() => setSpeed(sp)}
                  >
                    {sp}x
                  </button>
                ))}
              </div>

              <button
                type="button"
                className={styles.ctrlBtn}
                aria-pressed={showBoxes}
                onClick={() => setShowBoxes((v) => !v)}
              >
                {showBoxes ? "상자 표시 켜짐" : "상자 표시 꺼짐"}
              </button>
            </div>

            <div className={styles.timeReadout} data-testid="detail-time-readout">
              <strong>{formatTimePrecise(currentTime)}</strong> / {formatTimePrecise(video.duration)} · 프레임{" "}
              {frameIdx + 1}/{video.frames.length}
            </div>
          </div>
        </section>

        {/* 오른쪽 분석 패널 (3) — 높이가 재생 중 흔들리지 않도록 고정 구조 유지 */}
        <aside className={styles.detailSide} aria-label="현재 프레임 및 연기 구간 상세">
          {/* 1. 현재 프레임 상태 */}
          <section className={styles.sideCard} aria-label="현재 프레임 상태">
            <div className={styles.frameStatusBanner} data-state={statusDataAttr}>
              <span className={styles.frameStatusLabel}>
                <span aria-hidden="true">
                  {status === "confirmed" ? "⚠" : status === "pending" ? "●" : "○"}
                </span>
                <span>{statusLabel}</span>
              </span>
              <span className={styles.frameIdxTag}>{formatTimePrecise(currentTime)}</span>
            </div>

            <div className={styles.metricGrid3}>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>연기 덩어리</span>
                <span className={styles.metricValue} data-accent={keptBoxes.length > 0 ? "true" : undefined}>
                  {keptBoxes.length}개
                </span>
              </div>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>현재 면적</span>
                <span className={styles.metricValue} data-accent={areaPct > 0 ? "true" : undefined}>
                  {formatAreaPct(areaPct, 2)}
                </span>
              </div>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>누적 면적×시간</span>
                <span className={styles.metricValue}>{summary.totalAreaIntegral.toFixed(1)}</span>
              </div>
            </div>
          </section>

          {/* 2. 연기 구간 상세 지표 (요청된 모든 파이프라인 필드) */}
          <section className={styles.sideCard} aria-label="연기 구간 상세 지표">
            <div className={styles.sideCardHeadRow}>
              <h3 className={styles.panelHeadingSm}>연기 구간 지표</h3>
              {episodes.length > 1 && (
                <div className={styles.epTabGroup} role="group" aria-label="연기 구간 선택">
                  {episodes.map((ep, idx) => (
                    <button
                      key={ep.id}
                      type="button"
                      className={styles.epTabBtn}
                      aria-pressed={displayedEpIdx === idx}
                      onClick={() => {
                        setSelectedEpIdx(idx);
                        handleJumpToEvent(ep.confirmed_at, ep.id);
                      }}
                    >
                      구간 {idx + 1}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className={styles.metricGrid2}>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>연기 감지 확정</span>
                <span className={styles.metricValueSm} data-accent={displayedEpisode ? "true" : undefined}>
                  {displayedEpisode ? formatTimePrecise(displayedEpisode.confirmed_at) : "—"}
                </span>
              </div>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>실제 시작 (N=3)</span>
                <span className={styles.metricValueSm}>
                  {displayedEpisode ? formatTimePrecise(displayedEpisode.start) : "—"}
                </span>
              </div>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>연기 종료 · 사유</span>
                <span className={styles.metricValueSm}>
                  {displayedEpisode
                    ? `${formatTimePrecise(displayedEpisode.end)} · ${formatEndedBy(displayedEpisode.ended_by)}`
                    : "—"}
                </span>
              </div>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>지속 시간</span>
                <span className={styles.metricValueSm}>
                  {displayedEpisode ? `${displayedEpisode.duration.toFixed(1)}초` : "—"}
                </span>
              </div>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>최대 면적 · 시각</span>
                <span className={styles.metricValueSm} data-accent={displayedEpisode ? "true" : undefined}>
                  {displayedEpisode
                    ? `${formatAreaPct(displayedEpisode.max_area, 2)} (${formatTimePrecise(displayedEpisode.peak_time)})`
                    : "—"}
                </span>
              </div>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>평균 면적</span>
                <span className={styles.metricValueSm}>
                  {displayedEpisode ? formatAreaPct(displayedEpisode.mean_area, 1) : "—"}
                </span>
              </div>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>면적×시간 (배출 지표)</span>
                <span className={styles.metricValueSm}>
                  {displayedEpisode ? `${displayedEpisode.area_integral.toFixed(1)} %·초` : "—"}
                </span>
              </div>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>성장 속도</span>
                <span className={styles.metricValueSm} data-accent={displayedEpisode ? "true" : undefined}>
                  {displayedEpisode ? `+${displayedEpisode.growth_rate.toFixed(2)}%/초` : "—"}
                </span>
              </div>
            </div>
          </section>

          {/* 3. 이 카메라 이벤트 로그 */}
          <section className={`${styles.sideCard} ${styles.sideCardGrow}`} aria-label="카메라 이벤트 로그">
            <div className={styles.sideCardHeadRow}>
              <h3 className={styles.panelHeadingSm}>이벤트 로그</h3>
              <span className={styles.logMeta}>{events.length}건</span>
            </div>

            {events.length === 0 ? (
              <p className={styles.segmentEmpty}>확정된 연기 감지 이벤트가 없습니다.</p>
            ) : (
              <div className={styles.detailEventList} role="list">
                {events.map((ev) => {
                  const isNear = Math.abs(currentTime - ev.t) < 0.35;
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      role="listitem"
                      className={styles.detailEventRow}
                      data-kind={ev.kind}
                      data-active={isNear ? "true" : undefined}
                      onClick={() => handleJumpToEvent(ev.t, ev.episodeId)}
                    >
                      <span className={styles.detailEventTime}>{formatTimePrecise(ev.t)}</span>
                      <span className={styles.detailEventText}>
                        {ev.kind === "confirmed" && (
                          <span className={styles.logWarnIcon} aria-hidden="true">⚠ </span>
                        )}
                        {formatEventSummary(ev)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </aside>
      </div>

      {/* 아래 타임라인 차트 (전체 폭 · 흔들림 없는 고정 높이) */}
      <SmokeTimelineChart
        video={video}
        currentTime={currentTime}
        episodes={episodes}
        onSeek={handleSeek}
        onScrubStart={() => setScrubbing(true)}
        onScrubEnd={() => setScrubbing(false)}
      />

      {/* 하단 모델·출처 메타 정보 */}
      <footer className={styles.modelFooter}>
        <span>
          감지 방식 <strong>{video.model.name} ({video.model.version})</strong> · 분석{" "}
          <strong>{video.fps.toFixed(1)} FPS</strong>
        </span>
        <span>
          출처 <strong>{video.source}</strong>
          {video.license ? ` · ${video.license}` : ""}
        </span>
      </footer>
    </div>
  );
}
