import {
  AA_RELOAD_TIME,
  AA_SALVO_COUNT,
  AA_SPLASH_CENTER_RATIO,
  AA_SPLASH_EDGE_RATIO,
  AA_SPLASH_RADIUS,
  ALLY_ASSIST_RADIUS,
  AUTO_REPAIR_RADIUS,
  WORKER_REPAIR_LEASH,
  pickMostDamaged,
  BUGGY_SPECIAL_COOLDOWN,
  BUGGY_SPECIAL_DURATION,
  BUGGY_SPECIAL_RANGE_MULT,
  BUGGY_SPECIAL_SPEED_MULT,
  Bridge,
  BUILDING_SPECS,
  Building,
  BuildingKind,
  CC_MIN_RESOURCE_DIST,
  CC_VISION_RADIUS,
  FactionId,
  FOLLOW_CLOSE_AREA,
  FOLLOW_DISTANCE,
  FxEvent,
  GameState,
  GRID_SIZE,
  IDLE_ENGAGE_RANGE_BONUS,
  MAX_QUEUE_SIZE,
  MAX_SUPPLY_CAP,
  MAX_WORKERS_PER_NODE,
  ORE_TILE_RADIUS,
  Obstacle,
  getMaxWorkersForResource,
  PlayerCommand,
  PlayerState,
  Projectile,
  QueuedWorkerOrder,
  REPAIR_COST_RATIO,
  ResourceKind,
  ResourceNode,
  RiverSegment,
  SAT_SCAN_COOLDOWN,
  SAT_SCAN_DURATION,
  SAT_SCAN_RADIUS,
  SIEGE_COOLDOWN_MULT,
  SIEGE_DAMAGE_MULT,
  SIEGE_RANGE_MULT,
  SIEGE_SIGHT_MULT,
  SIEGE_SPLASH_CENTER_RATIO,
  SIEGE_SPLASH_EDGE_RATIO,
  SIEGE_SPLASH_RADIUS,
  SIEGE_SPLASH_UPGRADE_CENTER,
  SIEGE_SPLASH_UPGRADE_EDGE,
  SIEGE_TRANSFORM_TIME,
  SPECIAL_ABILITIES,
  SPECIAL_RESEARCH_SPECS,
  TANK_ARMOR_PER_DEF_LVL,
  TANK_SPECIAL_ARMOR_RATIO,
  TANK_SPECIAL_COOLDOWN,
  TANK_SPECIAL_DURATION,
  TRANSPORT_AFTERBURNER_SPEED_MULT,
  TRANSPORT_CARGO_CAPACITY,
  TRANSPORT_LOAD_RANGE,
  TREE_COVER_DAMAGE_MULT,
  TREE_COVER_PAD,
  TRUCK_MAX_LOADS,
  TRUCK_TRANSFORM_TIME,
  Tree,
  UNDER_ATTACK_RESPOND_RADIUS,
  UNIT_ATK_BONUS_PER_LVL,
  UNIT_DEF_BONUS_PER_LVL,
  UNIT_SPECS,
  UNIT_TO_SPECIAL_RESEARCH,
  UPGRADE_LEVEL_SPECS,
  UPGRADE_MAX_LEVEL,
  Unit,
  UnitKind,
  WORKER_CARRY_CAPACITY,
  WORKER_MINE_DURATION,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  createEmptyMatchStats,
  createLockedSpecials,
  getTransportCargoUsed,
  isAirUpgradeKind,
  isSpecialResearchKind,
} from './types';
import { findPath, hasClearLine, isWalkablePoint } from './pathing';
import {
  ROAD_TREE_CLEARANCE,
  distToNearestRoad,
  getBaseSiteResources,
  pickRandomCornerPair,
} from './mapLayout';
import {
  DEFAULT_MAP_ID,
  MapBaseSite,
  MapRoadCurve,
  findContainingRamp,
  getCliffWallPush,
  getMapById,
  getRampCenteringPush,
  isElevationTransitionAllowed,
  isFootprintElevationValid,
  isPointInCliffWall,
  isPointOnRamp,
  projectOntoRampCenterline,
  sdRoundedRect,
} from './maps';

export function snapToGrid(wx: number, wy: number): { x: number; y: number } {
  return {
    x: Math.round(wx / GRID_SIZE) * GRID_SIZE,
    y: Math.round(wy / GRID_SIZE) * GRID_SIZE,
  };
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function angleDiff(from: number, to: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function createPlayer(faction: FactionId, name: string): PlayerState {
  return {
    faction,
    name,
    ore: 260,
    gas: 80,
    oreCollected: 0,
    gasCollected: 0,
    unitsTrained: 0,
    unitsLost: 0,
    enemiesDestroyed: 0,
    structuresLost: 0,
    supplyUsed: 0,
    supplyCap: 0,
    autoRepairEnabled: true,
    attackLevel: 0,
    defenseLevel: 0,
    airAttackLevel: 0,
    airDefenseLevel: 0,
    unlockedSpecials: createLockedSpecials(),
    stats: createEmptyMatchStats(),
  };
}

function closestPointOnSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { x: number; y: number; dist: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq > 0 ? clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1) : 0;
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return { x: cx, y: cy, dist: Math.hypot(px - cx, py - cy) };
}

export function isPointOnBridge(state: GameState, x: number, y: number, pad = 0): boolean {
  for (const br of state.bridges) {
    if (
      Math.abs(x - br.x) <= br.width / 2 + pad &&
      Math.abs(y - br.y) <= br.height / 2 + pad
    ) {
      return true;
    }
  }
  return false;
}

export function isPointInRiver(state: GameState, x: number, y: number, pad = 0): boolean {
  for (const seg of state.rivers) {
    const cp = closestPointOnSegment(x, y, seg.x1, seg.y1, seg.x2, seg.y2);
    if (cp.dist <= seg.halfWidth + pad) {
      return true;
    }
  }
  return false;
}

export function isPointInWaterBlocked(state: GameState, x: number, y: number, pad = 0): boolean {
  if (!isPointInRiver(state, x, y, pad)) return false;
  return !isPointOnBridge(state, x, y, 4);
}

function getRiverCenterXAtY(state: GameState, y: number): number | null {
  for (const seg of state.rivers) {
    const minY = Math.min(seg.y1, seg.y2);
    const maxY = Math.max(seg.y1, seg.y2);
    if (y >= minY && y <= maxY && Math.abs(seg.y2 - seg.y1) > 0.01) {
      const t = (y - seg.y1) / (seg.y2 - seg.y1);
      return seg.x1 + t * (seg.x2 - seg.x1);
    }
  }
  return null;
}

function findNearestBridge(state: GameState, x: number, y: number, tx: number, ty: number): Bridge | null {
  let best: Bridge | null = null;
  let bestScore = Infinity;
  for (const br of state.bridges) {
    const d = Math.hypot(br.x - x, br.y - y) + Math.hypot(tx - br.x, ty - br.y);
    if (d < bestScore) {
      bestScore = d;
      best = br;
    }
  }
  return best;
}

function createSeededRng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function isValidTreeSpot(
  state: GameState,
  x: number,
  y: number,
  radius: number,
  baseSites: ReadonlyArray<MapBaseSite>,
  roads: ReadonlyArray<MapRoadCurve>
): boolean {
  const margin = radius + 36;
  if (x < margin || y < margin || x > state.width - margin || y > state.height - margin) {
    return false;
  }
  // Never spawn on or overhanging roads
  if (distToNearestRoad(x, y, roads) < ROAD_TREE_CLEARANCE + radius) {
    return false;
  }
  // Clear of cliff walls, ramps, and cliff edges
  if (isPointInCliffWall(state, x, y, radius + 18)) {
    return false;
  }
  if (isPointOnRamp(state, x, y, radius + 24)) {
    return false;
  }
  for (const pl of state.elevations) {
    if (Math.abs(sdRoundedRect(x, y, pl)) < radius + 28) {
      return false;
    }
  }
  // Clear of bridges and river water
  if (isPointOnBridge(state, x, y, radius + 42)) {
    return false;
  }
  if (isPointInRiver(state, x, y, radius + 28)) {
    return false;
  }
  // Clear of all starting base pads & expansion sites
  for (const site of baseSites) {
    const padClear = site.kind === 'corner' ? 390 : 350;
    if (distSq(x, y, site.x, site.y) < padClear * padClear) return false;
  }
  // Clear of resource nodes & worker mining lanes
  for (const r of state.resources) {
    const minD = r.radius + radius + 58;
    if (distSq(x, y, r.x, r.y) < minD * minD) return false;
  }
  // Clear of mesas
  for (const o of state.obstacles) {
    const minD = Math.max(o.rx, o.ry) + radius + 24;
    if (distSq(x, y, o.x, o.y) < minD * minD) return false;
  }
  return true;
}

export function isPointBlockedByTree(
  state: GameState,
  kind: BuildingKind,
  x: number,
  y: number
): boolean {
  const bRad = BUILDING_SPECS[kind].radius;
  for (const t of state.trees) {
    const minDist = bRad + t.radius * 0.85 + 6;
    if (distSq(x, y, t.x, t.y) < minDist * minDist) return true;
  }
  return false;
}

export function createInitialState(
  p1Name = 'Commander',
  p2Name = 'Dominion AI',
  overrideCorners?: [number, number],
  mapId: string = DEFAULT_MAP_ID
): GameState {
  const mapDef = getMapById(mapId);
  const w = mapDef.width || WORLD_WIDTH;
  const h = mapDef.height || WORLD_HEIGHT;

  const rivers: RiverSegment[] = [];
  for (let i = 0; i < mapDef.riverKnots.length - 1; i++) {
    const a = mapDef.riverKnots[i];
    const b = mapDef.riverKnots[i + 1];
    rivers.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, halfWidth: a.halfWidth });
  }

  const state: GameState = {
    tick: 0,
    time: 0,
    nextId: 1,
    mapId: mapDef.id,
    width: w,
    height: h,
    obstacleVersion: 0,
    players: [createPlayer(0, p1Name), createPlayer(1, p2Name)],
    units: [],
    buildings: [],
    resources: [],
    obstacles: [],
    elevations: mapDef.elevations.map((p) => ({ ...p })),
    ramps: mapDef.ramps.map((r) => ({ ...r })),
    cliffWalls: mapDef.cliffWalls.map((c) => ({ ...c })),
    trees: [],
    rivers,
    bridges: [],
    projectiles: [],
    satScans: [],
    winner: null,
    finished: false,
  };

  for (const br of mapDef.bridges) {
    state.bridges.push({
      id: state.nextId++,
      x: br.x,
      y: br.y,
      width: br.width,
      height: br.height,
    });
  }

  for (const m of mapDef.mesas) {
    state.obstacles.push({
      id: state.nextId++,
      x: m.x,
      y: m.y,
      rx: m.rx,
      ry: m.ry,
      angle: m.angle,
      seed: m.seed,
    });
  }

  // Exact symmetric resource fields across ALL map base sites (5 x 1-tile ore = 7200 + 2 gas = 5000)
  let resSeed = 101;
  for (const site of mapDef.baseSites) {
    const siteRes = getBaseSiteResources(site);
    for (const r of siteRes) {
      state.resources.push({
        id: state.nextId++,
        kind: r.kind,
        x: r.x,
        y: r.y,
        amount: r.amount,
        maxAmount: r.amount,
        radius: r.kind === 'ore' ? ORE_TILE_RADIUS : 34,
        seed: resSeed++,
      });
    }
  }

  // 4-way symmetric wooded groves + lone sentinel trees (never on roads, river, bridges, cliffs, ramps, or bases)
  const rng = createSeededRng(mapDef.treeSeed);
  const tryAddTreeQuad = (
    x: number,
    y: number,
    radius: number,
    height: number,
    variant: 0 | 1 | 2 | 3
  ): boolean => {
    const pts = [
      { x, y, rotOff: 0 },
      { x: w - x, y, rotOff: Math.PI * 0.5 },
      { x: w - x, y: h - y, rotOff: Math.PI },
      { x, y: h - y, rotOff: Math.PI * 1.5 },
    ];
    for (const p of pts) {
      if (!isValidTreeSpot(state, p.x, p.y, radius, mapDef.baseSites, mapDef.roads)) return false;
    }
    const minSpacing = Math.max(44, radius * 1.15);
    for (const existing of state.trees) {
      for (const p of pts) {
        if (distSq(p.x, p.y, existing.x, existing.y) < minSpacing * minSpacing) return false;
      }
    }
    const baseRot = rng() * Math.PI * 2;
    for (const p of pts) {
      state.trees.push({
        id: state.nextId++,
        x: Math.round(p.x),
        y: Math.round(p.y),
        radius: Math.round(radius),
        seed: 1000 + Math.floor(rng() * 89000),
        variant,
        height: Number(height.toFixed(2)),
        rotation: Number(((baseRot + p.rotOff) % (Math.PI * 2)).toFixed(3)),
      });
    }
    return true;
  };

  for (const grove of mapDef.groves) {
    let placed = 0;
    for (let attempt = 0; attempt < grove.count * 10 && placed < grove.count; attempt++) {
      const ang = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * grove.spread;
      const tx = grove.cx + Math.cos(ang) * d;
      const ty = grove.cy + Math.sin(ang) * d;
      const radius = 34 + rng() * 24;
      const height = 0.78 + rng() * 0.62;
      const variant = grove.palette[Math.floor(rng() * grove.palette.length)];
      if (tryAddTreeQuad(tx, ty, radius, height, variant)) {
        placed++;
      }
    }
  }

  for (const s of mapDef.sentinels) {
    tryAddTreeQuad(s.x, s.y, s.r, s.h, s.v);
  }

  // Pick two distinct random corner starting positions so neither side knows where the other spawned
  const [p1CornerIdx, p2CornerIdx] =
    overrideCorners ?? pickRandomCornerPair(Math.random, mapDef.cornerStarts.length);
  const p1Site = mapDef.cornerStarts[p1CornerIdx % mapDef.cornerStarts.length];
  const p2Site = mapDef.cornerStarts[p2CornerIdx % mapDef.cornerStarts.length];

  const spawnStartingWorkersRow = (
    faction: FactionId,
    cmd: Building,
    fallbackDirX: number,
    fallbackDirY: number
  ): void => {
    const cornerOres = state.resources
      .filter((r) => r.kind === 'ore' && distSq(r.x, r.y, cmd.x, cmd.y) < 520 * 520)
      .sort((a, b) => distSq(a.x, a.y, cmd.x, cmd.y) - distSq(b.x, b.y, cmd.x, cmd.y))
      .slice(0, 5);

    let dirX = fallbackDirX;
    let dirY = fallbackDirY;
    let oreDist = 300;
    if (cornerOres.length > 0) {
      let cx = 0;
      let cy = 0;
      for (const ore of cornerOres) {
        cx += ore.x;
        cy += ore.y;
      }
      cx /= cornerOres.length;
      cy /= cornerOres.length;
      const dx = cx - cmd.x;
      const dy = cy - cmd.y;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dirX = dx / len;
        dirY = dy / len;
        oreDist = len;
      }
    }

    const perpX = -dirY;
    const perpY = dirX;
    const cmdRad = BUILDING_SPECS.command.radius;
    const workerRad = UNIT_SPECS.worker.radius;
    const rowDist = Math.min(cmdRad + workerRad + 12, Math.max(cmdRad + workerRad + 4, oreDist * 0.5));
    const spacing = workerRad * 2 + 4;
    const faceAng = Math.atan2(dirY, dirX);

    // Order ore patches along the same perpendicular axis so side-by-side workers mine cleanly without crossing
    const orderedOres = [...cornerOres].sort(
      (a, b) =>
        (a.x - cmd.x) * perpX + (a.y - cmd.y) * perpY -
        ((b.x - cmd.x) * perpX + (b.y - cmd.y) * perpY)
    );

    const count = 5;
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * spacing;
      const wx = cmd.x + dirX * rowDist + perpX * offset;
      const wy = cmd.y + dirY * rowDist + perpY * offset;
      const w = spawnUnit(state, faction, 'worker', wx, wy);
      w.angle = faceAng;
      if (orderedOres.length > 0) {
        const targetOre = orderedOres[i % orderedOres.length];
        assignGather(state, w, targetOre.id);
      }
    }
  };

  const spawnCornerBase = (faction: FactionId, site: MapBaseSite): void => {
    const cmd = spawnBuilding(state, faction, 'command', site.x, site.y, true);
    const inX = -site.dirX; // points toward map center
    const inY = -site.dirY;
    cmd.rallyX = site.x + inX * 240;
    cmd.rallyY = site.y + inY * 240;
    spawnStartingWorkersRow(faction, cmd, inX, inY);
  };

  spawnCornerBase(0, p1Site);
  spawnCornerBase(1, p2Site);

  recomputeSupply(state);
  return state;
}

/**
 * Creates a multiplayer match state supporting 2 to 8 players (capped by map starting locations).
 * Starting positions on the map are always randomly shuffled across all active players.
 */
export function createMultiplayerState(
  roster: ReadonlyArray<{ faction: FactionId; name: string }>,
  mapId: string = DEFAULT_MAP_ID,
  rng: () => number = Math.random
): GameState {
  const mapDef = getMapById(mapId);
  const maxCorners = Math.min(8, mapDef.cornerStarts.length);
  const active = roster.slice(0, maxCorners);
  const firstName = active[0]?.name ?? 'Commander 1';
  const secondName = active[1]?.name ?? 'Commander 2';

  // Reuse full terrain/resource/tree generation from createInitialState, then rebuild player bases cleanly
  const state = createInitialState(firstName, secondName, undefined, mapId);
  state.units = [];
  state.buildings = [];
  state.projectiles = [];
  state.satScans = [];
  state.obstacleVersion = 0;

  const maxFaction = active.reduce((m, p) => Math.max(m, p.faction), 1);
  const players: PlayerState[] = [];
  for (let f = 0; f <= maxFaction; f++) {
    const match = active.find((p) => p.faction === f);
    players.push(createPlayer(f as FactionId, match ? match.name : `Slot ${f + 1}`));
  }
  state.players = players;

  // Fisher-Yates shuffle starting location indices so spawns are always random
  const indices = Array.from({ length: mapDef.cornerStarts.length }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }

  for (let i = 0; i < active.length; i++) {
    const p = active[i];
    const site = mapDef.cornerStarts[indices[i % indices.length]];
    const cmd = spawnBuilding(state, p.faction, 'command', site.x, site.y, true);
    const inX = -site.dirX;
    const inY = -site.dirY;
    cmd.rallyX = clamp(site.x + inX * 220, 60, state.width - 60);
    cmd.rallyY = clamp(site.y + inY * 220, 60, state.height - 60);

    const cornerOres = state.resources
      .filter((r) => r.kind === 'ore' && distSq(r.x, r.y, cmd.x, cmd.y) < 520 * 520)
      .sort((a, b) => distSq(a.x, a.y, cmd.x, cmd.y) - distSq(b.x, b.y, cmd.x, cmd.y))
      .slice(0, 5);

    let dirX = inX;
    let dirY = inY;
    let oreDist = 300;
    if (cornerOres.length > 0) {
      let cx = 0;
      let cy = 0;
      for (const ore of cornerOres) {
        cx += ore.x;
        cy += ore.y;
      }
      cx /= cornerOres.length;
      cy /= cornerOres.length;
      const dx = cx - cmd.x;
      const dy = cy - cmd.y;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dirX = dx / len;
        dirY = dy / len;
        oreDist = len;
      }
    }

    const perpX = -dirY;
    const perpY = dirX;
    const cmdRad = BUILDING_SPECS.command.radius;
    const workerRad = UNIT_SPECS.worker.radius;
    const rowDist = Math.min(cmdRad + workerRad + 12, Math.max(cmdRad + workerRad + 4, oreDist * 0.5));
    const spacing = workerRad * 2 + 4;
    const faceAng = Math.atan2(dirY, dirX);

    const orderedOres = [...cornerOres].sort(
      (a, b) =>
        (a.x - cmd.x) * perpX + (a.y - cmd.y) * perpY -
        ((b.x - cmd.x) * perpX + (b.y - cmd.y) * perpY)
    );

    const count = 5;
    for (let wi = 0; wi < count; wi++) {
      const offset = (wi - (count - 1) / 2) * spacing;
      const wx = cmd.x + dirX * rowDist + perpX * offset;
      const wy = cmd.y + dirY * rowDist + perpY * offset;
      const w = spawnUnit(state, p.faction, 'worker', wx, wy);
      w.angle = faceAng;
      if (orderedOres.length > 0) {
        assignGather(state, w, orderedOres[wi % orderedOres.length].id);
      }
    }
  }

  recomputeSupply(state);
  return state;
}

export function spawnUnit(
  state: GameState,
  faction: FactionId,
  kind: UnitKind,
  x: number,
  y: number
): Unit {
  const spec = UNIT_SPECS[kind];
  const u: Unit = {
    id: state.nextId++,
    faction,
    kind,
    x: clamp(x, spec.radius + 16, state.width - spec.radius - 16),
    y: clamp(y, spec.radius + 16, state.height - spec.radius - 16),
    vx: 0,
    vy: 0,
    angle: faction === 0 ? -Math.PI / 4 : (Math.PI * 3) / 4,
    turretAngle: faction === 0 ? -Math.PI / 4 : (Math.PI * 3) / 4,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    order: 'idle',
    targetX: x,
    targetY: y,
    targetId: null,
    patrolA: null,
    patrolB: null,
    patrolForward: true,
    carryKind: null,
    carryAmount: 0,
    mineProgress: 0,
    cooldownTimer: 0,
    hitFlash: 0,
    recoil: 0,
    moveDist: 0,
    lastResourceId: null,
    resumeGatherResourceId: null,
    isMining: false,
    isWorking: false,
    specialTimer: 0,
    specialCooldown: 0,
    siegeMode: 'mobile',
    siegeTransformTimer: 0,
    truckMode: 'transit',
    truckTargetMode: null,
    truckTransformTimer: 0,
    truckOre: 0,
    truckGas: 0,
    truckLoads: 0,
    truckDeployX: null,
    truckDeployY: null,
    truckAutoCycle: false,
    stuckTimer: 0,
    floatTimer: 0,
    lastCheckX: x,
    lastCheckY: y,
    followTargetId: null,
    followLastX: x,
    followLastY: y,
    repairThenFollowId: null,
    autoRepairing: false,
    respondPos: null,
    respondTimer: 0,
    queuedOrder: null,
    cargoUnits: kind === 'transport' ? [] : undefined,
    loadTargetId: null,
    kills: 0,
  };
  state.units.push(u);
  return u;
}

export function spawnBuilding(
  state: GameState,
  faction: FactionId,
  kind: BuildingKind,
  x: number,
  y: number,
  complete: boolean
): Building {
  const spec = BUILDING_SPECS[kind];
  const b: Building = {
    id: state.nextId++,
    faction,
    kind,
    x: clamp(x, spec.radius + 24, state.width - spec.radius - 24),
    y: clamp(y, spec.radius + 24, state.height - spec.radius - 24),
    hp: complete ? spec.maxHp : Math.max(15, Math.round(spec.maxHp * 0.15)),
    maxHp: spec.maxHp,
    buildProgress: complete ? 1 : 0.05,
    complete,
    rallyX: clamp(x + (faction === 0 ? spec.radius + 54 : -(spec.radius + 54)), 60, state.width - 60),
    rallyY: clamp(y + (faction === 0 ? -36 : 36), 60, state.height - 60),
    rallyTargetUnitId: null,
    queue: [],
    turretAngle: faction === 0 ? -Math.PI / 4 : (Math.PI * 3) / 4,
    cooldownTimer: 0,
    hitFlash: 0,
    researchKind: null,
    researchLevel: 0,
    researchProgress: 0,
    researchDuration: 0,
    scanCooldown: 0,
    kills: 0,
  };
  state.buildings.push(b);
  state.obstacleVersion = (state.obstacleVersion ?? 0) + 1;
  return b;
}

export function recomputeSupply(state: GameState): void {
  for (let f = 0; f < state.players.length; f++) {
    const faction = f as FactionId;
    let used = 0;
    let cap = 0;
    for (const u of state.units) {
      if (u.faction === faction) {
        used += UNIT_SPECS[u.kind].supply;
        if (u.cargoUnits && u.cargoUnits.length > 0) {
          for (const p of u.cargoUnits) {
            used += UNIT_SPECS[p.kind].supply;
          }
        }
      }
    }
    for (const b of state.buildings) {
      if (b.faction === faction && b.complete) {
        cap += BUILDING_SPECS[b.kind].supplyBonus;
      }
    }
    state.players[faction].supplyUsed = used;
    state.players[faction].supplyCap = Math.min(MAX_SUPPLY_CAP, cap);
  }
}

export function canPlaceBuilding(
  state: GameState,
  kind: BuildingKind,
  x: number,
  y: number
): boolean {
  const spec = BUILDING_SPECS[kind];
  const pad = spec.radius + 20;
  if (x < pad || y < pad || x > state.width - pad || y > state.height - pad) {
    return false;
  }
  for (const b of state.buildings) {
    const minDist = spec.radius + BUILDING_SPECS[b.kind].radius + 14;
    if (distSq(x, y, b.x, b.y) < minDist * minDist) return false;
  }
  for (const r of state.resources) {
    if (r.amount <= 0) continue;
    const minDist = kind === 'command' ? CC_MIN_RESOURCE_DIST : spec.radius + r.radius + 16;
    if (distSq(x, y, r.x, r.y) < minDist * minDist) return false;
  }
  for (const o of state.obstacles) {
    const rad = Math.max(o.rx, o.ry);
    const minDist = spec.radius + rad + 8;
    if (distSq(x, y, o.x, o.y) < minDist * minDist) return false;
  }
  if (isPointInRiver(state, x, y, spec.radius + 10)) {
    return false;
  }
  if (isPointOnBridge(state, x, y, spec.radius + 10)) {
    return false;
  }
  if (!isFootprintElevationValid(state, x, y, spec.radius)) {
    return false;
  }
  if (isPointBlockedByTree(state, kind, x, y)) {
    return false;
  }
  for (const u of state.units) {
    // Reject overlapping non-movable units (e.g., deployed/transforming Transport Trucks)
    if (u.kind === 'truck' && u.truckMode !== 'transit') {
      const minDist = spec.radius + UNIT_SPECS[u.kind].radius + 10;
      if (distSq(x, y, u.x, u.y) < minDist * minDist) return false;
    }
  }
  return true;
}

export function isPointTooCloseToResourceForCC(state: GameState, x: number, y: number): boolean {
  const minDistSq = CC_MIN_RESOURCE_DIST * CC_MIN_RESOURCE_DIST;
  for (const r of state.resources) {
    if (r.amount <= 0) continue;
    if (distSq(x, y, r.x, r.y) < minDistSq) return true;
  }
  return false;
}

export function isUnitInTreeCover(state: GameState, u: Unit): boolean {
  if (UNIT_SPECS[u.kind].isFlying) return false;
  for (const t of state.trees) {
    const r = t.radius + TREE_COVER_PAD;
    if (distSq(u.x, u.y, t.x, t.y) <= r * r) return true;
  }
  return false;
}

export function isSiegeUnitDeployed(u: Unit): boolean {
  return u.siegeMode === 'siege' || u.siegeMode === 'transformingToSiege';
}

export function selectSameTypeInView(
  units: Unit[],
  faction: FactionId,
  kind: UnitKind,
  viewMinX: number,
  viewMinY: number,
  viewMaxX: number,
  viewMaxY: number,
  matchSieged?: boolean
): number[] {
  const ids: number[] = [];
  for (const u of units) {
    if (u.faction !== faction || u.kind !== kind) continue;
    if (kind === 'siege' && matchSieged !== undefined && isSiegeUnitDeployed(u) !== matchSieged) {
      continue;
    }
    if (u.x >= viewMinX && u.x <= viewMaxX && u.y >= viewMinY && u.y <= viewMaxY) {
      ids.push(u.id);
    }
  }
  return ids;
}

export function selectSameBuildingsInView(
  buildings: Building[],
  faction: FactionId,
  kind: BuildingKind,
  viewMinX: number,
  viewMinY: number,
  viewMaxX: number,
  viewMaxY: number
): number[] {
  const ids: number[] = [];
  for (const b of buildings) {
    if (b.faction !== faction || b.kind !== kind || !b.complete) continue;
    if (b.x >= viewMinX && b.x <= viewMaxX && b.y >= viewMinY && b.y <= viewMaxY) {
      ids.push(b.id);
    }
  }
  return ids;
}

export function getUnitEffectiveRange(u: Unit): number {
  const base = UNIT_SPECS[u.kind].range;
  if (u.kind === 'buggy' && u.specialTimer > 0) return base * BUGGY_SPECIAL_RANGE_MULT;
  if (u.kind === 'siege' && u.siegeMode === 'siege') return base * SIEGE_RANGE_MULT;
  return base;
}

export function getUnitEffectiveSight(u: Unit): number {
  const base = UNIT_SPECS[u.kind].sight;
  if (u.kind === 'siege' && u.siegeMode === 'siege') return base * SIEGE_SIGHT_MULT;
  return base;
}

export function getUnitEffectiveDamage(state: GameState, u: Unit): number {
  const player = state.players[u.faction];
  const atkLvl = UNIT_SPECS[u.kind].isFlying ? player.airAttackLevel : player.attackLevel;
  const base = UNIT_SPECS[u.kind].damage + atkLvl * UNIT_ATK_BONUS_PER_LVL[u.kind];
  if (u.kind === 'siege' && u.siegeMode === 'siege') return base * SIEGE_DAMAGE_MULT;
  return base;
}

/** Finds safe walkable unload spots radiating around (cx, cy) so unloaded ground units never land in water/cliffs. */
export function findSafeUnloadSpots(
  state: GameState,
  cx: number,
  cy: number,
  passengers: ReadonlyArray<Unit>
): Array<{ x: number; y: number }> | null {
  const spots: Array<{ x: number; y: number }> = [];
  const used: Array<{ x: number; y: number; r: number }> = [];
  const rings = [0, 34, 62, 92, 124, 156];
  for (const p of passengers) {
    const r = UNIT_SPECS[p.kind].radius;
    let found: { x: number; y: number } | null = null;
    for (const ringR of rings) {
      const steps = ringR === 0 ? 1 : Math.max(8, Math.round((Math.PI * 2 * ringR) / 28));
      for (let i = 0; i < steps; i++) {
        const ang = (i / steps) * Math.PI * 2;
        const px = clamp(cx + Math.cos(ang) * ringR, r + 16, state.width - r - 16);
        const py = clamp(cy + Math.sin(ang) * ringR, r + 16, state.height - r - 16);
        if (!isWalkablePoint(state, px, py, r)) continue;
        let overlaps = false;
        for (const u of used) {
          if (Math.hypot(px - u.x, py - u.y) < r + u.r + 3) {
            overlaps = true;
            break;
          }
        }
        if (!overlaps) {
          found = { x: px, y: py };
          break;
        }
      }
      if (found) break;
    }
    if (!found) {
      // Allow slight soft stack only if center area had at least one walkable spot
      if (spots.length > 0) {
        const fallback = spots[0];
        found = { x: fallback.x, y: fallback.y };
      } else {
        return null;
      }
    }
    spots.push(found);
    used.push({ x: found.x, y: found.y, r });
  }
  return spots;
}

export function performTransportUnload(
  state: GameState,
  transport: Unit,
  events: FxEvent[],
  newlyUnloaded?: Unit[]
): boolean {
  const cargo = transport.cargoUnits;
  if (!cargo || cargo.length === 0) return false;
  const spots = findSafeUnloadSpots(state, transport.x, transport.y, cargo);
  if (!spots) {
    events.push({
      type: 'error',
      x: transport.x,
      y: transport.y,
      text: 'Move transport over clear ground to unload',
      sound: 'error',
    });
    return false;
  }
  for (let i = 0; i < cargo.length; i++) {
    const p = cargo[i];
    const sp = spots[i];
    p.x = sp.x;
    p.y = sp.y;
    p.vx = 0;
    p.vy = 0;
    p.order = 'idle';
    p.targetId = null;
    p.loadTargetId = null;
    p.targetX = sp.x;
    p.targetY = sp.y;
    p.stuckTimer = 0;
    p.lastCheckX = sp.x;
    p.lastCheckY = sp.y;
    clearUnitPath(p);
    if (newlyUnloaded) {
      newlyUnloaded.push(p);
    } else {
      state.units.push(p);
    }
  }
  transport.cargoUnits = [];
  events.push({
    type: 'orderPing',
    x: transport.x,
    y: transport.y,
    color: '#fb923c',
    sound: 'ready',
  });
  return true;
}

export function isPointVisibleToFaction(
  state: GameState,
  faction: FactionId,
  x: number,
  y: number
): boolean {
  for (const scan of state.satScans) {
    if (scan.faction === faction && scan.timer > 0) {
      if (distSq(x, y, scan.x, scan.y) <= scan.radius * scan.radius) return true;
    }
  }
  for (const b of state.buildings) {
    if (b.faction !== faction) continue;
    const baseSight =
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
    const sight = b.complete ? baseSight : baseSight * 0.72;
    if (distSq(x, y, b.x, b.y) <= sight * sight) return true;
  }
  for (const u of state.units) {
    if (u.faction !== faction) continue;
    const sight = getUnitEffectiveSight(u);
    if (distSq(x, y, u.x, u.y) <= sight * sight) return true;
  }
  return false;
}

function findUnit(state: GameState, id: number): Unit | undefined {
  return state.units.find((u) => u.id === id);
}

function findBuilding(state: GameState, id: number): Building | undefined {
  return state.buildings.find((b) => b.id === id);
}

function findResource(state: GameState, id: number): ResourceNode | undefined {
  return state.resources.find((r) => r.id === id);
}

function findNearestCommand(state: GameState, faction: FactionId, x: number, y: number): Building | undefined {
  let best: Building | undefined;
  let bestD = Infinity;
  for (const b of state.buildings) {
    if (b.faction !== faction || b.kind !== 'command' || !b.complete) continue;
    const d = distSq(x, y, b.x, b.y);
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

type DropoffTarget =
  | { kind: 'building'; entity: Building; radius: number }
  | { kind: 'truck'; entity: Unit; radius: number };

export function getNearestExteriorPoint(
  fromX: number,
  fromY: number,
  cx: number,
  cy: number,
  targetRadius: number,
  unitRadius: number,
  pad = 6
): { x: number; y: number } {
  const dx = fromX - cx;
  const dy = fromY - cy;
  const d = Math.hypot(dx, dy);
  const edgeDist = targetRadius + unitRadius + pad;
  if (d < 0.001) {
    return { x: cx + edgeDist, y: cy };
  }
  return {
    x: cx + (dx / d) * edgeDist,
    y: cy + (dy / d) * edgeDist,
  };
}

export function isMinerFloatingOrder(u: Unit): boolean {
  return u.kind === 'worker' && (u.order === 'gather' || u.order === 'returnResource');
}

function findBestDropoff(
  state: GameState,
  faction: FactionId,
  x: number,
  y: number
): DropoffTarget | undefined {
  let best: DropoffTarget | undefined;
  let bestEdgeD = Infinity;

  for (const b of state.buildings) {
    if (b.faction !== faction || b.kind !== 'command' || !b.complete) continue;
    const rad = BUILDING_SPECS[b.kind].radius;
    const edgeD = Math.max(0, Math.hypot(x - b.x, y - b.y) - rad);
    if (edgeD < bestEdgeD) {
      bestEdgeD = edgeD;
      best = { kind: 'building', entity: b, radius: rad };
    }
  }

  for (const u of state.units) {
    if (
      u.faction !== faction ||
      u.kind !== 'truck' ||
      u.truckMode !== 'collection' ||
      u.truckLoads >= TRUCK_MAX_LOADS
    ) {
      continue;
    }
    const rad = UNIT_SPECS.truck.radius;
    const edgeD = Math.max(0, Math.hypot(x - u.x, y - u.y) - rad);
    if (edgeD < bestEdgeD) {
      bestEdgeD = edgeD;
      best = { kind: 'truck', entity: u, radius: rad };
    }
  }

  return best;
}

function unloadTruckCargo(state: GameState, truck: Unit, events: FxEvent[]): void {
  if (truck.truckOre > 0) {
    state.players[truck.faction].ore += truck.truckOre;
    state.players[truck.faction].oreCollected += truck.truckOre;
    events.push({
      type: 'oreDrop',
      x: truck.x - 10,
      y: truck.y - 16,
      text: `+${truck.truckOre}`,
      color: '#f5c85a',
      faction: truck.faction,
    });
  }
  if (truck.truckGas > 0) {
    state.players[truck.faction].gas += truck.truckGas;
    state.players[truck.faction].gasCollected += truck.truckGas;
    events.push({
      type: 'gasDrop',
      x: truck.x + 12,
      y: truck.y - 16,
      text: `+${truck.truckGas}`,
      color: '#2dd4bf',
      faction: truck.faction,
    });
  }
  truck.truckOre = 0;
  truck.truckGas = 0;
  truck.truckLoads = 0;
}

function findNearestResource(
  state: GameState,
  kind: ResourceKind,
  x: number,
  y: number
): ResourceNode | undefined {
  let best: ResourceNode | undefined;
  let bestD = Infinity;
  for (const r of state.resources) {
    if (r.kind !== kind || r.amount <= 0) continue;
    const d = distSq(x, y, r.x, r.y);
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

/** Counts workers assigned to gather/return from a resource node. */
export function countAssignedGatherers(
  state: GameState,
  resourceId: number,
  faction?: FactionId,
  excludeUnitId?: number
): number {
  let count = 0;
  for (const u of state.units) {
    if (u.kind !== 'worker' || u.id === excludeUnitId) continue;
    if (faction !== undefined && u.faction !== faction) continue;
    if (
      (u.order === 'gather' && u.targetId === resourceId) ||
      (u.order === 'returnResource' && u.lastResourceId === resourceId)
    ) {
      count++;
    }
  }
  return count;
}

/** Counts workers currently touching & actively mining a resource node. */
export function countActivelyMining(
  state: GameState,
  resourceId: number,
  excludeUnitId?: number
): number {
  let count = 0;
  for (const u of state.units) {
    if (u.kind !== 'worker' || u.id === excludeUnitId) continue;
    if (u.order === 'gather' && u.targetId === resourceId && u.isMining) {
      count++;
    }
  }
  return count;
}

/**
 * Finds the best non-depleted resource node of `kind` with fewer than `maxPerNode`
 * assigned workers. Strongly prefers nodes within 480px of an owned completed Command Center.
 */
export function findBestUnderSaturatedResource(
  state: GameState,
  faction: FactionId,
  kind: ResourceKind,
  x: number,
  y: number,
  maxPerNode?: number,
  excludeUnitId?: number
): ResourceNode | undefined {
  const cap = maxPerNode ?? getMaxWorkersForResource(kind);
  const myCcs = state.buildings.filter(
    (b) => b.faction === faction && b.kind === 'command' && b.complete
  );
  let bestNearCc: ResourceNode | undefined;
  let bestNearCcScore = Infinity;
  let bestAny: ResourceNode | undefined;
  let bestAnyScore = Infinity;

  for (const r of state.resources) {
    if (r.kind !== kind || r.amount <= 0) continue;
    const assigned = countAssignedGatherers(state, r.id, faction, excludeUnitId);
    if (assigned >= cap) continue;
    const d = Math.hypot(x - r.x, y - r.y);
    // Slight preference for empty nodes over 1-worker nodes at equal distance
    const score = d + assigned * 90;
    if (score < bestAnyScore) {
      bestAnyScore = score;
      bestAny = r;
    }
    if (myCcs.some((cc) => distSq(cc.x, cc.y, r.x, r.y) <= 480 * 480)) {
      if (score < bestNearCcScore) {
        bestNearCcScore = score;
        bestNearCc = r;
      }
    }
  }
  return bestNearCc ?? bestAny;
}

function assignGather(state: GameState, u: Unit, resourceId: number): void {
  const res = findResource(state, resourceId);
  if (!res || res.amount <= 0) return;
  u.lastResourceId = res.id;
  u.targetId = res.id;
  u.targetX = res.x;
  u.targetY = res.y;
  u.isMining = false;
  u.isWorking = false;
  u.mineProgress = 0;
  if (u.carryAmount > 0) {
    u.order = 'returnResource';
  } else {
    u.order = 'gather';
  }
}

/** True while a worker is assigned to construct an existing incomplete friendly building. */
export function isWorkerLockedBuilding(state: GameState, u: Unit): boolean {
  if (u.kind !== 'worker' || u.order !== 'build' || u.targetId === null) return false;
  const b = findBuilding(state, u.targetId);
  return !!b && b.faction === u.faction && !b.complete;
}

function captureMiningResume(u: Unit): void {
  if (u.order === 'gather') {
    u.resumeGatherResourceId = u.targetId ?? u.lastResourceId;
  } else if (u.order === 'returnResource') {
    u.resumeGatherResourceId = u.lastResourceId;
  } else if (u.order === 'repair' && u.resumeGatherResourceId !== null) {
    // Preserve original mining node when chaining repair/build tasks
    return;
  } else {
    u.resumeGatherResourceId = null;
  }
}

function clearUnitPath(u: Unit): void {
  u.waypoints = undefined;
  u.pathGoalKey = undefined;
  u.pathRecalcTimer = 0;
  u.pathObstacleVersion = undefined;
  u.pathBestGoalDist = undefined;
}

/** True while a Siege Walker is actively transforming back into mobile mode. */
export function isSiegeUnsieging(u: Unit): boolean {
  return u.kind === 'siege' && u.siegeMode === 'transformingToMobile';
}

function queueWorkerOrder(
  u: Unit,
  order: QueuedWorkerOrder,
  events: FxEvent[]
): void {
  u.queuedOrder = order;
  // Queuing a new command explicitly replaces any pending return-to-mining task
  u.resumeGatherResourceId = null;
  events.push({
    type: 'orderPing',
    x: order.x ?? u.x,
    y: order.y ?? u.y,
    color: '#a78bfa',
    sound: 'click',
  });
}

function executeQueuedWorkerOrder(
  state: GameState,
  u: Unit,
  events: FxEvent[]
): boolean {
  const q = u.queuedOrder;
  if (!q) return false;
  u.queuedOrder = null;
  u.resumeGatherResourceId = null;
  clearUnitPath(u);

  switch (q.type) {
    case 'move':
      if (q.x !== undefined && q.y !== undefined) {
        u.order = 'move';
        u.targetX = clamp(q.x, 28, state.width - 28);
        u.targetY = clamp(q.y, 28, state.height - 28);
        u.targetId = null;
        return true;
      }
      return false;
    case 'attackMove':
      if (q.x !== undefined && q.y !== undefined) {
        u.order =
          u.kind === 'worker' || u.kind === 'truck' || UNIT_SPECS[u.kind].damage <= 0
            ? 'move'
            : 'attackMove';
        u.targetX = clamp(q.x, 28, state.width - 28);
        u.targetY = clamp(q.y, 28, state.height - 28);
        u.targetId = null;
        return true;
      }
      return false;
    case 'special':
      return applyCommand(state, u.faction, { type: 'special', unitIds: [u.id], kind: u.kind }, events);
    case 'hold':
      u.order = 'hold';
      u.vx = 0;
      u.vy = 0;
      u.targetId = null;
      return true;
    case 'patrol':
      if (q.x !== undefined && q.y !== undefined) {
        u.order = 'patrol';
        u.patrolA = { x: u.x, y: u.y };
        u.patrolB = {
          x: clamp(q.x, 32, state.width - 32),
          y: clamp(q.y, 32, state.height - 32),
        };
        u.patrolForward = true;
        u.targetX = u.patrolB.x;
        u.targetY = u.patrolB.y;
        u.targetId = null;
        return true;
      }
      return false;
    case 'follow':
      if (q.targetId !== undefined) {
        return applyCommand(state, u.faction, { type: 'follow', unitIds: [u.id], targetId: q.targetId }, events);
      }
      return false;
    case 'gather':
      if (q.resourceId !== undefined) {
        const res = findResource(state, q.resourceId);
        if (res && res.amount > 0) {
          assignGather(state, u, res.id);
          return true;
        }
      }
      return false;
    case 'repair':
      if (q.targetId !== undefined) {
        return applyCommand(state, u.faction, { type: 'repair', unitIds: [u.id], targetId: q.targetId }, events);
      }
      return false;
    case 'attackTarget':
      if (q.targetId !== undefined) {
        return applyCommand(state, u.faction, { type: 'attackTarget', unitIds: [u.id], targetId: q.targetId }, events);
      }
      return false;
    default:
      return false;
  }
}

function resumeWorkerMining(state: GameState, u: Unit): boolean {
  const resumeId = u.resumeGatherResourceId;
  u.resumeGatherResourceId = null;
  if (resumeId === null) return false;
  if (u.carryKind && u.carryAmount > 0) {
    u.lastResourceId = resumeId;
    u.order = 'returnResource';
    u.targetId = null;
    u.isWorking = false;
    u.isMining = false;
    clearUnitPath(u);
    return true;
  }
  const res = findResource(state, resumeId);
  if (res && res.amount > 0) {
    assignGather(state, u, res.id);
    clearUnitPath(u);
    return true;
  }
  if (res) {
    const nextNode = findNearestResource(state, res.kind, u.x, u.y);
    if (nextNode) {
      assignGather(state, u, nextNode.id);
      clearUnitPath(u);
      return true;
    }
  }
  return false;
}

export function applyCommand(
  state: GameState,
  faction: FactionId,
  cmd: PlayerCommand,
  events: FxEvent[] = []
): boolean {
  if (state.finished) return false;
  const player = state.players[faction];

  switch (cmd.type) {
    case 'move': {
      const queuedWorkers: Unit[] = [];
      const units = cmd.unitIds
        .map((id) => findUnit(state, id))
        .filter((u): u is Unit => {
          if (!u || u.faction !== faction) return false;
          if (isWorkerLockedBuilding(state, u) || isSiegeUnsieging(u)) {
            queuedWorkers.push(u);
            return false;
          }
          return (
            (u.kind !== 'truck' || u.truckMode === 'transit') &&
            (u.kind !== 'siege' || u.siegeMode === 'mobile')
          );
        });
      queuedWorkers.forEach((w) => queueWorkerOrder(w, { type: 'move', x: cmd.x, y: cmd.y }, events));
      if (units.length === 0) return queuedWorkers.length > 0;
      const cols = Math.ceil(Math.sqrt(units.length));
      const spacing = 36;
      units.forEach((u, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const ox = (col - (cols - 1) / 2) * spacing;
        const oy = (row - (Math.ceil(units.length / cols) - 1) / 2) * spacing;
        u.order = 'move';
        u.targetX = clamp(cmd.x + ox, 28, state.width - 28);
        u.targetY = clamp(cmd.y + oy, 28, state.height - 28);
        u.targetId = null;
        u.patrolA = null;
        u.patrolB = null;
        u.isMining = false;
        u.isWorking = false;
        u.followTargetId = null;
        u.repairThenFollowId = null;
        u.resumeGatherResourceId = null;
        u.queuedOrder = null;
        u.respondPos = null;
        u.respondTimer = 0;
        clearUnitPath(u);
        if (u.kind === 'truck') u.truckAutoCycle = false;
      });
      events.push({ type: 'orderPing', x: cmd.x, y: cmd.y, color: '#38bdf8', sound: 'move' });
      events.push({ type: 'terrainX', x: cmd.x, y: cmd.y, color: '#38bdf8', faction });
      return true;
    }

    case 'attackMove': {
      const queuedWorkers: Unit[] = [];
      const units = cmd.unitIds
        .map((id) => findUnit(state, id))
        .filter((u): u is Unit => {
          if (!u || u.faction !== faction) return false;
          if (isWorkerLockedBuilding(state, u) || isSiegeUnsieging(u)) {
            queuedWorkers.push(u);
            return false;
          }
          return (
            (u.kind !== 'truck' || u.truckMode === 'transit') &&
            (u.kind !== 'siege' || u.siegeMode === 'mobile')
          );
        });
      queuedWorkers.forEach((w) => queueWorkerOrder(w, { type: 'attackMove', x: cmd.x, y: cmd.y }, events));
      if (units.length === 0) return queuedWorkers.length > 0;
      const cols = Math.ceil(Math.sqrt(units.length));
      const spacing = 40;
      units.forEach((u, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const ox = (col - (cols - 1) / 2) * spacing;
        const oy = (row - (Math.ceil(units.length / cols) - 1) / 2) * spacing;
        // Overlapping command rule: workers, trucks, and unarmed drones gracefully MOVE when attack-move is issued to a mixed squad!
        u.order =
          u.kind === 'worker' || u.kind === 'truck' || UNIT_SPECS[u.kind].damage <= 0
            ? 'move'
            : 'attackMove';
        u.targetX = clamp(cmd.x + ox, 28, state.width - 28);
        u.targetY = clamp(cmd.y + oy, 28, state.height - 28);
        u.targetId = null;
        u.patrolA = null;
        u.patrolB = null;
        u.isMining = false;
        u.isWorking = false;
        u.followTargetId = null;
        u.repairThenFollowId = null;
        u.resumeGatherResourceId = null;
        u.queuedOrder = null;
        u.respondPos = null;
        u.respondTimer = 0;
        clearUnitPath(u);
        if (u.kind === 'truck') u.truckAutoCycle = false;
      });
      events.push({ type: 'orderPing', x: cmd.x, y: cmd.y, color: '#ef4444', sound: 'attack' });
      events.push({ type: 'terrainX', x: cmd.x, y: cmd.y, color: '#ef4444', faction });
      return true;
    }

    case 'special': {
      const units = cmd.unitIds
        .map((id) => findUnit(state, id))
        .filter((u): u is Unit => !!u && u.faction === faction && (!cmd.kind || u.kind === cmd.kind));
      let activated = 0;
      let lockedCount = 0;
      for (const u of units) {
        const spec = SPECIAL_ABILITIES[u.kind];
        if (!spec) continue;
        // Require research at Adv. Research Center before activating special abilities.
        // Allow already-deployed siege walkers to un-siege safely.
        const reqResearch = UNIT_TO_SPECIAL_RESEARCH[u.kind];
        const isAlreadySieged =
          u.kind === 'siege' && (u.siegeMode === 'siege' || u.siegeMode === 'transformingToMobile');
        if (reqResearch && !player.unlockedSpecials[reqResearch] && !isAlreadySieged) {
          lockedCount += 1;
          continue;
        }
        if (u.kind === 'siege') {
          if (u.siegeMode === 'transformingToMobile') {
            queueWorkerOrder(u, { type: 'special', x: u.x, y: u.y }, events);
            activated += 1;
            continue;
          }
          if (u.siegeMode === 'transformingToSiege') continue;
          u.siegeMode = u.siegeMode === 'siege' ? 'transformingToMobile' : 'transformingToSiege';
          u.siegeTransformTimer = SIEGE_TRANSFORM_TIME;
          u.vx = 0;
          u.vy = 0;
          u.order = 'idle';
          u.targetId = null;
          u.queuedOrder = null;
          activated += 1;
          events.push({
            type: 'orderPing',
            x: u.x,
            y: u.y,
            color: '#f59e0b',
            sound: 'siegeTransform',
          });
          continue;
        }
        if (u.specialCooldown > 0) continue;
        u.specialTimer = spec.duration;
        u.specialCooldown = spec.cooldown;
        activated += 1;
        events.push({
          type: 'orderPing',
          x: u.x,
          y: u.y,
          color: u.kind === 'tank' ? '#38bdf8' : u.kind === 'transport' ? '#fb923c' : '#c084fc',
          sound: u.kind === 'tank' ? 'reactiveArmor' : 'ready',
        });
      }
      if (activated === 0) {
        events.push({
          type: 'error',
          x: 0,
          y: 0,
          text:
            lockedCount > 0
              ? 'Research at Adv. Research Center first'
              : 'Special ability recharging',
          sound: 'error',
        });
        return false;
      }
      return true;
    }

    case 'patrol': {
      const queuedWorkers: Unit[] = [];
      const units = cmd.unitIds
        .map((id) => findUnit(state, id))
        .filter((u): u is Unit => {
          if (!u || u.faction !== faction) return false;
          if (isWorkerLockedBuilding(state, u) || isSiegeUnsieging(u)) {
            queuedWorkers.push(u);
            return false;
          }
          return u.kind !== 'truck' && (u.kind !== 'siege' || u.siegeMode === 'mobile');
        });
      queuedWorkers.forEach((w) => queueWorkerOrder(w, { type: 'patrol', x: cmd.x, y: cmd.y }, events));
      if (units.length === 0) return queuedWorkers.length > 0;
      units.forEach((u) => {
        u.order = 'patrol';
        u.patrolA = { x: u.x, y: u.y };
        u.patrolB = {
          x: clamp(cmd.x, 32, state.width - 32),
          y: clamp(cmd.y, 32, state.height - 32),
        };
        u.patrolForward = true;
        u.targetX = u.patrolB.x;
        u.targetY = u.patrolB.y;
        u.targetId = null;
        u.isMining = false;
        u.isWorking = false;
        u.followTargetId = null;
        u.repairThenFollowId = null;
        u.resumeGatherResourceId = null;
        u.queuedOrder = null;
        u.respondPos = null;
        u.respondTimer = 0;
        clearUnitPath(u);
      });
      events.push({ type: 'orderPing', x: cmd.x, y: cmd.y, color: '#f59e0b', sound: 'move' });
      events.push({ type: 'terrainX', x: cmd.x, y: cmd.y, color: '#f59e0b', faction });
      return true;
    }

    case 'hold': {
      const queuedWorkers: Unit[] = [];
      const units = cmd.unitIds
        .map((id) => findUnit(state, id))
        .filter((u): u is Unit => {
          if (!u || u.faction !== faction) return false;
          if (isWorkerLockedBuilding(state, u) || isSiegeUnsieging(u)) {
            queuedWorkers.push(u);
            return false;
          }
          return (
            (u.kind !== 'truck' || u.truckMode === 'transit') &&
            (u.kind !== 'siege' ||
              (u.siegeMode !== 'transformingToSiege' && u.siegeMode !== 'transformingToMobile'))
          );
        });
      queuedWorkers.forEach((w) => queueWorkerOrder(w, { type: 'hold' }, events));
      if (units.length === 0) return queuedWorkers.length > 0;
      for (const u of units) {
        u.order = 'hold';
        u.vx = 0;
        u.vy = 0;
        u.targetId = null;
        u.patrolA = null;
        u.patrolB = null;
        u.isMining = false;
        u.isWorking = false;
        u.followTargetId = null;
        u.repairThenFollowId = null;
        u.resumeGatherResourceId = null;
        u.queuedOrder = null;
        u.respondPos = null;
        u.respondTimer = 0;
        clearUnitPath(u);
        if (u.kind === 'truck') u.truckAutoCycle = false;
      }
      events.push({ type: 'orderPing', x: units[0].x, y: units[0].y, color: '#f97316', sound: 'click' });
      return true;
    }

    case 'follow': {
      const targetU = findUnit(state, cmd.targetId);
      const targetB = !targetU ? findBuilding(state, cmd.targetId) : undefined;
      const validU = targetU && targetU.faction === faction ? targetU : undefined;
      const validB = targetB && targetB.faction === faction ? targetB : undefined;
      const target = validU ?? validB;
      if (!target) return false;
      const queuedWorkers: Unit[] = [];
      const units = cmd.unitIds
        .map((id) => findUnit(state, id))
        .filter((u): u is Unit => {
          if (!u || u.faction !== faction || u.id === target.id) return false;
          if (validB && u.kind !== 'worker') return false;
          if (isWorkerLockedBuilding(state, u) || isSiegeUnsieging(u)) {
            queuedWorkers.push(u);
            return false;
          }
          return (
            (u.kind !== 'truck' || u.truckMode === 'transit') &&
            (u.kind !== 'siege' || u.siegeMode === 'mobile')
          );
        });
      queuedWorkers.forEach((w) => queueWorkerOrder(w, { type: 'follow', targetId: target.id, x: target.x, y: target.y }, events));
      if (units.length === 0) return queuedWorkers.length > 0;
      const targetDamaged = target.hp < target.maxHp;
      const targetIncomplete = Boolean(validB && !validB.complete);
      for (const u of units) {
        u.patrolA = null;
        u.patrolB = null;
        u.isMining = false;
        u.isWorking = false;
        u.autoRepairing = false;
        u.resumeGatherResourceId = null;
        u.queuedOrder = null;
        u.respondPos = null;
        u.respondTimer = 0;
        clearUnitPath(u);
        if (u.kind === 'truck') u.truckAutoCycle = false;
        if (u.kind === 'worker' && validB && targetIncomplete) {
          u.order = 'build';
          u.targetId = validB.id;
          u.targetX = validB.x;
          u.targetY = validB.y;
          u.followTargetId = validB.id;
          u.followLastX = validB.x;
          u.followLastY = validB.y;
          u.repairThenFollowId = null;
        } else if (u.kind === 'worker' && targetDamaged) {
          // Workers repair the damaged friendly unit/structure to 100% first, then leash/follow after!
          u.order = 'repair';
          u.targetId = target.id;
          u.targetX = target.x;
          u.targetY = target.y;
          u.followTargetId = target.id;
          u.followLastX = target.x;
          u.followLastY = target.y;
          u.repairThenFollowId = target.id;
        } else {
          u.order = 'follow';
          u.targetId = target.id;
          u.targetX = target.x;
          u.targetY = target.y;
          u.followTargetId = target.id;
          u.followLastX = target.x;
          u.followLastY = target.y;
          u.repairThenFollowId = null;
        }
      }
      const targetRad = validU ? UNIT_SPECS[validU.kind].radius : BUILDING_SPECS[validB!.kind].radius;
      events.push({ type: 'orderPing', x: target.x, y: target.y, color: '#22d3ee', sound: 'move' });
      events.push({
        type: 'targetLock',
        x: target.x,
        y: target.y,
        targetId: target.id,
        targetType: validU ? 'unit' : 'building',
        relation: 'friendly',
        radius: targetRad,
      });
      return true;
    }

    case 'attackTarget': {
      const enemyUnit = findUnit(state, cmd.targetId);
      const enemyBldg = findBuilding(state, cmd.targetId);
      const target = enemyUnit && enemyUnit.faction !== faction
        ? enemyUnit
        : enemyBldg && enemyBldg.faction !== faction
          ? enemyBldg
          : null;
      if (!target) return false;
      const targetIsAir = Boolean(enemyUnit && enemyUnit.faction !== faction && UNIT_SPECS[enemyUnit.kind].isFlying);
      const queuedUnits: Unit[] = [];
      const units = cmd.unitIds
        .map((id) => findUnit(state, id))
        .filter((u): u is Unit => {
          if (
            !u ||
            u.faction !== faction ||
            isWorkerLockedBuilding(state, u) ||
            u.kind === 'truck' ||
            UNIT_SPECS[u.kind].damage <= 0 ||
            (targetIsAir && !UNIT_SPECS[u.kind].canTargetAir)
          ) {
            return false;
          }
          if (isSiegeUnsieging(u)) {
            queuedUnits.push(u);
            return false;
          }
          return u.kind !== 'siege' || u.siegeMode !== 'transformingToSiege';
        });
      queuedUnits.forEach((u) =>
        queueWorkerOrder(u, { type: 'attackTarget', targetId: target.id, x: target.x, y: target.y }, events)
      );
      if (units.length === 0) {
        if (queuedUnits.length > 0) return true;
        if (targetIsAir) {
          events.push({ type: 'error', x: target.x, y: target.y, text: 'Only Recon Buggies can target air', sound: 'error' });
        }
        return false;
      }
      for (const u of units) {
        u.order = 'attackTarget';
        u.targetId = target.id;
        u.targetX = target.x;
        u.targetY = target.y;
        u.isMining = false;
        u.isWorking = false;
        u.followTargetId = null;
        u.repairThenFollowId = null;
        u.resumeGatherResourceId = null;
        u.respondPos = null;
        u.respondTimer = 0;
      }
      const targetIsUnit = Boolean(enemyUnit && enemyUnit.faction !== faction);
      const targetRad = targetIsUnit
        ? UNIT_SPECS[enemyUnit!.kind].radius
        : BUILDING_SPECS[enemyBldg!.kind].radius;
      events.push({ type: 'orderPing', x: target.x, y: target.y, color: '#ef4444', sound: 'attack' });
      events.push({
        type: 'targetLock',
        x: target.x,
        y: target.y,
        targetId: target.id,
        targetType: targetIsUnit ? 'unit' : 'building',
        relation: 'enemy',
        radius: targetRad,
      });
      return true;
    }

    case 'gather': {
      const res = findResource(state, cmd.resourceId);
      if (!res || res.amount <= 0) return false;
      const queuedWorkers: Unit[] = [];
      const workers = cmd.unitIds
        .map((id) => findUnit(state, id))
        .filter((u): u is Unit => {
          if (!u || u.faction !== faction || u.kind !== 'worker') return false;
          if (isWorkerLockedBuilding(state, u)) {
            queuedWorkers.push(u);
            return false;
          }
          return true;
        });
      queuedWorkers.forEach((w) => queueWorkerOrder(w, { type: 'gather', resourceId: res.id, x: res.x, y: res.y }, events));
      if (workers.length === 0) return queuedWorkers.length > 0;
      for (const w of workers) {
        w.followTargetId = null;
        w.repairThenFollowId = null;
        w.resumeGatherResourceId = null;
        w.queuedOrder = null;
        w.respondPos = null;
        w.respondTimer = 0;
        clearUnitPath(w);
        // Enforce per-resource worker cap (8 around 1-tile ore pile, 2 per gas vent)
        const maxForNode = getMaxWorkersForResource(res.kind);
        let targetResId = res.id;
        if (countAssignedGatherers(state, res.id, faction, w.id) >= maxForNode) {
          const alt = findBestUnderSaturatedResource(
            state,
            faction,
            res.kind,
            res.x,
            res.y,
            maxForNode,
            w.id
          );
          if (alt) targetResId = alt.id;
        }
        assignGather(state, w, targetResId);
      }
      events.push({
        type: 'orderPing',
        x: res.x,
        y: res.y,
        color: res.kind === 'ore' ? '#f5c85a' : '#2dd4bf',
        sound: 'gather',
      });
      events.push({
        type: 'targetLock',
        x: res.x,
        y: res.y,
        targetId: res.id,
        targetType: 'resource',
        relation: 'neutral',
        radius: res.radius,
      });
      return true;
    }

    case 'repair': {
      const targetU = findUnit(state, cmd.targetId);
      const targetB = findBuilding(state, cmd.targetId);
      const target =
        targetU && targetU.faction === faction
          ? targetU
          : targetB && targetB.faction === faction
            ? targetB
            : null;
      if (!target) return false;
      const queuedWorkers: Unit[] = [];
      const workers = cmd.unitIds
        .map((id) => findUnit(state, id))
        .filter((u): u is Unit => {
          if (!u || u.faction !== faction || u.kind !== 'worker' || u.id === target.id) return false;
          if (isWorkerLockedBuilding(state, u) && !(targetB && u.targetId === targetB.id)) {
            queuedWorkers.push(u);
            return false;
          }
          return true;
        });
      queuedWorkers.forEach((w) => queueWorkerOrder(w, { type: 'repair', targetId: target.id, x: target.x, y: target.y }, events));
      if (workers.length === 0) return queuedWorkers.length > 0;
      if (targetB && !targetB.complete) {
        // Single-builder rule: only 1 worker may build an incomplete structure
        const existingBuilder = state.units.find(
          (u) => u.faction === faction && u.kind === 'worker' && u.order === 'build' && u.targetId === targetB.id
        );
        if (existingBuilder && !workers.some((w) => w.id === existingBuilder.id)) {
          events.push({ type: 'error', x: targetB.x, y: targetB.y, text: 'Another worker is already building', sound: 'error' });
          return false;
        }
        let closest = workers[0];
        let bestD = distSq(closest.x, closest.y, targetB.x, targetB.y);
        for (let i = 1; i < workers.length; i++) {
          const d = distSq(workers[i].x, workers[i].y, targetB.x, targetB.y);
          if (d < bestD) {
            bestD = d;
            closest = workers[i];
          }
        }
        if (!isWorkerLockedBuilding(state, closest)) {
          captureMiningResume(closest);
        }
        closest.order = 'build';
        closest.targetId = targetB.id;
        closest.targetX = targetB.x;
        closest.targetY = targetB.y;
        closest.isMining = false;
        clearUnitPath(closest);
      } else {
        // Multi-worker repair allowed on damaged units & completed buildings
        for (const w of workers) {
          captureMiningResume(w);
          w.order = 'repair';
          w.targetId = target.id;
          w.targetX = target.x;
          w.targetY = target.y;
          w.isMining = false;
          w.autoRepairing = false;
          w.followTargetId = null;
          w.repairThenFollowId = null;
          w.queuedOrder = null;
          w.respondPos = null;
          w.respondTimer = 0;
          clearUnitPath(w);
        }
      }
      const rIsUnit = Boolean(targetU && targetU.faction === faction);
      const rRad = rIsUnit ? UNIT_SPECS[targetU!.kind].radius : BUILDING_SPECS[targetB!.kind].radius;
      events.push({ type: 'orderPing', x: target.x, y: target.y, color: '#38bdf8', sound: 'repair' });
      events.push({
        type: 'targetLock',
        x: target.x,
        y: target.y,
        targetId: target.id,
        targetType: rIsUnit ? 'unit' : 'building',
        relation: 'friendly',
        radius: rRad,
      });
      return true;
    }

    case 'stop': {
      const units = cmd.unitIds
        .map((id) => findUnit(state, id))
        .filter((u): u is Unit => !!u && u.faction === faction);
      for (const u of units) {
        if (u.kind === 'truck' && u.truckMode === 'transforming') {
          u.truckAutoCycle = false;
          continue;
        }
        u.order = 'idle';
        u.targetId = null;
        u.vx = 0;
        u.vy = 0;
        u.patrolA = null;
        u.patrolB = null;
        u.isMining = false;
        u.isWorking = false;
        u.followTargetId = null;
        u.repairThenFollowId = null;
        u.resumeGatherResourceId = null;
        u.queuedOrder = null;
        u.respondPos = null;
        u.respondTimer = 0;
        clearUnitPath(u);
        if (u.kind === 'truck') u.truckAutoCycle = false;
      }
      return units.length > 0;
    }

    case 'truckCollect': {
      // Instant deploy / switch to Collection Mode right where the truck currently stands
      const trucks = cmd.unitIds
        .map((id) => findUnit(state, id))
        .filter((u): u is Unit => !!u && u.faction === faction && u.kind === 'truck');
      if (trucks.length === 0) return false;
      for (const t of trucks) {
        t.truckMode = 'collection';
        t.truckTargetMode = null;
        t.truckTransformTimer = 0;
        t.truckDeployX = t.x;
        t.truckDeployY = t.y;
        t.targetX = t.x;
        t.targetY = t.y;
        t.truckAutoCycle = false;
        t.order = 'idle';
        t.vx = 0;
        t.vy = 0;
        clearUnitPath(t);
        events.push({ type: 'orderPing', x: t.x, y: t.y, color: '#2dd4bf', sound: 'complete' });
      }
      return true;
    }

    case 'truckTransit': {
      // Instant fold / switch back to mobile Transit Mode right where the truck currently stands
      const trucks = cmd.unitIds
        .map((id) => findUnit(state, id))
        .filter(
          (u): u is Unit =>
            !!u && u.faction === faction && u.kind === 'truck' && u.truckMode !== 'transit'
        );
      if (trucks.length === 0) return false;
      for (const t of trucks) {
        t.truckAutoCycle = false;
        t.truckMode = 'transit';
        t.truckTargetMode = null;
        t.truckTransformTimer = 0;
        t.order = 'idle';
        t.vx = 0;
        t.vy = 0;
        clearUnitPath(t);
        events.push({ type: 'orderPing', x: t.x, y: t.y, color: '#f59e0b', sound: 'click' });
      }
      return true;
    }

    case 'build': {
      const spec = BUILDING_SPECS[cmd.kind];
      const workers = cmd.unitIds
        .map((id) => findUnit(state, id))
        .filter(
          (u): u is Unit =>
            !!u && u.faction === faction && u.kind === 'worker' && !isWorkerLockedBuilding(state, u)
        );
      if (workers.length === 0) return false;
      if (cmd.kind === 'research') {
        const hasFactory = state.buildings.some(
          (fb) => fb.faction === faction && fb.kind === 'factory' && fb.complete
        );
        if (!hasFactory) {
          events.push({ type: 'error', x: cmd.x, y: cmd.y, text: 'Requires a Vehicle Factory', sound: 'error' });
          return false;
        }
      }
      if (cmd.kind === 'heliport' || cmd.kind === 'advResearch') {
        const hasFactory = state.buildings.some(
          (fb) => fb.faction === faction && fb.kind === 'factory' && fb.complete
        );
        const hasResearch = state.buildings.some(
          (fb) => fb.faction === faction && fb.kind === 'research' && fb.complete
        );
        if (!hasFactory || !hasResearch) {
          events.push({ type: 'error', x: cmd.x, y: cmd.y, text: 'Requires Factory + R&D Center', sound: 'error' });
          return false;
        }
      }
      if (player.ore < spec.costOre || player.gas < spec.costGas) {
        events.push({ type: 'error', x: cmd.x, y: cmd.y, text: 'Insufficient resources', sound: 'error' });
        return false;
      }
      if (!canPlaceBuilding(state, cmd.kind, cmd.x, cmd.y)) {
        const tooClose = cmd.kind === 'command' && isPointTooCloseToResourceForCC(state, cmd.x, cmd.y);
        const treeBlocked = isPointBlockedByTree(state, cmd.kind, cmd.x, cmd.y);
        events.push({
          type: 'error',
          x: cmd.x,
          y: cmd.y,
          text: tooClose
            ? 'Too close to ore/gas deposit'
            : treeBlocked
              ? 'Cannot build under trees'
              : 'Blocked location',
          sound: 'error',
        });
        return false;
      }
      player.ore -= spec.costOre;
      player.gas -= spec.costGas;
      const b = spawnBuilding(state, faction, cmd.kind, cmd.x, cmd.y, false);
      // Single-builder rule: assign only the 1 closest available selected worker
      let closest = workers[0];
      let bestD = distSq(closest.x, closest.y, b.x, b.y);
      for (let i = 1; i < workers.length; i++) {
        const d = distSq(workers[i].x, workers[i].y, b.x, b.y);
        if (d < bestD) {
          bestD = d;
          closest = workers[i];
        }
      }
      captureMiningResume(closest);
      closest.order = 'build';
      closest.targetId = b.id;
      closest.targetX = b.x;
      closest.targetY = b.y;
      closest.isMining = false;
      closest.isWorking = false;
      events.push({ type: 'orderPing', x: b.x, y: b.y, color: '#60a5fa', sound: 'build' });
      return true;
    }

    case 'train': {
      const candidateIds =
        cmd.buildingIds && cmd.buildingIds.length > 0 ? cmd.buildingIds : [cmd.buildingId];
      const eligible = candidateIds
        .map((id) => findBuilding(state, id))
        .filter(
          (b): b is Building =>
            !!b &&
            b.faction === faction &&
            b.complete &&
            BUILDING_SPECS[b.kind].trainable.includes(cmd.kind)
        );
      if (eligible.length === 0) return false;
      const withRoom = eligible.filter((b) => b.queue.length < MAX_QUEUE_SIZE);
      if (withRoom.length === 0) {
        events.push({ type: 'error', x: eligible[0].x, y: eligible[0].y, text: 'Queue full (max 5)', sound: 'error' });
        return false;
      }
      // Intelligently balance queues across all selected buildings (shortest queue first, then earliest completion)
      withRoom.sort((a, b) => {
        if (a.queue.length !== b.queue.length) return a.queue.length - b.queue.length;
        const remA = a.queue[0] ? a.queue[0].duration - a.queue[0].progress : 0;
        const remB = b.queue[0] ? b.queue[0].duration - b.queue[0].progress : 0;
        if (Math.abs(remA - remB) > 0.01) return remA - remB;
        return a.id - b.id;
      });
      const b = withRoom[0];
      if (cmd.kind === 'truck') {
        const hasFactory = state.buildings.some(
          (fb) => fb.faction === faction && fb.kind === 'factory' && fb.complete
        );
        if (!hasFactory) {
          events.push({ type: 'error', x: b.x, y: b.y, text: 'Requires a Vehicle Factory', sound: 'error' });
          return false;
        }
      }
      if (cmd.kind === 'transport') {
        const hasAdvResearch = state.buildings.some(
          (fb) => fb.faction === faction && fb.kind === 'advResearch' && fb.complete
        );
        if (!hasAdvResearch) {
          events.push({ type: 'error', x: b.x, y: b.y, text: 'Requires an Adv. Research Center', sound: 'error' });
          return false;
        }
      }
      const uSpec = UNIT_SPECS[cmd.kind];
      if (player.ore < uSpec.costOre || player.gas < uSpec.costGas) {
        events.push({ type: 'error', x: b.x, y: b.y, text: 'Need more resources', sound: 'error' });
        return false;
      }
      const pendingSupply = state.buildings
        .filter((fb) => fb.faction === faction)
        .reduce((tot, fb) => tot + fb.queue.reduce((acc, item) => acc + UNIT_SPECS[item.kind].supply, 0), 0);
      if (player.supplyUsed + pendingSupply + uSpec.supply > player.supplyCap) {
        events.push({ type: 'error', x: b.x, y: b.y, text: 'Build Supply Depot', sound: 'error' });
        return false;
      }
      player.ore -= uSpec.costOre;
      player.gas -= uSpec.costGas;
      b.queue.push({
        kind: cmd.kind,
        progress: 0,
        duration: uSpec.buildTime,
      });
      events.push({ type: 'select', x: b.x, y: b.y, sound: 'click' });
      return true;
    }

    case 'cancelQueue': {
      const b = findBuilding(state, cmd.buildingId);
      if (!b || b.faction !== faction) return false;
      const item = b.queue[cmd.index];
      if (!item) return false;
      const uSpec = UNIT_SPECS[item.kind];
      player.ore += uSpec.costOre;
      player.gas += uSpec.costGas;
      b.queue.splice(cmd.index, 1);
      return true;
    }

    case 'setRally': {
      const ids = cmd.buildingIds && cmd.buildingIds.length > 0 ? cmd.buildingIds : [cmd.buildingId];
      let updated = false;
      const targetUnit =
        cmd.targetUnitId !== undefined && cmd.targetUnitId !== null
          ? findUnit(state, cmd.targetUnitId)
          : undefined;
      const validTargetUnit = targetUnit && targetUnit.faction === faction ? targetUnit : null;
      const rx = validTargetUnit ? validTargetUnit.x : clamp(cmd.x, 32, state.width - 32);
      const ry = validTargetUnit ? validTargetUnit.y : clamp(cmd.y, 32, state.height - 32);
      for (const id of ids) {
        const b = findBuilding(state, id);
        if (!b || b.faction !== faction) continue;
        b.rallyX = rx;
        b.rallyY = ry;
        b.rallyTargetUnitId = validTargetUnit ? validTargetUnit.id : null;
        updated = true;
      }
      if (!updated) return false;
      events.push({
        type: 'orderPing',
        x: rx,
        y: ry,
        color: validTargetUnit ? '#22d3ee' : '#38bdf8',
        sound: 'click',
      });
      return true;
    }

    case 'upgrade': {
      const b = findBuilding(state, cmd.buildingId);
      if (!b || b.faction !== faction || !b.complete) return false;
      if (isSpecialResearchKind(cmd.upgrade)) {
        if (b.kind !== 'advResearch') return false;
        if (b.researchKind !== null) {
          events.push({ type: 'error', x: b.x, y: b.y, text: 'Adv. Research Center is busy', sound: 'error' });
          return false;
        }
        if (player.unlockedSpecials[cmd.upgrade]) {
          events.push({ type: 'error', x: b.x, y: b.y, text: 'Ability already researched', sound: 'error' });
          return false;
        }
        const alreadyResearching = state.buildings.some(
          (fb) => fb.faction === faction && fb.kind === 'advResearch' && fb.researchKind === cmd.upgrade
        );
        if (alreadyResearching) {
          events.push({ type: 'error', x: b.x, y: b.y, text: 'Research already in progress', sound: 'error' });
          return false;
        }
        const sp = SPECIAL_RESEARCH_SPECS[cmd.upgrade];
        if (player.ore < sp.ore || player.gas < sp.gas) {
          events.push({ type: 'error', x: b.x, y: b.y, text: 'Need more resources', sound: 'error' });
          return false;
        }
        player.ore -= sp.ore;
        player.gas -= sp.gas;
        b.researchKind = cmd.upgrade;
        b.researchLevel = 1;
        b.researchProgress = 0;
        b.researchDuration = sp.duration;
        events.push({ type: 'orderPing', x: b.x, y: b.y, color: sp.accent, sound: 'build' });
        return true;
      }

      if (b.kind !== 'research') return false;
      if (b.researchKind !== null) {
        events.push({ type: 'error', x: b.x, y: b.y, text: 'R&D Center is busy', sound: 'error' });
        return false;
      }
      const currentLvl =
        cmd.upgrade === 'attack'
          ? player.attackLevel
          : cmd.upgrade === 'defense'
            ? player.defenseLevel
            : cmd.upgrade === 'airAttack'
              ? player.airAttackLevel
              : player.airDefenseLevel;
      if (currentLvl >= UPGRADE_MAX_LEVEL) {
        events.push({ type: 'error', x: b.x, y: b.y, text: 'Already at max level', sound: 'error' });
        return false;
      }
      const alreadyResearching = state.buildings.some(
        (fb) => fb.faction === faction && fb.kind === 'research' && fb.researchKind === cmd.upgrade
      );
      if (alreadyResearching) {
        events.push({ type: 'error', x: b.x, y: b.y, text: 'Upgrade already in progress', sound: 'error' });
        return false;
      }
      const spec = UPGRADE_LEVEL_SPECS[currentLvl];
      if (!spec) return false;
      if (player.ore < spec.ore || player.gas < spec.gas) {
        events.push({ type: 'error', x: b.x, y: b.y, text: 'Need more resources', sound: 'error' });
        return false;
      }
      player.ore -= spec.ore;
      player.gas -= spec.gas;
      b.researchKind = cmd.upgrade;
      b.researchLevel = spec.level;
      b.researchProgress = 0;
      b.researchDuration = spec.duration;
      events.push({
        type: 'orderPing',
        x: b.x,
        y: b.y,
        color: isAirUpgradeKind(cmd.upgrade)
          ? cmd.upgrade === 'airAttack'
            ? '#fb923c'
            : '#22d3ee'
          : cmd.upgrade === 'attack'
            ? '#f97316'
            : '#38bdf8',
        sound: 'build',
      });
      return true;
    }

    case 'satScan': {
      const b = findBuilding(state, cmd.buildingId);
      if (!b || b.faction !== faction || b.kind !== 'sat' || !b.complete) return false;
      if (b.scanCooldown > 0.05) {
        events.push({ type: 'error', x: b.x, y: b.y, text: `Scan cooling down (${Math.ceil(b.scanCooldown)}s)`, sound: 'error' });
        return false;
      }
      const sx = clamp(cmd.x, 24, state.width - 24);
      const sy = clamp(cmd.y, 24, state.height - 24);
      state.satScans.push({
        id: state.nextId++,
        faction,
        x: sx,
        y: sy,
        radius: SAT_SCAN_RADIUS,
        timer: SAT_SCAN_DURATION,
        maxDuration: SAT_SCAN_DURATION,
      });
      b.scanCooldown = SAT_SCAN_COOLDOWN;
      events.push({
        type: 'satScan',
        x: sx,
        y: sy,
        scale: SAT_SCAN_RADIUS,
        faction,
        color: '#22d3ee',
        sound: 'satScan',
      });
      return true;
    }

    case 'loadTransport': {
      const transport = findUnit(state, cmd.transportId);
      if (!transport || transport.faction !== faction || transport.kind !== 'transport') return false;
      if (!transport.cargoUnits) transport.cargoUnits = [];
      let assigned = 0;
      let rejectedAir = 0;
      let rejectedFull = 0;
      let projectedUsed = getTransportCargoUsed(transport);
      for (const id of cmd.unitIds) {
        if (id === transport.id) continue;
        const u = findUnit(state, id);
        if (!u || u.faction !== faction) continue;
        const uSpec = UNIT_SPECS[u.kind];
        if (uSpec.isFlying || uSpec.cargoSize <= 0) {
          rejectedAir += 1;
          continue;
        }
        if (u.kind === 'truck' && u.truckMode !== 'transit') continue;
        if (u.kind === 'siege' && u.siegeMode !== 'mobile') continue;
        if (projectedUsed + uSpec.cargoSize > TRANSPORT_CARGO_CAPACITY) {
          rejectedFull += 1;
          continue;
        }
        projectedUsed += uSpec.cargoSize;
        u.order = 'loadTransport';
        u.loadTargetId = transport.id;
        u.targetId = transport.id;
        u.targetX = transport.x;
        u.targetY = transport.y;
        u.isMining = false;
        u.isWorking = false;
        u.followTargetId = null;
        clearUnitPath(u);
        assigned += 1;
      }
      if (assigned === 0) {
        events.push({
          type: 'error',
          x: transport.x,
          y: transport.y,
          text:
            rejectedFull > 0
              ? 'Transport cargo bay full'
              : rejectedAir > 0
                ? 'Cannot load air units'
                : 'No loadable ground units selected',
          sound: 'error',
        });
        return false;
      }
      events.push({ type: 'orderPing', x: transport.x, y: transport.y, color: '#fb923c', sound: 'click' });
      events.push({
        type: 'targetLock',
        x: transport.x,
        y: transport.y,
        targetId: transport.id,
        targetType: 'unit',
        relation: 'friendly',
        radius: UNIT_SPECS[transport.kind].radius,
      });
      return true;
    }

    case 'unloadTransport': {
      let ok = false;
      for (const id of cmd.transportIds) {
        const transport = findUnit(state, id);
        if (!transport || transport.faction !== faction || transport.kind !== 'transport') continue;
        if (!transport.cargoUnits || transport.cargoUnits.length === 0) continue;
        if (cmd.x !== undefined && cmd.y !== undefined) {
          transport.order = 'unloadTransport';
          transport.targetX = clamp(cmd.x, 40, state.width - 40);
          transport.targetY = clamp(cmd.y, 40, state.height - 40);
          transport.targetId = null;
          events.push({
            type: 'orderPing',
            x: transport.targetX,
            y: transport.targetY,
            color: '#fb923c',
            sound: 'click',
          });
          ok = true;
        } else if (performTransportUnload(state, transport, events)) {
          ok = true;
        }
      }
      return ok;
    }

    case 'toggleAutoRepair': {
      player.autoRepairEnabled = cmd.enabled;
      return true;
    }
  }
}

function findNearestEnemy(
  state: GameState,
  faction: FactionId,
  x: number,
  y: number,
  maxRange: number,
  requireVision = false,
  canTargetAir = false,
  airOnly = false
): { id: number; x: number; y: number; radius: number; isUnit: boolean } | null {
  const maxR2 = maxRange * maxRange;
  let best: { id: number; x: number; y: number; radius: number; isUnit: boolean } | null = null;
  let bestD = maxR2;

  for (const u of state.units) {
    if (u.faction === faction) continue;
    const isFlying = Boolean(UNIT_SPECS[u.kind].isFlying);
    if (airOnly && !isFlying) continue;
    if (isFlying && !canTargetAir) continue;
    const d = distSq(x, y, u.x, u.y);
    if (d < bestD) {
      if (requireVision && !isPointVisibleToFaction(state, faction, u.x, u.y)) continue;
      bestD = d;
      best = { id: u.id, x: u.x, y: u.y, radius: UNIT_SPECS[u.kind].radius, isUnit: true };
    }
  }
  if (best || airOnly) return best;

  for (const b of state.buildings) {
    if (b.faction === faction) continue;
    const rad = BUILDING_SPECS[b.kind].radius;
    const d = distSq(x, y, b.x, b.y);
    const effectiveMax = maxRange + rad;
    if (d <= effectiveMax * effectiveMax && d < bestD + rad * rad * 2) {
      if (requireVision && !isPointVisibleToFaction(state, faction, b.x, b.y)) continue;
      bestD = d;
      best = { id: b.id, x: b.x, y: b.y, radius: rad, isUnit: false };
    }
  }
  return best;
}

/**
 * Finds the most damaged friendly unit (lowest hp/maxHp, tie-break closest)
 * within `radius` that the player can afford to repair. Prioritizes the worker's
 * assigned follow target if it is damaged and in range.
 */
function findNearbyDamagedFriendlyUnit(
  state: GameState,
  worker: Unit,
  priorityFollowId: number | null,
  radius: number
): Unit | null {
  const player = state.players[worker.faction];
  const maxR2 = radius * radius;
  const canAffordUnit = (u: Unit) => {
    const aSpec = UNIT_SPECS[u.kind];
    return (player.ore > 0 || aSpec.costOre === 0) && (player.gas > 0 || aSpec.costGas === 0);
  };

  if (priorityFollowId !== null && priorityFollowId !== worker.id) {
    const fTarget = findUnit(state, priorityFollowId);
    if (
      fTarget &&
      fTarget.faction === worker.faction &&
      fTarget.hp < fTarget.maxHp &&
      distSq(worker.x, worker.y, fTarget.x, fTarget.y) <= maxR2 &&
      canAffordUnit(fTarget)
    ) {
      return fTarget;
    }
  }

  const candidates = state.units.filter(
    (ally) =>
      ally.faction === worker.faction &&
      ally.id !== worker.id &&
      ally.hp < ally.maxHp &&
      distSq(worker.x, worker.y, ally.x, ally.y) <= maxR2 &&
      canAffordUnit(ally)
  );
  return pickMostDamaged(candidates, (ally) => distSq(worker.x, worker.y, ally.x, ally.y));
}

/**
 * Finds the most damaged completed friendly structure (lowest hp/maxHp, tie-break closest)
 * within `radius` that the player can afford to repair.
 */
function findNearbyDamagedFriendlyBuilding(
  state: GameState,
  worker: Unit,
  radius: number
): Building | null {
  const player = state.players[worker.faction];
  const maxR2 = radius * radius;
  const canAffordBldg = (b: Building) => {
    const bSpec = BUILDING_SPECS[b.kind];
    return (player.ore > 0 || bSpec.costOre === 0) && (player.gas > 0 || bSpec.costGas === 0);
  };

  const candidates = state.buildings.filter(
    (b) =>
      b.faction === worker.faction &&
      b.complete &&
      b.hp < b.maxHp &&
      distSq(worker.x, worker.y, b.x, b.y) <= maxR2 &&
      canAffordBldg(b)
  );
  return pickMostDamaged(candidates, (b) => distSq(worker.x, worker.y, b.x, b.y));
}

/**
 * Resumes following `u.followTargetId` (unit or building) if still alive, or moves to its last
 * known location if destroyed. Returns true if a follow/fallback order was set.
 */
function resumeFollowOrLastKnown(state: GameState, u: Unit): boolean {
  if (u.followTargetId === null) return false;
  const fUnit = findUnit(state, u.followTargetId);
  const fBldg = !fUnit ? findBuilding(state, u.followTargetId) : undefined;
  const fTarget =
    fUnit && fUnit.faction === u.faction
      ? fUnit
      : fBldg && fBldg.faction === u.faction
        ? fBldg
        : null;
  u.repairThenFollowId = null;
  u.autoRepairing = false;
  clearUnitPath(u);
  if (fTarget) {
    u.order = 'follow';
    u.targetId = fTarget.id;
    u.followLastX = fTarget.x;
    u.followLastY = fTarget.y;
    u.targetX = fTarget.x;
    u.targetY = fTarget.y;
  } else {
    u.followTargetId = null;
    u.targetId = null;
    u.order = 'move';
    u.targetX = u.followLastX;
    u.targetY = u.followLastY;
  }
  return true;
}

function steerUnitToward(
  state: GameState,
  u: Unit,
  tx: number,
  ty: number,
  dt: number,
  overrideIgnoreBuildingId?: number | null
): number {
  const spec = UNIT_SPECS[u.kind];
  const isFlying = Boolean(spec.isFlying);

  // Flying units bypass bridges, terrain obstacles, riverbank repulsion, and buildings
  if (isFlying) {
    const dx = tx - u.x;
    const dy = ty - u.y;
    const d = Math.hypot(dx, dy);
    if (d < 2) {
      u.vx *= 0.65;
      u.vy *= 0.65;
      return d;
    }
    const dirX = dx / d;
    const dirY = dy / d;
    const airSpeedMult =
      u.kind === 'transport' && u.specialTimer > 0 ? TRANSPORT_AFTERBURNER_SPEED_MULT : 1;
    const airSpeed = spec.speed * airSpeedMult;
    u.vx = dirX * airSpeed;
    u.vy = dirY * airSpeed;
    const moveStep = Math.min(d, airSpeed * dt);
    u.x += dirX * moveStep;
    u.y += dirY * moveStep;
    u.moveDist += moveStep;
    const targetAngle = Math.atan2(dirY, dirX);
    u.angle += angleDiff(u.angle, targetAngle) * Math.min(1, dt * 10);
    u.turretAngle = u.angle;
    return d;
  }

  // A* waypoint pathfinding around obstacles, tight building clusters, and rivers (via bridges)
  const ignoreBuildingId =
    overrideIgnoreBuildingId !== undefined
      ? overrideIgnoreBuildingId
      : u.targetId !== null && (u.order === 'build' || u.order === 'repair')
        ? u.targetId
        : null;

  let goalX = tx;
  let goalY = ty;
  const d = Math.hypot(tx - u.x, ty - u.y);

  if (d > GRID_SIZE * 0.85) {
    u.pathRecalcTimer = Math.max(0, (u.pathRecalcTimer ?? 0) - dt);
    const obsVer = state.obstacleVersion ?? 0;
    const goalKey = `${Math.round(tx / GRID_SIZE)},${Math.round(ty / GRID_SIZE)},${ignoreBuildingId ?? 0}`;
    const goalChanged = u.pathGoalKey !== goalKey;
    const obstaclesChanged = (u.pathObstacleVersion ?? -1) !== obsVer;
    const stuckNeedsRepath = u.stuckTimer > 0.22 && (u.pathRecalcTimer ?? 0) <= 0;
    const emptyPathBlocked =
      (!u.waypoints || u.waypoints.length === 0) &&
      (u.pathRecalcTimer ?? 0) <= 0 &&
      !hasClearLine(state, u.x, u.y, tx, ty, spec.radius, ignoreBuildingId);

    if (goalChanged || obstaclesChanged || stuckNeedsRepath || emptyPathBlocked) {
      // Stagger background repaths (obstacles/stuck/blocked) across frames so building placement never freezes a tick
      const canRepathNow = goalChanged || backgroundRepathBudget > 0;
      if (canRepathNow) {
        if (!goalChanged) backgroundRepathBudget -= 1;
        u.waypoints = findPath(state, u.x, u.y, tx, ty, spec.radius, ignoreBuildingId);
        u.pathGoalKey = goalKey;
        u.pathObstacleVersion = obsVer;
        u.pathRecalcTimer = stuckNeedsRepath ? 0.36 : emptyPathBlocked ? 0.85 : 0.6;
        if (goalChanged) {
          u.pathBestGoalDist = d;
        }
      }
    }
    if (u.waypoints && u.waypoints.length > 0) {
      const popRadius = Math.max(26, spec.radius + 12);
      while (
        u.waypoints.length > 0 &&
        Math.hypot(u.waypoints[0].x - u.x, u.waypoints[0].y - u.y) <= popRadius
      ) {
        u.waypoints.shift();
      }
      // Lookahead skip (staggered every 6 ticks per unit): glide directly toward next waypoint when clear
      if ((state.tick + u.id) % 6 === 0) {
        while (
          u.waypoints.length >= 2 &&
          hasClearLine(state, u.x, u.y, u.waypoints[1].x, u.waypoints[1].y, spec.radius, ignoreBuildingId)
        ) {
          u.waypoints.shift();
        }
      }
      if (u.waypoints.length > 0) {
        goalX = u.waypoints[0].x;
        goalY = u.waypoints[0].y;
      }
    }
  } else {
    clearUnitPath(u);
  }

  // Fallback bridge routing if waypoints are empty and destination lies across the river
  if (
    (!u.waypoints || u.waypoints.length === 0) &&
    state.rivers.length > 0 &&
    state.bridges.length > 0
  ) {
    const rxU = getRiverCenterXAtY(state, u.y);
    const rxT = getRiverCenterXAtY(state, ty);
    if (rxU !== null && rxT !== null) {
      const sideU = u.x - rxU;
      const sideT = tx - rxT;
      if (sideU * sideT < 0 && !isPointOnBridge(state, u.x, u.y, -4)) {
        const bridge = findNearestBridge(state, u.x, u.y, tx, ty);
        if (bridge) {
          const onBridgeBand = Math.abs(u.y - bridge.y) <= bridge.height * 0.36;
          if (!onBridgeBand) {
            const approachSide = sideU < 0 ? -1 : 1;
            const approachX = bridge.x + approachSide * (bridge.width * 0.42);
            const distToApproach = Math.hypot(approachX - u.x, bridge.y - u.y);
            if (distToApproach > 28) {
              goalX = approachX;
              goalY = bridge.y;
            } else {
              goalX = bridge.x;
              goalY = bridge.y;
            }
          } else {
            goalX = bridge.x;
            goalY = bridge.y;
          }
        }
      }
    }
  }

  const dx = goalX - u.x;
  const dy = goalY - u.y;
  const gd = Math.hypot(dx, dy);
  if (gd < 2) {
    u.vx *= 0.6;
    u.vy *= 0.6;
    return d;
  }

  let dirX = dx / gd;
  let dirY = dy / gd;

  // Cliff wall avoidance (impassable ridge barriers)
  const wallPush = getCliffWallPush(state, u.x, u.y, spec.radius + 20);
  if (wallPush) {
    const push = Math.min(2.2, wallPush.overlap / 14);
    dirX += wallPush.nx * push * 2.1;
    dirY += wallPush.ny * push * 2.1;
  }

  // Ramp centerline guidance prevents ground squads (especially AI) from scraping or stalling on ramp cheeks
  const rampCenterPush = getRampCenteringPush(state, u.x, u.y, spec.radius);
  if (rampCenterPush) {
    const activeRampForAlign = findContainingRamp(state, u.x, u.y, 4);
    const alongAlign = activeRampForAlign
      ? Math.abs(dirX * Math.cos(activeRampForAlign.angle) + dirY * Math.sin(activeRampForAlign.angle))
      : 1;
    if (u.stuckTimer > 0.25 || alongAlign > 0.35) {
      const rampWeight = u.stuckTimer > 0.25 ? 1.85 : 0.72 * Math.min(1, alongAlign * 1.25);
      dirX += rampCenterPush.nx * rampCenterPush.strength * rampWeight;
      dirY += rampCenterPush.ny * rampCenterPush.strength * rampWeight;
    }
  }
  if (u.stuckTimer > 0.35) {
    const activeRamp = findContainingRamp(state, u.x, u.y, 18);
    if (activeRamp) {
      const proj = projectOntoRampCenterline(activeRamp, u.x, u.y, -16);
      const rx = proj.x - u.x;
      const ry = proj.y - u.y;
      const rLen = Math.hypot(rx, ry);
      if (rLen > 8) {
        dirX += (rx / rLen) * 1.4;
        dirY += (ry / rLen) * 1.4;
      }
    }
  }

  // Obstacle avoidance
  for (const o of state.obstacles) {
    const oRad = (o.rx + o.ry) * 0.52 + spec.radius + 10;
    const ox = u.x - o.x;
    const oy = u.y - o.y;
    const od = Math.hypot(ox, oy);
    if (od < oRad + 28 && od > 0.001) {
      const push = (oRad + 28 - od) / 28;
      dirX += (ox / od) * push * 1.9;
      dirY += (oy / od) * push * 1.9;
    }
  }

  // Soft riverbank repulsion when not crossing a bridge
  if (state.rivers.length > 0 && !isPointOnBridge(state, u.x, u.y, 10)) {
    for (const seg of state.rivers) {
      const cp = closestPointOnSegment(u.x, u.y, seg.x1, seg.y1, seg.x2, seg.y2);
      const safeR = seg.halfWidth + spec.radius + 18;
      if (cp.dist < safeR && cp.dist > 0.001) {
        const push = (safeR - cp.dist) / 18;
        dirX += ((u.x - cp.x) / cp.dist) * push * 2.2;
        dirY += ((u.y - cp.y) / cp.dist) * push * 2.2;
      }
    }
  }

  // Smart building avoidance with radial push-out + tangential wall-slide so units NEVER stall head-on
  if (!(u.kind === 'worker' && u.floatTimer > 0)) {
    const wantX = dx / gd;
    const wantY = dy / gd;
    for (const b of state.buildings) {
      if (ignoreBuildingId !== null && b.id === ignoreBuildingId) {
        continue;
      }
      if (u.targetId === b.id && (u.order === 'build' || u.order === 'repair')) {
        continue;
      }
      const bRad = BUILDING_SPECS[b.kind].radius + spec.radius + 6;
      const bx = u.x - b.x;
      const by = u.y - b.y;
      const bd = Math.hypot(bx, by);
      if (bd < bRad + 22 && bd > 0.001) {
        const nx = bx / bd;
        const ny = by / bd;
        const push = (bRad + 22 - bd) / 22;
        dirX += nx * push * 1.55;
        dirY += ny * push * 1.55;
        // If moving into the building side (dot < 0.15), add strong tangential glide toward goal
        const approachDot = wantX * nx + wantY * ny;
        if (approachDot < 0.2) {
          const tx1 = -ny;
          const ty1 = nx;
          const sideSign = wantX * tx1 + wantY * ty1 >= 0 ? 1 : -1;
          dirX += tx1 * sideSign * push * 2.4;
          dirY += ty1 * sideSign * push * 2.4;
        }
      }
    }
  }

  const len = Math.hypot(dirX, dirY) || 1;
  dirX /= len;
  dirY /= len;

  const speedMult = u.kind === 'buggy' && u.specialTimer > 0 ? BUGGY_SPECIAL_SPEED_MULT : 1;
  const targetSpeed = spec.speed * speedMult;
  u.vx = dirX * targetSpeed;
  u.vy = dirY * targetSpeed;
  const moveStep = Math.min(d, targetSpeed * dt);
  const nextX = u.x + (u.vx / targetSpeed) * moveStep;
  const nextY = u.y + (u.vy / targetSpeed) * moveStep;
  if (isElevationTransitionAllowed(state, u.x, u.y, nextX, nextY) && !isPointInCliffWall(state, nextX, nextY, spec.radius * 0.55)) {
    u.x = nextX;
    u.y = nextY;
    u.moveDist += moveStep;
  } else {
    // Allow sliding along the cliff edge when blocked perpendicularly
    if (isElevationTransitionAllowed(state, u.x, u.y, nextX, u.y) && !isPointInCliffWall(state, nextX, u.y, spec.radius * 0.55)) {
      u.moveDist += Math.abs(nextX - u.x);
      u.x = nextX;
    } else if (isElevationTransitionAllowed(state, u.x, u.y, u.x, nextY) && !isPointInCliffWall(state, u.x, nextY, spec.radius * 0.55)) {
      u.moveDist += Math.abs(nextY - u.y);
      u.y = nextY;
    }
  }

  const targetAngle = Math.atan2(dirY, dirX);
  u.angle += angleDiff(u.angle, targetAngle) * Math.min(1, dt * 10);
  if (u.order !== 'attackTarget') {
    u.turretAngle += angleDiff(u.turretAngle, targetAngle) * Math.min(1, dt * 8);
  }
  return d;
}

function fireWeapon(
  state: GameState,
  faction: FactionId,
  fromX: number,
  fromY: number,
  angle: number,
  targetId: number,
  targetX: number,
  targetY: number,
  damage: number,
  speed: number,
  splashRadius: number,
  kind: Projectile['kind'],
  events: FxEvent[],
  splashCenterRatio?: number,
  splashEdgeRatio?: number,
  impactOffsetX?: number,
  impactOffsetY?: number,
  attackerId?: number,
  attackerIsBuilding?: boolean
): void {
  const destX = targetX + (impactOffsetX ?? 0);
  const destY = targetY + (impactOffsetY ?? 0);
  const distToTarget = Math.max(20, dist(fromX, fromY, destX, destY));
  const muzzleOffset = kind === 'siegeShell' ? 28 : 20;
  const muzzleX = fromX + Math.cos(angle) * muzzleOffset;
  const muzzleY = fromY + Math.sin(angle) * muzzleOffset;
  state.projectiles.push({
    id: state.nextId++,
    faction,
    x: muzzleX,
    y: muzzleY,
    startX: muzzleX,
    startY: muzzleY,
    targetX: destX,
    targetY: destY,
    targetId,
    speed,
    damage,
    splashRadius,
    splashCenterRatio,
    splashEdgeRatio,
    impactOffsetX,
    impactOffsetY,
    kind,
    age: 0,
    maxAge: distToTarget / speed + (kind === 'aaMissile' ? 0.8 : 0.35),
    attackerId,
    attackerIsBuilding,
  });
  events.push({
    type: kind === 'siegeShell' ? 'siegeFire' : 'muzzle',
    x: muzzleX,
    y: muzzleY,
    angle,
    scale: kind === 'siegeShell' ? 1.8 : kind === 'missile' || kind === 'aaMissile' ? 1.25 : kind === 'shell' ? 1 : 0.7,
    sound:
      kind === 'siegeShell'
        ? 'siegeFire'
        : kind === 'missile' || kind === 'aaMissile'
          ? 'missile'
          : kind === 'shell'
            ? 'cannon'
            : 'gun',
  });
}

function alertNearbyAllies(
  state: GameState,
  victimFaction: FactionId,
  victimX: number,
  victimY: number,
  attackerX: number,
  attackerY: number
): void {
  const r2 = UNDER_ATTACK_RESPOND_RADIUS * UNDER_ATTACK_RESPOND_RADIUS;
  for (const ally of state.units) {
    if (ally.faction !== victimFaction) continue;
    if (ally.kind === 'worker' || ally.kind === 'truck' || UNIT_SPECS[ally.kind].damage <= 0) continue;
    if (ally.order === 'hold' || ally.order === 'move') continue;
    if (ally.kind === 'siege' && ally.siegeMode !== 'mobile') continue;
    if (distSq(ally.x, ally.y, victimX, victimY) <= r2) {
      ally.respondPos = { x: attackerX, y: attackerY };
      ally.respondTimer = 6.5;
    }
  }
}

function creditKill(
  state: GameState,
  attackerId: number | undefined,
  attackerIsBuilding: boolean | undefined
): void {
  if (attackerId === undefined) return;
  if (attackerIsBuilding) {
    const ab = findBuilding(state, attackerId);
    if (ab) ab.kills = (ab.kills ?? 0) + 1;
  } else {
    const au = findUnit(state, attackerId);
    if (au) au.kills = (au.kills ?? 0) + 1;
  }
}

function applyDamage(
  state: GameState,
  targetId: number,
  damage: number,
  attackerFaction: FactionId,
  events: FxEvent[],
  attackerX?: number,
  attackerY?: number,
  attackerId?: number,
  attackerIsBuilding?: boolean
): void {
  const uIdx = state.units.findIndex((u) => u.id === targetId);
  if (uIdx !== -1) {
    const u = state.units[uIdx];
    const uPlayer = state.players[u.faction];
    const defLvl = UNIT_SPECS[u.kind].isFlying ? uPlayer.airDefenseLevel : uPlayer.defenseLevel;
    const flatArmor = defLvl * UNIT_DEF_BONUS_PER_LVL[u.kind];
    let finalDmg = Math.max(1, damage - flatArmor);
    if (u.kind === 'tank' && u.specialTimer > 0) {
      const armorRatio = Math.min(0.45, TANK_SPECIAL_ARMOR_RATIO + defLvl * TANK_ARMOR_PER_DEF_LVL);
      finalDmg = Math.max(1, finalDmg * (1 - armorRatio));
    }
    if (isUnitInTreeCover(state, u)) {
      finalDmg = Math.max(1, finalDmg * TREE_COVER_DAMAGE_MULT);
    }
    u.hp -= finalDmg;
    u.hitFlash = 0.08;
    if (attackerFaction !== u.faction) {
      events.push({
        type: 'underAttack',
        x: u.x,
        y: u.y,
        faction: u.faction,
        entityType: 'unit',
      });
    }
    if (attackerX !== undefined && attackerY !== undefined) {
      alertNearbyAllies(state, u.faction, u.x, u.y, attackerX, attackerY);
    }
    if (u.hp <= 0) {
      creditKill(state, attackerId, attackerIsBuilding);
      uPlayer.unitsLost += 1;
      uPlayer.stats.unitsLost[u.kind] += 1;
      const attackerPlayer = state.players[attackerFaction];
      attackerPlayer.enemiesDestroyed += 1;
      attackerPlayer.stats.unitsDestroyed[u.kind] += 1;
      // Destroyed Air Transport loses all boarded passengers
      if (u.cargoUnits && u.cargoUnits.length > 0) {
        for (const passenger of u.cargoUnits) {
          uPlayer.unitsLost += 1;
          uPlayer.stats.unitsLost[passenger.kind] += 1;
          attackerPlayer.enemiesDestroyed += 1;
          attackerPlayer.stats.unitsDestroyed[passenger.kind] += 1;
        }
        u.cargoUnits = [];
      }
      events.push({
        type: 'explosion',
        x: u.x,
        y: u.y,
        scale: u.kind === 'transport' ? 1.85 : u.kind === 'worker' ? 0.75 : u.kind === 'siege' ? 1.45 : 1.1,
        faction: u.faction,
        sound: u.kind === 'transport' ? 'bigExplosion' : 'explosion',
      });
      state.units.splice(uIdx, 1);
    } else {
      events.push({ type: 'hit', x: u.x, y: u.y, scale: 0.7 });
    }
    return;
  }

  const bIdx = state.buildings.findIndex((b) => b.id === targetId);
  if (bIdx !== -1) {
    const b = state.buildings[bIdx];
    b.hp -= damage;
    b.hitFlash = 0.08;
    if (attackerFaction !== b.faction) {
      events.push({
        type: 'underAttack',
        x: b.x,
        y: b.y,
        faction: b.faction,
        entityType: 'building',
      });
    }
    if (attackerX !== undefined && attackerY !== undefined) {
      alertNearbyAllies(state, b.faction, b.x, b.y, attackerX, attackerY);
    }
    if (b.hp <= 0) {
      creditKill(state, attackerId, attackerIsBuilding);
      state.players[b.faction].structuresLost += 1;
      state.players[b.faction].stats.buildingsLost[b.kind] += 1;
      state.players[attackerFaction].enemiesDestroyed += 1;
      state.players[attackerFaction].stats.buildingsDestroyed[b.kind] += 1;
      events.push({
        type: 'explosion',
        x: b.x,
        y: b.y,
        scale: 2.1,
        faction: b.faction,
        sound: 'bigExplosion',
      });
      state.buildings.splice(bIdx, 1);
      state.obstacleVersion = (state.obstacleVersion ?? 0) + 1;
    } else {
      events.push({ type: 'hit', x: b.x, y: b.y, scale: 0.85 });
    }
  }
}

let backgroundRepathBudget = 6;

export function stepSimulation(state: GameState, rawDt: number): FxEvent[] {
  const events: FxEvent[] = [];
  if (state.finished) return events;

  backgroundRepathBudget = 6;
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  state.time += dt;
  state.tick += 1;

  // 0. Update active satellite scans
  for (let i = state.satScans.length - 1; i >= 0; i--) {
    state.satScans[i].timer -= dt;
    if (state.satScans[i].timer <= 0) {
      state.satScans.splice(i, 1);
    }
  }

  // 1. Update buildings (production, research, satellite cooldowns, turrets)
  for (const b of state.buildings) {
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
    if (!b.complete) continue;

    if (b.scanCooldown > 0) {
      b.scanCooldown = Math.max(0, b.scanCooldown - dt);
    }

    if ((b.kind === 'research' || b.kind === 'advResearch') && b.researchKind !== null) {
      b.researchProgress += dt;
      if (b.researchProgress >= b.researchDuration) {
        const player = state.players[b.faction];
        if (isSpecialResearchKind(b.researchKind)) {
          player.unlockedSpecials[b.researchKind] = true;
        } else if (b.researchKind === 'attack') {
          player.attackLevel = Math.min(UPGRADE_MAX_LEVEL, b.researchLevel);
        } else if (b.researchKind === 'defense') {
          player.defenseLevel = Math.min(UPGRADE_MAX_LEVEL, b.researchLevel);
        } else if (b.researchKind === 'airAttack') {
          player.airAttackLevel = Math.min(UPGRADE_MAX_LEVEL, b.researchLevel);
        } else if (b.researchKind === 'airDefense') {
          player.airDefenseLevel = Math.min(UPGRADE_MAX_LEVEL, b.researchLevel);
        }
        player.stats.upgradesResearched += 1;
        b.researchKind = null;
        b.researchLevel = 0;
        b.researchProgress = 0;
        b.researchDuration = 0;
        events.push({
          type: 'buildComplete',
          x: b.x,
          y: b.y,
          faction: b.faction,
          sound: b.faction === 0 ? 'upgradeComplete' : undefined,
        });
      }
    }

    // Keep rally point tracking followed friendly unit (or lock to its last location if destroyed!)
    if (b.rallyTargetUnitId !== null) {
      const followU = findUnit(state, b.rallyTargetUnitId);
      if (followU && followU.faction === b.faction) {
        b.rallyX = followU.x;
        b.rallyY = followU.y;
      } else {
        b.rallyTargetUnitId = null;
      }
    }

    // Production queue
    if (b.queue.length > 0) {
      const current = b.queue[0];
      current.progress += dt;
      if (current.progress >= current.duration) {
        const spec = BUILDING_SPECS[b.kind];
        const angle = Math.atan2(b.rallyY - b.y, b.rallyX - b.x);
        const spawnX = b.x + Math.cos(angle) * (spec.radius + 26);
        const spawnY = b.y + Math.sin(angle) * (spec.radius + 26);
        const spawned = spawnUnit(state, b.faction, current.kind, spawnX, spawnY);
        state.players[b.faction].unitsTrained += 1;
        state.players[b.faction].stats.unitsProduced[current.kind] += 1;
        spawned.angle = angle;
        spawned.turretAngle = angle;

        // If rally point is attached to a live friendly unit, newly trained units follow it!
        const rallyUnit =
          b.rallyTargetUnitId !== null ? findUnit(state, b.rallyTargetUnitId) : undefined;
        if (rallyUnit && rallyUnit.faction === b.faction && rallyUnit.id !== spawned.id) {
          spawned.followTargetId = rallyUnit.id;
          spawned.followLastX = rallyUnit.x;
          spawned.followLastY = rallyUnit.y;
          spawned.targetId = rallyUnit.id;
          spawned.targetX = rallyUnit.x;
          spawned.targetY = rallyUnit.y;
          if (current.kind === 'worker' && rallyUnit.hp < rallyUnit.maxHp) {
            spawned.order = 'repair';
            spawned.repairThenFollowId = rallyUnit.id;
          } else {
            spawned.order = 'follow';
            spawned.repairThenFollowId = null;
          }
        } else if (current.kind === 'worker') {
          // If rally sits near a resource & spawned unit is a worker, auto-gather!
          const nearRes = state.resources.find(
            (r) => r.amount > 0 && dist(r.x, r.y, b.rallyX, b.rallyY) < r.radius + 45
          );
          if (nearRes) {
            assignGather(state, spawned, nearRes.id);
          } else {
            spawned.order = 'move';
            spawned.targetX = b.rallyX + (Math.random() - 0.5) * 28;
            spawned.targetY = b.rallyY + (Math.random() - 0.5) * 28;
          }
        } else {
          spawned.order = 'attackMove';
          spawned.targetX = b.rallyX + (Math.random() - 0.5) * 34;
          spawned.targetY = b.rallyY + (Math.random() - 0.5) * 34;
        }
        b.queue.shift();
        events.push({
          type: 'unitReady',
          x: spawned.x,
          y: spawned.y,
          faction: b.faction,
          sound: b.faction === 0 ? 'ready' : undefined,
        });
      }
    }

    // Defense Turret (land & air) and AA Battery (air-only 3-missile salvo, 4s reload)
    const bSpec = BUILDING_SPECS[b.kind];
    if (bSpec.damage > 0) {
      b.cooldownTimer = Math.max(0, b.cooldownTimer - dt);
      const isAA = b.kind === 'aa';
      const target = findNearestEnemy(
        state,
        b.faction,
        b.x,
        b.y,
        bSpec.range,
        false,
        true, // Defense Turret attacks BOTH land and air units!
        isAA // AA Battery targets ONLY flying units
      );
      if (target) {
        const aimAngle = Math.atan2(target.y - b.y, target.x - b.x);
        b.turretAngle += angleDiff(b.turretAngle, aimAngle) * Math.min(1, dt * (isAA ? 10 : 8));
        if (b.cooldownTimer <= 0 && Math.abs(angleDiff(b.turretAngle, aimAngle)) < (isAA ? 0.32 : 0.25)) {
          if (isAA) {
            b.cooldownTimer = AA_RELOAD_TIME;
            for (let s = 0; s < AA_SALVO_COUNT; s++) {
              const randAng = Math.random() * Math.PI * 2;
              const edgeDist = target.radius * (0.68 + Math.random() * 0.34);
              const offX = Math.cos(randAng) * edgeDist;
              const offY = Math.sin(randAng) * edgeDist;
              const podSpread = (s - 1) * 0.14;
              fireWeapon(
                state,
                b.faction,
                b.x + Math.cos(b.turretAngle + Math.PI / 2) * (s - 1) * 6,
                b.y + Math.sin(b.turretAngle + Math.PI / 2) * (s - 1) * 6,
                b.turretAngle + podSpread,
                target.id,
                target.x,
                target.y,
                bSpec.damage,
                bSpec.projectileSpeed,
                AA_SPLASH_RADIUS,
                'aaMissile',
                events,
                AA_SPLASH_CENTER_RATIO,
                AA_SPLASH_EDGE_RATIO,
                offX,
                offY,
                b.id,
                true
              );
            }
          } else {
            b.cooldownTimer = bSpec.cooldown;
            fireWeapon(
              state,
              b.faction,
              b.x,
              b.y,
              b.turretAngle,
              target.id,
              target.x,
              target.y,
              bSpec.damage,
              bSpec.projectileSpeed,
              0,
              'turret',
              events,
              undefined,
              undefined,
              undefined,
              undefined,
              b.id,
              true
            );
          }
        }
      }
    }
  }

  // 2. Update units
  const activeBuildersForBldg = new Set<number>();
  const boardedUnitIds = new Set<number>();
  const newlyUnloaded: Unit[] = [];
  for (const u of state.units) {
    if (boardedUnitIds.has(u.id)) continue;
    const spec = UNIT_SPECS[u.kind];
    u.hitFlash = Math.max(0, u.hitFlash - dt);
    u.recoil = Math.max(0, u.recoil - dt * 6);
    u.cooldownTimer = Math.max(0, u.cooldownTimer - dt);
    u.specialTimer = Math.max(0, u.specialTimer - dt);
    u.specialCooldown = Math.max(0, u.specialCooldown - dt);
    u.floatTimer = Math.max(0, u.floatTimer - dt);
    if (u.respondTimer > 0) {
      u.respondTimer = Math.max(0, u.respondTimer - dt);
      if (u.respondTimer <= 0) u.respondPos = null;
    }
    u.isMining = false;
    u.isWorking = false;

    // Siege Walker transform state machine (immobile & cannot attack while transforming)
    if (
      u.kind === 'siege' &&
      (u.siegeMode === 'transformingToSiege' || u.siegeMode === 'transformingToMobile')
    ) {
      u.vx = 0;
      u.vy = 0;
      u.siegeTransformTimer -= dt;
      if (u.siegeTransformTimer <= 0) {
        const finishedUnsiege = u.siegeMode === 'transformingToMobile';
        u.siegeTransformTimer = 0;
        u.siegeMode = finishedUnsiege ? 'mobile' : 'siege';
        events.push({
          type: 'orderPing',
          x: u.x,
          y: u.y,
          color: u.siegeMode === 'siege' ? '#f59e0b' : '#38bdf8',
          sound: 'ready',
        });
        if (finishedUnsiege && u.queuedOrder) {
          executeQueuedWorkerOrder(state, u, events);
        }
      }
      continue;
    }

    if (u.order === 'gather') {
      const res = u.targetId !== null ? findResource(state, u.targetId) : undefined;
      if (!res || res.amount <= 0) {
        // Seek nearest under-saturated deposit of same type near owned CCs
        const fallback = res
          ? findBestUnderSaturatedResource(state, u.faction, res.kind, u.x, u.y, getMaxWorkersForResource(res.kind), u.id)
          : findBestUnderSaturatedResource(state, u.faction, 'ore', u.x, u.y, getMaxWorkersForResource('ore'), u.id);
        if (fallback) {
          u.lastResourceId = fallback.id;
          u.targetId = fallback.id;
          u.targetX = fallback.x;
          u.targetY = fallback.y;
          u.isMining = false;
        } else {
          u.isMining = false;
          u.order = 'idle';
          u.targetId = null;
        }
        continue;
      }

      const d = dist(u.x, u.y, res.x, res.y);
      if (d > res.radius + spec.radius + 10) {
        u.isMining = false;
        const edge = getNearestExteriorPoint(u.x, u.y, res.x, res.y, res.radius, spec.radius, 4);
        steerUnitToward(state, u, edge.x, edge.y, dt, null);
      } else {
        // Enforce per-resource active miner cap (8 around 1-tile ore pile, 2 per gas vent)
        const maxForNode = getMaxWorkersForResource(res.kind);
        if (!u.isMining && countActivelyMining(state, res.id, u.id) >= maxForNode) {
          const alt = findBestUnderSaturatedResource(
            state,
            u.faction,
            res.kind,
            res.x,
            res.y,
            maxForNode,
            u.id
          );
          if (alt && alt.id !== res.id) {
            u.lastResourceId = alt.id;
            u.targetId = alt.id;
            u.targetX = alt.x;
            u.targetY = alt.y;
            u.mineProgress = 0;
            u.isMining = false;
            continue;
          }
          // All nodes saturated: hold just outside side instead of exceeding active mining cap
          u.vx = 0;
          u.vy = 0;
          u.isMining = false;
          continue;
        }
        // Mining in progress (directly touching the side of the 1-tile ore patch / gas vent)
        u.vx = 0;
        u.vy = 0;
        u.isMining = true;
        const face = Math.atan2(res.y - u.y, res.x - u.x);
        u.angle += angleDiff(u.angle, face) * Math.min(1, dt * 8);
        u.mineProgress += dt;
        if (Math.random() < dt * 5) {
          events.push({
            type: 'spark',
            x: u.x + Math.cos(face) * 14,
            y: u.y + Math.sin(face) * 14,
            color: res.kind === 'ore' ? '#f5c85a' : '#2dd4bf',
            sound: u.faction === 0 && Math.random() < 0.42 ? 'mine' : undefined,
          });
        }
        if (u.mineProgress >= WORKER_MINE_DURATION) {
          const take = Math.min(WORKER_CARRY_CAPACITY, res.amount);
          res.amount -= take;
          u.carryKind = res.kind;
          u.carryAmount = take;
          u.mineProgress = 0;
          u.isMining = false;
          u.order = 'returnResource';
        }
      }
    } else if (u.order === 'returnResource') {
      const dropoff = findBestDropoff(state, u.faction, u.x, u.y);
      if (!dropoff) {
        u.order = 'idle';
        continue;
      }
      const d = dist(u.x, u.y, dropoff.entity.x, dropoff.entity.y);
      if (d > dropoff.radius + spec.radius + 18) {
        // Aim directly at the closest exterior perimeter point facing this miner (no corner detouring!)
        const edge = getNearestExteriorPoint(
          u.x,
          u.y,
          dropoff.entity.x,
          dropoff.entity.y,
          dropoff.radius,
          spec.radius,
          8
        );
        const dropoffBuildingId = dropoff.kind === 'building' ? dropoff.entity.id : null;
        steerUnitToward(state, u, edge.x, edge.y, dt, dropoffBuildingId);
      } else {
        if (u.carryKind && u.carryAmount > 0) {
          if (dropoff.kind === 'truck') {
            const truck = dropoff.entity;
            if (u.carryKind === 'ore') {
              truck.truckOre += u.carryAmount;
            } else {
              truck.truckGas += u.carryAmount;
            }
            truck.truckLoads += 1;
            events.push({
              type: u.carryKind === 'ore' ? 'oreDrop' : 'gasDrop',
              x: truck.x,
              y: truck.y - 16,
              text: `${truck.truckLoads}/${TRUCK_MAX_LOADS}`,
              color: u.carryKind === 'ore' ? '#f5c85a' : '#2dd4bf',
              faction: u.faction,
            });
            // Once truck hits 10 combined worker loads, auto-transform to Transit, haul to CC, unload & return!
            if (truck.truckLoads >= TRUCK_MAX_LOADS) {
              truck.truckAutoCycle = true;
              truck.truckDeployX = truck.x;
              truck.truckDeployY = truck.y;
              truck.truckMode = 'transforming';
              truck.truckTargetMode = 'transit';
              truck.truckTransformTimer = 0;
              truck.order = 'truckTransform';
              truck.vx = 0;
              truck.vy = 0;
              events.push({ type: 'orderPing', x: truck.x, y: truck.y, color: '#f59e0b', sound: 'ready' });
            }
          } else {
            if (u.carryKind === 'ore') {
              state.players[u.faction].ore += u.carryAmount;
              state.players[u.faction].oreCollected += u.carryAmount;
              events.push({
                type: 'oreDrop',
                x: u.x,
                y: u.y - 12,
                text: `+${u.carryAmount}`,
                color: '#f5c85a',
                faction: u.faction,
              });
            } else {
              state.players[u.faction].gas += u.carryAmount;
              state.players[u.faction].gasCollected += u.carryAmount;
              events.push({
                type: 'gasDrop',
                x: u.x,
                y: u.y - 12,
                text: `+${u.carryAmount}`,
                color: '#2dd4bf',
                faction: u.faction,
              });
            }
          }
        }
        u.carryKind = null;
        u.carryAmount = 0;
        // Return to same resource node if still active & not over-saturated; otherwise reassign cleanly
        const prev = u.lastResourceId !== null ? findResource(state, u.lastResourceId) : undefined;
        const prevMax = prev ? getMaxWorkersForResource(prev.kind) : MAX_WORKERS_PER_NODE;
        const prevOverCap =
          prev !== undefined &&
          countAssignedGatherers(state, prev.id, u.faction, u.id) >= prevMax;
        if (prev && prev.amount > 0 && !prevOverCap) {
          u.order = 'gather';
          u.targetId = prev.id;
          u.targetX = prev.x;
          u.targetY = prev.y;
        } else if (prev) {
          const nextNode = findBestUnderSaturatedResource(
            state,
            u.faction,
            prev.kind,
            u.x,
            u.y,
            prevMax,
            u.id
          );
          if (nextNode) {
            u.lastResourceId = nextNode.id;
            u.order = 'gather';
            u.targetId = nextNode.id;
            u.targetX = nextNode.x;
            u.targetY = nextNode.y;
          } else {
            u.order = 'idle';
          }
        } else {
          u.order = 'idle';
        }
      }
    } else if (u.order === 'deployCollect' && u.kind === 'truck') {
      const d = steerUnitToward(state, u, u.targetX, u.targetY, dt);
      if (d < 16) {
        u.truckMode = 'transforming';
        u.truckTargetMode = 'collection';
        u.truckTransformTimer = 0;
        u.order = 'truckTransform';
        u.vx = 0;
        u.vy = 0;
      }
    } else if (u.order === 'truckTransform' && u.kind === 'truck') {
      u.vx = 0;
      u.vy = 0;
      u.truckTransformTimer += dt;
      if (u.truckTransformTimer >= TRUCK_TRANSFORM_TIME) {
        const nextMode = u.truckTargetMode ?? 'transit';
        u.truckTransformTimer = 0;
        u.truckTargetMode = null;
        u.truckMode = nextMode;
        if (nextMode === 'collection') {
          u.truckDeployX = u.x;
          u.truckDeployY = u.y;
          u.order = 'idle';
          events.push({ type: 'orderPing', x: u.x, y: u.y, color: '#2dd4bf', sound: 'complete' });
        } else {
          if (u.truckAutoCycle && u.truckLoads >= TRUCK_MAX_LOADS) {
            u.order = 'truckReturn';
          } else if (
            u.truckDeployX !== null &&
            u.truckDeployY !== null &&
            dist(u.x, u.y, u.truckDeployX, u.truckDeployY) >= 24 &&
            !u.truckAutoCycle
          ) {
            // Player tapped a new Collection spot while already deployed -> drive there now & deploy!
            u.targetX = u.truckDeployX;
            u.targetY = u.truckDeployY;
            u.order = 'deployCollect';
          } else {
            u.order = 'idle';
          }
        }
      }
    } else if (u.order === 'truckReturn' && u.kind === 'truck') {
      const cmd = findNearestCommand(state, u.faction, u.x, u.y);
      if (!cmd) {
        u.order = 'idle';
        u.truckAutoCycle = false;
        continue;
      }
      const cmdSpec = BUILDING_SPECS[cmd.kind];
      const d = dist(u.x, u.y, cmd.x, cmd.y);
      if (d > cmdSpec.radius + spec.radius + 22) {
        steerUnitToward(state, u, cmd.x, cmd.y, dt);
      } else {
        // Instant single-burst unload of ALL combined ore & gas loads!
        unloadTruckCargo(state, u, events);
        events.push({ type: 'orderPing', x: u.x, y: u.y, color: '#2dd4bf', sound: 'gather' });
        if (u.truckAutoCycle && u.truckDeployX !== null && u.truckDeployY !== null) {
          u.targetX = u.truckDeployX;
          u.targetY = u.truckDeployY;
          u.order = 'deployCollect';
        } else {
          u.order = 'idle';
        }
      }
    } else if (u.order === 'build' && u.kind === 'worker') {
      const b = u.targetId !== null ? findBuilding(state, u.targetId) : undefined;
      if (!b || b.faction !== u.faction) {
        u.isWorking = false;
        if (!executeQueuedWorkerOrder(state, u, events) && !resumeWorkerMining(state, u)) {
          u.order = 'idle';
          u.targetId = null;
          clearUnitPath(u);
        }
        continue;
      }
      if (b.complete) {
        u.isWorking = false;
        if (!executeQueuedWorkerOrder(state, u, events) && !resumeWorkerMining(state, u)) {
          u.order = 'idle';
          u.targetId = null;
          clearUnitPath(u);
        }
        continue;
      }
      // Single-builder enforcement: only 1 worker may build an incomplete structure
      if (activeBuildersForBldg.has(b.id)) {
        u.isWorking = false;
        if (!executeQueuedWorkerOrder(state, u, events) && !resumeWorkerMining(state, u)) {
          u.order = 'idle';
          u.targetId = null;
          clearUnitPath(u);
        }
        continue;
      }
      activeBuildersForBldg.add(b.id);
      const bSpec = BUILDING_SPECS[b.kind];
      const d = dist(u.x, u.y, b.x, b.y);
      if (d > bSpec.radius + spec.radius + 16) {
        steerUnitToward(state, u, b.x, b.y, dt);
      } else {
        u.vx = 0;
        u.vy = 0;
        u.isWorking = true;
        const face = Math.atan2(b.y - u.y, b.x - u.x);
        u.angle += angleDiff(u.angle, face) * Math.min(1, dt * 8);
        const rate = 1 / bSpec.buildTime;
        b.buildProgress = Math.min(1, b.buildProgress + rate * dt);
        b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.85 * rate * dt);
        if (Math.random() < dt * 7) {
          events.push({
            type: 'spark',
            x: u.x + Math.cos(face) * 16,
            y: u.y + Math.sin(face) * 16,
            color: '#93c5fd',
          });
        }
        if (b.buildProgress >= 1) {
          b.complete = true;
          b.hp = b.maxHp;
          state.players[b.faction].stats.buildingsCreated[b.kind] += 1;
          u.isWorking = false;
          // Execute queued player command first (replacing return-to-mining), otherwise resume mining
          if (!executeQueuedWorkerOrder(state, u, events) && !resumeWorkerMining(state, u)) {
            u.order = 'idle';
            u.targetId = null;
            clearUnitPath(u);
          }
          events.push({
            type: 'buildComplete',
            x: b.x,
            y: b.y,
            faction: b.faction,
            sound: b.faction === 0 ? 'complete' : undefined,
          });
        }
      }
    } else if (u.order === 'repair' && u.kind === 'worker') {
      // Keep last known position of the followed unit/structure fresh while repairing
      const leashId = u.repairThenFollowId ?? u.followTargetId;
      let leashUnit: Unit | undefined;
      let leashBldg: Building | undefined;
      if (leashId !== null) {
        leashUnit = findUnit(state, leashId);
        leashBldg = !leashUnit ? findBuilding(state, leashId) : undefined;
        const leashLive =
          leashUnit && leashUnit.faction === u.faction
            ? leashUnit
            : leashBldg && leashBldg.faction === u.faction
              ? leashBldg
              : null;
        if (leashLive) {
          u.followLastX = leashLive.x;
          u.followLastY = leashLive.y;
          // Leash rule: if doing automatic repair and the followed target moves outside leash radius,
          // stop auto-repair immediately and resume following/repairing the leash target!
          if (u.autoRepairing && u.targetId !== leashLive.id) {
            const dLeash = dist(u.x, u.y, leashLive.x, leashLive.y);
            if (dLeash > WORKER_REPAIR_LEASH) {
              u.isWorking = false;
              u.autoRepairing = false;
              if (leashLive.hp < leashLive.maxHp) {
                u.order = 'repair';
                u.targetId = leashLive.id;
                u.targetX = leashLive.x;
                u.targetY = leashLive.y;
                u.repairThenFollowId = leashLive.id;
                clearUnitPath(u);
              } else {
                resumeFollowOrLastKnown(state, u);
              }
              continue;
            }
          }
        }
      }

      const tu = u.targetId !== null ? findUnit(state, u.targetId) : undefined;
      const tb = u.targetId !== null ? findBuilding(state, u.targetId) : undefined;
      const target = tu && tu.faction === u.faction ? tu : tb && tb.faction === u.faction ? tb : null;

      // Unit-over-structure preemption: when AUTO-repairing a structure (NOT a direct player order),
      // immediately switch to any damaged friendly unit entering proximity (most damaged first)!
      if (target && tb && !tu && u.autoRepairing) {
        const urgentUnit = findNearbyDamagedFriendlyUnit(state, u, leashId, AUTO_REPAIR_RADIUS);
        if (urgentUnit) {
          u.isWorking = false;
          u.order = 'repair';
          u.targetId = urgentUnit.id;
          u.targetX = urgentUnit.x;
          u.targetY = urgentUnit.y;
          u.autoRepairing = urgentUnit.id !== leashId;
          clearUnitPath(u);
          continue;
        }
      }

      if (!target || target.hp >= target.maxHp) {
        u.isWorking = false;
        if (u.repairThenFollowId !== null) {
          const followId = u.repairThenFollowId;
          u.followTargetId = followId;
          // Priority 1: most damaged friendly unit in proximity
          const nextUnit = findNearbyDamagedFriendlyUnit(state, u, followId, AUTO_REPAIR_RADIUS);
          if (nextUnit) {
            u.order = 'repair';
            u.targetId = nextUnit.id;
            u.targetX = nextUnit.x;
            u.targetY = nextUnit.y;
            u.repairThenFollowId = followId;
            u.autoRepairing = nextUnit.id !== followId;
            clearUnitPath(u);
          } else {
            // Priority 2: most damaged completed friendly structure in proximity
            const nextBldg = findNearbyDamagedFriendlyBuilding(state, u, AUTO_REPAIR_RADIUS);
            if (nextBldg) {
              u.order = 'repair';
              u.targetId = nextBldg.id;
              u.targetX = nextBldg.x;
              u.targetY = nextBldg.y;
              u.repairThenFollowId = followId;
              u.autoRepairing = nextBldg.id !== followId;
              clearUnitPath(u);
            } else {
              u.autoRepairing = false;
              resumeFollowOrLastKnown(state, u);
            }
          }
        } else if (u.autoRepairing) {
          const nextUnit = findNearbyDamagedFriendlyUnit(state, u, null, AUTO_REPAIR_RADIUS);
          if (nextUnit) {
            u.order = 'repair';
            u.targetId = nextUnit.id;
            u.targetX = nextUnit.x;
            u.targetY = nextUnit.y;
            u.autoRepairing = true;
            clearUnitPath(u);
          } else {
            const nextBldg = findNearbyDamagedFriendlyBuilding(state, u, AUTO_REPAIR_RADIUS);
            if (nextBldg) {
              u.order = 'repair';
              u.targetId = nextBldg.id;
              u.targetX = nextBldg.x;
              u.targetY = nextBldg.y;
              u.autoRepairing = true;
              clearUnitPath(u);
            } else {
              u.autoRepairing = false;
              if (!resumeWorkerMining(state, u)) {
                u.order = 'idle';
                u.targetId = null;
              }
            }
          }
        } else if (!resumeWorkerMining(state, u)) {
          u.order = 'idle';
          u.targetId = null;
          u.autoRepairing = false;
        }
        continue;
      }
      const tRad = tu ? UNIT_SPECS[tu.kind].radius : BUILDING_SPECS[tb!.kind].radius;
      const d = dist(u.x, u.y, target.x, target.y);
      if (d > tRad + spec.radius + 18) {
        steerUnitToward(state, u, target.x, target.y, dt);
      } else {
        u.vx = 0;
        u.vy = 0;
        const player = state.players[u.faction];
        const tSpec = tu ? UNIT_SPECS[tu.kind] : BUILDING_SPECS[tb!.kind];
        const hpGain = Math.min(target.maxHp - target.hp, 22 * dt);
        const oreCost = ((tSpec.costOre * REPAIR_COST_RATIO) / target.maxHp) * hpGain;
        const gasCost = ((tSpec.costGas * REPAIR_COST_RATIO) / target.maxHp) * hpGain;
        if (player.ore >= oreCost && player.gas >= gasCost) {
          player.ore -= oreCost;
          player.gas -= gasCost;
          u.isWorking = true;
          const face = Math.atan2(target.y - u.y, target.x - u.x);
          u.angle += angleDiff(u.angle, face) * Math.min(1, dt * 8);
          target.hp = Math.min(target.maxHp, target.hp + hpGain);
          if (Math.random() < dt * 6) {
            events.push({
              type: 'spark',
              x: u.x + Math.cos(face) * 14,
              y: u.y + Math.sin(face) * 14,
              color: '#4ade80',
            });
          }
        } else {
          u.isWorking = false;
        }
      }
    } else if (u.order === 'loadTransport') {
      const transport = u.loadTargetId !== null && u.loadTargetId !== undefined ? findUnit(state, u.loadTargetId) : undefined;
      if (!transport || transport.faction !== u.faction || transport.kind !== 'transport') {
        u.order = 'idle';
        u.loadTargetId = null;
        u.targetId = null;
        clearUnitPath(u);
      } else {
        const d = dist(u.x, u.y, transport.x, transport.y);
        const boardDist = TRANSPORT_LOAD_RANGE + UNIT_SPECS.transport.radius * 0.4;
        if (d > boardDist) {
          u.targetX = transport.x;
          u.targetY = transport.y;
          steerUnitToward(state, u, transport.x, transport.y, dt);
        } else {
          if (!transport.cargoUnits) transport.cargoUnits = [];
          const used = getTransportCargoUsed(transport);
          if (used + spec.cargoSize <= TRANSPORT_CARGO_CAPACITY && !spec.isFlying && spec.cargoSize > 0) {
            u.order = 'idle';
            u.loadTargetId = null;
            u.targetId = null;
            u.vx = 0;
            u.vy = 0;
            clearUnitPath(u);
            transport.cargoUnits.push(u);
            boardedUnitIds.add(u.id);
            events.push({
              type: 'orderPing',
              x: transport.x,
              y: transport.y,
              color: '#fb923c',
              sound: 'click',
            });
          } else {
            u.order = 'idle';
            u.loadTargetId = null;
            u.targetId = null;
            clearUnitPath(u);
            events.push({
              type: 'error',
              x: transport.x,
              y: transport.y,
              text: 'Transport cargo bay full',
              sound: 'error',
            });
          }
        }
      }
    } else if (u.order === 'unloadTransport' && u.kind === 'transport') {
      const d = steerUnitToward(state, u, u.targetX, u.targetY, dt);
      if (d <= 22) {
        u.vx = 0;
        u.vy = 0;
        performTransportUnload(state, u, events, newlyUnloaded);
        u.order = 'idle';
      }
    } else if (u.order === 'move') {
      const d = steerUnitToward(state, u, u.targetX, u.targetY, dt);
      if (u.kind === 'truck' && u.truckMode === 'transit' && u.truckLoads > 0) {
        const nearCmd = findNearestCommand(state, u.faction, u.x, u.y);
        if (nearCmd && dist(u.x, u.y, nearCmd.x, nearCmd.y) <= BUILDING_SPECS.command.radius + spec.radius + 24) {
          unloadTruckCargo(state, u, events);
        }
      }
      if (d < 12) {
        u.order = 'idle';
        u.vx = 0;
        u.vy = 0;
      }
    } else if (u.order === 'attackTarget') {
      // Keep last known position of the escorted unit fresh while engaging nearby threats
      if (u.followTargetId !== null) {
        const ftLive = findUnit(state, u.followTargetId);
        if (ftLive && ftLive.faction === u.faction) {
          u.followLastX = ftLive.x;
          u.followLastY = ftLive.y;
        }
      }
      const eu = u.targetId !== null ? findUnit(state, u.targetId) : undefined;
      const eb = u.targetId !== null ? findBuilding(state, u.targetId) : undefined;
      const target =
        eu &&
        eu.faction !== u.faction &&
        (!UNIT_SPECS[eu.kind].isFlying || Boolean(spec.canTargetAir))
          ? { id: eu.id, x: eu.x, y: eu.y, radius: UNIT_SPECS[eu.kind].radius }
          : eb && eb.faction !== u.faction
            ? { id: eb.id, x: eb.x, y: eb.y, radius: BUILDING_SPECS[eb.kind].radius }
            : null;
      if (!target || spec.damage <= 0) {
        if (u.followTargetId !== null && spec.damage > 0) {
          const isSiegedEscort = u.kind === 'siege' && u.siegeMode === 'siege';
          const escortRange = isSiegedEscort
            ? getUnitEffectiveRange(u)
            : Math.max(getUnitEffectiveRange(u) + IDLE_ENGAGE_RANGE_BONUS, getUnitEffectiveSight(u) * 0.95);
          const nextEnemy = findNearestEnemy(
            state,
            u.faction,
            u.x,
            u.y,
            escortRange,
            isSiegedEscort,
            Boolean(spec.canTargetAir)
          );
          if (nextEnemy) {
            u.targetId = nextEnemy.id;
            u.targetX = nextEnemy.x;
            u.targetY = nextEnemy.y;
            clearUnitPath(u);
          } else {
            resumeFollowOrLastKnown(state, u);
          }
        } else {
          u.order = 'idle';
          u.targetId = null;
        }
        continue;
      }
      const d = dist(u.x, u.y, target.x, target.y);
      const aimAngle = Math.atan2(target.y - u.y, target.x - u.x);
      const effRange = getUnitEffectiveRange(u);
      const isSieged = u.kind === 'siege' && u.siegeMode === 'siege';
      const canSeeTarget = !isSieged || isPointVisibleToFaction(state, u.faction, target.x, target.y);
      if (isSieged && (!canSeeTarget || d > effRange + target.radius)) {
        u.vx = 0;
        u.vy = 0;
        u.turretAngle += angleDiff(u.turretAngle, aimAngle) * Math.min(1, dt * 6);
        u.order = 'idle';
        u.targetId = null;
      } else if (d > effRange + target.radius) {
        steerUnitToward(state, u, target.x, target.y, dt);
        u.turretAngle += angleDiff(u.turretAngle, aimAngle) * Math.min(1, dt * 7);
      } else {
        u.vx = 0;
        u.vy = 0;
        u.turretAngle += angleDiff(u.turretAngle, aimAngle) * Math.min(1, dt * 9);
        if (u.kind === 'buggy' || u.kind === 'worker') {
          u.angle += angleDiff(u.angle, aimAngle) * Math.min(1, dt * 8);
        }
        if (u.cooldownTimer <= 0 && Math.abs(angleDiff(u.turretAngle, aimAngle)) < 0.35) {
          const cdMult = isSieged ? SIEGE_COOLDOWN_MULT : 1;
          const dmg = getUnitEffectiveDamage(state, u);
          const atkLvl = state.players[u.faction].attackLevel;
          u.cooldownTimer = spec.cooldown * cdMult;
          u.recoil = 1;
          if (spec.projectileSpeed > 0) {
            fireWeapon(
              state,
              u.faction,
              u.x,
              u.y,
              u.turretAngle,
              target.id,
              target.x,
              target.y,
              dmg,
              isSieged ? 390 : spec.projectileSpeed,
              isSieged ? SIEGE_SPLASH_RADIUS : spec.splashRadius,
              isSieged ? 'siegeShell' : u.kind === 'siege' ? 'missile' : u.kind === 'tank' ? 'shell' : 'bullet',
              events,
              isSieged ? SIEGE_SPLASH_CENTER_RATIO + atkLvl * SIEGE_SPLASH_UPGRADE_CENTER : undefined,
              isSieged ? SIEGE_SPLASH_EDGE_RATIO + atkLvl * SIEGE_SPLASH_UPGRADE_EDGE : undefined,
              undefined,
              undefined,
              u.id,
              false
            );
          } else {
            applyDamage(state, target.id, dmg, u.faction, events, u.x, u.y, u.id, false);
          }
        }
      }
    } else if (u.order === 'hold') {
      // Strictly never move from position for any reason; still engage enemies inside weapon range!
      u.vx = 0;
      u.vy = 0;
      if (u.kind !== 'worker' && u.kind !== 'truck' && spec.damage > 0) {
        const isSieged = u.kind === 'siege' && u.siegeMode === 'siege';
        const effRange = getUnitEffectiveRange(u);
        const enemy = findNearestEnemy(state, u.faction, u.x, u.y, effRange, isSieged, Boolean(spec.canTargetAir));
        if (enemy) {
          const d = dist(u.x, u.y, enemy.x, enemy.y);
          if (d <= effRange + enemy.radius) {
            const aimAngle = Math.atan2(enemy.y - u.y, enemy.x - u.x);
            u.turretAngle += angleDiff(u.turretAngle, aimAngle) * Math.min(1, dt * 9);
            if (u.kind === 'buggy') {
              u.angle += angleDiff(u.angle, aimAngle) * Math.min(1, dt * 8);
            }
            if (u.cooldownTimer <= 0 && Math.abs(angleDiff(u.turretAngle, aimAngle)) < 0.35) {
              const cdMult = isSieged ? SIEGE_COOLDOWN_MULT : 1;
              const dmg = getUnitEffectiveDamage(state, u);
              const atkLvl = state.players[u.faction].attackLevel;
              u.cooldownTimer = spec.cooldown * cdMult;
              u.recoil = 1;
              fireWeapon(
                state,
                u.faction,
                u.x,
                u.y,
                u.turretAngle,
                enemy.id,
                enemy.x,
                enemy.y,
                dmg,
                isSieged ? 390 : spec.projectileSpeed,
                isSieged ? SIEGE_SPLASH_RADIUS : spec.splashRadius,
                isSieged ? 'siegeShell' : u.kind === 'siege' ? 'missile' : u.kind === 'tank' ? 'shell' : 'bullet',
                events,
                isSieged ? SIEGE_SPLASH_CENTER_RATIO + atkLvl * SIEGE_SPLASH_UPGRADE_CENTER : undefined,
                isSieged ? SIEGE_SPLASH_EDGE_RATIO + atkLvl * SIEGE_SPLASH_UPGRADE_EDGE : undefined,
                undefined,
                undefined,
                u.id,
                false
              );
            }
          }
        }
      }
    } else if (u.order === 'follow') {
      const fUnit = u.followTargetId !== null ? findUnit(state, u.followTargetId) : undefined;
      const fBldg = !fUnit && u.followTargetId !== null ? findBuilding(state, u.followTargetId) : undefined;
      const fTarget =
        fUnit && fUnit.faction === u.faction
          ? fUnit
          : fBldg && fBldg.faction === u.faction
            ? fBldg
            : null;
      if (fTarget) {
        u.followLastX = fTarget.x;
        u.followLastY = fTarget.y;
        const dFollow = dist(u.x, u.y, fTarget.x, fTarget.y);

        // Priority for workers on repair/follow leash:
        // 1) If target itself is damaged and within leash, repair it first!
        // 2) Within leash radius, auto-repair damaged friendly units FIRST (most damaged),
        //    then damaged completed friendly structures (most damaged), returning afterward.
        if (u.kind === 'worker') {
          if (fTarget.hp < fTarget.maxHp && dFollow <= WORKER_REPAIR_LEASH) {
            u.repairThenFollowId = u.followTargetId;
            u.order = 'repair';
            u.targetId = fTarget.id;
            u.targetX = fTarget.x;
            u.targetY = fTarget.y;
            u.autoRepairing = false;
            clearUnitPath(u);
            continue;
          }
          if (dFollow <= WORKER_REPAIR_LEASH) {
            const damagedUnit = findNearbyDamagedFriendlyUnit(
              state,
              u,
              u.followTargetId,
              AUTO_REPAIR_RADIUS
            );
            if (damagedUnit) {
              u.repairThenFollowId = u.followTargetId;
              u.order = 'repair';
              u.targetId = damagedUnit.id;
              u.targetX = damagedUnit.x;
              u.targetY = damagedUnit.y;
              u.autoRepairing = damagedUnit.id !== u.followTargetId;
              clearUnitPath(u);
              continue;
            }
            const damagedBldg = findNearbyDamagedFriendlyBuilding(state, u, AUTO_REPAIR_RADIUS);
            if (damagedBldg) {
              u.repairThenFollowId = u.followTargetId;
              u.order = 'repair';
              u.targetId = damagedBldg.id;
              u.targetX = damagedBldg.x;
              u.targetY = damagedBldg.y;
              u.autoRepairing = damagedBldg.id !== u.followTargetId;
              clearUnitPath(u);
              continue;
            }
          }
        }

        // Priority for combat escort / unit-rallied vehicles: once in the followed unit's
        // close area, pause follow to engage enemies within notice radius; return to follow afterward.
        if (u.kind !== 'worker' && u.kind !== 'truck' && spec.damage > 0) {
          const effRange = getUnitEffectiveRange(u);
          if (dFollow <= FOLLOW_CLOSE_AREA) {
            const isSiegedEscort = u.kind === 'siege' && u.siegeMode === 'siege';
            const scanRange = isSiegedEscort
              ? effRange
              : Math.max(effRange + IDLE_ENGAGE_RANGE_BONUS, getUnitEffectiveSight(u) * 0.95);
            const enemy = findNearestEnemy(
              state,
              u.faction,
              u.x,
              u.y,
              scanRange,
              isSiegedEscort,
              Boolean(spec.canTargetAir)
            );
            if (enemy) {
              u.order = 'attackTarget';
              u.targetId = enemy.id;
              u.targetX = enemy.x;
              u.targetY = enemy.y;
              clearUnitPath(u);
              continue;
            }
          } else {
            // While still catching up to the escorted unit, opportunistically fire in weapon range
            const enemy = findNearestEnemy(state, u.faction, u.x, u.y, effRange, false, Boolean(spec.canTargetAir));
            if (enemy && dist(u.x, u.y, enemy.x, enemy.y) <= effRange + enemy.radius) {
              const aimAngle = Math.atan2(enemy.y - u.y, enemy.x - u.x);
              u.turretAngle += angleDiff(u.turretAngle, aimAngle) * Math.min(1, dt * 9);
              if (u.cooldownTimer <= 0 && Math.abs(angleDiff(u.turretAngle, aimAngle)) < 0.35) {
                const dmg = getUnitEffectiveDamage(state, u);
                u.cooldownTimer = spec.cooldown;
                u.recoil = 1;
                fireWeapon(
                  state,
                  u.faction,
                  u.x,
                  u.y,
                  u.turretAngle,
                  enemy.id,
                  enemy.x,
                  enemy.y,
                  dmg,
                  spec.projectileSpeed,
                  spec.splashRadius,
                  u.kind === 'siege' ? 'missile' : u.kind === 'tank' ? 'shell' : 'bullet',
                  events,
                  undefined,
                  undefined,
                  undefined,
                  undefined,
                  u.id,
                  false
                );
              }
            }
          }
        }
        if (dFollow > FOLLOW_DISTANCE) {
          steerUnitToward(state, u, fTarget.x, fTarget.y, dt);
        } else {
          u.vx *= 0.65;
          u.vy *= 0.65;
        }
      } else {
        // Followed unit was destroyed -> proceed to its last known location before stopping
        u.followTargetId = null;
        u.targetId = null;
        u.order = 'move';
        u.targetX = u.followLastX;
        u.targetY = u.followLastY;
      }
    } else if (u.order === 'attackMove' || u.order === 'patrol' || u.order === 'idle') {
      if (u.kind === 'truck' && u.truckMode === 'transit' && u.truckLoads > 0) {
        const nearCmd = findNearestCommand(state, u.faction, u.x, u.y);
        if (nearCmd && dist(u.x, u.y, nearCmd.x, nearCmd.y) <= BUILDING_SPECS.command.radius + spec.radius + 24) {
          unloadTruckCargo(state, u, events);
        }
      }
      const isSieged = u.kind === 'siege' && u.siegeMode === 'siege';
      const effRange = getUnitEffectiveRange(u);
      const effSight = getUnitEffectiveSight(u);
      const scanRange = isSieged
        ? effRange
        : u.order === 'idle'
          ? Math.max(effRange + IDLE_ENGAGE_RANGE_BONUS, effSight * 0.95)
          : effSight;
      let enemy =
        u.kind === 'truck' || spec.damage <= 0
          ? null
          : findNearestEnemy(state, u.faction, u.x, u.y, scanRange, isSieged, Boolean(spec.canTargetAir));
      // Nearby idle combat units also step up to assist an adjacent ally actively in combat
      if (!enemy && u.order === 'idle' && u.kind !== 'worker' && u.kind !== 'truck' && spec.damage > 0 && !isSieged) {
        const assistR2 = ALLY_ASSIST_RADIUS * ALLY_ASSIST_RADIUS;
        for (const ally of state.units) {
          if (ally.faction !== u.faction || ally.id === u.id || ally.kind === 'worker' || ally.kind === 'truck') continue;
          if (ally.cooldownTimer <= 0 && ally.order !== 'attackTarget') continue;
          if (distSq(u.x, u.y, ally.x, ally.y) <= assistR2) {
            const allyEnemy = findNearestEnemy(state, u.faction, ally.x, ally.y, scanRange, false, Boolean(spec.canTargetAir));
            if (allyEnemy) {
              enemy = allyEnemy;
              break;
            }
          }
        }
      }
      if (enemy && u.kind !== 'worker' && u.kind !== 'truck' && spec.damage > 0) {
        const d = dist(u.x, u.y, enemy.x, enemy.y);
        const aimAngle = Math.atan2(enemy.y - u.y, enemy.x - u.x);
        if (d <= effRange + enemy.radius) {
          u.vx = 0;
          u.vy = 0;
          u.turretAngle += angleDiff(u.turretAngle, aimAngle) * Math.min(1, dt * 9);
          if (u.kind === 'buggy') {
            u.angle += angleDiff(u.angle, aimAngle) * Math.min(1, dt * 8);
          }
          if (u.cooldownTimer <= 0 && Math.abs(angleDiff(u.turretAngle, aimAngle)) < 0.35) {
            const cdMult = isSieged ? SIEGE_COOLDOWN_MULT : 1;
            const dmg = getUnitEffectiveDamage(state, u);
            const atkLvl = state.players[u.faction].attackLevel;
            u.cooldownTimer = spec.cooldown * cdMult;
            u.recoil = 1;
            fireWeapon(
              state,
              u.faction,
              u.x,
              u.y,
              u.turretAngle,
              enemy.id,
              enemy.x,
              enemy.y,
              dmg,
              isSieged ? 390 : spec.projectileSpeed,
              isSieged ? SIEGE_SPLASH_RADIUS : spec.splashRadius,
              isSieged ? 'siegeShell' : u.kind === 'siege' ? 'missile' : u.kind === 'tank' ? 'shell' : 'bullet',
              events,
              isSieged ? SIEGE_SPLASH_CENTER_RATIO + atkLvl * SIEGE_SPLASH_UPGRADE_CENTER : undefined,
              isSieged ? SIEGE_SPLASH_EDGE_RATIO + atkLvl * SIEGE_SPLASH_UPGRADE_EDGE : undefined,
              undefined,
              undefined,
              u.id,
              false
            );
          }
          continue;
        } else if (!isSieged) {
          // Move into weapon range to engage (including idle nearby units so squad fights together!)
          steerUnitToward(state, u, enemy.x, enemy.y, dt);
          u.turretAngle += angleDiff(u.turretAngle, aimAngle) * Math.min(1, dt * 7);
          continue;
        }
      }

      if (isSieged) {
        u.vx = 0;
        u.vy = 0;
        continue;
      }

      if (u.respondPos && u.respondTimer > 0 && u.kind !== 'worker' && u.kind !== 'truck') {
        const rd = steerUnitToward(state, u, u.respondPos.x, u.respondPos.y, dt);
        if (rd < 42) {
          u.respondPos = null;
          u.respondTimer = 0;
        }
      } else if (u.order === 'attackMove') {
        const d = steerUnitToward(state, u, u.targetX, u.targetY, dt);
        if (d < 16) {
          u.order = 'idle';
          u.vx = 0;
          u.vy = 0;
        }
      } else if (u.order === 'patrol' && u.patrolA && u.patrolB) {
        const dest = u.patrolForward ? u.patrolB : u.patrolA;
        const d = steerUnitToward(state, u, dest.x, dest.y, dt);
        if (d < 18) {
          u.patrolForward = !u.patrolForward;
        }
      } else {
        u.vx *= 0.8;
        u.vy *= 0.8;
        // Auto-repair: idle workers prioritize most-damaged friendly units FIRST, then most-damaged completed structures
        if (u.kind === 'worker' && state.players[u.faction].autoRepairEnabled) {
          const bestUnit = findNearbyDamagedFriendlyUnit(state, u, null, AUTO_REPAIR_RADIUS);
          if (bestUnit) {
            u.order = 'repair';
            u.targetId = bestUnit.id;
            u.targetX = bestUnit.x;
            u.targetY = bestUnit.y;
            u.autoRepairing = true;
          } else {
            const bestBldg = findNearbyDamagedFriendlyBuilding(state, u, AUTO_REPAIR_RADIUS);
            if (bestBldg) {
              u.order = 'repair';
              u.targetId = bestBldg.id;
              u.targetX = bestBldg.x;
              u.targetY = bestBldg.y;
              u.autoRepairing = true;
            }
          }
        }
      }
    }

    // Stuck detection for ALL ground units -> auto-repath; workers also get temporary friendly float-escape
    if (!UNIT_SPECS[u.kind].isFlying) {
      const wantsMove =
        (u.order === 'move' ||
          u.order === 'attackMove' ||
          u.order === 'patrol' ||
          u.order === 'follow' ||
          u.order === 'gather' ||
          u.order === 'returnResource' ||
          u.order === 'build' ||
          u.order === 'repair' ||
          u.order === 'deployCollect' ||
          u.order === 'truckReturn' ||
          u.order === 'loadTransport') &&
        !u.isMining &&
        !u.isWorking &&
        Math.hypot(u.vx, u.vy) > 10;
      if (wantsMove) {
        const moved = Math.hypot(u.x - u.lastCheckX, u.y - u.lastCheckY);
        const curGoalDist = Math.hypot(u.targetX - u.x, u.targetY - u.y);
        const bestDist = u.pathBestGoalDist ?? curGoalDist;
        const madeGoalProgress = curGoalDist < bestDist - 10;
        const movedSubstantially = moved >= 22;
        if (madeGoalProgress) {
          u.pathBestGoalDist = curGoalDist;
        }
        if (!madeGoalProgress && !movedSubstantially) {
          u.stuckTimer += dt;
          if (u.kind === 'worker' && u.stuckTimer >= 0.65) {
            u.floatTimer = 1.6;
            u.stuckTimer = 0;
            u.pathGoalKey = undefined;
            u.pathRecalcTimer = 0;
            u.lastCheckX = u.x;
            u.lastCheckY = u.y;
          } else if (u.stuckTimer >= 0.45) {
            u.pathGoalKey = undefined;
            u.pathRecalcTimer = 0;
            u.stuckTimer = 0.25;
            u.lastCheckX = u.x;
            u.lastCheckY = u.y;
          }
        } else {
          u.stuckTimer = 0;
          u.lastCheckX = u.x;
          u.lastCheckY = u.y;
        }
      } else {
        u.stuckTimer = 0;
        u.lastCheckX = u.x;
        u.lastCheckY = u.y;
        u.pathBestGoalDist = undefined;
      }
    }
  }

  // Commit transport boarding/unloading safely outside the unit loop
  if (boardedUnitIds.size > 0) {
    state.units = state.units.filter((u) => !boardedUnitIds.has(u.id));
  }
  if (newlyUnloaded.length > 0) {
    for (const nu of newlyUnloaded) state.units.push(nu);
  }

  // 3. Soft unit-unit separation & world clamp
  for (let i = 0; i < state.units.length; i++) {
    const a = state.units[i];
    const ra = UNIT_SPECS[a.kind].radius;
    const aFlying = Boolean(UNIT_SPECS[a.kind].isFlying);
    for (let j = i + 1; j < state.units.length; j++) {
      const b = state.units[j];
      // Air and ground units occupy separate altitude layers and never push each other
      if (aFlying !== Boolean(UNIT_SPECS[b.kind].isFlying)) continue;
      const rb = UNIT_SPECS[b.kind].radius;
      const minD = ra + rb + 2;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < minD * minD && d2 > 0.001) {
        const d = Math.sqrt(d2);
        const overlap = (minD - d) * 0.42;
        const nx = dx / d;
        const ny = dy / d;
        const aAnchored =
          a.order === 'hold' ||
          (a.kind === 'truck' && a.truckMode !== 'transit') ||
          (a.kind === 'siege' && a.siegeMode !== 'mobile');
        const bAnchored =
          b.order === 'hold' ||
          (b.kind === 'truck' && b.truckMode !== 'transit') ||
          (b.kind === 'siege' && b.siegeMode !== 'mobile');
        // Floating workers phase cleanly past friendly units to escape traps
        const aFloatingFriendly = a.kind === 'worker' && a.floatTimer > 0 && a.faction === b.faction;
        const bFloatingFriendly = b.kind === 'worker' && b.floatTimer > 0 && a.faction === b.faction;
        if (aFloatingFriendly || bFloatingFriendly) {
          continue;
        }
        // Actively mining/returning workers float smoothly over non-mining units in the way,
        // while still separating from other mining workers so the 2-per-ore-tile cap stays enforced.
        const aMining = isMinerFloatingOrder(a);
        const bMining = isMinerFloatingOrder(b);
        if ((aMining || bMining) && !(aMining && bMining)) {
          continue;
        }
        if (!aAnchored && !bAnchored) {
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;
        } else if (aAnchored && !bAnchored) {
          b.x += nx * overlap * 1.9;
          b.y += ny * overlap * 1.9;
        } else if (!aAnchored && bAnchored) {
          a.x -= nx * overlap * 1.9;
          a.y -= ny * overlap * 1.9;
        }
      }
    }
    if (!aFlying) {
      // Keep out of impassable cliff walls
      const wallPush = getCliffWallPush(state, a.x, a.y, ra * 0.72);
      if (wallPush) {
        a.x += wallPush.nx * wallPush.overlap;
        a.y += wallPush.ny * wallPush.overlap;
      }
      // Prevent ground units from being pushed across cliff edges outside ramps
      if (state.elevations.length > 0 && !isPointOnRamp(state, a.x, a.y, 4)) {
        for (const pl of state.elevations) {
          const sd = sdRoundedRect(a.x, a.y, pl);
          const margin = ra * 0.5;
          if (Math.abs(sd) < margin) {
            // Determine outward/inward normal via small finite difference
            const gx = sdRoundedRect(a.x + 2, a.y, pl) - sdRoundedRect(a.x - 2, a.y, pl);
            const gy = sdRoundedRect(a.x, a.y + 2, pl) - sdRoundedRect(a.x, a.y - 2, pl);
            const glen = Math.hypot(gx, gy) || 1;
            const nx = gx / glen;
            const ny = gy / glen;
            // Push toward whichever side the unit center is on (out if outside, in if inside)
            const sign = sd >= 0 ? 1 : -1;
            const push = margin - Math.abs(sd);
            a.x += nx * sign * push;
            a.y += ny * sign * push;
          }
        }
      }
      // Keep out of rock obstacles
      for (const o of state.obstacles) {
        const rad = (o.rx + o.ry) * 0.48 + ra;
        const dx = a.x - o.x;
        const dy = a.y - o.y;
        const d = Math.hypot(dx, dy);
        if (d < rad && d > 0.001) {
          a.x = o.x + (dx / d) * rad;
          a.y = o.y + (dy / d) * rad;
        }
      }
      // Keep ground units out of river water unless crossing on a bridge
      if (state.rivers.length > 0 && !isPointOnBridge(state, a.x, a.y, 4)) {
        for (const seg of state.rivers) {
          const cp = closestPointOnSegment(a.x, a.y, seg.x1, seg.y1, seg.x2, seg.y2);
          const minR = seg.halfWidth + ra * 0.65;
          if (cp.dist < minR) {
            if (cp.dist > 0.001) {
              a.x = cp.x + ((a.x - cp.x) / cp.dist) * minR;
              a.y = cp.y + ((a.y - cp.y) / cp.dist) * minR;
            } else {
              a.x = cp.x - minR;
            }
          }
        }
      }
    }
    a.x = clamp(a.x, ra + 10, state.width - ra - 10);
    a.y = clamp(a.y, ra + 10, state.height - ra - 10);
  }

  // 4. Update projectiles
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i];
    p.age += dt;
    if (p.targetId !== null) {
      const tu = findUnit(state, p.targetId);
      const tb = findBuilding(state, p.targetId);
      if (tu) {
        p.targetX = tu.x + (p.impactOffsetX ?? 0);
        p.targetY = tu.y + (p.impactOffsetY ?? 0);
      } else if (tb) {
        p.targetX = tb.x + (p.impactOffsetX ?? 0);
        p.targetY = tb.y + (p.impactOffsetY ?? 0);
      }
    }
    const dx = p.targetX - p.x;
    const dy = p.targetY - p.y;
    const d = Math.hypot(dx, dy);
    const step = p.speed * dt;
    if (d <= step + 8 || p.age >= p.maxAge) {
      if (p.kind === 'aaMissile' && p.splashRadius > 0) {
        events.push({
          type: 'explosion',
          x: p.targetX,
          y: p.targetY,
          scale: 0.72,
          sound: 'explosion',
        });
        // Primary air target takes 100% missile damage
        if (p.targetId !== null) {
          applyDamage(state, p.targetId, p.damage, p.faction, events, p.startX, p.startY, p.attackerId, p.attackerIsBuilding);
        }
        // Splash damage to nearby units (both air & ground) fading linearly from 33% -> 5% at blast edge
        const centerRatio = p.splashCenterRatio ?? AA_SPLASH_CENTER_RATIO;
        const edgeRatio = p.splashEdgeRatio ?? AA_SPLASH_EDGE_RATIO;
        const r2 = p.splashRadius * p.splashRadius;
        for (const u of [...state.units]) {
          if (u.faction === p.faction || u.id === p.targetId) continue;
          const d2 = distSq(u.x, u.y, p.targetX, p.targetY);
          if (d2 <= r2) {
            const t = Math.min(1, Math.sqrt(d2) / p.splashRadius);
            const ratio = centerRatio * (1 - t) + edgeRatio * t;
            applyDamage(state, u.id, p.damage * ratio, p.faction, events, p.startX, p.startY, p.attackerId, p.attackerIsBuilding);
          }
        }
      } else if (p.kind === 'siegeShell' && p.splashRadius > 0) {
        events.push({
          type: 'tungstenBurst',
          x: p.targetX,
          y: p.targetY,
          scale: p.splashRadius,
          sound: 'siegeImpact',
        });
        // Primary target takes 100% total damage
        if (p.targetId !== null) {
          applyDamage(state, p.targetId, p.damage, p.faction, events, p.startX, p.startY, p.attackerId, p.attackerIsBuilding);
        }
        const centerRatio = p.splashCenterRatio ?? SIEGE_SPLASH_CENTER_RATIO;
        const edgeRatio = p.splashEdgeRatio ?? SIEGE_SPLASH_EDGE_RATIO;
        const r2 = p.splashRadius * p.splashRadius;
        for (const u of [...state.units]) {
          if (u.faction === p.faction || u.id === p.targetId || UNIT_SPECS[u.kind].isFlying) continue;
          const d2 = distSq(u.x, u.y, p.targetX, p.targetY);
          if (d2 <= r2) {
            const t = Math.min(1, Math.sqrt(d2) / p.splashRadius);
            const ratio = centerRatio * (1 - t) + edgeRatio * t;
            applyDamage(state, u.id, p.damage * ratio, p.faction, events, p.startX, p.startY, p.attackerId, p.attackerIsBuilding);
          }
        }
        for (const b of [...state.buildings]) {
          if (b.faction === p.faction || b.id === p.targetId) continue;
          const bRad = BUILDING_SPECS[b.kind].radius;
          const edgeDist = Math.max(0, dist(b.x, b.y, p.targetX, p.targetY) - bRad);
          if (edgeDist <= p.splashRadius) {
            const t = Math.min(1, edgeDist / p.splashRadius);
            const ratio = centerRatio * (1 - t) + edgeRatio * t;
            applyDamage(state, b.id, p.damage * ratio, p.faction, events, p.startX, p.startY, p.attackerId, p.attackerIsBuilding);
          }
        }
      } else if (p.splashRadius > 0) {
        events.push({
          type: 'explosion',
          x: p.targetX,
          y: p.targetY,
          scale: 0.95,
          sound: 'explosion',
        });
        const r2 = p.splashRadius * p.splashRadius;
        for (const u of [...state.units]) {
          if (u.faction === p.faction || UNIT_SPECS[u.kind].isFlying) continue;
          const d2 = distSq(u.x, u.y, p.targetX, p.targetY);
          if (d2 <= r2) {
            const mult = 1 - (Math.sqrt(d2) / p.splashRadius) * 0.45;
            applyDamage(state, u.id, p.damage * mult, p.faction, events, p.startX, p.startY, p.attackerId, p.attackerIsBuilding);
          }
        }
        for (const b of [...state.buildings]) {
          if (b.faction === p.faction) continue;
          const bRad = BUILDING_SPECS[b.kind].radius;
          if (dist(b.x, b.y, p.targetX, p.targetY) <= p.splashRadius + bRad) {
            applyDamage(state, b.id, p.damage * 0.85, p.faction, events, p.startX, p.startY, p.attackerId, p.attackerIsBuilding);
          }
        }
      } else if (p.targetId !== null) {
        applyDamage(state, p.targetId, p.damage, p.faction, events, p.startX, p.startY, p.attackerId, p.attackerIsBuilding);
      }
      state.projectiles.splice(i, 1);
    } else {
      p.x += (dx / d) * step;
      p.y += (dy / d) * step;
    }
  }

  // 5. Recompute supply, peak army value & check victory/defeat
  recomputeSupply(state);
  const armyValues = new Float64Array(state.players.length);
  for (const u of state.units) {
    if (u.kind !== 'worker') {
      const s = UNIT_SPECS[u.kind];
      armyValues[u.faction] += s.costOre + s.costGas;
    }
    if (u.cargoUnits && u.cargoUnits.length > 0) {
      for (const p of u.cargoUnits) {
        if (p.kind !== 'worker') {
          const ps = UNIT_SPECS[p.kind];
          armyValues[u.faction] += ps.costOre + ps.costGas;
        }
      }
    }
  }
  for (let f = 0; f < state.players.length; f++) {
    const val = Math.round(armyValues[f]);
    if (val > state.players[f].stats.maxArmyValue) {
      state.players[f].stats.maxArmyValue = val;
    }
  }

  const aliveFactions = new Set<FactionId>();
  for (const b of state.buildings) {
    aliveFactions.add(b.faction);
  }
  if (aliveFactions.size <= 1) {
    state.finished = true;
    state.winner = aliveFactions.size === 1 ? Array.from(aliveFactions)[0] : null;
  }

  return events;
}
