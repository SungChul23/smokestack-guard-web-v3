// 기록 재생에서만 보이는 화면 조각: 재생 안내 띠, 예시 표시, CCTV 준비 중, 예시 예측 상세
import { useEffect, useRef } from "react";
import AiForecastCard from "../dashboard/bento/AiForecastCard";
import { findStackForecastPair } from "../forecast/forecastLogic";
import type { StackForecast } from "../forecast/types";
import { formatReplaySlot, REPLAY_LABEL } from "./clock";
import styles from "./Replay.module.css";

/** 모든 화면 위에 늘 보인다. 닫을 수 없다 */
export function ReplayStrip({ measuredMs }: { measuredMs: number | null }) {
  return (
    <div className={styles.strip} role="note" data-testid="replay-strip">
      <strong>{REPLAY_LABEL}</strong>
      <span>실시간 정보가 아닙니다</span>
      {measuredMs !== null && <span>실제 측정 시각 {formatReplaySlot(measuredMs)}</span>}
    </div>
  );
}

export function ExampleTag() {
  return <span className={styles.example}>예시 데이터</span>;
}

export function ExampleForecastNote() {
  return (
    <p className={styles.exampleNote} role="note">
      <strong>예시 데이터입니다.</strong> 운영 때의 예측 결과가 남아 있지 않아, 가상의 사업장과 수치로 화면 구성만 보여 드립니다.
    </p>
  );
}

/** 실제 사업장의 AI 예측 자리. 남은 예측 기록이 없다고 밝히고 예시 화면으로 보낸다 */
export function NoForecastNote({ onOpenExample }: { onOpenExample: () => void }) {
  return (
    <div className={styles.noForecast}>
      <span>이 굴뚝의 AI 예측 결과는 보관되어 있지 않습니다.</span>
      <button type="button" className={styles.close} onClick={onOpenExample}>
        예시 예측 화면 보기
      </button>
    </div>
  );
}

export function CctvSoon() {
  return (
    <div className={styles.soon} data-tour="cctv-view">
      <h1>CCTV 준비 중</h1>
      <p>지금은 카메라 영상을 제공하지 않습니다. 측정 기록은 관제, 지도, 추세 분석 메뉴에서 보실 수 있습니다.</p>
    </div>
  );
}

export function ExampleForecastDialog({
  forecasts,
  target,
  onClose,
}: {
  forecasts: readonly StackForecast[];
  target: { siteId: string; stackNo: string } | null;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const open = target !== null;
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, [open, onClose]);
  if (!target) return null;
  const pair = findStackForecastPair([...forecasts], target.siteId, target.stackNo);
  const name = (pair.nox ?? pair.sox)?.facility_name ?? "예시 사업장";
  return (
    <div
      className={styles.dialogBackdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-label={`${name} 예시 예측`}>
        <div className={styles.dialogHead}>
          <h2>
            {name} {target.stackNo}번 굴뚝 <ExampleTag />
          </h2>
          <button ref={closeRef} type="button" className={styles.close} onClick={onClose}>
            닫기
          </button>
        </div>
        <AiForecastCard siteKey={`example-${target.siteId}:${target.stackNo}`} forecastPair={pair} forecastStatus="preview" />
      </div>
    </div>
  );
}
