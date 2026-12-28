export type FactionId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const MAX_MULTIPLAYER_SLOTS = 8;

export interface FactionColorPalette {
  main: string;
  building: string;
  dark: string;
  buildingDark: string;
  light: string;
  text: string;
  scanRgba: string;
  ghostRgba: string;
  minimapBuilding: string;
  minimapUnit: string;
}

export const FACTION_COLORS: ReadonlyArray<FactionColorPalette> = [
  { main: '#3b9eff', building: '#2b7de9', dark: '#1d4ed8', buildingDark: '#173f78', light: '#7cc4ff', text: '#7dd3fc', scanRgba: 'rgba(96, 165, 250, 0.55)', ghostRgba: 'rgba(96, 165, 250, 0.72)', minimapBuilding: '#60a5fa', minimapUnit: '#93c5fd' },
  { main: '#ef4444', building: '#dc2626', dark: '#991b1b', buildingDark: '#7f1d1d', light: '#fca5a5', text: '#fca5a5', scanRgba: 'rgba(248, 113, 113, 0.55)', ghostRgba: 'rgba(248, 113, 113, 0.72)', minimapBuilding: '#f87171', minimapUnit: '#fca5a5' },
  { main: '#10b981', building: '#059669', dark: '#047857', buildingDark: '#065f46', light: '#6ee7b7', text: '#6ee7b7', scanRgba: 'rgba(52, 211, 153, 0.55)', ghostRgba: 'rgba(52, 211, 153, 0.72)', minimapBuilding: '#34d399', minimapUnit: '#6ee7b7' },
  { main: '#f59e0b', building: '#d97706', dark: '#b45309', buildingDark: '#92400e', light: '#fcd34d', text: '#fcd34d', scanRgba: 'rgba(251, 191, 36, 0.55)', ghostRgba: 'rgba(251, 191, 36, 0.72)', minimapBuilding: '#fbbf24', minimapUnit: '#fde68a' },
  { main: '#a855f7', building: '#9333ea', dark: '#7e22ce', buildingDark: '#6b21a8', light: '#d8b4fe', text: '#d8b4fe', scanRgba: 'rgba(192, 132, 252, 0.55)', ghostRgba: 'rgba(192, 132, 252, 0.72)', minimapBuilding: '#c084fc', minimapUnit: '#e9d5ff' },
  { main: '#06b6d4', building: '#0891b2', dark: '#0e7490', buildingDark: '#155e75', light: '#67e8f9', text: '#67e8f9', scanRgba: 'rgba(34, 211, 238, 0.55)', ghostRgba: 'rgba(34, 211, 238, 0.72)', minimapBuilding: '#22d3ee', minimapUnit: '#a5f3fc' },
  { main: '#f97316', building: '#ea580c', dark: '#c2410c', buildingDark: '#9a3412', light: '#fdba74', text: '#fdba74', scanRgba: 'rgba(251, 146, 60, 0.55)', ghostRgba: 'rgba(251, 146, 60, 0.72)', minimapBuilding: '#fb923c', minimapUnit: '#fed7aa' },
  { main: '#ec4899', building: '#db2777', dark: '#be185d', buildingDark: '#9d174d', light: '#f9a8d4', text: '#f9a8d4', scanRgba: 'rgba(244, 114, 182, 0.55)', ghostRgba: 'rgba(244, 114, 182, 0.72)', minimapBuilding: '#f472b6', minimapUnit: '#fbcfe8' },
];

export function getFactionColors(faction: number): FactionColorPalette {
  return FACTION_COLORS[Math.abs(faction) % FACTION_COLORS.length];
}

export type GameMode = 'title' | 'skirmish' | 'multiplayer';
export type Difficulty = 'easy' | 'normal' | 'hard';
export type MatchStatus = 'playing' | 'victory' | 'defeat';

export type UnitKind = 'worker' | 'buggy' | 'tank' | 'siege' | 'truck' | 'drone' | 'transport';
export type UnitSizeTag = 'small' | 'medium' | 'large' | 'massive';
export type BuildingKind =
  | 'command'
  | 'factory'
  | 'depot'
  | 'turret'
  | 'aa'
  | 'research'
  | 'advResearch'
  | 'sat'
  | 'heliport';
export type ResourceKind = 'ore' | 'gas';
export type TruckMode = 'transit' | 'collection' | 'transforming';
export type SiegeMode = 'mobile' | 'transformingToSiege' | 'siege' | 'transformingToMobile';
export type UpgradeKind = 'attack' | 'defense' | 'airAttack' | 'airDefense';
export type SpecialAbilityResearchKind =
  | 'buggyBoost'
  | 'tankArmor'
  | 'siegeMode'
  | 'transportAfterburners';
export type AnyResearchKind = UpgradeKind | SpecialAbilityResearchKind;

export type UnlockedSpecials = Record<SpecialAbilityResearchKind, boolean>;

export function createLockedSpecials(): UnlockedSpecials {
  return {
    buggyBoost: false,
    tankArmor: false,
    siegeMode: false,
    transportAfterburners: false,
  };
}

export interface SpecialResearchSpec {
  kind: SpecialAbilityResearchKind;
  unitKind: UnitKind;
  label: string;
  shortLabel: string;
  hint: string;
  ore: number;
  gas: number;
  duration: number;
  accent: string;
  hotkey: string;
}

export const SPECIAL_RESEARCH_ORDER: SpecialAbilityResearchKind[] = [
  'buggyBoost',
  'tankArmor',
  'siegeMode',
  'transportAfterburners',
];

export const SPECIAL_RESEARCH_SPECS: Record<SpecialAbilityResearchKind, SpecialResearchSpec> = {
  buggyBoost: {
    kind: 'buggyBoost',
    unitKind: 'buggy',
    label: 'Turbo Boost',
    shortLabel: 'Turbo',
    hint: 'Unlocks Recon Buggy Turbo Boost (+70% speed, +20% range)',
    ore: 140,
    gas: 90,
    duration: 31, // scaled to Recon Buggy (6.875s × 4.5 ≈ 31s)
    accent: '#c084fc',
    hotkey: 'Q',
  },
  tankArmor: {
    kind: 'tankArmor',
    unitKind: 'tank',
    label: 'Reactive Armor',
    shortLabel: 'Armor',
    hint: 'Unlocks Assault Tank Reactive Armor (+12% damage reduction)',
    ore: 180,
    gas: 120,
    duration: 48, // scaled to Assault Tank (10.625s × 4.5 ≈ 48s)
    accent: '#38bdf8',
    hotkey: 'W',
  },
  siegeMode: {
    kind: 'siegeMode',
    unitKind: 'siege',
    label: 'Siege Mode',
    shortLabel: 'Siege',
    hint: 'Unlocks Siege Walker deploy/undeploy artillery mode',
    ore: 220,
    gas: 160,
    duration: 65, // scaled to Siege Walker (14.375s × 4.5 ≈ 65s)
    accent: '#f59e0b',
    hotkey: 'E',
  },
  transportAfterburners: {
    kind: 'transportAfterburners',
    unitKind: 'transport',
    label: 'Afterburners',
    shortLabel: 'Burner',
    hint: 'Unlocks Transport Afterburners (+25% speed for 5s, 30s CD)',
    ore: 160,
    gas: 110,
    duration: 68, // scaled to Air Transport (15s × 4.5 ≈ 68s)
    accent: '#fb923c',
    hotkey: 'R',
  },
};

export const UNIT_TO_SPECIAL_RESEARCH: Partial<Record<UnitKind, SpecialAbilityResearchKind>> = {
  buggy: 'buggyBoost',
  tank: 'tankArmor',
  siege: 'siegeMode',
  transport: 'transportAfterburners',
};

export function isSpecialResearchKind(kind: string): kind is SpecialAbilityResearchKind {
  return (
    kind === 'buggyBoost' ||
    kind === 'tankArmor' ||
    kind === 'siegeMode' ||
    kind === 'transportAfterburners'
  );
}

export function isAirUpgradeKind(kind: string): kind is 'airAttack' | 'airDefense' {
  return kind === 'airAttack' || kind === 'airDefense';
}

export function isUnitSpecialUnlocked(kind: UnitKind, unlocked?: UnlockedSpecials | null): boolean {
  const rk = UNIT_TO_SPECIAL_RESEARCH[kind];
  if (!rk) return false;
  return Boolean(unlocked && unlocked[rk]);
}

export type OrderKind =
  | 'idle'
  | 'move'
  | 'attackMove'
  | 'attackTarget'
  | 'patrol'
  | 'follow'
  | 'hold'
  | 'gather'
  | 'returnResource'
  | 'build'
  | 'repair'
  | 'deployCollect'
  | 'truckReturn'
  | 'truckTransform'
  | 'loadTransport'
  | 'unloadTransport';

export interface Vec2 {
  x: number;
  y: number;
}

export interface UnitSpec {
  kind: UnitKind;
  label: string;
  shortLabel: string;
  maxHp: number;
  speed: number;
  radius: number;
  costOre: number;
  costGas: number;
  supply: number;
  buildTime: number;
  range: number;
  sight: number;
  damage: number;
  cooldown: number;
  projectileSpeed: number;
  splashRadius: number;
  role: string;
  producedBy: BuildingKind;
  hotkey: string;
  sizeTag: UnitSizeTag;
  /** Number of transport cargo slots consumed when loaded (0 = cannot be transported). */
  cargoSize: number;
  cargoCapacity?: number;
  isFlying?: boolean;
  canTargetAir?: boolean;
}

export interface BuildingSpec {
  kind: BuildingKind;
  label: string;
  shortLabel: string;
  maxHp: number;
  radius: number;
  costOre: number;
  costGas: number;
  buildTime: number;
  supplyBonus: number;
  range: number;
  damage: number;
  cooldown: number;
  projectileSpeed: number;
  role: string;
  trainable: UnitKind[];
  hotkey: string;
}

export const APP_VERSION = 'v1.7.0';
export const EDGE_SCROLL_MARGIN = 52;

/**
 * Returns a normalized screen-edge scroll vector when a touch pointer enters the
 * viewport border margin. Returns { dx: 0, dy: 0 } everywhere inside the safe interior.
 */
export function computeEdgeScrollVector(
  x: number,
  y: number,
  vpW: number,
  vpH: number,
  margin: number = EDGE_SCROLL_MARGIN
): { dx: number; dy: number } {
  if (vpW <= 0 || vpH <= 0 || margin <= 0) return { dx: 0, dy: 0 };
  const effectiveMargin = Math.min(margin, vpW * 0.25, vpH * 0.25);
  let dx = 0;
  let dy = 0;
  if (x < effectiveMargin) {
    dx = -Math.max(0.45, Math.min(1, (effectiveMargin - x) / effectiveMargin));
  } else if (x > vpW - effectiveMargin) {
    dx = Math.max(0.45, Math.min(1, (x - (vpW - effectiveMargin)) / effectiveMargin));
  }
  if (y < effectiveMargin) {
    dy = -Math.max(0.45, Math.min(1, (effectiveMargin - y) / effectiveMargin));
  } else if (y > vpH - effectiveMargin) {
    dy = Math.max(0.45, Math.min(1, (y - (vpH - effectiveMargin)) / effectiveMargin));
  }
  const len = Math.hypot(dx, dy);
  if (len > 1) {
    dx /= len;
    dy /= len;
  }
  return { dx, dy };
}

export const WORLD_WIDTH = 4000;
export const WORLD_HEIGHT = 4000;
export const GRID_SIZE = 40;
export const ORE_TILE_RADIUS = 20; // 1 tile wide (40px = GRID_SIZE)
export const MAX_WORKERS_PER_NODE = 2; // max 2 workers actively mining any single 1-tile ore tile or gas vent
export const MAX_WORKERS_PER_ORE_PILE = MAX_WORKERS_PER_NODE;
export function getMaxWorkersForResource(_kind: ResourceKind): number {
  return MAX_WORKERS_PER_NODE;
}
export const FOG_LINGER_SECONDS = 1.0; // vision lingers 1s after last unit leaves before returning to fog
export const WORKER_CARRY_CAPACITY = 12;
export const WORKER_MINE_DURATION = 2.4;
export const TRUCK_MAX_LOADS = 10;
export const TRUCK_TRANSFORM_TIME = 1.8;
export const AUTO_REPAIR_RADIUS = 240;
export const WORKER_REPAIR_LEASH = AUTO_REPAIR_RADIUS;
export const REPAIR_COST_RATIO = 2 / 3;
export const MAX_SUPPLY_CAP = 400;
export const MAX_QUEUE_SIZE = 5;
export const IDLE_ENGAGE_RANGE_BONUS = 125;
export const ALLY_ASSIST_RADIUS = 230;
export const UNDER_ATTACK_RESPOND_RADIUS = 360;
export const FOLLOW_DISTANCE = 44;
export const FOLLOW_CLOSE_AREA = FOLLOW_DISTANCE + 110;

// Exact Target-Lock Command Verification VFX parameters
export const TARGET_LOCK_FADE_IN_SEC = 0.2;
export const TARGET_LOCK_SPIN_SEC = 1.25;
export const TARGET_LOCK_FADE_OUT_SEC = 0.359;
export const TARGET_LOCK_TOTAL_SEC = TARGET_LOCK_SPIN_SEC + TARGET_LOCK_FADE_OUT_SEC;
export const TARGET_LOCK_MAX_ALPHA = 0.22;
export const TARGET_LOCK_CIRCLE_SCALE = 1.08;
export const TARGET_LOCK_ARC_SCALE = 1.1;
export const TARGET_LOCK_ARC_SPAN = Math.PI * 2 * 0.45;
export const TARGET_LOCK_ROTATIONS = 2;

export function getTargetLockOpacity(elapsedSec: number): number {
  if (elapsedSec <= 0 || elapsedSec >= TARGET_LOCK_TOTAL_SEC) return 0;
  if (elapsedSec < TARGET_LOCK_FADE_IN_SEC) {
    return (elapsedSec / TARGET_LOCK_FADE_IN_SEC) * TARGET_LOCK_MAX_ALPHA;
  }
  if (elapsedSec <= TARGET_LOCK_SPIN_SEC) {
    return TARGET_LOCK_MAX_ALPHA;
  }
  const fadeT = (elapsedSec - TARGET_LOCK_SPIN_SEC) / TARGET_LOCK_FADE_OUT_SEC;
  return Math.max(0, (1 - fadeT) * TARGET_LOCK_MAX_ALPHA);
}

export function getTargetLockAngle(elapsedSec: number): number {
  const spinT = Math.min(1, Math.max(0, elapsedSec / TARGET_LOCK_SPIN_SEC));
  return spinT * Math.PI * 2 * TARGET_LOCK_ROTATIONS;
}

export type UnitRole = 'worker' | 'combat' | 'support' | 'transport' | 'harvester';

export function getUnitRole(kind: UnitKind): UnitRole {
  switch (kind) {
    case 'worker':
      return 'worker';
    case 'truck':
      return 'harvester';
    case 'transport':
      return 'transport';
    case 'drone':
      return 'support';
    case 'buggy':
    case 'tank':
    case 'siege':
    default:
      return 'combat';
  }
}

export function isWorkerUnit(kind: UnitKind): boolean {
  return getUnitRole(kind) === 'worker';
}

export function isCombatUnit(kind: UnitKind): boolean {
  return getUnitRole(kind) === 'combat';
}

/** Picks the most damaged candidate (lowest hp/maxHp ratio), tie-breaking by closest distance. */
export function pickMostDamaged<T extends { hp: number; maxHp: number }>(
  items: ReadonlyArray<T>,
  distSqFn: (item: T) => number
): T | null {
  let best: T | null = null;
  let bestRatio = 2;
  let bestD2 = Infinity;
  for (const item of items) {
    const ratio = item.maxHp > 0 ? item.hp / item.maxHp : 1;
    const d2 = distSqFn(item);
    if (ratio < bestRatio - 1e-4 || (Math.abs(ratio - bestRatio) <= 1e-4 && d2 < bestD2)) {
      best = item;
      bestRatio = ratio;
      bestD2 = d2;
    }
  }
  return best;
}

export const CC_VISION_RADIUS = 520;
export const CC_MIN_RESOURCE_DIST = 290; // clear walkway around enlarged radius-104 Central Command
export const TREE_COVER_DAMAGE_MULT = 0.75; // 25% damage reduction under tree canopies
export const TREE_COVER_PAD = 12;
export const SAT_SCAN_RADIUS = Math.round(CC_VISION_RADIUS * 1.5); // 615
export const SAT_SCAN_DURATION = 10;
export const SAT_SCAN_COOLDOWN = 45;

export const SIEGE_TRANSFORM_TIME = 2.25;
export const SIEGE_RANGE_MULT = 2.8; // +100% expansion over previous 1.4x sieged max range
export const SIEGE_SIGHT_MULT = 1.1;
export const SIEGE_DAMAGE_MULT = 3.25; // +225%
export const SIEGE_COOLDOWN_MULT = 2.5; // fire rate decreased by 150%
export const SIEGE_SPLASH_RADIUS = 68;
export const SIEGE_SPLASH_CENTER_RATIO = 0.4;
export const SIEGE_SPLASH_EDGE_RATIO = 0.05;
export const SIEGE_SPLASH_UPGRADE_CENTER = 0.05; // +5% per ATK level
export const SIEGE_SPLASH_UPGRADE_EDGE = 0.0125; // +1.25% per ATK level

export const AA_RELOAD_TIME = 4.0;
export const AA_SALVO_COUNT = 3;
export const AA_SPLASH_RADIUS = 24; // half of defense turret full width (radius 24 * 2 / 2 = 24)
export const AA_SPLASH_CENTER_RATIO = 0.33;
export const AA_SPLASH_EDGE_RATIO = 0.05;

export const BUGGY_SPECIAL_DURATION = 8;
export const BUGGY_SPECIAL_COOLDOWN = 20;
export const BUGGY_SPECIAL_SPEED_MULT = 1.7; // +70%
export const BUGGY_SPECIAL_RANGE_MULT = 1.2; // +20%

export const TANK_SPECIAL_DURATION = 9;
export const TANK_SPECIAL_COOLDOWN = 30;
export const TANK_SPECIAL_ARMOR_RATIO = 0.12; // +12% armor
export const TANK_ARMOR_PER_DEF_LVL = 0.02; // slight extra boost per DEF upgrade

export const TRANSPORT_CARGO_CAPACITY = 8;
export const TRANSPORT_LOAD_RANGE = 68;
export const TRANSPORT_AFTERBURNER_DURATION = 5;
export const TRANSPORT_AFTERBURNER_COOLDOWN = 30;
export const TRANSPORT_AFTERBURNER_SPEED_MULT = 1.25; // +25%

export const SIZE_TAG_CARGO_COST: Record<UnitSizeTag, number> = {
  small: 1,
  medium: 2,
  large: 4,
  massive: 8,
};

export const UPGRADE_MAX_LEVEL = 3;
export const UPGRADE_LEVEL_SPECS: ReadonlyArray<{ level: number; ore: number; gas: number; duration: number }> = [
  { level: 1, ore: 280, gas: 40, duration: 120 }, // 2 min
  { level: 2, ore: 420, gas: 60, duration: 180 }, // 3 min
  { level: 3, ore: 560, gas: 80, duration: 240 }, // 4 min
];

export const UNIT_ATK_BONUS_PER_LVL: Record<UnitKind, number> = {
  worker: 0,
  buggy: 2,
  tank: 5,
  siege: 9,
  truck: 0,
  drone: 0,
  transport: 0,
};

export const UNIT_DEF_BONUS_PER_LVL: Record<UnitKind, number> = {
  worker: 1,
  buggy: 1,
  tank: 3,
  siege: 2,
  truck: 2,
  drone: 1,
  transport: 3,
};

export const UNIT_SPECS: Record<UnitKind, UnitSpec> = {
  worker: {
    kind: 'worker',
    label: 'Worker',
    shortLabel: 'WRK',
    maxHp: 65,
    speed: 108,
    radius: 13,
    costOre: 50,
    costGas: 0,
    supply: 1,
    buildTime: 7.5, // +25% from 6
    range: 34,
    sight: 220,
    damage: 4,
    cooldown: 1.2,
    projectileSpeed: 0,
    splashRadius: 0,
    role: 'Mine · Build · Repair',
    producedBy: 'command',
    hotkey: 'Q',
    sizeTag: 'small',
    cargoSize: SIZE_TAG_CARGO_COST.small,
  },
  buggy: {
    kind: 'buggy',
    label: 'Recon Buggy',
    shortLabel: 'BGY',
    maxHp: 90,
    speed: 162,
    radius: 14,
    costOre: 55,
    costGas: 0,
    supply: 1,
    buildTime: 6.875, // +25% from 5.5
    range: 175,
    sight: 300,
    damage: 9,
    cooldown: 0.55,
    projectileSpeed: 540,
    splashRadius: 0,
    role: 'Fast Raider · Anti-Air',
    producedBy: 'factory',
    hotkey: 'Q',
    sizeTag: 'medium',
    cargoSize: SIZE_TAG_CARGO_COST.medium,
    canTargetAir: true,
  },
  tank: {
    kind: 'tank',
    label: 'Assault Tank',
    shortLabel: 'TNK',
    maxHp: 195,
    speed: 98,
    radius: 19,
    costOre: 85,
    costGas: 0,
    supply: 2,
    buildTime: 10.625, // +25% from 8.5
    range: 215,
    sight: 290,
    damage: 24,
    cooldown: 1.25,
    projectileSpeed: 460,
    splashRadius: 0,
    role: 'Heavy Armor',
    producedBy: 'factory',
    hotkey: 'W',
    sizeTag: 'large',
    cargoSize: SIZE_TAG_CARGO_COST.large,
  },
  siege: {
    kind: 'siege',
    label: 'Siege Walker',
    shortLabel: 'SGE',
    maxHp: 155,
    speed: 68,
    radius: 21,
    costOre: 140,
    costGas: 75,
    supply: 3,
    buildTime: 14.375, // +25% from 11.5
    range: 340,
    sight: 310,
    damage: 42,
    cooldown: 2.35,
    projectileSpeed: 310,
    splashRadius: 46,
    role: 'Artillery Splash',
    producedBy: 'factory',
    hotkey: 'E',
    sizeTag: 'large',
    cargoSize: SIZE_TAG_CARGO_COST.large,
  },
  truck: {
    kind: 'truck',
    label: 'Transport Truck',
    shortLabel: 'TRK',
    maxHp: 220,
    speed: 243, // 2.25x faster than workers (108 * 2.25)
    radius: 20,
    costOre: 120,
    costGas: 35,
    supply: 2,
    buildTime: 11.25, // +25% from 9
    range: 0,
    sight: 280,
    damage: 0,
    cooldown: 0,
    projectileSpeed: 0,
    splashRadius: 0,
    role: 'Mobile Drop-Off · 10 Loads',
    producedBy: 'command',
    hotkey: 'T',
    sizeTag: 'large',
    cargoSize: SIZE_TAG_CARGO_COST.large,
  },
  drone: {
    kind: 'drone',
    label: 'Recon Drone',
    shortLabel: 'DRN',
    maxHp: 55,
    speed: 225,
    radius: 15,
    costOre: 60,
    costGas: 95,
    supply: 1,
    buildTime: 8.75, // +25% from 7
    range: 0,
    sight: 500,
    damage: 0,
    cooldown: 0,
    projectileSpeed: 0,
    splashRadius: 0,
    role: 'Fast Air Recon · High Sight',
    producedBy: 'heliport',
    hotkey: 'D',
    sizeTag: 'small',
    cargoSize: 0,
    isFlying: true,
  },
  transport: {
    kind: 'transport',
    label: 'Air Transport',
    shortLabel: 'XPT',
    maxHp: 260,
    speed: 175,
    radius: 44, // At least 2x siege radius (21 * 2 = 42)
    costOre: 160,
    costGas: 110,
    supply: 2,
    buildTime: 15, // +25% from 12
    range: 0,
    sight: 340,
    damage: 0,
    cooldown: 0,
    projectileSpeed: 0,
    splashRadius: 0,
    role: 'Air Carrier · 8 Cargo Slots',
    producedBy: 'heliport',
    hotkey: 'T',
    sizeTag: 'massive',
    cargoSize: 0,
    cargoCapacity: TRANSPORT_CARGO_CAPACITY,
    isFlying: true,
  },
};

export const BUILDING_SPECS: Record<BuildingKind, BuildingSpec> = {
  command: {
    kind: 'command',
    label: 'Central Command',
    shortLabel: 'CMD',
    maxHp: 1350,
    radius: 104, // +100% linear size over previous 52px Command Center
    costOre: 280,
    costGas: 80,
    buildTime: 20, // +25% from 16
    supplyBonus: 12,
    range: 0,
    damage: 0,
    cooldown: 0,
    projectileSpeed: 0,
    role: 'Drop-off · Workers & Truck',
    trainable: ['worker', 'truck'],
    hotkey: 'C',
  },
  factory: {
    kind: 'factory',
    label: 'Vehicle Factory',
    shortLabel: 'FAC',
    maxHp: 680,
    radius: 44,
    costOre: 150,
    costGas: 40,
    buildTime: 19.90625, // exactly 175% of Supply Depot's new 11.375s build time
    supplyBonus: 0,
    range: 0,
    damage: 0,
    cooldown: 0,
    projectileSpeed: 0,
    role: 'Armor Production',
    trainable: ['buggy', 'tank', 'siege'],
    hotkey: 'F',
  },
  depot: {
    kind: 'depot',
    label: 'Supply Depot',
    shortLabel: 'DEP',
    maxHp: 360,
    radius: 28,
    costOre: 75,
    costGas: 0,
    buildTime: 11.375, // +75% from 6.5
    supplyBonus: 10,
    range: 0,
    damage: 0,
    cooldown: 0,
    projectileSpeed: 0,
    role: '+10 Supply Cap',
    trainable: [],
    hotkey: 'D',
  },
  turret: {
    kind: 'turret',
    label: 'Defense Turret',
    shortLabel: 'TUR',
    maxHp: 420,
    radius: 24,
    costOre: 100,
    costGas: 20,
    buildTime: 9.375, // +25% from 7.5
    supplyBonus: 0,
    range: 270,
    damage: 20,
    cooldown: 0.9,
    projectileSpeed: 560,
    role: 'Auto Defense (Land & Air)',
    trainable: [],
    hotkey: 'T',
  },
  aa: {
    kind: 'aa',
    label: 'AA Battery',
    shortLabel: 'AA',
    maxHp: 380,
    radius: 26,
    costOre: 120,
    costGas: 50,
    buildTime: 10.625, // +25% from 8.5
    supplyBonus: 0,
    range: 340,
    damage: 42,
    cooldown: AA_RELOAD_TIME,
    projectileSpeed: 760,
    role: '3× AA Missile Salvo (4s CD)',
    trainable: [],
    hotkey: 'A',
  },
  research: {
    kind: 'research',
    label: 'R&D Center',
    shortLabel: 'RND',
    maxHp: 560,
    radius: 40,
    costOre: 160,
    costGas: 80,
    buildTime: 13.75, // +25% from 11
    supplyBonus: 0,
    range: 0,
    damage: 0,
    cooldown: 0,
    projectileSpeed: 0,
    role: 'ATK & DEF Tech Upgrades',
    trainable: [],
    hotkey: 'R',
  },
  sat: {
    kind: 'sat',
    label: 'Satellite Facility',
    shortLabel: 'SAT',
    maxHp: 480,
    radius: 38,
    costOre: 180,
    costGas: 90,
    buildTime: 12.5, // +25% from 10
    supplyBonus: 0,
    range: 0,
    damage: 0,
    cooldown: 0,
    projectileSpeed: 0,
    role: 'Orbital Scan (10s / 45s CD)',
    trainable: [],
    hotkey: 'S',
  },
  heliport: {
    kind: 'heliport',
    label: 'Heliport',
    shortLabel: 'HEL',
    maxHp: 640,
    radius: 44,
    costOre: 220,
    costGas: 140,
    buildTime: 17.5, // +25% from 14
    supplyBonus: 0,
    range: 0,
    damage: 0,
    cooldown: 0,
    projectileSpeed: 0,
    role: 'Drones & Air Transports',
    trainable: ['drone', 'transport'],
    hotkey: 'H',
  },
  advResearch: {
    kind: 'advResearch',
    label: 'Adv. Research',
    shortLabel: 'ADV',
    maxHp: 560,
    radius: 44,
    costOre: 260,
    costGas: 160,
    buildTime: 22.5, // +25% from 18
    supplyBonus: 0,
    range: 0,
    damage: 0,
    cooldown: 0,
    projectileSpeed: 0,
    role: 'Researches unit special abilities',
    trainable: [],
    hotkey: 'V',
  },
};

export interface Unit {
  id: number;
  faction: FactionId;
  kind: UnitKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  turretAngle: number;
  hp: number;
  maxHp: number;
  order: OrderKind;
  targetX: number;
  targetY: number;
  targetId: number | null;
  patrolA: Vec2 | null;
  patrolB: Vec2 | null;
  patrolForward: boolean;
  carryKind: ResourceKind | null;
  carryAmount: number;
  mineProgress: number;
  cooldownTimer: number;
  hitFlash: number;
  recoil: number;
  moveDist: number;
  lastResourceId: number | null;
  /** Resource node ID to resume mining after completing a build or repair task */
  resumeGatherResourceId: number | null;
  isMining: boolean;
  isWorking: boolean;
  specialTimer: number;
  specialCooldown: number;
  siegeMode: SiegeMode;
  siegeTransformTimer: number;
  truckMode: TruckMode;
  truckTargetMode: 'transit' | 'collection' | null;
  truckTransformTimer: number;
  truckOre: number;
  truckGas: number;
  truckLoads: number;
  truckDeployX: number | null;
  truckDeployY: number | null;
  truckAutoCycle: boolean;
  stuckTimer: number;
  floatTimer: number;
  lastCheckX: number;
  lastCheckY: number;
  followTargetId: number | null;
  followLastX: number;
  followLastY: number;
  repairThenFollowId: number | null;
  autoRepairing?: boolean;
  respondPos: Vec2 | null;
  respondTimer: number;
  queuedOrder: QueuedWorkerOrder | null;
  cargoUnits?: Unit[];
  loadTargetId?: number | null;
  waypoints?: Vec2[];
  pathGoalKey?: string;
  pathRecalcTimer?: number;
  pathObstacleVersion?: number;
  pathBestGoalDist?: number;
  kills?: number;
}

export function getTransportCargoUsed(u: Pick<Unit, 'cargoUnits'>): number {
  if (!u.cargoUnits || u.cargoUnits.length === 0) return 0;
  let sum = 0;
  for (const p of u.cargoUnits) {
    sum += UNIT_SPECS[p.kind].cargoSize;
  }
  return sum;
}

export const ALL_UNIT_KINDS: ReadonlyArray<UnitKind> = [
  'worker',
  'buggy',
  'tank',
  'siege',
  'truck',
  'drone',
  'transport',
];

export const ALL_BUILDING_KINDS: ReadonlyArray<BuildingKind> = [
  'command',
  'factory',
  'depot',
  'turret',
  'aa',
  'research',
  'advResearch',
  'sat',
  'heliport',
];

export interface MatchStats {
  maxArmyValue: number;
  upgradesResearched: number;
  unitsProduced: Record<UnitKind, number>;
  unitsLost: Record<UnitKind, number>;
  unitsDestroyed: Record<UnitKind, number>;
  buildingsCreated: Record<BuildingKind, number>;
  buildingsLost: Record<BuildingKind, number>;
  buildingsDestroyed: Record<BuildingKind, number>;
}

export function createEmptyUnitCounts(): Record<UnitKind, number> {
  return {
    worker: 0,
    buggy: 0,
    tank: 0,
    siege: 0,
    truck: 0,
    drone: 0,
    transport: 0,
  };
}

export function createEmptyBuildingCounts(): Record<BuildingKind, number> {
  return {
    command: 0,
    factory: 0,
    depot: 0,
    turret: 0,
    aa: 0,
    research: 0,
    advResearch: 0,
    sat: 0,
    heliport: 0,
  };
}

export function createEmptyMatchStats(): MatchStats {
  return {
    maxArmyValue: 0,
    upgradesResearched: 0,
    unitsProduced: createEmptyUnitCounts(),
    unitsLost: createEmptyUnitCounts(),
    unitsDestroyed: createEmptyUnitCounts(),
    buildingsCreated: createEmptyBuildingCounts(),
    buildingsLost: createEmptyBuildingCounts(),
    buildingsDestroyed: createEmptyBuildingCounts(),
  };
}

export interface QueuedWorkerOrder {
  type: 'move' | 'attackMove' | 'patrol' | 'hold' | 'follow' | 'attackTarget' | 'gather' | 'repair' | 'build' | 'special';
  x?: number;
  y?: number;
  targetId?: number;
  resourceId?: number;
  buildingKind?: BuildingKind;
}

export interface ProductionItem {
  kind: UnitKind;
  progress: number;
  duration: number;
}

export interface Building {
  id: number;
  faction: FactionId;
  kind: BuildingKind;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  buildProgress: number; // 0..1
  complete: boolean;
  rallyX: number;
  rallyY: number;
  rallyTargetUnitId: number | null;
  queue: ProductionItem[];
  turretAngle: number;
  cooldownTimer: number;
  hitFlash: number;
  researchKind: AnyResearchKind | null;
  researchLevel: number;
  researchProgress: number;
  researchDuration: number;
  scanCooldown: number;
  kills?: number;
}

export interface SatScan {
  id: number;
  faction: FactionId;
  x: number;
  y: number;
  radius: number;
  timer: number;
  maxDuration: number;
}

export interface ResourceNode {
  id: number;
  kind: ResourceKind;
  x: number;
  y: number;
  amount: number;
  maxAmount: number;
  radius: number;
  seed: number;
}

export interface Obstacle {
  id: number;
  x: number;
  y: number;
  rx: number;
  ry: number;
  angle: number;
  seed: number;
}

export type OreDepletionStage = 'full' | 'mid' | 'low' | 'empty';

export function getOreDepletionStage(amount: number, maxAmount: number): OreDepletionStage {
  if (amount <= 0) return 'empty';
  const ratio = maxAmount > 0 ? amount / maxAmount : 0;
  if (ratio <= 0.36) return 'low';
  if (ratio <= 0.72) return 'mid';
  return 'full';
}

export interface Tree {
  id: number;
  x: number;
  y: number;
  radius: number;
  height: number; // relative height 0.7..1.45 driving shadow length & vertical presence
  rotation: number; // deterministic rotation for natural grove variety
  seed: number;
  variant: 0 | 1 | 2 | 3; // 0 = olive-oak, 1 = mountain pine, 2 = golden sage oak, 3 = river cypress
}

export interface RiverSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  halfWidth: number;
}

export interface Bridge {
  id: number;
  x: number; // center X
  y: number; // center Y
  width: number; // span across river (X extent)
  height: number; // deck crossing width (Y extent)
}

export interface Projectile {
  id: number;
  faction: FactionId;
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  targetId: number | null;
  speed: number;
  damage: number;
  splashRadius: number;
  splashCenterRatio?: number;
  splashEdgeRatio?: number;
  impactOffsetX?: number;
  impactOffsetY?: number;
  kind: 'bullet' | 'shell' | 'missile' | 'aaMissile' | 'siegeShell' | 'turret';
  age: number;
  maxAge: number;
  attackerId?: number;
  attackerIsBuilding?: boolean;
}

export interface PlayerState {
  faction: FactionId;
  name: string;
  ore: number;
  gas: number;
  oreCollected: number;
  gasCollected: number;
  unitsTrained: number;
  unitsLost: number;
  enemiesDestroyed: number;
  structuresLost: number;
  supplyUsed: number;
  supplyCap: number;
  autoRepairEnabled: boolean;
  attackLevel: number;
  defenseLevel: number;
  airAttackLevel: number;
  airDefenseLevel: number;
  unlockedSpecials: UnlockedSpecials;
  stats: MatchStats;
}

export interface FxEvent {
  type:
    | 'muzzle'
    | 'explosion'
    | 'tungstenBurst'
    | 'siegeFire'
    | 'satScan'
    | 'hit'
    | 'spark'
    | 'oreDrop'
    | 'gasDrop'
    | 'orderPing'
    | 'targetLock'
    | 'terrainX'
    | 'underAttack'
    | 'buildComplete'
    | 'unitReady'
    | 'select'
    | 'error';
  x: number;
  y: number;
  angle?: number;
  scale?: number;
  faction?: FactionId;
  color?: string;
  text?: string;
  sound?: string;
  targetId?: number;
  targetType?: 'unit' | 'building' | 'resource';
  entityType?: 'unit' | 'building';
  relation?: 'friendly' | 'enemy' | 'neutral';
  radius?: number;
}

export interface GameState {
  tick: number;
  time: number;
  nextId: number;
  mapId: string;
  width: number;
  height: number;
  obstacleVersion?: number;
  players: PlayerState[];
  units: Unit[];
  buildings: Building[];
  resources: ResourceNode[];
  obstacles: Obstacle[];
  elevations: Array<{
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    cornerRadius: number;
    elevation: 1;
  }>;
  ramps: Array<{
    id: string;
    x: number;
    y: number;
    width: number;
    length: number;
    angle: number;
  }>;
  cliffWalls: Array<{
    id: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    thickness: number;
    seed?: number;
  }>;
  trees: Tree[];
  rivers: RiverSegment[];
  bridges: Bridge[];
  projectiles: Projectile[];
  satScans: SatScan[];
  winner: FactionId | null;
  finished: boolean;
}

export type PlayerCommand =
  | { type: 'move'; unitIds: number[]; x: number; y: number }
  | { type: 'attackMove'; unitIds: number[]; x: number; y: number }
  | { type: 'attackTarget'; unitIds: number[]; targetId: number }
  | { type: 'patrol'; unitIds: number[]; x: number; y: number }
  | { type: 'follow'; unitIds: number[]; targetId: number }
  | { type: 'hold'; unitIds: number[] }
  | { type: 'gather'; unitIds: number[]; resourceId: number }
  | { type: 'repair'; unitIds: number[]; targetId: number }
  | { type: 'stop'; unitIds: number[] }
  | { type: 'special'; unitIds: number[]; kind?: UnitKind }
  | { type: 'build'; unitIds: number[]; kind: BuildingKind; x: number; y: number }
  | { type: 'train'; buildingId: number; buildingIds?: number[]; kind: UnitKind }
  | { type: 'cancelQueue'; buildingId: number; index: number }
  | { type: 'setRally'; buildingId: number; buildingIds?: number[]; x: number; y: number; targetUnitId?: number | null }
  | { type: 'upgrade'; buildingId: number; upgrade: AnyResearchKind }
  | { type: 'satScan'; buildingId: number; x: number; y: number }
  | { type: 'truckCollect'; unitIds: number[]; x: number; y: number }
  | { type: 'truckTransit'; unitIds: number[] }
  | { type: 'loadTransport'; unitIds: number[]; transportId: number }
  | { type: 'unloadTransport'; transportIds: number[]; x?: number; y?: number }
  | { type: 'toggleAutoRepair'; enabled: boolean };

export function getActiveResearchKinds(state: GameState, faction: FactionId): Set<AnyResearchKind> {
  const active = new Set<AnyResearchKind>();
  for (const b of state.buildings) {
    if (b.faction === faction && b.complete && b.researchKind !== null) {
      active.add(b.researchKind);
    }
  }
  return active;
}

export interface SpecialAbilitySpec {
  unitKind: UnitKind;
  id: string;
  label: string;
  hint: string;
  duration: number;
  cooldown: number;
}

export const SPECIAL_ABILITIES: Partial<Record<UnitKind, SpecialAbilitySpec>> = {
  buggy: {
    unitKind: 'buggy',
    id: 'boost',
    label: 'Turbo Boost',
    hint: '+70% speed & +20% range for 8s',
    duration: BUGGY_SPECIAL_DURATION,
    cooldown: BUGGY_SPECIAL_COOLDOWN,
  },
  tank: {
    unitKind: 'tank',
    id: 'overdrive',
    label: 'Reactive Armor',
    hint: '+12% defense armor for 9s',
    duration: TANK_SPECIAL_DURATION,
    cooldown: TANK_SPECIAL_COOLDOWN,
  },
  siege: {
    unitKind: 'siege',
    id: 'barrage',
    label: 'Siege Mode',
    hint: '+40% range, +10% sight, +225% dmg & splash (2.25s)',
    duration: 0,
    cooldown: 0,
  },
  transport: {
    unitKind: 'transport',
    id: 'afterburners',
    label: 'Afterburners',
    hint: '+25% speed for 5s (30s CD)',
    duration: TRANSPORT_AFTERBURNER_DURATION,
    cooldown: TRANSPORT_AFTERBURNER_COOLDOWN,
  },
};

export type RadialActionId =
  | 'move'
  | 'attackMove'
  | 'attackTarget'
  | 'patrol'
  | 'follow'
  | 'hold'
  | 'unsiege'
  | 'stop'
  | 'mine'
  | 'repair'
  | 'build'
  | 'special'
  | 'back'
  | 'buildCat_basic'
  | 'buildCat_defense'
  | 'buildCat_command'
  | 'buildCat_advanced'
  | 'build_depot'
  | 'build_factory'
  | 'build_turret'
  | 'build_aa'
  | 'build_command'
  | 'build_research'
  | 'build_advResearch'
  | 'build_sat'
  | 'build_heliport'
  | 'special_buggy'
  | 'special_tank'
  | 'special_siege'
  | 'special_transport'
  | 'loadTransport'
  | 'unloadTransport'
  | 'truckCollect'
  | 'truckTransit'
  | 'train_worker'
  | 'train_truck'
  | 'train_buggy'
  | 'train_tank'
  | 'train_siege'
  | 'train_drone'
  | 'train_transport'
  | 'upgrade_attack'
  | 'upgrade_defense'
  | 'upgrade_airAttack'
  | 'upgrade_airDefense'
  | 'specialRes_buggyBoost'
  | 'specialRes_tankArmor'
  | 'specialRes_siegeMode'
  | 'specialRes_transportAfterburners'
  | 'satScan'
  | 'rally';

export interface RadialItem {
  id: RadialActionId;
  label: string;
  hint: string;
  icon:
    | 'move'
    | 'attack'
    | 'patrol'
    | 'follow'
    | 'hold'
    | 'stop'
    | 'mine'
    | 'repair'
    | 'build'
    | 'special'
    | 'back'
    | 'depot'
    | 'factory'
    | 'turret'
    | 'aa'
    | 'command'
    | 'research'
    | 'advResearch'
    | 'sat'
    | 'heliport'
    | 'worker'
    | 'truck'
    | 'buggy'
    | 'tank'
    | 'siege'
    | 'drone'
    | 'transport'
    | 'collect'
    | 'transit'
    | 'upgradeAtk'
    | 'upgradeDef'
    | 'upgradeAirAtk'
    | 'upgradeAirDef'
    | 'satScan'
    | 'rally';
  accent: string;
  costLabel?: string;
  disabled?: boolean;
}

export function getBuildingRadialItems(
  kind: BuildingKind,
  ore: number,
  gas: number,
  supplyUsed: number,
  supplyCap: number,
  hasFactory: boolean,
  attackLevel = 0,
  defenseLevel = 0,
  researchBusy = false,
  scanCooldown = 0,
  unlockedSpecials?: UnlockedSpecials,
  hasAdvResearch = false,
  airAttackLevel = 0,
  airDefenseLevel = 0,
  activeResearchKinds?: ReadonlySet<AnyResearchKind>
): RadialItem[] {
  if (kind === 'advResearch') {
    const items: RadialItem[] = [];
    for (const rk of SPECIAL_RESEARCH_ORDER) {
      const sp = SPECIAL_RESEARCH_SPECS[rk];
      const unlocked = Boolean(unlockedSpecials?.[rk]);
      const inProgressElsewhere = Boolean(activeResearchKinds?.has(rk));
      const lowRes = ore < sp.ore || gas < sp.gas;
      items.push({
        id: `specialRes_${rk}` as RadialActionId,
        label: unlocked ? `${sp.shortLabel} DONE` : inProgressElsewhere ? `${sp.shortLabel} ...` : sp.label,
        hint: unlocked
          ? `${sp.label} already researched`
          : inProgressElsewhere
            ? `${sp.label} is already being researched elsewhere`
            : `${sp.hint} (${sp.duration}s)`,
        icon:
          sp.unitKind === 'buggy'
            ? 'buggy'
            : sp.unitKind === 'tank'
              ? 'tank'
              : sp.unitKind === 'transport'
                ? 'transport'
                : 'siege',
        accent: sp.accent,
        costLabel: unlocked ? 'DONE' : inProgressElsewhere ? 'ACTIVE' : `${sp.ore}O/${sp.gas}G`,
        disabled: unlocked || inProgressElsewhere || researchBusy || lowRes,
      });
    }
    return items;
  }
  if (kind === 'research') {
    const items: RadialItem[] = [];
    const defs: Array<{
      kind: UpgradeKind;
      lvl: number;
      label: string;
      hint: string;
      icon: RadialItem['icon'];
      accent: string;
    }> = [
      {
        kind: 'attack',
        lvl: attackLevel,
        label: 'Attack',
        hint: 'Ground unit damage & siege splash',
        icon: 'upgradeAtk',
        accent: '#f97316',
      },
      {
        kind: 'defense',
        lvl: defenseLevel,
        label: 'Defense',
        hint: 'Armor for all ground units & workers',
        icon: 'upgradeDef',
        accent: '#38bdf8',
      },
      {
        kind: 'airAttack',
        lvl: airAttackLevel,
        label: 'Air ATK',
        hint: 'Air unit weapon damage bonus',
        icon: 'upgradeAirAtk',
        accent: '#fb923c',
      },
      {
        kind: 'airDefense',
        lvl: airDefenseLevel,
        label: 'Air Armor',
        hint: 'Armor for Recon Drones & Air Transports',
        icon: 'upgradeAirDef',
        accent: '#22d3ee',
      },
    ];
    for (const d of defs) {
      const next = UPGRADE_LEVEL_SPECS[d.lvl];
      const inProgressElsewhere = Boolean(activeResearchKinds?.has(d.kind));
      items.push({
        id: `upgrade_${d.kind}` as RadialActionId,
        label: next ? (inProgressElsewhere ? `${d.label} ...` : `${d.label} +${next.level}`) : `${d.label} MAX`,
        hint: !next
          ? `All ${d.label.toLowerCase()} upgrades complete`
          : inProgressElsewhere
            ? `${d.label} upgrade already researching at another facility`
            : `${d.hint} (${Math.round(next.duration / 60)}m)`,
        icon: d.icon,
        accent: d.accent,
        costLabel: !next ? 'MAX' : inProgressElsewhere ? 'ACTIVE' : `${next.ore}O/${next.gas}G`,
        disabled: !next || inProgressElsewhere || researchBusy || ore < next.ore || gas < next.gas,
      });
    }
    return items;
  }
  if (kind === 'sat') {
    const onCd = scanCooldown > 0.1;
    return [
      {
        id: 'satScan',
        label: onCd ? `Scan (${Math.ceil(scanCooldown)}s)` : 'Orbital Scan',
        hint: onCd
          ? `Satellite recharging (${Math.ceil(scanCooldown)}s left)`
          : 'Tap map to reveal area for 10s',
        icon: 'satScan',
        accent: '#22d3ee',
        disabled: onCd,
      },
    ];
  }
  const trainable = BUILDING_SPECS[kind].trainable;
  const items: RadialItem[] = trainable.map((uk) => {
    const spec = UNIT_SPECS[uk];
    const needsFactory = uk === 'truck' && !hasFactory;
    const needsAdvResearch = uk === 'transport' && !hasAdvResearch;
    const lowRes = ore < spec.costOre || gas < spec.costGas;
    const lowSupply = supplyUsed + spec.supply > supplyCap;
    const costLabel = spec.costGas > 0 ? `${spec.costOre}O/${spec.costGas}G` : `${spec.costOre}O`;
    return {
      id: `train_${uk}` as RadialActionId,
      label: spec.label,
      hint: needsFactory
        ? 'Requires 1 completed Vehicle Factory'
        : needsAdvResearch
          ? 'Requires 1 completed Adv. Research Center'
          : lowSupply
            ? 'Build a Supply Depot for space'
            : lowRes
              ? 'Insufficient resources'
              : spec.role,
      icon: uk,
      accent:
        uk === 'truck'
          ? '#2dd4bf'
          : uk === 'transport'
            ? '#fb923c'
            : uk === 'worker'
              ? '#facc15'
              : uk === 'siege'
                ? '#f59e0b'
                : '#38bdf8',
      costLabel,
      disabled: needsFactory || needsAdvResearch || lowRes || lowSupply,
    };
  });
  if (trainable.length > 0) {
    items.push({
      id: 'rally',
      label: 'Set Rally Point',
      hint: 'Tap map to direct newly trained units',
      icon: 'rally',
      accent: '#38bdf8',
    });
  }
  return items;
}

export function getRootRadialItems(
  selectedKinds: UnitKind[],
  truckModes: TruckMode[] = [],
  allSieged = false,
  unlockedSpecials?: UnlockedSpecials
): RadialItem[] {
  // When all selected units are already in Siege Mode, surface ONLY Un-Siege and Attack Target!
  if (allSieged && selectedKinds.length > 0 && selectedKinds.every((k) => k === 'siege')) {
    return [
      {
        id: 'attackTarget',
        label: 'Attack Target',
        hint: 'Tap enemy within range & sight',
        icon: 'attack',
        accent: '#ef4444',
      },
      {
        id: 'unsiege',
        label: 'Un-Siege',
        hint: 'Pack up & restore mobility (2.25s)',
        icon: 'siege',
        accent: '#f59e0b',
      },
    ];
  }

  const hasWorker = selectedKinds.includes('worker');
  const hasTruck = selectedKinds.includes('truck');
  const hasArmedCombat = selectedKinds.some(
    (k) => k !== 'worker' && k !== 'truck' && UNIT_SPECS[k].damage > 0
  );
  const hasCombat = selectedKinds.some((k) => k !== 'worker' && k !== 'truck');
  const hasNonTruck = selectedKinds.some((k) => k !== 'truck');
  const hasSpecial = selectedKinds.some((k) => isUnitSpecialUnlocked(k, unlockedSpecials));

  const hasTransitTruck = hasTruck && (truckModes.length === 0 || truckModes.includes('transit'));
  const hasCollectionTruck = hasTruck && truckModes.includes('collection');

  const items: RadialItem[] = [];

  if (hasArmedCombat) {
    items.push({
      id: 'attackMove',
      label: 'Attack-Move',
      hint: hasWorker ? 'Fighters engage · Workers move' : 'Advance and engage enemies',
      icon: 'attack',
      accent: '#ef4444',
    });
  }
  // Move is available for non-trucks and for Transport Trucks ONLY in Transit mode
  if (hasNonTruck || hasTransitTruck) {
    items.push({
      id: 'move',
      label: 'Move',
      hint: hasTruck && !hasNonTruck ? 'Drive truck (Transit mode)' : 'Tap destination on map',
      icon: 'move',
      accent: '#38bdf8',
    });
  }
  if (hasCombat) {
    items.push({
      id: 'hold',
      label: 'Hold Position',
      hint: 'Never move; fire only in weapon range',
      icon: 'hold',
      accent: '#f97316',
    });
    items.push({
      id: 'patrol',
      label: 'Patrol',
      hint: 'Guard between two points',
      icon: 'patrol',
      accent: '#f59e0b',
    });
  }
  if (hasNonTruck || hasTransitTruck) {
    items.push({
      id: 'follow',
      label: 'Follow Unit',
      hint: hasWorker ? 'Escort ally · Workers repair first' : 'Escort selected friendly unit',
      icon: 'follow',
      accent: '#22d3ee',
    });
  }
  if (hasWorker) {
    items.push({
      id: 'mine',
      label: 'Mine',
      hint: 'Tap ore pile or gas vent',
      icon: 'mine',
      accent: '#facc15',
    });
    items.push({
      id: 'build',
      label: 'Build',
      hint: 'Open structure categories',
      icon: 'build',
      accent: '#60a5fa',
    });
    items.push({
      id: 'repair',
      label: 'Repair',
      hint: 'Fix damaged ally or base',
      icon: 'repair',
      accent: '#4ade80',
    });
  }
  if (hasTruck) {
    if (hasTransitTruck || !hasCollectionTruck) {
      items.push({
        id: 'truckCollect',
        label: 'Collection Mode',
        hint: 'Tap spot to deploy drop-off',
        icon: 'collect',
        accent: '#2dd4bf',
      });
    }
    if (hasCollectionTruck) {
      items.push({
        id: 'truckTransit',
        label: 'Transport Mode',
        hint: 'Fold rig & enable driving',
        icon: 'transit',
        accent: '#f59e0b',
      });
    }
  }
  if (hasSpecial) {
    items.push({
      id: 'special',
      label: 'Special',
      hint: 'Unit special abilities',
      icon: 'special',
      accent: '#c084fc',
    });
  }
  items.push({
    id: 'stop',
    label: 'Stop',
    hint: 'Halt current orders',
    icon: 'stop',
    accent: '#cbd5e1',
  });

  return items;
}

export function getBuildCategoryItems(): RadialItem[] {
  return [
    {
      id: 'buildCat_basic',
      label: 'Basic Base',
      hint: 'Depot & Vehicle Factory',
      icon: 'factory',
      accent: '#38bdf8',
    },
    {
      id: 'buildCat_defense',
      label: 'Defense & Tech',
      hint: 'Turret, AA, R&D Center & Sat Facility',
      icon: 'turret',
      accent: '#f59e0b',
    },
    {
      id: 'buildCat_advanced',
      label: 'Advanced',
      hint: 'Heliport & Adv. Research Center',
      icon: 'advResearch',
      accent: '#a855f7',
    },
    {
      id: 'buildCat_command',
      label: 'Command',
      hint: 'Expansion Hub',
      icon: 'command',
      accent: '#4ade80',
    },
    {
      id: 'back',
      label: 'Back',
      hint: 'Return to unit commands',
      icon: 'back',
      accent: '#94a3b8',
    },
  ];
}

export function getBuildItemsForCategory(
  cat: 'basic' | 'defense' | 'command' | 'advanced',
  hasFactory = true,
  hasResearch = true
): RadialItem[] {
  const list: RadialItem[] = [];
  if (cat === 'basic') {
    list.push({
      id: 'build_depot',
      label: 'Supply Depot',
      hint: '+10 Supply Cap',
      icon: 'depot',
      accent: '#38bdf8',
      costLabel: `${BUILDING_SPECS.depot.costOre}O`,
    });
    list.push({
      id: 'build_factory',
      label: 'Vehicle Factory',
      hint: 'Trains Buggies, Tanks & Siege',
      icon: 'factory',
      accent: '#60a5fa',
      costLabel: `${BUILDING_SPECS.factory.costOre}O/${BUILDING_SPECS.factory.costGas}G`,
    });
  } else if (cat === 'defense') {
    list.push({
      id: 'build_turret',
      label: 'Defense Turret',
      hint: 'Auto-fires at land & air',
      icon: 'turret',
      accent: '#f59e0b',
      costLabel: `${BUILDING_SPECS.turret.costOre}O/${BUILDING_SPECS.turret.costGas}G`,
    });
    list.push({
      id: 'build_aa',
      label: 'AA Battery',
      hint: '3× AA missiles vs air (4s CD)',
      icon: 'aa',
      accent: '#22c55e',
      costLabel: `${BUILDING_SPECS.aa.costOre}O/${BUILDING_SPECS.aa.costGas}G`,
    });
    list.push({
      id: 'build_research',
      label: 'R&D Center',
      hint: hasFactory ? 'ATK/DEF Tech Upgrades' : 'Requires Factory · ATK/DEF Tech',
      icon: 'research',
      accent: '#38bdf8',
      costLabel: `${BUILDING_SPECS.research.costOre}O/${BUILDING_SPECS.research.costGas}G`,
      disabled: !hasFactory,
    });
    list.push({
      id: 'build_sat',
      label: 'Sat Facility',
      hint: 'Orbital scan vision (10s)',
      icon: 'sat',
      accent: '#22d3ee',
      costLabel: `${BUILDING_SPECS.sat.costOre}O/${BUILDING_SPECS.sat.costGas}G`,
    });
  } else if (cat === 'advanced') {
    list.push({
      id: 'build_heliport',
      label: 'Heliport',
      hint: hasFactory && hasResearch ? 'Launches flying Recon Drones' : 'Requires Factory + R&D Center',
      icon: 'heliport',
      accent: '#38bdf8',
      costLabel: `${BUILDING_SPECS.heliport.costOre}O/${BUILDING_SPECS.heliport.costGas}G`,
      disabled: !(hasFactory && hasResearch),
    });
    list.push({
      id: 'build_advResearch',
      label: 'Adv. Research',
      hint:
        hasFactory && hasResearch
          ? 'Unlocks unit special abilities'
          : 'Requires Factory + R&D Center',
      icon: 'advResearch',
      accent: '#a855f7',
      costLabel: `${BUILDING_SPECS.advResearch.costOre}O/${BUILDING_SPECS.advResearch.costGas}G`,
      disabled: !(hasFactory && hasResearch),
    });
  } else {
    list.push({
      id: 'build_command',
      label: 'Central Command',
      hint: 'Drop-off & trains Workers',
      icon: 'command',
      accent: '#4ade80',
      costLabel: `${BUILDING_SPECS.command.costOre}O/${BUILDING_SPECS.command.costGas}G`,
    });
  }
  list.push({
    id: 'back',
    label: 'Back',
    hint: 'Return to build categories',
    icon: 'back',
    accent: '#94a3b8',
  });
  return list;
}

export function getSpecialRadialItems(
  selectedKinds: UnitKind[],
  unlockedSpecials?: UnlockedSpecials
): RadialItem[] {
  const seen = new Set<UnitKind>();
  const items: RadialItem[] = [];
  for (const k of selectedKinds) {
    if (seen.has(k)) continue;
    const sp = SPECIAL_ABILITIES[k];
    if (!sp || !isUnitSpecialUnlocked(k, unlockedSpecials)) continue;
    seen.add(k);
    items.push({
      id: `special_${k}` as RadialActionId,
      label: sp.label,
      hint: sp.hint,
      icon: k === 'buggy' ? 'buggy' : k === 'tank' ? 'tank' : k === 'transport' ? 'transport' : 'siege',
      accent: k === 'transport' ? '#fb923c' : '#c084fc',
    });
  }
  items.push({
    id: 'back',
    label: 'Back',
    hint: 'Return to unit commands',
    icon: 'back',
    accent: '#94a3b8',
  });
  return items;
}

export function getHealthTier(hp: number, maxHp: number): 'green' | 'yellow' | 'red' {
  const ratio = maxHp > 0 ? hp / maxHp : 0;
  if (ratio >= 0.66) return 'green';
  if (ratio >= 0.33) return 'yellow';
  return 'red';
}

export function getHealthColor(hp: number, maxHp: number): string {
  const tier = getHealthTier(hp, maxHp);
  if (tier === 'green') return '#22c55e';
  if (tier === 'yellow') return '#eab308';
  return '#ef4444';
}

/**
 * Returns a smooth green-to-red HSL color for the current used supply ratio.
 * Bright green when well under supply cap, transitioning smoothly through lime,
 * yellow, and orange to vivid red when at or above the supply limit.
 */
export function getSupplyUsedColor(used: number, cap: number): string {
  if (cap <= 0 || used >= cap) return 'hsl(0, 92%, 60%)';
  const ratio = Math.max(0, Math.min(1, used / cap));
  const t = Math.max(0, Math.min(1, (ratio - 0.25) / 0.75));
  const hue = Math.round((1 - t) * 135);
  return `hsl(${hue}, 88%, 59%)`;
}

/**
 * Picks the most advanced / highest-resource-cost unit from a selection so the
 * bottom command console portrait highlights the flagship unit in mixed groups.
 * Ranks by (costOre + costGas * 1.5), then supply, buildTime, and maxHp.
 */
export function pickFeaturedUnit<T extends { kind: UnitKind }>(units: ReadonlyArray<T>): T | null {
  if (units.length === 0) return null;
  let best = units[0];
  let bestSpec = UNIT_SPECS[best.kind];
  let bestCost = bestSpec.costOre + bestSpec.costGas * 1.5;

  for (let i = 1; i < units.length; i++) {
    const u = units[i];
    const spec = UNIT_SPECS[u.kind];
    const cost = spec.costOre + spec.costGas * 1.5;
    if (
      cost > bestCost ||
      (cost === bestCost &&
        (spec.supply > bestSpec.supply ||
          (spec.supply === bestSpec.supply &&
            (spec.buildTime > bestSpec.buildTime ||
              (spec.buildTime === bestSpec.buildTime && spec.maxHp > bestSpec.maxHp)))))
    ) {
      best = u;
      bestSpec = spec;
      bestCost = cost;
    }
  }
  return best;
}

/** Persistent selection indicator palette matching faction relation */
export const SELECTION_COLORS = {
  friendly: '#86efac', // light green
  enemy: '#fca5a5', // light red
  neutral: '#fde047', // light yellow
} as const;

/** Digital "X" terrain command verification duration in seconds */
export const TERRAIN_X_TOTAL_SEC = 0.95;

/** Minimap red-rectangle under-attack flash timing constants (3 cycles: 400ms flash + 100ms break = 1400ms total) */
export const MINIMAP_ALERT_PEAK_ALPHA = 0.4;
export const MINIMAP_ALERT_CYCLE_MS = 400;
export const MINIMAP_ALERT_BREAK_MS = 100;
export const MINIMAP_ALERT_CYCLES = 3;
export const MINIMAP_ALERT_TOTAL_MS =
  MINIMAP_ALERT_CYCLES * MINIMAP_ALERT_CYCLE_MS +
  (MINIMAP_ALERT_CYCLES - 1) * MINIMAP_ALERT_BREAK_MS;

/**
 * Pure opacity curve for the minimap under-attack red rectangle.
 * Peak opacity 0.40, fades 0 -> 0.40 -> 0 over 400ms, 100ms break between cycles, 3 cycles total (1400ms).
 */
export function getMinimapAlertAlpha(elapsedMs: number): number {
  if (elapsedMs < 0 || elapsedMs >= MINIMAP_ALERT_TOTAL_MS) return 0;
  const stride = MINIMAP_ALERT_CYCLE_MS + MINIMAP_ALERT_BREAK_MS;
  const cycleIndex = Math.floor(elapsedMs / stride);
  if (cycleIndex >= MINIMAP_ALERT_CYCLES) return 0;
  const inCycle = elapsedMs - cycleIndex * stride;
  if (inCycle >= MINIMAP_ALERT_CYCLE_MS) return 0;
  const half = MINIMAP_ALERT_CYCLE_MS / 2;
  if (inCycle <= half) {
    return (inCycle / half) * MINIMAP_ALERT_PEAK_ALPHA;
  }
  return ((MINIMAP_ALERT_CYCLE_MS - inCycle) / half) * MINIMAP_ALERT_PEAK_ALPHA;
}

export interface UnderAttackToastRecord {
  x: number;
  y: number;
  atMs: number;
}

export interface ViewportWorldRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Determines whether to display the short-lived text alert ("Units under attack" / "Base under attack").
 * Always returns false when the attack coordinates are currently visible inside the player's viewport.
 */
export function shouldShowUnderAttackAlert(
  nowMs: number,
  x: number,
  y: number,
  viewportRect: ViewportWorldRect,
  lastAlerts: ReadonlyArray<UnderAttackToastRecord>,
  perLocationCooldownMs = 12000,
  globalCooldownMs = 4500,
  locationRadius = 480
): boolean {
  // Suppress text toast if player is already looking at the attack
  if (
    x >= viewportRect.left &&
    x <= viewportRect.right &&
    y >= viewportRect.top &&
    y <= viewportRect.bottom
  ) {
    return false;
  }
  const r2 = locationRadius * locationRadius;
  for (const rec of lastAlerts) {
    const dt = nowMs - rec.atMs;
    if (dt < globalCooldownMs) return false;
    const dx = x - rec.x;
    const dy = y - rec.y;
    if (dt < perLocationCooldownMs && dx * dx + dy * dy <= r2) {
      return false;
    }
  }
  return true;
}

/**
 * Smooth red -> yellow -> green gradient color for HP / resource gauges.
 * 0% = vivid red (#ef4444), 50% = amber/yellow (#facc15), 100% = emerald green (#22c55e).
 */
export function getHealthGradientColor(hp: number, maxHp: number): string {
  const ratio = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;
  // HSL hue smoothly interpolates from 0 (red) -> 48 (yellow) -> 136 (green)
  const hue =
    ratio <= 0.5
      ? Math.round((ratio / 0.5) * 48)
      : Math.round(48 + ((ratio - 0.5) / 0.5) * (136 - 48));
  return `hsl(${hue}, 88%, 50%)`;
}

export type WeaponIconType = 'kinetic' | 'shell' | 'missile' | 'aa' | 'siege' | 'turret' | 'none';

export interface WeaponMeta {
  iconType: WeaponIconType;
  label: string;
  minDmg: number;
  maxDmg: number;
  splashRadius: number;
  isUpgradable: boolean;
}

/** Returns tactical weapon metadata and displayed damage range for a unit's stats card. */
export function getUnitWeaponMeta(
  kind: UnitKind,
  effectiveDamage: number,
  sieged = false,
  siegeSplashRadius = 0
): WeaponMeta {
  if (effectiveDamage <= 0) {
    return { iconType: 'none', label: 'None', minDmg: 0, maxDmg: 0, splashRadius: 0, isUpgradable: false };
  }
  const spec = UNIT_SPECS[kind];
  const minDmg = Math.max(1, Math.round(effectiveDamage * 0.88));
  const maxDmg = Math.max(minDmg, Math.round(effectiveDamage * 1.12));
  const iconType: WeaponIconType =
    kind === 'siege'
      ? sieged
        ? 'siege'
        : 'missile'
      : kind === 'tank'
        ? 'shell'
        : 'kinetic';
  const label =
    kind === 'siege'
      ? sieged
        ? 'Siege Shell'
        : 'Missiles'
      : kind === 'tank'
        ? 'Main Cannon'
        : kind === 'buggy'
          ? 'Autocannon'
          : kind === 'worker'
            ? 'Sidearm'
            : kind === 'transport'
              ? 'Hull MG'
              : 'Pulse Gun';
  return {
    iconType,
    label,
    minDmg,
    maxDmg,
    splashRadius: sieged ? siegeSplashRadius : spec.splashRadius,
    isUpgradable: UNIT_ATK_BONUS_PER_LVL[kind] > 0,
  };
}

export function isProductionBuildingKind(kind: BuildingKind): boolean {
  return kind === 'factory' || kind === 'command' || kind === 'heliport';
}

export function isResearchBuildingKind(kind: BuildingKind): boolean {
  return kind === 'research' || kind === 'advResearch';
}

export type LobbySlotMode = 'human' | 'open' | 'ai' | 'closed';

export interface LobbySlot {
  slot: FactionId;
  mode: LobbySlotMode;
  name: string;
  aiDifficulty: Difficulty;
  clientId: string | null;
  connected: boolean;
  ready: boolean;
  voiceEnabled: boolean;
  isHost: boolean;
}

export type LobbyChatKind = 'chat' | 'join' | 'leave' | 'system';

export interface LobbyChatEntry {
  id: string;
  kind: LobbyChatKind;
  sender?: string;
  senderSlot?: FactionId;
  text: string;
  timestamp: number;
}

export interface RoomSummary {
  code: string;
  hostName: string;
  mapId: string;
  mapName: string;
  playerCount: number;
  humanCount: number;
  activeCount: number;
  maxPlayers: number;
  status: 'waiting' | 'playing' | 'finished';
  createdAt: number;
}
