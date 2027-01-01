// 옵시디언 벤토 스타일 알림 센터 오버레이:
// - 상단 알림(벨) 버튼을 누르면 최신 벤토 디자인(다크 #141416 / 라이트 #FFFFFF, 블러 배경, 스프링 필터 탭)으로 열린다.
// - 굴뚝 카드를 눌러 상세 오버레이를 열어도 알림 창이 닫히지 않고 유지되어, 상세를 닫으면 바로 알림 목록으로 돌아온다.
import { isReplayMode } from "../replay/clock";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { formatSlot, type DayData, type Site } from "../data/model";
import { labelOf, type LevelKey } from "../logic/status";
import { computeFreshness } from "./freshness";
import { CloseIcon, SearchIcon } from "./icons";
import type { Notice } from "./notices";
import { formatPct } from "./TrendChart";
import { formatPpmPair, levelStreakAt, pollutantName, shortRegion, worstDetailAt } from "./siteMetrics";
import styles from "./NoticesPage.module.css";

type FilterKey = "all" | "favorites" | "exceed" | "risk" | "warn" | "caution" | "ok";

const LEVEL_COLORS: Record<LevelKey, string> = {
  exceed: "#e11d74",
  risk: "#e04b35",
  warn: "#e08a2c",
  caution: "#eab308",
  ok: "#3fbf93",
};

const ALERT_TABS: ReadonlyArray<{ key: Exclude<FilterKey, "favorites">; label: string }> = [
  { key: "all", label: "전체" },
  { key: "exceed", label: "초과" },
  { key: "risk", label: "위험" },
  { key: "warn", label: "경고" },
  { key: "caution", label: "주의" },
];

const RISING_TABS: ReadonlyArray<{ key: Exclude<FilterKey, "favorites">; label: string }> = [
  { key: "all", label: "전체" },
  { key: "risk", label: "위험" },
  { key: "warn", label: "경고" },
  { key: "caution", label: "주의" },
  { key: "ok", label: "정상" },
];

interface Props {
  open: boolean;
  items: readonly Notice[];
  sites: readonly Site[];
  day: DayData;
  latestMs: number | null;
  freshnessNowMs?: number;
  favoriteIds?: readonly string[];
  mode?: "alerts" | "rising";
  /** 굴뚝 상세 오버레이가 위에 열려 있을 때는 Esc가 상세만 닫고 알림 창을 유지한다 */
  detailOpen?: boolean;
  onClose: () => void;
  onPick: (n: Notice) => void;
}

export default function NoticesPage({
  open,
  items,
  sites,
  day,
  latestMs,
  freshnessNowMs,
  favoriteIds = [],
  mode = "alerts",
  detailOpen = false,
  onClose,
  onPick,
}: Props) {
  const reduced = useReducedMotion();
  const [filter, setFilter] = useState<FilterKey>("all");
  const [query, setQuery] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  // 알림 창이 새로 열릴 때만 필터·검색 초기화 (상세를 열었다 닫을 때는 유지)
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setFilter("all");
      setQuery("");
      requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }));
    }
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !detailOpen) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, detailOpen, onClose]);

  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const counts = useMemo(() => {
    const c: Record<FilterKey, number> = {
      all: items.length,
      favorites: 0,
      exceed: 0,
      risk: 0,
      warn: 0,
      caution: 0,
      ok: 0,
    };
    for (const it of items) {
      if (favoriteSet.has(it.siteId)) c.favorites++;
      if (
        it.level === "exceed" ||
        it.level === "risk" ||
        it.level === "warn" ||
        it.level === "caution" ||
        it.level === "ok"
      ) {
        c[it.level]++;
      }
    }
    return c;
  }, [items, favoriteSet]);

  const tabs = useMemo<ReadonlyArray<{ key: FilterKey; label: string }>>(() => {
    const base = mode === "rising" ? RISING_TABS : ALERT_TABS;
    if (favoriteIds.length === 0) return base;
    return [base[0], { key: "favorites", label: "★ 즐겨찾기" }, ...base.slice(1)];
  }, [favoriteIds.length, mode]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (filter === "favorites") {
        if (!favoriteSet.has(it.siteId)) return false;
      } else if (filter !== "all" && it.level !== filter) {
        return false;
      }
      if (!q) return true;
      const site = siteMap.get(it.siteId);
      const hay = `${it.name} ${it.stackCode} ${site ? `${site.sido} ${site.sigungu} ${site.address}` : ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, filter, query, siteMap, favoriteSet]);

  const isRising = mode === "rising";
  const latestSlot = Math.max(day.times.length - 1, 0);
  const fresh = computeFreshness(latestMs, freshnessNowMs);
  const noticeTitle = `${isReplayMode() ? "" : "실시간 "}${isRising ? "상승 추세 알림" : "경보 알림"}`;
  const liveLabel =
    fresh.status === "live"
      ? "LIVE"
      : fresh.status === "delayed"
        ? "지연"
        : fresh.status === "disconnected"
          ? "끊김"
          : "대기";
  const pulsing = fresh.status === "live" || fresh.status === "delayed";

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className={styles.backdrop}
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduced ? undefined : { opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.2 }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !detailOpen) onClose();
          }}
        >
          <motion.section
            className={styles.sheet}
            role="dialog"
            aria-modal="true"
            aria-label={noticeTitle}
            initial={reduced ? false : { opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, y: 12, scale: 0.985 }}
            transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 320, damping: 30 }}
          >
            {/* 상단 헤더 */}
            <header className={styles.header}>
              <div className={styles.headerLeft}>
                <span
                  className={styles.livePill}
                  data-status={fresh.status}
                  data-pulsing={pulsing ? "true" : "false"}
                >
                  <span className={styles.liveBeacon} aria-hidden="true">
                    {pulsing && <span className={styles.liveRing} />}
                    <span className={styles.liveDot} />
                  </span>
                  {liveLabel}
                </span>
                <div className={styles.titleBlock}>
                  <div className={styles.titleRow}>
                    <h2 className={styles.title}>
                      {noticeTitle}
                    </h2>
                    <span className={styles.totalPill}>{items.length}곳</span>
                  </div>
                  <p className={styles.subText}>
                    {latestMs !== null
                      ? `${formatSlot(latestMs)} 기준${fresh.agoText ? ` · ${fresh.agoText}` : ""} · 굴뚝 선택 후 닫으면 알림 창으로 돌아옵니다`
                      : "굴뚝 선택 후 닫으면 알림 창으로 돌아옵니다"}
                  </p>
                </div>
              </div>

              <div className={styles.headerRight}>
                <button
                  ref={closeRef}
                  type="button"
                  className={styles.closeBtn}
                  aria-label="알림 창 닫기"
                  title="닫기 (Esc)"
                  onClick={onClose}
                >
                  <CloseIcon size={20} />
                </button>
              </div>
            </header>

            {/* 필터 탭 & 검색 바 */}
            <div className={styles.toolbar}>
              <div className={styles.tabs} role="tablist" aria-label="알림 단계 필터">
                {tabs.map((t) => {
                  const active = filter === t.key;
                  const dotColor =
                    t.key !== "all" && t.key !== "favorites" ? LEVEL_COLORS[t.key] : undefined;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={styles.tab}
                      onClick={() => setFilter(t.key)}
                    >
                      {active && (
                        <motion.span
                          layoutId="notices-tab-active"
                          className={styles.tabActiveBg}
                          transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 32 }}
                        />
                      )}
                      <span className={styles.tabInner}>
                        {dotColor && (
                          <span
                            className={styles.tabDot}
                            style={{ background: dotColor }}
                            aria-hidden="true"
                          />
                        )}
                        <span>{t.label}</span>
                        <span className={styles.tabCount}>{counts[t.key]}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className={styles.searchBox}>
                <SearchIcon />
                <input
                  type="search"
                  className={styles.searchInput}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="사업장명 · 지역 · 굴뚝 검색"
                  aria-label="알림 검색"
                />
              </div>
            </div>

            {/* 알림 카드 목록 */}
            <div className={styles.body}>
              {filtered.length === 0 ? (
                <div className={styles.empty}>
                  {isRising ? "조건에 맞는 상승 추세 알림이 없습니다." : "조건에 맞는 경보 알림이 없습니다."}
                </div>
              ) : (
                <ul className={styles.grid} aria-label={isRising ? "상승 추세 사업장 목록" : "전체 알림 목록"}>
                  {filtered.map((it, idx) => {
                    const site = siteMap.get(it.siteId);
                    const region = site ? shortRegion(site) : "";
                    const worst = site ? worstDetailAt(site, day, latestSlot) : null;
                    const ppmText = worst ? formatPpmPair(worst.value, worst.limit, worst.pollutant ?? "nox") : null;
                    const streak = site ? levelStreakAt(site, day, latestSlot) : null;
                    const duration = streak?.durationLabel || null;
                    const isFavorite = favoriteSet.has(it.siteId);
                    const hasRise = typeof it.delta === "number" && it.delta > 0;
                    const lvColor = LEVEL_COLORS[it.level];

                    return (
                      <motion.li
                        key={it.key}
                        className={styles.cardWrap}
                        initial={reduced ? false : { opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: reduced ? 0 : 0.22, delay: reduced ? 0 : Math.min(idx * 0.025, 0.2) }}
                      >
                        <button
                          type="button"
                          className={styles.card}
                          data-level={it.level}
                          onClick={() => {
                            // 알림 창을 닫지 않고 상세 오버레이만 위에 열어, 닫으면 바로 알림 창으로 복귀한다
                            onPick(it);
                          }}
                        >
                          <div className={styles.cardHead}>
                            <span className={styles.stageBadge} style={{ color: lvColor }}>
                              <span className={styles.stageDot} style={{ background: lvColor }} />
                              {labelOf(it.level)}
                            </span>
                            <strong className={styles.siteName}>
                              {isFavorite && <span className={styles.favStar}>★</span>}
                              {it.name}
                            </strong>
                            <span className={styles.stackChip}>굴뚝 {it.stackCode}</span>
                            <div className={styles.metricRight}>
                              {hasRise && (
                                <span className={styles.deltaPill}>↗ +{Math.round(it.delta!)}%p</span>
                              )}
                              <span className={styles.ratioNum} style={{ color: lvColor }}>
                                {formatPct(it.ratio)}
                              </span>
                            </div>
                          </div>

                          <div className={styles.cardMeta}>
                            {region && <span>{region}</span>}
                            {hasRise && typeof it.prevRatio === "number" && (
                              <span className={styles.trendFlow}>
                                최근 6시간 {Math.round(it.prevRatio)}% → {Math.round(it.ratio)}%
                              </span>
                            )}
                            {worst?.pollutant && worst.ratio !== null && (
                              <span>
                                {pollutantName(worst.pollutant)} {formatPct(worst.ratio)}
                                {ppmText ? ` (${ppmText})` : ""}
                              </span>
                            )}
                            {duration && <span className={styles.durationChip}>지속 {duration}</span>}
                            <span className={styles.cta}>상세 분석 →</span>
                          </div>
                        </button>
                      </motion.li>
                    );
                  })}
                </ul>
              )}
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
