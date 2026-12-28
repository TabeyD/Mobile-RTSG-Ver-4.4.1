import {
  CliffWall,
  ElevationPlateau,
  MapBaseSite,
  MapDefinition,
  MapMesaDef,
  MapRoadCurve,
  RampDefinition,
} from './types';

export const HIGHLAND_MAP_WIDTH = 4000;
export const HIGHLAND_MAP_HEIGHT = 4000;
export const HIGHLAND_RIVER_HALF_WIDTH = 82;
export const HIGHLAND_BRIDGE_WIDTH = 350;
export const HIGHLAND_BRIDGE_HEIGHT = 152;
export const HIGHLAND_ORE_PER_PATCH = 1440; // 5 x 1440 = 7200 ore per base
export const HIGHLAND_GAS_PER_VENT = 2500; // 2 x 2500 = 5000 gas per base

const snap40 = (v: number) => Math.floor(v / 40) * 40 + 20;

function mirrorResources(
  raw: ReadonlyArray<{ kind: 'ore' | 'gas'; x: number; y: number; amount: number }>,
  mirrorX: boolean,
  mirrorY: boolean
): Array<{ kind: 'ore' | 'gas'; x: number; y: number; amount: number }> {
  return raw.map((r) => ({
    kind: r.kind,
    x: snap40(mirrorX ? HIGHLAND_MAP_WIDTH - r.x : r.x),
    y: snap40(mirrorY ? HIGHLAND_MAP_HEIGHT - r.y : r.y),
    amount: r.amount,
  }));
}

// NW Main Base High-Ground Plateau: fits CC + 5 ore + 2 gas + 8 depots + 2 factories + 1 heliport + 2 R&D + 1 sat + AA/turrets
const NW_PLATEAU = { x: 120, y: 120, w: 920, h: 740, cornerRadius: 72 };
const NW_MAIN_CC = { x: 540, y: 500 };
const NW_MAIN_RESOURCES: ReadonlyArray<{ kind: 'ore' | 'gas'; x: number; y: number; amount: number }> = [
  // 5 touching 1-tile ore patches in a rough 2x3 rectangle (strictly >= 368px from CC)
  { kind: 'ore', x: 220, y: 220, amount: HIGHLAND_ORE_PER_PATCH },
  { kind: 'ore', x: 260, y: 220, amount: HIGHLAND_ORE_PER_PATCH },
  { kind: 'ore', x: 300, y: 220, amount: HIGHLAND_ORE_PER_PATCH },
  { kind: 'ore', x: 220, y: 260, amount: HIGHLAND_ORE_PER_PATCH },
  { kind: 'ore', x: 260, y: 260, amount: HIGHLAND_ORE_PER_PATCH },
  // 2 gas vents on the western wing (322px & 330px from CC)
  { kind: 'gas', x: 220, y: 460, amount: HIGHLAND_GAS_PER_VENT },
  { kind: 'gas', x: 220, y: 580, amount: HIGHLAND_GAS_PER_VENT },
];

// NW Natural Pocket Expansion (elevation = 0, ~1/2 plateau area, semi-encircled by cliff walls + main cliff)
const NW_NATURAL_CC = { x: 640, y: 1240 };
const NW_NATURAL_RESOURCES: ReadonlyArray<{ kind: 'ore' | 'gas'; x: number; y: number; amount: number }> = [
  // 5 touching 1-tile ore patches (closest = hypot(300, 60) = 305.9px > 290)
  { kind: 'ore', x: 260, y: 1180, amount: HIGHLAND_ORE_PER_PATCH },
  { kind: 'ore', x: 300, y: 1180, amount: HIGHLAND_ORE_PER_PATCH },
  { kind: 'ore', x: 340, y: 1180, amount: HIGHLAND_ORE_PER_PATCH },
  { kind: 'ore', x: 260, y: 1220, amount: HIGHLAND_ORE_PER_PATCH },
  { kind: 'ore', x: 300, y: 1220, amount: HIGHLAND_ORE_PER_PATCH },
  // 2 gas vents (349px & 311px from CC)
  { kind: 'gas', x: 320, y: 1380, amount: HIGHLAND_GAS_PER_VENT },
  { kind: 'gas', x: 420, y: 1460, amount: HIGHLAND_GAS_PER_VENT },
];

// NW Flank Expansion on low ground
const NW_FLANK_CC = { x: 1540, y: 560 };
const NW_FLANK_RESOURCES: ReadonlyArray<{ kind: 'ore' | 'gas'; x: number; y: number; amount: number }> = [
  { kind: 'ore', x: 1460, y: 220, amount: HIGHLAND_ORE_PER_PATCH },
  { kind: 'ore', x: 1500, y: 220, amount: HIGHLAND_ORE_PER_PATCH },
  { kind: 'ore', x: 1540, y: 220, amount: HIGHLAND_ORE_PER_PATCH },
  { kind: 'ore', x: 1460, y: 260, amount: HIGHLAND_ORE_PER_PATCH },
  { kind: 'ore', x: 1500, y: 260, amount: HIGHLAND_ORE_PER_PATCH },
  { kind: 'gas', x: 1220, y: 500, amount: HIGHLAND_GAS_PER_VENT },
  { kind: 'gas', x: 1220, y: 620, amount: HIGHLAND_GAS_PER_VENT },
];

const QUADS: ReadonlyArray<{
  tag: string;
  mx: boolean;
  my: boolean;
  dirX: 1 | -1;
  dirY: 1 | -1;
}> = [
  { tag: 'nw', mx: false, my: false, dirX: -1, dirY: -1 },
  { tag: 'ne', mx: true, my: false, dirX: 1, dirY: -1 },
  { tag: 'se', mx: true, my: true, dirX: 1, dirY: 1 },
  { tag: 'sw', mx: false, my: true, dirX: -1, dirY: 1 },
];

const cornerStarts: MapBaseSite[] = QUADS.map((q, idx) => ({
  id: idx,
  x: q.mx ? HIGHLAND_MAP_WIDTH - NW_MAIN_CC.x : NW_MAIN_CC.x,
  y: q.my ? HIGHLAND_MAP_HEIGHT - NW_MAIN_CC.y : NW_MAIN_CC.y,
  kind: 'corner',
  elevation: 1,
  dirX: q.dirX,
  dirY: q.dirY,
  resources: mirrorResources(NW_MAIN_RESOURCES, q.mx, q.my),
}));

const naturalSites: MapBaseSite[] = QUADS.map((q, idx) => ({
  id: 4 + idx,
  x: q.mx ? HIGHLAND_MAP_WIDTH - NW_NATURAL_CC.x : NW_NATURAL_CC.x,
  y: q.my ? HIGHLAND_MAP_HEIGHT - NW_NATURAL_CC.y : NW_NATURAL_CC.y,
  kind: 'natural',
  elevation: 0,
  dirX: q.dirX,
  dirY: q.dirY,
  resources: mirrorResources(NW_NATURAL_RESOURCES, q.mx, q.my),
}));

const flankSites: MapBaseSite[] = QUADS.map((q, idx) => ({
  id: 8 + idx,
  x: q.mx ? HIGHLAND_MAP_WIDTH - NW_FLANK_CC.x : NW_FLANK_CC.x,
  y: q.my ? HIGHLAND_MAP_HEIGHT - NW_FLANK_CC.y : NW_FLANK_CC.y,
  kind: 'inner',
  elevation: 0,
  dirX: q.dirX,
  dirY: q.dirY,
  resources: mirrorResources(NW_FLANK_RESOURCES, q.mx, q.my),
}));

const elevations: ElevationPlateau[] = QUADS.map((q) => ({
  id: `plateau_${q.tag}`,
  x: q.mx ? HIGHLAND_MAP_WIDTH - (NW_PLATEAU.x + NW_PLATEAU.w) : NW_PLATEAU.x,
  y: q.my ? HIGHLAND_MAP_HEIGHT - (NW_PLATEAU.y + NW_PLATEAU.h) : NW_PLATEAU.y,
  w: NW_PLATEAU.w,
  h: NW_PLATEAU.h,
  cornerRadius: NW_PLATEAU.cornerRadius,
  elevation: 1,
}));

// Natural wide ramp dropping from the south edge of each main plateau into its natural pocket expansion
const ramps: RampDefinition[] = QUADS.map((q) => ({
  id: `ramp_${q.tag}`,
  x: q.mx ? HIGHLAND_MAP_WIDTH - 760 : 760,
  y: q.my ? HIGHLAND_MAP_HEIGHT - 860 : 860,
  width: 168,
  length: 210,
  // Points downhill: +PI/2 (south) for northern corners, -PI/2 (north) for southern corners
  angle: q.my ? -Math.PI / 2 : Math.PI / 2,
}));

// Impassable rocky cliff walls (no walkable top) semi-encircling each natural pocket
// Opening between (580, 1580) and (1040, 1080) has ~621px clear = ~4.09 bridge widths (strictly within 3-5!)
const NW_CLIFF_WALLS: ReadonlyArray<{ id: string; x1: number; y1: number; x2: number; y2: number; thickness: number; seed: number }> = [
  { id: 'west', x1: 160, y1: 860, x2: 160, y2: 1440, thickness: 58, seed: 101 },
  { id: 'sw', x1: 160, y1: 1440, x2: 340, y2: 1580, thickness: 58, seed: 102 },
  { id: 'south', x1: 340, y1: 1580, x2: 580, y2: 1580, thickness: 58, seed: 103 },
  { id: 'east', x1: 1010, y1: 860, x2: 1040, y2: 1080, thickness: 58, seed: 104 },
];

const cliffWalls: CliffWall[] = [];
for (const q of QUADS) {
  for (const w of NW_CLIFF_WALLS) {
    cliffWalls.push({
      id: `cliff_${q.tag}_${w.id}`,
      x1: q.mx ? HIGHLAND_MAP_WIDTH - w.x1 : w.x1,
      y1: q.my ? HIGHLAND_MAP_HEIGHT - w.y1 : w.y1,
      x2: q.mx ? HIGHLAND_MAP_WIDTH - w.x2 : w.x2,
      y2: q.my ? HIGHLAND_MAP_HEIGHT - w.y2 : w.y2,
      thickness: w.thickness,
      seed: w.seed + (q.mx ? 17 : 0) + (q.my ? 31 : 0),
    });
  }
}

// Symmetric roads staying strictly on low ground (elevation = 0), connecting every natural pocket mouth to bridges & highways
const roads: MapRoadCurve[] = [
  // North highway across the north bridge connecting NW & NE natural exits
  {
    name: 'north',
    segments: [
      {
        p0: { x: 860, y: 1320 },
        p1: { x: 1120, y: 1060 },
        p2: { x: 1460, y: 880 },
        p3: { x: 2000, y: 880 },
      },
      {
        p0: { x: 2000, y: 880 },
        p1: { x: 2540, y: 880 },
        p2: { x: 2880, y: 1060 },
        p3: { x: 3140, y: 1320 },
      },
    ],
  },
  // South highway across the south bridge connecting SW & SE natural exits
  {
    name: 'south',
    segments: [
      {
        p0: { x: 860, y: 2680 },
        p1: { x: 1120, y: 2940 },
        p2: { x: 1460, y: 3120 },
        p3: { x: 2000, y: 3120 },
      },
      {
        p0: { x: 2000, y: 3120 },
        p1: { x: 2540, y: 3120 },
        p2: { x: 2880, y: 2940 },
        p3: { x: 3140, y: 2680 },
      },
    ],
  },
  // West vertical avenue connecting NW natural mouth -> SW natural mouth
  {
    name: 'west',
    segments: [
      {
        p0: { x: 860, y: 1320 },
        p1: { x: 960, y: 1700 },
        p2: { x: 960, y: 2300 },
        p3: { x: 860, y: 2680 },
      },
    ],
  },
  // East vertical avenue connecting NE natural mouth -> SE natural mouth
  {
    name: 'east',
    segments: [
      {
        p0: { x: 3140, y: 1320 },
        p1: { x: 3040, y: 1700 },
        p2: { x: 3040, y: 2300 },
        p3: { x: 3140, y: 2680 },
      },
    ],
  },
  // Center east-west highway across center bridge
  {
    name: 'center',
    segments: [
      {
        p0: { x: 935, y: 2000 },
        p1: { x: 1320, y: 2000 },
        p2: { x: 1640, y: 2000 },
        p3: { x: 2000, y: 2000 },
      },
      {
        p0: { x: 2000, y: 2000 },
        p1: { x: 2360, y: 2000 },
        p2: { x: 2680, y: 2000 },
        p3: { x: 3065, y: 2000 },
      },
    ],
  },
];

// Tactical rocky canyon mesas placed in open mid-map lanes (clear of plateaus, pocket walls, roads, bridges, and bases)
const mesas: MapMesaDef[] = [];
const mesaQuad: ReadonlyArray<{ x: number; y: number; rx: number; ry: number; angle: number; seed: number }> = [
  { x: 1580, y: 1340, rx: 98, ry: 58, angle: -0.32, seed: 11 },
  { x: 460, y: 1920, rx: 86, ry: 54, angle: 0.24, seed: 37 },
];
for (const m of mesaQuad) {
  mesas.push(
    { x: m.x, y: m.y, rx: m.rx, ry: m.ry, angle: m.angle, seed: m.seed },
    { x: HIGHLAND_MAP_WIDTH - m.x, y: m.y, rx: m.rx, ry: m.ry, angle: -m.angle, seed: m.seed + 13 },
    { x: HIGHLAND_MAP_WIDTH - m.x, y: HIGHLAND_MAP_HEIGHT - m.y, rx: m.rx, ry: m.ry, angle: m.angle, seed: m.seed + 29 },
    { x: m.x, y: HIGHLAND_MAP_HEIGHT - m.y, rx: m.rx, ry: m.ry, angle: -m.angle, seed: m.seed + 47 }
  );
}

export const HIGHLAND_BASIN_MAP: MapDefinition = {
  id: 'highland_basin',
  name: 'Highland Basin',
  subtitle: '4-Corner High Ground & Natural Pockets',
  players: 4,
  width: HIGHLAND_MAP_WIDTH,
  height: HIGHLAND_MAP_HEIGHT,
  theme: 'highland',
  cornerStarts,
  baseSites: [...cornerStarts, ...naturalSites, ...flankSites],
  elevations,
  ramps,
  cliffWalls,
  riverKnots: [
    { x: 2000, y: -120, halfWidth: HIGHLAND_RIVER_HALF_WIDTH },
    { x: 2000, y: 880, halfWidth: HIGHLAND_RIVER_HALF_WIDTH },
    { x: 2000, y: 2000, halfWidth: HIGHLAND_RIVER_HALF_WIDTH },
    { x: 2000, y: 3120, halfWidth: HIGHLAND_RIVER_HALF_WIDTH },
    { x: 2000, y: 4120, halfWidth: HIGHLAND_RIVER_HALF_WIDTH },
  ],
  bridges: [
    { x: 2000, y: 880, width: HIGHLAND_BRIDGE_WIDTH, height: HIGHLAND_BRIDGE_HEIGHT },
    { x: 2000, y: 2000, width: HIGHLAND_BRIDGE_WIDTH, height: HIGHLAND_BRIDGE_HEIGHT },
    { x: 2000, y: 3120, width: HIGHLAND_BRIDGE_WIDTH, height: HIGHLAND_BRIDGE_HEIGHT },
  ],
  roads,
  mesas,
  groves: [
    { cx: 1740, cy: 1620, count: 6, spread: 120, palette: [3, 0, 1] },
    { cx: 1260, cy: 1620, count: 5, spread: 115, palette: [0, 1, 2] },
    { cx: 260, cy: 1840, count: 5, spread: 110, palette: [1, 2, 0] },
  ],
  sentinels: [
    { x: 1180, y: 1220, r: 42, h: 1.12, v: 2 },
    { x: 1820, y: 1100, r: 42, h: 1.04, v: 3 },
    { x: 1380, y: 1840, r: 40, h: 0.96, v: 1 },
  ],
  treeSeed: 7331,
};
