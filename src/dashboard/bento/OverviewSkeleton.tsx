// 첫 화면 데이터를 받는 동안 보이는 스켈레톤(12-08). 실제 화면과 같은 칸 배치(overviewGrid·heroCard·watchlistBar·bottomRow)를
// 그대로 써서 데이터가 들어와도 자리가 튀지 않는다. 동작 줄이기면 반짝임 없이 회색 블록만.
import styles from "./BentoDashboard.module.css";
import sk from "./OverviewSkeleton.module.css";

const Bone = ({ w = "100%", h = 14, r = 8, className = "" }: { w?: number | string; h?: number | string; r?: number; className?: string }) => (
  <span className={`${sk.bone} ${className}`} style={{ width: w, height: h, borderRadius: r }} aria-hidden="true" />
);

export function OverviewSkeleton() {
  return (
    <div className={styles.overviewGrid} role="status" aria-busy="true" aria-label="관제 화면을 불러오는 중">
      <section className={`${styles.heroCard} ${sk.card}`}>
        <div className={sk.heroHead}>
          <Bone w={180} h={24} />
          <Bone w={210} h={34} r={999} />
        </div>
        <div className={sk.heroSplit}>
          <div className={sk.heroLeft}>
            <Bone w={140} h={16} />
            <Bone w={110} h={56} r={12} />
            <div className={sk.tiles}>
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={sk.tile}>
                  <Bone w="45%" h={16} />
                  <Bone w="35%" h={36} r={10} className={sk.center} />
                </span>
              ))}
            </div>
          </div>
          <Bone h="100%" r={22} className={sk.chart} />
        </div>
      </section>

      <section className={styles.watchlistBar}>
        <div className={sk.watchRow}>
          <Bone w={150} h={20} />
          <div className={sk.watchItems}>
            {[0, 1, 2, 3].map((i) => (
              <Bone key={i} h={46} r={15} />
            ))}
          </div>
        </div>
      </section>

      <div className={styles.bottomRow}>
        {[0, 1, 2, 3].map((i) => (
          <section key={i} className={`${styles.bentoCard} ${sk.card} ${sk.bottomCard}`}>
            <Bone w="55%" h={20} />
            <Bone w="80%" h={13} />
            <Bone h={i === 0 ? 300 : 230} r={16} className={sk.grow} />
          </section>
        ))}
      </div>
      <span className={sk.srOnly}>데이터를 불러오는 중…</span>
    </div>
  );
}

/** 첫 화면이 아닌 페이지용: 큰 카드 하나 */
export function PageSkeleton() {
  return (
    <div className={`${styles.bentoCard} ${sk.card} ${sk.page}`} role="status" aria-busy="true" aria-label="화면을 불러오는 중">
      <Bone w={220} h={26} />
      <Bone w="45%" h={14} />
      <Bone h="100%" r={18} className={sk.grow} />
      <span className={sk.srOnly}>데이터를 불러오는 중…</span>
    </div>
  );
}
