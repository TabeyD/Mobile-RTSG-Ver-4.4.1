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
const CX = W * 0.5;
const CY = H * 0.5;
const ORE = 1440; // 5 x 1440 = 7200 ore per base
const GAS = 2500; // 2 x 2500 = 5000 gas per base
const snap40 = (v: number) => Math.floor(v / 40) * 40 + 20;

// 8 symmetrically arranged outer high-ground starting plateaus around a massive central canyon basin
const RING_RADIUS = 1480;
const PLATEAU_W = 540;
const PLATEAU_H = 440;

const ANGLES = [
  -Math.PI * 0.75, // NW
  -Math.PI * 0.5,  // N
  -Math.PI * 0.25, // NE
  0,               // E
  Math.PI * 0.25,  // SE
  Math.PI * 0.5,   // S
  Math.PI * 0.75,  // SW
  Math.PI,         // W
];

function buildResourcesAround(
  ccX: number,
  ccY: number,
  angleFromCenter: number
): Array<{ kind: 'ore' | 'gas'; x: number; y: number; amount: number }> {
  // Place resources radially behind the CC (away from center)
  const ox = Math.cos(angleFromCenter);
  const oy = Math.sin(angleFromCenter);
  const tx = -oy;
  const ty = ox;
  const baseX = ccX + ox * 240;
  const baseY = ccY + oy * 240;
  const oreOffsets: Array<[number, number]> = [
    [-40, -20],
    [0, -20],
    [40, -20],
    [-40, 20],
    [0, 20],
  ];
  const out: Array<{ kind: 'ore' | 'gas'; x: number; y: number; amount: number }> = [];
  for (const [u, v] of oreOffsets) {
    out.push({
      kind: 'ore',
      x: snap40(baseX + tx * u + ox * v),
      y: snap40(baseY + ty * u + oy * v),
      amount: ORE,
    });
  }
  out.push({
    kind: 'gas',
    x: snap40(ccX + tx * 220 + ox * 80),
    y: snap40(ccY + ty * 220 + oy * 80),
    amount: GAS,
  });
  out.push({
    kind: 'gas',
    x: snap40(ccX - tx * 220 + ox * 80),
    y: snap40(ccY - ty * 220 + oy * 80),
    amount: GAS,
  });
  return out;
}

const cornerStarts: MapBaseSite[] = ANGLES.map((ang, idx) => {
  const x = Math.round(CX + Math.cos(ang) * RING_RADIUS);
  const y = Math.round(CY + Math.sin(ang) * RING_RADIUS);
  const dirX: 1 | -1 = Math.cos(ang) >= 0 ? 1 : -1;
  const dirY: 1 | -1 = Math.sin(ang) >= 0 ? 1 : -1;
  return {
    id: idx,
    x,
    y,
    kind: 'corner',
    elevation: 1,
    dirX,
    dirY,
    resources: buildResourcesAround(x, y, ang),
  };
});

// 4 rich inner basin expansions equidistant from the ring
const innerSites: MapBaseSite[] = [0, 1, 2, 3].map((idx) => {
  const ang = -Math.PI * 0.75 + idx * (Math.PI * 0.5);
  const r = 740;
  const x = Math.round(CX + Math.cos(ang) * r);
  const y = Math.round(CY + Math.sin(ang) * r);
  const dirX: 1 | -1 = Math.cos(ang) >= 0 ? 1 : -1;
  const dirY: 1 | -1 = Math.sin(ang) >= 0 ? 1 : -1;
  return {
    id: 8 + idx,
    x,
    y,
    kind: 'inner',
    elevation: 0,
    dirX,
    dirY,
    resources: buildResourcesAround(x, y, ang + Math.PI * 0.12),
  };
});

const elevations: ElevationPlateau[] = cornerStarts.map((s, idx) => ({
  id: `gf_plat_${idx}`,
  x: s.x - PLATEAU_W * 0.5,
  y: s.y - PLATEAU_H * 0.5,
  w: PLATEAU_W,
  h: PLATEAU_H,
  cornerRadius: 56,
  elevation: 1,
}));

// Natural downhill ramps pointing straight toward the center of the arena
const ramps: RampDefinition[] = cornerStarts.map((s, idx) => {
  const ang = ANGLES[idx] + Math.PI; // downhill toward center
  const isHorizontal = Math.abs(Math.cos(ang)) > Math.abs(Math.sin(ang));
  const halfDist = isHorizontal ? PLATEAU_W * 0.5 : PLATEAU_H * 0.5;
  const rx = isHorizontal ? s.x + Math.sign(Math.cos(ang)) * halfDist : s.x;
  const ry = isHorizontal ? s.y : s.y + Math.sign(Math.sin(ang)) * halfDist;
  const snapAngle = isHorizontal
    ? Math.cos(ang) > 0
      ? 0
      : Math.PI
    : Math.sin(ang) > 0
      ? Math.PI * 0.5
      : -Math.PI * 0.5;
  return {
    id: `gf_ramp_${idx}`,
    x: rx,
    y: ry,
    width: 168,
    length: 190,
    angle: snapAngle,
  };
});

// Low-profile scenic rocky dividers between central quadrants (wide open battle lanes!)
const cliffWalls: CliffWall[] = [0, 1, 2, 3].map((idx) => {
  const ang = idx * (Math.PI * 0.5);
  const r1 = 360;
  const r2 = 580;
  return {
    id: `gf_wall_${idx}`,
    x1: Math.round(CX + Math.cos(ang) * r1),
    y1: Math.round(CY + Math.sin(ang) * r1),
    x2: Math.round(CX + Math.cos(ang) * r2),
    y2: Math.round(CY + Math.sin(ang) * r2),
    thickness: 52,
    seed: 500 + idx * 17,
  };
});

const roads: MapRoadCurve[] = [
  {
    name: 'center_ring_cross',
    segments: [
      {
        p0: { x: 860, y: CY },
        p1: { x: 1500, y: CY - 140 },
        p2: { x: 2500, y: CY + 140 },
        p3: { x: 3140, y: CY },
      },
    ],
  },
];

const mesas: MapMesaDef[] = [
  { x: CX, y: CY, rx: 112, ry: 88, angle: 0.35, seed: 91 },
];

export const GRAND_FRONTIER_MAP: MapDefinition = {
  id: 'grand_frontier',
  name: 'Grand Frontier (8P)',
  subtitle: '8-player symmetrical ring basin with 8 high-ground starting plateaus',
  players: 8,
  width: W,
  height: H,
  theme: 'desert',
  cornerStarts,
  baseSites: [...cornerStarts, ...innerSites],
  elevations,
  ramps,
  cliffWalls,
  riverKnots: [],
  bridges: [],
  roads,
  mesas,
  groves: [],
  sentinels: [],
  treeSeed: 9042,
};
