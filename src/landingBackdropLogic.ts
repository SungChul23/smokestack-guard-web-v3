export type BackdropTheme = "dark" | "light";

export interface StackEmitter {
  /** Normalized X (0..1) on the 16:9 source image */
  readonly nx: number;
  /** Normalized Y (0..1) on the 16:9 source image */
  readonly ny: number;
  /** Relative mouth radius factor */
  readonly scale: number;
  /** Horizontal wind velocity (+ right, - left) */
  readonly windX: number;
  /** Upward buoyancy velocity (negative = up) */
  readonly liftY: number;
}

export interface BeaconPoint {
  readonly nx: number;
  readonly ny: number;
  readonly phase: number;
  readonly radius: number;
}

export interface CoverBox {
  readonly drawW: number;
  readonly drawH: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

export const SOURCE_IMAGE_ASPECT = 16 / 9;

/**
 * Computes exact rendered rectangle of a 16:9 image styled with `object-fit: cover`
 * and `object-position: (posX * 100)% (posY * 100)%` inside a container of size (boxW, boxH).
 */
export function computeCoverBox(
  boxW: number,
  boxH: number,
  imgAspect: number = SOURCE_IMAGE_ASPECT,
  posX: number = 0.5,
  posY: number = 0.5,
): CoverBox {
  if (boxW <= 0 || boxH <= 0 || imgAspect <= 0) {
    return { drawW: 0, drawH: 0, offsetX: 0, offsetY: 0 };
  }
  const boxAspect = boxW / boxH;
  if (boxAspect > imgAspect) {
    const drawW = boxW;
    const drawH = boxW / imgAspect;
    return {
      drawW,
      drawH,
      offsetX: 0,
      offsetY: (boxH - drawH) * posY,
    };
  }
  const drawH = boxH;
  const drawW = boxH * imgAspect;
  return {
    drawW,
    drawH,
    offsetX: (boxW - drawW) * posX,
    offsetY: 0,
  };
}

export function projectImagePoint(
  box: CoverBox,
  nx: number,
  ny: number,
): { x: number; y: number } {
  return {
    x: box.offsetX + nx * box.drawW,
    y: box.offsetY + ny * box.drawH,
  };
}

/** Shifts focal framing right on portrait screens so the twin smokestacks stay visible. */
export function getFocalPosX(boxW: number, boxH: number): number {
  if (boxH <= 0) return 0.5;
  const aspect = boxW / boxH;
  return aspect < 1.05 ? 0.72 : 0.5;
}

export const STACK_EMITTERS: Record<BackdropTheme, readonly StackEmitter[]> = {
  dark: [
    // Primary foreground striped stack (landing_chimney_night)
    { nx: 0.754, ny: 0.228, scale: 1.08, windX: 0.52, liftY: -0.62 },
    // Secondary rear striped stack
    { nx: 0.809, ny: 0.326, scale: 0.84, windX: 0.46, liftY: -0.5 },
  ],
  light: [
    // Primary foreground concrete stack (landing_chimney_day — wind blows up-left)
    { nx: 0.764, ny: 0.222, scale: 1.12, windX: -0.64, liftY: -0.44 },
    // Secondary right concrete stack
    { nx: 0.884, ny: 0.324, scale: 0.82, windX: -0.56, liftY: -0.36 },
  ],
};

export const NIGHT_BEACONS: readonly BeaconPoint[] = [
  { nx: 0.754, ny: 0.236, phase: 0, radius: 3.8 },
  { nx: 0.754, ny: 0.398, phase: 0.4, radius: 2.8 },
  { nx: 0.809, ny: 0.335, phase: 1.3, radius: 3.2 },
  { nx: 0.809, ny: 0.472, phase: 1.7, radius: 2.5 },
];
