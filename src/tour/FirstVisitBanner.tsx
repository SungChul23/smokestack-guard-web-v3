// 첫 방문 사용자에게 한 번만 보여주는 마스코트 "모키" 인사 카드
import { isReplayMode } from "../replay/clock";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { REDUCED_QUERY, useMediaQuery } from "../agent/useMediaQuery";
import styles from "./CoachTour.module.css";

interface Props {
  visible: boolean;
  onStart: () => void;
  onDismiss: () => void;
}

export const MOKI_GREETING_TITLE = "안녕하세요! 저는 아리랑의 관제 도우미 모키예요 👋";
const MOKI_GREETING_BODY = isReplayMode()
  ? "2026년 12월에 모은 전국 굴뚝 기록을 되풀이해 보여 드려요. 화면 사용법을 30초 만에 안내해 드릴까요?"
  : "전국 굴뚝의 배출 상태를 30분마다 지켜보고, 위험해지기 전에 먼저 알려 드려요. 화면 사용법을 30초 만에 안내해 드릴까요?";

const TITLE_CHARS = Array.from(MOKI_GREETING_TITLE);
const BUBBLE_DELAY_MS = 740;
const TYPE_INTERVAL_MS = 30; // ~0.96s for 32 chars

function readEffectsOff(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.dataset.effects === "off";
}

function useEffectsOff(): boolean {
  const [off, setOff] = useState(readEffectsOff);
  useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    setOff(readEffectsOff());
    const observer = new MutationObserver(() => setOff(readEffectsOff()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-effects"],
    });
    return () => observer.disconnect();
  }, []);
  return off;
}

export default function FirstVisitBanner({ visible, onStart, onDismiss }: Props) {
  const osReduced = useMediaQuery(REDUCED_QUERY);
  const effectsOff = useEffectsOff();
  const reduced = osReduced || effectsOff;

  const startBtnRef = useRef<HTMLButtonElement | null>(null);
  const [typedCount, setTypedCount] = useState<number>(() => (reduced ? TITLE_CHARS.length : 0));

  const typingDone = reduced || typedCount >= TITLE_CHARS.length;

  // 타이핑 연출: 말풍선이 나타난 뒤 첫 줄을 약 1초 동안 한 글자씩 보여 준다
  useEffect(() => {
    if (!visible) return;
    if (reduced) {
      setTypedCount(TITLE_CHARS.length);
      return;
    }

    setTypedCount(0);
    let intervalId: number | null = null;
    const delayId = window.setTimeout(() => {
      intervalId = window.setInterval(() => {
        setTypedCount((prev) => {
          const next = prev + 1;
          if (next >= TITLE_CHARS.length && intervalId !== null) {
            window.clearInterval(intervalId);
            intervalId = null;
          }
          return Math.min(next, TITLE_CHARS.length);
        });
      }, TYPE_INTERVAL_MS);
    }, BUBBLE_DELAY_MS);

    return () => {
      window.clearTimeout(delayId);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [visible, reduced]);

  // 열릴 때 [둘러보기 시작] 버튼에 초점 이동
  useEffect(() => {
    if (!visible) return;
    const frame = window.requestAnimationFrame(() => {
      startBtnRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [visible]);

  // Esc 키로 닫기 ("다음에"와 동일)
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, onDismiss]);

  const { visibleTitle, hiddenTitle } = useMemo(() => {
    if (typingDone) {
      return { visibleTitle: MOKI_GREETING_TITLE, hiddenTitle: "" };
    }
    return {
      visibleTitle: TITLE_CHARS.slice(0, typedCount).join(""),
      hiddenTitle: TITLE_CHARS.slice(typedCount).join(""),
    };
  }, [typedCount, typingDone]);

  const skipTyping = () => {
    if (!typingDone) {
      setTypedCount(TITLE_CHARS.length);
    }
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.aside
          key="moki-first-visit"
          role="dialog"
          aria-label="모키의 첫 방문 인사"
          className={styles.mokiWrap}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 150 }}
          animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
          exit={
            reduced
              ? { opacity: 0, transition: { duration: 0 } }
              : { opacity: 0, y: 140, transition: { duration: 0.24, ease: "easeIn" } }
          }
          transition={
            reduced
              ? { duration: 0.18, ease: "easeOut" }
              : { type: "spring", stiffness: 250, damping: 21, mass: 0.9 }
          }
        >
          <motion.div
            className={styles.mokiBubble}
            onClick={skipTyping}
            initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={
              reduced
                ? { duration: 0 }
                : { delay: 0.72, duration: 0.24, ease: [0.16, 1, 0.3, 1] }
            }
          >
            <div className={styles.mokiBadgeRow}>
              <span className={styles.mokiNameTag}>모키 · 관제 도우미</span>
            </div>

            <h2 className={styles.mokiTitle}>
              {typingDone ? (
                MOKI_GREETING_TITLE
              ) : (
                <>
                  <span>{visibleTitle}</span>
                  <span className={styles.mokiCaret} aria-hidden="true" />
                  <span className={styles.mokiGhost} aria-hidden="true">
                    {hiddenTitle}
                  </span>
                </>
              )}
            </h2>

            <p className={styles.mokiBody}>{MOKI_GREETING_BODY}</p>

            <div className={styles.mokiActions}>
              <button
                ref={startBtnRef}
                type="button"
                className={styles.mokiStartBtn}
                onClick={(e) => {
                  e.stopPropagation();
                  onStart();
                }}
              >
                둘러보기 시작
              </button>
              <button
                type="button"
                className={styles.mokiLaterBtn}
                onClick={(e) => {
                  e.stopPropagation();
                  onDismiss();
                }}
              >
                다음에
              </button>
            </div>
          </motion.div>

          <motion.div
            className={styles.mokiFigure}
            aria-hidden="true"
            initial={reduced ? undefined : { rotate: 0 }}
            animate={reduced ? undefined : { rotate: [0, -7, 7, -5, 4, 0] }}
            transition={
              reduced
                ? { duration: 0 }
                : { delay: 0.58, duration: 0.72, ease: "easeInOut" }
            }
          >
            <img
              src="/mascot.png"
              alt="아리랑 마스코트 모키"
              className={styles.mokiImg}
              width={124}
              height={140}
            />
          </motion.div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
