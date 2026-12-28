import { CliffWall, ElevationLevel, ElevationPlateau, RampDefinition } from './types';

export interface ElevationStateLike {
  elevations?: ReadonlyArray<ElevationPlateau>;
  ramps?: ReadonlyArray<RampDefinition>;
  cliffWalls?: ReadonlyArray<CliffWall>;
}

export function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { cx: number; cy: number; dist: number } {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const len2 = vx * vx + vy * vy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / len2)) : 0;
  const cx = x1 + t * vx;
  const cy = y1 + t * vy;
  return { cx, cy, dist: Math.hypot(px - cx, py - cy) };
}

/**
 * Signed distance to a rounded rectangle plateau:
 * negative inside, 0 on boundary, positive outside.
 */
export function sdRoundedRect(
  px: number,
  py: number,
  rect: ElevationPlateau
): number {
  const cx = rect.x + rect.w * 0.5;
  const cy = rect.y + rect.h * 0.5;
  const r = Math.min(rect.cornerRadius, rect.w * 0.5, rect.h * 0.5);
  const qx = Math.abs(px - cx) - (rect.w * 0.5 - r);
  const qy = Math.abs(py - cy) - (rect.h * 0.5 - r);
  const outX = Math.max(qx, 0);
  const outY = Math.max(qy, 0);
  return Math.hypot(outX, outY) + Math.min(Math.max(qx, qy), 0) - r;
}

export function isPointInPlateau(
  px: number,
  py: number,
  rect: ElevationPlateau,
  pad = 0
): boolean {
  return sdRoundedRect(px, py, rect) <= pad;
}

/** Returns 1 if point sits on any high-ground plateau, else 0. */
export function getElevationAt(
  state: ElevationStateLike,
  px: number,
  py: number
): ElevationLevel {
  const plateaus = state.elevations;
  if (!plateaus || plateaus.length === 0) return 0;
  for (let i = 0; i < plateaus.length; i++) {
    if (sdRoundedRect(px, py, plateaus[i]) <= 0) {
      return plateaus[i].elevation;
    }
  }
  return 0;
}

/** True if point sits inside a ramp's rotated driveable corridor. */
export function isPointOnRamp(
  state: ElevationStateLike,
  px: number,
  py: number,
  pad = 0
): boolean {
  const ramps = state.ramps;
  if (!ramps || ramps.length === 0) return false;
  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    const cos = Math.cos(r.angle);
    const sin = Math.sin(r.angle);
    const dx = px - r.x;
    const dy = py - r.y;
    const along = dx * cos + dy * sin;
    const across = -dx * sin + dy * cos;
    if (
      Math.abs(along) <= r.length * 0.5 + pad &&
      Math.abs(across) <= r.width * 0.5 + pad
    ) {
      return true;
    }
  }
  return false;
}

/** Returns the ramp definition containing (px, py) within `pad`, or null. */
export function findContainingRamp(
  state: ElevationStateLike,
  px: number,
  py: number,
  pad = 0
): RampDefinition | null {
  const ramps = state.ramps;
  if (!ramps || ramps.length === 0) return null;
  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    const cos = Math.cos(r.angle);
    const sin = Math.sin(r.angle);
    const dx = px - r.x;
    const dy = py - r.y;
    const along = dx * cos + dy * sin;
    const across = -dx * sin + dy * cos;
    if (
      Math.abs(along) <= r.length * 0.5 + pad &&
      Math.abs(across) <= r.width * 0.5 + pad
    ) {
      return r;
    }
  }
  return null;
}

/** Projects a world point onto a ramp's centerline (across = 0), clamped inside length. */
export function projectOntoRampCenterline(
  ramp: RampDefinition,
  px: number,
  py: number,
  lengthPad = -10
): { x: number; y: number; along: number; across: number } {
  const cos = Math.cos(ramp.angle);
  const sin = Math.sin(ramp.angle);
  const dx = px - ramp.x;
  const dy = py - ramp.y;
  const rawAlong = dx * cos + dy * sin;
  const across = -dx * sin + dy * cos;
  const maxAlong = Math.max(0, ramp.length * 0.5 + lengthPad);
  const along = Math.max(-maxAlong, Math.min(maxAlong, rawAlong));
  return {
    x: ramp.x + cos * along,
    y: ramp.y + sin * along,
    along,
    across,
  };
}

/** True if point sits inside a ramp's safe center corridor (away from its outer side cheeks). */
export function isPointInRampInterior(
  state: ElevationStateLike,
  px: number,
  py: number,
  sideMargin = 14
): boolean {
  const ramps = state.ramps;
  if (!ramps || ramps.length === 0) return false;
  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    const cos = Math.cos(r.angle);
    const sin = Math.sin(r.angle);
    const dx = px - r.x;
    const dy = py - r.y;
    const along = dx * cos + dy * sin;
    const across = -dx * sin + dy * cos;
    const halfSafeW = Math.max(8, r.width * 0.5 - sideMargin);
    if (
      Math.abs(along) <= r.length * 0.5 + 8 &&
      Math.abs(across) <= halfSafeW
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Computes lateral pull toward a ramp's centerline when a unit is near its outer side cheeks.
 * Returns null if the unit is not on a ramp or is already well-centered.
 */
export function getRampCenteringPush(
  state: ElevationStateLike,
  px: number,
  py: number,
  unitRadius: number
): { nx: number; ny: number; strength: number } | null {
  const ramp = findContainingRamp(state, px, py, 0);
  if (!ramp) return null;
  const cos = Math.cos(ramp.angle);
  const sin = Math.sin(ramp.angle);
  const dx = px - ramp.x;
  const dy = py - ramp.y;
  const along = dx * cos + dy * sin;
  // Do not magnetize units walking across the flat apron at the top/bottom mouths of the ramp
  if (Math.abs(along) > ramp.length * 0.5 - 12) return null;
  const across = -dx * sin + dy * cos;
  const safeHalf = Math.max(10, ramp.width * 0.5 - Math.max(16, unitRadius * 1.15));
  const absAcross = Math.abs(across);
  if (absAcross <= safeHalf * 0.45) return null;
  const sign = across > 0 ? -1 : 1; // push back toward across = 0
  // Perpendicular axis (+sin, -cos) points opposite to `across` direction (-sin, +cos)
  const nx = -sin * sign;
  const ny = cos * sign;
  const strength = Math.min(1.0, (absAcross - safeHalf * 0.45) / Math.max(12, safeHalf * 0.55));
  return { nx, ny, strength };
}

/** True if point lies inside or within `pad` pixels of any impassable cliff wall. */
export function isPointInCliffWall(
  state: ElevationStateLike,
  px: number,
  py: number,
  pad = 0
): boolean {
  const walls = state.cliffWalls;
  if (!walls || walls.length === 0) return false;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    const d = distToSegment(px, py, w.x1, w.y1, w.x2, w.y2).dist;
    if (d <= w.thickness * 0.5 + pad) return true;
  }
  return false;
}

/** Returns nearest cliff wall repulsion info when inside `thickness/2 + pad`. */
export function getCliffWallPush(
  state: ElevationStateLike,
  px: number,
  py: number,
  pad = 0
): { nx: number; ny: number; overlap: number } | null {
  const walls = state.cliffWalls;
  if (!walls || walls.length === 0) return null;
  let bestOverlap = 0;
  let bestNx = 0;
  let bestNy = 0;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    const res = distToSegment(px, py, w.x1, w.y1, w.x2, w.y2);
    const minDist = w.thickness * 0.5 + pad;
    if (res.dist < minDist) {
      const overlap = minDist - res.dist;
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        if (res.dist > 0.001) {
          bestNx = (px - res.cx) / res.dist;
          bestNy = (py - res.cy) / res.dist;
        } else {
          // Perpendicular normal to the wall segment
          const dx = w.x2 - w.x1;
          const dy = w.y2 - w.y1;
          const len = Math.hypot(dx, dy) || 1;
          bestNx = -dy / len;
          bestNy = dx / len;
        }
      }
    }
  }
  if (bestOverlap > 0) return { nx: bestNx, ny: bestNy, overlap: bestOverlap };
  return null;
}

/**
 * Returns whether a ground unit is allowed to step from (x1, y1) to (x2, y2).
 * Ground units may only transition between elevation 0 and 1 through a ramp.
 */
export function isElevationTransitionAllowed(
  state: ElevationStateLike,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rampPad = 4
): boolean {
  const plateaus = state.elevations;
  if (!plateaus || plateaus.length === 0) return true;
  const e1 = getElevationAt(state, x1, y1);
  const e2 = getElevationAt(state, x2, y2);
  if (e1 === e2) return true;
  return (
    isPointOnRamp(state, x1, y1, rampPad) ||
    isPointOnRamp(state, x2, y2, rampPad) ||
    isPointOnRamp(state, (x1 + x2) * 0.5, (y1 + y2) * 0.5, rampPad)
  );
}

/**
 * Checks whether a ground unit standing at (x, y) is near a cliff edge outside any ramp.
 * Used by pathing & steering so ground units don't clip partway into a cliff wall drop-off.
 */
export function isPointNearCliffEdge(
  state: ElevationStateLike,
  px: number,
  py: number,
  clearance: number
): boolean {
  const plateaus = state.elevations;
  if (!plateaus || plateaus.length === 0 || clearance <= 0) return false;
  if (isPointOnRamp(state, px, py, clearance * 0.6)) return false;
  for (let i = 0; i < plateaus.length; i++) {
    const sd = sdRoundedRect(px, py, plateaus[i]);
    if (Math.abs(sd) < clearance) return true;
  }
  return false;
}

/**
 * Validates that a circular building footprint lies completely on one elevation,
 * is not inside any cliff wall, and is not blocking any ramp.
 */
export function isFootprintElevationValid(
  state: ElevationStateLike,
  cx: number,
  cy: number,
  radius: number
): boolean {
  // Block cliff walls
  if (isPointInCliffWall(state, cx, cy, radius + 8)) return false;
  // Block ramps (keep ramps always clear for traffic)
  if (isPointOnRamp(state, cx, cy, radius + 8)) return false;

  const plateaus = state.elevations;
  if (!plateaus || plateaus.length === 0) return true;

  // Entire building footprint + small cliff-lip margin must lie cleanly on either
  // inside one plateau or fully outside all plateaus (never straddling a cliff edge).
  const margin = radius + 8;
  for (let i = 0; i < plateaus.length; i++) {
    const sd = sdRoundedRect(cx, cy, plateaus[i]);
    if (Math.abs(sd) < margin) {
      return false;
    }
  }
  return true;
}

/** Mirrors a point into all 4 symmetric quadrants around (w/2, h/2). */
export function mirrorQuadPoint(
  x: number,
  y: number,
  w: number,
  h: number
): Array<{ x: number; y: number; signX: 1 | -1; signY: 1 | -1 }> {
  return [
    { x, y, signX: 1, signY: 1 },
    { x: w - x, y, signX: -1, signY: 1 },
    { x: w - x, y: h - y, signX: -1, signY: -1 },
    { x, y: h - y, signX: 1, signY: -1 },
  ];
}
