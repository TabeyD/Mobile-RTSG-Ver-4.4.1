import { Vec2 } from './types';
import {
  HIGHLAND_BASIN_MAP,
  HIGHLAND_BRIDGE_HEIGHT,
  HIGHLAND_BRIDGE_WIDTH,
  HIGHLAND_GAS_PER_VENT,
  HIGHLAND_MAP_HEIGHT,
  HIGHLAND_MAP_WIDTH,
  HIGHLAND_ORE_PER_PATCH,
  HIGHLAND_RIVER_HALF_WIDTH,
  MapBaseSite,
  MapRoadCurve,
} from './maps';

export const MAP_WIDTH = HIGHLAND_MAP_WIDTH;
export const MAP_HEIGHT = HIGHLAND_MAP_HEIGHT;
export const MAP_CENTER: Vec2 = { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2 };

export type BaseSite = MapBaseSite;

/** Default map (Highland Basin) 4 identical corner starting positions */
export const CORNER_STARTS: ReadonlyArray<BaseSite> = HIGHLAND_BASIN_MAP.cornerStarts;

/** Default map (Highland Basin) all 12 symmetric base sites */
export const BASE_SITES: ReadonlyArray<BaseSite> = HIGHLAND_BASIN_MAP.baseSites;

export const ORE_PER_PATCH = HIGHLAND_ORE_PER_PATCH;
export const GAS_PER_VENT = HIGHLAND_GAS_PER_VENT;
export const ORE_PATCHES_PER_BASE = 5;
export const GAS_VENTS_PER_BASE = 2;

// Legacy aliases kept for default camera/test references (SW and NE corners)
export const P1_BASE: Vec2 = { x: CORNER_STARTS[3].x, y: CORNER_STARTS[3].y };
export const P2_BASE: Vec2 = { x: CORNER_STARTS[1].x, y: CORNER_STARTS[1].y };

export const BASE_PAD_HALF_W = 240;
export const BASE_PAD_HALF_H = 240;

export const RIVER_HALF_WIDTH = HIGHLAND_RIVER_HALF_WIDTH;
export const BRIDGE_WIDTH = HIGHLAND_BRIDGE_WIDTH;
export const BRIDGE_HEIGHT = HIGHLAND_BRIDGE_HEIGHT;

export const ROAD_HALF_WIDTH = 52;
export const ROAD_TREE_CLEARANCE = 76;

export type RoadCurve = MapRoadCurve;

// 3 perfectly symmetric bridges crossing the central vertical river (x = 2000)
export const NORTH_BRIDGE_POS: Vec2 = { x: 2000, y: 880 };
export const CENTER_BRIDGE_POS: Vec2 = { x: 2000, y: 2000 };
export const SOUTH_BRIDGE_POS: Vec2 = { x: 2000, y: 3120 };

export const RIVER_KNOTS: ReadonlyArray<{ x: number; y: number; halfWidth: number }> =
  HIGHLAND_BASIN_MAP.riverKnots;

export const ROAD_CURVES: ReadonlyArray<RoadCurve> = HIGHLAND_BASIN_MAP.roads;

/**
 * Returns the exact resource coordinates for any BaseSite.
 * Prefers explicit map-authored `site.resources` when provided.
 */
export function getBaseSiteResources(site: BaseSite): Array<{
  kind: 'ore' | 'gas';
  x: number;
  y: number;
  amount: number;
}> {
  if (site.resources && site.resources.length > 0) {
    return site.resources.map((r) => ({ ...r }));
  }
  const snapCenter = (v: number) => Math.floor(v / 40) * 40 + 20;
  const localOreOffsets: Array<[number, number]> = [
    [-120, -320],
    [-80, -320],
    [-40, -320],
    [-120, -360],
    [-80, -360],
  ];
  const localGasOffsets: Array<[number, number]> = [
    [-320, -40],
    [-320, 80],
  ];
  const signX = site.dirX;
  const signY = site.dirY;
  const list: Array<{ kind: 'ore' | 'gas'; x: number; y: number; amount: number }> = [];

  for (const [lx, ly] of localOreOffsets) {
    const ox = -lx * signX;
    const oy = -ly * signY;
    list.push({
      kind: 'ore',
      x: Math.max(80, Math.min(MAP_WIDTH - 80, snapCenter(site.x + ox))),
      y: Math.max(80, Math.min(MAP_HEIGHT - 80, snapCenter(site.y + oy))),
      amount: ORE_PER_PATCH,
    });
  }
  for (const [lx, ly] of localGasOffsets) {
    const ox = -lx * signX;
    const oy = -ly * signY;
    list.push({
      kind: 'gas',
      x: Math.max(80, Math.min(MAP_WIDTH - 80, snapCenter(site.x + ox))),
      y: Math.max(80, Math.min(MAP_HEIGHT - 80, snapCenter(site.y + oy))),
      amount: GAS_PER_VENT,
    });
  }
  return list;
}

/**
 * Randomly picks two distinct corner starting indices (0..3) so neither player
 * knows which corner the opponent spawned in until visually scouted.
 */
export function pickRandomCornerPair(
  rng: () => number = Math.random,
  cornerCount = CORNER_STARTS.length
): [number, number] {
  const first = Math.floor(rng() * cornerCount) % cornerCount;
  const step = 1 + (Math.floor(rng() * (cornerCount - 1)) % (cornerCount - 1));
  const second = (first + step) % cornerCount;
  return [first, second];
}

const roadPolylineCache = new WeakMap<ReadonlyArray<RoadCurve>, Vec2[][]>();

function evalCubicBezier(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const mt3 = mt2 * mt;
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: mt3 * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t3 * p3.x,
    y: mt3 * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t3 * p3.y,
  };
}

export function getRoadPolylines(roads: ReadonlyArray<RoadCurve> = ROAD_CURVES): Vec2[][] {
  const cached = roadPolylineCache.get(roads);
  if (cached) return cached;
  const lines: Vec2[][] = [];
  const steps = 28;
  for (const curve of roads) {
    const pts: Vec2[] = [];
    for (let s = 0; s < curve.segments.length; s++) {
      const seg = curve.segments[s];
      const start = s === 0 ? 0 : 1;
      for (let i = start; i <= steps; i++) {
        pts.push(evalCubicBezier(seg.p0, seg.p1, seg.p2, seg.p3, i / steps));
      }
    }
    lines.push(pts);
  }
  roadPolylineCache.set(roads, lines);
  return lines;
}

function distToSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function distToNearestRoad(
  px: number,
  py: number,
  roads: ReadonlyArray<RoadCurve> = ROAD_CURVES
): number {
  const lines = getRoadPolylines(roads);
  let minD = Infinity;
  for (const line of lines) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      const d = distToSeg(px, py, a.x, a.y, b.x, b.y);
      if (d < minD) minD = d;
    }
  }
  return minD;
}

export function isPointOnRoad(
  px: number,
  py: number,
  clearance = ROAD_HALF_WIDTH,
  roads: ReadonlyArray<RoadCurve> = ROAD_CURVES
): boolean {
  return distToNearestRoad(px, py, roads) <= clearance;
}

export function traceRoadCurve(ctx: CanvasRenderingContext2D, curve: RoadCurve): void {
  const first = curve.segments[0];
  ctx.beginPath();
  ctx.moveTo(first.p0.x, first.p0.y);
  for (const seg of curve.segments) {
    ctx.bezierCurveTo(seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y, seg.p3.x, seg.p3.y);
  }
}
