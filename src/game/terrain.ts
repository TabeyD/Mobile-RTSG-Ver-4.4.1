import {
  Bridge,
  GameState,
  Obstacle,
  ResourceNode,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  getOreDepletionStage,
} from './types';
import {
  BASE_PAD_HALF_H,
  BASE_PAD_HALF_W,
  RoadCurve,
  distToNearestRoad,
  getRoadPolylines,
  traceRoadCurve,
} from './mapLayout';
import { getMapById, isPointInCliffWall, isPointOnRamp, sdRoundedRect } from './maps';
import { EnvSpriteKey, spriteBank } from './sprites';

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, y * freq, seed + i * 131) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return sum / norm;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export interface RiverSample {
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  angle: number;
  halfW: number;
  leftBank: number;
  rightBank: number;
  s: number;
}

export interface CachedBridge {
  bridge: Bridge;
  canvas: HTMLCanvasElement;
  padX: number;
  padY: number;
}

export interface RiverCache {
  samples: RiverSample[];
  totalLength: number;
  bridges: CachedBridge[];
  causticCanvas?: HTMLCanvasElement;
  waveCanvas?: HTMLCanvasElement;
  causticPattern?: CanvasPattern | null;
  wavePattern?: CanvasPattern | null;
  riverBounds?: { minX: number; maxX: number; minY: number; maxY: number };
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function distToRiverPoly(state: GameState, px: number, py: number): number {
  let minD = Infinity;
  for (const seg of state.rivers) {
    const d = distToSegment(px, py, seg.x1, seg.y1, seg.x2, seg.y2) - seg.halfWidth;
    if (d < minD) minD = d;
  }
  return minD;
}

function buildGrainCanvas(size: number, seed: number, warm: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const rand = seededRandom(seed);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = x / size;
      const fy = y / size;
      const n1 =
        valueNoise2D(fx * 6, fy * 6, seed) * (1 - fx) * (1 - fy) +
        valueNoise2D((fx - 1) * 6, fy * 6, seed) * fx * (1 - fy) +
        valueNoise2D(fx * 6, (fy - 1) * 6, seed) * (1 - fx) * fy +
        valueNoise2D((fx - 1) * 6, (fy - 1) * 6, seed) * fx * fy;
      const n2 =
        valueNoise2D(fx * 16, fy * 16, seed + 91) * (1 - fx) * (1 - fy) +
        valueNoise2D((fx - 1) * 16, fy * 16, seed + 91) * fx * (1 - fy) +
        valueNoise2D(fx * 16, (fy - 1) * 16, seed + 91) * (1 - fx) * fy +
        valueNoise2D((fx - 1) * 16, (fy - 1) * 16, seed + 91) * fx * fy;
      const grit = rand();
      const idx = (y * size + x) * 4;
      if (warm) {
        // Pure high-frequency seamless sand grit — no low-frequency periodic blotch grid!
        const micro = (n2 - 0.5) * 0.22 + (grit - 0.5) * 0.78;
        const delta = Math.round(micro * 84);
        data[idx] = clamp(150 + delta, 0, 255);
        data[idx + 1] = clamp(130 + Math.round(delta * 0.88), 0, 255);
        data[idx + 2] = clamp(100 + Math.round(delta * 0.74), 0, 255);
        data[idx + 3] = 44;
      } else {
        const speck = Math.round(48 + (n1 * 0.42 + grit * 0.58) * 52);
        data[idx] = speck;
        data[idx + 1] = speck + 2;
        data[idx + 2] = speck + 4;
        data[idx + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  if (warm) {
    // Subtle wrapped wind-blown sand streaks (drawn across tile wraps so zero square seams appear)
    ctx.strokeStyle = 'rgba(244, 222, 178, 0.08)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    for (let i = 0; i < 20; i++) {
      const sy = rand() * size;
      const sx = rand() * size;
      const len = 10 + rand() * 20;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          ctx.moveTo(sx + ox, sy + oy);
          ctx.lineTo(sx + ox + len, sy + oy + len * 0.14);
        }
      }
    }
    ctx.stroke();

    // Fine mineral pebbles & dark sand flecks (tiny & evenly scattered)
    for (let i = 0; i < 260; i++) {
      const px = rand() * size;
      const py = rand() * size;
      const r = 0.5 + rand() * 1.1;
      ctx.fillStyle = rand() > 0.46 ? 'rgba(30, 22, 14, 0.24)' : 'rgba(242, 218, 174, 0.18)';
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    for (let i = 0; i < 320; i++) {
      const px = rand() * size;
      const py = rand() * size;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.28)';
      ctx.fillRect(px, py, 1.4, 1.4);
    }
  }

  return c;
}

/**
 * Soft, domain-warped organic sunlit water caustic dapples (tileable periodic interference).
 * Replaces hard polygonal Voronoi spiderweb edges with natural shimmering underwater light bands.
 */
function buildCausticCanvas(size = 192, _unused = 0, _seed = 31415): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const twoPi = Math.PI * 2;

  for (let py = 0; py < size; py++) {
    const v = (py / size) * twoPi;
    for (let px = 0; px < size; px++) {
      const u = (px / size) * twoPi;

      // Periodic smooth domain warping so ridges bend organically like real water waves
      const warpX =
        Math.sin(u * 2 + v * 3) * 0.52 +
        Math.cos(u * 3 - v * 2 + 1.1) * 0.34;
      const warpY =
        Math.cos(u * 2 - v * 3 + 0.7) * 0.48 +
        Math.sin(u * 4 + v * 2 + 2.2) * 0.28;

      const wu = u + warpX;
      const wv = v + warpY;

      // Soft multi-frequency caustic brightness pools (broad organic filaments, never sharp hex lines)
      const f1 = Math.abs(Math.sin(wu * 2 + wv * 1.0));
      const f2 = Math.abs(Math.sin(wu * 1.0 - wv * 2 + 1.4));
      const f3 = Math.abs(Math.cos(wu * 3 + wv * 2 + 0.5));
      const f4 = Math.abs(Math.sin(wu * 2 - wv * 3 + 2.6));

      // Combine inverse absolute sinusoids smoothly into soft rounded bright ribbons
      const r1 = Math.pow(1 - clamp(f1, 0, 1), 2.1);
      const r2 = Math.pow(1 - clamp(f2, 0, 1), 2.2);
      const r3 = Math.pow(1 - clamp(f3, 0, 1), 2.4) * 0.65;
      const r4 = Math.pow(1 - clamp(f4, 0, 1), 2.4) * 0.55;

      const energy = clamp((r1 * r2 * 2.2 + (r1 + r2) * 0.28 + r3 * r4 * 1.4) * 0.72, 0, 1);
      const soft = energy * energy * (3 - 2 * energy);

      const idx = (py * size + px) * 4;
      data[idx] = Math.round(108 + soft * 112);
      data[idx + 1] = Math.round(196 + soft * 52);
      data[idx + 2] = Math.round(212 + soft * 36);
      data[idx + 3] = Math.round(soft * 170);
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Tileable periodic elongated wave-ripple shimmer map stretched gently along flow direction.
 */
function buildWaveShimmerCanvas(size = 192): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const twoPi = Math.PI * 2;

  for (let py = 0; py < size; py++) {
    const v = (py / size) * twoPi;
    for (let px = 0; px < size; px++) {
      const u = (px / size) * twoPi;
      const warp = Math.sin(v * 2 + u) * 0.55 + Math.cos(u * 2 - v * 3) * 0.35;
      const w1 = Math.sin(u * 5 + warp + v * 1);
      const w2 = Math.sin(u * 3 - v * 2 + Math.cos(v * 2 + u) * 0.7);
      const w3 = Math.cos(u * 8 + v * 3) * 0.45;
      const w4 = Math.sin(u * 2 + v * 5 + warp * 0.6) * 0.5;
      const crest = clamp((w1 * 0.32 + w2 * 0.30 + w3 * 0.16 + w4 * 0.22 + 0.48) * 0.68, 0, 1);
      const bright = Math.pow(crest, 2.5);
      const idx = (py * size + px) * 4;
      data[idx] = Math.round(138 + bright * 102);
      data[idx + 1] = Math.round(206 + bright * 44);
      data[idx + 2] = Math.round(220 + bright * 30);
      data[idx + 3] = Math.round(bright * 120);
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Multi-octave heightmap + moisture + NW slope lighting + smooth biome splatting.
 * Rich cohesive palette inspired by Factorio / Company of Heroes / Deserts of Kharak.
 */
function buildTerrainSplatCanvas(state: GameState): HTMLCanvasElement {
  const sw = 336;
  const sh = 213;
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const heights = new Float32Array(sw * sh);
  const moisture = new Float32Array(sw * sh);
  const riverDist = new Float32Array(sw * sh);

  for (let gy = 0; gy < sh; gy++) {
    const wy = ((gy + 0.5) / sh) * WORLD_HEIGHT;
    for (let gx = 0; gx < sw; gx++) {
      const wx = ((gx + 0.5) / sw) * WORLD_WIDTH;
      const idx = gy * sw + gx;

      const rd = distToRiverPoly(state, wx, wy);
      riverDist[idx] = rd;

      // Multi-octave elevation field
      const macro = fbm2D(wx * 0.00055, wy * 0.00055, 1021, 4);
      const mid = fbm2D(wx * 0.0018, wy * 0.0018, 2089, 3);
      const micro = valueNoise2D(wx * 0.0052, wy * 0.0052, 4441);

      // Gentle raised tactical plateaus symmetrically under all 4 corner start sites
      let plateau = 0;
      for (const c of getMapById(state.mapId).cornerStarts) {
        const cd = Math.hypot(wx - c.x, wy - c.y);
        plateau += (1 - smoothstep(260, 740, cd)) * 0.16;
      }

      // Carved river canyon depression
      const canyonCut = (1 - smoothstep(0, 320, Math.max(0, rd))) * 0.42;

      heights[idx] = clamp(macro * 0.58 + mid * 0.28 + micro * 0.14 + plateau - canyonCut, 0, 1);

      // Moisture from river valley + organic oasis pockets
      const bankWet = 1 - smoothstep(0, 360, Math.max(0, rd));
      const mNoise = fbm2D(wx * 0.00085 + 7.2, wy * 0.00085 + 3.1, 6199, 3);
      moisture[idx] = clamp(bankWet * 0.78 + mNoise * 0.36 - (plateau * 0.25), 0, 1);
    }
  }

  // Light direction from NW golden-hour sun
  const lx = -0.68;
  const ly = -0.58;
  const lz = 0.45;

  const img = ctx.createImageData(sw, sh);
  const data = img.data;

  for (let gy = 0; gy < sh; gy++) {
    const gyU = Math.max(0, gy - 1);
    const gyD = Math.min(sh - 1, gy + 1);
    for (let gx = 0; gx < sw; gx++) {
      const gxL = Math.max(0, gx - 1);
      const gxR = Math.min(sw - 1, gx + 1);
      const idx = gy * sw + gx;

      const h = heights[idx];
      const m = moisture[idx];
      const rd = riverDist[idx];

      // Analytical surface normal from central height difference
      const dhdx = (heights[gy * sw + gxR] - heights[gy * sw + gxL]) * 10.5;
      const dhdy = (heights[gyD * sw + gx] - heights[gyU * sw + gx]) * 10.5;
      const nx = -dhdx;
      const ny = -dhdy;
      const nz = 1.0;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      const ndotl = clamp((nx * lx + ny * ly + nz * lz) / nLen, 0, 1);
      const shade = 0.66 + ndotl * 0.60; // sculpted golden-hour relief across hills & valleys

      // Base cohesive warm arid steppe palette (richer dark soil lows -> golden ochre highs)
      let r = lerp(102, 174, smoothstep(0.24, 0.76, h));
      let g = lerp(84, 146, smoothstep(0.24, 0.76, h));
      let b = lerp(60, 102, smoothstep(0.24, 0.76, h));

      // Secondary macro patchiness breaking up uniform brown open ground
      const patch = valueNoise2D(gx * 0.055, gy * 0.055, 8861);
      r = lerp(r, 152, smoothstep(0.55, 0.85, patch) * 0.24);
      g = lerp(g, 118, smoothstep(0.55, 0.85, patch) * 0.24);
      b = lerp(b, 82, smoothstep(0.55, 0.85, patch) * 0.24);

      // Sun-bleached chalky alkali dry flats in flat mid-low basins away from river
      const slope = Math.hypot(dhdx, dhdy);
      const alkali =
        smoothstep(0.30, 0.44, h) *
        (1 - smoothstep(0.54, 0.68, h)) *
        (1 - smoothstep(0.16, 0.50, m)) *
        (1 - smoothstep(0.14, 0.48, slope));
      r = lerp(r, 186, alkali * 0.50);
      g = lerp(g, 166, alkali * 0.50);
      b = lerp(b, 130, alkali * 0.50);

      // Cool weathered limestone-slate rocky ridges at high elevation
      const ridge = smoothstep(0.58, 0.86, h);
      r = lerp(r, 126, ridge * 0.46);
      g = lerp(g, 120, ridge * 0.46);
      b = lerp(b, 110, ridge * 0.46);

      // Riparian olive-emerald meadow & lush floodplain around river and moist pockets
      const lush = smoothstep(0.36, 0.80, m);
      r = lerp(r, 68, lush * 0.68);
      g = lerp(g, 92, lush * 0.68);
      b = lerp(b, 48, lush * 0.68);

      // Damp dark canyon silt right along riverbanks
      const silt = 1 - smoothstep(-8, 72, rd);
      r = lerp(r, 56, silt * 0.72);
      g = lerp(g, 58, silt * 0.72);
      b = lerp(b, 44, silt * 0.72);

      // Warm golden highlight tint vs cool slate shadow tint
      const warmTint = smoothstep(0.52, 0.94, ndotl);
      const coolTint = 1 - smoothstep(0.28, 0.60, ndotl);
      r = r * shade + warmTint * 13 - coolTint * 7;
      g = g * shade + warmTint * 8 - coolTint * 3;
      b = b * shade - warmTint * 4 + coolTint * 9;

      const oi = idx * 4;
      data[oi] = clamp(Math.round(r), 0, 255);
      data[oi + 1] = clamp(Math.round(g), 0, 255);
      data[oi + 2] = clamp(Math.round(b), 0, 255);
      data[oi + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function buildRiverSamples(state: GameState): { samples: RiverSample[]; totalLength: number } {
  if (state.rivers.length === 0) {
    return { samples: [], totalLength: 0 };
  }

  const knots: Array<{ x: number; y: number; halfW: number }> = [
    { x: state.rivers[0].x1, y: state.rivers[0].y1, halfW: state.rivers[0].halfWidth },
  ];
  for (const seg of state.rivers) {
    knots.push({ x: seg.x2, y: seg.y2, halfW: seg.halfWidth });
  }

  const rawPts: Array<{ x: number; y: number; halfW: number }> = [];
  const subSteps = 22;
  for (let i = 0; i < knots.length - 1; i++) {
    const p0 = knots[Math.max(0, i - 1)];
    const p1 = knots[i];
    const p2 = knots[i + 1];
    const p3 = knots[Math.min(knots.length - 1, i + 2)];
    for (let j = 0; j < subSteps; j++) {
      const t = j / subSteps;
      const t2 = t * t;
      const t3 = t2 * t;
      const catmull = (a: number, b: number, c: number, d: number) =>
        0.5 * (
          2 * b +
          (-a + c) * t +
          (2 * a - 5 * b + 4 * c - d) * t2 +
          (-a + 3 * b - 3 * c + d) * t3
        );
      rawPts.push({
        x: catmull(p0.x, p1.x, p2.x, p3.x),
        y: catmull(p0.y, p1.y, p2.y, p3.y),
        halfW: lerp(p1.halfW, p2.halfW, t),
      });
    }
  }
  const last = knots[knots.length - 1];
  rawPts.push({ x: last.x, y: last.y, halfW: last.halfW });

  const samples: RiverSample[] = [];
  let s = 0;
  for (let i = 0; i < rawPts.length; i++) {
    const p = rawPts[i];
    const prev = rawPts[Math.max(0, i - 1)];
    const next = rawPts[Math.min(rawPts.length - 1, i + 1)];
    if (i > 0) s += Math.hypot(p.x - prev.x, p.y - prev.y);
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const nx = ty;
    const ny = -tx;

    let bridgeFactor = 1;
    for (const br of state.bridges) {
      const db = Math.abs(p.y - br.y);
      if (db < 150) {
        bridgeFactor = Math.min(bridgeFactor, Math.max(0.14, (db - 52) / 98));
      }
    }
    const wobbleL =
      (Math.sin(s * 0.0092 + 0.6) * 16 + Math.sin(s * 0.023 + 2.1) * 7 + Math.cos(s * 0.044) * 3) * bridgeFactor;
    const wobbleR =
      (Math.sin(s * 0.0086 + 2.9) * 16 + Math.sin(s * 0.021 + 0.3) * 7 + Math.sin(s * 0.041) * 3) * bridgeFactor;

    samples.push({
      x: p.x,
      y: p.y,
      tx,
      ty,
      nx,
      ny,
      angle: Math.atan2(ty, tx),
      halfW: p.halfW,
      leftBank: p.halfW + wobbleL,
      rightBank: p.halfW + wobbleR,
      s,
    });
  }

  return { samples, totalLength: s };
}

function bakeBridgeSprite(br: Bridge, asphaltPattern: CanvasPattern | null): CachedBridge {
  const padX = 64;
  const padY = 56;
  const canvas = document.createElement('canvas');
  canvas.width = br.width + padX * 2;
  canvas.height = br.height + padY * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { bridge: br, canvas, padX, padY };

  const hw = br.width / 2;
  const hh = br.height / 2;
  ctx.translate(canvas.width / 2, canvas.height / 2);

  // 1. Soft feathered dirt/gravel approach embankments blending abutments into terrain
  for (const dir of [-1, 1] as const) {
    const gx = dir * (hw + 24);
    const g = ctx.createRadialGradient(gx, 0, 14, gx, 0, 96);
    g.addColorStop(0, 'rgba(72, 62, 48, 0.62)');
    g.addColorStop(0.55, 'rgba(84, 70, 52, 0.28)');
    g.addColorStop(1, 'rgba(84, 70, 52, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(gx, 0, 52, hh + 38, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Submerged concrete river cutwater piers jutting slightly upstream/downstream
  for (const pierX of [-62, 62] as const) {
    ctx.fillStyle = 'rgba(4, 14, 24, 0.48)';
    ctx.beginPath();
    ctx.roundRect(pierX - 10, -hh - 16, 32, br.height + 39, 12);
    ctx.fill();

    const pierGrad = ctx.createLinearGradient(pierX - 14, 0, pierX + 14, 0);
    pierGrad.addColorStop(0, '#7c7870');
    pierGrad.addColorStop(0.5, '#595d60');
    pierGrad.addColorStop(1, '#393d42');
    ctx.fillStyle = pierGrad;
    ctx.strokeStyle = 'rgba(20, 24, 28, 0.72)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(pierX - 14, -hh - 18, 28, br.height + 36, 12);
    ctx.fill();
    ctx.stroke();

    // Sunlit wet NW rim highlight on upstream cutwater tip
    ctx.strokeStyle = 'rgba(224, 238, 246, 0.38)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pierX, -hh - 6, 11, Math.PI * 1.1, Math.PI * 1.85);
    ctx.stroke();
  }

  // 3. Soft directional cast bridge shadow onto river water below (SE)
  ctx.fillStyle = 'rgba(4, 14, 24, 0.42)';
  ctx.fillRect(-hw + 16, -hh + 18, br.width, br.height + 8);
  ctx.fillStyle = 'rgba(4, 14, 24, 0.2)';
  ctx.fillRect(-hw + 28, -hh + 28, br.width - 4, br.height + 12);

  // 4. Tapered concrete riverbank abutments & retaining wing-walls
  for (const dir of [-1, 1] as const) {
    const ax = dir * hw;
    const abGrad = ctx.createLinearGradient(ax - dir * 18, -hh - 22, ax + dir * 26, hh + 22);
    abGrad.addColorStop(0, '#91897d');
    abGrad.addColorStop(0.55, '#6c655c');
    abGrad.addColorStop(1, '#4c4740');
    ctx.fillStyle = abGrad;
    ctx.strokeStyle = 'rgba(28, 24, 20, 0.62)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(ax - dir * 16, -hh - 11);
    ctx.lineTo(ax + dir * 26, -hh - 24);
    ctx.lineTo(ax + dir * 32, -hh + 14);
    ctx.lineTo(ax + dir * 32, hh - 14);
    ctx.lineTo(ax + dir * 26, hh + 24);
    ctx.lineTo(ax - dir * 16, hh + 11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(24, 20, 16, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(ax + dir * 9, -hh - 18);
    ctx.lineTo(ax + dir * 9, hh + 18);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(235, 224, 204, 0.36)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(ax - dir * 15, -hh - 10);
    ctx.lineTo(ax + dir * 25, -hh - 23);
    ctx.stroke();

    for (const side of [-1, 1] as const) {
      const hy = side * (hh - 14);
      ctx.fillStyle = '#eab308';
      ctx.fillRect(ax + dir * 3 - 4, hy - 9, 8, 18);
      ctx.fillStyle = '#18181b';
      ctx.fillRect(ax + dir * 3 - 4, hy - 2.5, 8, 5);
    }
  }

  // 5. Flared weathered tarmac approach deck seamlessly joining road to steel span
  const deckGrad = ctx.createLinearGradient(0, -hh + 12, 0, hh - 12);
  deckGrad.addColorStop(0, '#5a5f66');
  deckGrad.addColorStop(0.14, '#474c52');
  deckGrad.addColorStop(0.5, '#4b4f54');
  deckGrad.addColorStop(0.86, '#3b3f45');
  deckGrad.addColorStop(1, '#2b2f35');
  ctx.fillStyle = deckGrad;
  ctx.fillRect(-hw - 30, -hh + 15, br.width + 60, br.height - 30);

  if (asphaltPattern) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = asphaltPattern;
    ctx.fillRect(-hw - 30, -hh + 15, br.width + 60, br.height - 30);
    ctx.restore();
  }

  // Softly feathered dirt shoulder blending concrete abutments cleanly into incoming tarmac
  for (const dir of [-1, 1] as const) {
    const dx = dir * (hw + 24);
    const dustGrad = ctx.createLinearGradient(dx, 0, dx - dir * 42, 0);
    dustGrad.addColorStop(0, 'rgba(116, 100, 78, 0.30)');
    dustGrad.addColorStop(1, 'rgba(116, 100, 78, 0)');
    ctx.fillStyle = dustGrad;
    ctx.fillRect(dir === -1 ? -hw - 30 : hw - 18, -hh + 15, 48, br.height - 30);
  }

  for (const laneY of [-29, 29] as const) {
    ctx.fillStyle = 'rgba(18, 16, 14, 0.24)';
    ctx.fillRect(-hw - 26, laneY - 12, br.width + 52, 6.5);
    ctx.fillRect(-hw - 26, laneY + 5.5, br.width + 52, 6.5);
  }

  const northShadow = ctx.createLinearGradient(0, -hh + 15, 0, -hh + 42);
  northShadow.addColorStop(0, 'rgba(8, 12, 18, 0.44)');
  northShadow.addColorStop(1, 'rgba(8, 12, 18, 0)');
  ctx.fillStyle = northShadow;
  ctx.fillRect(-hw, -hh + 15, br.width, 27);

  for (let x = -hw + 52; x <= hw - 52; x += 52) {
    ctx.fillStyle = '#1b1f25';
    ctx.fillRect(x - 2, -hh + 15, 4, br.height - 30);
    ctx.strokeStyle = 'rgba(160, 174, 192, 0.36)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - 3, -hh + 15);
    ctx.lineTo(x - 3, hh - 15);
    ctx.stroke();
  }

  // Subtle worn shoulder stripes aligned with curved approach roads
  ctx.fillStyle = 'rgba(226, 220, 206, 0.36)';
  ctx.fillRect(-hw - 28, -hh + 26, br.width + 56, 2.2);
  ctx.fillRect(-hw - 28, hh - 28.2, br.width + 56, 2.2);

  // Single dashed amber convoy centerline matching drawLayeredRoad seamlessly
  ctx.strokeStyle = 'rgba(232, 194, 102, 0.56)';
  ctx.lineWidth = 2.6;
  ctx.setLineDash([22, 24]);
  ctx.beginPath();
  ctx.moveTo(-hw - 28, 0);
  ctx.lineTo(hw + 28, 0);
  ctx.stroke();
  ctx.setLineDash([]);

  // Engineered steel expansion joint strips at bridge deck ends
  ctx.fillStyle = '#252a32';
  ctx.fillRect(-hw + 4, -hh + 15, 6, br.height - 30);
  ctx.fillRect(hw - 10, -hh + 15, 6, br.height - 30);
  ctx.fillStyle = 'rgba(210, 218, 228, 0.34)';
  ctx.fillRect(-hw + 10, -hh + 15, 2, br.height - 30);
  ctx.fillRect(hw - 12, -hh + 15, 2, br.height - 30);

  // 6. Elevated Steel Catwalk Grates + Warren Box-Girder Side Trusses
  for (const side of [-1, 1] as const) {
    const outerY = side === -1 ? -hh : hh - 17;

    ctx.fillStyle = side === -1 ? '#536275' : '#384454';
    ctx.fillRect(-hw, outerY, br.width, 17);

    ctx.strokeStyle = 'rgba(15, 23, 36, 0.48)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = -hw + 9; gx < hw; gx += 9) {
      ctx.moveTo(gx, outerY + 1);
      ctx.lineTo(gx, outerY + 16);
    }
    ctx.stroke();

    const bay = 45;
    ctx.strokeStyle = side === -1 ? '#d4dee9' : '#9aa8ba';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let x = -hw; x < hw; x += bay) {
      const nextX = Math.min(hw, x + bay);
      ctx.moveTo(x, outerY + 2);
      ctx.lineTo((x + nextX) / 2, outerY + 15);
      ctx.lineTo(nextX, outerY + 2);
    }
    ctx.stroke();

    ctx.fillStyle = side === -1 ? '#c4d0de' : '#6f7e91';
    ctx.fillRect(-hw, side === -1 ? outerY : outerY + 13, br.width, 4);
    ctx.fillStyle = side === -1 ? '#8090a4' : '#4a5566';
    ctx.fillRect(-hw, side === -1 ? outerY + 13 : outerY, br.width, 4);

    ctx.strokeStyle = '#131b26';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(-hw, outerY, br.width, 17);

    for (let x = -hw; x <= hw; x += bay) {
      ctx.fillStyle = '#334155';
      ctx.fillRect(x - 4.5, outerY - 2, 9, 21);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(x - 2, outerY, 4, 17);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(x - 2, outerY + 6, 4, 5);
    }
  }

  return { bridge: br, canvas, padX, padY };
}

function traceBankRibbon(
  ctx: CanvasRenderingContext2D,
  samples: RiverSample[],
  leftPad: number,
  rightPad: number,
  xShift = 0,
  yShift = 0
): void {
  if (samples.length < 2) return;
  ctx.beginPath();
  for (let i = 0; i < samples.length; i++) {
    const sm = samples[i];
    const px = sm.x - sm.nx * (sm.leftBank + leftPad) + xShift;
    const py = sm.y - sm.ny * (sm.leftBank + leftPad) + yShift;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  for (let i = samples.length - 1; i >= 0; i--) {
    const sm = samples[i];
    const px = sm.x + sm.nx * (sm.rightBank + rightPad) + xShift;
    const py = sm.y + sm.ny * (sm.rightBank + rightPad) + yShift;
    ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawScrubTuft(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  seed: number,
  lush: boolean
): void {
  const rand = seededRandom(Math.floor(seed * 9973) + 17);
  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = 'rgba(18, 16, 10, 0.34)';
  ctx.beginPath();
  ctx.ellipse(3 * scale, 3.5 * scale, 9.5 * scale, 6.5 * scale, 0.25, 0, Math.PI * 2);
  ctx.fill();

  const lobes = lush ? 6 : 4;
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + rand() * 0.6;
    const dist = (1.5 + rand() * 4.0) * scale;
    const lx = Math.cos(a) * dist;
    const ly = Math.sin(a) * dist;
    const lr = (3.4 + rand() * 3.2) * scale;
    const sunlit = lx + ly < 0.8 * scale;
    if (lush) {
      ctx.fillStyle = sunlit
        ? (rand() > 0.5 ? '#5d7840' : '#4d6834')
        : (rand() > 0.5 ? '#344725' : '#2a3c1f');
    } else {
      ctx.fillStyle = sunlit
        ? (rand() > 0.5 ? '#757245' : '#63623e')
        : (rand() > 0.5 ? '#46452c' : '#3a3925');
    }
    ctx.beginPath();
    ctx.arc(lx, ly, lr, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = lush ? 'rgba(174, 210, 118, 0.36)' : 'rgba(198, 188, 122, 0.28)';
  ctx.beginPath();
  ctx.arc(-1.8 * scale, -1.8 * scale, 2.3 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawRockCluster(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  seed: number,
  wet: boolean
): void {
  const rand = seededRandom(Math.floor(seed * 7919) + 31);
  const count = 2 + Math.floor(rand() * 3);
  for (let i = 0; i < count; i++) {
    const ox = (rand() - 0.5) * 18 * scale;
    const oy = (rand() - 0.5) * 14 * scale;
    const rx = (4 + rand() * 6.5) * scale;
    const ry = rx * (0.6 + rand() * 0.3);
    const rot = rand() * Math.PI;
    ctx.save();
    ctx.translate(x + ox, y + oy);
    ctx.rotate(rot);

    ctx.fillStyle = 'rgba(12, 10, 8, 0.36)';
    ctx.beginPath();
    ctx.ellipse(2.4 * scale, 2.8 * scale, rx * 1.02, ry * 1.02, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = wet
      ? (rand() > 0.5 ? '#465154' : '#323c3f')
      : (rand() > 0.5 ? '#78654e' : '#5e4e3c');
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = wet ? 'rgba(182, 208, 214, 0.36)' : 'rgba(240, 214, 174, 0.3)';
    ctx.beginPath();
    ctx.ellipse(-rx * 0.24, -ry * 0.24, rx * 0.52, ry * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawCrackedAlkaliPan(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  seed: number
): void {
  const rand = seededRandom(seed);
  ctx.save();
  ctx.translate(cx, cy);

  // Soft pale dusty basin wash
  const g = ctx.createRadialGradient(0, 0, radius * 0.12, 0, 0, radius);
  g.addColorStop(0, 'rgba(196, 178, 146, 0.22)');
  g.addColorStop(0.6, 'rgba(182, 162, 128, 0.12)');
  g.addColorStop(1, 'rgba(182, 162, 128, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  // Polygonal desiccation mud cracks radiating inside basin
  const nodes: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * radius * 0.72;
    nodes.push({ x: Math.cos(a) * d, y: Math.sin(a) * d });
  }
  ctx.strokeStyle = 'rgba(54, 42, 28, 0.18)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const dx = nodes[i].x - nodes[j].x;
      const dy = nodes[i].y - nodes[j].y;
      const d = Math.hypot(dx, dy);
      if (d < radius * 0.42) {
        const mx = (nodes[i].x + nodes[j].x) * 0.5 + (rand() - 0.5) * 6;
        const my = (nodes[i].y + nodes[j].y) * 0.5 + (rand() - 0.5) * 6;
        ctx.moveTo(nodes[i].x, nodes[i].y);
        ctx.lineTo(mx, my);
        ctx.lineTo(nodes[j].x, nodes[j].y);
      }
    }
  }
  ctx.stroke();
  ctx.restore();
}

interface RoadJunction {
  x: number;
  y: number;
  r: number;
}

/**
 * Finds approximate centers where distinct road curves cross or merge so
 * centerline markings stop cleanly before entering junctions and never crisscross.
 */
function findRoadIntersections(roads: ReadonlyArray<RoadCurve>): RoadJunction[] {
  const lines = getRoadPolylines(roads);
  const raw: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const a = lines[i];
    for (let j = i + 1; j < lines.length; j++) {
      const b = lines[j];
      for (let ia = 0; ia < a.length; ia += 2) {
        const pa = a[ia];
        for (let ib = 0; ib < b.length; ib += 2) {
          const pb = b[ib];
          if (Math.hypot(pa.x - pb.x, pa.y - pb.y) < 58) {
            raw.push({ x: (pa.x + pb.x) * 0.5, y: (pa.y + pb.y) * 0.5 });
          }
        }
      }
    }
  }
  // Cluster nearby hits into crisp junction disks
  const clustered: RoadJunction[] = [];
  for (const pt of raw) {
    const existing = clustered.find((c) => Math.hypot(c.x - pt.x, c.y - pt.y) < 110);
    if (existing) {
      existing.x = (existing.x + pt.x) * 0.5;
      existing.y = (existing.y + pt.y) * 0.5;
    } else {
      clustered.push({ x: pt.x, y: pt.y, r: 78 });
    }
  }
  return clustered;
}

/**
 * Draws occasional weathered granite/sandstone stone blocks, ledges, fractures,
 * and moss flecks onto steep cliff walls so faces read as rich sculpted rock.
 */
function drawRockWallTexturePatch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dirX: number,
  dirY: number,
  scale: number,
  lightDot: number,
  rand: () => number
): void {
  const ang = Math.atan2(dirY, dirX);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);

  const w = (10 + rand() * 14) * scale;
  const h = (4.5 + rand() * 6.5) * scale;

  // Angular stone block protrusion silhouette
  const pts: Array<[number, number]> = [
    [-w * 0.5, -h * 0.25],
    [-w * 0.22, -h * 0.52],
    [w * 0.28, -h * 0.45],
    [w * 0.52, -h * 0.08],
    [w * 0.36, h * 0.48],
    [-w * 0.18, h * 0.52],
    [-w * 0.48, h * 0.22],
  ];

  // Underside crevice AO shadow
  ctx.fillStyle = 'rgba(16, 13, 12, 0.42)';
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const px = pts[i][0] + 1.4;
    const py = pts[i][1] + 2.2;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Slightly cooler granite-sandstone rock body
  const rockL = Math.max(0, Math.min(1, 0.5 + lightDot * 0.35 + (rand() - 0.5) * 0.16));
  const r = Math.round(lerp(66, 146, rockL));
  const g = Math.round(lerp(60, 130, rockL));
  const b = Math.round(lerp(54, 112, rockL));
  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
    else ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
  ctx.fill();

  // Upper sunlit stone bevel highlight
  ctx.strokeStyle = lightDot > -0.1 ? 'rgba(244, 224, 186, 0.34)' : 'rgba(176, 158, 132, 0.2)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  ctx.lineTo(pts[1][0], pts[1][1]);
  ctx.lineTo(pts[2][0], pts[2][1]);
  ctx.stroke();

  // Small fracture crack across rock block
  ctx.strokeStyle = 'rgba(20, 16, 14, 0.42)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-w * 0.1 + (rand() - 0.5) * 3, -h * 0.42);
  ctx.lineTo(w * 0.04, 0);
  ctx.lineTo(-w * 0.06, h * 0.46);
  ctx.stroke();

  // Occasional subtle lichen / dry moss fleck clinging to stone crease
  if (rand() > 0.58) {
    ctx.fillStyle = rand() > 0.45 ? 'rgba(92, 102, 62, 0.38)' : 'rgba(116, 114, 72, 0.32)';
    ctx.beginPath();
    ctx.ellipse(
      (rand() - 0.5) * w * 0.35,
      -h * 0.15 + (rand() - 0.5) * h * 0.25,
      w * 0.18,
      h * 0.22,
      rand() * Math.PI,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draws the entire road network as unified layered passes across ALL curves at once
 * so intersections merge seamlessly like real highways — zero overlapping shoulders,
 * zero sliced white edge stripes, and zero crisscrossing yellow centerlines.
 * Adds organic dirt/grass/dust weathering creeping over edges and partial patches.
 */
function drawMergedRoadNetwork(
  ctx: CanvasRenderingContext2D,
  roads: ReadonlyArray<RoadCurve>,
  state: GameState,
  asphaltPattern: CanvasPattern | null
): void {
  if (roads.length === 0) return;

  const strokeAll = (
    c: CanvasRenderingContext2D,
    style: string | CanvasPattern,
    width: number,
    alpha = 1,
    dash?: number[]
  ) => {
    c.save();
    c.globalAlpha = alpha;
    c.strokeStyle = style;
    c.lineWidth = width;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    if (dash) c.setLineDash(dash);
    for (const curve of roads) {
      traceRoadCurve(c, curve);
      c.stroke();
    }
    if (dash) c.setLineDash([]);
    c.restore();
  };

  // Layer 1: Wide wind-blown sandy gravel embankment blending road into ground
  strokeAll(ctx, 'rgba(138, 114, 78, 0.22)', 166);
  // Layer 2: Soft soil transition apron
  strokeAll(ctx, 'rgba(88, 74, 54, 0.28)', 126);
  // Layer 3: Compacted crushed-stone shoulder berm
  strokeAll(ctx, 'rgba(68, 60, 50, 0.56)', 106);
  // Layer 4: Unified weathered asphalt roadbed (all intersections merge seamlessly here!)
  strokeAll(ctx, 'rgba(62, 60, 56, 0.86)', 94);
  if (asphaltPattern) {
    strokeAll(ctx, asphaltPattern, 90, 0.30);
  }
  // Layer 5: Sun-bleached dusty wash tying tarmac organically to environment
  strokeAll(ctx, 'rgba(112, 98, 76, 0.24)', 88);

  // Layer 6: Softly worn white shoulder edge stripes, then re-coat interior across ALL roads
  // so stripes automatically disappear inside every merged intersection apron!
  strokeAll(ctx, 'rgba(218, 206, 178, 0.22)', 76);
  strokeAll(ctx, 'rgba(69, 64, 57, 0.90)', 71);
  if (asphaltPattern) {
    strokeAll(ctx, asphaltPattern, 70, 0.22);
  }

  // Layer 7: Subtle twin darkened wheel-rut tracks & lighter center crown
  strokeAll(ctx, 'rgba(34, 30, 26, 0.22)', 45);
  strokeAll(ctx, 'rgba(98, 90, 78, 0.28)', 16);

  // Layer 8: Detect intersections and draw faded centerline markings stopping cleanly before junctions
  // (zero extra 4000x4000 offscreen canvas allocation so Android WebView memory stays lean!)
  const junctions = findRoadIntersections(roads);
  const lines = getRoadPolylines(roads);
  ctx.save();
  ctx.strokeStyle = 'rgba(226, 188, 98, 0.34)';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.setLineDash([20, 28]);
  for (let li = 0; li < lines.length; li++) {
    const pts = lines[li];
    let inRun = false;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const nearJunction = junctions.some((j) => Math.hypot(p.x - j.x, p.y - j.y) < j.r * 1.04);
      if (nearJunction) {
        if (inRun) {
          ctx.stroke();
          ctx.beginPath();
          inRun = false;
        }
        continue;
      }
      if (!inRun) {
        ctx.moveTo(p.x, p.y);
        inRun = true;
      } else {
        ctx.lineTo(p.x, p.y);
      }
    }
    if (inRun) ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();

  // Softly paved junction apron blend & gentle worn tire haze (no sharp crisscross arcs)
  const rand = seededRandom(7123);
  for (const j of junctions) {
    if (distToRiverPoly(state, j.x, j.y) < 120) continue;

    // Gentle rounded paved flare around the junction core so T- and 4-way merges read as real asphalt pads
    const padGrad = ctx.createRadialGradient(j.x, j.y, 18, j.x, j.y, j.r * 1.12);
    padGrad.addColorStop(0, 'rgba(66, 62, 56, 0.42)');
    padGrad.addColorStop(0.55, 'rgba(64, 59, 52, 0.24)');
    padGrad.addColorStop(1, 'rgba(64, 59, 52, 0)');
    ctx.fillStyle = padGrad;
    ctx.beginPath();
    ctx.arc(j.x, j.y, j.r * 1.12, 0, Math.PI * 2);
    ctx.fill();

    // Very subtle darkened worn center tire-polish patch (soft gradient, no sharp X strokes)
    const wear = ctx.createRadialGradient(j.x, j.y, 8, j.x, j.y, j.r * 0.72);
    wear.addColorStop(0, 'rgba(42, 39, 35, 0.26)');
    wear.addColorStop(0.7, 'rgba(72, 63, 52, 0.12)');
    wear.addColorStop(1, 'rgba(72, 63, 52, 0)');
    ctx.fillStyle = wear;
    ctx.beginPath();
    ctx.arc(j.x, j.y, j.r * 0.72, 0, Math.PI * 2);
    ctx.fill();

    // Light blown dust swept into junction corners
    for (let k = 0; k < 4; k++) {
      const ang = k * (Math.PI * 0.5) + Math.PI * 0.25 + (rand() - 0.5) * 0.18;
      const dist = j.r * (0.68 + rand() * 0.16);
      const dx = j.x + Math.cos(ang) * dist;
      const dy = j.y + Math.sin(ang) * dist;
      const dg = ctx.createRadialGradient(dx, dy, 2, dx, dy, 30);
      dg.addColorStop(0, 'rgba(136, 114, 80, 0.34)');
      dg.addColorStop(0.6, 'rgba(116, 98, 70, 0.16)');
      dg.addColorStop(1, 'rgba(116, 98, 70, 0)');
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.arc(dx, dy, 30, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Layer 9: Organic dirt, grass & sand encroachment partially covering road shoulders & asphalt
  for (let li = 0; li < lines.length; li++) {
    const pts = lines[li];
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i];
      if (distToRiverPoly(state, p.x, p.y) < 130) continue;
      if (state.bridges.some((br) => Math.hypot(p.x - br.x, p.y - br.y) < 110)) continue;

      const prev = pts[i - 1];
      const next = pts[i + 1];
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const tlen = Math.hypot(tx, ty) || 1;
      const nx = -ty / tlen;
      const ny = tx / tlen;
      const tangentAng = Math.atan2(ty, tx);

      const weather = fbm2D(p.x * 0.0065, p.y * 0.0065, 9311, 3);
      const moisture = fbm2D(p.x * 0.0042 + 11.4, p.y * 0.0042 - 6.2, 3109, 3);
      const nearTree = state.trees.some((tr) => Math.hypot(p.x - tr.x, p.y - tr.y) < 210);
      const grassBiome = nearTree || moisture > 0.52;

      // Broad sandy-dirt / grass tongues creeping naturally from surrounding ground over the shoulder & white stripe
      if (weather > 0.44) {
        const side = rand() > 0.5 ? 1 : -1;
        const reach = 22 + rand() * 34;
        const dx = p.x + nx * side * reach + (rand() - 0.5) * 14;
        const dy = p.y + ny * side * reach + (rand() - 0.5) * 14;
        const rad = 24 + rand() * 32;
        const g = ctx.createRadialGradient(dx, dy, 3, dx, dy, rad);
        if (grassBiome && rand() > 0.42) {
          g.addColorStop(0, 'rgba(92, 98, 56, 0.50)');
          g.addColorStop(0.5, 'rgba(108, 102, 62, 0.28)');
          g.addColorStop(1, 'rgba(108, 102, 62, 0)');
        } else {
          g.addColorStop(0, 'rgba(138, 114, 80, 0.56)');
          g.addColorStop(0.52, 'rgba(122, 100, 70, 0.30)');
          g.addColorStop(1, 'rgba(122, 100, 70, 0)');
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(
          dx,
          dy,
          rad * (1.05 + rand() * 0.55),
          rad * (0.68 + rand() * 0.35),
          tangentAng + (rand() - 0.5) * 0.55,
          0,
          Math.PI * 2
        );
        ctx.fill();

        if (grassBiome && rand() > 0.56) {
          drawScrubTuft(
            ctx,
            p.x + nx * side * (38 + rand() * 14),
            p.y + ny * side * (38 + rand() * 14),
            0.34 + rand() * 0.26,
            li * 997 + i * 17,
            false
          );
        }
      }

      // Blown-dirt drifts partially dusting across the road surface itself
      if (weather > 0.56 && rand() > 0.38) {
        const px = p.x + nx * (rand() - 0.5) * 32;
        const py = p.y + ny * (rand() - 0.5) * 32;
        const rad = 26 + rand() * 34;
        const g = ctx.createRadialGradient(px, py, 2, px, py, rad);
        g.addColorStop(0, 'rgba(132, 108, 76, 0.40)');
        g.addColorStop(0.55, 'rgba(116, 96, 70, 0.20)');
        g.addColorStop(1, 'rgba(116, 96, 70, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(px, py, rad * 1.45, rad * 0.62, tangentAng + (rand() - 0.5) * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }

      // Small scattered roadside gravel & edge pebbles along weathered shoulders
      if (rand() > 0.45) {
        const side = rand() > 0.5 ? 1 : -1;
        const dist = 30 + rand() * 26;
        const rx = p.x + nx * side * dist + (rand() - 0.5) * 14;
        const ry = p.y + ny * side * dist + (rand() - 0.5) * 14;
        ctx.fillStyle = rand() > 0.46 ? 'rgba(54, 46, 36, 0.40)' : 'rgba(182, 158, 122, 0.32)';
        ctx.beginPath();
        ctx.arc(rx, ry, 1.1 + rand() * 1.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function drawMesaObstacle(ctx: CanvasRenderingContext2D, o: Obstacle): void {
  const rand = seededRandom(o.seed);
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.rotate(o.angle);

  const verts = 18;
  const basePts: Array<[number, number]> = [];
  for (let i = 0; i < verts; i++) {
    const a = (i / verts) * Math.PI * 2;
    const harmonic =
      Math.sin(a * 3 + o.seed * 0.7) * 0.08 +
      Math.cos(a * 5 + o.seed * 1.3) * 0.055;
    const jitter = 0.87 + rand() * 0.21 + harmonic;
    basePts.push([Math.cos(a) * o.rx * jitter, Math.sin(a) * o.ry * jitter]);
  }

  const tracePoly = (pts: Array<[number, number]>, scaleX: number, scaleY: number, dx: number, dy: number) => {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const px = pts[i][0] * scaleX + dx;
      const py = pts[i][1] * scaleY + dy;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  const cosA = Math.cos(-o.angle);
  const sinA = Math.sin(-o.angle);
  const lx = cosA * -0.707 - sinA * -0.707;
  const ly = sinA * -0.707 + cosA * -0.707;
  const shX = -lx;
  const shY = -ly;

  // 1. Wide soft cool-tinted SE ground shadow
  for (const [mult, alpha] of [
    [1.1, 0.14],
    [1.04, 0.22],
    [0.97, 0.28],
  ] as const) {
    ctx.fillStyle = `rgba(16, 18, 26, ${alpha})`;
    tracePoly(basePts, mult, mult, shX * (22 + mult * 13), shY * (22 + mult * 13));
    ctx.fill();
  }

  // 2. Soft feathered talus scree apron blending base naturally into steppe floor
  const screeGrad = ctx.createRadialGradient(0, 0, Math.min(o.rx, o.ry) * 0.65, 0, 0, Math.max(o.rx, o.ry) * 1.38);
  screeGrad.addColorStop(0, 'rgba(56, 44, 32, 0.56)');
  screeGrad.addColorStop(0.6, 'rgba(72, 58, 42, 0.24)');
  screeGrad.addColorStop(1, 'rgba(72, 58, 42, 0)');
  ctx.fillStyle = screeGrad;
  ctx.beginPath();
  ctx.ellipse(shX * 6, shY * 6, o.rx * 1.36, o.ry * 1.36, 0, 0, Math.PI * 2);
  ctx.fill();

  // Jagged angular sandstone scree fragments (irregular clusters, never evenly spaced bright circles)
  const debrisCount = 30;
  for (let i = 0; i < debrisCount; i++) {
    const idx = Math.floor(rand() * verts);
    const [bx, by] = basePts[idx];
    const dist = 0.94 + Math.pow(rand(), 0.7) * 0.36;
    const dx = bx * dist + (rand() - 0.5) * 10;
    const dy = by * dist + (rand() - 0.5) * 10;
    const r = 2.5 + rand() * 7.5;
    const rockAng = rand() * Math.PI * 2;
    const traceShard = (ox: number, oy: number) => {
      ctx.beginPath();
      for (let k = 0; k < 5; k++) {
        const ka = rockAng + (k / 5) * Math.PI * 2 + (k % 2 ? 0.2 : -0.15);
        const kr = r * (0.62 + (k % 3) * 0.22);
        const px = dx + ox + Math.cos(ka) * kr;
        const py = dy + oy + Math.sin(ka) * kr * 0.8;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };
    ctx.fillStyle = 'rgba(18, 16, 18, 0.38)';
    traceShard(shX * 2.8, shY * 2.8);
    ctx.fill();
    ctx.fillStyle = rand() > 0.45 ? '#5e4936' : '#47392d';
    traceShard(0, 0);
    ctx.fill();
    ctx.fillStyle = 'rgba(232, 202, 152, 0.22)';
    ctx.beginPath();
    ctx.arc(dx + lx * r * 0.22, dy + ly * r * 0.22, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Stepped stratified sandstone terraces (cool slate shadow sides / golden sunlit faces)
  const tiers: Array<{ scale: number; shift: number; fill: string; rimLight: string; rimDark: string }> = [
    { scale: 1.0, shift: 0, fill: '#3d332c', rimLight: 'rgba(218,176,122,0.36)', rimDark: 'rgba(18,20,28,0.74)' },
    { scale: 0.86, shift: 6.5, fill: '#644f3b', rimLight: 'rgba(238,198,142,0.42)', rimDark: 'rgba(26,24,30,0.60)' },
    { scale: 0.7, shift: 12.5, fill: '#85694b', rimLight: 'rgba(248,220,168,0.44)', rimDark: 'rgba(38,32,32,0.50)' },
    { scale: 0.5, shift: 18, fill: '#a28562', rimLight: 'rgba(255,240,202,0.42)', rimDark: 'rgba(54,44,36,0.36)' },
  ];

  for (let t = 0; t < tiers.length; t++) {
    const tier = tiers[t];
    const ox = lx * tier.shift;
    const oy = ly * tier.shift;

    if (t > 0) {
      tracePoly(basePts, tier.scale, tier.scale, ox + shX * 4.2, oy + shY * 4.2);
      ctx.fillStyle = 'rgba(18, 17, 22, 0.38)';
      ctx.fill();
    }

    tracePoly(basePts, tier.scale, tier.scale, ox, oy);
    ctx.fillStyle = tier.fill;
    ctx.fill();

    for (let i = 0; i < verts; i++) {
      const a = basePts[i];
      const b = basePts[(i + 1) % verts];
      const ax = a[0] * tier.scale + ox;
      const ay = a[1] * tier.scale + oy;
      const bx = b[0] * tier.scale + ox;
      const by = b[1] * tier.scale + oy;
      const ex = bx - ax;
      const ey = by - ay;
      const len = Math.hypot(ex, ey) || 1;
      const enx = ey / len;
      const eny = -ex / len;
      const facingSun = enx * lx + eny * ly;
      ctx.strokeStyle = facingSun > 0.12 ? tier.rimLight : tier.rimDark;
      ctx.lineWidth = t === 0 ? 2.8 : 2.1;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
  }

  // Sedimentary fracture ribs connecting strata
  ctx.strokeStyle = 'rgba(24, 19, 16, 0.36)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < verts; i += 2) {
    const [px, py] = basePts[i];
    ctx.moveTo(px * 0.96, py * 0.96);
    ctx.lineTo(px * 0.66 + lx * 11, py * 0.66 + ly * 11);
  }
  ctx.stroke();

  // Mesa plateau grit & wind-scoured pebbles
  for (let i = 0; i < 36; i++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * 0.56;
    const rx = Math.cos(a) * o.rx * d + lx * 13;
    const ry = Math.sin(a) * o.ry * d + ly * 13;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(42, 32, 22, 0.24)' : 'rgba(255, 232, 188, 0.22)';
    ctx.beginPath();
    ctx.arc(rx, ry, 1.4 + rand() * 3.0, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 5; i++) {
    const idx = Math.floor(rand() * verts);
    const [px, py] = basePts[idx];
    drawScrubTuft(ctx, px * 1.07, py * 1.07, 0.65 + rand() * 0.42, o.seed + i * 19, false);
  }

  ctx.restore();
}

function drawBasePad(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  factionColor: string,
  factionGlow: string,
  concretePattern: CanvasPattern | null = null
): void {
  const hw = BASE_PAD_HALF_W; // 285 -> 570px wide apron for doubled radius-104 CC
  const hh = BASE_PAD_HALF_H; // 240 -> 480px tall apron

  ctx.save();
  ctx.translate(cx, cy);

  // Soft multi-step gravel embankment blending pad cleanly into plateau terrain (no hard rectangle border!)
  const skirtGrad = ctx.createRadialGradient(0, 0, hw * 0.62, 0, 0, hw * 1.24);
  skirtGrad.addColorStop(0, 'rgba(64, 54, 42, 0.44)');
  skirtGrad.addColorStop(0.62, 'rgba(72, 60, 46, 0.20)');
  skirtGrad.addColorStop(1, 'rgba(72, 60, 46, 0)');
  ctx.fillStyle = skirtGrad;
  ctx.beginPath();
  ctx.ellipse(0, 0, hw * 1.24, hh * 1.28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Soft cast drop shadow (SE)
  ctx.fillStyle = 'rgba(12, 14, 18, 0.42)';
  ctx.beginPath();
  ctx.roundRect(-hw + 9, -hh + 11, hw * 2 + 6, hh * 2 + 6, 30);
  ctx.fill();

  // Main reinforced poured concrete foundation slab
  const slabGrad = ctx.createLinearGradient(-hw, -hh, hw, hh);
  slabGrad.addColorStop(0, '#6a6e70');
  slabGrad.addColorStop(0.5, '#525659');
  slabGrad.addColorStop(1, '#3b4044');
  ctx.fillStyle = slabGrad;
  ctx.beginPath();
  ctx.roundRect(-hw, -hh, hw * 2, hh * 2, 26);
  ctx.fill();

  ctx.strokeStyle = 'rgba(222, 228, 232, 0.24)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(-hw + 3, -hh + 3, hw * 2 - 6, hh * 2 - 6, 24);
  ctx.clip();

  // Fine aggregate concrete surface texture
  if (concretePattern) {
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = concretePattern;
    ctx.fillRect(-hw, -hh, hw * 2, hh * 2);
    ctx.globalAlpha = 1;
  }

  // Expansion joint grid with subtle sunlit NW bevel highlights
  ctx.strokeStyle = 'rgba(18, 20, 24, 0.42)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let x = -220; x <= 220; x += 55) {
    ctx.moveTo(x, -hh);
    ctx.lineTo(x, hh);
  }
  for (let y = -180; y <= 180; y += 60) {
    ctx.moveTo(-hw, y);
    ctx.lineTo(hw, y);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(232, 236, 240, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -220; x <= 220; x += 55) {
    ctx.moveTo(x + 1.5, -hh);
    ctx.lineTo(x + 1.5, hh);
  }
  for (let y = -180; y <= 180; y += 60) {
    ctx.moveTo(-hw, y + 1.5);
    ctx.lineTo(hw, y + 1.5);
  }
  ctx.stroke();

  // Soft feathered desert dust creeping in along concrete edges & grime ring under Command Center
  const rand = seededRandom(cx + cy * 3);
  for (let i = 0; i < 18; i++) {
    const edgeRoll = rand();
    const dx = edgeRoll < 0.5 ? (rand() > 0.5 ? -hw : hw) + (rand() - 0.5) * 90 : (rand() - 0.5) * hw * 1.85;
    const dy = edgeRoll < 0.5 ? (rand() - 0.5) * hh * 1.85 : (rand() > 0.5 ? -hh : hh) + (rand() - 0.5) * 80;
    const rad = 55 + rand() * 85;
    const dg = ctx.createRadialGradient(dx, dy, 4, dx, dy, rad);
    dg.addColorStop(0, 'rgba(154, 132, 98, 0.24)');
    dg.addColorStop(0.55, 'rgba(138, 118, 88, 0.10)');
    dg.addColorStop(1, 'rgba(138, 118, 88, 0)');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(dx, dy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle dark ambient-occlusion & oil weathering halo directly around the Command Center dock
  const ccWear = ctx.createRadialGradient(0, 0, 72, 0, 0, 178);
  ccWear.addColorStop(0, 'rgba(14, 16, 20, 0.42)');
  ccWear.addColorStop(0.58, 'rgba(20, 22, 26, 0.16)');
  ccWear.addColorStop(1, 'rgba(20, 22, 26, 0)');
  ctx.fillStyle = ccWear;
  ctx.beginPath();
  ctx.arc(0, 0, 178, 0, Math.PI * 2);
  ctx.fill();

  // Subtle hairline stress cracks on occasional concrete panels
  ctx.strokeStyle = 'rgba(18, 20, 22, 0.30)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 9; i++) {
    const sx = (rand() - 0.5) * hw * 1.65;
    const sy = (rand() - 0.5) * hh * 1.65;
    if (Math.hypot(sx, sy) < 120) continue;
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + (rand() - 0.5) * 32, sy + (rand() - 0.5) * 28);
    ctx.lineTo(sx + (rand() - 0.5) * 56, sy + (rand() - 0.5) * 44);
  }
  ctx.stroke();

  // Industrial corner hazard chevron blocks
  for (const [sx, sy] of [
    [-hw + 4, -hh + 4],
    [hw - 68, -hh + 4],
    [-hw + 4, hh - 38],
    [hw - 68, hh - 38],
  ] as const) {
    ctx.fillStyle = 'rgba(234, 179, 8, 0.34)';
    ctx.fillRect(sx, sy, 64, 34);
    ctx.strokeStyle = 'rgba(24, 24, 24, 0.55)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let k = -16; k < 76; k += 16) {
      ctx.moveTo(sx + k, sy + 34);
      ctx.lineTo(sx + k + 18, sy);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Faction corner L-brackets
  ctx.strokeStyle = factionColor;
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  for (const [dx, dy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    ctx.moveTo(dx * (hw - 76), dy * (hh - 26));
    ctx.lineTo(dx * (hw - 26), dy * (hh - 26));
    ctx.lineTo(dx * (hw - 26), dy * (hh - 76));
  }
  ctx.stroke();

  // Central docking ring sized generously around the radius-104 Central Command
  ctx.strokeStyle = 'rgba(240, 244, 248, 0.22)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 144, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = factionGlow;
  ctx.lineWidth = 2.6;
  ctx.setLineDash([16, 12]);
  ctx.beginPath();
  ctx.arc(0, 0, 162, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Corner apron marker beacons
  for (const [bx, by] of [
    [-hw + 14, -hh + 14],
    [hw - 14, -hh + 14],
    [-hw + 14, hh - 14],
    [hw - 14, hh - 14],
  ] as const) {
    ctx.fillStyle = factionGlow;
    ctx.beginPath();
    ctx.arc(bx, by, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

const CLIFF_KEY_LIGHT_X = -0.7071;
const CLIFF_KEY_LIGHT_Y = -0.7071;

function mixRgb(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number
): string {
  const k = clamp(t, 0, 1);
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * k)}, ${Math.round(
    a[1] + (b[1] - a[1]) * k
  )}, ${Math.round(a[2] + (b[2] - a[2]) * k)})`;
}

/**
 * Computes sandstone cliff face color from a face normal's dot product with NW key light.
 * Sunlit NW faces glow golden-ochre; SE faces drop into cool slate-umber shadow.
 */
function shadeCliffColor(lightDot: number, bandOffset = 0): string {
  const lit = clamp((lightDot + 1) * 0.5 + bandOffset, 0, 1);
  const deepShadow: [number, number, number] = [38, 33, 34];
  const coolShadow: [number, number, number] = [74, 59, 48];
  const midRock: [number, number, number] = [124, 96, 68];
  const warmLit: [number, number, number] = [178, 141, 96];
  const sunRim: [number, number, number] = [214, 178, 126];
  if (lit < 0.28) return mixRgb(deepShadow, coolShadow, lit / 0.28);
  if (lit < 0.58) return mixRgb(coolShadow, midRock, (lit - 0.28) / 0.3);
  if (lit < 0.85) return mixRgb(midRock, warmLit, (lit - 0.58) / 0.27);
  return mixRgb(warmLit, sunRim, (lit - 0.85) / 0.15);
}

function drawAngularRockShard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rad: number,
  angle: number,
  rand: () => number,
  alpha = 1
): void {
  const sides = 5 + Math.floor(rand() * 3);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < sides; i++) {
    const a = angle + (i / sides) * Math.PI * 2 + (rand() - 0.5) * 0.35;
    const r = rad * (0.58 + rand() * 0.52);
    pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r * 0.82]);
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  // Soft cool SE ground shadow
  ctx.fillStyle = 'rgba(14, 17, 26, 0.42)';
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) ctx.moveTo(pts[i][0] + 4.5, pts[i][1] + 5.5);
    else ctx.lineTo(pts[i][0] + 4.5, pts[i][1] + 5.5);
  }
  ctx.closePath();
  ctx.fill();

  // Base shadowed rock body
  ctx.fillStyle = shadeCliffColor(-0.2 + rand() * 0.25);
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
    else ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
  ctx.fill();

  // Sunlit NW upper bevel facet
  const peakX = x - rad * 0.18;
  const peakY = y - rad * 0.22;
  ctx.fillStyle = shadeCliffColor(0.62 + rand() * 0.28);
  ctx.beginPath();
  ctx.moveTo(peakX, peakY);
  ctx.lineTo(pts[0][0], pts[0][1]);
  ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  ctx.closePath();
  ctx.fill();

  // Crisp shadow fracture rim
  ctx.strokeStyle = 'rgba(20, 16, 16, 0.34)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  ctx.lineTo(peakX, peakY);
  ctx.lineTo(pts[Math.floor(sides / 2)][0], pts[Math.floor(sides / 2)][1]);
  ctx.stroke();
  ctx.restore();
}

/**
 * Generates an organic faceted sandstone cliff contour wrapping a rounded-rectangle plateau.
 * Smoothly pulls rock crags straight along any overlapping ramp mouths so passes carve cleanly.
 */
function samplePlateauContour(
  pl: GameState['elevations'][number],
  ramps: ReadonlyArray<GameState['ramps'][number]>
): Array<{ x: number; y: number; nx: number; ny: number; onRamp: boolean }> {
  const cx = pl.x + pl.w * 0.5;
  const cy = pl.y + pl.h * 0.5;
  const r = Math.min(pl.cornerRadius, pl.w * 0.5, pl.h * 0.5);
  const hw = pl.w * 0.5 - r;
  const hh = pl.h * 0.5 - r;

  const rawPts: Array<{ x: number; y: number; nx: number; ny: number }> = [];
  const stepStraight = 26;
  const arcSteps = 8;

  const pushEdge = (x1: number, y1: number, x2: number, y2: number, nx: number, ny: number) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const n = Math.max(2, Math.round(len / stepStraight));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      rawPts.push({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t, nx, ny });
    }
  };
  const pushArc = (acx: number, acy: number, startAng: number, endAng: number) => {
    for (let i = 0; i < arcSteps; i++) {
      const a = startAng + (endAng - startAng) * (i / arcSteps);
      const nx = Math.cos(a);
      const ny = Math.sin(a);
      rawPts.push({ x: acx + nx * r, y: acy + ny * r, nx, ny });
    }
  };

  pushEdge(pl.x + r, pl.y, pl.x + pl.w - r, pl.y, 0, -1);
  pushArc(cx + hw, cy - hh, -Math.PI * 0.5, 0);
  pushEdge(pl.x + pl.w, pl.y + r, pl.x + pl.w, pl.y + pl.h - r, 1, 0);
  pushArc(cx + hw, cy + hh, 0, Math.PI * 0.5);
  pushEdge(pl.x + pl.w - r, pl.y + pl.h, pl.x + r, pl.y + pl.h, 0, 1);
  pushArc(cx - hw, cy + hh, Math.PI * 0.5, Math.PI);
  pushEdge(pl.x, pl.y + pl.h - r, pl.x, pl.y + r, -1, 0);
  pushArc(cx - hw, cy - hh, Math.PI, Math.PI * 1.5);

  const seed = Math.floor(pl.x * 1.7 + pl.y * 2.9) + 313;
  const out: Array<{ x: number; y: number; nx: number; ny: number; onRamp: boolean }> = [];
  for (let i = 0; i < rawPts.length; i++) {
    const p = rawPts[i];
    // Check if near any ramp corridor
    let rampBlend = 1;
    let onRamp = false;
    for (const rm of ramps) {
      const cos = Math.cos(rm.angle);
      const sin = Math.sin(rm.angle);
      const dx = p.x - rm.x;
      const dy = p.y - rm.y;
      const along = Math.abs(dx * cos + dy * sin);
      const across = Math.abs(-dx * sin + dy * cos);
      if (along < rm.length * 0.65 && across < rm.width * 0.52) {
        onRamp = true;
        rampBlend = 0;
        break;
      } else if (along < rm.length * 0.72 && across < rm.width * 0.72) {
        rampBlend = Math.min(rampBlend, smoothstep(rm.width * 0.52, rm.width * 0.72, across));
      }
    }

    // Organic craggy rock offset (stays tight so collision matches visual lip cleanly)
    const n1 = (fbm2D(p.x * 0.011, p.y * 0.011, seed, 3) - 0.5) * 20;
    const n2 = (valueNoise2D(p.x * 0.038, p.y * 0.038, seed + 77) - 0.5) * 8;
    const disp = (n1 + n2) * rampBlend;
    out.push({
      x: p.x + p.nx * disp,
      y: p.y + p.ny * disp,
      nx: p.nx,
      ny: p.ny,
      onRamp,
    });
  }
  return out;
}

/**
 * Renders a modern 2.5D high-ground plateau with true per-edge extruded faceted sandstone
 * cliff faces, directional NW/SE lighting, sedimentary bedding planes, vertical fracture cracks,
 * angular talus debris aprons, and subtle plateau floor warmth.
 */
function drawElevationPlateau(
  ctx: CanvasRenderingContext2D,
  pl: GameState['elevations'][number],
  ramps: ReadonlyArray<GameState['ramps'][number]>,
  grainPattern: CanvasPattern | null
): void {
  const contour = samplePlateauContour(pl, ramps);
  if (contour.length < 3) return;
  const rand = seededRandom(Math.floor(pl.x * 13 + pl.y * 7) + 901);

  const dropX = 11;
  const dropY = 36; // dramatic mesa-matched cliff height drop

  const traceContour = (ox = 0, oy = 0, expand = 0) => {
    ctx.beginPath();
    for (let i = 0; i < contour.length; i++) {
      const p = contour[i];
      const px = p.x + ox + p.nx * expand;
      const py = p.y + oy + p.ny * expand;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  ctx.save();

  // 1. Deep multi-layered cool-tinted SE ambient shadow cast down onto low ground
  for (const [ox, oy, exp, alpha] of [
    [34, 48, 12, 0.14],
    [24, 40, 6, 0.22],
    [15, 34, 2, 0.3],
  ] as const) {
    traceContour(ox, oy, exp);
    ctx.fillStyle = `rgba(11, 15, 24, ${alpha})`;
    ctx.fill();
  }

  // 2. Soft eroded dirt / scree apron blending cliff base organically into low-ground steppe
  traceContour(dropX * 0.65, dropY * 0.72, 16);
  ctx.strokeStyle = 'rgba(54, 42, 30, 0.38)';
  ctx.lineWidth = 28;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 3. True per-edge extruded faceted sandstone cliff walls
  // Build lower shelf skirt + upper sheer cliff face with 3 geological strata bands
  const n = contour.length;
  for (let i = 0; i < n; i++) {
    const a = contour[i];
    const b = contour[(i + 1) % n];
    if (a.onRamp && b.onRamp) continue;

    // Edge outward normal
    const edx = b.x - a.x;
    const edy = b.y - a.y;
    const elen = Math.hypot(edx, edy) || 1;
    // Contour runs clockwise so outward normal is (edy, -edx)
    const fnx = edy / elen;
    const fny = -edx / elen;

    // Only extrude walls visible from top-down tilted SE camera (mostly S, E, SW, NE faces)
    // Always paint a thin bevel strip on NW edges so perimeter looks thick & sculpted
    const lightDot = fnx * CLIFF_KEY_LIGHT_X + fny * CLIFF_KEY_LIGHT_Y;
    const faceJitter = (valueNoise2D((a.x + b.x) * 0.025, (a.y + b.y) * 0.025, 412) - 0.5) * 0.18;
    const isSouthFacing = fny > -0.35 || fnx > 0.35;
    const fDrop = isSouthFacing ? 1.0 : 0.38;

    const axTop = a.x;
    const ayTop = a.y;
    const bxTop = b.x;
    const byTop = b.y;

    const sA = 1 + (rand() - 0.5) * 0.14;
    const sB = 1 + (rand() - 0.5) * 0.14;
    const axBot = a.x + (dropX + a.nx * 10) * fDrop * sA;
    const ayBot = a.y + (dropY + a.ny * 6) * fDrop * sA;
    const bxBot = b.x + (dropX + b.nx * 10) * fDrop * sB;
    const byBot = b.y + (dropY + b.ny * 6) * fDrop * sB;

    // 3 horizontal sedimentary strata bands stepping from lighter cap rock -> dark talus base
    const bands: ReadonlyArray<[number, number, number]> = [
      [0.0, 0.34, 0.14],
      [0.34, 0.68, -0.02],
      [0.68, 1.0, -0.18],
    ];
    for (const [t0, t1, lBias] of bands) {
      const p0x = axTop + (axBot - axTop) * t0;
      const p0y = ayTop + (ayBot - ayTop) * t0;
      const p1x = bxTop + (bxBot - bxTop) * t0;
      const p1y = byTop + (byBot - byTop) * t0;
      const p2x = bxTop + (bxBot - bxTop) * t1;
      const p2y = byTop + (byBot - byTop) * t1;
      const p3x = axTop + (axBot - axTop) * t1;
      const p3y = ayTop + (ayBot - ayTop) * t1;

      ctx.fillStyle = shadeCliffColor(lightDot + faceJitter, lBias);
      ctx.beginPath();
      ctx.moveTo(p0x, p0y);
      ctx.lineTo(p1x, p1y);
      ctx.lineTo(p2x, p2y);
      ctx.lineTo(p3x, p3y);
      ctx.closePath();
      ctx.fill();

      // Subtle dark geological bedding seam between sedimentary layers
      if (t0 > 0) {
        ctx.strokeStyle = 'rgba(22, 17, 15, 0.34)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(p0x, p0y);
        ctx.lineTo(p1x, p1y);
        ctx.stroke();
      }
    }

    // Crisp vertical rock fracture crack along facet seam
    if (isSouthFacing) {
      ctx.strokeStyle = lightDot > 0 ? 'rgba(252, 224, 172, 0.18)' : 'rgba(18, 14, 14, 0.42)';
      ctx.lineWidth = 1.2 + rand() * 0.9;
      ctx.beginPath();
      ctx.moveTo(axTop, ayTop);
      ctx.lineTo(
        (axTop + axBot) * 0.5 + (rand() - 0.5) * 4,
        (ayTop + ayBot) * 0.5 + (rand() - 0.5) * 3
      );
      ctx.lineTo(axBot, ayBot);
      ctx.stroke();

      // Base ambient occlusion dark lip touching low-ground dirt
      ctx.strokeStyle = 'rgba(16, 15, 18, 0.48)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(axBot, ayBot);
      ctx.lineTo(bxBot, byBot);
      ctx.stroke();

      // Occasional sculpted stone & rock outcrop patches embedded into the cliff face
      if (rand() > 0.62) {
        const t = 0.22 + rand() * 0.56;
        const u = 0.2 + rand() * 0.6;
        const rx = lerp(axTop, bxTop, u) + (lerp(axBot, bxBot, u) - lerp(axTop, bxTop, u)) * t;
        const ry = lerp(ayTop, byTop, u) + (lerp(ayBot, byBot, u) - lerp(ayTop, byTop, u)) * t;
        drawRockWallTexturePatch(ctx, rx, ry, edx, edy, 0.65 + rand() * 0.55, lightDot + faceJitter, rand);
      }
    }
  }

  // 4. Clustered angular fallen sandstone talus boulders spilling off the cliff bottom
  for (let i = 0; i < n; i++) {
    const p = contour[i];
    if (p.onRamp) continue;
    if (p.ny < -0.55 && p.nx < 0.25) {
      if (rand() > 0.22) continue;
    } else if (rand() > 0.56) continue;
    const dist = 12 + rand() * 20;
    const bx = p.x + dropX * 0.6 + p.nx * dist + (rand() - 0.5) * 10;
    const by = p.y + dropY * 0.72 + p.ny * (dist * 0.65) + (rand() - 0.5) * 8;
    drawAngularRockShard(ctx, bx, by, 4 + rand() * 8.5, rand() * Math.PI * 2, rand, 0.9);
  }

  // 5. Flat walkable high-ground plateau top (warm sunlit steppe matching low-ground texture)
  ctx.save();
  traceContour(0, 0, 0);
  ctx.clip();

  const topGrad = ctx.createLinearGradient(pl.x, pl.y, pl.x + pl.w, pl.y + pl.h);
  topGrad.addColorStop(0, '#9e8460');
  topGrad.addColorStop(0.42, '#8d7454');
  topGrad.addColorStop(0.82, '#7b6548');
  topGrad.addColorStop(1, '#6f5b41');
  ctx.fillStyle = topGrad;
  ctx.fillRect(pl.x - 32, pl.y - 32, pl.w + 64, pl.h + 64);

  // Subtle organic moisture/soil modulation unique per plateau (zero repeating tile feel)
  for (let i = 0; i < 42; i++) {
    const px = pl.x + rand() * pl.w;
    const py = pl.y + rand() * pl.h;
    const rad = 55 + rand() * 135;
    const g = ctx.createRadialGradient(px, py, 8, px, py, rad);
    const tone = rand();
    if (tone > 0.52) {
      g.addColorStop(0, 'rgba(224, 196, 148, 0.15)');
      g.addColorStop(0.55, 'rgba(202, 174, 128, 0.06)');
      g.addColorStop(1, 'rgba(202, 174, 128, 0)');
    } else if (tone > 0.18) {
      g.addColorStop(0, 'rgba(72, 56, 38, 0.15)');
      g.addColorStop(0.55, 'rgba(66, 52, 36, 0.06)');
      g.addColorStop(1, 'rgba(66, 52, 36, 0)');
    } else {
      g.addColorStop(0, 'rgba(138, 108, 72, 0.14)');
      g.addColorStop(1, 'rgba(138, 108, 72, 0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(px, py, rad * (0.85 + rand() * 0.45), rad * (0.7 + rand() * 0.38), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Scattered natural windblown sand wisps & tiny dry pebbles directly on plateau surface
  for (let i = 0; i < 160; i++) {
    const px = pl.x + rand() * pl.w;
    const py = pl.y + rand() * pl.h;
    const r = 0.8 + rand() * 2.1;
    ctx.fillStyle = rand() > 0.48 ? 'rgba(54, 42, 28, 0.24)' : 'rgba(222, 196, 152, 0.20)';
    ctx.beginPath();
    ctx.ellipse(px, py, r * 1.25, r * 0.82, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Seamless fine procedural sand micro-grain across plateau floor
  if (grainPattern) {
    ctx.globalAlpha = 0.56;
    ctx.fillStyle = grainPattern;
    ctx.fillRect(pl.x - 32, pl.y - 32, pl.w + 64, pl.h + 64);
    ctx.globalAlpha = 1;
  }

  // Weathered sandstone rim ledge highlight & tiny hairline rim cracks running inward
  traceContour(0, 0, -2);
  ctx.strokeStyle = 'rgba(248, 224, 174, 0.28)';
  ctx.lineWidth = 10;
  ctx.stroke();

  traceContour(0, 0, -1);
  ctx.strokeStyle = 'rgba(54, 42, 28, 0.34)';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Hairline tectonic plateau rim cracks for tactile stone surface detail
  for (let i = 0; i < n; i++) {
    const p = contour[i];
    if (p.onRamp || rand() > 0.36) continue;
    const len = 10 + rand() * 20;
    const drift = (rand() - 0.5) * 0.65;
    const tx = -p.nx * Math.cos(drift) + p.ny * Math.sin(drift);
    const ty = -p.ny * Math.cos(drift) - p.nx * Math.sin(drift);
    ctx.strokeStyle = 'rgba(42, 32, 22, 0.32)';
    ctx.lineWidth = 1 + rand() * 0.9;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + tx * len * 0.5 + (rand() - 0.5) * 4, p.y + ty * len * 0.5 + (rand() - 0.5) * 4);
    ctx.lineTo(p.x + tx * len, p.y + ty * len);
    ctx.stroke();
  }

  ctx.restore();

  // 6. Crisp sunlit sandstone rim bevel & occasional hardy dry scrub clinging along ledge
  for (let i = 0; i < n; i++) {
    const a = contour[i];
    const b = contour[(i + 1) % n];
    if (a.onRamp && b.onRamp) continue;
    const lightDot = a.nx * CLIFF_KEY_LIGHT_X + a.ny * CLIFF_KEY_LIGHT_Y;
    ctx.strokeStyle =
      lightDot > 0 ? 'rgba(255, 232, 184, 0.52)' : 'rgba(196, 162, 118, 0.28)';
    ctx.lineWidth = lightDot > 0 ? 2.4 : 1.5;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    if (!a.onRamp && rand() > 0.84) {
      drawScrubTuft(ctx, a.x - a.nx * 7, a.y - a.ny * 7, 0.48 + rand() * 0.38, i * 19 + 5, false);
    }
  }

  ctx.restore();
}

/**
 * Draws a natural sloped earth ramp descending from the exact plateau cliff rim down to
 * the low ground, with soft feathered ends and low-profile, dialed-back earthen/rock side
 * shoulders that barely anchor past the cliff lip rather than jutting across the flat top.
 * `angle` points downhill (from elevation 1 toward elevation 0).
 */
function findRampRimAlong(
  r: GameState['ramps'][number],
  elevations: GameState['elevations']
): number {
  if (!elevations || elevations.length === 0) return 0;
  const halfL = r.length * 0.5;
  const cos = Math.cos(r.angle);
  const sin = Math.sin(r.angle);
  let bestAlong = 0;
  let bestAbsSd = Infinity;
  let prevSd: number | null = null;
  let prevAlong = -halfL;
  const steps = 60;
  for (let i = 0; i <= steps; i++) {
    const along = -halfL + (i / steps) * r.length;
    const px = r.x + cos * along;
    const py = r.y + sin * along;
    let minSd = Infinity;
    for (let p = 0; p < elevations.length; p++) {
      const sd = sdRoundedRect(px, py, elevations[p]);
      if (sd < minSd) minSd = sd;
    }
    if (prevSd !== null && prevSd <= 0 && minSd > 0) {
      const t = -prevSd / (minSd - prevSd);
      return prevAlong + t * (along - prevAlong);
    }
    const abs = Math.abs(minSd);
    if (abs < bestAbsSd) {
      bestAbsSd = abs;
      bestAlong = along;
    }
    prevSd = minSd;
    prevAlong = along;
  }
  return bestAlong;
}

function drawNaturalRamp(
  ctx: CanvasRenderingContext2D,
  r: GameState['ramps'][number],
  elevations: GameState['elevations'],
  grainPattern: CanvasPattern | null
): void {
  const rand = seededRandom(Math.floor(r.x * 5 + r.y * 11) + 409);
  const halfL = r.length * 0.5;
  const halfW = r.width * 0.5;

  // Locate exact high-ground cliff lip along this ramp's centerline (0 = centered)
  const rimAlong = findRampRimAlong(r, elevations);
  // Start subtle cheek slightly past the cliff rim just to tuck cleanly into the rock edge
  const cheekStart = Math.max(-halfL, rimAlong - 10);
  const cheekEnd = Math.max(cheekStart + 58, halfL + 4);
  const slopeSpan = Math.max(68, cheekEnd - cheekStart);

  // 1. Render entire ramp dirt bed onto an offscreen canvas with smooth alpha feathering
  // on both ends so it blends effortlessly from high-ground dust down to low-ground soil.
  const padX = 56;
  const padY = 44;
  const offW = Math.ceil(r.length + padX * 2);
  const offH = Math.ceil(r.width + padY * 2);
  const off = document.createElement('canvas');
  off.width = offW;
  off.height = offH;
  const octx = off.getContext('2d');
  if (octx) {
    octx.translate(offW * 0.5, offH * 0.5);

    // Rich sloped earth base aligned so warm crest begins right at rimAlong
    const baseGrad = octx.createLinearGradient(rimAlong - 30, 0, cheekEnd + 24, 0);
    baseGrad.addColorStop(0, '#967c58');
    baseGrad.addColorStop(0.22, '#8b7251');
    baseGrad.addColorStop(0.62, '#715b40');
    baseGrad.addColorStop(1, '#68543c');
    octx.fillStyle = baseGrad;
    octx.fillRect(-offW * 0.5, -offH * 0.5, offW, offH);

    // Subtle organic mottled dust & dirt variations unique to this pass
    for (let i = 0; i < 20; i++) {
      const mx = rimAlong - 18 + rand() * (slopeSpan + 44);
      const my = (rand() * 2 - 1) * (halfW + 8);
      const mr = 22 + rand() * 34;
      const mg = octx.createRadialGradient(mx, my, 4, mx, my, mr);
      if (rand() > 0.48) {
        mg.addColorStop(0, 'rgba(218, 188, 140, 0.20)');
        mg.addColorStop(1, 'rgba(218, 188, 140, 0)');
      } else {
        mg.addColorStop(0, 'rgba(42, 32, 22, 0.20)');
        mg.addColorStop(1, 'rgba(42, 32, 22, 0)');
      }
      octx.fillStyle = mg;
      octx.beginPath();
      octx.ellipse(mx, my, mr * 1.2, mr * 0.85, rand() * Math.PI, 0, Math.PI * 2);
      octx.fill();
    }

    // Subtle downward slope shadow gradient giving clean 3D incline depth starting at the rim
    const slopeShade = octx.createLinearGradient(rimAlong - 20, 0, cheekEnd + 18, 0);
    slopeShade.addColorStop(0, 'rgba(244, 216, 166, 0.16)');
    slopeShade.addColorStop(0.24, 'rgba(182, 148, 104, 0.04)');
    slopeShade.addColorStop(0.68, 'rgba(18, 16, 18, 0.22)');
    slopeShade.addColorStop(1, 'rgba(18, 16, 18, 0.03)');
    octx.fillStyle = slopeShade;
    octx.fillRect(-offW * 0.5, -offH * 0.5, offW, offH);

    // Dialed-back ambient shadow tucked gently under the low sloped shoulders (downhill of rim only)
    for (const side of [-1, 1] as const) {
      const wallAo = octx.createLinearGradient(0, side * (halfW + 4), 0, side * (halfW - 26));
      wallAo.addColorStop(0, 'rgba(20, 16, 15, 0.26)');
      wallAo.addColorStop(0.55, 'rgba(24, 19, 16, 0.10)');
      wallAo.addColorStop(1, 'rgba(24, 19, 16, 0)');
      octx.fillStyle = wallAo;
      octx.fillRect(
        cheekStart - 6,
        side === -1 ? -offH * 0.5 : halfW - 26,
        slopeSpan + 16,
        offH * 0.5
      );
    }

    // Fine sand micro-grain across slope surface
    if (grainPattern) {
      octx.globalAlpha = 0.56;
      octx.fillStyle = grainPattern;
      octx.fillRect(-offW * 0.5, -offH * 0.5, offW, offH);
      octx.globalAlpha = 1;
    }

    // Scattered natural gravel & wind-eroded pebbles concentrating lightly along sloped edges
    for (let i = 0; i < 88; i++) {
      const px = rimAlong - 20 + rand() * (slopeSpan + 40);
      const bias = Math.pow(rand(), 0.72) * (rand() > 0.5 ? 1 : -1);
      const py = bias * (halfW + 4);
      const rad = 0.9 + rand() * 2.5;
      octx.fillStyle =
        rand() > 0.45 ? 'rgba(54, 42, 30, 0.28)' : 'rgba(218, 192, 148, 0.22)';
      octx.beginPath();
      octx.ellipse(px, py, rad * 1.25, rad * 0.78, rand() * Math.PI, 0, Math.PI * 2);
      octx.fill();
    }

    // Subtle worn sandstone incline ripples strictly across the actual downhill grade
    for (let i = 0; i <= 4; i++) {
      const t = (i + 0.5) / 5;
      const gx = rimAlong + t * slopeSpan * 0.88 + (rand() - 0.5) * 6;
      const span = halfW * (0.34 + rand() * 0.30);
      const yOff = (rand() - 0.5) * 20;
      const rippleAlpha = Math.sin(t * Math.PI);
      octx.lineCap = 'round';
      octx.strokeStyle = `rgba(244, 214, 164, ${(0.08 * rippleAlpha).toFixed(3)})`;
      octx.lineWidth = 2.4 + rand() * 1.4;
      octx.beginPath();
      octx.moveTo(gx - 2, yOff - span);
      octx.quadraticCurveTo(gx + 6, yOff, gx - 2, yOff + span);
      octx.stroke();

      octx.strokeStyle = `rgba(28, 22, 16, ${(0.12 * rippleAlpha).toFixed(3)})`;
      octx.lineWidth = 2.0;
      octx.beginPath();
      octx.moveTo(gx + 2, yOff - span * 0.9);
      octx.quadraticCurveTo(gx + 10, yOff, gx + 2, yOff + span * 0.9);
      octx.stroke();
    }

    // Soft convoy tread tracks worn smoothly from plateau edge down to valley floor
    const trackShift = (rand() - 0.5) * 8;
    const trStart = Math.max(-halfL - 18, rimAlong - 52);
    const trEnd = cheekEnd + 22;
    for (const ty of [-halfW * 0.28, halfW * 0.28]) {
      const rutGrad = octx.createLinearGradient(trStart, 0, trEnd, 0);
      rutGrad.addColorStop(0, 'rgba(40, 30, 20, 0)');
      rutGrad.addColorStop(0.24, 'rgba(40, 30, 20, 0.19)');
      rutGrad.addColorStop(0.55, 'rgba(40, 30, 20, 0.22)');
      rutGrad.addColorStop(0.82, 'rgba(40, 30, 20, 0.16)');
      rutGrad.addColorStop(1, 'rgba(40, 30, 20, 0)');
      octx.strokeStyle = rutGrad;
      octx.lineWidth = 9.5;
      octx.lineCap = 'round';
      octx.beginPath();
      octx.moveTo(trStart, ty + trackShift);
      octx.bezierCurveTo(
        rimAlong - 8,
        ty - 6,
        rimAlong + slopeSpan * 0.55,
        ty + 6,
        trEnd,
        ty - trackShift * 0.6
      );
      octx.stroke();

      // Faint sunlit inner track crest
      const crestGrad = octx.createLinearGradient(trStart, 0, trEnd, 0);
      crestGrad.addColorStop(0, 'rgba(224, 194, 146, 0)');
      crestGrad.addColorStop(0.5, 'rgba(224, 194, 146, 0.11)');
      crestGrad.addColorStop(1, 'rgba(224, 194, 146, 0)');
      octx.strokeStyle = crestGrad;
      octx.lineWidth = 2.6;
      octx.stroke();
    }

    // Smooth destination-in feather mask along BOTH travel direction (X) and flanks (Y)
    octx.globalCompositeOperation = 'destination-in';
    const maskStart = Math.max(-offW * 0.5, rimAlong - 56);
    const maskEnd = Math.min(offW * 0.5, cheekEnd + 36);
    const maskX = octx.createLinearGradient(maskStart, 0, maskEnd, 0);
    maskX.addColorStop(0, 'rgba(0,0,0,0)');
    maskX.addColorStop(0.24, 'rgba(0,0,0,1)');
    maskX.addColorStop(0.76, 'rgba(0,0,0,1)');
    maskX.addColorStop(1, 'rgba(0,0,0,0)');
    octx.fillStyle = maskX;
    octx.fillRect(-offW * 0.5, -offH * 0.5, offW, offH);

    const maskY = octx.createLinearGradient(0, -halfW - padY * 0.68, 0, halfW + padY * 0.68);
    maskY.addColorStop(0, 'rgba(0,0,0,0)');
    maskY.addColorStop(0.2, 'rgba(0,0,0,1)');
    maskY.addColorStop(0.8, 'rgba(0,0,0,1)');
    maskY.addColorStop(1, 'rgba(0,0,0,0)');
    octx.fillStyle = maskY;
    octx.fillRect(-offW * 0.5, -offH * 0.5, offW, offH);
  }

  ctx.save();
  ctx.translate(r.x, r.y);
  ctx.rotate(r.angle);

  // Stamp seamlessly feathered ramp dirt slope
  ctx.drawImage(off, -offW * 0.5, -offH * 0.5);

  // 2. Dialed-back, natural sloped earthen/sandstone side embankments.
  // Anchored only a tiny bit past the plateau rim (cheekStart = rimAlong - 10)
  // and gently tapering into the low ground — zero towering castle wing walls on high ground!
  for (const side of [-1, 1] as const) {
    const segs = 7;
    const innerPts: Array<{ x: number; y: number; h: number }> = [];
    const ridgePts: Array<{ x: number; y: number; h: number }> = [];
    const outerPts: Array<{ x: number; y: number; h: number }> = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs; // 0 = tucked right at cliff lip, 1 = tapered into low ground
      const x = cheekStart + t * slopeSpan + (i > 0 && i < segs ? (rand() - 0.5) * 6 : 0);
      const waist = Math.sin(t * Math.PI) * 3.5;
      // Smooth rounded pinch at both top rim (t=0) and valley toe (t=1) so ends never look boxy/cut
      const topEase = t < 0.2 ? Math.sin((t / 0.2) * Math.PI * 0.5) : 1;
      const tailFade = Math.pow(1 - t, 1.15);
      const bump = 0.84 + rand() * 0.28;
      const h = 11 * topEase * tailFade * bump;
      const endPinch = Math.max(0.22, Math.sin(t * Math.PI) * 0.78 + (1 - t) * 0.32);
      const flareTop = Math.pow(1 - t, 2.0) * 4.5 * topEase;
      const jag = i === 0 || i === segs ? 0 : (rand() - 0.5) * 5;

      const innerY = side * (halfW - waist + 1.5 + flareTop * 0.3 + jag * 0.45);
      const ridgeY = innerY + side * (1.2 + h * 0.56 * endPinch);
      const outerY = ridgeY + side * (1.8 + h * 0.92 * endPinch + flareTop * 0.38 + (rand() - 0.5) * 2.5);

      innerPts.push({ x, y: innerY, h });
      ridgePts.push({ x, y: ridgeY, h });
      outerPts.push({ x, y: outerY, h });
    }

    const lnx = side * -Math.sin(r.angle);
    const lny = side * Math.cos(r.angle);
    const baseSun = lnx * CLIFF_KEY_LIGHT_X + lny * CLIFF_KEY_LIGHT_Y;

    // Gentle soft ground-contact shadow (no thick dark slab)
    ctx.fillStyle = 'rgba(14, 15, 20, 0.16)';
    ctx.beginPath();
    ctx.moveTo(innerPts[0].x, innerPts[0].y);
    for (let i = 1; i <= segs; i++) {
      ctx.lineTo(innerPts[i].x, innerPts[i].y - side * (1.5 + innerPts[i].h * 0.18));
    }
    for (let i = segs; i >= 0; i--) {
      ctx.lineTo(outerPts[i].x + 3, outerPts[i].y + side * (2.5 + outerPts[i].h * 0.28));
    }
    ctx.closePath();
    ctx.fill();

    // Soft scree dust apron blending the embankment naturally into surrounding soil
    ctx.strokeStyle = 'rgba(72, 56, 38, 0.26)';
    ctx.lineWidth = 10;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= segs; i++) {
      if (i === 0) ctx.moveTo(outerPts[i].x, outerPts[i].y);
      else ctx.lineTo(outerPts[i].x, outerPts[i].y);
    }
    ctx.stroke();

    // Low softened rock-and-earth sloped shoulders with gradual fade toward valley floor
    for (let i = 0; i < segs; i++) {
      const iA = innerPts[i];
      const iB = innerPts[i + 1];
      const rA = ridgePts[i];
      const rB = ridgePts[i + 1];
      const oA = outerPts[i];
      const oB = outerPts[i + 1];
      const segT = (i + 0.5) / segs;
      const segFade = segT < 0.14 ? 0.52 + (segT / 0.14) * 0.48 : Math.max(0.28, 1 - Math.max(0, segT - 0.62) * 1.9);
      const fJitter = (rand() - 0.5) * 0.18;
      const heightShade = ((iA.h + iB.h) * 0.5 / 12) * 0.08 - 0.02;

      // Outer sloped embankment blending gently toward low ground
      ctx.fillStyle = shadeCliffColor(baseSun * 0.8 + fJitter - 0.14, heightShade - 0.04);
      ctx.globalAlpha = 0.82 * segFade;
      ctx.beginPath();
      ctx.moveTo(rA.x, rA.y);
      ctx.lineTo(rB.x, rB.y);
      ctx.lineTo(oB.x, oB.y);
      ctx.lineTo(oA.x, oA.y);
      ctx.closePath();
      ctx.fill();

      // Inner pass-facing sloped bank
      ctx.fillStyle = shadeCliffColor(-baseSun * 0.7 - fJitter * 0.6 + 0.12, heightShade + 0.02);
      ctx.globalAlpha = 0.76 * segFade;
      ctx.beginPath();
      ctx.moveTo(iA.x, iA.y);
      ctx.lineTo(iB.x, iB.y);
      ctx.lineTo(rB.x, rB.y);
      ctx.lineTo(rA.x, rA.y);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;

      // Subtle ridge crest highlight fading toward both ends
      const crestAlpha = Math.sin(segT * Math.PI) * 0.24;
      ctx.strokeStyle =
        baseSun > -0.15
          ? `rgba(242, 218, 174, ${crestAlpha.toFixed(3)})`
          : `rgba(34, 26, 22, ${crestAlpha.toFixed(3)})`;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(rA.x, rA.y);
      ctx.lineTo(rB.x, rB.y);
      ctx.stroke();
    }

    // Soft soil blend patch right over the rim tie-in so the shoulder melts into the plateau edge
    const tieGrad = ctx.createRadialGradient(
      ridgePts[0].x + 2,
      ridgePts[0].y,
      2,
      ridgePts[0].x + 2,
      ridgePts[0].y,
      18
    );
    tieGrad.addColorStop(0, 'rgba(138, 114, 80, 0.42)');
    tieGrad.addColorStop(1, 'rgba(138, 114, 80, 0)');
    ctx.fillStyle = tieGrad;
    ctx.beginPath();
    ctx.arc(ridgePts[0].x + 2, ridgePts[0].y, 18, 0, Math.PI * 2);
    ctx.fill();

    // Small scattered scree pebbles & subtle scrub tufts grounding the toe
    for (let i = 0; i < segs; i++) {
      if (rand() > 0.48) {
        const size = 2.4 + (ridgePts[i].h / 12) * 3.6 + rand() * 2.0;
        drawAngularRockShard(
          ctx,
          (outerPts[i].x + ridgePts[i].x) * 0.5 + (rand() - 0.5) * 6,
          (outerPts[i].y + ridgePts[i].y) * 0.5 + side * (rand() - 0.4) * 5,
          size,
          rand() * Math.PI * 2,
          rand,
          0.74
        );
      }
      if (i > 0 && i < segs && rand() > 0.68) {
        drawScrubTuft(
          ctx,
          outerPts[i].x + (rand() - 0.5) * 6,
          outerPts[i].y + side * (4 + rand() * 5),
          0.36 + rand() * 0.24,
          i * 31 + (side === 1 ? 11 : 7),
          false
        );
      }
    }
  }

  ctx.restore();
}

/**
 * Renders an impassable cliff wall barrier (NO walkable top) as a true faceted,
 * fractured badlands rock ridge with sharp asymmetric peaks, NW sunlit planes,
 * deep SE shadow cliffs, and scattered angular scree shards.
 */
function drawCliffWall(
  ctx: CanvasRenderingContext2D,
  w: GameState['cliffWalls'][number]
): void {
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const len = Math.hypot(dx, dy);
  if (len < 2) return;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const halfT = w.thickness * 0.56;
  const rand = seededRandom((w.seed ?? 101) * 97 + Math.floor(w.x1 + w.y1));

  // Build wider, chunky flat-topped rocky table ridge (leftRim + rightRim) so impassable
  // cliffs read as solid plateau ridges rather than razor-thin pointy tents.
  const steps = Math.max(4, Math.ceil(len / 28));
  const leftRim: Array<{ x: number; y: number }> = [];
  const rightRim: Array<{ x: number; y: number }> = [];
  const leftBase: Array<{ x: number; y: number }> = [];
  const rightBase: Array<{ x: number; y: number }> = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const endTaper = i === 0 || i === steps ? 0.62 : 1;
    const sx = w.x1 + dx * t;
    const sy = w.y1 + dy * t;
    const centerShift = (rand() - 0.5) * halfT * 0.24 * endTaper;
    const topHalfW = halfT * (0.48 + rand() * 0.14) * endTaper;
    // Slight NW perspective lift so the top table reads cleanly elevated above SE shadow
    leftRim.push({
      x: sx + nx * (centerShift + topHalfW) - 5,
      y: sy + ny * (centerShift + topHalfW) - 9,
    });
    rightRim.push({
      x: sx + nx * (centerShift - topHalfW) - 5,
      y: sy + ny * (centerShift - topHalfW) - 9,
    });

    const lWidth = halfT * (1.02 + rand() * 0.28) * (i === 0 || i === steps ? 0.88 : 1);
    const rWidth = halfT * (1.02 + rand() * 0.28) * (i === 0 || i === steps ? 0.88 : 1);
    leftBase.push({ x: sx + nx * lWidth, y: sy + ny * lWidth });
    rightBase.push({ x: sx - nx * rWidth, y: sy - ny * rWidth });
  }

  const capStartBase = { x: w.x1 - ux * halfT * 0.92, y: w.y1 - uy * halfT * 0.92 };
  const capEndBase = { x: w.x2 + ux * halfT * 0.92, y: w.y2 + uy * halfT * 0.92 };
  const capStartRim = {
    x: (leftRim[0].x + rightRim[0].x) * 0.5 - ux * halfT * 0.28,
    y: (leftRim[0].y + rightRim[0].y) * 0.5 - uy * halfT * 0.28,
  };
  const capEndRim = {
    x: (leftRim[steps].x + rightRim[steps].x) * 0.5 + ux * halfT * 0.28,
    y: (leftRim[steps].y + rightRim[steps].y) * 0.5 + uy * halfT * 0.28,
  };
  const poly = [capStartBase, ...leftBase, capEndBase, ...rightBase.slice().reverse()];
  const topPoly = [capStartRim, ...leftRim, capEndRim, ...rightRim.slice().reverse()];

  ctx.save();

  // 1. Wide cool directional SE ground cast shadow
  for (const [ox, oy, alpha] of [
    [24, 30, 0.2],
    [15, 20, 0.3],
    [8, 12, 0.38],
  ] as const) {
    ctx.fillStyle = `rgba(11, 15, 24, ${alpha})`;
    ctx.beginPath();
    for (let i = 0; i < poly.length; i++) {
      if (i === 0) ctx.moveTo(poly[i].x + ox, poly[i].y + oy);
      else ctx.lineTo(poly[i].x + ox, poly[i].y + oy);
    }
    ctx.closePath();
    ctx.fill();
  }

  // 2. Feathered talus dust halo
  ctx.beginPath();
  for (let i = 0; i < poly.length; i++) {
    if (i === 0) ctx.moveTo(poly[i].x + 2, poly[i].y + 4);
    else ctx.lineTo(poly[i].x + 2, poly[i].y + 4);
  }
  ctx.closePath();
  ctx.lineWidth = 20;
  ctx.strokeStyle = 'rgba(56, 44, 32, 0.36)';
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 3. Stratified faceted rock cliff wall flanks connecting outer base -> wide plateau rim
  const drawQuadBand = (
    a0: { x: number; y: number },
    b0: { x: number; y: number },
    b1: { x: number; y: number },
    a1: { x: number; y: number },
    fnx: number,
    fny: number,
    heightBoost = 0
  ) => {
    const dot = fnx * CLIFF_KEY_LIGHT_X + fny * CLIFF_KEY_LIGHT_Y;
    ctx.fillStyle = shadeCliffColor(dot, heightBoost);
    ctx.beginPath();
    ctx.moveTo(a0.x, a0.y);
    ctx.lineTo(b0.x, b0.y);
    ctx.lineTo(b1.x, b1.y);
    ctx.lineTo(a1.x, a1.y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = dot > 0 ? 'rgba(255, 232, 184, 0.14)' : 'rgba(18, 14, 15, 0.34)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    return dot;
  };

  for (let i = 0; i < steps; i++) {
    const lrA = leftRim[i];
    const lrB = leftRim[i + 1];
    const rrA = rightRim[i];
    const rrB = rightRim[i + 1];
    const lA = leftBase[i];
    const lB = leftBase[i + 1];
    const rA = rightBase[i];
    const rB = rightBase[i + 1];
    const jA = (rand() - 0.5) * 0.15;
    const jB = (rand() - 0.5) * 0.15;

    // 2 geological rock strata bands per side
    const lMidA = { x: (lA.x + lrA.x) * 0.5, y: (lA.y + lrA.y) * 0.5 };
    const lMidB = { x: (lB.x + lrB.x) * 0.5, y: (lB.y + lrB.y) * 0.5 };
    const rMidA = { x: (rA.x + rrA.x) * 0.5, y: (rA.y + rrA.y) * 0.5 };
    const rMidB = { x: (rB.x + rrB.x) * 0.5, y: (rB.y + rrB.y) * 0.5 };

    const lDot = drawQuadBand(lA, lB, lMidB, lMidA, nx + jA, ny + jA, -0.14);
    drawQuadBand(lMidA, lMidB, lrB, lrA, nx + jB, ny + jB, 0.08);
    const rDot = drawQuadBand(rA, rB, rMidB, rMidA, -nx + jA, -ny + jA, -0.18);
    drawQuadBand(rMidA, rMidB, rrB, rrA, -nx + jB, -ny + jB, 0.02);

    // Bedding seam line wrapping along flanks
    ctx.strokeStyle = 'rgba(22, 17, 15, 0.36)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(lMidA.x, lMidA.y);
    ctx.lineTo(lMidB.x, lMidB.y);
    ctx.moveTo(rMidA.x, rMidA.y);
    ctx.lineTo(rMidB.x, rMidB.y);
    ctx.stroke();

    // Occasional protruding rock/stone outcrops embedded along cliff flanks
    if (rand() > 0.54) {
      drawRockWallTexturePatch(
        ctx,
        (lMidA.x + lMidB.x) * 0.5 + (rand() - 0.5) * 6,
        (lMidA.y + lMidB.y) * 0.5 + (rand() - 0.5) * 4,
        dx,
        dy,
        0.65 + rand() * 0.5,
        lDot,
        rand
      );
    }
    if (rand() > 0.54) {
      drawRockWallTexturePatch(
        ctx,
        (rMidA.x + rMidB.x) * 0.5 + (rand() - 0.5) * 6,
        (rMidA.y + rMidB.y) * 0.5 + (rand() - 0.5) * 4,
        dx,
        dy,
        0.65 + rand() * 0.5,
        rDot,
        rand
      );
    }
  }

  // Chunky faceted end-cap rock prows connecting base ends to wider rim ends
  drawQuadBand(capStartBase, leftBase[0], leftRim[0], capStartRim, -ux * 0.78 + nx * 0.42, -uy * 0.78 + ny * 0.42, 0.02);
  drawQuadBand(capStartBase, rightBase[0], rightRim[0], capStartRim, -ux * 0.78 - nx * 0.42, -uy * 0.78 - ny * 0.42, -0.08);
  drawQuadBand(capEndBase, leftBase[steps], leftRim[steps], capEndRim, ux * 0.78 + nx * 0.42, uy * 0.78 + ny * 0.42, 0.0);
  drawQuadBand(capEndBase, rightBase[steps], rightRim[steps], capEndRim, ux * 0.78 - nx * 0.42, uy * 0.78 - ny * 0.42, -0.1);

  // 4. Broad weathered flat-ish rocky ridge cap (clearly impassable stone, NOT a sharp needle!)
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < topPoly.length; i++) {
    if (i === 0) ctx.moveTo(topPoly[i].x, topPoly[i].y);
    else ctx.lineTo(topPoly[i].x, topPoly[i].y);
  }
  ctx.closePath();
  const topGrad = ctx.createLinearGradient(
    capStartRim.x + nx * halfT * 0.5,
    capStartRim.y + ny * halfT * 0.5,
    capEndRim.x - nx * halfT * 0.5,
    capEndRim.y - ny * halfT * 0.5
  );
  topGrad.addColorStop(0, '#7e6e5b');
  topGrad.addColorStop(0.5, '#6c5f50');
  topGrad.addColorStop(1, '#584e42');
  ctx.fillStyle = topGrad;
  ctx.fill();
  ctx.clip();

  // Layered fractured granite/sandstone plates, dust mottling & organic cross-fissures across top
  for (let i = 0; i < steps; i++) {
    const lx = leftRim[i].x;
    const ly = leftRim[i].y;
    const rx = rightRim[i].x;
    const ry = rightRim[i].y;
    const cx = (lx + rx) * 0.5;
    const cy = (ly + ry) * 0.5;

    // Broad warm/cool rock tone blotches breaking up the flat ribbon
    const shadeAlpha = 0.16 + rand() * 0.14;
    ctx.fillStyle = rand() > 0.45
      ? `rgba(148, 126, 98, ${shadeAlpha})`
      : `rgba(48, 42, 36, ${shadeAlpha})`;
    ctx.beginPath();
    ctx.ellipse(
      cx + nx * (rand() - 0.5) * halfT * 0.55 + ux * (rand() - 0.5) * 12,
      cy + ny * (rand() - 0.5) * halfT * 0.55 + uy * (rand() - 0.5) * 12,
      10 + rand() * 14,
      6 + rand() * 9,
      Math.atan2(dy, dx) + (rand() - 0.5) * 0.8,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Irregular rim-to-rim hairline strata crack (no repeating V-chevrons!)
    if (rand() > 0.36) {
      const sT = 0.08 + rand() * 0.24;
      const eT = 0.65 + rand() * 0.3;
      const ax = lx + (rx - lx) * sT;
      const ay = ly + (ry - ly) * sT;
      const bx = lx + (rx - lx) * eT + ux * (rand() - 0.5) * 16;
      const by = ly + (ry - ly) * eT + uy * (rand() - 0.5) * 16;
      const mx = (ax + bx) * 0.5 + ux * (rand() - 0.5) * 9;
      const my = (ay + by) * 0.5 + uy * (rand() - 0.5) * 9;
      ctx.strokeStyle = 'rgba(26, 20, 16, 0.42)';
      ctx.lineWidth = 0.85 + rand() * 0.65;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(mx, my);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }

    // Scattered mineral grit & tiny sharp rock chips on plateau cap
    for (let g = 0; g < 3; g++) {
      const gx = cx + nx * (rand() - 0.5) * halfT * 0.85 + ux * (rand() - 0.5) * 20;
      const gy = cy + ny * (rand() - 0.5) * halfT * 0.85 + uy * (rand() - 0.5) * 20;
      ctx.fillStyle = rand() > 0.45 ? 'rgba(210, 188, 152, 0.28)' : 'rgba(32, 26, 22, 0.36)';
      ctx.fillRect(gx, gy, 1.8 + rand() * 2.4, 1.2 + rand() * 1.8);
    }

    // Occasional flat angular granite/sandstone cap outcrop seated naturally on the ridge
    if (rand() > 0.58) {
      drawRockWallTexturePatch(
        ctx,
        cx + nx * (rand() - 0.5) * halfT * 0.32,
        cy + ny * (rand() - 0.5) * halfT * 0.32,
        dx,
        dy,
        0.58 + rand() * 0.46,
        0.35 + rand() * 0.38,
        rand
      );
    }
  }
  ctx.restore();

  // Sunlit NW rim bevel & dark SE rim lip framing the chunky top cleanly
  ctx.strokeStyle = 'rgba(248, 226, 182, 0.46)';
  ctx.lineWidth = 1.9;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < leftRim.length; i++) {
    if (i === 0) ctx.moveTo(leftRim[i].x, leftRim[i].y);
    else ctx.lineTo(leftRim[i].x, leftRim[i].y);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(28, 22, 18, 0.5)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i < rightRim.length; i++) {
    if (i === 0) ctx.moveTo(rightRim[i].x, rightRim[i].y);
    else ctx.lineTo(rightRim[i].x, rightRim[i].y);
  }
  ctx.stroke();

  // 5. Scattered angular scree shards around the base perimeter
  for (let i = 0; i < steps; i++) {
    if (rand() > 0.4) {
      drawAngularRockShard(
        ctx,
        leftBase[i].x + nx * (5 + rand() * 13),
        leftBase[i].y + ny * (5 + rand() * 13),
        3.5 + rand() * 6.5,
        rand() * Math.PI * 2,
        rand,
        0.92
      );
    }
    if (rand() > 0.4) {
      drawAngularRockShard(
        ctx,
        rightBase[i].x - nx * (5 + rand() * 13),
        rightBase[i].y - ny * (5 + rand() * 13),
        3.5 + rand() * 6.5,
        rand() * Math.PI * 2,
        rand,
        0.92
      );
    }
  }

  ctx.restore();
}

export function buildStaticTerrain(
  terrainCanvas: HTMLCanvasElement,
  state: GameState
): RiverCache {
  const ctx = terrainCanvas.getContext('2d');
  const { samples, totalLength } = buildRiverSamples(state);
  const asphaltCanvas = buildGrainCanvas(128, 8821, false);
  const asphaltPattern = ctx ? ctx.createPattern(asphaltCanvas, 'repeat') : null;
  const cachedBridges = state.bridges.map((br) => bakeBridgeSprite(br, asphaltPattern));

  // Optical water textures for organic warped caustics & flowing current shimmer
  const causticCanvas = buildCausticCanvas(192);
  const waveCanvas = buildWaveShimmerCanvas(192);
  const causticPattern = ctx ? ctx.createPattern(causticCanvas, 'repeat') : null;
  const wavePattern = ctx ? ctx.createPattern(waveCanvas, 'repeat') : null;

  let minX = WORLD_WIDTH;
  let maxX = 0;
  let minY = WORLD_HEIGHT;
  let maxY = 0;
  for (const sm of samples) {
    minX = Math.min(minX, sm.x - sm.leftBank - 40);
    maxX = Math.max(maxX, sm.x + sm.rightBank + 40);
    minY = Math.min(minY, sm.y - 40);
    maxY = Math.max(maxY, sm.y + 40);
  }
  const riverBounds = {
    minX: Math.max(0, minX),
    maxX: Math.min(WORLD_WIDTH, maxX),
    minY: Math.max(0, minY),
    maxY: Math.min(WORLD_HEIGHT, maxY),
  };

  const cache: RiverCache = {
    samples,
    totalLength,
    bridges: cachedBridges,
    causticCanvas,
    waveCanvas,
    causticPattern,
    wavePattern,
    riverBounds,
  };
  if (!ctx) return cache;

  // 1. Multi-octave heightmap + moisture + slope-shaded biome splat (upscaled bilinearly!)
  const splat = buildTerrainSplatCanvas(state);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(splat, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  ctx.restore();

  const mapDef = getMapById(state.mapId);
  const rand = seededRandom(4207);

  // 2. Wind-sculpted diagonal dune slip-face ripples across arid open steppe
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 165; i++) {
    const dx = rand() * WORLD_WIDTH;
    const dy = rand() * WORLD_HEIGHT;
    if (distToRiverPoly(state, dx, dy) < 180) continue;
    if (mapDef.cornerStarts.some((c) => Math.hypot(dx - c.x, dy - c.y) < 380)) continue;
    const len = 95 + rand() * 170;
    const wave = (rand() - 0.5) * 34;
    ctx.strokeStyle = 'rgba(248, 224, 178, 0.085)';
    ctx.lineWidth = 4.5 + rand() * 4.5;
    ctx.beginPath();
    ctx.moveTo(dx, dy);
    ctx.quadraticCurveTo(dx + len * 0.5, dy + wave - 9, dx + len, dy + len * 0.17);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(34, 26, 20, 0.095)';
    ctx.lineWidth = 5.5 + rand() * 5;
    ctx.beginPath();
    ctx.moveTo(dx + 3.5, dy + 6);
    ctx.quadraticCurveTo(dx + len * 0.5 + 3.5, dy + wave - 3, dx + len + 3.5, dy + len * 0.17 + 6);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Polygonal cracked dry alkali mudflats scattered in open flats
  for (let i = 0; i < 24; i++) {
    const px = 220 + rand() * (WORLD_WIDTH - 440);
    const py = 220 + rand() * (WORLD_HEIGHT - 440);
    if (distToRiverPoly(state, px, py) < 260) continue;
    if (distToNearestRoad(px, py, mapDef.roads) < 120) continue;
    if (mapDef.baseSites.some((s) => Math.hypot(px - s.x, py - s.y) < 420)) continue;
    drawCrackedAlkaliPan(ctx, px, py, 58 + rand() * 58, 8200 + i * 37);
  }

  // 4. Seamless procedural sand/soil micro-grain across entire terrain
  const grainCanvas = buildGrainCanvas(192, 5150, true);
  const grainPattern = ctx.createPattern(grainCanvas, 'repeat');
  if (grainPattern) {
    ctx.save();
    ctx.fillStyle = grainPattern;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    ctx.restore();
  }

  // 5. Unified merged military highway network (seamless intersections + organic dirt/grass weathering)
  drawMergedRoadNetwork(ctx, mapDef.roads, state, asphaltPattern);

  // 6. High-ground plateaus (matching mesa strata & elevation height)
  for (const pl of state.elevations) {
    drawElevationPlateau(ctx, pl, state.ramps, grainPattern);
  }

  // 6.5 Wide natural ramps carving cleanly from high ground down to low ground
  for (const rm of state.ramps) {
    drawNaturalRamp(ctx, rm, state.elevations, grainPattern);
  }

  // 6.8 Impassable rocky cliff walls (no walkable top)
  for (const cw of state.cliffWalls) {
    drawCliffWall(ctx, cw);
  }

  // 8. Natural mossy humus / leaf-litter floor patches baked under wooded groves & sentinel trees
  const litterRand = seededRandom(5519);
  for (const t of state.trees) {
    const lr = t.radius * 1.52;
    const g = ctx.createRadialGradient(t.x, t.y, lr * 0.12, t.x, t.y, lr);
    if (t.variant === 1) {
      // Mountain pine needle duff (rich warm cedar-olive humus)
      g.addColorStop(0, 'rgba(42, 48, 28, 0.56)');
      g.addColorStop(0.55, 'rgba(52, 58, 32, 0.32)');
      g.addColorStop(1, 'rgba(52, 58, 32, 0)');
    } else if (t.variant === 3) {
      // River cypress damp mossy earth
      g.addColorStop(0, 'rgba(34, 52, 32, 0.58)');
      g.addColorStop(0.55, 'rgba(44, 64, 38, 0.34)');
      g.addColorStop(1, 'rgba(44, 64, 38, 0)');
    } else {
      // Oak loam & fallen golden leaf litter
      g.addColorStop(0, 'rgba(48, 52, 28, 0.52)');
      g.addColorStop(0.55, 'rgba(66, 62, 34, 0.28)');
      g.addColorStop(1, 'rgba(66, 62, 34, 0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(t.x, t.y, lr, 0, Math.PI * 2);
    ctx.fill();

    // Fine scattered fallen leaf/needle specks around trunk
    for (let k = 0; k < 10; k++) {
      const a = litterRand() * Math.PI * 2;
      const d = (0.25 + litterRand() * 0.72) * t.radius;
      ctx.fillStyle = litterRand() > 0.5 ? 'rgba(92, 82, 42, 0.38)' : 'rgba(38, 48, 24, 0.42)';
      ctx.beginPath();
      ctx.ellipse(
        t.x + Math.cos(a) * d,
        t.y + Math.sin(a) * d,
        2 + litterRand() * 2.5,
        1.2 + litterRand() * 1.4,
        litterRand() * Math.PI,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }

  // 9. Sculpted Canyon River Valley + Translucent Submerged Riverbed + Optical Depth Absorption
  if (samples.length > 1) {
    ctx.save();

    // Soft olive-emerald riparian oasis bands hugging canyon rim
    traceBankRibbon(ctx, samples, 152, 152);
    ctx.fillStyle = 'rgba(72, 92, 48, 0.14)';
    ctx.fill();

    traceBankRibbon(ctx, samples, 102, 102);
    ctx.fillStyle = 'rgba(62, 84, 46, 0.22)';
    ctx.fill();

    traceBankRibbon(ctx, samples, 66, 66);
    ctx.fillStyle = 'rgba(54, 72, 42, 0.30)';
    ctx.fill();

    // Eroded sandy sandstone upper canyon bank
    traceBankRibbon(ctx, samples, 42, 42);
    ctx.fillStyle = '#5e4e3a';
    ctx.fill();

    // Cast shadow from western upper canyon rim onto damp shore
    traceBankRibbon(ctx, samples, 32, 32, 8, 9);
    ctx.fillStyle = 'rgba(14, 18, 22, 0.36)';
    ctx.fill();

    // Damp river shingle / rounded gravel beach
    traceBankRibbon(ctx, samples, 22, 22);
    ctx.fillStyle = '#535147';
    ctx.fill();

    // Wet dark slate waterline pebbles
    traceBankRibbon(ctx, samples, 9, 9);
    ctx.fillStyle = '#313d3d';
    ctx.fill();

    // Clip to water surface for ultra-realistic submerged riverbed baking
    ctx.save();
    traceBankRibbon(ctx, samples, 0, 0);
    ctx.clip();

    // Translucent warm sandy-amber shallow bed (shows bright sand underneath shallow rim!)
    ctx.fillStyle = '#4e6f68';
    ctx.fillRect(riverBounds.minX, riverBounds.minY, riverBounds.maxX - riverBounds.minX, riverBounds.maxY - riverBounds.minY);

    // Baked submerged sandbars & golden pebble shoals along shallow banks
    const bedRand = seededRandom(7123);
    for (let i = 2; i < samples.length - 2; i += 2) {
      const sm = samples[i];
      let nearBridge = false;
      for (const br of state.bridges) {
        if (Math.abs(sm.y - br.y) < 120) nearBridge = true;
      }
      if (!nearBridge && bedRand() > 0.32) {
        const side = bedRand() > 0.5 ? 1 : -1;
        const sx = sm.x + sm.nx * side * (sm.halfW - 18 - bedRand() * 14);
        const sy = sm.y + sm.ny * side * (sm.halfW - 18 - bedRand() * 14);
        const rx = 28 + bedRand() * 38;
        const ry = 10 + bedRand() * 15;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(sm.angle);
        ctx.fillStyle = 'rgba(138, 134, 102, 0.36)';
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Scattered submerged cobbles & riverbed boulders (subtle depth parallax feel)
    for (let i = 0; i < 420; i++) {
      const idx = Math.floor(bedRand() * samples.length);
      const sm = samples[idx];
      const lat = (bedRand() * 2 - 1) * (sm.halfW * 0.92);
      const px = sm.x + sm.nx * lat;
      const py = sm.y + sm.ny * lat;
      const rx = 2.5 + bedRand() * 7.5;
      const ry = rx * (0.55 + bedRand() * 0.35);
      const edgeFrac = Math.abs(lat) / sm.halfW;
      ctx.fillStyle =
        bedRand() > 0.45
          ? `rgba(26, 46, 48, ${(0.22 + (1 - edgeFrac) * 0.25).toFixed(2)})`
          : `rgba(118, 138, 122, ${(0.18 + edgeFrac * 0.26).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, bedRand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    // Smooth Beer-Lambert optical water depth absorption gradients (crystal shallows -> rich emerald -> deep slate navy!)
    const depthLayers: ReadonlyArray<[number, string]> = [
      [0, 'rgba(34, 118, 122, 0.36)'],
      [-6, 'rgba(22, 102, 114, 0.38)'],
      [-14, 'rgba(16, 86, 108, 0.42)'],
      [-23, 'rgba(12, 70, 94, 0.46)'],
      [-34, 'rgba(9, 54, 78, 0.48)'],
      [-47, 'rgba(7, 40, 62, 0.50)'],
      [-60, 'rgba(5, 29, 48, 0.48)'],
    ];
    for (const [inset, color] of depthLayers) {
      traceBankRibbon(ctx, samples, inset, inset);
      ctx.fillStyle = color;
      ctx.fill();
    }

    // Subtle dark overhanging canyon bank AO along sunlit-blocked west shoreline
    ctx.strokeStyle = 'rgba(6, 16, 22, 0.46)';
    ctx.lineWidth = 13;
    ctx.beginPath();
    for (let i = 0; i < samples.length; i++) {
      const sm = samples[i];
      const px = sm.x - sm.nx * (sm.leftBank - 1);
      const py = sm.y - sm.ny * (sm.leftBank - 1);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Subtle bright warm refraction rim along sunlit eastern pebble shelf
    ctx.strokeStyle = 'rgba(164, 218, 210, 0.28)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    for (let i = 0; i < samples.length; i++) {
      const sm = samples[i];
      const px = sm.x + sm.nx * (sm.rightBank - 3);
      const py = sm.y + sm.ny * (sm.rightBank - 3);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    ctx.restore(); // end river clip

    // Wet shoreline boulders & lush riparian olive-sage shrubs hugging banks (skip bridges)
    const bankRand = seededRandom(9941);
    for (let i = 1; i < samples.length - 1; i += 1) {
      const sm = samples[i];
      for (const side of [-1, 1] as const) {
        const edgeDist = side === -1 ? sm.leftBank : sm.rightBank;
        const bx = sm.x + sm.nx * side * (edgeDist + 8);
        const by = sm.y + sm.ny * side * (edgeDist + 8);
        let nearBridge = false;
        for (const br of state.bridges) {
          if (Math.abs(by - br.y) < 108 && Math.abs(bx - br.x) < br.width * 0.65) {
            nearBridge = true;
          }
        }
        if (nearBridge) continue;

        if (bankRand() > 0.56) {
          drawRockCluster(
            ctx,
            sm.x + sm.nx * side * (edgeDist + 2 + bankRand() * 18),
            sm.y + sm.ny * side * (edgeDist + 2 + bankRand() * 18),
            0.72 + bankRand() * 1.15,
            i * 31 + side,
            true
          );
        }
        // Natural uneven reed/shrub clumps instead of evenly spaced green beads
        if (Math.sin(i * 0.43 + side * 2.1) > 0.15 && bankRand() > 0.48) {
          const distOut = edgeDist + 22 + bankRand() * 88;
          drawScrubTuft(
            ctx,
            sm.x + sm.nx * side * distOut,
            sm.y + sm.ny * side * distOut,
            0.72 + bankRand() * 1.15,
            i * 57 + side * 7,
            true
          );
        }
      }
    }

    ctx.restore();
  }

  // 10. Ultra-subtle precision tactical sector grid
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 246, 224, 0.02)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const step = 160;
  for (let x = step; x < WORLD_WIDTH; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, WORLD_HEIGHT);
  }
  for (let y = step; y < WORLD_HEIGHT; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(WORLD_WIDTH, y);
  }
  ctx.stroke();
  ctx.restore();

  // 11. Scattered desert rock clusters, grit pebbles & hardy sage scrub (clear of roads/bases/river/cliffs/ramps)
  for (let i = 0; i < 820; i++) {
    const x = 80 + rand() * (WORLD_WIDTH - 160);
    const y = 80 + rand() * (WORLD_HEIGHT - 160);
    if (distToRiverPoly(state, x, y) < 88) continue;
    if (distToNearestRoad(x, y, mapDef.roads) < 76) continue;
    if (mapDef.baseSites.some((s) => Math.hypot(x - s.x, y - s.y) < 330)) continue;
    if (isPointInCliffWall(state, x, y, 22)) continue;
    if (isPointOnRamp(state, x, y, 20)) continue;
    if (state.elevations.some((pl) => Math.abs(sdRoundedRect(x, y, pl)) < 26)) continue;

    const roll = rand();
    if (roll < 0.14) {
      drawRockCluster(ctx, x, y, 0.58 + rand() * 0.72, 2000 + i, false);
    } else if (roll < 0.27) {
      drawScrubTuft(ctx, x, y, 0.62 + rand() * 0.62, 4000 + i, false);
    } else {
      const r = 1.2 + rand() * 3.1;
      ctx.fillStyle = rand() > 0.45 ? 'rgba(34, 26, 18, 0.32)' : 'rgba(194, 168, 128, 0.24)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 12. Grand layered sandstone canyon mesas (obstacles)
  for (const o of state.obstacles) {
    drawMesaObstacle(ctx, o);
  }

  // 13. Subtle atmospheric NW golden-hour wash & crisp tactical map border
  const sunWash = ctx.createRadialGradient(420, 340, 220, WORLD_WIDTH * 0.5, WORLD_HEIGHT * 0.5, WORLD_WIDTH * 0.72);
  sunWash.addColorStop(0, 'rgba(255, 236, 186, 0.09)');
  sunWash.addColorStop(0.55, 'rgba(255, 236, 186, 0)');
  sunWash.addColorStop(1, 'rgba(12, 18, 28, 0.22)');
  ctx.fillStyle = sunWash;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  ctx.strokeStyle = 'rgba(20, 18, 14, 0.8)';
  ctx.lineWidth = 28;
  ctx.strokeRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  ctx.strokeStyle = 'rgba(245, 186, 74, 0.32)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(14, 14, WORLD_WIDTH - 28, WORLD_HEIGHT - 28);

  return cache;
}

export interface ViewRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function drawAnimatedRiversAndBridges(
  ctx: CanvasRenderingContext2D,
  _state: GameState,
  cache: RiverCache,
  time: number,
  viewRect?: ViewRect
): void {
  const { samples, bridges, causticPattern, wavePattern, riverBounds } = cache;

  const vLeft = viewRect ? viewRect.left : 0;
  const vTop = viewRect ? viewRect.top : 0;
  const vRight = viewRect ? viewRect.right : WORLD_WIDTH;
  const vBottom = viewRect ? viewRect.bottom : WORLD_HEIGHT;

  // Compute intersected visible river rectangle (skip water completely when offscreen!)
  const rx0 = riverBounds ? Math.max(riverBounds.minX, vLeft) : vLeft;
  const rx1 = riverBounds ? Math.min(riverBounds.maxX, vRight) : vRight;
  const ry0 = riverBounds ? Math.max(riverBounds.minY, vTop) : vTop;
  const ry1 = riverBounds ? Math.min(riverBounds.maxY, vBottom) : vBottom;

  if (samples.length > 1 && rx1 > rx0 && ry1 > ry0) {
    // Only trace the visible vertical slice of the river ribbon for blazing clip performance
    const visSamples = samples.filter((sm) => sm.y >= ry0 - 180 && sm.y <= ry1 + 180);
    if (visSamples.length > 1) {
      const rw = rx1 - rx0;
      const rh = ry1 - ry0;

      ctx.save();
      traceBankRibbon(ctx, visSamples, 0, 0);
      ctx.clip();

      // 1. Soft organic warped sunlit underwater caustics (subtle aqua shimmer, zero wireframe lines!)
      if (causticPattern) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = 0.22;
        const ox1 = Math.sin(time * 0.28) * 26;
        const oy1 = (time * 16) % 192;
        ctx.translate(ox1, oy1);
        ctx.fillStyle = causticPattern;
        ctx.fillRect(rx0 - ox1, ry0 - oy1, rw, rh);
        ctx.restore();

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.11;
        const ox2 = -Math.cos(time * 0.21) * 32 + 54;
        const oy2 = (time * 11) % 192;
        ctx.translate(ox2, oy2);
        ctx.scale(1.42, 1.42);
        ctx.fillStyle = causticPattern;
        ctx.fillRect((rx0 - ox2) / 1.42, (ry0 - oy2) / 1.42, rw / 1.42, rh / 1.42);
        ctx.restore();
      }

      // 2. Flowing translucent wave-ripple shimmer gliding downstream
      if (wavePattern) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = 0.22;
        const wx1 = Math.sin(time * 0.34) * 14;
        const wy1 = (time * 30) % 192;
        ctx.translate(wx1, wy1);
        ctx.fillStyle = wavePattern;
        ctx.fillRect(rx0 - wx1, ry0 - wy1, rw, rh);
        ctx.restore();
      }

      // 2.5 Organic longitudinal river current streamlines following the curved channel
      ctx.save();
      ctx.lineCap = 'round';
      for (let lane = -2; lane <= 2; lane++) {
        const laneFrac = lane * 0.28;
        const spd = lane === 0 ? 44 : Math.abs(lane) === 1 ? 34 : 22;
        ctx.strokeStyle =
          lane === 0 ? 'rgba(186, 232, 238, 0.13)' : 'rgba(148, 212, 224, 0.09)';
        ctx.lineWidth = lane === 0 ? 3.2 : 2.2;
        ctx.setLineDash([42, 68]);
        ctx.lineDashOffset = -(time * spd + (lane + 2) * 31);
        ctx.beginPath();
        for (let i = 0; i < visSamples.length; i++) {
          const sm = visSamples[i];
          const wob = Math.sin(sm.s * 0.025 + lane * 1.9 + time * 1.2) * 4.5;
          const off = laneFrac * sm.halfW + wob;
          const px = sm.x + sm.nx * off;
          const py = sm.y + sm.ny * off;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();

      // 3. Soft breathing shoreline swash foam wisps hugging undulating wet banks
      const swashA = Math.sin(time * 1.55) * 2.4;
      const swashB = Math.sin(time * 1.55 + Math.PI * 0.65) * 2.4;

      ctx.strokeStyle = 'rgba(208, 238, 244, 0.22)';
      ctx.lineWidth = 7.5;
      ctx.lineCap = 'round';
      ctx.setLineDash([34, 24]);
      ctx.lineDashOffset = -(time * 9);
      ctx.beginPath();
      for (let i = 0; i < visSamples.length; i++) {
        const sm = visSamples[i];
        const d = Math.max(24, sm.leftBank - 4 + swashA);
        const px = sm.x - sm.nx * d;
        const py = sm.y - sm.ny * d;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      ctx.lineDashOffset = -(time * 8 + 28);
      ctx.beginPath();
      for (let i = 0; i < visSamples.length; i++) {
        const sm = visSamples[i];
        const d = Math.max(24, sm.rightBank - 4 - swashB);
        const px = sm.x + sm.nx * d;
        const py = sm.y + sm.ny * d;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(240, 252, 255, 0.30)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([12, 42]);
      ctx.lineDashOffset = -(time * 14);
      ctx.beginPath();
      for (let i = 0; i < visSamples.length; i++) {
        const sm = visSamples[i];
        const d = Math.max(24, sm.leftBank - 7 + swashA * 0.6);
        const px = sm.x - sm.nx * d;
        const py = sm.y - sm.ny * d;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.lineDashOffset = -(time * 13 + 21);
      ctx.beginPath();
      for (let i = 0; i < visSamples.length; i++) {
        const sm = visSamples[i];
        const d = Math.max(24, sm.rightBank - 7 - swashB * 0.6);
        const px = sm.x + sm.nx * d;
        const py = sm.y + sm.ny * d;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // 4. Golden-hour directional specular sun glints twinkling on river crests
      ctx.strokeStyle = 'rgba(255, 250, 230, 0.44)';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let k = 0; k < 34; k++) {
        const frac = ((k * 0.0294 + time * 0.011) % 1 + 1) % 1;
        const idx = Math.floor(frac * (samples.length - 1));
        const sm = samples[idx];
        if (sm.y < ry0 - 30 || sm.y > ry1 + 30) continue;
        const lateral = Math.sin(k * 7.13) * (sm.halfW * 0.62);
        const gx = sm.x + sm.nx * lateral;
        const gy = sm.y + sm.ny * lateral;
        const twinkle = Math.max(0, Math.sin(time * 3.8 + k * 2.3));
        if (twinkle < 0.45) continue;
        const halfLen = 3 + 9 * (twinkle - 0.45) * 1.8;
        ctx.moveTo(gx - sm.tx * halfLen, gy - sm.ty * halfLen);
        ctx.lineTo(gx + sm.tx * halfLen, gy + sm.ty * halfLen);
      }
      ctx.stroke();

      // 5. Whitewater V-wakes trailing downstream behind visible bridge cutwater piers
      const pulse = (time * 1.05) % 1;
      ctx.strokeStyle = `rgba(232, 248, 255, ${(0.38 * (1 - pulse * 0.35)).toFixed(2)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (const cb of bridges) {
        const br = cb.bridge;
        if (br.y + br.height < ry0 - 100 || br.y - br.height > ry1 + 100) continue;
        for (const pxOff of [-62, 62] as const) {
          const px = br.x + pxOff;
          const py = br.y + br.height * 0.5;
          ctx.moveTo(px - 12, py - 2);
          ctx.quadraticCurveTo(px - 22 - pulse * 6, py + 30, px - 10 - pulse * 10, py + 68 + pulse * 16);
          ctx.moveTo(px + 12, py - 2);
          ctx.quadraticCurveTo(px + 22 + pulse * 6, py + 30, px + 10 + pulse * 10, py + 68 + pulse * 16);
        }
      }
      ctx.stroke();

      ctx.restore(); // end river clip
    }
  }

  // --- Pre-baked Steel Warren-Truss Bridges ---
  for (const cb of bridges) {
    const br = cb.bridge;
    const hw = br.width / 2;
    const hh = br.height / 2;
    if (br.x + hw + cb.padX < vLeft || br.x - hw - cb.padX > vRight || br.y + hh + cb.padY < vTop || br.y - hh - cb.padY > vBottom) {
      continue;
    }
    ctx.drawImage(cb.canvas, br.x - hw - cb.padX, br.y - hh - cb.padY);

    // Subtle pulsing amber LED approach beacons
    const glowPulse = 0.65 + Math.sin(time * 3.1 + br.id) * 0.35;
    for (const [bx, by] of [
      [br.x - hw + 2, br.y - hh + 8],
      [br.x - hw + 2, br.y + hh - 8],
      [br.x + hw - 2, br.y - hh + 8],
      [br.x + hw - 2, br.y + hh - 8],
    ] as const) {
      ctx.fillStyle = `rgba(251, 191, 36, ${(0.28 * glowPulse).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(bx, by, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(bx, by, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function drawUpgradedResourceNode(
  ctx: CanvasRenderingContext2D,
  r: ResourceNode,
  time: number,
  selected = false
): void {
  const ratio = r.maxAmount > 0 ? Math.max(0, r.amount / r.maxAmount) : 0;
  const depleted = r.amount <= 0;
  const rand = seededRandom(r.seed);

  ctx.save();
  ctx.translate(r.x, r.y);

  if (selected) {
    const ringR = r.radius + 8;
    const spinAngle = time * 1.8;
    ctx.save();
    ctx.fillStyle = '#fde047';
    ctx.globalAlpha = 0.15;
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, ringR + 1.2, spinAngle, spinAngle + Math.PI * 0.62);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, ringR + 1.2, spinAngle + Math.PI, spinAngle + Math.PI * 1.62);
    ctx.stroke();
    ctx.restore();
  }

  if (r.kind === 'ore') {
    const stage = getOreDepletionStage(r.amount, r.maxAmount);
    const keyMap: Record<ReturnType<typeof getOreDepletionStage>, EnvSpriteKey> = {
      full: 'oreFull',
      mid: 'oreMid',
      low: 'oreLow',
      empty: 'oreEmpty',
    };
    const envSp = spriteBank.getEnv(keyMap[stage]);

    // Feathered quarry seam apron grounding the mine strictly within its 1-tile footprint
    ctx.fillStyle = depleted ? 'rgba(42,36,28,0.22)' : 'rgba(48,36,24,0.28)';
    ctx.beginPath();
    ctx.ellipse(
      0,
      1,
      r.radius <= 24 ? r.radius * 0.98 : r.radius * 1.32,
      r.radius <= 24 ? r.radius * 0.96 : r.radius * 1.08,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    if (envSp) {
      // Soft SE contact shadow matching golden-hour sun
      ctx.fillStyle = 'rgba(12, 10, 8, 0.36)';
      ctx.beginPath();
      ctx.ellipse(
        r.radius <= 24 ? 2 : 6,
        r.radius <= 24 ? 2.5 : 7,
        r.radius <= 24 ? r.radius * 0.94 : r.radius * 1.06,
        r.radius <= 24 ? r.radius * 0.84 : r.radius * 0.88,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();

      const drawW = r.radius <= 24 ? r.radius * 2.0 : r.radius * 2.55;
      const drawH = r.radius <= 24 ? Math.min(r.radius * 2.0, drawW / envSp.aspect) : drawW / envSp.aspect;
      ctx.drawImage(envSp.canvas, -drawW / 2, -drawH / 2, drawW, drawH);
    } else {
      // Clean procedural fallback while sprite decodes
      ctx.fillStyle = depleted ? 'rgba(38,31,24,0.34)' : 'rgba(34,25,16,0.44)';
      ctx.beginPath();
      ctx.ellipse(0, 2, r.radius * 1.02, r.radius * 0.84, 0, 0, Math.PI * 2);
      ctx.fill();
      const crystalCount = depleted ? 0 : Math.max(2, Math.ceil(ratio * 12));
      for (let i = 0; i < crystalCount; i++) {
        const a = rand() * Math.PI * 2;
        const rad = rand() * r.radius * 0.6;
        const cx = Math.cos(a) * rad;
        const cy = Math.sin(a) * rad * 0.78;
        const sz = 7.5 + rand() * 9;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rand() * Math.PI);
        ctx.fillStyle = i % 3 === 0 ? '#eab308' : i % 2 === 0 ? '#ca8a04' : '#92400e';
        ctx.strokeStyle = '#3b1e06';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(0, -sz);
        ctx.lineTo(sz * 0.74, -sz * 0.22);
        ctx.lineTo(sz * 0.44, sz * 0.82);
        ctx.lineTo(-sz * 0.66, sz * 0.58);
        ctx.lineTo(-sz * 0.82, -sz * 0.34);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    if (!depleted) {
      const glintPhase = (time * 1.4 + r.seed * 0.37) % 3.2;
      if (glintPhase < 0.7) {
        const alpha = Math.sin((glintPhase / 0.7) * Math.PI);
        const gx = Math.sin(r.seed) * r.radius * 0.32;
        const gy = Math.cos(r.seed * 1.3) * r.radius * 0.24;
        ctx.fillStyle = `rgba(255, 251, 235, ${(alpha * 0.88).toFixed(2)})`;
        ctx.beginPath();
        ctx.moveTo(gx, gy - 6.5 * alpha);
        ctx.lineTo(gx + 1.6, gy - 1.6);
        ctx.lineTo(gx + 6.5 * alpha, gy);
        ctx.lineTo(gx + 1.6, gy + 1.6);
        ctx.lineTo(gx, gy + 6.5 * alpha);
        ctx.lineTo(gx - 1.6, gy + 1.6);
        ctx.lineTo(gx - 6.5 * alpha, gy);
        ctx.lineTo(gx - 1.6, gy - 1.6);
        ctx.closePath();
        ctx.fill();
      }

      ctx.font = '700 12px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = stage === 'low' ? '#fb923c' : '#fde68a';
      ctx.strokeStyle = 'rgba(0,0,0,0.88)';
      ctx.lineWidth = 3.2;
      const txt = `${r.amount}`;
      ctx.strokeText(txt, 0, r.radius + 16);
      ctx.fillText(txt, 0, r.radius + 16);
    }
  } else {
    // Slightly rectangular geological basalt venting outcrop with green & teal-blue gas
    const geyserSp = spriteBank.getEnv('gasGeyser');

    // Subtle ground mineral-vapor stain apron
    const apronGrad = ctx.createRadialGradient(0, 2, r.radius * 0.2, 0, 2, r.radius * 1.48);
    if (depleted) {
      apronGrad.addColorStop(0, 'rgba(30, 38, 38, 0.34)');
      apronGrad.addColorStop(1, 'rgba(20, 24, 24, 0)');
    } else {
      apronGrad.addColorStop(0, 'rgba(16, 185, 129, 0.28)');
      apronGrad.addColorStop(0.55, 'rgba(13, 148, 136, 0.18)');
      apronGrad.addColorStop(1, 'rgba(13, 148, 136, 0)');
    }
    ctx.fillStyle = apronGrad;
    ctx.beginPath();
    ctx.ellipse(0, 2, r.radius * 1.52, r.radius * 1.12, 0.08, 0, Math.PI * 2);
    ctx.fill();

    // Soft SE contact shadow for grounded 3D outcrop presence
    ctx.fillStyle = 'rgba(10, 14, 14, 0.42)';
    ctx.beginPath();
    ctx.ellipse(5, 6, r.radius * 1.24, r.radius * 0.84, 0.06, 0, Math.PI * 2);
    ctx.fill();

    if (geyserSp) {
      // Orient the diagonal outcrop sprite horizontally so it reads as a slightly rectangular fissure bank
      const baseTilt = ((r.seed % 7) - 3) * 0.055;
      ctx.save();
      ctx.rotate(baseTilt + 0.78);
      const drawW = r.radius * 2.55;
      const drawH = drawW / geyserSp.aspect;
      if (depleted) {
        ctx.globalAlpha = 0.6;
      }
      ctx.drawImage(geyserSp.canvas, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    } else {
      // Clean rectangular basalt rock fallback while sprite decodes
      const rockGrad = ctx.createLinearGradient(-r.radius, -r.radius * 0.7, r.radius, r.radius * 0.7);
      rockGrad.addColorStop(0, '#5a5047');
      rockGrad.addColorStop(0.55, '#3b4244');
      rockGrad.addColorStop(1, '#202628');
      ctx.fillStyle = rockGrad;
      ctx.strokeStyle = '#12181a';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-r.radius * 1.08, -r.radius * 0.68, r.radius * 2.16, r.radius * 1.36, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#091616';
      ctx.beginPath();
      ctx.ellipse(-r.radius * 0.42, 0, r.radius * 0.36, r.radius * 0.24, -0.1, 0, Math.PI * 2);
      ctx.ellipse(r.radius * 0.38, -2, r.radius * 0.32, r.radius * 0.22, 0.12, 0, Math.PI * 2);
      ctx.fill();
    }

    if (!depleted) {
      // Dual pulsing emerald-green & teal-blue fissure glow cores positioned over the twin rock vents
      const pulseA = 0.72 + Math.sin(time * 3.4 + r.seed) * 0.28;
      const pulseB = 0.72 + Math.cos(time * 2.9 + r.seed * 1.4) * 0.28;
      const vents = [
        { x: -r.radius * 0.38, y: r.radius * 0.08, core: 'rgba(52, 211, 153, ', outer: 'rgba(16, 185, 129, ', p: pulseA },
        { x: r.radius * 0.34, y: -r.radius * 0.08, core: 'rgba(94, 234, 212, ', outer: 'rgba(20, 184, 166, ', p: pulseB },
      ];
      for (const v of vents) {
        const gGrad = ctx.createRadialGradient(v.x, v.y, 1, v.x, v.y, r.radius * 0.46 * v.p);
        gGrad.addColorStop(0, `${v.core}${(0.62 * v.p).toFixed(2)})`);
        gGrad.addColorStop(0.5, `${v.outer}${(0.30 * v.p).toFixed(2)})`);
        gGrad.addColorStop(1, `${v.outer}0)`);
        ctx.fillStyle = gGrad;
        ctx.beginPath();
        ctx.arc(v.x, v.y, r.radius * 0.46 * v.p, 0, Math.PI * 2);
        ctx.fill();
      }

      // Layered drifting emerald-green & teal-blue volumetric gas plumes rising from both vents
      for (let i = 0; i < 6; i++) {
        const v = vents[i % 2];
        const phase = (time * 0.58 + i * 0.167 + r.seed * 0.11) % 1;
        const driftX = v.x + Math.sin(phase * 5.0 + i * 1.7 + r.seed) * 8 + phase * 12;
        const driftY = v.y - phase * 36;
        const rad = 5.5 + phase * 13.5;
        const alpha = (1 - phase) * (0.12 + phase * 0.32);
        const plumeGrad = ctx.createRadialGradient(driftX, driftY, 0.5, driftX, driftY, rad);
        if (i % 2 === 0) {
          plumeGrad.addColorStop(0, `rgba(110, 231, 183, ${(alpha * 1.05).toFixed(3)})`);
          plumeGrad.addColorStop(0.55, `rgba(16, 185, 129, ${(alpha * 0.6).toFixed(3)})`);
          plumeGrad.addColorStop(1, 'rgba(6, 95, 70, 0)');
        } else {
          plumeGrad.addColorStop(0, `rgba(153, 246, 228, ${(alpha * 1.05).toFixed(3)})`);
          plumeGrad.addColorStop(0.55, `rgba(45, 212, 191, ${(alpha * 0.6).toFixed(3)})`);
          plumeGrad.addColorStop(1, 'rgba(17, 94, 89, 0)');
        }
        ctx.fillStyle = plumeGrad;
        ctx.beginPath();
        ctx.arc(driftX, driftY, rad, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp remaining gas counter
      ctx.font = '700 12px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#6ee7b7';
      ctx.strokeStyle = 'rgba(0,0,0,0.9)';
      ctx.lineWidth = 3.2;
      const txt = `${r.amount}`;
      ctx.strokeText(txt, 0, r.radius + 16);
      ctx.fillText(txt, 0, r.radius + 16);
    }
  }

  ctx.restore();
}
