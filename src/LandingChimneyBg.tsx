import { useEffect, useRef, useState } from "react";
import chimneyDayUrl from "./assets/images/landing_chimney_day_1797224866729.jpg";
import chimneyNightUrl from "./assets/images/landing_chimney_night_1797224868352.jpg";
import {
  computeCoverBox,
  getFocalPosX,
  NIGHT_BEACONS,
  projectImagePoint,
  SOURCE_IMAGE_ASPECT,
  STACK_EMITTERS,
  type BackdropTheme,
} from "./landingBackdropLogic";
import type { Level } from "./LiveChart";

interface SmokePuff {
  stackIndex: number;
  /** Age in 0..1 lifecycle */
  age: number;
  /** Life duration in seconds */
  life: number;
  /** Offset from emitter in normalized image units */
  dx: number;
  dy: number;
  /** Base drift speed factors */
  speedX: number;
  speedY: number;
  /** Curl wobble seed */
  seed: number;
  baseRadius: number;
  maxAlpha: number;
}

interface WaterGlint {
  nx: number;
  ny: number;
  width: number;
  phase: number;
  speed: number;
}

function createInitialPuffs(theme: BackdropTheme): SmokePuff[] {
  const emitters = STACK_EMITTERS[theme];
  const puffs: SmokePuff[] = [];
  const countPerStack = 24;
  for (let s = 0; s < emitters.length; s++) {
    for (let i = 0; i < countPerStack; i++) {
      const seed = (s * 97 + i * 31) * 0.73;
      const life = 7.5 + ((i * 17) % 10) * 0.45;
      puffs.push({
        stackIndex: s,
        age: i / countPerStack,
        life,
        dx: 0,
        dy: 0,
        speedX: 0.0155 + ((i * 13) % 7) * 0.0012,
        speedY: 0.0175 + ((i * 11) % 7) * 0.0011,
        seed,
        baseRadius: (18 + ((i * 19) % 12)) * emitters[s].scale,
        maxAlpha: theme === "dark" ? 0.24 : 0.34,
      });
    }
  }
  return puffs;
}

const WATER_GLINTS: readonly WaterGlint[] = Array.from({ length: 26 }, (_, i) => ({
  nx: 0.43 + ((i * 37) % 100) * 0.0039,
  ny: 0.77 + ((i * 23) % 100) * 0.0021,
  width: 14 + ((i * 19) % 28),
  phase: i * 0.9,
  speed: 1.15 + (i % 5) * 0.28,
}));

export default function LandingChimneyBg({
  theme,
  level,
}: {
  theme: BackdropTheme;
  level: Level;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const levelRef = useRef<Level>(level);
  const [imgFailed, setImgFailed] = useState<{ dark: boolean; light: boolean }>({
    dark: false,
    light: false,
  });

  useEffect(() => {
    levelRef.current = level;
  }, [level]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      return;
    }
    if (!ctx) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let lastTs = performance.now();
    let elapsed = 0;
    const puffs = createInitialPuffs(theme);

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      return { w: rect.width, h: rect.height, dpr };
    };

    const drawFrame = (dt: number) => {
      if (!ctx) return;
      const { w, h, dpr } = syncSize();
      if (w < 2 || h < 2) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const posX = getFocalPosX(w, h);
      const cover = computeCoverBox(w, h, SOURCE_IMAGE_ASPECT, posX, 0.5);
      const scaleUnit = Math.min(cover.drawW, cover.drawH) / 900;
      const emitters = STACK_EMITTERS[theme];
      const curLevel = levelRef.current;

      // 1. Volumetric billowing smoke plumes rising from both chimney mouths
      ctx.save();
      ctx.globalCompositeOperation = theme === "dark" ? "screen" : "source-over";
      for (const p of puffs) {
        p.age += dt / p.life;
        if (p.age >= 1) p.age -= 1;

        const em = emitters[p.stackIndex];
        const t = p.age;
        const travel = t * p.life;
        // Wind accelerates smoothly with altitude while rising buoyancy tapers
        const windGain = 0.72 + t * 0.95;
        const nx =
          em.nx +
          em.windX * p.speedX * travel * windGain +
          Math.sin(elapsed * 0.65 + p.seed + t * 5.2) * 0.0055 * t;
        const ny =
          em.ny +
          em.liftY * p.speedY * travel * (1.08 - t * 0.28) +
          Math.cos(elapsed * 0.55 + p.seed + t * 4.1) * 0.0035 * t;

        const pt = projectImagePoint(cover, nx, ny);
        const radius = p.baseRadius * scaleUnit * (0.48 + t * 2.95);
        // Smooth fade in at chimney lip, soft dissipation aloft
        const fadeIn = Math.min(1, t / 0.14);
        const fadeOut = Math.pow(1 - t, 1.38);
        const alpha = p.maxAlpha * fadeIn * fadeOut;
        if (alpha <= 0.003 || radius <= 1) continue;

        const grad = ctx.createRadialGradient(pt.x, pt.y, radius * 0.08, pt.x, pt.y, radius);
        if (theme === "dark") {
          // Subtle warm facility uplight near stack mouth; shifts softly on warn/alarm
          const warmth = Math.max(0, 1 - t * 2.1);
          const r =
            curLevel === "alarm"
              ? Math.round(235 + warmth * 20)
              : curLevel === "warn"
                ? Math.round(225 + warmth * 25)
                : Math.round(198 + warmth * 44);
          const g =
            curLevel === "alarm"
              ? Math.round(155 + warmth * 12)
              : curLevel === "warn"
                ? Math.round(188 + warmth * 20)
                : Math.round(212 + warmth * 16);
          const b =
            curLevel === "alarm"
              ? Math.round(150 - warmth * 24)
              : curLevel === "warn"
                ? Math.round(165 - warmth * 20)
                : Math.round(228 - warmth * 34);
          grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
          grad.addColorStop(0.52, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.42).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        } else {
          grad.addColorStop(0, `rgba(255, 255, 255, ${alpha.toFixed(3)})`);
          grad.addColorStop(0.55, `rgba(226, 234, 242, ${(alpha * 0.45).toFixed(3)})`);
          grad.addColorStop(1, "rgba(226, 234, 242, 0)");
        }

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 2. Dark-mode aviation obstruction beacons & gentle harbor water light shimmer
      if (theme === "dark") {
        ctx.save();
        ctx.globalCompositeOperation = "screen";

        // Blinking aviation obstruction lights atop the smokestacks
        const pulseSpeed = curLevel === "alarm" ? 4.4 : curLevel === "warn" ? 2.8 : 1.75;
        for (const b of NIGHT_BEACONS) {
          const pt = projectImagePoint(cover, b.nx, b.ny);
          const wave = 0.5 + 0.5 * Math.sin(elapsed * pulseSpeed + b.phase);
          const intensity = 0.25 + 0.75 * Math.pow(wave, 2.2);
          const glowR = b.radius * scaleUnit * (3.2 + intensity * 2.4);
          const g = ctx.createRadialGradient(pt.x, pt.y, 0.5, pt.x, pt.y, glowR);
          g.addColorStop(0, `rgba(255, 110, 90, ${(0.88 * intensity).toFixed(3)})`);
          g.addColorStop(0.35, `rgba(255, 68, 52, ${(0.42 * intensity).toFixed(3)})`);
          g.addColorStop(1, "rgba(255, 68, 52, 0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, glowR, 0, Math.PI * 2);
          ctx.fill();
        }

        // Subtle animated golden harbor reflections along the dark water surface
        for (const wg of WATER_GLINTS) {
          const pt = projectImagePoint(cover, wg.nx, wg.ny);
          const shimmer = 0.5 + 0.5 * Math.sin(elapsed * wg.speed + wg.phase);
          const driftX = Math.sin(elapsed * 0.9 + wg.phase) * 5 * scaleUnit;
          const rw = wg.width * scaleUnit * (0.75 + shimmer * 0.5);
          const rh = Math.max(1.2, 2.2 * scaleUnit);
          ctx.fillStyle = `rgba(255, 188, 110, ${(0.05 + shimmer * 0.14).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(pt.x + driftX, pt.y, rw, rh, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }
    };

    // Draw first frame immediately so there's zero blank flash
    drawFrame(0);
    if (reducedMotion) return;

    const tick = (now: number) => {
      const rawDt = (now - lastTs) / 1000;
      lastTs = now;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      elapsed += dt;
      drawFrame(dt);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [theme]);

  return (
    <div className="landing-bg" aria-hidden="true">
      <div className="landing-bg-camera">
        {!imgFailed.dark && (
          <img
            src={chimneyNightUrl}
            alt=""
            referrerPolicy="no-referrer"
            className={`landing-bg-img${theme === "dark" ? " is-active" : ""}`}
            onError={() => setImgFailed((prev) => ({ ...prev, dark: true }))}
          />
        )}
        {!imgFailed.light && (
          <img
            src={chimneyDayUrl}
            alt=""
            referrerPolicy="no-referrer"
            className={`landing-bg-img${theme === "light" ? " is-active" : ""}`}
            onError={() => setImgFailed((prev) => ({ ...prev, light: true }))}
          />
        )}
        <canvas ref={canvasRef} className="landing-bg-canvas" />
      </div>
      <div className="landing-bg-scrim" />
    </div>
  );
}
