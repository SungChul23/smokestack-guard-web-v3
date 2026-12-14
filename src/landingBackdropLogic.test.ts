import { describe, expect, it } from "vitest";
import {
  computeCoverBox,
  getFocalPosX,
  projectImagePoint,
  SOURCE_IMAGE_ASPECT,
  STACK_EMITTERS,
} from "./landingBackdropLogic";

describe("landingBackdropLogic", () => {
  it("computes exact cover geometry for 16:9 desktop viewports", () => {
    const box = computeCoverBox(1440, 810, SOURCE_IMAGE_ASPECT, 0.5, 0.5);
    expect(box.drawW).toBeCloseTo(1440, 2);
    expect(box.drawH).toBeCloseTo(810, 2);
    expect(box.offsetX).toBeCloseTo(0, 2);
    expect(box.offsetY).toBeCloseTo(0, 2);
  });

  it("crops horizontally with focal bias on portrait mobile viewports", () => {
    const posX = getFocalPosX(390, 844);
    expect(posX).toBeGreaterThan(0.5);
    const box = computeCoverBox(390, 844, SOURCE_IMAGE_ASPECT, posX, 0.5);
    expect(box.drawH).toBeCloseTo(844, 2);
    expect(box.drawW).toBeCloseTo(844 * SOURCE_IMAGE_ASPECT, 2);
    expect(box.offsetX).toBeLessThan(0);

    // Primary smokestack stays inside the 390px mobile viewport
    const primary = STACK_EMITTERS.dark[0];
    const projected = projectImagePoint(box, primary.nx, primary.ny);
    expect(projected.x).toBeGreaterThan(0);
    expect(projected.x).toBeLessThan(390);
  });

  it("handles degenerate zero dimensions safely", () => {
    expect(computeCoverBox(0, 900)).toEqual({ drawW: 0, drawH: 0, offsetX: 0, offsetY: 0 });
  });
});
