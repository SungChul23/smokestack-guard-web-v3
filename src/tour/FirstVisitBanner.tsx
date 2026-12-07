// 첫 방문 사용자에게 한 번만 보여주는 튜토리얼 시작 안내 배너
import styles from "./CoachTour.module.css";

interface Props {
  visible: boolean;
  onStart: () => void;
  onDismiss: () => void;
}

export default function FirstVisitBanner({ visible, onStart, onDismiss }: Props) {
  if (!visible) return null;

  return (
    <aside className={styles.firstVisitWrap} aria-label="사용법 둘러보기 안내">
      <div className={styles.firstVisitCard}>
        <div className={styles.firstVisitText}>
          <span className={styles.firstVisitIcon} aria-hidden="true">
            ?
          </span>
          <span>처음이신가요? 사용법을 30초 만에 둘러보세요</span>
        </div>
        <div className={styles.firstVisitActions}>
          <button
            type="button"
            className={styles.firstVisitStart}
            onClick={onStart}
          >
            시작
          </button>
          <button
            type="button"
            className={styles.firstVisitLater}
            onClick={onDismiss}
          >
            다음에
          </button>
        </div>
      </div>
    </aside>
  );
}
