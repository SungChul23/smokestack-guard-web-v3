// 경보 사진 확대 라이트박스.
// - 화면에 맞춰 크게 표시(max 1280px / 92vw × 92dvh, 사진 비율 유지 object-fit: contain)
// - 상단: 카메라 이름·시각(KST)·상태/최대/확정 면적 + "이 카메라 보기" + 44×44 ✕ 닫기 아이콘
// - 사진이 있는 기록만 앞/뒤로 넘기기(‹/› 버튼, ←/→ 키, 모바일 좌우 스와이프) + 하단 "i / N"
// - 불러오기 중 진행 막대, 실패 시 안내 + "다시 불러오기"(URL 갱신 재시도)
// - 열려 있는 동안 바깥 스크롤 잠금 + 모달 내부 포커스 가둠 + 닫을 때 Esc/바깥 클릭/✕ 지원
import { useCallback, useEffect, useRef, useState } from "react";
import type { TouchEvent as ReactTouchEvent } from "react";
import { formatAreaPercent, formatDuration, formatKstTime } from "./liveLogic";
import type { UnifiedLiveEvent } from "./types";
import styles from "./LiveMonitor.module.css";

export interface LightboxPhotoItem {
  event: UnifiedLiveEvent;
  imgUrl: string;
}

export interface SnapshotLightboxProps {
  items: readonly LightboxPhotoItem[];
  currentEventId: string;
  onNavigate: (eventId: string) => void;
  onViewCamera: (cameraId: string) => void;
  onSnapshotError: (eventId: string) => void;
  onClose: () => void;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = container.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  return Array.from(nodes);
}

export default function SnapshotLightbox({
  items,
  currentEventId,
  onNavigate,
  onViewCamera,
  onSnapshotError,
  onClose,
}: SnapshotLightboxProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const rawIndex = items.findIndex((it) => it.event.event_id === currentEventId);
  const currentIndex = rawIndex >= 0 ? rawIndex : 0;
  const currentItem = items[currentIndex] ?? null;

  const [imgStatus, setImgStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [retryNonce, setRetryNonce] = useState(0);
  const triedRefreshForUrlRef = useRef<string | null>(null);

  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex < items.length - 1;

  const goPrev = useCallback(() => {
    if (currentIndex > 0) {
      onNavigate(items[currentIndex - 1].event.event_id);
    }
  }, [currentIndex, items, onNavigate]);

  const goNext = useCallback(() => {
    if (currentIndex < items.length - 1) {
      onNavigate(items[currentIndex + 1].event.event_id);
    }
  }, [currentIndex, items, onNavigate]);

  // 사진이 바뀔 때마다 로딩 상태 초기화
  const activeUrl = currentItem?.imgUrl ?? "";
  useEffect(() => {
    setImgStatus("loading");
    triedRefreshForUrlRef.current = null;
  }, [activeUrl, retryNonce]);

  // 항목이 전부 사라지면 자동 닫기
  useEffect(() => {
    if (!currentItem) {
      onClose();
    }
  }, [currentItem, onClose]);

  // 바깥 페이지 스크롤 잠금
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // 열릴 때 닫기 버튼에 초기 포커스
  useEffect(() => {
    closeBtnRef.current?.focus();
  }, []);

  // 키보드 조작: Esc 닫기, ←/→ 사진 넘기기, Tab 포커스 가둠
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = getFocusableElements(dialogRef.current);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !dialogRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialogRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goNext, goPrev, onClose]);

  if (!currentItem) return null;

  const { event, imgUrl } = currentItem;
  const kstTime = formatKstTime(event.confirmed_at);
  const peakVal = event.max_area ?? event.area_at_confirm;
  const stateLabel =
    event.state === "confirmed" ? "감지 중" : `끝남 · ${formatDuration(event.duration_s)}`;

  const handleImageError = () => {
    // 첫 실패 시 서버 최신 URL로 1회 갱신 시도하고, 같은 URL이 유지되면 실패 안내를 표시한다
    if (triedRefreshForUrlRef.current !== imgUrl) {
      triedRefreshForUrlRef.current = imgUrl;
      onSnapshotError(event.event_id);
    }
    setImgStatus("error");
  };

  const handleRetryPhoto = () => {
    triedRefreshForUrlRef.current = null;
    onSnapshotError(event.event_id);
    setRetryNonce((n) => n + 1);
    setImgStatus("loading");
  };

  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) goNext();
      else goPrev();
    }
  };

  return (
    <div
      className={styles.lightboxBackdrop}
      data-testid="snapshot-lightbox-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={styles.lightboxDialog}
        role="dialog"
        aria-modal="true"
        aria-label="경보 사진 크게 보기"
      >
        <div className={styles.lightboxHead}>
          <div className={styles.lightboxMeta}>
            <div className={styles.lightboxTitleRow}>
              <strong>{event.cameraName}</strong>
              <span className={styles.lightboxDotSep} aria-hidden="true">
                ·
              </span>
              <span className={styles.lightboxTime}>{kstTime} (KST)</span>
            </div>
            <div className={styles.lightboxSubRow}>
              <span data-ongoing={event.state === "confirmed" ? "true" : undefined}>
                {stateLabel}
              </span>
              {" · "}최대 {formatAreaPercent(peakVal)}
              {" · "}확정 때 {formatAreaPercent(event.area_at_confirm)}
            </div>
          </div>

          <div className={styles.lightboxActions}>
            <button
              type="button"
              className={styles.viewCameraBtn}
              onClick={() => onViewCamera(event.cameraId)}
            >
              이 카메라 보기
            </button>
            <button
              ref={closeBtnRef}
              type="button"
              className={styles.modalIconCloseBtn}
              onClick={onClose}
              aria-label="사진 닫기"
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
        </div>

        <div
          className={styles.lightboxStage}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {imgStatus === "loading" && (
            <div className={styles.lightboxLoadingOverlay} role="status" aria-label="사진 불러오는 중">
              <div className={styles.preparingBarTrack} aria-hidden="true">
                <div className={styles.preparingBarFill} />
              </div>
            </div>
          )}

          {imgStatus === "error" ? (
            <div className={styles.lightboxErrorState} role="alert">
              <p className={styles.videoStateTitle}>사진을 불러오지 못했습니다</p>
              <button type="button" className={styles.retryBtn} onClick={handleRetryPhoto}>
                다시 불러오기
              </button>
            </div>
          ) : (
            <img
              key={`${imgUrl}#${retryNonce}`}
              src={imgUrl}
              alt={`${event.cameraName} ${kstTime} 연기 감지 확대 스냅샷`}
              className={styles.lightboxImg}
              data-loaded={imgStatus === "loaded" ? "true" : "false"}
              referrerPolicy="no-referrer"
              onLoad={() => setImgStatus("loaded")}
              onError={handleImageError}
            />
          )}

          {items.length > 1 && (
            <>
              <button
                type="button"
                className={styles.lightboxNavPrev}
                onClick={goPrev}
                disabled={!hasPrev}
                aria-label="이전 사진"
                title="이전 사진 (←)"
              >
                <span aria-hidden="true">‹</span>
              </button>
              <button
                type="button"
                className={styles.lightboxNavNext}
                onClick={goNext}
                disabled={!hasNext}
                aria-label="다음 사진"
                title="다음 사진 (→)"
              >
                <span aria-hidden="true">›</span>
              </button>
            </>
          )}
        </div>

        <div className={styles.lightboxFooter}>
          <span className={styles.lightboxCounter} data-testid="lightbox-counter">
            {currentIndex + 1} / {items.length}
          </span>
        </div>
      </div>
    </div>
  );
}
