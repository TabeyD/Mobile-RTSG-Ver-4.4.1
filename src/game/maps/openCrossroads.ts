import {
  CliffWall,
  ElevationPlateau,
  MapBaseSite,
  MapDefinition,
  MapMesaDef,
  MapRoadCurve,
  RampDefinition,
} from './types';

const W = 4000;
const H = 4000;
const ORE = 1440;
const GAS = 2500;
const snap40 = (v: number) => Math.floor(v / 40) * 40 + 20;

function makeStandardResources(
  ccX: number,
  ccY: number,
  dirX: 1 | -1,
  dirY: 1 | -1
): Array<{ kind: 'ore' | 'gas'; x: number; y: number; amount: number }> {
  const oreOff: Array<[number, number]> = [
    [-320, -280],
    [-280, -280],
    [-240, -280],
    [-320, -240],
    [-280, -240],
  ];
  const gasOff: Array<[number, number]> = [
    [-320, -40],
    [-320, 80],
  ];
  const list: Array<{ kind: 'ore' | 'gas'; x: number; y: number; amount: number }> = [];
  for (const [ox, oy] of oreOff) {
    list.push({
      kind: 'ore',
      x: snap40(ccX + -ox * dirX),
      y: snap40(ccY + -oy * dirY),
      amount: ORE,
    });
  }
  for (const [ox, oy] of gasOff) {
    list.push({
      kind: 'gas',
      x: snap40(ccX + -ox * dirX),
      y: snap40(ccY + -oy * dirY),
      amount: GAS,
    });
  }
  return list;
}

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

const cornerStarts: MapBaseSite[] = QUADS.map((q, i) => {
  const x = q.mx ? W - 560 : 560;
  const y = q.my ? H - 560 : 560;
  return {
    id: i,
    x,
    y,
    kind: 'corner',
    elevation: 1,
    dirX: q.dirX,
    dirY: q.dirY,
    resources: makeStandardResources(x, y, q.dirX, q.dirY),
  };
});

const centerFlanks: MapBaseSite[] = QUADS.map((q, i) => {
  const x = q.mx ? W - 1340 : 1340;
  const y = q.my ? H - 640 : 640;
  return {
    id: 4 + i,
    x,
    y,
    kind: 'natural',
    elevation: 0,
    dirX: q.dirX,
    dirY: q.dirY,
    resources: makeStandardResources(x, y, q.dirX, q.dirY),
  };
});

// Two large horizontal high-ground plateaus on west & east flanks + central contested plateau
const elevations: ElevationPlateau[] = [
  { id: 'cr_nw', x: 120, y: 120, w: 880, h: 800, cornerRadius: 80, elevation: 1 },
  { id: 'cr_ne', x: W - 1000, y: 120, w: 880, h: 800, cornerRadius: 80, elevation: 1 },
  { id: 'cr_se', x: W - 1000, y: H - 920, w: 880, h: 800, cornerRadius: 80, elevation: 1 },
  { id: 'cr_sw', x: 120, y: H - 920, w: 880, h: 800, cornerRadius: 80, elevation: 1 },
  // Central contested high-ground mesa citadel
  { id: 'cr_mid', x: 1620, y: 1620, w: 760, h: 760, cornerRadius: 110, elevation: 1 },
];

const ramps: RampDefinition[] = [
  // Corner ramps facing diagonally inward toward the open crossroads
  { id: 'cr_r_nw', x: 960, y: 620, width: 176, length: 210, angle: 0 },
  { id: 'cr_r_ne', x: W - 960, y: 620, width: 176, length: 210, angle: Math.PI },
  { id: 'cr_r_se', x: W - 960, y: H - 620, width: 176, length: 210, angle: Math.PI },
  { id: 'cr_r_sw', x: 960, y: H - 620, width: 176, length: 210, angle: 0 },
  // 4 ramps ascending the central citadel from N, E, S, W
  { id: 'cr_mid_n', x: 2000, y: 1620, width: 180, length: 220, angle: -Math.PI / 2 },
  { id: 'cr_mid_s', x: 2000, y: 2380, width: 180, length: 220, angle: Math.PI / 2 },
  { id: 'cr_mid_w', x: 1620, y: 2000, width: 180, length: 220, angle: Math.PI },
  { id: 'cr_mid_e', x: 2380, y: 2000, width: 180, length: 220, angle: 0 },
];

const cliffWalls: CliffWall[] = [
  // Decorative flank ridge walls framing the central crossroads approaches
  { id: 'cr_w_nw', x1: 1180, y1: 1180, x2: 1420, y2: 1180, thickness: 56, seed: 21 },
  { id: 'cr_w_ne', x1: W - 1180, y1: 1180, x2: W - 1420, y2: 1180, thickness: 56, seed: 34 },
  { id: 'cr_w_se', x1: W - 1180, y1: H - 1180, x2: W - 1420, y2: H - 1180, thickness: 56, seed: 47 },
  { id: 'cr_w_sw', x1: 1180, y1: H - 1180, x2: 1420, y2: H - 1180, thickness: 56, seed: 58 },
];

const roads: MapRoadCurve[] = [
  {
    name: 'ew_cross',
    segments: [
      { p0: { x: 1080, y: 2000 }, p1: { x: 1400, y: 2000 }, p2: { x: 2600, y: 2000 }, p3: { x: 2920, y: 2000 } },
    ],
  },
  {
    name: 'ns_cross',
    segments: [
      { p0: { x: 2000, y: 900 }, p1: { x: 2000, y: 1400 }, p2: { x: 2000, y: 2600 }, p3: { x: 2000, y: 3100 } },
    ],
  },
  {
    name: 'ring_n',
    segments: [
      { p0: { x: 1090, y: 620 }, p1: { x: 1500, y: 900 }, p2: { x: 2500, y: 900 }, p3: { x: 2910, y: 620 } },
    ],
  },
  {
    name: 'ring_s',
    segments: [
      { p0: { x: 1090, y: H - 620 }, p1: { x: 1500, y: H - 900 }, p2: { x: 2500, y: H - 900 }, p3: { x: 2910, y: H - 620 } },
    ],
  },
];

const mesas: MapMesaDef[] = [
  { x: 520, y: 1520, rx: 92, ry: 58, angle: 0.25, seed: 19 },
  { x: W - 520, y: 1520, rx: 92, ry: 58, angle: -0.25, seed: 31 },
  { x: W - 520, y: H - 1520, rx: 92, ry: 58, angle: 0.25, seed: 43 },
  { x: 520, y: H - 1520, rx: 92, ry: 58, angle: -0.25, seed: 59 },
];

export const CITADEL_CROSSROADS_MAP: MapDefinition = {
  id: 'citadel_crossroads',
  name: 'Citadel Crossroads',
  subtitle: 'Central High-Ground Mesa & Open Flanks',
  players: 4,
  width: W,
  height: H,
  theme: 'desert',
  cornerStarts,
  baseSites: [...cornerStarts, ...centerFlanks],
  elevations,
  ramps,
  cliffWalls,
  riverKnots: [],
  bridges: [],
  roads,
  mesas,
  groves: [
    { cx: 680, cy: 2000, count: 6, spread: 130, palette: [2, 1, 0] },
    { cx: 1480, cy: 1480, count: 4, spread: 90, palette: [3, 0] },
  ],
  sentinels: [
    { x: 1280, y: 2000, r: 44, h: 1.15, v: 2 },
    { x: 2000, y: 1240, r: 40, h: 1.0, v: 1 },
  ],
  treeSeed: 9127,
};
