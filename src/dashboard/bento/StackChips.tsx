// 굴뚝 선택 칩(12-07): 번호순으로 늘어놓고, 10개가 넘으면 10개씩 묶음 단추('1~12 · 13~30 …')를 먼저 보인다.
// 포스코 포항제철소처럼 굴뚝이 125개인 사업장에서 칩이 화면을 덮고 자료 순서(번호순 아님)로 섞여 보이던 것.
// 처음에는 지금 고른 굴뚝이 들어 있는 묶음을 연다.
import { useEffect, useMemo, useState } from "react";
import type { StackRef } from "../../data/model";
import styles from "./BentoDashboard.module.css";

export const CHIP_GROUP = 10;

/** 굴뚝 번호순('2' < '10', '15-2'는 15 다음) */
export function sortStacks(stacks: readonly StackRef[]): StackRef[] {
  return [...stacks].sort((a, b) => a.code.localeCompare(b.code, "ko", { numeric: true }));
}

/** 번호순으로 size개씩 묶는다 */
export function groupStacks(stacks: readonly StackRef[], size = CHIP_GROUP): StackRef[][] {
  const sorted = sortStacks(stacks);
  const out: StackRef[][] = [];
  for (let i = 0; i < sorted.length; i += size) out.push(sorted.slice(i, i + size));
  return out;
}

/** 묶음 단추 글자: 첫 번호~끝 번호(하나면 그 번호) */
export function groupLabel(group: readonly StackRef[]): string {
  if (group.length === 0) return "";
  const first = group[0].code;
  const last = group[group.length - 1].code;
  return first === last ? first : `${first}~${last}`;
}

interface Props {
  stacks: readonly StackRef[];
  active: string | null | undefined;
  onSelect: (code: string) => void;
}

export default function StackChips({ stacks, active, onSelect }: Props) {
  const groups = useMemo(() => groupStacks(stacks), [stacks]);
  const activeGroup = Math.max(0, groups.findIndex((g) => g.some((s) => s.code === active)));
  const [open, setOpen] = useState(activeGroup);
  useEffect(() => setOpen(activeGroup), [activeGroup, stacks]); // 다른 사업장·다른 굴뚝을 고르면 그 굴뚝의 묶음으로

  const chips = (list: readonly StackRef[]) =>
    list.map((st) => (
      <button key={st.key} type="button" className={styles.stackChip} aria-pressed={active === st.code} onClick={() => onSelect(st.code)}>
        굴뚝 {st.code}
      </button>
    ));

  if (groups.length <= 1) {
    return (
      <div className={styles.stackChipBar} role="group" aria-label="굴뚝 선택">
        {chips(groups[0] ?? [])}
      </div>
    );
  }
  const shown = groups[Math.min(open, groups.length - 1)];
  return (
    <div className={styles.stackChipGroups}>
      <div className={styles.stackGroupBar} role="group" aria-label={`굴뚝 번호 묶음(전체 ${stacks.length}개)`}>
        {groups.map((g, i) => (
          <button key={g[0].key} type="button" className={styles.stackGroupBtn} aria-pressed={i === open} onClick={() => setOpen(i)}>
            {groupLabel(g)}
          </button>
        ))}
      </div>
      <div className={styles.stackChipBar} role="group" aria-label="굴뚝 선택">
        {chips(shown)}
      </div>
    </div>
  );
}
