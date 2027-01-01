// 에이전트 창(v3 외형·마크다운 + v2 chatStore·카드·최근 대화·리포트 내려받기·고스트 제안 연결).
// - 자유 이동: 머리(빈 곳)나 왼쪽 위 손잡이를 끌어 어디로든 옮긴다. 방향키로 조금씩, 더블클릭·Home으로 원래 자리.
// - 자유 크기 조절: 가장자리 4곳 + 모서리 4곳을 끌어 폭·높이를 바꾼다. 방향키로 미세 조절, 가장자리 더블클릭은 그 방향만 기본 크기로.
// - 위치·크기·모드는 이 브라우저에만 저장한다(localStorage). 계산은 frameGeometry.ts(순수 로직).
// - 사이드(기본)/전체 모드, Esc는 최근 대화 → 전체 → 사이드 → 닫기. 폭 640px 이하에서는 전체 시트(이동·크기 조절 없음).
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { isPreviewMode } from "../preview/mode"; // PREVIEW-ONLY
import { isReplayMode } from "../replay/clock";
import { useSelection } from "../state/selection";
import AgentMarkdown from "./AgentMarkdown";
import {
  COMPOSER_MAX_HEIGHT,
  charCounterInfo,
  composerMaxHeightFor,
  formatClockTime,
  formatRelativeTime,
  waitingCopy,
} from "./agentUiHelpers";
import CardLauncher from "./cards/CardLauncher";
import InlineForm from "./cards/InlineForm";
import { planFromPreset, planFromServer, type Picked } from "./cards/plan";
import ToolTable from "./cards/ToolTable";
import ToolChart from "./cards/ToolChart";
import {
  type BriefingRef,
  CARD_URL,
  agentHeaders,
  lawByAi,
  listConversations,
  loadConversation,
  openForm,
  pickTarget,
  postPlan,
  replayTables,
  sendMessage,
  sendSignal,
  showCards,
  startNewChat,
  useChat,
  type NextCard,
  type RecentConversation,
  type Step,
} from "./chatStore";
import * as G from "./frameGeometry";
import { readMode, readRect, writeMode, writeRect, type FrameMode } from "./prefs";
import { downloadCsv, printReport } from "./reportExport";
import { chooseStarters, useScene } from "./starters";
import {
  COMPACT_AGENT_QUERY,
  MOBILE_SHEET_QUERY,
  REDUCED_QUERY,
  WIDE_QUERY,
  useMediaQuery,
} from "./useMediaQuery";
import styles from "./AgentWindow.module.css";

/** 입력창 안내 문구: 예시 질문을 돌려 가며 보여 준다(무엇을 물을 수 있는지 알리는 도움말 역할) */
export const PLACEHOLDERS = [
  "예: 가나에너지 2번 굴뚝 어제 최댓값",
  "예: 이 굴뚝 지금 값",
  "예: 경기 지역 지금 초과한 곳",
  "예: 정도검사는 얼마나 자주 받나",
  "예: 어제 운영 요약 보고",
];
const STEP = 16, BIG_STEP = 64;
const RECENT_CLOSE_MS = 160;
const NEW_CHAT_TOAST_TEXT = isReplayMode()
  ? "새 대화를 시작했어요"
  : "새 대화를 시작했어요 · 이전 대화는 '최근 대화'에서 열 수 있어요";

const vp = (): G.Viewport => ({
  w: document.documentElement.clientWidth || window.innerWidth,
  h: document.documentElement.clientHeight || window.innerHeight,
});

/** 이번 세션에서 새로 도착한 에이전트 답변의 수신 시각(복원·이전 대화는 chatStore에 시각이 없으므로 비워 둔다) */
const receivedAtMap = new Map<number, number>();

/** 답을 기다리는 동안 말풍선 안에서 점 3개가 차례로 튀고, 경과 시간에 따라 안내 문장을 바꾼다 */
function ThinkingIndicator({ onStageChange }: { onStageChange?: (copy: string) => void }) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const copy = waitingCopy(elapsedSec);
  const lastCopyRef = useRef("");

  useEffect(() => {
    setElapsedSec(0);
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (copy !== lastCopyRef.current) {
      lastCopyRef.current = copy;
      onStageChange?.(copy);
    }
  }, [copy, onStageChange]);

  return (
    <div className={`${styles.msg} ${styles.agent} ${styles.withMoki} ${styles.thinkingMsg}`} role="status">
      {/* 12-08: 답을 기다리는 동안 모키가 고개를 끄덕인다 */}
      <img src="/mascot.png" alt="" width={32} height={34} className={styles.mokiAvatar} data-thinking="1" />
      <div className={styles.thinkingRow}>
        <span className={styles.typingDots} aria-hidden="true">
          <span className={styles.dot} />
          <span className={styles.dot} />
          <span className={styles.dot} />
        </span>
        <span className={styles.thinkingText}>{copy}</span>
      </div>
    </div>
  );
}

const KIND_ICON: Record<string, string> = { regex: "🔵", guardrail: "🛡️", bedrock: "🟠", code: "⚪", db: "🟢", card: "🟣" };
const KIND_NAME: Record<string, string> = { regex: "정규식", guardrail: "가드레일", bedrock: "Bedrock", code: "코드", db: "DB", card: "카드" };

/** 답을 내기까지 통과한 단계. 정규식 흐름을 손볼 때 어디서 갈렸는지 보려고 답 아래에 접어서 보여 준다(누르면 펼침). */
function PathView({ steps }: { steps: Step[] }) {
  if (!steps.length) return null;
  // Bedrock 모델 호출 수(도구 고르기·법령 요약·연결 요약 단계). 토큰 합은 마지막 '요약' 단계에 있다
  const bedrock = steps.filter((s) => s.kind === "bedrock").length;
  return (
    <details className={styles.path} aria-label="통과한 단계">
      <summary>응답 흐름 보기{bedrock ? ` · Bedrock ${bedrock}회 호출` : " · Bedrock 호출 없음"}</summary>
      <ol>
        {steps.map((s, i) => (
          <li key={i}>
            <span title={KIND_NAME[s.kind] ?? s.kind}>{KIND_ICON[s.kind] ?? "·"}</span> {s.stage}
            {s.detail ? <em> — {s.detail}</em> : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

export interface AgentSiteContext {
  siteId: string;
  siteName: string;
  stackCode: string | null;
  summary: string;
  initialPrompt?: string;
  /** 서랍의 '이 굴뚝으로 묻기'를 누른 때. 바뀌면 입력칸에 이름을 회색 제안으로 보인다(spec 325) */
  askNonce?: number;
}

export interface AgentPrefill {
  text: string;
  seq: number;
  /** 첫 화면 브리핑 질문이면 그 번호·대상. 글을 고치지 않고 보낼 때만 서버에 함께 보낸다 */
  briefing?: BriefingRef;
}

interface Props {
  onClose: () => void;
  closing?: boolean;
  mascotOn: boolean;
  onMascotChange: (on: boolean) => void;
  siteContext?: AgentSiteContext | null;
  /** 하위 호환: 외부에서 입력칸에 직접 문구를 채워 넣을 때 사용 */
  prefill?: AgentPrefill | null;
  /** 창을 내렸다 다시 열 때 입력 중이던 글을 이어 쓰기 위한 선택적 외부 상태 */
  draft?: string;
  onDraftChange?: (next: string) => void;
  /** 창을 내렸다 다시 열 때 대화 영역 스크롤 위치 복원용 */
  initialScrollTop?: number | null;
  onScrollTopChange?: (top: number | null) => void;
}

const GripIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="6" r="1.7" /><circle cx="15" cy="6" r="1.7" /><circle cx="9" cy="12" r="1.7" /><circle cx="15" cy="12" r="1.7" /><circle cx="9" cy="18" r="1.7" /><circle cx="15" cy="18" r="1.7" /></svg>
);

const CopyIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M5 13l4 4L19 7" />
  </svg>
);

export default function AgentWindow({
  onClose,
  closing = false,
  mascotOn,
  onMascotChange,
  siteContext,
  prefill = null,
  draft,
  onDraftChange,
  initialScrollTop = null,
  onScrollTopChange,
}: Props) {
  const wide = useMediaQuery(WIDE_QUERY);
  const compactQuery = useMediaQuery(COMPACT_AGENT_QUERY);
  const mobileSheet = useMediaQuery(MOBILE_SHEET_QUERY);
  const simplified = compactQuery || !wide;
  const compactKind: "mobile" | "tablet" | undefined = simplified
    ? mobileSheet
      ? "mobile"
      : "tablet"
    : undefined;
  const reduced = useMediaQuery(REDUCED_QUERY);
  const [mode, setModeState] = useState<FrameMode>(() => readMode());
  const [rect, setRectState] = useState<G.Rect | null>(() => readRect(vp()));
  const [dragging, setDragging] = useState(false);
  const messages = useChat((s) => s.messages);
  const conversationId = useChat((s) => s.conversationId); // 최근 대화 목록에서 지금 대화는 불러오지 않게
  const [innerText, setInnerText] = useState(() => draft ?? "");
  const text = draft !== undefined ? draft : innerText;
  const setText = useCallback(
    (next: string) => {
      setInnerText(next);
      onDraftChange?.(next);
    },
    [onDraftChange],
  );
  // 서랍에서 연 굴뚝 이름 제안(회색). 에이전트는 화면 선택을 모른다: 사용자가 받아들인 이름만 질문 글로 간다(spec 325)
  const [ghost, setGhost] = useState<string | null>(null);
  const pending = useChat((s) => s.pending); // 답을 기다리는 동안 입력 중 표시와 마스코트 생각 동작을 보여 준다
  const rectRef = useRef(rect);
  rectRef.current = rect;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const simplifiedRef = useRef(simplified);
  simplifiedRef.current = simplified;
  const active = !simplified && wide && mode === "side"; // 이동·크기 조절이 켜지는 조건(데스크톱 전용)
  const activeRef = useRef(active);
  activeRef.current = active;
  const cleanupRef = useRef<(() => void) | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [composerMaxH, setComposerMaxH] = useState<number>(COMPOSER_MAX_HEIGHT);

  // 스크린리더용 polite 알림(진행 안내·새 답변 도착)
  const [liveStatus, setLiveStatus] = useState("");
  const announce = useCallback((msg: string) => {
    setLiveStatus("");
    requestAnimationFrame(() => setLiveStatus(msg));
  }, []);

  // 답변 복사 피드백(1.5초 동안 '복사됨')
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const copyMessage = useCallback((id: number, content: string) => {
    const markCopied = () => {
      setCopiedId(id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
        copyTimerRef.current = null;
      }, 1500);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(content).then(markCopied).catch(() => {});
    }
  }, []);

  // 새 대화 토스트(2초간 대화 영역 상단에 짧게 표시)
  const [toastText, setToastText] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastText(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastText(null);
      toastTimerRef.current = null;
    }, 2000);
  }, []);

  // 위로 올려 읽는 중 새 에이전트 답이 도착하면 띄우는 "새 답변 ↓" 알약
  const [unreadAgentId, setUnreadAgentId] = useState<number | null>(null);

  // 모바일 가상 키보드 대응(visualViewport)
  const [mobileViewportStyle, setMobileViewportStyle] = useState<CSSProperties | null>(null);

  const setRect = (next: G.Rect | null) => {
    rectRef.current = next;
    setRectState(next);
  };
  const commit = (next: G.Rect) => { setRect(next); writeRect(next); };
  const reset = () => { setRect(null); writeRect(null); };
  const setMode = (m: FrameMode) => { setModeState(m); writeMode(m); };

  // ── 끌기(이동·크기 조절) ─────────────────────────────────────
  // 끄는 동안의 움직임·놓기는 window에서 받는다(포인터 캡처가 풀려도 끊기지 않게)
  const begin = (e: React.PointerEvent<HTMLElement>, kind: "move" | "size", edge?: G.Edge) => {
    if (!activeRef.current || e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget, id = e.pointerId, sx = e.clientX, sy = e.clientY;
    const start = rectRef.current ?? G.defaultRect(vp()); // 기본 위치는 CSS와 같은 값이다
    try { el.setPointerCapture?.(id); } catch { /* 지원하지 않아도 window 리스너로 진행 */ }
    setDragging(true);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      setRect(kind === "move" ? G.moveRect(start, dx, dy, vp()) : G.resizeRect(start, edge as G.Edge, dx, dy, vp()));
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      cleanupRef.current = null;
    };
    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== undefined && ev.pointerId !== id) return;
      stop();
      try { el.releasePointerCapture?.(id); } catch { /* 이미 놓임 */ }
      setDragging(false);
      if (rectRef.current) writeRect(rectRef.current); // 움직였을 때만 저장한다
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    cleanupRef.current = stop;
  };

  const onGripKey = (e: React.KeyboardEvent) => {
    if (!active) return;
    if (e.key === "Home") { e.preventDefault(); reset(); return; }
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    commit(G.nudge(rectRef.current ?? G.defaultRect(vp()), e.key, e.shiftKey ? BIG_STEP : STEP, vp()));
  };
  const onEdgeKey = (e: React.KeyboardEvent, edge: G.Edge) => {
    if (!active || !e.key.startsWith("Arrow")) return;
    e.preventDefault();
    commit(G.resizeByKey(rectRef.current ?? G.defaultRect(vp()), edge, e.key, e.shiftKey ? BIG_STEP : STEP, vp()));
  };

  // 내 최근 대화(spec 323 후속): 서버에 저장된 본인 대화를 골라 이어 간다
  const [recentOpen, setRecentOpen] = useState(false);
  const [recentMounted, setRecentMounted] = useState(false);
  const [recentClosing, setRecentClosing] = useState(false);
  const recentCloseTimerRef = useRef<number | null>(null);
  const recentOpenRef = useRef(false);
  recentOpenRef.current = recentOpen;
  const [pdfBusy, setPdfBusy] = useState<number | null>(null); // AI 요약을 기다리는 동안(최대 11초) 같은 버튼을 다시 누르지 않게
  const [recent, setRecent] = useState<RecentConversation[] | null>(null);
  const [recentLoading, setRecentLoading] = useState(false);
  const [recentError, setRecentError] = useState(false);
  const [recentNote, setRecentNote] = useState<string | null>(null);

  const closeRecent = useCallback(() => {
    if (!recentOpenRef.current) return;
    setRecentOpen(false);
    const instant = reduced || import.meta.env.MODE === "test";
    if (instant) {
      setRecentClosing(false);
      setRecentMounted(false);
      return;
    }
    setRecentClosing(true);
    if (recentCloseTimerRef.current !== null) window.clearTimeout(recentCloseTimerRef.current);
    recentCloseTimerRef.current = window.setTimeout(() => {
      setRecentMounted(false);
      setRecentClosing(false);
      recentCloseTimerRef.current = null;
    }, RECENT_CLOSE_MS);
  }, [reduced]);

  const fetchRecent = useCallback(() => {
    setRecentLoading(true);
    setRecentError(false);
    setRecent(null);
    setRecentNote(null);
    listConversations()
      .then((r) => {
        setRecentLoading(false);
        setRecent(r.items);
        if (!r.enabled) setRecentNote("로컬에서는 대화를 서버에 저장하지 않습니다.");
        else if (r.items.length === 0) setRecentNote("아직 남은 대화가 없어요");
        else setRecentNote(null);
      })
      .catch(() => {
        setRecentLoading(false);
        setRecentError(true);
        setRecentNote("목록을 불러오지 못했어요.");
      });
  }, []);

  const toggleRecent = () => {
    if (recentOpen) {
      closeRecent();
      return;
    }
    if (recentCloseTimerRef.current !== null) {
      window.clearTimeout(recentCloseTimerRef.current);
      recentCloseTimerRef.current = null;
    }
    setRecentClosing(false);
    setRecentMounted(true);
    setRecentOpen(true);
    fetchRecent();
  };

  const pickRecent = (id: string) => {
    loadConversation(id).then((ok) => {
      if (ok) closeRecent();
      else setRecentNote("이 대화를 불러오지 못했습니다(보존 기간이 지났거나 지워졌을 수 있습니다).");
    });
  };

  // ── 환경 변화·정리 ───────────────────────────────────────────
  // 모바일·태블릿 단순화 모드로 전환되면 진행 중이던 끌기만 즉시 정리한다
  useEffect(() => {
    if (!simplified) return;
    cleanupRef.current?.();
    setDragging(false);
  }, [simplified]);

  // 데스크톱 자유 이동/크기 조절이 활성일 때만 창 크기 보정 리스너를 붙인다
  useEffect(() => {
    if (!active) return;
    const onResize = () => { if (rectRef.current) commit(G.clampRect(rectRef.current, vp())); };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (recentOpenRef.current) { closeRecent(); return; }
      if (simplifiedRef.current) { onCloseRef.current(); return; }
      if (modeRef.current === "full") setMode("side"); else onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    // 모바일·태블릿·터치 환경에서는 열자마자 가상 키보드가 자동으로 올라오지 않게 초점을 주지 않는다
    const isDesktop =
      typeof window !== "undefined" &&
      !!window.matchMedia?.(WIDE_QUERY).matches &&
      !window.matchMedia?.(COMPACT_AGENT_QUERY).matches;
    if (isDesktop) inputRef.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      cleanupRef.current?.();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (recentCloseTimerRef.current !== null) window.clearTimeout(recentCloseTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeRecent]);

  // 스크롤: 새 글이 오면 아래로 따라가되, 답의 첫 줄이 대화 영역 위에 닿으면 더 내리지 않는다(긴 표가 와도 답을 처음부터 읽는다).
  // 사용자가 위로 올려 읽고 있으면(아래에서 떨어져 있으면) 움직이지 않고 새 답변 알림 알약을 띄운다.
  const msgRefs = useRef(new Map<number, HTMLDivElement>());
  const stick = useRef(true);
  const prevLenRef = useRef(messages.length);
  const prevLastIdRef = useRef<number | null>(messages[messages.length - 1]?.id ?? null);

  const scrollTargetForMessage = (el: HTMLDivElement, msgId: number, who: "user" | "agent") => {
    const node = msgRefs.current.get(msgId);
    const bottom = Math.max(0, el.scrollHeight - el.clientHeight);
    const top = node && who === "agent"
      ? node.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 12
      : bottom;
    return Math.max(0, Math.min(bottom, top));
  };

  const follow = () => {
    const el = logRef.current;
    if (!el || !stick.current) return;
    const last = messages[messages.length - 1];
    const bottom = Math.max(0, el.scrollHeight - el.clientHeight);
    const want = last ? scrollTargetForMessage(el, last.id, last.who) : bottom;
    if (want > el.scrollTop) el.scrollTop = want;
  };

  const onLogScroll = () => {
    const el = logRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    stick.current = nearBottom;
    if (nearBottom) setUnreadAgentId(null);
    onScrollTopChange?.(el.scrollTop);
  };

  // 창을 내렸다 다시 열었을 때 이전 스크롤 위치 복원
  const scrollRestoredRef = useRef(false);
  useEffect(() => {
    if (scrollRestoredRef.current) return;
    scrollRestoredRef.current = true;
    const el = logRef.current;
    if (!el || initialScrollTop === null) return;
    el.scrollTop = initialScrollTop;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  }, [initialScrollTop]);

  const jumpToUnread = () => {
    const el = logRef.current;
    if (!el || unreadAgentId === null) return;
    const want = scrollTargetForMessage(el, unreadAgentId, "agent");
    if (typeof el.scrollTo === "function") {
      el.scrollTo({ top: want, behavior: reduced ? "auto" : "smooth" });
    } else {
      el.scrollTop = want;
    }
    stick.current = true;
    setUnreadAgentId(null);
  };

  // 모바일·태블릿 가상 키보드 대응: visualViewport 높이와 오프셋을 따라 입력창·마지막 메시지가 가리지 않게 맞춘다
  useEffect(() => {
    if (!simplified || typeof window === "undefined" || !window.visualViewport) {
      setMobileViewportStyle(null);
      return;
    }
    const vv = window.visualViewport;
    const sync = () => {
      const keyboardVisible = window.innerHeight - vv.height > 80 || vv.offsetTop > 0;
      if (keyboardVisible) {
        if (mobileSheet) {
          setMobileViewportStyle({
            top: `${Math.max(0, vv.offsetTop)}px`,
            height: `${vv.height}px`,
            maxHeight: `${vv.height}px`,
            bottom: "auto",
          });
        } else {
          setMobileViewportStyle({
            top: `${Math.max(12, vv.offsetTop + 12)}px`,
            height: `${Math.max(240, vv.height - 24)}px`,
            maxHeight: `${Math.max(240, vv.height - 24)}px`,
            bottom: "auto",
          });
        }
        requestAnimationFrame(() => follow());
      } else {
        setMobileViewportStyle(null);
      }
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simplified, mobileSheet]);

  useEffect(() => {
    if (messages.length === 0) {
      revealed.clear(); // 새 대화: id가 다시 1부터 시작한다
      receivedAtMap.clear();
      setUnreadAgentId(null);
      stick.current = true;
      prevLenRef.current = 0;
      prevLastIdRef.current = null;
      return;
    }

    const last = messages[messages.length - 1];
    const appended = messages.length > prevLenRef.current || last.id !== prevLastIdRef.current;
    prevLenRef.current = messages.length;
    prevLastIdRef.current = last.id;

    if (appended) {
      if (last.who === "agent" && !last.restored && !receivedAtMap.has(last.id)) {
        receivedAtMap.set(last.id, Date.now());
      }
      if (last.who === "user") {
        // 사용자가 새 질문을 보낸 경우 항상 따라 내려간다
        stick.current = true;
        setUnreadAgentId(null);
        follow();
      } else if (last.who === "agent") {
        if (stick.current) {
          setUnreadAgentId(null);
          follow();
        } else if (!last.restored) {
          // 위로 올려 읽는 중 새 답변이 도착하면 강제로 내리지 않고 알약을 띄운다
          setUnreadAgentId(last.id);
          announce("새 답변이 도착했어요");
        }
      }
    } else if (pending && stick.current) {
      follow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, pending]);

  useEffect(() => {
    follow(); // 있던 말풍선만 바뀜(표 다시 보기 등): 아래에 붙어 읽던 중일 때만 따라간다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);

  // 서랍의 '이 굴뚝으로 묻기'를 누를 때만 회색 제안(ghost)을 띄운다(지도 클릭만으로는 띄우지 않음)
  useEffect(() => {
    if (!siteContext?.askNonce || siteContext.initialPrompt) return;
    // '사업장 N번 굴뚝': 뒤에 질문을 이어 쓰기 자연스러운 꼴(12-07). 서버는 '굴뚝 N'과 같은 굴뚝으로 읽는다(targets.Known)
    setGhost(`${siteContext.stackCode ? `${siteContext.siteName} ${siteContext.stackCode}번 굴뚝` : siteContext.siteName} `);
    inputRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteContext?.askNonce]);

  const acceptGhost = () => {
    if (!ghost) return;
    setText(ghost);
    setGhost(null);
    inputRef.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!siteContext?.initialPrompt) return;
    setText(siteContext.initialPrompt);
    inputRef.current?.focus({ preventScroll: true });
  }, [siteContext?.siteId, siteContext?.initialPrompt]);

  // 하위 호환: prefill prop이 직접 전달된 경우
  const appliedSeqRef = useRef<number>(0);
  const prefillRef = useRef<AgentPrefill | null>(null); // 브리핑 질문: 보낼 때 글이 그대로면 번호·대상을 함께 보낸다
  useEffect(() => {
    if (!prefill || !prefill.text || prefill.seq === appliedSeqRef.current) return;
    appliedSeqRef.current = prefill.seq;
    prefillRef.current = prefill;
    setText(prefill.text);
    setGhost(null);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      const end = prefill.text.length;
      try { el.setSelectionRange(end, end); } catch { /* ignore */ }
      grow();
    });
  }, [prefill]);

  // ── 대화 ─────────────────────────────────────────────────────
  // 창 높이에 맞춰 입력창 최대 높이를 창 높이의 40%(160~320px)로 동적 갱신한다
  const syncComposerMax = useCallback(() => {
    const ph = panelRef.current?.clientHeight ?? 0;
    const next = composerMaxHeightFor(ph);
    setComposerMaxH(next);
    return next;
  }, []);

  const grow = useCallback(
    (explicitText?: string) => {
      const el = inputRef.current;
      if (!el) return;
      const maxH = syncComposerMax();
      const val = explicitText !== undefined ? explicitText : el.value;
      if (!val) {
        el.style.height = "";
        el.style.overflowY = "hidden";
      } else {
        el.style.height = "auto";
        const h = Math.min(el.scrollHeight, maxH);
        el.style.height = `${h}px`;
        el.style.overflowY = el.scrollHeight > maxH ? "auto" : "hidden";
      }
      if (stick.current) {
        requestAnimationFrame(() => {
          const log = logRef.current;
          if (log && stick.current) log.scrollTop = log.scrollHeight;
        });
      }
    },
    [syncComposerMax],
  );

  useEffect(() => {
    const panel = panelRef.current;
    syncComposerMax();
    if (!panel || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      grow();
    });
    ro.observe(panel);
    return () => ro.disconnect();
  }, [syncComposerMax, grow]);

  useEffect(() => {
    grow(text);
  }, [text, mode, rect?.w, rect?.h, mobileViewportStyle, grow]);

  // 지도에서 고른 굴뚝(카드 폼·첫 화면 카드용). 자유 입력은 서버에 보내지 않는다(spec 325).
  const selSite = useSelection((s) => s.selectedSiteId);
  const selCode = useSelection((s) => s.selectedStackCode);
  const selRef = useRef<string | null>(null);
  const selSiteRef = useRef<string | null>(null);
  selSiteRef.current = selSite ?? null;
  const shownCode = selCode ?? (siteContext && siteContext.siteId === selSite ? siteContext.stackCode : null);
  selRef.current = selSite && shownCode ? `${selSite}:${shownCode}` : null;
  const ctx = () => ({ stackId: selRef.current, siteId: selSiteRef.current });
  const picked: Picked | null = selSite || selCode ? { siteId: selSite ?? null, stackCode: shownCode ?? null } : null;

  // 첫 화면 카드 3장: 대시보드가 채워 둔 지금 상황(고른 굴뚝 상태·지도로 센 숫자·즐겨찾기)과 브라우저 시각으로 고른다
  const scene = useScene();
  const starters = chooseStarters(scene, new Date().getHours());
  const [starterError, setStarterError] = useState<string | null>(null);

  // 입력창 안내 문구를 몇 초마다 바꾼다(단순화 모드에서는 불필요한 타이머를 돌리지 않는다)
  const [ph, setPh] = useState(0);
  useEffect(() => {
    if (simplified) return;
    const id = window.setInterval(() => setPh((i) => (i + 1) % PLACEHOLDERS.length), 4500);
    return () => window.clearInterval(id);
  }, [simplified]);

  // '다르게 묻기': 폼을 띄운 답 바로 앞의 내 질문을 입력칸에 되돌린다(값을 고치지 않고 다시 묻는다)
  const rephrase = (agentMsgId: number) => {
    sendSignal("rephrase"); // 직전 답이 원한 것이 아니었을 수 있다는 검토 후보 신호
    const i = messages.findIndex((x) => x.id === agentMsgId);
    const q = [...messages.slice(0, i)].reverse().find((x) => x.who === "user");
    if (q?.text) setText(q.text);
    inputRef.current?.focus();
    requestAnimationFrame(() => grow(q?.text));
  };

  const handleNewChat = () => {
    startNewChat();
    receivedAtMap.clear();
    setUnreadAgentId(null);
    onScrollTopChange?.(null);
    if (recentOpenRef.current) closeRecent();
    showToast(NEW_CHAT_TOAST_TEXT);
    announce("새 대화를 시작했어요");
  };

  const submit = () => {
    const value = text.trim();
    if (!value || pending) return; // 답이 오기 전에는 다음 질문을 받지 않는다
    setText("");
    setGhost(null); // 제안은 첫 질문까지만(그 뒤는 직전 대화로 이어진다)
    requestAnimationFrame(() => grow(""));
    inputRef.current?.focus({ preventScroll: true });
    const pre = prefillRef.current;
    prefillRef.current = null;
    sendMessage(value, ctx(), pre?.briefing && pre.text.trim() === value ? pre.briefing : undefined);
  };

  const counter = charCounterInfo(text.length);
  const moved = active && rect;
  const style: CSSProperties | undefined = moved
    ? { left: rect.x, top: rect.y, width: rect.w, height: rect.h, right: "auto", bottom: "auto" }
    : simplified && mobileViewportStyle
      ? mobileViewportStyle
      : undefined;
  const full = !simplified && mode === "full";
  const showBackdrop = full || compactKind === "mobile";

  return (
    <>
      {showBackdrop && (
        <div
          className={`${styles.backdrop} ${compactKind === "mobile" ? styles.sheetBackdrop : ""} ${closing ? styles.backdropClosing : ""}`}
          aria-hidden="true"
          onClick={compactKind === "mobile" ? onClose : undefined}
        />
      )}
      <section
        ref={panelRef}
        id="agent-window"
        role="dialog"
        aria-label="에이전트 대화"
        className={`${styles.panel} ${dragging ? styles.dragging : ""} ${closing ? styles.panelClosing : ""}`}
        data-mode={simplified ? "compact" : mode}
        data-compact={compactKind}
        data-moved={moved ? "1" : undefined}
        data-closing={closing ? "1" : undefined}
        style={style}
      >
        {compactKind === "mobile" && (
          <div className={styles.sheetGrabberRow} aria-hidden="true">
            <span className={styles.sheetGrabber} />
          </div>
        )}
        <div
          className={styles.header}
          data-draggable={active || undefined}
          onPointerDown={active ? (e) => { if (!(e.target as HTMLElement).closest("button, input, textarea, a")) begin(e, "move"); } : undefined}
        >
          {active && (
            <button
              type="button"
              className={`${styles.btn} ${styles.grip}`}
              aria-label="창 이동 손잡이: 끌어서 옮기거나 방향키로 움직이세요. 더블클릭하면 원래 위치로 돌아갑니다"
              title="끌어서 창 이동 · 더블클릭하면 원래 위치"
              onPointerDown={(e) => begin(e, "move")}
              onDoubleClick={reset}
              onKeyDown={onGripKey}
            >
              <GripIcon />
            </button>
          )}
          <span className={styles.headMascot} data-thinking={pending ? "1" : undefined}>
            <img src="/mascot.png" alt="" width={36} height={36} className={styles.headIcon} />
            {pending && (
              <span className={styles.mascotDots} aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            )}
          </span>
          <div className={styles.title}>
            {simplified && <strong>AI 관제 도우미</strong>}
          </div>
          {!simplified && (
            <>
              {/* 화면 돌아다니기(마스코트) 스위치: 한 줄을 차지하지 않도록 머리에 둔다. 설명은 마우스를 올리면 보인다 */}
              <label className={styles.roam} title="화면 돌아다니기: 켜면 창을 닫았을 때 마스코트가 화면 가장자리를 돌아다닙니다. 끄면 우하단에 고정됩니다.">
                <span className={styles.roamText}>돌아다니기</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={mascotOn}
                  aria-label="화면 돌아다니기"
                  className={`${styles.switch} ${mascotOn ? styles.switchOn : ""}`}
                  onClick={() => onMascotChange(!mascotOn)}
                >
                  <span className={styles.thumb} />
                </button>
              </label>
              <button
                type="button"
                className={`${styles.btn} ${styles.toggle} ${styles.headerAction}`}
                aria-label={full ? "사이드 창으로 줄이기" : "전체 창으로 넓히기"}
                title={full ? "사이드 창으로 줄이기" : "전체 창으로 넓히기"}
                onClick={() => setMode(full ? "side" : "full")}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 17l-5-5 5-5" /><path d="M18 17l-5-5 5-5" /></svg>
                <span className={styles.mobileBtnLabel}>{full ? "좁게" : "넓게"}</span>
              </button>
            </>
          )}
          {/* 기록 재생에는 로그인이 없어 대화를 서버에 저장하지 않는다 */}
          {!isReplayMode() && (
            <button
              type="button"
              className={`${styles.btn} ${styles.headerAction}`}
              aria-label="최근 대화"
              aria-expanded={recentOpen}
              title="최근 대화: 서버에 남은 내 대화를 골라 이어 갑니다(보존 1달)"
              disabled={!CARD_URL || pending}
              onClick={toggleRecent}
            >
              {/* 시계 모양: 지난 대화 */}
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
              <span className={styles.btnLabel}>최근 대화</span>
              <span className={styles.mobileBtnLabel}>최근</span>
            </button>
          )}
          <button
            type="button"
            className={`${styles.btn} ${styles.headerAction}`}
            aria-label="새 대화 시작"
            title={isReplayMode() ? "새 대화: 지금 대화를 화면에서 지우고 새로 시작합니다." : "새 대화: 지금 대화를 화면에서 지우고 새로 시작합니다. 이전 대화는 서버에 보존 기간(1달) 동안 남습니다('최근 대화'에서 다시 열 수 있습니다)."}
            disabled={messages.length === 0 && !pending}
            onClick={handleNewChat}
          >
            {/* 새 글(종이+연필) 모양: 새로고침(↻)과 헷갈리지 않게 */}
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" /><path d="M17.5 3.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z" /></svg>
            <span className={styles.btnLabel}>새 대화</span>
            <span className={styles.mobileBtnLabel}>새 대화</span>
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.minimizeBtn}`}
            aria-label="창 내리기 (대화는 그대로 남아요)"
            title="창 내리기 (대화는 그대로 남아요)"
            onClick={onClose}
          >
            {simplified ? (
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12" /><path d="M18 6l-12 12" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12" /></svg>
            )}
          </button>
        </div>

        {recentMounted && (
          <div
            className={`${styles.recent} ${recentClosing ? styles.recentClosing : ""}`}
            role="dialog"
            aria-label="최근 대화"
            aria-busy={recentLoading}
          >
            <div className={styles.recentHead}>
              <strong>최근 대화</strong>
            </div>
            {recentLoading && (
              <div className={styles.recentSkeletons} aria-label="최근 대화 불러오는 중">
                <div className={styles.skelRow}><span className={styles.skelTitle} /><span className={styles.skelMeta} /></div>
                <div className={styles.skelRow}><span className={styles.skelTitle} /><span className={styles.skelMeta} /></div>
                <div className={styles.skelRow}><span className={styles.skelTitle} /><span className={styles.skelMeta} /></div>
              </div>
            )}
            {!recentLoading && recentError && (
              <div className={styles.recentErrorRow}>
                <p>{recentNote ?? "목록을 불러오지 못했어요."}</p>
                <button type="button" className={styles.retryBtn} onClick={fetchRecent}>다시 시도</button>
              </div>
            )}
            {!recentLoading && !recentError && recentNote && (
              <p className={styles.recentEmpty}>{recentNote}</p>
            )}
            {!recentLoading && !recentError && recent && recent.length > 0 && (
              <ul>
                {recent.map((c) => {
                  const isCurrent = c.conversation_id === conversationId;
                  return (
                    <li key={c.conversation_id}>
                      {/* 지금 대화는 다시 불러오지 않는다: 화면에 떠 있는 표·폼이 '다시 보기' 버튼으로 바뀌기 때문 */}
                      <button
                        type="button"
                        className={isCurrent ? styles.recentActive : undefined}
                        onClick={() => pickRecent(c.conversation_id)}
                        disabled={isCurrent}
                        aria-current={isCurrent ? "true" : undefined}
                      >
                        <span className={styles.recentTitle}>{c.title}</span>
                        <small className={styles.recentMeta}>
                          {isCurrent ? "지금 대화" : `${formatRelativeTime(c.last_at)} · ${c.turns}턴`}
                        </small>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        <div ref={logRef} className={styles.log} role="log" aria-live="polite" onScroll={onLogScroll}>
          {toastText && (
            <div className={styles.toastAnchor}>
              <div className={styles.toast} role="status">{toastText}</div>
            </div>
          )}
          <div className={styles.inner}>
            {messages.length === 0 && (
              <div className={styles.welcome}>
                <img src="/mascot.png" alt="" width={96} height={108} />
                <h3>무엇을 확인할까요?</h3>
                <p>
                  {CARD_URL
                    ? "굴뚝 이름, 물질, 기간을 말씀해 주세요."
                    : isPreviewMode() // PREVIEW-ONLY
                      ? "미리보기에서는 사용할 수 없음 — 연결된 운영 환경에서 AI에게 질문할 수 있습니다." // PREVIEW-ONLY
                      : "굴뚝 이름, 물질, 기간을 말씀해 주세요.\n지금은 화면 틀만 보여 드리는 미리보기입니다."}
                </p>
                <div className={styles.starters} role="group" aria-label="지금 볼 만한 것">
                  {starters.map(({ def, count }) => (
                    <button
                      key={def.id}
                      type="button"
                      className={styles.starter}
                      onClick={() => {
                        const made = planFromPreset(def, picked);
                        if ("error" in made) { setStarterError(made.error); return; }
                        setStarterError(null);
                        postPlan(count !== null ? `${def.title} · NOx ${count}곳` : def.title, made.plan, "starter");
                      }}
                    >
                      <span className={styles.starterText}>
                        {/* 숫자는 굴뚝 단위·NOx·가장 최근 값(실행 결과와 같은 정의) */}
                        <strong>{def.title}{count !== null && <> · <b className={styles.starterCount}>NOx {count}곳</b></>}</strong>
                        {def.hint && <small>{def.hint}</small>}
                      </span>
                      <span aria-hidden="true" className={styles.starterArrow}>›</span>
                    </button>
                  ))}
                </div>
                {starterError && <p className={styles.starterError} role="alert">{starterError}</p>}
              </div>
            )}
            {messages.map((m) => {
              const recvTs = m.who === "agent" ? receivedAtMap.get(m.id) : undefined;
              const isCopied = copiedId === m.id;
              return (
                <div
                  key={m.id}
                  ref={(el) => { if (el) msgRefs.current.set(m.id, el); else msgRefs.current.delete(m.id); }}
                  className={`${styles.msg} ${m.who === "user" ? styles.user : `${styles.agent} ${styles.notice} ${styles.withMoki}`} ${m.restored ? styles.noMotion : ""}`}
                >
                  {m.who === "agent" && (
                    <img src="/mascot.png" alt="" width={32} height={34} className={styles.mokiAvatar} />
                  )}
                  <Reveal
                    id={m.id}
                    text={m.text}
                    animate={m.who === "agent" && !!m.live && !m.restored}
                    pre={!!m.live}
                    markdown={m.who === "agent"}
                    onProgress={follow}
                  >
                    {m.lead?.by === "model" && <small>맨 위 요약은 AI가 아래 결과만 보고 쓴 글입니다. 숫자는 아래 문장과 표로 확인해 주십시오.</small>}
                    {lawByAi(m) && <small>문서를 찾은 뒤 AI가 요약한 답입니다. 아래 원문 인용으로 확인해 주십시오.</small>}
                    {m.result?.tool === "period_report" && m.result.status === "ok" && (
                      <div className={styles.chips}>
                        <button type="button" className={styles.chip} onClick={() => void downloadCsv(m.result!, CARD_URL, agentHeaders())}>CSV로 받기</button>
                        <button
                          type="button"
                          className={styles.chip}
                          disabled={pdfBusy === m.id}
                          onClick={() => { setPdfBusy(m.id); void printReport(m.result!).finally(() => setPdfBusy(null)); }}
                        >
                          {pdfBusy === m.id ? "AI 요약 만드는 중…" : "PDF로 받기"}
                        </button>
                      </div>
                    )}
                    {m.result && <ToolChart result={m.result} />}
                    {m.details?.length ? (
                      <details className={styles.more}>
                        <summary>자세히 보기</summary>
                        <p>{m.details.join("\n")}</p>
                        {m.result && <ToolTable result={m.result} />}
                      </details>
                    ) : (
                      m.result && <ToolTable result={m.result} />
                    )}
                    {m.extra?.map((r, i) => <div key={i}><ToolChart result={r} /><ToolTable result={r} /></div>)}
                    {m.form && (
                      <InlineForm
                        card={m.form.card}
                        args={m.form.args}
                        missing={m.form.missing}
                        picked={picked}
                        onRun={(summary, plan) => postPlan(summary, plan, "model")}
                        onRephrase={() => rephrase(m.id)}
                      />
                    )}
                    {m.pick && (
                      <div className={styles.chips}>
                        {m.pick.options.map((o) => (
                          <button key={o.id} type="button" className={styles.chip} onClick={() => pickTarget(m.pick as NonNullable<typeof m.pick>, o)}>{o.label}</button>
                        ))}
                      </div>
                    )}
                    {m.plan && !m.result && (
                      <details className={styles.more}>
                        <summary>만든 요청 계획 보기</summary>
                        <pre style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{JSON.stringify(m.plan, null, 2)}</pre>
                      </details>
                    )}
                    {m.replay && m.replay.state !== "done" && (
                      <div className={styles.chips}>
                        <button
                          type="button"
                          className={styles.chip}
                          disabled={m.replay.state === "loading"}
                          onClick={() => void replayTables(m.id).then(() => msgRefs.current.get(m.id)?.scrollIntoView?.({ block: "nearest" }))}
                        >
                          {m.replay.state === "loading" ? "다시 조회하는 중…" : m.replay.state === "error" ? "표 다시 보기(다시 시도)" : "표 다시 보기"}
                        </button>
                      </div>
                    )}
                    {m.replay?.notes?.length ? <small>{m.replay.notes.join(" ")}</small> : null}
                    {m.offerCards && (
                      <div className={styles.chips}>
                        <button type="button" className={styles.chip} onClick={() => showCards(true)}>카드로 묻기(AI 없이 조회)</button>
                      </div>
                    )}
                    {m.path && <PathView steps={m.path} />}
                    {m.who === "agent" && !m.live && !m.plan && <small>화면 틀 미리보기입니다. 입력한 내용은 어디로도 전송되지 않습니다.</small>}
                    {m.next && m.id === messages[messages.length - 1]?.id && !pending && <NextCardView next={m.next} />}
                  </Reveal>
                  {/* 복사·수신 시각은 답 맨 아래에 둔다(위에 띄우면 호버 때 답 첫 줄을 가렸다) */}
                  {m.who === "agent" && (m.text || recvTs !== undefined) && (
                    <div className={styles.msgActions}>
                      {recvTs !== undefined && (
                        <time className={styles.msgTime} dateTime={new Date(recvTs).toISOString()}>
                          {formatClockTime(recvTs)}
                        </time>
                      )}
                      {m.text && (
                        <button
                          type="button"
                          className={`${styles.copyBtn} ${isCopied ? styles.copyDone : ""}`}
                          aria-label={isCopied ? "복사됨" : "답변 복사"}
                          title={isCopied ? "복사됨" : "답변 글 복사"}
                          onClick={() => copyMessage(m.id, m.text ?? "")}
                        >
                          {isCopied ? <CheckIcon /> : <CopyIcon />}
                          {isCopied && <span>복사됨</span>}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {pending && <ThinkingIndicator onStageChange={announce} />}
          </div>
          {unreadAgentId !== null && (
            <div className={styles.unreadAnchor}>
              <button type="button" className={styles.unreadPill} onClick={jumpToUnread}>
                새 답변 ↓
              </button>
            </div>
          )}
        </div>

        {!simplified && (
          <CardLauncher
            picked={picked}
            onRun={(summary, plan) => postPlan(summary, plan, "help")}
          />
        )}

        <form className={styles.composer} onSubmit={(e) => { e.preventDefault(); submit(); }}>
          {ghost && !text && (
            <div className={styles.ghostRow}>
              <button
                type="button"
                className={styles.chip}
                onClick={acceptGhost}
                title="질문 앞에 이 이름을 넣습니다(에이전트는 화면 선택을 따로 보지 않습니다)"
              >
                {ghost.trim()} 넣기
              </button>
            </div>
          )}
          <div className={styles.composerRow}>
            {!simplified && (
              <button
                type="button"
                className={`${styles.btn} ${styles.help}`}
                aria-label="무엇을 물어볼 수 있나요"
                title="무엇을 물어볼 수 있나요"
                onClick={() => showCards(!useChat.getState().cardsOpen)}
              >
                ?
              </button>
            )}
            <label className={styles.sr} htmlFor="agent-window-input">질문 입력</label>
            <div className={styles.inputWrap}>
              <textarea
                ref={inputRef}
                id="agent-window-input"
                rows={2}
                maxLength={1000}
                style={{ maxHeight: composerMaxH }}
                className={counter.visible ? styles.hasCounter : undefined}
                placeholder={ghost && !text ? `${ghost.trim()} … (Tab으로 넣기)` : PLACEHOLDERS[ph]}
                value={text}
                onChange={(e) => { setText(e.target.value); grow(e.target.value); }}
                onKeyDown={(e) => {
                  if (ghost && !text && (e.key === "Tab" || e.key === "ArrowRight")) { e.preventDefault(); acceptGhost(); return; }
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
                }}
              />
              {counter.visible && (
                <span
                  className={`${styles.charCounter} ${counter.over ? styles.charCounterOver : ""}`}
                  aria-live="polite"
                >
                  {counter.text}
                </span>
              )}
            </div>
            <button
              type="submit"
              className={`${styles.btn} ${styles.send}`}
              aria-label="보내기"
              title={pending ? "답변을 기다리는 중입니다" : "보내기"}
              disabled={pending}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5" /><path d="M5 12l7-7 7 7" /></svg>
            </button>
          </div>
          {!CARD_URL && <p className={styles.foot}>모델이 연결되기 전이라 답변은 만들어지지 않습니다.</p>}
        </form>

        <div className={styles.sr} role="status" aria-live="polite" aria-atomic="true">
          {liveStatus}
        </div>

        {active && G.EDGES.map((edge) => {
          const side = edge.length === 1;
          return (
            <div
              key={edge}
              className={`${styles.edge} ${styles[`edge_${edge}`]}`}
              data-edge={edge}
              role={side ? "separator" : undefined}
              aria-orientation={side ? (edge === "n" || edge === "s" ? "horizontal" : "vertical") : undefined}
              aria-hidden={side ? undefined : true}
              tabIndex={side ? 0 : undefined}
              aria-label={side ? `${G.EDGE_LABEL[edge]}: 끌어서 크기 조절, 방향키로 미세 조절, 더블클릭하면 이 방향만 기본 크기` : undefined}
              title={side ? "끌어서 크기 조절" : undefined}
              onPointerDown={(e) => begin(e, "size", edge)}
              onKeyDown={(e) => onEdgeKey(e, edge)}
              onDoubleClick={() => commit(G.resetEdge(rectRef.current ?? G.defaultRect(vp()), edge, vp()))}
            />
          );
        })}
      </section>
    </>
  );
}

/** 이미 차례로 보여 준 답(창을 닫았다 열어도 다시 흘리지 않는다). 새 대화면 비운다. */
const revealed = new Set<number>();
/** 시험·'동작 줄이기' 설정에서는 바로 다 보여 준다 */
const canAnimate = () =>
  import.meta.env.MODE !== "test" && !(typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/** 글을 흘리는 속도: 25ms마다 2글자 = 초당 약 80글자(길이와 관계없이 같은 속도). */
const REVEAL_TICK_MS = 25;
const REVEAL_CHARS_PER_TICK = 2;

/**
 * 답을 한 번에 내지 않고 차례로 보여 준다: 글은 일정한 속도(초당 약 80글자)로 흘리고, 다 나온 뒤 표·버튼을 띄운다.
 * 긴 답은 시간이 걸리므로 글을 누르면 바로 다 보여 준다.
 * 에이전트 메시지는 v3 AgentMarkdown으로 렌더링하여 법령 RAG 마크다운·표·인용 배지를 그대로 지원한다.
 */
function Reveal({
  id,
  text,
  animate,
  pre,
  markdown,
  onProgress,
  children,
}: {
  id: number;
  text?: string;
  animate: boolean;
  pre: boolean;
  markdown: boolean;
  onProgress: () => void;
  children: ReactNode;
}) {
  const chars = Array.from(text ?? ""); // 글자(코드 포인트) 단위로 자른다
  const instant = !animate || revealed.has(id) || !canAnimate();
  const [n, setN] = useState(instant ? chars.length : 0);
  const timer = useRef<number | null>(null);
  const stop = () => { if (timer.current !== null) { window.clearInterval(timer.current); timer.current = null; } };
  useEffect(() => {
    if (instant) { revealed.add(id); return; }
    let i = 0;
    timer.current = window.setInterval(() => {
      i = Math.min(chars.length, i + REVEAL_CHARS_PER_TICK);
      setN(i);
      onProgress();
      if (i >= chars.length) { stop(); revealed.add(id); }
    }, REVEAL_TICK_MS);
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const done = n >= chars.length;
  const skip = () => { if (!done) { stop(); revealed.add(id); setN(chars.length); } };
  useEffect(() => { if (done) onProgress(); }, [done]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = done ? (text ?? "") : chars.slice(0, n).join("");
  return (
    <>
      {text && (
        markdown ? (
          <div
            aria-busy={!done}
            title={done ? undefined : "누르면 바로 다 보입니다"}
            onClick={skip}
          >
            <AgentMarkdown content={shown} />
          </div>
        ) : (
          <p
            style={pre ? { whiteSpace: "pre-wrap" } : undefined}
            aria-busy={!done}
            title={done ? undefined : "누르면 바로 다 보입니다"}
            onClick={skip}
          >
            {shown}
          </p>
        )
      )}
      {done && <div className={instant ? undefined : styles.rise}>{children}</div>}
    </>
  );
}

/** 꼬리물기 한 장: 서버가 방금 결과로 고른 다음 카드. [보기]는 그대로 실행, [조건 바꾸기]는 도움말 시트에서 그 카드 폼을 연다. */
function NextCardView({ next }: { next: NextCard }) {
  const plan = planFromServer(next.plan);
  if (!plan) return null;
  return (
    <div className={styles.next} role="group" aria-label="다음으로 볼 것">
      <button
        type="button"
        className={styles.nextRun}
        aria-label="보기"
        title={next.reason ? `${next.title} — ${next.reason}` : next.title}
        onClick={() => postPlan(next.title, plan, "next")}
      >
        <span className={styles.nextLabel}>다음</span>
        <span className={styles.nextTitle}>{next.title}</span>
        <span className={styles.nextArrow} aria-hidden="true">›</span>
      </button>
      <button
        type="button"
        className={styles.nextEdit}
        aria-label="조건 바꾸기"
        title="조건 바꾸기"
        onClick={() => openForm(next.plan.card, next.plan.args)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
      </button>
    </div>
  );
}
