// Amazon IVS 실시간 영상 플레이어.
// - npm 패키지 대신 ivsPlayerLoader로 CDN 스크립트를 실행 중 한 번만 불러온다.
// - 미리보기 등 재생 주소가 비어 있으면 스크립트를 불러오지 않고 안내 화면만 표시한다.
// - paused=true(화면 밖 이탈·일시 중지)일 때 player.pause()로 브라우저 부하를 줄이고,
//   다시 보이면 player.play()로 재개한다.
// - ERROR / ENDED 이벤트 발생 시 onEnded()를 호출하고, src 변경 시 재로드, 해제 시 delete()로 정리한다.
import { useEffect, useRef, useState } from "react";
import type { IvsPlayerGlobal, IvsPlayerInstance } from "./ivsPlayer";
import { loadIvsPlayer } from "./ivsPlayerLoader";
import styles from "./LiveMonitor.module.css";

export interface LivePlayerProps {
  src: string | null;
  onEnded: () => void;
  /** true이면 화면 밖 이탈 등 재생 일시 중지 상태 */
  paused?: boolean;
  /** 접근성 라벨용 카메라 이름 */
  cameraName?: string;
}

export default function LivePlayer({
  src,
  onEnded,
  paused = false,
  cameraName,
}: LivePlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerRef = useRef<IvsPlayerInstance | null>(null);
  const ivsRef = useRef<IvsPlayerGlobal | null>(null);
  const loadedSrcRef = useRef<string | null>(null);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;

  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const [muted, setMuted] = useState(true);
  const mutedRef = useRef(true);
  mutedRef.current = muted;

  const [unsupported, setUnsupported] = useState(false);

  const normalizedSrc = src && src.trim().length > 0 ? src.trim() : null;

  // 안정된 이벤트 핸들러 참조(removeEventListener 짝 맞춤용)
  const handlePlayerEndRef = useRef<() => void>(() => {
    onEndedRef.current();
  });
  const handlePlayerEnd = handlePlayerEndRef.current;

  const destroyPlayer = () => {
    const player = playerRef.current;
    const ivs = ivsRef.current;
    if (player && ivs) {
      try {
        player.removeEventListener(ivs.PlayerEventType.ERROR, handlePlayerEnd);
        player.removeEventListener(ivs.PlayerState.ENDED, handlePlayerEnd);
      } catch {
        // 정리 중 오류는 무시
      }
      try {
        player.delete();
      } catch {
        // 정리 중 오류는 무시
      }
    }
    playerRef.current = null;
    ivsRef.current = null;
    loadedSrcRef.current = null;
  };

  // 컴포넌트 해제 시 플레이어 완전 정리
  useEffect(() => {
    return () => {
      destroyPlayer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // src가 있을 때만 IVS 스크립트 로드 · 플레이어 생성 · 재생(src 변경 시 load 재호출)
  useEffect(() => {
    if (!normalizedSrc) {
      destroyPlayer();
      setUnsupported(false);
      return;
    }

    let cancelled = false;

    const existing = playerRef.current;
    if (existing) {
      if (loadedSrcRef.current !== normalizedSrc) {
        loadedSrcRef.current = normalizedSrc;
        existing.load(normalizedSrc);
        if (pausedRef.current) {
          existing.pause();
        } else {
          existing.play();
        }
      }
      return;
    }

    setUnsupported(false);

    loadIvsPlayer()
      .then((IVSPlayer) => {
        if (cancelled) return;
        const videoEl = videoRef.current;
        if (!videoEl) return;

        if (!IVSPlayer.isPlayerSupported) {
          setUnsupported(true);
          return;
        }

        const player = IVSPlayer.create();
        playerRef.current = player;
        ivsRef.current = IVSPlayer;

        player.attachHTMLVideoElement(videoEl);
        player.setMuted(mutedRef.current);
        player.addEventListener(IVSPlayer.PlayerEventType.ERROR, handlePlayerEnd);
        player.addEventListener(IVSPlayer.PlayerState.ENDED, handlePlayerEnd);

        loadedSrcRef.current = normalizedSrc;
        player.load(normalizedSrc);
        if (pausedRef.current) {
          player.pause();
        } else {
          player.play();
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUnsupported(true);
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedSrc]);

  // 화면 밖 이탈 등으로 paused가 바뀌면 플레이어를 일시 정지 / 재개한다
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !loadedSrcRef.current) return;
    try {
      if (paused) {
        player.pause();
      } else {
        player.play();
      }
    } catch {
      // 일부 브라우저 재생 정책 예외 무시
    }
  }, [paused]);

  const toggleMute = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const next = !muted;
    setMuted(next);
    if (videoRef.current) {
      videoRef.current.muted = next;
    }
    try {
      playerRef.current?.setMuted(next);
    } catch {
      // 일부 브라우저 상태 예외 무시
    }
  };

  if (!normalizedSrc) {
    return (
      <div className={styles.videoOverlayState} data-state="preview">
        <div className={styles.previewNoticeIcon} aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            width="24"
            height="24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="2" y="5" width="15" height="14" rx="2.5" />
            <path d="m17 10 5-3v10l-5-3" />
          </svg>
        </div>
        <p className={styles.videoStateTitle}>미리보기: 실제 영상은 운영에서만 재생됩니다</p>
        <p className={styles.videoStateSub}>
          연기 면적 그래프와 통합 경보 로그는 미리보기 데이터로 실시간 갱신됩니다.
        </p>
      </div>
    );
  }

  if (unsupported) {
    return (
      <div className={styles.videoOverlayState} data-state="unsupported" role="status">
        <p className={styles.videoStateTitle}>이 브라우저에서는 영상을 재생할 수 없습니다</p>
        <p className={styles.videoStateSub}>
          아래 연기 면적 그래프와 경보 로그는 계속 확인할 수 있습니다.
        </p>
      </div>
    );
  }

  const videoLabel = cameraName ? `${cameraName} 실시간 영상` : "실시간 굴뚝 라이브 영상";
  const muteLabel = `${cameraName ? `${cameraName} ` : ""}${muted ? "음소거 해제" : "음소거"}`;

  return (
    <div className={styles.playerWrap}>
      <video
        ref={videoRef}
        className={styles.playerVideo}
        playsInline
        muted={muted}
        autoPlay={!paused}
        aria-label={videoLabel}
      />
      <button
        type="button"
        className={styles.muteBtn}
        onClick={toggleMute}
        aria-pressed={!muted}
        aria-label={muteLabel}
      >
        {muted ? "🔇 음소거 해제" : "🔊 음소거"}
      </button>
    </div>
  );
}
