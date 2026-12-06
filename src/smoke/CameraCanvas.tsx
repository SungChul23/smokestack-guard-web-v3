// CCTV 16:9 영상 캔버스 + YOLO 연기 탐지 바운딩 박스 오버레이.
// 실제 영상 파일(video_url)이 없으면 어두운 산업 현장 실루엣 + 은은한 CCTV 노이즈 질감의
// "탐지 결과 재생 모드"로 동작한다.
import { useEffect, useRef } from "react";
import type { DetectionBox } from "./types";

interface CameraCanvasProps {
  /** 카메라 고유 식별용(배경 실루엣 변형) */
  sceneVariant: number;
  /** 현재 프레임 시각(초) — 노이즈·미세 연기 흔들림 구동 */
  currentTime: number;
  /** 임계값을 통과해 화면에 그릴 탐지 상자 목록 */
  boxes: ReadonlyArray<DetectionBox>;
  /** 상자 표시 켜기/끄기 */
  showBoxes?: boolean;
  /** 실제 영상 URL이 연결된 경우 */
  videoUrl?: string;
  /** 큰 상세 플레이어 여부(폰트·선 두께 비례 조절) */
  large?: boolean;
  /** 화면 효과 끄기 / prefers-reduced-motion 시 정적 노이즈 유지 */
  reducedMotion?: boolean;
  className?: string;
}

/** 128×128 미세 CCTV 그레인 패턴 캔버스 캐시(전역 1회 생성) */
let noiseTileCanvas: HTMLCanvasElement | null = null;
function getNoiseTile(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (noiseTileCanvas) return noiseTileCanvas;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(128, 128);
  let seed = 0x9e3779b9;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const v = (seed >>> 24) & 0xff;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 22;
  }
  ctx.putImageData(img, 0, 0);
  noiseTileCanvas = c;
  return c;
}

/** 산업단지 굴뚝 실루엣(카메라마다 구도 살짝 다르게) */
function drawIndustrialBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  variant: number,
  t: number,
  reducedMotion: boolean,
) {
  // 1. 어두운 하늘-지평선 그라데이션
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  if (variant % 3 === 0) {
    sky.addColorStop(0, "#101720");
    sky.addColorStop(0.68, "#161f2b");
    sky.addColorStop(1, "#0b1016");
  } else if (variant % 3 === 1) {
    sky.addColorStop(0, "#121821");
    sky.addColorStop(0.7, "#1a232e");
    sky.addColorStop(1, "#0c1117");
  } else {
    sky.addColorStop(0, "#0e151d");
    sky.addColorStop(0.66, "#17202a");
    sky.addColorStop(1, "#0a0f14");
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // 2. 원경 공장 지평선 & 굴뚝 실루엣
  const horizonY = h * (0.76 + (variant % 2) * 0.03);
  ctx.fillStyle = "rgba(7, 11, 16, 0.88)";
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, horizonY);
  ctx.lineTo(w * 0.14, horizonY);
  ctx.lineTo(w * 0.14, horizonY - h * 0.09);
  ctx.lineTo(w * 0.28, horizonY - h * 0.09);
  ctx.lineTo(w * 0.28, horizonY - h * 0.03);
  ctx.lineTo(w * 0.72, horizonY - h * 0.03);
  ctx.lineTo(w * 0.72, horizonY - h * 0.11);
  ctx.lineTo(w * 0.87, horizonY - h * 0.11);
  ctx.lineTo(w * 0.87, horizonY);
  ctx.lineTo(w, horizonY);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // 주 굴뚝 기둥
  const stackPositions = [0.46, 0.48, 0.52, 0.49, 0.54, 0.44];
  const sx = w * stackPositions[variant % stackPositions.length];
  const stackTopY = h * (0.47 + (variant % 3) * 0.02);
  const topW = w * 0.022;
  const botW = w * 0.044;

  ctx.fillStyle = "#0a0f15";
  ctx.beginPath();
  ctx.moveTo(sx - topW / 2, stackTopY);
  ctx.lineTo(sx + topW / 2, stackTopY);
  ctx.lineTo(sx + botW / 2, horizonY + h * 0.06);
  ctx.lineTo(sx - botW / 2, horizonY + h * 0.06);
  ctx.closePath();
  ctx.fill();

  // 굴뚝 상단 미세 하이라이트 림
  ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sx - topW / 2, stackTopY);
  ctx.lineTo(sx + topW / 2, stackTopY);
  ctx.stroke();

  // 보조 소형 굴뚝
  const sx2 = sx + (variant % 2 === 0 ? -w * 0.16 : w * 0.17);
  const stack2TopY = h * 0.57;
  ctx.fillStyle = "rgba(10, 15, 21, 0.78)";
  ctx.beginPath();
  ctx.moveTo(sx2 - topW * 0.36, stack2TopY);
  ctx.lineTo(sx2 + topW * 0.36, stack2TopY);
  ctx.lineTo(sx2 + botW * 0.36, horizonY + h * 0.04);
  ctx.lineTo(sx2 - botW * 0.36, horizonY + h * 0.04);
  ctx.closePath();
  ctx.fill();

  // 3. 은은한 CCTV 필름 그레인(노이즈 질감)
  const tile = getNoiseTile();
  if (tile) {
    ctx.save();
    const ox = reducedMotion ? 0 : -Math.floor((t * 37 + variant * 29) % 128);
    const oy = reducedMotion ? 0 : -Math.floor((t * 23 + variant * 41) % 128);
    ctx.globalAlpha = 0.55;
    for (let x = ox; x < w; x += 128) {
      for (let y = oy; y < h; y += 128) {
        ctx.drawImage(tile, x, y);
      }
    }
    ctx.restore();
  }

  // 4. 아주 옅은 스캔라인 + CCTV 모서리 십자 프레임
  ctx.fillStyle = "rgba(255, 255, 255, 0.015)";
  for (let y = 0; y < h; y += 4) {
    ctx.fillRect(0, y, w, 1);
  }
  ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
  ctx.lineWidth = 1;
  const m = 10;
  const arm = 10;
  // 좌상, 우상, 좌하, 우하 미세 앵글 마크
  ctx.beginPath();
  ctx.moveTo(m, m + arm); ctx.lineTo(m, m); ctx.lineTo(m + arm, m);
  ctx.moveTo(w - m - arm, m); ctx.lineTo(w - m, m); ctx.lineTo(w - m, m + arm);
  ctx.moveTo(m, h - m - arm); ctx.lineTo(m, h - m); ctx.lineTo(m + arm, h - m);
  ctx.moveTo(w - m - arm, h - m); ctx.lineTo(w - m, h - m); ctx.lineTo(w - m, h - m - arm);
  ctx.stroke();
}

/** 탐지 상자 안쪽에 은은한 연기 플룸 형태를 그려 시각적 현장감을 높인다 */
function drawPlumeHint(ctx: CanvasRenderingContext2D, w: number, h: number, boxes: ReadonlyArray<DetectionBox>) {
  for (const b of boxes) {
    const cx = (b.x + b.w * 0.5) * w;
    const cy = (b.y + b.h * 0.5) * h;
    const rx = Math.max(12, b.w * w * 0.48);
    const ry = Math.max(10, b.h * h * 0.46);
    const alpha = Math.min(0.38, 0.12 + b.conf * 0.24);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const grad = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
    grad.addColorStop(0, `rgba(216, 224, 234, ${alpha.toFixed(3)})`);
    grad.addColorStop(0.55, `rgba(176, 188, 202, ${(alpha * 0.55).toFixed(3)})`);
    grad.addColorStop(1, "rgba(148, 163, 184, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/** YOLO 연기 탐지 바운딩 박스 + 반투명 라벨("연기 0.87") 그리기 */
function drawDetectionBoxes(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  boxes: ReadonlyArray<DetectionBox>,
  large: boolean,
) {
  const strokeColor = "#fb923c"; // 눈에 띄는 주황 한 가지 색
  const fillTint = "rgba(251, 146, 60, 0.14)";
  const lineW = large ? 2.4 : 1.9;
  const cornerLen = large ? 13 : 9;

  ctx.save();
  const compactFontSize = large ? 12.5 : 10.5;
  ctx.font = `700 ${compactFontSize}px "Pretendard Variable", "Pretendard", -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif`;
  ctx.textBaseline = "middle";

  const placedLabels: Array<{ x: number; y: number; w: number; h: number }> = [];

  boxes.forEach((b, idx) => {
    const x = b.x * w;
    const y = b.y * h;
    const bw = b.w * w;
    const bh = b.h * h;

    // 박스 내부 반투명 틴트 + 외곽선
    ctx.fillStyle = fillTint;
    ctx.fillRect(x, y, bw, bh);

    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineW;
    ctx.strokeRect(x, y, bw, bh);

    // 모서리 강조 브래킷
    const cl = Math.min(cornerLen, bw * 0.35, bh * 0.35);
    ctx.lineWidth = lineW + 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y + cl); ctx.lineTo(x, y); ctx.lineTo(x + cl, y);
    ctx.moveTo(x + bw - cl, y); ctx.lineTo(x + bw, y); ctx.lineTo(x + bw, y + cl);
    ctx.moveTo(x, y + bh - cl); ctx.lineTo(x, y + bh); ctx.lineTo(x + cl, y + bh);
    ctx.moveTo(x + bw - cl, y + bh); ctx.lineTo(x + bw, y + bh); ctx.lineTo(x + bw, y + bh - cl);
    ctx.stroke();

    // 라벨: 다중 덩어리는 겹침을 막기 위해 간결한 "#1" 태그 사용
    const label = boxes.length > 1 ? (large ? `연기 #${idx + 1}` : `#${idx + 1}`) : "연기";
    const padX = large ? 6 : 4;
    const labelH = large ? 20 : 16;
    const topSafePx = large ? 40 : 32;
    const textW = ctx.measureText(label).width;
    const boxW = textW + padX * 2;
    const lx = Math.max(4, Math.min(w - boxW - 4, x));
    const aboveY = y - labelH - 2;
    let ly = aboveY >= topSafePx ? aboveY : Math.max(topSafePx, y + 3);

    // 이미 배치된 라벨과 겹치면 아래로 살짝 회피
    for (const prev of placedLabels) {
      const overlapX = lx < prev.x + prev.w + 2 && lx + boxW + 2 > prev.x;
      const overlapY = ly < prev.y + prev.h + 2 && ly + labelH + 2 > prev.y;
      if (overlapX && overlapY) {
        ly = Math.min(h - labelH - 28, prev.y + prev.h + 3);
      }
    }
    placedLabels.push({ x: lx, y: ly, w: boxW, h: labelH });

    ctx.fillStyle = "rgba(18, 22, 28, 0.84)";
    ctx.beginPath();
    ctx.roundRect(lx, ly, boxW, labelH, 4);
    ctx.fill();

    ctx.strokeStyle = "rgba(251, 146, 60, 0.72)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "#fdba74";
    ctx.fillText(label, lx + padX, ly + labelH / 2 + 0.5);
  });
  ctx.restore();
}

export default function CameraCanvas({
  sceneVariant,
  currentTime,
  boxes,
  showBoxes = true,
  videoUrl,
  large = false,
  reducedMotion = false,
  className,
}: CameraCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });

  const renderCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { w, h, dpr } = sizeRef.current;
    if (w <= 0 || h <= 0) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (!videoUrl) {
      drawIndustrialBackdrop(ctx, w, h, sceneVariant, currentTime, reducedMotion);
      if (boxes.length > 0) {
        drawPlumeHint(ctx, w, h, boxes);
      }
    }

    if (showBoxes && boxes.length > 0) {
      drawDetectionBoxes(ctx, w, h, boxes, large);
    }
  };

  // 컨테이너 크기 추적 (ResizeObserver)
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const syncSize = () => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      if (w <= 0 || h <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      sizeRef.current = { w, h, dpr };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      renderCanvas();
    };
    syncSize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncSize) : null;
    ro?.observe(wrap);
    return () => ro?.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 프레임/상자 변경 시 다시 그리기
  useEffect(() => {
    renderCanvas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneVariant, currentTime, boxes, showBoxes, videoUrl, large, reducedMotion]);

  return (
    <div
      ref={wrapRef}
      className={className}
      style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}
    >
      {videoUrl && (
        <video
          src={videoUrl}
          muted
          loop
          playsInline
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            pointerEvents: "none",
          }}
        />
      )}
      <canvas
        ref={canvasRef}
        data-testid="smoke-canvas"
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          display: "block",
        }}
      />
    </div>
  );
}
