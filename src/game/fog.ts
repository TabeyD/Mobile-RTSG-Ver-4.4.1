import {
  BUILDING_SPECS,
  CC_VISION_RADIUS,
  FOG_LINGER_SECONDS,
  FactionId,
  GameState,
  SIEGE_SIGHT_MULT,
  UNIT_SPECS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './types';

export const FOG_UNEXPLORED = 0;
export const FOG_EXPLORED = 1;
export const FOG_VISIBLE = 2;

export const FOG_COLS = 100;
export const FOG_ROWS = 100;
export const FOG_CELL_W = WORLD_WIDTH / FOG_COLS;
export const FOG_CELL_H = WORLD_HEIGHT / FOG_ROWS;

export interface FogGrid {
  cols: number;
  rows: number;
  cells: Uint8Array;
  /** Simulation time when each cell was last directly seen; powers the 1s linger before fog closes */
  lastSeenTime: Float32Array;
}

export function createFogGrid(cols = FOG_COLS, rows = FOG_ROWS): FogGrid {
  const lastSeenTime = new Float32Array(cols * rows);
  lastSeenTime.fill(-999);
  return {
    cols,
    rows,
    cells: new Uint8Array(cols * rows),
    lastSeenTime,
  };
}

export function resetFogGrid(fog: FogGrid): void {
  fog.cells.fill(FOG_UNEXPLORED);
  fog.lastSeenTime.fill(-999);
}

function revealCircle(fog: FogGrid, wx: number, wy: number, radius: number, nowTime: number): void {
  const cellW = WORLD_WIDTH / fog.cols;
  const cellH = WORLD_HEIGHT / fog.rows;
  const minC = Math.max(0, Math.floor((wx - radius) / cellW));
  const maxC = Math.min(fog.cols - 1, Math.floor((wx + radius) / cellW));
  const minR = Math.max(0, Math.floor((wy - radius) / cellH));
  const maxR = Math.min(fog.rows - 1, Math.floor((wy + radius) / cellH));
  const r2 = radius * radius;

  for (let r = minR; r <= maxR; r++) {
    const cy = (r + 0.5) * cellH;
    const dy = cy - wy;
    const dy2 = dy * dy;
    const rowOff = r * fog.cols;
    for (let c = minC; c <= maxC; c++) {
      const cx = (c + 0.5) * cellW;
      const dx = cx - wx;
      if (dx * dx + dy2 <= r2) {
        const idx = rowOff + c;
        fog.cells[idx] = FOG_VISIBLE;
        fog.lastSeenTime[idx] = nowTime;
      }
    }
  }
}

export function updateFogGrid(
  fog: FogGrid,
  state: GameState,
  faction: FactionId,
  nowTime: number = state.time
): void {
  const cells = fog.cells;
  const seen = fog.lastSeenTime;

  // Stamp live vision first so currently observed cells refresh their timestamp
  for (const b of state.buildings) {
    if (b.faction !== faction) continue;
    const sight =
      b.kind === 'command'
        ? CC_VISION_RADIUS
        : b.kind === 'turret' || b.kind === 'aa'
          ? Math.max(330, BUILDING_SPECS[b.kind].range + 60)
          : b.kind === 'factory'
            ? 300
            : b.kind === 'sat'
              ? 330
              : b.kind === 'research' || b.kind === 'advResearch'
                ? 280
                : b.kind === 'heliport'
                  ? 310
                  : 230;
    revealCircle(fog, b.x, b.y, b.complete ? sight : sight * 0.72, nowTime);
  }

  for (const u of state.units) {
    if (u.faction !== faction) continue;
    const baseSight = UNIT_SPECS[u.kind].sight;
    const sight = u.kind === 'siege' && u.siegeMode === 'siege' ? baseSight * SIEGE_SIGHT_MULT : baseSight;
    revealCircle(fog, u.x, u.y, sight, nowTime);
  }

  for (const scan of state.satScans) {
    if (scan.faction !== faction || scan.timer <= 0) continue;
    revealCircle(fog, scan.x, scan.y, scan.radius, nowTime);
  }

  // Only return a cell to FOG_EXPLORED once FOG_LINGER_SECONDS (1.0s) has elapsed since last observation
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === FOG_VISIBLE && nowTime - seen[i] >= FOG_LINGER_SECONDS) {
      cells[i] = FOG_EXPLORED;
    }
  }
}

export function getFogAt(fog: FogGrid, wx: number, wy: number): number {
  const c = Math.max(0, Math.min(fog.cols - 1, Math.floor((wx / WORLD_WIDTH) * fog.cols)));
  const r = Math.max(0, Math.min(fog.rows - 1, Math.floor((wy / WORLD_HEIGHT) * fog.rows)));
  return fog.cells[r * fog.cols + c];
}

export function isPointVisible(fog: FogGrid, wx: number, wy: number): boolean {
  return getFogAt(fog, wx, wy) === FOG_VISIBLE;
}

export function isPointExplored(fog: FogGrid, wx: number, wy: number): boolean {
  return getFogAt(fog, wx, wy) >= FOG_EXPLORED;
}

export interface FogMemoryEntry {
  id: number;
  entityType: 'resource' | 'building';
  kind: string;
  faction?: FactionId;
  x: number;
  y: number;
  radius: number;
  seed?: number;
  amount?: number;
  maxAmount?: number;
  hp?: number;
  maxHp?: number;
  complete?: boolean;
  buildProgress?: number;
  turretAngle?: number;
}

export type FogMemory = Map<number, FogMemoryEntry>;

export function updateFogMemory(
  memory: FogMemory,
  fog: FogGrid,
  state: GameState,
  playerFaction: FactionId
): void {
  // Snapshot every resource currently inside active vision
  for (const r of state.resources) {
    if (isPointVisible(fog, r.x, r.y)) {
      memory.set(r.id, {
        id: r.id,
        entityType: 'resource',
        kind: r.kind,
        x: r.x,
        y: r.y,
        radius: r.radius,
        seed: r.seed,
        amount: r.amount,
        maxAmount: r.maxAmount,
      });
    }
  }

  // Snapshot every enemy building currently inside active vision
  const liveEnemyBuildingIds = new Set<number>();
  for (const b of state.buildings) {
    if (b.faction === playerFaction) continue;
    liveEnemyBuildingIds.add(b.id);
    if (isPointVisible(fog, b.x, b.y)) {
      memory.set(b.id, {
        id: b.id,
        entityType: 'building',
        kind: b.kind,
        faction: b.faction,
        x: b.x,
        y: b.y,
        radius: BUILDING_SPECS[b.kind].radius,
        hp: b.hp,
        maxHp: b.maxHp,
        complete: b.complete,
        buildProgress: b.buildProgress,
        turretAngle: b.turretAngle,
      });
    }
  }

  // If a remembered enemy building location is currently visible and it's gone, clear it
  for (const [id, entry] of memory.entries()) {
    if (
      entry.entityType === 'building' &&
      !liveEnemyBuildingIds.has(id) &&
      isPointVisible(fog, entry.x, entry.y)
    ) {
      memory.delete(id);
    }
  }
}
