// 굴뚝 상세 창을 머리 부분으로 끌어 옮긴다(데스크톱·마우스만). 창을 새로 열면(resetKey) 가운데로 돌아간다.
// 위치는 CSS `translate` 속성으로 준다. 등장 애니메이션의 transform과 겹치지 않는다.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";

const DESKTOP_QUERY = "(min-width: 1025px) and (pointer: fine)";
/** 창 머리가 화면 밖으로 다 나가지 않게 남겨 두는 폭(px) */
const KEEP_VISIBLE = 80;

function isDesktop(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(DESKTOP_QUERY).matches;
}

export function useDraggableDialog(resetKey: unknown) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ id: number; sx: number; sy: number; ox: number; oy: number; rect: DOMRect } | null>(null);

  useEffect(() => {
    setOffset({ x: 0, y: 0 });
  }, [resetKey]);

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !isDesktop()) return;
      // 버튼·링크·입력은 그대로 눌리게 둔다
      if ((e.target as HTMLElement).closest("button, a, input, select, textarea, [role='button']")) return;
      const card = e.currentTarget.closest("[role='dialog']") as HTMLElement | null;
      if (!card) return;
      drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: offset.x, oy: offset.y, rect: card.getBoundingClientRect() };
      e.currentTarget.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    },
    [offset],
  );

  const onPointerMove = useCallback((e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    let dx = e.clientX - d.sx;
    let dy = e.clientY - d.sy;
    // 화면 밖으로 끌려 나가지 않게: 머리 일부(KEEP_VISIBLE)는 늘 보이게 둔다
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    dx = Math.min(Math.max(dx, KEEP_VISIBLE - d.rect.right), vw - KEEP_VISIBLE - d.rect.left);
    dy = Math.min(Math.max(dy, -d.rect.top), vh - KEEP_VISIBLE - d.rect.top);
    setOffset({ x: d.ox + dx, y: d.oy + dy });
  }, []);

  const onPointerUp = useCallback((e: PointerEvent<HTMLElement>) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  }, []);

  const style: CSSProperties | undefined =
    offset.x || offset.y ? ({ translate: `${offset.x}px ${offset.y}px` } as CSSProperties) : undefined;

  return {
    style,
    handleProps: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, "data-drag-handle": "true" },
  };
}
