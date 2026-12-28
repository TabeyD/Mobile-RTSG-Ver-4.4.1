import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Factory,
  Flag,
  Flame,
  FlaskConical,
  Hammer,
  Hand,
  Home,
  Link2,
  Map as MapIcon,
  Menu,
  MousePointer2,
  Navigation,
  PackageCheck,
  PackageOpen,
  Pause,
  Pickaxe,
  Radar,
  Shield,
  Square,
  Swords,
  Truck,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  AnyResearchKind,
  BUILDING_SPECS,
  Building,
  BuildingKind,
  FactionId,
  GameState,
  MAX_QUEUE_SIZE,
  SPECIAL_RESEARCH_ORDER,
  SPECIAL_RESEARCH_SPECS,
  SiegeMode,
  TRANSPORT_CARGO_CAPACITY,
  TRUCK_MAX_LOADS,
  TruckMode,
  UNIT_SPECS,
  UPGRADE_LEVEL_SPECS,
  UnitKind,
  UnlockedSpecials,
  UpgradeKind,
  getActiveResearchKinds,
  getHealthColor,
  getHealthTier,
  getSupplyUsedColor,
  getTransportCargoUsed,
  isProductionBuildingKind,
  isResearchBuildingKind,
  isUnitSpecialUnlocked,
  pickFeaturedUnit,
} from '../game/types';
import { Camera } from '../game/renderer';
import type { FogGrid, FogMemory, FogMemoryEntry } from '../game/fog';
import {
  BuildingSilhouette,
  GasIcon,
  IdleWorkerIcon,
  OreIcon,
  SupplyIcon,
  UnitPortraitFrame,
  UnitSilhouette,
} from './UnitIcons';
import { Minimap, type MinimapAlert, type MinimapMarker } from './Minimap';
import { TacticalStatsCard, type TacticalEntityStats } from './TacticalStatsCard';

export type OrderMode =
  | 'smart'
  | 'boxSelect'
  | 'attackMove'
  | 'attackTarget'
  | 'move'
  | 'patrol'
  | 'follow'
  | 'hold'
  | 'repair'
  | 'mine'
  | 'collect'
  | 'rally'
  | 'satScan';

type CmdMenuLevel = 'root' | 'build' | 'buildAdv' | 'special';

export interface HudSnapshot {
  ore: number;
  gas: number;
  supplyUsed: number;
  supplyCap: number;
  time: number;
  attackLevel: number;
  defenseLevel: number;
  airAttackLevel: number;
  airDefenseLevel: number;
  idleWorkerCount: number;
  factoryCount: number;
  productionBuildingCount?: number;
  researchBuildingCount?: number;
  selectedUnits: Array<{
    id: number;
    kind: UnitKind;
    hp: number;
    maxHp: number;
    order: string;
    carryKind: 'ore' | 'gas' | null;
    truckMode: TruckMode;
    truckLoads: number;
    truckOre: number;
    truckGas: number;
    siegeMode: SiegeMode;
    cargoUsed: number;
    cargoCount: number;
    specialTimer: number;
    specialCooldown: number;
    kills?: number;
  }>;
  selectedBuilding: {
    id: number;
    kind: BuildingKind;
    hp: number;
    maxHp: number;
    complete: boolean;
    buildProgress: number;
    queue: Array<{ kind: UnitKind; progress: number; duration: number }>;
    researchKind: AnyResearchKind | null;
    researchLevel: number;
    researchProgress: number;
    researchDuration: number;
    scanCooldown: number;
    kills?: number;
  } | null;
  selectedBuildingIds: number[];
  selectedBuildingCount: number;
  groupCounts: [number, number, number];
  activeBuildKind: BuildingKind | null;
  autoRepairEnabled: boolean;
  hasFactory: boolean;
  hasResearch: boolean;
  hasAdvResearch: boolean;
  activeResearchKinds: AnyResearchKind[];
  unlockedSpecials: UnlockedSpecials;
  inspectedTarget?: TacticalEntityStats | null;
}

interface GameHudProps {
  hud: HudSnapshot;
  faction: FactionId;
  stateRef: React.MutableRefObject<GameState>;
  cameraRef: React.MutableRefObject<Camera>;
  viewportRef: React.MutableRefObject<{ w: number; h: number }>;
  fogRef: React.MutableRefObject<FogGrid | null>;
  fogMemoryRef?: React.MutableRefObject<FogMemory | null>;
  alertsRef?: React.MutableRefObject<MinimapAlert[]>;
  terrainMarkersRef?: React.MutableRefObject<MinimapMarker[]>;
  underAttackToast?: { text: string; x: number; y: number } | null;
  orderMode: OrderMode;
  muted: boolean;
  showMinimap: boolean;
  isMultiplayer: boolean;
  roomCode: string | null;
  inspectedMemory: FogMemoryEntry | null;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onToggleMinimap: () => void;
  onToggleAutoRepair: () => void;
  onCenterBase: () => void;
  onSelectAllCombat: () => void;
  onSelectIdleWorker: () => void;
  onSelectAllFactories: () => void;
  onSelectAllProduction?: () => void;
  onSelectAllResearch?: () => void;
  onCycleBuildingCategory?: (category: 'production' | 'research', dir: -1 | 1) => void;
  onSelectSingleUnit: (id: number) => void;
  onFilterUnitKind: (kind: UnitKind) => void;
  onFilterUnitKindSiege?: (kind: UnitKind, sieged?: boolean) => void;
  onGroupClick: (groupIndex: 0 | 1 | 2, assign: boolean) => void;
  onSetOrderMode: (mode: OrderMode) => void;
  onStopSelected: () => void;
  onHoldSelected: () => void;
  onUnsiegeSelected: () => void;
  onSpecialSelected: () => void;
  onSpecialKindSelected: (kind: UnitKind) => void;
  onTruckDeploySelected: () => void;
  onTruckTransitSelected: () => void;
  onUnloadSelected?: () => void;
  onClearSelection: () => void;
  onStartBuild: (kind: BuildingKind) => void;
  onCancelBuild: () => void;
  onTrainUnit: (buildingId: number, kind: UnitKind) => void;
  onCancelQueue: (buildingId: number, index: number) => void;
  onStartUpgrade: (buildingId: number, upgrade: AnyResearchKind) => void;
  onLeftJoypad?: (dx: number, dy: number, active: boolean) => void;
  onRightJoypadPressStart: () => void;
  onRightJoypad: (dx: number, dy: number, active: boolean) => void;
  onRightJoypadRelease: (dx: number, dy: number) => void;
  onJumpCamera: (x: number, y: number) => void;
  onMinimapCommand?: (wx: number, wy: number, rightClick: boolean) => void;
  buildGridToggleNonce?: number;
  cmdMenuResetNonce?: number;
  onNotify?: string | null;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

const BASIC_BUILD_ORDER: BuildingKind[] = ['factory', 'depot', 'turret', 'aa', 'command', 'research', 'sat'];
const ADV_BUILD_ORDER: BuildingKind[] = ['heliport', 'advResearch'];

const SPECIAL_LABEL: Partial<Record<UnitKind, string>> = {
  tank: 'Armor',
  buggy: 'Turbo',
  siege: 'Siege',
  transport: 'Burner',
};

export function GameHud({
  hud,
  faction,
  stateRef,
  cameraRef,
  viewportRef,
  fogRef,
  fogMemoryRef,
  alertsRef,
  terrainMarkersRef,
  underAttackToast,
  orderMode,
  muted,
  showMinimap,
  isMultiplayer,
  roomCode,
  inspectedMemory,
  onTogglePause,
  onToggleMute,
  onToggleMinimap,
  onToggleAutoRepair,
  onCenterBase,
  onSelectAllCombat,
  onSelectIdleWorker,
  onSelectAllFactories,
  onSelectAllProduction,
  onSelectAllResearch,
  onCycleBuildingCategory,
  onSelectSingleUnit,
  onFilterUnitKind,
  onFilterUnitKindSiege,
  onGroupClick,
  onSetOrderMode,
  onStopSelected,
  onHoldSelected,
  onUnsiegeSelected,
  onSpecialSelected,
  onSpecialKindSelected,
  onTruckDeploySelected,
  onTruckTransitSelected,
  onUnloadSelected,
  onClearSelection,
  onStartBuild,
  onCancelBuild,
  onTrainUnit,
  onCancelQueue,
  onStartUpgrade,
  onRightJoypadPressStart,
  onRightJoypad,
  onRightJoypadRelease,
  onJumpCamera,
  onMinimapCommand,
  buildGridToggleNonce = 0,
  cmdMenuResetNonce = 0,
  onNotify,
}: GameHudProps) {
  const [cmdMenuLevel, setCmdMenuLevel] = useState<CmdMenuLevel>('root');

  const accent = faction === 0 ? '#3b9eff' : '#ef4444';
  const hasWorkers = hud.selectedUnits.some((u) => u.kind === 'worker');
  const hasCombat = hud.selectedUnits.some(
    (u) => u.kind !== 'worker' && u.kind !== 'truck' && UNIT_SPECS[u.kind].damage > 0
  );
  const hasPatrolUnit = hud.selectedUnits.some((u) => u.kind !== 'worker' && u.kind !== 'truck');
  const hasTrucks = hud.selectedUnits.some((u) => u.kind === 'truck');
  const hasTruckCollection = hud.selectedUnits.some((u) => u.kind === 'truck' && u.truckMode === 'collection');
  const hasTruckTransit = hud.selectedUnits.some((u) => u.kind === 'truck' && u.truckMode === 'transit');
  const hasLoadedTransport = hud.selectedUnits.some(
    (u) => u.kind === 'transport' && u.cargoCount > 0
  );
  const featuredUnit = useMemo(() => pickFeaturedUnit(hud.selectedUnits), [hud.selectedUnits]);

  const specialKindsPresent = useMemo(() => {
    const found: UnitKind[] = [];
    for (const k of ['tank', 'buggy', 'siege', 'transport'] as UnitKind[]) {
      if (
        isUnitSpecialUnlocked(k, hud.unlockedSpecials) &&
        hud.selectedUnits.some((u) => u.kind === k)
      ) {
        found.push(k);
      }
    }
    return found;
  }, [hud.selectedUnits, hud.unlockedSpecials]);

  const unitKindCounts = useMemo(() => {
    const counts = new Map<UnitKind, number>();
    for (const u of hud.selectedUnits) {
      counts.set(u.kind, (counts.get(u.kind) ?? 0) + 1);
    }
    return Array.from(counts.entries());
  }, [hud.selectedUnits]);

  // Siege-aware filter chips (separates sieged vs mobile Siege Walkers for one-tap mobile filtering)
  const unitFilterChips = useMemo(() => {
    const map = new Map<string, { key: string; kind: UnitKind; sieged?: boolean; count: number; label: string }>();
    for (const u of hud.selectedUnits) {
      if (u.kind === 'siege') {
        const isS = u.siegeMode === 'siege';
        const key = isS ? 'siege:1' : 'siege:0';
        const existing = map.get(key);
        if (existing) existing.count += 1;
        else map.set(key, { key, kind: 'siege', sieged: isS, count: 1, label: isS ? 'SGE*' : 'SGE' });
      } else {
        const key = u.kind;
        const existing = map.get(key);
        if (existing) existing.count += 1;
        else map.set(key, { key, kind: u.kind, count: 1, label: UNIT_SPECS[u.kind].shortLabel });
      }
    }
    return Array.from(map.values());
  }, [hud.selectedUnits]);

  const allSieged =
    hud.selectedUnits.length > 0 &&
    hud.selectedUnits.every((u) => u.kind === 'siege' && u.siegeMode === 'siege');
  const allHolding =
    hud.selectedUnits.length > 0 && hud.selectedUnits.every((u) => u.order === 'hold');
  const firstUnit = hud.selectedUnits[0] ?? null;
  const hasActiveOrder =
    Boolean(hud.activeBuildKind) || (orderMode !== 'smart' && orderMode !== 'boxSelect');
  const hasMinimapCmdMode =
    orderMode === 'attackMove' ||
    orderMode === 'move' ||
    orderMode === 'patrol' ||
    orderMode === 'rally' ||
    orderMode === 'satScan';

  // Reset submenu to root when unit composition changes or selection clears/switches to a building
  const selectionSignature = `${hud.selectedBuilding?.id ?? 'none'}|${unitKindCounts
    .map(([k]) => k)
    .sort()
    .join(',')}|${allSieged ? 'S' : 'M'}`;

  useEffect(() => {
    setCmdMenuLevel('root');
  }, [selectionSignature]);

  // Also exit submenu if player leaves build menu due to losing workers
  useEffect(() => {
    if ((cmdMenuLevel === 'build' || cmdMenuLevel === 'buildAdv') && !hasWorkers) {
      setCmdMenuLevel('root');
    }
    if (cmdMenuLevel === 'special' && specialKindsPresent.length === 0) setCmdMenuLevel('root');
  }, [cmdMenuLevel, hasWorkers, specialKindsPresent.length]);

  // Toggle Build grid via keyboard hotkey (B)
  useEffect(() => {
    if (buildGridToggleNonce > 0 && hasWorkers) {
      setCmdMenuLevel((prev) => (prev === 'build' || prev === 'buildAdv' ? 'root' : 'build'));
    }
  }, [buildGridToggleNonce, hasWorkers]);

  // Exit Build submenu when tapping outside the build panel before picking a building
  useEffect(() => {
    if (cmdMenuResetNonce > 0) {
      setCmdMenuLevel((prev) => (prev === 'build' || prev === 'buildAdv' ? 'root' : prev));
    }
  }, [cmdMenuResetNonce]);

  // Build unified live tactical stats object for the stats card left of the portrait bay
  const effectiveStats: TacticalEntityStats | null = useMemo(() => {
    if (featuredUnit) {
      const atkLvl = UNIT_SPECS[featuredUnit.kind].isFlying ? hud.airAttackLevel : hud.attackLevel;
      const defLvl = UNIT_SPECS[featuredUnit.kind].isFlying ? hud.airDefenseLevel : hud.defenseLevel;
      const baseDmg = UNIT_SPECS[featuredUnit.kind].damage;
      const isSieged = featuredUnit.kind === 'siege' && featuredUnit.siegeMode === 'siege';
      const liveUnit = stateRef.current.units.find((u) => u.id === featuredUnit.id);
      const effDmg = baseDmg > 0 ? (isSieged ? Math.round((baseDmg + atkLvl * (featuredUnit.kind === 'siege' ? 14 : 5)) * 2.15) : baseDmg + atkLvl * (featuredUnit.kind === 'siege' ? 14 : featuredUnit.kind === 'tank' ? 8 : featuredUnit.kind === 'buggy' ? 3 : 2)) : 0;
      return {
        entityType: 'unit',
        id: featuredUnit.id,
        faction,
        isEnemy: false,
        kind: featuredUnit.kind,
        hp: featuredUnit.hp,
        maxHp: featuredUnit.maxHp,
        effectiveDamage: effDmg,
        attackLevel: atkLvl,
        defenseLevel: defLvl,
        sieged: isSieged,
        kills: featuredUnit.kills ?? liveUnit?.kills ?? 0,
        unlockedSpecials: hud.unlockedSpecials,
        specialTimer: featuredUnit.specialTimer,
        specialCooldown: featuredUnit.specialCooldown,
      };
    }
    if (hud.selectedBuilding) {
      const b = hud.selectedBuilding;
      const liveB = stateRef.current.buildings.find((item) => item.id === b.id);
      return {
        entityType: 'building',
        id: b.id,
        faction,
        isEnemy: false,
        kind: b.kind,
        hp: b.hp,
        maxHp: b.maxHp,
        kills: b.kills ?? liveB?.kills ?? 0,
        complete: b.complete,
        buildProgress: b.buildProgress,
        researchKind: b.researchKind,
        researchProgress: b.researchProgress,
        researchDuration: b.researchDuration,
        scanCooldown: b.scanCooldown,
        queueCount: b.queue.length,
      };
    }
    if (hud.inspectedTarget) return hud.inspectedTarget;
    if (inspectedMemory) {
      if (inspectedMemory.entityType === 'resource') {
        return {
          entityType: 'resource',
          id: inspectedMemory.id,
          kind: inspectedMemory.kind as 'ore' | 'gas',
          amount: inspectedMemory.amount ?? 0,
          maxAmount: inspectedMemory.maxAmount ?? 1,
        };
      }
      return {
        entityType: 'building',
        id: inspectedMemory.id,
        faction: inspectedMemory.faction,
        isEnemy: inspectedMemory.faction !== undefined && inspectedMemory.faction !== faction,
        isFogSnapshot: true,
        kind: inspectedMemory.kind as BuildingKind,
        hp: inspectedMemory.hp ?? 0,
        maxHp: inspectedMemory.maxHp ?? 1,
        complete: true,
      };
    }
    return null;
  }, [featuredUnit, hud.selectedBuilding, hud.inspectedTarget, hud.attackLevel, hud.defenseLevel, hud.airAttackLevel, hud.airDefenseLevel, hud.unlockedSpecials, inspectedMemory, faction, stateRef]);

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-2 sm:p-3">
      {/* === TOP GROUP: Top Bar + Non-blocking Active Order / Notification Banner === */}
      <div className="flex flex-col gap-1.5 sm:gap-2">
        <div className="flex items-start justify-between gap-2">
          {/* Top Left Macro & Utility Cluster + Minimap */}
          <div className="flex flex-col items-start gap-1.5 sm:gap-2 shrink-0">
            <div className="flex items-center gap-0.5 sm:gap-1.5 pointer-events-auto">
              <button
                type="button"
                tabIndex={-1}
                aria-label="Open menu and pause"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onTogglePause();
                }}
                className="hud-bevel-panel hud-btn w-8 h-8 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center text-white"
              >
                <Menu className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="btn-select-army"
                aria-label="Select all combat units"
                title="Select Combat Army (F2)"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSelectAllCombat();
                }}
                className="hud-bevel-panel hud-btn w-8 h-8 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center text-sky-300"
              >
                <Swords className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="btn-idle-worker"
                aria-label={`Idle workers: ${hud.idleWorkerCount}. Click to select and center.`}
                title="Click to select & center an idle worker (Tab)"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSelectIdleWorker();
                }}
                className={`hud-bevel-panel hud-btn h-8 sm:h-11 px-1.5 sm:px-2.5 rounded-xl flex items-center gap-1 sm:gap-1.5 ${
                  hud.idleWorkerCount > 0
                    ? 'border-amber-400/75 text-amber-200 ring-1 ring-amber-400/40'
                    : 'text-slate-300/80'
                }`}
              >
                <IdleWorkerIcon className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" active={hud.idleWorkerCount > 0} />
                <span
                  className={`text-xs sm:text-sm font-bold tabular-nums leading-none ${
                    hud.idleWorkerCount > 0 ? 'text-amber-200' : 'text-slate-300'
                  }`}
                  data-testid="idle-worker-count"
                >
                  {hud.idleWorkerCount}
                </span>
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="toggle-auto-repair"
                aria-label={hud.autoRepairEnabled ? 'Auto-repair enabled' : 'Auto-repair disabled'}
                title={`Auto-Repair: ${hud.autoRepairEnabled ? 'ON' : 'OFF'}`}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleAutoRepair();
                }}
                className={`hud-bevel-panel hud-btn w-8 h-8 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center ${
                  hud.autoRepairEnabled
                    ? 'text-emerald-300 ring-1 ring-emerald-400/45'
                    : 'text-slate-400'
                }`}
              >
                <Wrench className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5" />
              </button>
            </div>
            {showMinimap && (
              <div className="hidden sm:block pointer-events-auto relative console-bevel p-1.5 rounded-xl" data-testid="top-left-minimap">
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Hide minimap"
                  title="Hide minimap"
                  data-testid="minimap-close-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    e.currentTarget.blur();
                    onToggleMinimap();
                  }}
                  className="hud-btn absolute -top-1.5 -right-1.5 z-10 w-5 h-5 rounded-full bg-slate-900/95 border border-slate-400/50 text-slate-200 hover:text-white flex items-center justify-center shadow"
                >
                  <X className="w-3 h-3" />
                </button>
                <div className="console-well rounded-lg overflow-hidden p-0.5">
                  <Minimap
                    stateRef={stateRef}
                    cameraRef={cameraRef}
                    viewportRef={viewportRef}
                    fogRef={fogRef}
                    fogMemoryRef={fogMemoryRef}
                    alertsRef={alertsRef}
                    terrainMarkersRef={terrainMarkersRef}
                    faction={faction}
                    hasCommandMode={hasMinimapCmdMode}
                    onJump={onJumpCamera}
                    onCommand={onMinimapCommand}
                    width={116}
                    height={116}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Desktop/Tablet Top Center Resource & Context Info Bar */}
          <div className="hidden sm:flex hud-bevel-panel pointer-events-auto rounded-xl px-3.5 py-1.5 items-center gap-5 max-w-[62vw] overflow-hidden">
            <div className="flex items-center gap-1.5 shrink-0">
              <OreIcon className="w-4.5 h-4.5 shrink-0" />
              <span
                className="text-[21px] font-bold leading-none tabular-nums text-yellow-200 hud-text-shadow"
                style={{ fontFamily: 'var(--font-display)' }}
                data-testid="hud-ore"
              >
                {hud.ore}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <GasIcon className="w-4.5 h-4.5 shrink-0" />
              <span
                className="text-[19px] sm:text-[21px] font-bold leading-none tabular-nums text-teal-200 hud-text-shadow"
                style={{ fontFamily: 'var(--font-display)' }}
                data-testid="hud-gas"
              >
                {hud.gas}
              </span>
            </div>
            <div
              className="flex items-center gap-1.5 shrink-0"
              aria-label={`Supply ${hud.supplyUsed} of ${hud.supplyCap}`}
              data-testid="hud-supply"
            >
              <SupplyIcon className="w-4.5 h-4.5 shrink-0" />
              <span
                className="flex items-baseline gap-0.5 text-[19px] sm:text-[21px] font-bold leading-none tabular-nums hud-text-shadow"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                <span
                  data-testid="hud-supply-used"
                  style={{ color: getSupplyUsedColor(hud.supplyUsed, hud.supplyCap) }}
                >
                  {hud.supplyUsed}
                </span>
                <span className="text-white/55 text-[16px] sm:text-[18px] font-semibold">/</span>
                <span data-testid="hud-supply-cap" className="text-yellow-200">
                  {hud.supplyCap}
                </span>
              </span>
            </div>

            <div className="hidden sm:block h-4 w-px bg-white/15 shrink-0" />

            {hud.selectedBuilding ? (
              <div className="hidden sm:flex items-center gap-2 min-w-0 truncate">
                <BuildingSilhouette
                  kind={hud.selectedBuilding.kind}
                  accent={accent}
                  faction={faction}
                  className="w-5 h-5 shrink-0"
                />
                <span className="text-xs font-semibold text-white truncate">
                  {hud.selectedBuildingCount > 1 ? `${hud.selectedBuildingCount}x ` : ''}
                  {BUILDING_SPECS[hud.selectedBuilding.kind].label}
                </span>
                <span
                  className="text-xs font-mono tabular-nums"
                  style={{ color: getHealthColor(hud.selectedBuilding.hp, hud.selectedBuilding.maxHp) }}
                >
                  {Math.round(hud.selectedBuilding.hp)}/{hud.selectedBuilding.maxHp}
                </span>
              </div>
            ) : firstUnit ? (
              <div className="hidden sm:flex items-center gap-2 min-w-0 truncate">
                <span className="text-xs font-semibold text-white truncate">
                  {hud.selectedUnits.length > 1
                    ? `${hud.selectedUnits.length} Units`
                    : UNIT_SPECS[firstUnit.kind].label}
                </span>
                <span className="text-xs text-slate-300 capitalize truncate">
                  {firstUnit.kind === 'truck'
                    ? firstUnit.truckMode === 'collection'
                      ? `Collecting · ${firstUnit.truckLoads}/${TRUCK_MAX_LOADS}`
                      : firstUnit.truckMode === 'transforming'
                        ? 'Transforming...'
                        : firstUnit.truckLoads > 0
                          ? `Transit · ${firstUnit.truckLoads}/${TRUCK_MAX_LOADS}`
                          : 'Transit'
                    : firstUnit.kind === 'siege' && firstUnit.siegeMode !== 'mobile'
                      ? firstUnit.siegeMode === 'siege'
                        ? 'Siege Mode'
                        : 'Transforming...'
                      : firstUnit.carryKind
                        ? `Carrying ${firstUnit.carryKind}`
                        : firstUnit.order === 'returnResource'
                          ? 'Returning'
                          : firstUnit.order === 'attackMove'
                            ? 'Attack-Move'
                            : firstUnit.order}
                </span>
              </div>
            ) : inspectedMemory ? (
              <div className="flex items-center gap-2 min-w-0 truncate" data-testid="inspected-memory-bar">
                {inspectedMemory.entityType === 'resource' ? (
                  inspectedMemory.kind === 'ore' ? (
                    <OreIcon className="w-4 h-4 shrink-0" />
                  ) : (
                    <GasIcon className="w-4 h-4 shrink-0" />
                  )
                ) : (
                  <BuildingSilhouette
                    kind={inspectedMemory.kind as BuildingKind}
                    accent={inspectedMemory.faction === 0 ? '#3b9eff' : '#ef4444'}
                    faction={inspectedMemory.faction}
                    className="w-5 h-5 shrink-0"
                  />
                )}
                <span className="text-xs font-semibold text-white truncate">
                  {inspectedMemory.entityType === 'resource'
                    ? inspectedMemory.kind === 'ore'
                      ? 'Ore Mine'
                      : 'Gas Vent'
                    : BUILDING_SPECS[inspectedMemory.kind as BuildingKind].label}
                </span>
                <span className="text-xs font-mono tabular-nums text-amber-200 shrink-0">
                  {inspectedMemory.entityType === 'resource'
                    ? `${Math.round(inspectedMemory.amount ?? 0)}/${inspectedMemory.maxAmount ?? 0}`
                    : `${Math.round(inspectedMemory.hp ?? 0)}/${inspectedMemory.maxHp ?? 0}`}
                </span>
                <span className="text-[10px] font-semibold text-slate-300/90 shrink-0">
                  · Last seen
                </span>
              </div>
            ) : (
              <div className="hidden sm:flex items-center gap-2 text-xs text-slate-300 tabular-nums shrink-0">
                <span>{formatTime(hud.time)}</span>
                {isMultiplayer && roomCode && (
                  <>
                    <span className="text-white/30">·</span>
                    <span className="font-mono text-amber-300">{roomCode}</span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Top Right Camera & Remote Production Macro */}
          <div className="flex flex-col items-end gap-2 shrink-0">
            <div className="flex items-center gap-0.5 sm:gap-1.5 pointer-events-auto">
              {(hud.productionBuildingCount ?? hud.factoryCount) > 0 && (
                <div className="flex items-center hud-bevel-panel rounded-xl overflow-hidden" data-testid="macro-production-group">
                  {onCycleBuildingCategory && (
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label="Previous production building"
                      title="Prev Production"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onCycleBuildingCategory('production', -1);
                      }}
                      className="hud-btn h-8 sm:h-11 px-0.5 sm:px-1 flex items-center text-slate-300 hover:text-white border-r border-white/10"
                    >
                      <ChevronLeft className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    tabIndex={-1}
                    data-testid="btn-select-factories"
                    aria-label={`Select all production buildings (${hud.productionBuildingCount ?? hud.factoryCount})`}
                    title="Select All Production (Factory / Command / Heliport)"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      if (onSelectAllProduction) onSelectAllProduction();
                      else onSelectAllFactories();
                    }}
                    className={`hud-btn h-8 sm:h-11 px-1 sm:px-2 flex items-center gap-0.5 sm:gap-1 ${
                      hud.selectedBuilding && isProductionBuildingKind(hud.selectedBuilding.kind)
                        ? 'text-sky-200 bg-sky-500/15'
                        : 'text-slate-100'
                    }`}
                  >
                    <Factory className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    <span className="text-[11px] sm:text-xs font-bold tabular-nums">
                      {hud.productionBuildingCount ?? hud.factoryCount}
                    </span>
                  </button>
                  {onCycleBuildingCategory && (
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label="Next production building"
                      title="Next Production"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onCycleBuildingCategory('production', 1);
                      }}
                      className="hud-btn h-8 sm:h-11 px-0.5 sm:px-1 flex items-center text-slate-300 hover:text-white border-l border-white/10"
                    >
                      <ChevronRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    </button>
                  )}
                </div>
              )}
              {(hud.researchBuildingCount ?? 0) > 0 && (
                <div className="flex items-center hud-bevel-panel rounded-xl overflow-hidden" data-testid="macro-research-group">
                  {onCycleBuildingCategory && (
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label="Previous research building"
                      title="Prev Research Lab"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onCycleBuildingCategory('research', -1);
                      }}
                      className="hud-btn h-8 sm:h-11 px-0.5 sm:px-1 flex items-center text-slate-300 hover:text-white border-r border-white/10"
                    >
                      <ChevronLeft className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    tabIndex={-1}
                    data-testid="btn-select-research"
                    aria-label={`Select all research labs (${hud.researchBuildingCount})`}
                    title="Select All Research Labs"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSelectAllResearch?.();
                    }}
                    className={`hud-btn h-8 sm:h-11 px-1 sm:px-2 flex items-center gap-0.5 sm:gap-1 ${
                      hud.selectedBuilding && isResearchBuildingKind(hud.selectedBuilding.kind)
                        ? 'text-purple-200 bg-purple-500/20'
                        : 'text-slate-100'
                    }`}
                  >
                    <FlaskConical className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-purple-300" />
                    <span className="text-[11px] sm:text-xs font-bold tabular-nums">{hud.researchBuildingCount}</span>
                  </button>
                  {onCycleBuildingCategory && (
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label="Next research building"
                      title="Next Research Lab"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onCycleBuildingCategory('research', 1);
                      }}
                      className="hud-btn h-8 sm:h-11 px-0.5 sm:px-1 flex items-center text-slate-300 hover:text-white border-l border-white/10"
                    >
                      <ChevronRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    </button>
                  )}
                </div>
              )}
              <button
                type="button"
                tabIndex={-1}
                aria-label="Center on base"
                title="Center Base (Space)"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onCenterBase();
                }}
                className="hud-bevel-panel hud-btn w-7.5 h-8 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center text-slate-100"
              >
                <Home className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="toggle-minimap"
                aria-label={showMinimap ? 'Disable minimap' : 'Enable minimap'}
                title={showMinimap ? 'Hide Minimap' : 'Show Minimap'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMinimap();
                }}
                className={`hud-bevel-panel hud-btn h-8 sm:h-11 px-1.5 sm:px-2.5 rounded-xl flex items-center justify-center gap-1 ${
                  showMinimap
                    ? 'text-sky-200 ring-1 ring-sky-400/50'
                    : 'text-slate-300'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="hidden sm:inline text-[10px] font-bold uppercase tracking-wide">
                  {showMinimap ? 'Map' : 'Off'}
                </span>
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMute();
                }}
                className="hud-bevel-panel hud-btn w-8 h-8 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center text-slate-100"
              >
                {muted ? (
                  <VolumeX className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 text-slate-400" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5" />
                )}
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label="Pause game"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onTogglePause();
                }}
                className="hidden sm:flex hud-bevel-panel hud-btn w-11 h-11 rounded-xl items-center justify-center text-slate-100"
              >
                <Pause className="w-4.5 h-4.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Dedicated Unclipped Resource Row (< 640px) + Compact Minimap */}
        <div className="flex sm:hidden items-start justify-between gap-2.5">
          {showMinimap && (
            <div className="pointer-events-auto relative console-bevel p-1 rounded-xl shrink-0" data-testid="top-left-minimap-mobile">
              <button
                type="button"
                tabIndex={-1}
                aria-label="Hide minimap"
                title="Hide minimap"
                onClick={(e) => {
                  e.stopPropagation();
                  e.currentTarget.blur();
                  onToggleMinimap();
                }}
                className="hud-btn absolute -top-1.5 -right-1.5 z-10 w-4.5 h-4.5 rounded-full bg-slate-900/95 border border-slate-400/50 text-slate-200 flex items-center justify-center shadow"
              >
                <X className="w-2.5 h-2.5" />
              </button>
              <div className="console-well rounded-lg overflow-hidden p-0.5">
                <Minimap
                  stateRef={stateRef}
                  cameraRef={cameraRef}
                  viewportRef={viewportRef}
                  fogRef={fogRef}
                  fogMemoryRef={fogMemoryRef}
                  alertsRef={alertsRef}
                  terrainMarkersRef={terrainMarkersRef}
                  faction={faction}
                  hasCommandMode={hasMinimapCmdMode}
                  onJump={onJumpCamera}
                  onCommand={onMinimapCommand}
                  width={90}
                  height={90}
                />
              </div>
            </div>
          )}
          <div
            data-testid="mobile-resource-bar"
            className="hud-bevel-panel pointer-events-auto rounded-xl px-2 py-1.5 flex items-center justify-between gap-1.5 ml-auto flex-1 min-w-0 max-w-full"
          >
            <div className="flex items-center gap-1 shrink-0">
              <OreIcon className="w-4 h-4 shrink-0" />
              <span
                className="text-[19px] font-bold leading-none tabular-nums text-yellow-200 hud-text-shadow"
                style={{ fontFamily: 'var(--font-display)' }}
                data-testid="hud-ore-mobile"
              >
                {hud.ore}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <GasIcon className="w-4 h-4 shrink-0" />
              <span
                className="text-[19px] font-bold leading-none tabular-nums text-teal-200 hud-text-shadow"
                style={{ fontFamily: 'var(--font-display)' }}
                data-testid="hud-gas-mobile"
              >
                {hud.gas}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <SupplyIcon className="w-4 h-4 shrink-0" />
              <span
                className="flex items-baseline gap-0.5 text-[19px] font-bold leading-none tabular-nums hud-text-shadow"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                <span style={{ color: getSupplyUsedColor(hud.supplyUsed, hud.supplyCap) }}>
                  {hud.supplyUsed}
                </span>
                <span className="text-white/55 text-[15px] font-semibold">/</span>
                <span className="text-yellow-200">{hud.supplyCap}</span>
              </span>
            </div>
            <span className="text-[11px] font-mono text-slate-300 tabular-nums shrink-0">
              {formatTime(hud.time)}
            </span>
          </div>
        </div>

        {/* Transient notification / Active target banner */}
        {hud.activeBuildKind ? (
          <div
            data-testid="build-mode-banner"
            className="self-center pointer-events-auto flex items-center gap-3 hud-panel rounded-xl px-3.5 py-1.5"
          >
            <BuildingSilhouette
              kind={hud.activeBuildKind}
              accent={accent}
              faction={faction}
              className="w-5 h-5"
            />
            <span className="text-xs font-semibold text-white">
              Tap or drag on green grid to place {BUILDING_SPECS[hud.activeBuildKind].label}
            </span>
            <button
              type="button"
              onClick={onCancelBuild}
              className="px-2.5 py-1 rounded-md bg-red-600/85 hover:bg-red-500 text-xs font-semibold text-white hud-btn"
            >
              Cancel
            </button>
          </div>
        ) : orderMode !== 'smart' && orderMode !== 'boxSelect' ? (
          <div className="self-center pointer-events-auto flex items-center gap-3 hud-panel rounded-xl px-3.5 py-1.5">
            <span className="text-xs font-semibold text-white">
              {orderMode === 'attackMove'
                ? 'Tap battlefield to Attack-Move'
                : orderMode === 'attackTarget'
                  ? 'Tap an enemy to focus fire'
                  : orderMode === 'move'
                    ? 'Tap destination for direct Move'
                    : orderMode === 'patrol'
                      ? 'Tap destination to Patrol'
                      : orderMode === 'follow'
                        ? 'Tap a friendly unit to Follow'
                        : orderMode === 'mine'
                          ? 'Tap ore pile or gas vent to Mine'
                          : orderMode === 'collect'
                            ? 'Tap map spot to deploy Collection Mode'
                            : orderMode === 'rally'
                              ? 'Tap map or friendly unit to set Rally Point'
                              : orderMode === 'satScan'
                                ? 'Tap map to deploy Orbital Scan (10s)'
                                : 'Tap damaged ally or base to Repair'}
            </span>
            <button
              type="button"
              onClick={() => onSetOrderMode('smart')}
              className="px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-[11px] font-semibold text-white hud-btn"
            >
              Cancel
            </button>
          </div>
        ) : onNotify ? (
          <div className="self-center px-3 py-1 rounded-md bg-black/75 border border-amber-400/40 text-xs font-semibold text-amber-200 hud-text-shadow">
            {onNotify}
          </div>
        ) : null}
        {underAttackToast && (
          <button
            type="button"
            data-testid="under-attack-alert"
            onClick={() => onJumpCamera(underAttackToast.x, underAttackToast.y)}
            className="self-center pointer-events-auto hud-btn flex items-center gap-1.5 px-3 py-1 rounded-lg bg-red-900/85 hover:bg-red-800/95 border border-red-400/70 text-red-100 text-xs font-bold shadow-lg hud-text-shadow"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-red-300 shrink-0" />
            <span>{underAttackToast.text}</span>
          </button>
        )}
      </div>

      {/* === UNIFIED FULL-WIDTH 3D BEVELED BOTTOM COMMAND CONSOLE === */}
      <div className="w-full flex items-end">
        <div
          data-testid="bottom-command-console"
          className="pointer-events-auto w-full flex items-end justify-end relative"
        >
          {/* Main Full-Width Horizontal Beveled Bar (Seamlessly blended into right 3x3 console housing) */}
          <div className="console-bevel-left relative flex-1 min-w-0 h-[100px] sm:h-[136px] rounded-l-2xl rounded-tr-none sm:rounded-tl-2xl pl-1.5 sm:pl-3 pr-1.5 sm:pr-3 py-1.5 sm:py-2 flex items-center justify-between sm:justify-start gap-1 sm:gap-2.5 overflow-hidden">
            {/* Control Groups 1, 2, 3 neatly stacked on the far left */}
            <div className="flex flex-col justify-between gap-0.5 sm:gap-1 shrink-0 h-full pr-1 sm:pr-2.5 border-r border-white/10">
              {([0, 1, 2] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  title={`Group ${g + 1} (Tap recall · Shift/Hold assign)`}
                  onClick={(e) => {
                    onGroupClick(g, e.shiftKey || hud.groupCounts[g] === 0);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onGroupClick(g, true);
                  }}
                  className="hud-btn console-btn-3d w-7.5 sm:w-10 flex-1 rounded-md flex items-center justify-center gap-0.5 sm:gap-1 leading-none px-0.5 sm:px-1"
                >
                  <span className="text-[9px] sm:text-[11px] font-bold text-sky-200">{g + 1}</span>
                  <span className="text-[8px] sm:text-[10px] text-slate-300 tabular-nums font-mono">
                    {hud.groupCounts[g] > 0 ? hud.groupCounts[g] : '+'}
                  </span>
                </button>
              ))}
            </div>

            {/* Middle Recessed Display Well (exact same height as portrait bay; hidden on ultra-narrow phones) */}
            <div className="console-well hidden sm:flex rounded-xl flex-1 min-w-0 h-full px-2 sm:px-3 py-1.5 items-center gap-2 sm:gap-3 overflow-x-auto">
              {hud.selectedBuilding &&
              hud.selectedBuilding.complete &&
              BUILDING_SPECS[hud.selectedBuilding.kind].trainable.length > 0 ? (
                <div
                  className="flex flex-col justify-between gap-1.5 flex-1 min-w-0 h-full py-0.5"
                  data-testid="dock-queue-panel"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-xs sm:text-sm font-bold text-white tracking-wide uppercase truncate"
                      data-testid="selected-bldg-badge"
                    >
                      {hud.selectedBuildingCount > 1 ? `${hud.selectedBuildingCount}x ` : ''}
                      {BUILDING_SPECS[hud.selectedBuilding.kind].label}
                    </span>
                    <span className="text-[10px] sm:text-xs font-mono text-amber-200/90 tabular-nums whitespace-nowrap">
                      Queue {hud.selectedBuilding.queue.length}/{MAX_QUEUE_SIZE}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto">
                    {hud.selectedBuilding.queue.slice(0, MAX_QUEUE_SIZE).map((q, idx) => (
                      <button
                        key={`${q.kind}-${idx}`}
                        type="button"
                        data-testid={`queue-slot-${idx}`}
                        title="Tap to cancel"
                        onClick={() => onCancelQueue(hud.selectedBuilding!.id, idx)}
                        className="relative w-10 h-10 sm:w-12 sm:h-12 rounded-lg bg-slate-900/95 border border-amber-400/60 shadow-inner flex items-center justify-center overflow-hidden shrink-0 hud-btn"
                      >
                        <UnitSilhouette kind={q.kind} accent={accent} faction={faction} className="w-7 h-7 sm:w-9 sm:h-9" />
                        {idx === 0 && (
                          <div
                            className="absolute bottom-0 left-0 h-1.5 bg-amber-400"
                            style={{ width: `${Math.min(100, (q.progress / q.duration) * 100)}%` }}
                          />
                        )}
                      </button>
                    ))}
                    {hud.selectedBuilding.queue.length === 0 && (
                      <span className="text-[11px] sm:text-xs text-slate-400">
                        Select a unit from the command panel to begin production
                      </span>
                    )}
                  </div>
                </div>
              ) : hud.selectedBuilding &&
                hud.selectedBuilding.complete &&
                hud.selectedBuilding.kind === 'research' ? (
                <div className="flex flex-col justify-center gap-2 flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-bold text-white uppercase tracking-wide whitespace-nowrap">
                      R&amp;D Center
                    </span>
                    <div className="flex items-center gap-2 text-[10px] sm:text-xs text-slate-300 font-mono whitespace-nowrap">
                      <span>ATK {hud.attackLevel}/3</span>
                      <span className="text-white/25">·</span>
                      <span>DEF {hud.defenseLevel}/3</span>
                      <span className="text-white/25 hidden sm:inline">·</span>
                      <span className="hidden sm:inline text-cyan-200">
                        AIR {hud.airAttackLevel}/{hud.airDefenseLevel}
                      </span>
                    </div>
                  </div>
                  {hud.selectedBuilding.researchKind ? (
                    <div className="flex items-center gap-2.5 w-full">
                      <span className="text-[11px] sm:text-xs font-bold text-cyan-200 whitespace-nowrap">
                        {hud.selectedBuilding.researchKind === 'attack'
                          ? 'ATK'
                          : hud.selectedBuilding.researchKind === 'defense'
                            ? 'DEF'
                            : hud.selectedBuilding.researchKind === 'airAttack'
                              ? 'AIR ATK'
                              : 'AIR ARM'}{' '}
                        +{hud.selectedBuilding.researchLevel}
                      </span>
                      <div className="flex-1 h-2.5 rounded-full bg-black/80 overflow-hidden border border-cyan-400/30">
                        <div
                          className="h-full bg-gradient-to-r from-cyan-500 to-sky-300"
                          style={{
                            width: `${Math.min(
                              100,
                              (hud.selectedBuilding.researchProgress /
                                Math.max(1, hud.selectedBuilding.researchDuration)) *
                                100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      Ready to research weapon and armor upgrades
                    </span>
                  )}
                </div>
              ) : hud.selectedBuilding &&
                hud.selectedBuilding.complete &&
                hud.selectedBuilding.kind === 'advResearch' ? (
                <div className="flex flex-col justify-center gap-2 flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-bold text-white uppercase tracking-wide whitespace-nowrap">
                      Adv. Research
                    </span>
                    <span className="text-[10px] sm:text-xs text-purple-200 font-mono whitespace-nowrap">
                      {SPECIAL_RESEARCH_ORDER.filter((k) => hud.unlockedSpecials[k]).length}/{SPECIAL_RESEARCH_ORDER.length} Abilities
                    </span>
                  </div>
                  {hud.selectedBuilding.researchKind ? (
                    <div className="flex items-center gap-2.5 w-full">
                      <span className="text-[11px] sm:text-xs font-bold text-purple-200 whitespace-nowrap">
                        {hud.selectedBuilding.researchKind === 'buggyBoost'
                          ? 'TURBO'
                          : hud.selectedBuilding.researchKind === 'tankArmor'
                            ? 'ARMOR'
                            : hud.selectedBuilding.researchKind === 'transportAfterburners'
                              ? 'BURNER'
                              : 'SIEGE'}
                      </span>
                      <div className="flex-1 h-2.5 rounded-full bg-black/80 overflow-hidden border border-purple-400/30">
                        <div
                          className="h-full bg-gradient-to-r from-purple-600 to-fuchsia-300"
                          style={{
                            width: `${Math.min(
                              100,
                              (hud.selectedBuilding.researchProgress /
                                Math.max(1, hud.selectedBuilding.researchDuration)) *
                                100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      Unlock special abilities for field units
                    </span>
                  )}
                </div>
              ) : hud.selectedBuilding &&
                hud.selectedBuilding.complete &&
                hud.selectedBuilding.kind === 'sat' ? (
                <div className="flex flex-col justify-center gap-1 flex-1 min-w-0">
                  <span className="text-xs sm:text-sm font-bold text-white uppercase tracking-wide">
                    Sat Facility
                  </span>
                  <span className="text-[11px] sm:text-xs text-cyan-200/90 truncate">
                    {hud.selectedBuilding.scanCooldown > 0.1
                      ? 'Orbital array recharging'
                      : 'Select Scan and tap map to reveal area for 10s'}
                  </span>
                </div>
              ) : hud.selectedUnits.length > 0 ? (
                <div className="flex flex-col justify-center gap-1.5 flex-1 min-w-0 h-full">
                  {/* Selection header summary + quick type-filter buttons */}
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[11px] sm:text-xs font-bold text-white uppercase tracking-wide truncate">
                        {hud.selectedUnits.length === 1
                          ? UNIT_SPECS[hud.selectedUnits[0].kind].label
                          : `${hud.selectedUnits.length} Units Selected`}
                      </span>
                      {featuredUnit && hud.selectedUnits.length === 1 && (
                        <span className="hidden sm:inline text-[10px] text-slate-400 truncate">
                          · {UNIT_SPECS[featuredUnit.kind].role}
                        </span>
                      )}
                    </div>
                    {unitFilterChips.length > 1 && (
                      <div
                        className="flex items-center gap-1 shrink-0"
                        data-testid="dock-type-filters"
                      >
                        {unitFilterChips.map((chip) => (
                          <button
                            key={chip.key}
                            type="button"
                            data-testid={`filter-kind-${chip.key}`}
                            title={`Select only ${chip.label}${chip.sieged ? ' (Sieged)' : chip.kind === 'siege' ? ' (Mobile)' : ''}`}
                            onClick={() => {
                              if (onFilterUnitKindSiege) onFilterUnitKindSiege(chip.kind, chip.sieged);
                              else onFilterUnitKind(chip.kind);
                            }}
                            className={`hud-btn console-btn-3d h-7 px-1.5 rounded-md flex items-center gap-1 shrink-0 ${
                              chip.sieged ? 'ring-1 ring-amber-400/60' : ''
                            }`}
                          >
                            <UnitSilhouette
                              kind={chip.kind}
                              accent={accent}
                              faction={faction}
                              sieged={chip.sieged}
                              className="w-4 h-4"
                            />
                            <span className="text-[10px] font-bold tabular-nums text-white">
                              {chip.sieged ? 'S*' : ''}{chip.count}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Individual HP-coded unit cards */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {hud.selectedUnits.slice(0, 14).map((u) => {
                      const tier = getHealthTier(u.hp, u.maxHp);
                      const hpColor = getHealthColor(u.hp, u.maxHp);
                      const bgTint =
                        tier === 'green'
                          ? 'rgba(34, 197, 94, 0.18)'
                          : tier === 'yellow'
                            ? 'rgba(234, 179, 8, 0.22)'
                            : 'rgba(239, 68, 68, 0.26)';
                      return (
                        <button
                          key={u.id}
                          type="button"
                          aria-label={`Select ${UNIT_SPECS[u.kind].label} ${Math.round((u.hp / u.maxHp) * 100)}% health`}
                          onClick={() => onSelectSingleUnit(u.id)}
                          className="hud-btn relative w-9 h-9 sm:w-11 sm:h-11 rounded-lg flex items-center justify-center shrink-0 overflow-hidden shadow-inner"
                          style={{
                            background: bgTint,
                            border: `1.5px solid ${hpColor}`,
                          }}
                        >
                          <UnitSilhouette
                            kind={u.kind}
                            accent={accent}
                            faction={faction}
                            sieged={u.kind === 'siege' && u.siegeMode === 'siege'}
                            className="w-6.5 h-6.5 sm:w-8 sm:h-8"
                          />
                          <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/75">
                            <div
                              className="h-full"
                              style={{
                                width: `${Math.max(4, (u.hp / u.maxHp) * 100)}%`,
                                background: hpColor,
                              }}
                            />
                          </div>
                        </button>
                      );
                    })}
                    {hud.selectedUnits.length > 14 && (
                      <span className="text-xs font-mono text-slate-300 pl-0.5 shrink-0">
                        +{hud.selectedUnits.length - 14}
                      </span>
                    )}
                  </div>
                </div>
              ) : hud.selectedBuilding ? (
                <div className="flex flex-col justify-center gap-1 flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs sm:text-sm font-bold text-white uppercase tracking-wide truncate">
                      {hud.selectedBuildingCount > 1 ? `${hud.selectedBuildingCount}x ` : ''}
                      {BUILDING_SPECS[hud.selectedBuilding.kind].label}
                    </span>
                    <span className="text-[11px] font-mono text-slate-300 tabular-nums shrink-0">
                      {hud.selectedBuilding.complete
                        ? `${Math.round(hud.selectedBuilding.hp)}/${hud.selectedBuilding.maxHp}`
                        : `Building ${Math.round(hud.selectedBuilding.buildProgress * 100)}%`}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400 truncate">
                    {BUILDING_SPECS[hud.selectedBuilding.kind].role}
                  </span>
                </div>
              ) : (
                <div className="flex flex-col justify-center gap-0.5 flex-1 min-w-0 px-1">
                  <span className="text-[11px] sm:text-xs font-bold tracking-wider uppercase text-slate-200">
                    Command Ready
                  </span>
                  <span className="text-[10px] sm:text-[11px] text-slate-400 truncate">
                    Tap or drag units · Double-tap type · Double-tap ground to retreat
                  </span>
                </div>
              )}
            </div>

            {/* Tactical Stats Card Panel directly to the left of the portrait bay (~70% width, matching height & bevel) */}
            <div className="console-portrait-well rounded-xl p-0.5 sm:p-1 shrink-0 w-[62px] h-[88px] sm:w-[86px] sm:h-[120px]">
              <TacticalStatsCard stats={effectiveStats} className="w-full h-full" />
            </div>

            {/* 3D Unit / Building / Resource Portrait Bay */}
            <div className="console-portrait-well rounded-xl p-0.5 sm:p-1 shrink-0 w-[78px] h-[88px] sm:w-[120px] sm:h-[120px]">
              <UnitPortraitFrame
                unit={
                  featuredUnit
                    ? {
                        kind: featuredUnit.kind,
                        hp: featuredUnit.hp,
                        maxHp: featuredUnit.maxHp,
                        sieged: featuredUnit.kind === 'siege' && featuredUnit.siegeMode === 'siege',
                      }
                    : effectiveStats?.entityType === 'unit'
                      ? {
                          kind: effectiveStats.kind as UnitKind,
                          hp: effectiveStats.hp ?? 0,
                          maxHp: effectiveStats.maxHp ?? 1,
                          sieged: effectiveStats.sieged,
                        }
                      : null
                }
                building={
                  !featuredUnit && hud.selectedBuilding
                    ? {
                        kind: hud.selectedBuilding.kind,
                        hp: hud.selectedBuilding.hp,
                        maxHp: hud.selectedBuilding.maxHp,
                        complete: hud.selectedBuilding.complete,
                        buildProgress: hud.selectedBuilding.buildProgress,
                      }
                    : !featuredUnit && !hud.selectedBuilding && effectiveStats?.entityType === 'building'
                      ? {
                          kind: effectiveStats.kind as BuildingKind,
                          hp: effectiveStats.hp ?? 0,
                          maxHp: effectiveStats.maxHp ?? 1,
                          complete: effectiveStats.complete ?? true,
                          buildProgress: effectiveStats.buildProgress ?? 1,
                        }
                      : null
                }
                resource={
                  !featuredUnit && !hud.selectedBuilding && effectiveStats?.entityType === 'resource'
                    ? {
                        kind: effectiveStats.kind as 'ore' | 'gas',
                        amount: effectiveStats.amount ?? 0,
                        maxAmount: effectiveStats.maxAmount ?? 1,
                      }
                    : null
                }
                accent={effectiveStats?.isEnemy ? '#ef4444' : accent}
                faction={effectiveStats?.faction ?? faction}
                className="w-full h-full"
              />
            </div>
          </div>

          {/* Right Command Square Housing inside matching beveled frame (3×3 buttons +12% larger) */}
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            {hasActiveOrder && (
              <button
                type="button"
                data-testid="btn-quick-cancel"
                aria-label="Cancel active order"
                onClick={() => {
                  if (hud.activeBuildKind) onCancelBuild();
                  onSetOrderMode('smart');
                }}
                className="hud-btn h-8 px-2.5 rounded-lg bg-red-600/90 hover:bg-red-500 border border-red-200/80 text-white text-[11px] font-bold flex items-center gap-1 shadow-lg"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            )}

          {(() => {
            type GridCell = {
              key: string;
              label: string;
              sub?: string;
              hotkey?: string;
              icon: React.ReactNode;
              active?: boolean;
              disabled?: boolean;
              tone?: string;
              testId?: string;
              onClick: () => void;
            };
            const cells: GridCell[] = [];

            if (hud.selectedUnits.length > 0 && !hud.selectedBuilding) {
              if (allSieged) {
                cells.push({
                  key: 'atk',
                  label: 'Attack',
                  hotkey: 'F',
                  icon: <Crosshair className="w-4 h-4 text-red-300" />,
                  active: orderMode === 'attackTarget',
                  tone: 'border-red-400/50 bg-red-500/20',
                  testId: 'grid-btn-attack',
                  onClick: () => onSetOrderMode(orderMode === 'attackTarget' ? 'smart' : 'attackTarget'),
                });
                cells.push({
                  key: 'unsiege',
                  label: 'Mobile',
                  hotkey: 'T',
                  icon: <Zap className="w-4 h-4 text-amber-300" />,
                  tone: 'border-amber-400/50 bg-amber-500/20',
                  testId: 'grid-btn-unsiege',
                  onClick: onUnsiegeSelected,
                });
                cells.push({
                  key: 'clear',
                  label: 'Clear',
                  hotkey: 'Esc',
                  icon: <X className="w-4 h-4 text-slate-300" />,
                  onClick: onClearSelection,
                });
              } else if (cmdMenuLevel === 'build' && hasWorkers) {
                for (const bk of BASIC_BUILD_ORDER) {
                  const spec = BUILDING_SPECS[bk];
                  const needsFactory = bk === 'research' && !hud.hasFactory;
                  const canAfford = hud.ore >= spec.costOre && hud.gas >= spec.costGas;
                  const disabled = needsFactory || !canAfford;
                  cells.push({
                    key: `b-${bk}`,
                    label: spec.shortLabel,
                    sub: needsFactory
                      ? 'FAC'
                      : `${spec.costOre}${spec.costGas > 0 ? `/${spec.costGas}` : ''}`,
                    hotkey: spec.hotkey,
                    icon: (
                      <BuildingSilhouette
                        kind={bk}
                        accent={accent}
                        faction={faction}
                        className="w-5 h-5"
                      />
                    ),
                    active: hud.activeBuildKind === bk,
                    disabled,
                    testId: `grid-build-${bk}`,
                    onClick: () => {
                      onStartBuild(bk);
                      setCmdMenuLevel('root');
                    },
                  });
                }
                cells.push({
                  key: 'build-adv',
                  label: 'Advanced',
                  sub: 'HEL/ADV',
                  hotkey: 'V',
                  icon: (
                    <BuildingSilhouette
                      kind="advResearch"
                      accent="#a855f7"
                      faction={faction}
                      className="w-5 h-5"
                    />
                  ),
                  tone: 'bg-purple-500/20 border-purple-400/50',
                  testId: 'grid-btn-build-adv',
                  onClick: () => setCmdMenuLevel('buildAdv'),
                });
                cells.push({
                  key: 'back',
                  label: 'Back',
                  hotkey: 'B',
                  icon: <ChevronLeft className="w-4 h-4 text-slate-200" />,
                  tone: 'bg-slate-800/80 border-white/25',
                  testId: 'grid-btn-back',
                  onClick: () => setCmdMenuLevel('root'),
                });
              } else if (cmdMenuLevel === 'buildAdv' && hasWorkers) {
                for (const bk of ADV_BUILD_ORDER) {
                  const spec = BUILDING_SPECS[bk];
                  const needsPrereq = !(hud.hasFactory && hud.hasResearch);
                  const canAfford = hud.ore >= spec.costOre && hud.gas >= spec.costGas;
                  const disabled = needsPrereq || !canAfford;
                  cells.push({
                    key: `b-${bk}`,
                    label: spec.shortLabel,
                    sub: needsPrereq
                      ? 'F+R'
                      : `${spec.costOre}/${spec.costGas}`,
                    hotkey: spec.hotkey,
                    icon: (
                      <BuildingSilhouette
                        kind={bk}
                        accent={bk === 'advResearch' ? '#a855f7' : accent}
                        faction={faction}
                        className="w-5 h-5"
                      />
                    ),
                    active: hud.activeBuildKind === bk,
                    disabled,
                    testId: `grid-build-${bk}`,
                    onClick: () => {
                      onStartBuild(bk);
                      setCmdMenuLevel('root');
                    },
                  });
                }
                cells.push({
                  key: 'back',
                  label: 'Back',
                  hotkey: 'B',
                  icon: <ChevronLeft className="w-4 h-4 text-slate-200" />,
                  tone: 'bg-slate-800/80 border-white/25',
                  testId: 'grid-btn-back',
                  onClick: () => setCmdMenuLevel('build'),
                });
              } else if (cmdMenuLevel === 'special' && specialKindsPresent.length > 0) {
                for (const sk of specialKindsPresent) {
                  cells.push({
                    key: `sp-${sk}`,
                    label: SPECIAL_LABEL[sk] ?? 'Special',
                    icon: <Zap className="w-4 h-4 text-purple-300" />,
                    tone: 'bg-purple-500/20 border-purple-400/50',
                    testId: `grid-btn-special-${sk}`,
                    onClick: () => {
                      onSpecialKindSelected(sk);
                      setCmdMenuLevel('root');
                    },
                  });
                }
                cells.push({
                  key: 'back',
                  label: 'Back',
                  hotkey: 'Esc',
                  icon: <ChevronLeft className="w-4 h-4 text-slate-200" />,
                  tone: 'bg-slate-800/80 border-white/25',
                  testId: 'grid-btn-back',
                  onClick: () => setCmdMenuLevel('root'),
                });
              } else if (hasWorkers && !hasCombat && !hasTrucks) {
                // Worker-only square command card
                cells.push(
                  {
                    key: 'build',
                    label: 'Build',
                    hotkey: 'B',
                    icon: <Hammer className="w-4 h-4 text-amber-300" />,
                    tone: 'bg-amber-500/20 border-amber-400/50',
                    testId: 'grid-btn-build',
                    onClick: () => setCmdMenuLevel('build'),
                  },
                  {
                    key: 'mine',
                    label: 'Mine',
                    hotkey: 'C',
                    icon: <Pickaxe className="w-4 h-4 text-yellow-300" />,
                    active: orderMode === 'mine',
                    testId: 'grid-btn-mine',
                    onClick: () => onSetOrderMode(orderMode === 'mine' ? 'smart' : 'mine'),
                  },
                  {
                    key: 'repair',
                    label: 'Repair',
                    hotkey: 'R',
                    icon: <Wrench className="w-4 h-4 text-emerald-300" />,
                    active: orderMode === 'repair',
                    testId: 'grid-btn-repair',
                    onClick: () => onSetOrderMode(orderMode === 'repair' ? 'smart' : 'repair'),
                  },
                  {
                    key: 'move',
                    label: 'Move',
                    hotkey: 'M',
                    icon: <Navigation className="w-4 h-4 text-sky-300" />,
                    active: orderMode === 'move',
                    testId: 'grid-btn-move',
                    onClick: () => onSetOrderMode(orderMode === 'move' ? 'smart' : 'move'),
                  },
                  {
                    key: 'hold',
                    label: 'Hold',
                    hotkey: 'H',
                    icon: <Hand className="w-4 h-4 text-orange-300" />,
                    active: allHolding,
                    testId: 'grid-btn-hold',
                    onClick: onHoldSelected,
                  },
                  {
                    key: 'follow',
                    label: 'Follow',
                    hotkey: 'J',
                    icon: <Link2 className="w-4 h-4 text-cyan-300" />,
                    active: orderMode === 'follow',
                    testId: 'grid-btn-follow',
                    onClick: () => onSetOrderMode(orderMode === 'follow' ? 'smart' : 'follow'),
                  },
                  {
                    key: 'stop',
                    label: 'Stop',
                    hotkey: 'X',
                    icon: <Square className="w-3.5 h-3.5 fill-current text-slate-200" />,
                    testId: 'grid-btn-stop',
                    onClick: onStopSelected,
                  },
                  {
                    key: 'box',
                    label: 'Select',
                    icon: <MousePointer2 className="w-4 h-4 text-sky-200" />,
                    active: orderMode === 'boxSelect',
                    onClick: () => onSetOrderMode(orderMode === 'boxSelect' ? 'smart' : 'boxSelect'),
                  },
                  {
                    key: 'clear',
                    label: 'Clear',
                    hotkey: 'Esc',
                    icon: <X className="w-4 h-4 text-slate-300" />,
                    onClick: onClearSelection,
                  }
                );
              } else {
                // Combat / Truck / Mixed selection command card
                if (hasWorkers) {
                  cells.push({
                    key: 'build',
                    label: 'Build',
                    hotkey: 'B',
                    icon: <Hammer className="w-4 h-4 text-amber-300" />,
                    tone: 'bg-amber-500/20 border-amber-400/50',
                    testId: 'grid-btn-build',
                    onClick: () => setCmdMenuLevel('build'),
                  });
                }
                if (hasCombat) {
                  cells.push({
                    key: 'atk',
                    label: 'Attack',
                    hotkey: 'F',
                    icon: <Crosshair className="w-4 h-4 text-red-300" />,
                    active: orderMode === 'attackMove',
                    testId: 'grid-btn-attack',
                    onClick: () => onSetOrderMode(orderMode === 'attackMove' ? 'smart' : 'attackMove'),
                  });
                }
                if (!hasTrucks || hasTruckTransit || hasCombat || hasWorkers) {
                  cells.push({
                    key: 'move',
                    label: 'Move',
                    hotkey: 'M',
                    icon: <Navigation className="w-4 h-4 text-sky-300" />,
                    active: orderMode === 'move',
                    testId: 'grid-btn-move',
                    onClick: () => onSetOrderMode(orderMode === 'move' ? 'smart' : 'move'),
                  });
                }
                cells.push({
                  key: 'hold',
                  label: 'Hold',
                  hotkey: 'H',
                  icon: <Hand className="w-4 h-4 text-orange-300" />,
                  active: allHolding,
                  testId: 'grid-btn-hold',
                  onClick: onHoldSelected,
                });
                if (hasPatrolUnit) {
                  cells.push({
                    key: 'patrol',
                    label: 'Patrol',
                    hotkey: 'G',
                    icon: <Shield className="w-4 h-4 text-amber-300" />,
                    active: orderMode === 'patrol',
                    testId: 'grid-btn-patrol',
                    onClick: () => onSetOrderMode(orderMode === 'patrol' ? 'smart' : 'patrol'),
                  });
                }
                cells.push({
                  key: 'follow',
                  label: 'Follow',
                  hotkey: 'J',
                  icon: <Link2 className="w-4 h-4 text-cyan-300" />,
                  active: orderMode === 'follow',
                  testId: 'grid-btn-follow',
                  onClick: () => onSetOrderMode(orderMode === 'follow' ? 'smart' : 'follow'),
                });
                if (hasTrucks && hasTruckTransit) {
                  cells.push({
                    key: 'deploy',
                    label: 'Deploy',
                    hotkey: 'T',
                    icon: <PackageCheck className="w-4 h-4 text-teal-300" />,
                    tone: 'bg-teal-500/20 border-teal-400/50',
                    testId: 'grid-btn-deploy',
                    onClick: onTruckDeploySelected,
                  });
                }
                if (hasTrucks && hasTruckCollection) {
                  cells.push({
                    key: 'transit',
                    label: 'Transit',
                    hotkey: 'T',
                    icon: <Truck className="w-4 h-4 text-amber-300" />,
                    tone: 'bg-amber-500/20 border-amber-400/50',
                    testId: 'grid-btn-transit',
                    onClick: onTruckTransitSelected,
                  });
                }
                if (hasLoadedTransport && onUnloadSelected && cells.length < 7) {
                  cells.push({
                    key: 'unload',
                    label: 'Unload',
                    hotkey: 'U',
                    icon: <PackageOpen className="w-4 h-4 text-orange-300" />,
                    tone: 'bg-orange-500/20 border-orange-400/50',
                    testId: 'grid-btn-unload',
                    onClick: onUnloadSelected,
                  });
                }
                if (specialKindsPresent.length > 0 && cells.length < 7) {
                  cells.push({
                    key: 'special',
                    label: specialKindsPresent.length === 1 ? (SPECIAL_LABEL[specialKindsPresent[0]] ?? 'Special') : 'Special',
                    hotkey: 'T',
                    icon: <Zap className="w-4 h-4 text-purple-300" />,
                    tone: 'bg-purple-500/20 border-purple-400/50',
                    testId: 'grid-btn-special',
                    onClick: () =>
                      specialKindsPresent.length === 1
                        ? onSpecialSelected()
                        : setCmdMenuLevel('special'),
                  });
                }
                if (cells.length < 8) {
                  cells.push({
                    key: 'stop',
                    label: 'Stop',
                    hotkey: 'X',
                    icon: <Square className="w-3.5 h-3.5 fill-current text-slate-200" />,
                    testId: 'grid-btn-stop',
                    onClick: onStopSelected,
                  });
                }
                if (cells.length < 9) {
                  cells.push({
                    key: 'clear',
                    label: 'Clear',
                    hotkey: 'Esc',
                    icon: <X className="w-4 h-4 text-slate-300" />,
                    onClick: onClearSelection,
                  });
                }
              }
            } else if (hud.selectedBuilding && hud.selectedBuilding.complete) {
              const sb = hud.selectedBuilding;
              const trainable = BUILDING_SPECS[sb.kind].trainable;
              const trainKeys = ['Q', 'W', 'E'];
              trainable.forEach((uk, idx) => {
                const spec = UNIT_SPECS[uk];
                const needsFactory = uk === 'truck' && !hud.hasFactory;
                const needsAdvResearch = uk === 'transport' && !hud.hasAdvResearch;
                const canAfford = hud.ore >= spec.costOre && hud.gas >= spec.costGas;
                cells.push({
                  key: `tr-${uk}`,
                  label: spec.shortLabel,
                  sub: needsFactory
                    ? 'FAC'
                    : needsAdvResearch
                      ? 'ADV'
                      : `${spec.costOre}${spec.costGas > 0 ? `/${spec.costGas}` : ''}`,
                  hotkey: trainKeys[idx],
                  icon: <UnitSilhouette kind={uk} accent={accent} faction={faction} className="w-5 h-5" />,
                  disabled: needsFactory || needsAdvResearch || !canAfford,
                  testId: `grid-train-${uk}`,
                  onClick: () => onTrainUnit(sb.id, uk),
                });
              });
              if (trainable.length > 0) {
                cells.push({
                  key: 'rally',
                  label: 'Rally',
                  hotkey: 'R',
                  icon: <Flag className="w-4 h-4 text-sky-300" />,
                  active: orderMode === 'rally',
                  testId: 'grid-btn-rally',
                  onClick: () => onSetOrderMode(orderMode === 'rally' ? 'smart' : 'rally'),
                });
              }
              if (sb.kind === 'research') {
                const activeSet = new Set(hud.activeResearchKinds);
                const upgradeMeta: Array<{
                  uk: UpgradeKind;
                  lvl: number;
                  label: string;
                  icon: React.ReactNode;
                }> = [
                  { uk: 'attack', lvl: hud.attackLevel, label: 'ATK', icon: <Flame className="w-4 h-4 text-orange-400" /> },
                  { uk: 'defense', lvl: hud.defenseLevel, label: 'DEF', icon: <Shield className="w-4 h-4 text-sky-400" /> },
                  { uk: 'airAttack', lvl: hud.airAttackLevel, label: 'AirATK', icon: <Flame className="w-4 h-4 text-amber-300" /> },
                  { uk: 'airDefense', lvl: hud.airDefenseLevel, label: 'AirDEF', icon: <Shield className="w-4 h-4 text-cyan-300" /> },
                ];
                upgradeMeta.forEach(({ uk, lvl, label, icon }) => {
                  const next = UPGRADE_LEVEL_SPECS[lvl];
                  const busy = sb.researchKind !== null;
                  const activeElsewhere = activeSet.has(uk);
                  const canAfford = Boolean(next && hud.ore >= next.ore && hud.gas >= next.gas);
                  cells.push({
                    key: `upg-${uk}`,
                    label,
                    sub: activeElsewhere ? 'BUSY' : next ? `+${next.level}` : 'MAX',
                    icon,
                    disabled: !next || busy || activeElsewhere || !canAfford,
                    testId: `grid-upg-${uk}`,
                    onClick: () => onStartUpgrade(sb.id, uk),
                  });
                });
              }
              if (sb.kind === 'advResearch') {
                const activeSet = new Set(hud.activeResearchKinds);
                SPECIAL_RESEARCH_ORDER.forEach((rk) => {
                  const sp = SPECIAL_RESEARCH_SPECS[rk];
                  const unlocked = hud.unlockedSpecials[rk];
                  const busy = sb.researchKind !== null;
                  const activeElsewhere = activeSet.has(rk);
                  const canAfford = hud.ore >= sp.ore && hud.gas >= sp.gas;
                  cells.push({
                    key: `adv-${rk}`,
                    label: sp.shortLabel,
                    sub: unlocked ? 'DONE' : activeElsewhere ? 'BUSY' : `${sp.ore}/${sp.gas}`,
                    hotkey: sp.hotkey,
                    icon: <UnitSilhouette kind={sp.unitKind} accent={sp.accent} faction={faction} className="w-5 h-5" />,
                    disabled: unlocked || busy || activeElsewhere || !canAfford,
                    testId: `grid-adv-${rk}`,
                    onClick: () => onStartUpgrade(sb.id, rk),
                  });
                });
              }
              if (sb.kind === 'sat') {
                cells.push({
                  key: 'scan',
                  label: sb.scanCooldown > 0.1 ? `${Math.ceil(sb.scanCooldown)}s` : 'Scan',
                  icon: <Radar className="w-4 h-4 text-cyan-300" />,
                  active: orderMode === 'satScan',
                  disabled: sb.scanCooldown > 0.1,
                  onClick: () => onSetOrderMode(orderMode === 'satScan' ? 'smart' : 'satScan'),
                });
              }
              cells.push({
                key: 'clear',
                label: 'Clear',
                hotkey: 'Esc',
                icon: <X className="w-4 h-4 text-slate-300" />,
                onClick: onClearSelection,
              });
            } else {
              // No selection: quick tactical macro grid
              cells.push(
                {
                  key: 'base',
                  label: 'Base',
                  hotkey: 'SPC',
                  icon: <Home className="w-4 h-4 text-sky-300" />,
                  onClick: onCenterBase,
                },
                {
                  key: 'army',
                  label: 'Army',
                  hotkey: 'F2',
                  icon: <Swords className="w-4 h-4 text-red-300" />,
                  onClick: onSelectAllCombat,
                },
                {
                  key: 'idle',
                  label: 'Idle',
                  sub: String(hud.idleWorkerCount),
                  hotkey: 'TAB',
                  icon: <IdleWorkerIcon className="w-5 h-5" active={hud.idleWorkerCount > 0} />,
                  onClick: onSelectIdleWorker,
                },
                {
                  key: 'fac',
                  label: 'FAC',
                  sub: hud.factoryCount > 0 ? String(hud.factoryCount) : undefined,
                  icon: <Factory className="w-4 h-4 text-blue-300" />,
                  onClick: onSelectAllFactories,
                },
                {
                  key: 'box',
                  label: 'Select',
                  icon: <MousePointer2 className="w-4 h-4 text-sky-200" />,
                  active: orderMode === 'boxSelect',
                  onClick: () => onSetOrderMode(orderMode === 'boxSelect' ? 'smart' : 'boxSelect'),
                },
                {
                  key: 'map',
                  label: 'Map',
                  icon: <MapIcon className="w-4 h-4 text-slate-200" />,
                  active: showMinimap,
                  onClick: onToggleMinimap,
                },
                {
                  key: 'auto',
                  label: 'AutoFix',
                  icon: <Wrench className={`w-4 h-4 ${hud.autoRepairEnabled ? 'text-emerald-300' : 'text-slate-400'}`} />,
                  active: hud.autoRepairEnabled,
                  onClick: onToggleAutoRepair,
                },
                {
                  key: 'mute',
                  label: muted ? 'Muted' : 'Audio',
                  hotkey: 'N',
                  icon: muted ? <VolumeX className="w-4 h-4 text-red-300" /> : <Volume2 className="w-4 h-4 text-slate-200" />,
                  onClick: onToggleMute,
                },
                {
                  key: 'pause',
                  label: 'Pause',
                  hotkey: 'P',
                  icon: <Pause className="w-4 h-4 text-slate-200" />,
                  onClick: onTogglePause,
                }
              );
            }

            // Guarantee exactly 9 equally sized squares in the 3×3 container
            const padded: Array<GridCell | null> = cells.slice(0, 9);
            while (padded.length < 9) padded.push(null);

            return (
              <div
                data-testid="command-grid-panel"
                className="console-bevel-right relative rounded-t-2xl rounded-br-2xl rounded-bl-none p-1.5 sm:p-2 w-[176px] sm:w-[214px] -ml-px"
              >
                {/* Sculpted metallic bridge masking the lower seam flush from bar top highlight to bottom bevel */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -left-[4px] bottom-[1px] h-[106px] sm:h-[134px] w-[7px] bg-gradient-to-b from-[#343e4c] via-[#1c232d] to-[#12171f]"
                />
                <div className="console-well rounded-xl p-1 sm:p-1.5">
                  <div className="grid grid-cols-3 gap-1 sm:gap-1.5">
                    {padded.map((cell, idx) =>
                      cell ? (
                        <button
                          key={cell.key}
                          type="button"
                          data-testid={cell.testId}
                          disabled={cell.disabled}
                          onClick={cell.onClick}
                          className={`hud-btn relative aspect-square rounded-lg flex flex-col items-center justify-center p-0.5 leading-none transition-colors disabled:opacity-40 ${
                            cell.active
                              ? 'console-btn-3d-active text-white'
                              : cell.tone
                                ? `${cell.tone} border shadow-inner text-slate-100`
                                : 'console-btn-3d text-slate-100'
                          }`}
                        >
                          {cell.hotkey && (
                            <span className="absolute top-0.5 right-1 text-[7px] sm:text-[8px] font-mono text-slate-300/90 uppercase pointer-events-none">
                              {cell.hotkey}
                            </span>
                          )}
                          <div className="flex items-center justify-center scale-[1.08]">{cell.icon}</div>
                          <span className="text-[9.5px] sm:text-[10.5px] font-bold text-white mt-0.5 truncate max-w-full">
                            {cell.label}
                          </span>
                          {cell.sub && (
                            <span className="text-[7px] sm:text-[8px] font-mono tabular-nums text-amber-200 leading-none mt-px">
                              {cell.sub}
                            </span>
                          )}
                        </button>
                      ) : (
                        <div
                          key={`empty-${idx}`}
                          className="aspect-square rounded-lg border border-white/5 bg-black/45 shadow-inner"
                          aria-hidden="true"
                        />
                      )
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
          </div>
        </div>
      </div>
    </div>
  );
}

export function buildHudSnapshot(
  state: GameState,
  faction: FactionId,
  selectedUnitIds: Set<number>,
  selectedBuildingId: number | null,
  groups: [Set<number>, Set<number>, Set<number>],
  activeBuildKind: BuildingKind | null,
  selectedBuildingIds?: Set<number>
): HudSnapshot {
  const player = state.players[faction];
  const selectedUnits: HudSnapshot['selectedUnits'] = [];
  for (const u of state.units) {
    if (selectedUnitIds.has(u.id) && u.faction === faction) {
      selectedUnits.push({
        id: u.id,
        kind: u.kind,
        hp: u.hp,
        maxHp: u.maxHp,
        order: u.order,
        carryKind: u.carryKind,
        truckMode: u.truckMode,
        truckLoads: u.truckLoads,
        truckOre: u.truckOre,
        truckGas: u.truckGas,
        siegeMode: u.siegeMode,
        cargoUsed: getTransportCargoUsed(u),
        cargoCount: u.cargoUnits?.length ?? 0,
        specialTimer: u.specialTimer,
        specialCooldown: u.specialCooldown,
        kills: u.kills ?? 0,
      });
    }
  }
  const idleWorkerCount = state.units.filter(
    (u) => u.faction === faction && u.kind === 'worker' && u.order === 'idle'
  ).length;
  const factoryCount = state.buildings.filter(
    (b) => b.faction === faction && b.kind === 'factory' && b.complete
  ).length;
  const productionBuildingCount = state.buildings.filter(
    (b) => b.faction === faction && isProductionBuildingKind(b.kind) && b.complete
  ).length;
  const researchBuildingCount = state.buildings.filter(
    (b) => b.faction === faction && isResearchBuildingKind(b.kind) && b.complete
  ).length;
  const hasResearch = state.buildings.some(
    (b) => b.faction === faction && b.kind === 'research' && b.complete
  );
  const hasAdvResearch = state.buildings.some(
    (b) => b.faction === faction && b.kind === 'advResearch' && b.complete
  );
  const activeResearchKinds = Array.from(getActiveResearchKinds(state, faction));

  const bldgIdsArr: number[] = [];
  if (selectedBuildingIds && selectedBuildingIds.size > 0) {
    for (const id of selectedBuildingIds) {
      if (state.buildings.some((b) => b.id === id && b.faction === faction)) {
        bldgIdsArr.push(id);
      }
    }
  } else if (
    selectedBuildingId !== null &&
    state.buildings.some((b) => b.id === selectedBuildingId && b.faction === faction)
  ) {
    bldgIdsArr.push(selectedBuildingId);
  }
  const primaryId = bldgIdsArr[0] ?? null;
  const sb: Building | undefined =
    primaryId !== null
      ? state.buildings.find((b) => b.id === primaryId && b.faction === faction)
      : undefined;
  const aliveIds = new Set(state.units.filter((u) => u.faction === faction).map((u) => u.id));
  const groupCounts: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    let c = 0;
    for (const id of groups[i]) if (aliveIds.has(id)) c++;
    groupCounts[i] = c;
  }
  return {
    ore: Math.round(player.ore),
    gas: Math.round(player.gas),
    supplyUsed: player.supplyUsed,
    supplyCap: player.supplyCap,
    time: state.time,
    attackLevel: player.attackLevel,
    defenseLevel: player.defenseLevel,
    airAttackLevel: player.airAttackLevel,
    airDefenseLevel: player.airDefenseLevel,
    idleWorkerCount,
    factoryCount,
    productionBuildingCount,
    researchBuildingCount,
    selectedUnits,
    selectedBuilding: sb
      ? {
          id: sb.id,
          kind: sb.kind,
          hp: sb.hp,
          maxHp: sb.maxHp,
          complete: sb.complete,
          buildProgress: sb.buildProgress,
          queue: sb.queue.map((q) => ({ ...q })),
          researchKind: sb.researchKind,
          researchLevel: sb.researchLevel,
          researchProgress: sb.researchProgress,
          researchDuration: sb.researchDuration,
          scanCooldown: sb.scanCooldown,
          kills: sb.kills ?? 0,
        }
      : null,
    selectedBuildingIds: bldgIdsArr,
    selectedBuildingCount: bldgIdsArr.length,
    groupCounts,
    activeBuildKind,
    autoRepairEnabled: player.autoRepairEnabled,
    hasFactory: factoryCount > 0,
    hasResearch,
    hasAdvResearch,
    activeResearchKinds,
    unlockedSpecials: { ...player.unlockedSpecials },
  };
}
export { TRANSPORT_CARGO_CAPACITY };
