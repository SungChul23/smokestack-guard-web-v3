// 오른쪽 "연기 감지 기록" 통합 로그 패널 (최신 최대 30건).
// - 제목 오른쪽에 회색 건수("N건")만 간결하게 표시
// - 진행 중인 줄만 왼쪽에 호박색(amber) 3px 막대 표시, 줄 사이는 얇은 구분선
// - 사진이 있으면 112×63(16:9) 썸네일 + 호버 시 돋보기 아이콘, 없으면 칸 자체를 숨겨 글 영역을 넓힘
import { useState } from "react";
import { formatAreaPercent, formatDuration, formatKstTime } from "./liveLogic";
import type { UnifiedLiveEvent } from "./types";
import styles from "./LiveMonitor.module.css";

export interface UnifiedAlertLogProps {
  events: readonly UnifiedLiveEvent[];
  pinnedUrls: Readonly<Record<string, string>>;
  newEventIds: ReadonlySet<string>;
  selectedCameraId: string | null;
  cameraCount: number;
  onSelectCamera: (cameraId: string) => void;
  onOpenLightbox: (ev: UnifiedLiveEvent, imgUrl: string, triggerEl: HTMLElement | null) => void;
  onSnapshotError: (eventId: string) => void;
}

export default function UnifiedAlertLog({
  events,
  pinnedUrls,
  newEventIds,
  selectedCameraId,
  cameraCount,
  onSelectCamera,
  onOpenLightbox,
  onSnapshotError,
}: UnifiedAlertLogProps) {
  const [mobileOpen, setMobileOpen] = useState(true);

  const emptyCopy =
    cameraCount === 3
      ? "아직 감지된 연기가 없습니다 · 세 카메라 모두 분석 중"
      : "아직 감지된 연기가 없습니다 · 카메라 모두 분석 중";

  return (
    <aside
      className={styles.alertLogPanel}
      data-mobile-open={mobileOpen ? "true" : "false"}
      aria-label="연기 감지 기록"
    >
      <div className={styles.eventsHead}>
        <div className={styles.eventsHeadLeft}>
          <h3 className={styles.logHeading}>연기 감지 기록</h3>
        </div>
        <div className={styles.eventsHeadRight}>
          <span className={styles.logCountText} data-testid="log-event-count">
            {events.length}건
          </span>
          <button
            type="button"
            className={styles.mobileLogToggle}
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-controls="smoke-unified-alert-list"
          >
            {mobileOpen ? "접기" : "펼치기"}
          </button>
        </div>
      </div>

      <div
        id="smoke-unified-alert-list"
        className={styles.eventsList}
        role="list"
        data-testid="unified-alert-list"
      >
        {events.length === 0 ? (
          <p className={styles.eventsEmpty}>{emptyCopy}</p>
        ) : (
          events.map((ev) => {
            const ongoing = ev.state === "confirmed";
            const kstConfirmed = formatKstTime(ev.confirmed_at);
            const displayUrl = pinnedUrls[ev.event_id] ?? ev.snapshot_url ?? null;
            const isFresh = newEventIds.has(ev.event_id);
            const isSelectedCam = selectedCameraId === ev.cameraId;
            const peakVal = ev.max_area ?? ev.area_at_confirm;

            return (
              <div
                key={`${ev.cameraId}:${ev.event_id}`}
                role="listitem"
                className={styles.eventItem}
                data-ongoing={ongoing ? "true" : undefined}
                data-fresh={isFresh ? "true" : undefined}
                data-selected-cam={isSelectedCam ? "true" : undefined}
              >
                <button
                  type="button"
                  className={styles.eventSelectBtn}
                  onClick={() => onSelectCamera(ev.cameraId)}
                  aria-label={`${ev.cameraName} ${kstConfirmed} 기록 — 메인 화면으로 전환`}
                >
                  {/* 1줄: 시각 · 카메라 이름 */}
                  <div className={styles.eventLine1}>
                    <span className={styles.eventClock}>{kstConfirmed}</span>
                    <span className={styles.eventDotSep} aria-hidden="true">
                      ·
                    </span>
                    <span className={styles.eventCamName}>{ev.cameraName}</span>
                  </div>

                  {/* 2줄: 감지 중 또는 끝남 · 지속 시간 */}
                  <div className={styles.eventLine2}>
                    {ongoing ? (
                      <span className={styles.eventOngoingLabel}>감지 중</span>
                    ) : (
                      <span className={styles.eventEndedLabel}>
                        끝남 · {formatDuration(ev.duration_s)}
                      </span>
                    )}
                  </div>

                  {/* 3줄: 최대 면적 */}
                  <div className={styles.eventLine3}>
                    최대{" "}
                    <strong className={ongoing ? styles.eventPeakAmber : styles.eventPeakText}>
                      {formatAreaPercent(peakVal)}
                    </strong>
                  </div>
                </button>

                {/* 사진이 있을 때만 112×63(16:9) 썸네일 표시 (없으면 칸 자체를 숨김) */}
                {displayUrl && (
                  <button
                    type="button"
                    className={styles.thumbBtn}
                    onClick={(e) => onOpenLightbox(ev, displayUrl, e.currentTarget)}
                    aria-label={`${ev.cameraName} ${kstConfirmed} 경보 사진 크게 보기`}
                  >
                    <img
                      src={displayUrl}
                      alt={`${ev.cameraName} ${kstConfirmed} 연기 감지 스냅샷`}
                      className={styles.thumbImg}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() => onSnapshotError(ev.event_id)}
                    />
                    <span className={styles.thumbZoomOverlay} aria-hidden="true">
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <circle cx="11" cy="11" r="7" />
                        <line x1="21" y1="21" x2="16.65" y2="16.65" />
                        <line x1="11" y1="8" x2="11" y2="14" />
                        <line x1="8" y1="11" x2="14" y2="11" />
                      </svg>
                    </span>
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
