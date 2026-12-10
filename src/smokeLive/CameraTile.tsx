// 개별 카메라 타일 (메인 크게 1대 또는 오른쪽 작은 2대).
// - 카메라별 색 없음(무채색 어두운 바탕 + 선택 메인만 얇은 1px 테두리, 연기 감지 시 호박색 2px 테두리)
// - 왼쪽 위: 송출 중이면 붉은 점 LIVE(+ 메인은 지연 시간), 준비 중/일시 중지는 회색 배지
// - 오른쪽 위: 연기 감지 중일 때만 호박색 배지
// - 왼쪽 아래: 카메라 이름(메인 16px, 작은 14px) + 면적 % 바로 옆에 표시
// - 오른쪽 아래: 전체 화면 아이콘(⛶), 마우스 호버/포커스 시에만 표시(터치 기기는 상시)
import { useEffect, useRef, useState } from "react";
import { formatAreaPercent, formatKstHm } from "./liveLogic";
import LivePlayer from "./LivePlayer";
import type { LiveCamera, LiveDisplayState, LiveStatus } from "./types";
import styles from "./LiveMonitor.module.css";

export interface CameraTileProps {
  camera: LiveCamera;
  variant: "main" | "secondary";
  status: LiveStatus | null;
  displayState: LiveDisplayState;
  unknownCamera: boolean;
  playbackUrl: string | null;
  visible: boolean;
  /** 확대 모달에서 이 카메라를 크게 보는 중이면 타일 플레이어는 잠시 멈춘다 */
  expandedActive: boolean;
  preview: boolean;
  onSelect: () => void;
  onExpand: (triggerEl: HTMLElement | null) => void;
  onRetry: () => void;
  onPlayerEnded: () => void;
  tileRef: (el: HTMLElement | null) => void;
}

function formatLagLabel(lagSeconds: number | undefined): string | null {
  if (lagSeconds === undefined || !Number.isFinite(lagSeconds) || lagSeconds < 0) {
    return null;
  }
  if (lagSeconds < 1) {
    return `지연 ${lagSeconds.toFixed(1)}초`;
  }
  return `지연 ${Math.round(lagSeconds)}초`;
}

function resolvePositiveViewers(viewers: unknown): number | null {
  if (typeof viewers !== "number" || !Number.isFinite(viewers)) {
    return null;
  }
  const n = Math.floor(viewers);
  return n >= 1 ? n : null;
}

export default function CameraTile({
  camera,
  variant,
  status,
  displayState,
  unknownCamera,
  playbackUrl,
  visible,
  expandedActive,
  preview,
  onSelect,
  onExpand,
  onRetry,
  onPlayerEnded,
  tileRef,
}: CameraTileProps) {
  const isMain = variant === "main";
  const isLive = displayState === "live" && Boolean(status?.broadcasting);
  const isSmokeActive =
    Boolean(status?.active) && displayState !== "paused" && displayState !== "error";

  // 연기 감지가 새로 시작될 때 호박색 테두리가 한 번 부드럽게 번지는 효과
  const prevActiveRef = useRef<boolean>(false);
  const [alarmPulse, setAlarmPulse] = useState(false);

  useEffect(() => {
    if (isSmokeActive && !prevActiveRef.current) {
      setAlarmPulse(true);
      const timer = window.setTimeout(() => setAlarmPulse(false), 1200);
      prevActiveRef.current = true;
      return () => window.clearTimeout(timer);
    }
    prevActiveRef.current = isSmokeActive;
    if (!isSmokeActive) {
      setAlarmPulse(false);
    }
  }, [isSmokeActive]);

  const currentArea = status?.area;
  const lagText = isMain && isLive ? formatLagLabel(status?.lag_seconds) : null;
  const viewerCount = isLive ? resolvePositiveViewers(status?.viewers) : null;
  const pausedLastHm = status?.at ? formatKstHm(status.at) : null;

  const renderStatusPill = () => {
    if (unknownCamera) {
      return (
        <span className={styles.statusNeutralPill} data-status="error">
          미등록 카메라
        </span>
      );
    }

    if (displayState === "error") {
      return (
        <span className={styles.statusNeutralPill} data-status="error">
          연결 실패
        </span>
      );
    }

    if (isLive) {
      return (
        <span className={styles.livePill} data-testid={`live-badge-${camera.id}`}>
          <span className={styles.liveRedDot} aria-hidden="true" />
          <span className={styles.liveWord}>LIVE</span>
          {lagText && <span className={styles.liveLagText}>{lagText}</span>}
          {viewerCount !== null && (
            <span
              className={styles.liveViewers}
              title={`지금 이 카메라를 보는 화면 ${viewerCount}개`}
              aria-label={`지금 이 카메라를 보는 화면 ${viewerCount}개`}
              data-testid={`live-viewers-${camera.id}`}
            >
              <svg
                className={styles.eyeIcon}
                width={isMain ? 18 : 16}
                height={isMain ? 18 : 16}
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
              <span>{viewerCount}</span>
            </span>
          )}
        </span>
      );
    }

    if (displayState === "paused") {
      return (
        <span className={styles.statusNeutralPill} data-status="paused">
          <span aria-hidden="true">⏸</span>
          <span>
            {pausedLastHm
              ? `제공자 방송 대기 중 · 마지막 ${pausedLastHm}`
              : "제공자 방송 대기 중"}
          </span>
        </span>
      );
    }

    return (
      <span className={styles.statusNeutralPill} data-status="preparing">
        <span className={styles.preparingGrayDot} aria-hidden="true" />
        <span>송출 준비 중</span>
      </span>
    );
  };

  const renderVideoContent = () => {
    if (unknownCamera) {
      return (
        <div className={styles.videoOverlayState} data-state="error" role="status">
          <p className={styles.videoStateTitle}>등록되지 않은 카메라</p>
          <p className={styles.videoStateSub}>카메라 목록 설정을 확인해 주세요.</p>
        </div>
      );
    }

    if (displayState === "error") {
      return (
        <div className={styles.videoOverlayState} data-state="error" role="alert">
          <p className={styles.videoStateTitle}>연결 실패 · 잠시 뒤 다시 시도</p>
          <p className={styles.videoStateSub}>카메라 상태를 불러오지 못했습니다.</p>
          <button
            type="button"
            className={styles.retryBtn}
            onClick={(e) => {
              e.stopPropagation();
              onRetry();
            }}
          >
            재시도
          </button>
        </div>
      );
    }

    if (displayState === "paused") {
      return (
        <div className={styles.videoOverlayState} data-state="paused" role="status">
          <span className={styles.pausedIcon} aria-hidden="true">
            ⏸
          </span>
          <p className={styles.videoStateTitle}>제공자 측 방송 준비 전</p>
          <p className={styles.videoStateSub}>
            {pausedLastHm
              ? `마지막 송출 ${pausedLastHm} · 제공자 측에서 아직 방송을 켜지 않았습니다. 방송이 시작되면 자동으로 연결됩니다.`
              : "제공자 측에서 아직 방송을 켜지 않았습니다. 방송이 시작되면 자동으로 연결됩니다."}
          </p>
        </div>
      );
    }

    if (displayState === "preparing") {
      return (
        <div className={styles.videoOverlayState} data-state="preparing" role="status">
          <div className={styles.preparingBarTrack} aria-hidden="true">
            <div className={styles.preparingBarFill} />
          </div>
          <p className={styles.videoStateTitle}>송출 준비 중</p>
          <p className={styles.videoStateSub}>보통 20초 안팎이면 영상이 시작됩니다.</p>
        </div>
      );
    }

    // displayState === "live"
    if (preview || playbackUrl === "") {
      return (
        <LivePlayer
          src={null}
          onEnded={onPlayerEnded}
          paused={!visible || expandedActive}
          cameraName={camera.name}
        />
      );
    }

    if (playbackUrl === null) {
      return (
        <div className={styles.videoOverlayState} data-state="preparing" role="status">
          <div className={styles.preparingBarTrack} aria-hidden="true">
            <div className={styles.preparingBarFill} />
          </div>
          <p className={styles.videoStateTitle}>송출 준비 중</p>
          <p className={styles.videoStateSub}>재생 주소를 확인하는 중입니다.</p>
        </div>
      );
    }

    return (
      <LivePlayer
        src={playbackUrl}
        onEnded={onPlayerEnded}
        paused={!visible || expandedActive}
        cameraName={camera.name}
      />
    );
  };

  return (
    <article
      ref={tileRef}
      className={isMain ? styles.mainCameraCard : styles.smallCameraTile}
      data-camera-id={camera.id}
      data-variant={variant}
      data-alarm={isSmokeActive ? "true" : undefined}
      data-alarm-pulse={alarmPulse ? "true" : undefined}
      data-testid={`camera-tile-${camera.id}`}
    >
      <div
        className={styles.tileStage}
        data-state={displayState}
        data-clickable={!isMain ? "true" : undefined}
        onClick={!isMain ? onSelect : undefined}
      >
        {renderVideoContent()}

        {/* 상단 오버레이: 왼쪽 LIVE/상태 배지 · 오른쪽 연기 감지 배지(감지 시에만) */}
        <div className={styles.stageTopBar}>
          <div className={styles.stageTopLeft}>{renderStatusPill()}</div>
          <div className={styles.stageTopRight}>
            {isSmokeActive && (
              <span className={styles.smokeAlarmBadge} role="status">
                연기 감지
              </span>
            )}
          </div>
        </div>

        {/* 하단 어두운 그라데이션: 왼쪽 카메라 이름 + 면적 % · 오른쪽 호버 전체 화면 아이콘 */}
        <div className={styles.stageBottomBar}>
          <div className={styles.stageBottomLeft}>
            {isMain ? (
              <span className={styles.stageCameraName}>{camera.name}</span>
            ) : (
              <button
                type="button"
                className={styles.stageSelectBtn}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect();
                }}
                aria-label={`${camera.name} 메인 화면으로 전환`}
              >
                {camera.name}
              </button>
            )}

            {currentArea !== undefined && (
              <span
                className={styles.stageAreaText}
                data-active={isSmokeActive ? "true" : undefined}
              >
                {formatAreaPercent(currentArea)}
              </span>
            )}
          </div>

          <button
            type="button"
            className={styles.expandIconBtn}
            onClick={(e) => {
              e.stopPropagation();
              onExpand(e.currentTarget);
            }}
            aria-label={`${camera.name} 전체 화면`}
            title="전체 화면"
          >
            <span aria-hidden="true">⛶</span>
          </button>
        </div>
      </div>
    </article>
  );
}
