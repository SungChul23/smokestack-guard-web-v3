// 에이전트 열기 버튼 · 마스코트 · 창을 묶는다.
// - 창이 닫혀 있으면: 마스코트가 켜져 있고 화면이 넓으면(540px 초과) 마스코트가 돌아다니고, 아니면 우하단 고정 버튼이다.
// - 창이 열려 있으면 둘 다 숨고, 닫으면 다시 나타난다(마스코트는 우하단에서).
// - 마스코트는 기본 꺼짐(옛 웹과 같음). 창 안의 "화면 돌아다니기" 스위치나 ?mascot=on으로 켠다. ?mascot=off가 가장 우선이다.
// - 휴대폰(≤640px)에서는 hideFloatingOnMobile일 때 떠 있는 열기 버튼을 숨기고 하단 탭바의 AI 칸으로 연다.
// - hideLauncher면 떠 있는 열기 버튼을 아예 두지 않는다(대시보드는 상단 바의 'AI에게 묻기'로 연다, 2026-12-08).
//   창을 닫으면 returnFocusRef(상단 버튼)로 초점을 돌려준다.
import { useEffect, useRef, useState, type RefObject } from "react";
import AgentWindow, { type AgentPrefill, type AgentSiteContext } from "./AgentWindow";
import Mascot from "./Mascot";
import { mascotWanted, writeMascot } from "./prefs";
import { COMPACT_AGENT_QUERY, NARROW_QUERY, REDUCED_QUERY, useMediaQuery } from "./useMediaQuery";
import styles from "./AgentDock.module.css";

const WINDOW_CLOSE_MS = 180;

interface Props {
  /** 외부(예: 휴대폰 하단 탭바 AI 버튼·상세 서랍 AI 탭)에서 창 열림 상태를 제어할 때 사용 */
  externalOpen?: boolean;
  onExternalOpenChange?: (open: boolean) => void;
  /** 휴대폰(≤640px)에서는 떠 있는 마스코트/런처 버튼을 숨긴다 */
  hideFloatingOnMobile?: boolean;
  /** 오른쪽 상세 서랍이 열려 있으면 버튼을 서랍 바깥 왼쪽으로 옮겨 가리지 않는다 */
  drawerOpen?: boolean;
  /** 현재 선택 사업장 맥락(서랍의 'AI에게 묻기'로 열었을 때 askNonce로 회색 제안 표시) */
  siteContext?: AgentSiteContext | null;
  /** 하위 호환: 에이전트 입력창에 미리 채워 넣을 문구 */
  prefill?: AgentPrefill | null;
  /** 떠 있는 열기 버튼을 두지 않는다(다른 곳의 버튼으로 연다) */
  hideLauncher?: boolean;
  /** 창을 내릴 때 초점을 돌려줄 버튼(hideLauncher일 때) */
  returnFocusRef?: RefObject<HTMLElement | null>;
}

export default function AgentDock({
  externalOpen,
  onExternalOpenChange,
  hideFloatingOnMobile = false,
  drawerOpen = false,
  siteContext = null,
  prefill = null,
  hideLauncher = false,
  returnFocusRef,
}: Props = {}) {
  const [innerOpen, setInnerOpen] = useState(false);
  const open = externalOpen ?? innerOpen;
  const setOpen = (next: boolean) => {
    setInnerOpen(next);
    onExternalOpenChange?.(next);
  };
  const [mascotOn, setMascotOn] = useState(() => mascotWanted());
  const narrow = useMediaQuery(NARROW_QUERY);
  const compact = useMediaQuery(COMPACT_AGENT_QUERY);
  const reduced = useMediaQuery(REDUCED_QUERY);
  const launcherRef = useRef<HTMLButtonElement>(null);

  // 창을 내렸다 다시 열어도 입력 중이던 글과 대화 스크롤 위치가 그대로 남도록 도크에 보관한다
  const [draftText, setDraftText] = useState("");
  const savedScrollTopRef = useRef<number | null>(null);

  // 창 열기·내리기 애니메이션: 닫힐 때 곧바로 언마운트하지 않고 180ms 동안 접히는 연출을 재생한다
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const wasMounted = useRef(mounted);

  useEffect(() => {
    if (open) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setClosing(false);
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const effectsOff =
      typeof document !== "undefined" && document.documentElement.dataset.effects === "off";
    const instant = reduced || effectsOff || import.meta.env.MODE === "test";
    if (instant) {
      setClosing(false);
      setMounted(false);
      return;
    }
    setClosing(true);
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
      closeTimerRef.current = null;
    }, WINDOW_CLOSE_MS);
  }, [open, mounted, reduced]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  // 모바일·태블릿·터치 환경에서는 마스코트 돌아다니기 기능을 아예 마운트하지 않는다(타이머·애니메이션·리스너 미실행)
  const roaming = mascotOn && !narrow && !compact;
  // 내리기 애니메이션이 끝난 뒤 런처(또는 마스코트)가 다시 나타난다
  const showLauncher = !mounted && !roaming && !hideLauncher;

  // 창이 완전히 내려간 뒤 열기 버튼으로 초점을 돌려준다
  useEffect(() => {
    if (wasMounted.current && !mounted) {
      (launcherRef.current ?? returnFocusRef?.current)?.focus({ preventScroll: true });
    }
    wasMounted.current = mounted;
  }, [mounted, returnFocusRef]);

  const changeMascot = (on: boolean) => {
    writeMascot(on);
    setMascotOn(mascotWanted()); // 주소의 ?mascot= 이 있으면 그쪽이 우선이다
  };

  const launcherCls = [
    styles.launcher,
    hideFloatingOnMobile ? styles.hideMobile : "",
    drawerOpen ? styles.drawerOffset : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      {showLauncher && (
        <button
          ref={launcherRef}
          type="button"
          className={launcherCls}
          data-tour="agent-fab"
          aria-label="에이전트 열기"
          aria-controls="agent-window"
          aria-expanded={false}
          onClick={() => setOpen(true)}
        >
          <img src="/mascot.png" alt="" width={30} height={32} className={styles.launcherIcon} />
          <span className={styles.launcherText}>AI에게 묻기</span>
        </button>
      )}
      {roaming && !mounted && <Mascot visible onOpen={() => setOpen(true)} />}
      {mounted && (
        <AgentWindow
          closing={closing}
          onClose={() => setOpen(false)}
          mascotOn={mascotOn}
          onMascotChange={changeMascot}
          siteContext={siteContext}
          prefill={prefill}
          draft={draftText}
          onDraftChange={setDraftText}
          initialScrollTop={savedScrollTopRef.current}
          onScrollTopChange={(top) => {
            savedScrollTopRef.current = top;
          }}
        />
      )}
    </>
  );
}
