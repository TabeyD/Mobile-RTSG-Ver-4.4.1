import {
  applyCommand,
  canPlaceBuilding,
  countAssignedGatherers,
  findBestUnderSaturatedResource,
  isPointVisibleToFaction,
} from './sim';
import {
  BUILDING_SPECS,
  BuildingKind,
  Difficulty,
  FactionId,
  FxEvent,
  GameState,
  MAX_SUPPLY_CAP,
  SPECIAL_RESEARCH_ORDER,
  SPECIAL_RESEARCH_SPECS,
  UNIT_SPECS,
  UPGRADE_LEVEL_SPECS,
  UPGRADE_MAX_LEVEL,
  UpgradeKind,
  getActiveResearchKinds,
  getMaxWorkersForResource,
} from './types';
import { getMapById, MapBaseSite } from './maps';

export interface KnownEnemyBuilding {
  id: number;
  x: number;
  y: number;
  kind: BuildingKind;
}

export interface AiProfile {
  decisionInterval: number;
  maxBases: number;
  /** Fraction of optimal ore+gas saturation to target per owned base */
  workerSaturationRatio: number;
  hardWorkerCap: number;
  maxGasWorkersPerVent: number;
  /** Whether AI actively transfers idle/excess workers directly to newly completed expansions */
  transferWorkersToExpos: boolean;
  /** Minimum fraction of current base saturation before expanding (unless rich surplus) */
  expandSaturationThreshold: number;
  expandCooldown: number;
  expandEarliestTime: number;
  expandSurplusOre: number;
  maxFactories: number;
  factoriesPerBase: number;
  buildResearch: boolean;
  maxUpgradeLevel: number;
  buildAdvResearch: boolean;
  researchAbilities: boolean;
  buildHeliport: boolean;
  maxHeliports: number;
  targetDrones: number;
  buildSat: boolean;
  maxTurretsPerBase: number;
  maxAaPerBase: number;
  minWaveSize: number;
  waveInterval: number;
  firstWaveTime: number;
  /** Dedicated fast run-by raids harassing enemy workers & outer bases */
  enableRunBys: boolean;
  runByInterval: number;
  runBySize: number;
}

export const AI_PROFILES: Record<Difficulty, AiProfile> = {
  easy: {
    decisionInterval: 2.4,
    maxBases: 1,
    workerSaturationRatio: 0.45,
    hardWorkerCap: 12,
    maxGasWorkersPerVent: 1,
    transferWorkersToExpos: false,
    expandSaturationThreshold: 1.0,
    expandCooldown: 95,
    expandEarliestTime: 180,
    expandSurplusOre: 9999,
    maxFactories: 1,
    factoriesPerBase: 1,
    buildResearch: false,
    maxUpgradeLevel: 0,
    buildAdvResearch: false,
    researchAbilities: false,
    buildHeliport: false,
    maxHeliports: 0,
    targetDrones: 0,
    buildSat: false,
    maxTurretsPerBase: 1,
    maxAaPerBase: 0,
    minWaveSize: 5,
    waveInterval: 58,
    firstWaveTime: 72,
    enableRunBys: false,
    runByInterval: 999,
    runBySize: 0,
  },
  normal: {
    decisionInterval: 0.95,
    maxBases: 4,
    workerSaturationRatio: 1.0,
    hardWorkerCap: 56,
    maxGasWorkersPerVent: 2,
    transferWorkersToExpos: true,
    expandSaturationThreshold: 0.85,
    expandCooldown: 24,
    expandEarliestTime: 22,
    expandSurplusOre: 180,
    maxFactories: 4,
    factoriesPerBase: 1.5,
    buildResearch: true,
    maxUpgradeLevel: UPGRADE_MAX_LEVEL,
    buildAdvResearch: true,
    researchAbilities: true,
    buildHeliport: true,
    maxHeliports: 1,
    targetDrones: 3,
    buildSat: true,
    maxTurretsPerBase: 2,
    maxAaPerBase: 1,
    minWaveSize: 6,
    waveInterval: 30,
    firstWaveTime: 40,
    enableRunBys: true,
    runByInterval: 46,
    runBySize: 2,
  },
  hard: {
    decisionInterval: 0.48,
    maxBases: 7,
    workerSaturationRatio: 1.0,
    hardWorkerCap: 88,
    maxGasWorkersPerVent: 2,
    transferWorkersToExpos: true,
    expandSaturationThreshold: 0.82,
    expandCooldown: 12,
    expandEarliestTime: 10,
    expandSurplusOre: 90,
    maxFactories: 6,
    factoriesPerBase: 2,
    buildResearch: true,
    maxUpgradeLevel: UPGRADE_MAX_LEVEL,
    buildAdvResearch: true,
    researchAbilities: true,
    buildHeliport: true,
    maxHeliports: 2,
    targetDrones: 4,
    buildSat: true,
    maxTurretsPerBase: 2,
    maxAaPerBase: 1,
    minWaveSize: 8,
    waveInterval: 22,
    firstWaveTime: 26,
    enableRunBys: true,
    runByInterval: 24,
    runBySize: 3,
  },
};

export interface AiMemory {
  nextDecisionTime: number;
  waveNumber: number;
  nextWaveTime: number;
  nextRunByTime: number;
  nextExpandTime: number;
  nextScanTime: number;
  scoutedSites: Set<number>;
  knownEnemyBuildings: Map<number, KnownEnemyBuilding>;
  enemyBasePos: { x: number; y: number } | null;
  activeScoutId: number | null;
  scoutTargetSiteId: number | null;
  nextDefenseTime?: number;
  lastDefensePos?: { x: number; y: number } | null;
}

export function createAiMemory(difficulty: Difficulty): AiMemory {
  const p = AI_PROFILES[difficulty];
  return {
    nextDecisionTime: difficulty === 'easy' ? 1.2 : difficulty === 'normal' ? 0.6 : 0.3,
    waveNumber: 0,
    nextWaveTime: p.firstWaveTime,
    nextRunByTime: difficulty === 'hard' ? 28 : 54,
    nextExpandTime: p.expandEarliestTime,
    nextScanTime: 10,
    scoutedSites: new Set<number>(),
    knownEnemyBuildings: new Map<number, KnownEnemyBuilding>(),
    enemyBasePos: null,
    activeScoutId: null,
    scoutTargetSiteId: null,
    nextDefenseTime: 0,
    lastDefensePos: null,
  };
}

function updateVisionMemory(
  state: GameState,
  faction: FactionId,
  memory: AiMemory
): void {
  const map = getMapById(state.mapId);
  // Record any base sites that are currently visually observed
  for (const site of map.baseSites) {
    if (isPointVisibleToFaction(state, faction, site.x, site.y)) {
      memory.scoutedSites.add(site.id);
    }
  }

  // Record visually confirmed enemy buildings from ANY opposing faction (zero maphack!)
  for (const b of state.buildings) {
    if (b.faction === faction) continue;
    if (isPointVisibleToFaction(state, faction, b.x, b.y)) {
      memory.knownEnemyBuildings.set(b.id, {
        id: b.id,
        x: b.x,
        y: b.y,
        kind: b.kind,
      });
    }
  }

  // Remove remembered enemy buildings if their location is now visible and they are gone
  for (const [id, info] of memory.knownEnemyBuildings.entries()) {
    if (isPointVisibleToFaction(state, faction, info.x, info.y)) {
      const stillThere = state.buildings.some((b) => b.id === id && b.faction !== faction);
      if (!stillThere) {
        memory.knownEnemyBuildings.delete(id);
      }
    }
  }

  // Pick enemyBasePos strictly from visually confirmed enemy buildings (prefer Command Center)
  let bestEnemyCmd: KnownEnemyBuilding | null = null;
  let fallbackEnemy: KnownEnemyBuilding | null = null;
  for (const info of memory.knownEnemyBuildings.values()) {
    if (!fallbackEnemy) fallbackEnemy = info;
    if (info.kind === 'command') {
      bestEnemyCmd = info;
      break;
    }
  }
  const chosen = bestEnemyCmd ?? fallbackEnemy;
  memory.enemyBasePos = chosen ? { x: chosen.x, y: chosen.y } : null;
}

function getNextUnscoutedSite(
  state: GameState,
  faction: FactionId,
  memory: AiMemory,
  refX: number,
  refY: number
): MapBaseSite | null {
  const map = getMapById(state.mapId);
  // Always scout unscouted corner starts first to find the opponent!
  const unscoutedCorners = map.cornerStarts.filter((s) => !memory.scoutedSites.has(s.id));
  if (unscoutedCorners.length > 0 && !memory.enemyBasePos) {
    return unscoutedCorners.sort(
      (a, b) => Math.hypot(a.x - refX, a.y - refY) - Math.hypot(b.x - refX, b.y - refY)
    )[0];
  }
  // Then scout all remaining expansion sites across the map (closest first)
  const unscoutedAll = map.baseSites.filter((s) => !memory.scoutedSites.has(s.id));
  if (unscoutedAll.length > 0) {
    return unscoutedAll.sort(
      (a, b) => Math.hypot(a.x - refX, a.y - refY) - Math.hypot(b.x - refX, b.y - refY)
    )[0];
  }
  // If everything has been scouted once and enemy is still unlocated, re-check non-owned corners
  if (!memory.enemyBasePos) {
    const candidateCorners = map.cornerStarts.filter(
      (s) =>
        !state.buildings.some(
          (b) => b.faction === faction && b.kind === 'command' && Math.hypot(b.x - s.x, b.y - s.y) < 360
        )
    );
    if (candidateCorners.length > 0) {
      return candidateCorners[Math.floor(state.time * 0.1) % candidateCorners.length];
    }
  }
  return null;
}

/**
 * Picks the nearest known enemy Command Center (preferring outer/exposed expos for run-bys).
 */
function pickRunByTarget(
  memory: AiMemory,
  myCmdX: number,
  myCmdY: number
): { x: number; y: number } | null {
  const enemyCcs = [...memory.knownEnemyBuildings.values()].filter((b) => b.kind === 'command');
  if (enemyCcs.length === 0) return memory.enemyBasePos;
  // Prefer the enemy expansion closest to us (easiest to catch workers!)
  enemyCcs.sort(
    (a, b) => Math.hypot(a.x - myCmdX, a.y - myCmdY) - Math.hypot(b.x - myCmdX, b.y - myCmdY)
  );
  return { x: enemyCcs[0].x, y: enemyCcs[0].y };
}

export function runAiTick(
  state: GameState,
  faction: FactionId,
  difficulty: Difficulty,
  memory: AiMemory,
  events: FxEvent[] = []
): void {
  if (state.finished) return;
  if (state.time < memory.nextDecisionTime) return;

  const profile = AI_PROFILES[difficulty];
  memory.nextDecisionTime = state.time + profile.decisionInterval;

  // Strictly update AI vision & scouting memory (no maphack!)
  updateVisionMemory(state, faction, memory);

  const player = state.players[faction];
  if (!player) return;
  const myUnits = state.units.filter((u) => u.faction === faction);
  const myWorkers = myUnits.filter((u) => u.kind === 'worker');
  const myDrones = myUnits.filter((u) => u.kind === 'drone');
  const myBuggies = myUnits.filter((u) => u.kind === 'buggy');
  const myCombat = myUnits.filter((u) => u.kind !== 'worker' && u.kind !== 'drone');
  const myBuildings = state.buildings.filter((b) => b.faction === faction);
  const myCcs = myBuildings.filter((b) => b.kind === 'command' && b.complete);
  const allMyCcs = myBuildings.filter((b) => b.kind === 'command');
  const myCmd = myCcs[0];
  const myFactories = myBuildings.filter((b) => b.kind === 'factory' && b.complete);
  const myHeliports = myBuildings.filter((b) => b.kind === 'heliport' && b.complete);
  const myResearchBuildings = myBuildings.filter((b) => b.kind === 'research' && b.complete);
  const myResearch = myResearchBuildings.find((b) => !b.researchKind);
  const myAdvResearchBuildings = myBuildings.filter((b) => b.kind === 'advResearch' && b.complete);
  const myAdvResearch = myAdvResearchBuildings.find((b) => !b.researchKind);
  const activeResearch = getActiveResearchKinds(state, faction);
  const mySats = myBuildings.filter((b) => b.kind === 'sat' && b.complete);
  const unfinished = myBuildings.filter((b) => !b.complete);
  const unfinishedNonCc = unfinished.find((b) => b.kind !== 'command');

  // Keep unfinished structures actively being constructed by a worker
  for (const b of unfinished) {
    const hasBuilder = myWorkers.some(
      (w) => w.order === 'build' && w.targetId === b.id
    );
    if (!hasBuilder && myWorkers.length > 0) {
      const candidate =
        myWorkers
          .filter((w) => w.order === 'idle' || w.order === 'gather')
          .sort((a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y))[0] ??
        myWorkers[0];
      if (candidate) {
        applyCommand(state, faction, { type: 'repair', unitIds: [candidate.id], targetId: b.id }, events);
      }
    }
  }

  // 1. Compute optimal worker saturation near ALL owned Command Centers
  // (2 workers per 1-tile ore patch, 2 per gas vent -> ~10 ore + 4 gas = 14 optimal per base!)
  let optimalOreWorkers = 0;
  let optimalGasWorkers = 0;
  const nearNodeIds = new Set<number>();
  const underSatNodes: Array<{ id: number; kind: 'ore' | 'gas'; x: number; y: number; ccX: number; ccY: number; assigned: number; cap: number }> = [];

  for (const cc of myCcs) {
    for (const r of state.resources) {
      if (r.amount <= 0 || nearNodeIds.has(r.id)) continue;
      if (Math.hypot(r.x - cc.x, r.y - cc.y) <= 480) {
        nearNodeIds.add(r.id);
        const cap = r.kind === 'gas'
          ? Math.min(getMaxWorkersForResource(r.kind), profile.maxGasWorkersPerVent)
          : getMaxWorkersForResource(r.kind);
        if (r.kind === 'ore') optimalOreWorkers += cap;
        else optimalGasWorkers += cap;
        const assigned = countAssignedGatherers(state, r.id, faction);
        if (assigned < cap) {
          underSatNodes.push({ id: r.id, kind: r.kind, x: r.x, y: r.y, ccX: cc.x, ccY: cc.y, assigned, cap });
        }
      }
    }
  }
  const rawOptimalTotal = optimalOreWorkers + optimalGasWorkers;
  const totalOptimalWorkers = Math.max(
    difficulty === 'easy' ? 6 : 8,
    Math.round(rawOptimalTotal * profile.workerSaturationRatio)
  );

  // Count currently assigned ore vs gas workers
  let oreWorkers = 0;
  let gasWorkers = 0;
  for (const w of myWorkers) {
    if (w.order !== 'gather' && w.order !== 'returnResource') continue;
    const node = state.resources.find((r) => r.id === (w.order === 'gather' ? w.targetId : w.lastResourceId));
    if (node?.kind === 'ore') oreWorkers++;
    else if (node?.kind === 'gas') gasWorkers++;
  }

  // Rebalance idle workers, oversaturated workers, and (for Normal/Hard) pull workers to fresh expos!
  const gasRatioDivisor = difficulty === 'hard' ? 2.4 : difficulty === 'normal' ? 2.8 : 6;
  for (const w of myWorkers) {
    if (w.id === memory.activeScoutId && memory.scoutTargetSiteId !== null) {
      continue;
    }
    const targetNode =
      w.order === 'gather' && w.targetId !== null
        ? state.resources.find((r) => r.id === w.targetId)
        : undefined;
    const nodeCap = targetNode
      ? targetNode.kind === 'gas'
        ? Math.min(getMaxWorkersForResource(targetNode.kind), profile.maxGasWorkersPerVent)
        : getMaxWorkersForResource(targetNode.kind)
      : 0;
    const isOverSaturated =
      targetNode !== undefined &&
      countAssignedGatherers(state, targetNode.id, faction, w.id) >= nodeCap;

    // Also pull excess ore workers onto under-saturated gas vents on Normal/Hard so tech never stalls
    const wantMoreGas =
      profile.maxGasWorkersPerVent > 0 &&
      gasWorkers < optimalGasWorkers &&
      gasWorkers < Math.max(1, Math.floor((oreWorkers + 1) / gasRatioDivisor));
    const canStealForGas =
      difficulty !== 'easy' &&
      wantMoreGas &&
      w.order === 'gather' &&
      targetNode?.kind === 'ore';

    // Pull a few workers from saturated main base straight to newly completed under-saturated expos
    const isAtDepletedNode = w.order === 'gather' && (!targetNode || targetNode.amount <= 0);
    if (w.order !== 'idle' && !isOverSaturated && !isAtDepletedNode && !canStealForGas) continue;

    if (w.order === 'idle' && unfinishedNonCc) {
      applyCommand(state, faction, { type: 'repair', unitIds: [w.id], targetId: unfinishedNonCc.id }, events);
      continue;
    }

    const primaryKind: 'ore' | 'gas' = wantMoreGas ? 'gas' : 'ore';
    const fallbackKind: 'ore' | 'gas' = wantMoreGas ? 'ore' : 'gas';

    const targetRes =
      findBestUnderSaturatedResource(
        state,
        faction,
        primaryKind,
        w.x,
        w.y,
        primaryKind === 'gas' ? profile.maxGasWorkersPerVent : getMaxWorkersForResource(primaryKind),
        w.id
      ) ??
      findBestUnderSaturatedResource(
        state,
        faction,
        fallbackKind,
        w.x,
        w.y,
        fallbackKind === 'gas' ? profile.maxGasWorkersPerVent : getMaxWorkersForResource(fallbackKind),
        w.id
      );

    if (targetRes) {
      applyCommand(state, faction, { type: 'gather', unitIds: [w.id], resourceId: targetRes.id }, events);
      if (targetRes.kind === 'ore') oreWorkers++;
      else gasWorkers++;
    } else if (profile.transferWorkersToExpos && underSatNodes.length > 0) {
      const nextBest = underSatNodes.find((n) => n.assigned < n.cap);
      if (nextBest) {
        applyCommand(state, faction, { type: 'gather', unitIds: [w.id], resourceId: nextBest.id }, events);
        nextBest.assigned += 1;
        if (nextBest.kind === 'ore') oreWorkers++;
        else gasWorkers++;
      }
    }
  }

  // Hard/Normal: proactively ensure each owned CC with fresh gas vents fills them cleanly
  if (profile.transferWorkersToExpos && myCcs.length >= 2 && underSatNodes.length > 0) {
    const emptyExpoNode = underSatNodes.find((n) => n.assigned === 0);
    if (emptyExpoNode) {
      const donor = myWorkers.find(
        (w) =>
          w.id !== memory.activeScoutId &&
          w.order === 'gather' &&
          Math.hypot(w.x - emptyExpoNode.ccX, w.y - emptyExpoNode.ccY) > 650
      );
      if (donor) {
        applyCommand(state, faction, { type: 'gather', unitIds: [donor.id], resourceId: emptyExpoNode.id }, events);
      }
    }
  }

  // 2. Repair badly damaged completed buildings
  if (difficulty !== 'easy') {
    const damagedBldg = myBuildings.find((b) => b.complete && b.hp < b.maxHp * (difficulty === 'hard' ? 0.85 : 0.72));
    if (damagedBldg && myWorkers.length > 0) {
      const alreadyRepairing = myWorkers.some((w) => w.order === 'repair' && w.targetId === damagedBldg.id);
      if (!alreadyRepairing) {
        const repairer = myWorkers.find((w) => w.order === 'idle' || w.order === 'gather');
        if (repairer) {
          applyCommand(state, faction, { type: 'repair', unitIds: [repairer.id], targetId: damagedBldg.id }, events);
        }
      }
    }
  }

  if (!myCmd) return;

  // 3. Scouting: always send a scout to locate enemy corner first, then all expansion sites!
  const scoutCandidates = [...myDrones, ...myBuggies];
  let scout = myUnits.find((u) => u.id === memory.activeScoutId) ?? null;
  if (!scout) {
    scout = scoutCandidates.find((u) => u.order === 'idle') ?? scoutCandidates[0] ?? null;
    // Early-game fallback: send 1 worker to scout corner starts (Normal/Hard) if no fast unit exists yet
    if (!scout && !memory.enemyBasePos && myCombat.length > 0) {
      scout = myCombat[0];
    } else if (!scout && difficulty !== 'easy' && !memory.enemyBasePos && state.time > 6 && myWorkers.length >= 4) {
      scout = myWorkers.find((w) => w.order === 'idle') ?? myWorkers[myWorkers.length - 1];
    }
    memory.activeScoutId = scout ? scout.id : null;
  }

  if (scout) {
    const map = getMapById(state.mapId);
    const targetSite = memory.scoutTargetSiteId !== null
      ? map.baseSites.find((s) => s.id === memory.scoutTargetSiteId) ?? null
      : null;
    const arrivedOrScouted =
      !targetSite ||
      memory.scoutedSites.has(targetSite.id) ||
      Math.hypot(scout.x - targetSite.x, scout.y - targetSite.y) < 160;

    if (arrivedOrScouted) {
      const nextSite = getNextUnscoutedSite(state, faction, memory, scout.x, scout.y);
      if (nextSite) {
        memory.scoutTargetSiteId = nextSite.id;
        applyCommand(
          state,
          faction,
          { type: 'move', unitIds: [scout.id], x: nextSite.x, y: nextSite.y },
          events
        );
      } else {
        memory.scoutTargetSiteId = null;
        if (scout.kind === 'worker') {
          memory.activeScoutId = null;
          const res = findBestUnderSaturatedResource(state, faction, 'ore', scout.x, scout.y, getMaxWorkersForResource('ore'), scout.id);
          if (res) {
            applyCommand(state, faction, { type: 'gather', unitIds: [scout.id], resourceId: res.id }, events);
          }
        }
      }
    } else if (scout.order === 'idle') {
      applyCommand(
        state,
        faction,
        { type: 'move', unitIds: [scout.id], x: targetSite.x, y: targetSite.y },
        events
      );
    }
  }

  // Send extra drones to scout unscouted expansion sites in parallel
  for (const drone of myDrones) {
    if (drone.id === memory.activeScoutId) continue;
    if (drone.order !== 'idle') continue;
    const nextSite = getNextUnscoutedSite(state, faction, memory, drone.x, drone.y);
    if (nextSite) {
      applyCommand(state, faction, { type: 'move', unitIds: [drone.id], x: nextSite.x, y: nextSite.y }, events);
    }
  }

  // 4. Continuously train workers from ALL Command Centers up to optimal saturation (+ expansion buffer on Normal/Hard)
  const expansionBuffer = difficulty === 'hard' ? 6 : difficulty === 'normal' ? 4 : 0;
  const desiredWorkers = Math.min(profile.hardWorkerCap, totalOptimalWorkers + expansionBuffer);
  for (const cc of myCcs) {
    if (
      myWorkers.length < desiredWorkers &&
      cc.queue.length < (difficulty === 'hard' ? 3 : 2) &&
      player.ore >= UNIT_SPECS.worker.costOre &&
      player.supplyUsed + UNIT_SPECS.worker.supply <= player.supplyCap
    ) {
      applyCommand(state, faction, { type: 'train', buildingId: cc.id, kind: 'worker' }, events);
    }
  }

  // Helper to place a structure near a given CC (defaults to main CC)
  const tryBuildNear = (
    kind: BuildingKind,
    anchor = myCmd
  ): boolean => {
    const spec = BUILDING_SPECS[kind];
    if (player.ore < spec.costOre || player.gas < spec.costGas) return false;
    const builder =
      myWorkers.find((w) => w.id !== memory.activeScoutId && w.order === 'idle') ??
      myWorkers.find((w) => w.id !== memory.activeScoutId && w.order === 'gather') ??
      myWorkers[0];
    if (!builder) return false;

    const toCenterX = Math.sign(state.width / 2 - anchor.x) || 1;
    const toCenterY = Math.sign(state.height / 2 - anchor.y) || 1;
    for (let ring = 0; ring < 3; ring++) {
      for (let attempt = 0; attempt < 18; attempt++) {
        const ang = (attempt / 18) * Math.PI * 2;
        const rad = BUILDING_SPECS.command.radius + spec.radius + 42 + ring * 82;
        const bx = anchor.x + Math.cos(ang) * rad + toCenterX * 18;
        const by = anchor.y + Math.sin(ang) * rad + toCenterY * 18;
        if (canPlaceBuilding(state, kind, bx, by)) {
          return applyCommand(state, faction, { type: 'build', unitIds: [builder.id], kind, x: bx, y: by }, events);
        }
      }
    }
    return false;
  };

  // 5. Expand to the NEXT CLOSEST unoccupied, scouted ore/gas site once approaching optimal saturation (or rich surplus)
  const nearSaturation = myWorkers.length >= Math.floor(totalOptimalWorkers * profile.expandSaturationThreshold);
  const hasOreSurplus = player.ore >= BUILDING_SPECS.command.costOre + profile.expandSurplusOre;
  const buildingCcAlready = allMyCcs.some((c) => !c.complete);
  if (
    allMyCcs.length < profile.maxBases &&
    !buildingCcAlready &&
    state.time >= memory.nextExpandTime &&
    (nearSaturation || hasOreSurplus) &&
    player.ore >= BUILDING_SPECS.command.costOre
  ) {
    const candidates = getMapById(state.mapId).baseSites.filter((site) => {
      if (!memory.scoutedSites.has(site.id)) return false;
      const ownedHere = state.buildings.some(
        (b) => b.faction === faction && b.kind === 'command' && Math.hypot(b.x - site.x, b.y - site.y) < 360
      );
      if (ownedHere) return false;
      const enemyHere = [...memory.knownEnemyBuildings.values()].some(
        (eb) => Math.hypot(eb.x - site.x, eb.y - site.y) < 420
      );
      if (enemyHere) return false;
      const hasOreLeft = state.resources.some(
        (r) => r.amount > 0 && r.kind === 'ore' && Math.hypot(r.x - site.x, r.y - site.y) < 460
      );
      return hasOreLeft;
    }).sort(
      (a, b) => Math.hypot(a.x - myCmd.x, a.y - myCmd.y) - Math.hypot(b.x - myCmd.x, b.y - myCmd.y)
    );

    const expSite = candidates[0];
    if (expSite && canPlaceBuilding(state, 'command', expSite.x, expSite.y)) {
      const builder =
        myWorkers.find((w) => w.id !== memory.activeScoutId && w.order === 'idle') ??
        myWorkers.find((w) => w.id !== memory.activeScoutId && w.order === 'gather');
      if (builder) {
        if (applyCommand(state, faction, { type: 'build', unitIds: [builder.id], kind: 'command', x: expSite.x, y: expSite.y }, events)) {
          memory.nextExpandTime = state.time + profile.expandCooldown;
        }
      }
    }
  }

  // 6. Build Supply Depots proactively ahead of supply cap (scaling cleanly up to 400!)
  const depotBuildingInProgress = unfinished.some((b) => b.kind === 'depot');
  const supplyHeadroom = player.supplyCap - player.supplyUsed;
  const supplyBuffer =
    difficulty === 'hard'
      ? (player.supplyCap >= 80 ? 20 : player.supplyCap >= 40 ? 12 : 7)
      : player.supplyCap >= 80
        ? 14
        : player.supplyCap >= 40
          ? 8
          : 5;
  if (
    player.supplyCap < MAX_SUPPLY_CAP &&
    supplyHeadroom <= supplyBuffer &&
    !depotBuildingInProgress
  ) {
    tryBuildNear('depot', myCcs[myCcs.length - 1]);
  }

  // 7. Production facilities & full tech tree scaled strictly by difficulty profile
  const extraIncomeFac = difficulty === 'hard' && player.ore >= 520 ? 1 : 0;
  const targetFactories = Math.min(
    profile.maxFactories,
    Math.max(1, Math.floor(allMyCcs.length * profile.factoriesPerBase) + (state.time > 45 ? 1 : 0) + extraIncomeFac)
  );
  const totalFactories = myBuildings.filter((b) => b.kind === 'factory').length;
  const totalResearch = myBuildings.filter((b) => b.kind === 'research').length;
  const totalAdvResearch = myBuildings.filter((b) => b.kind === 'advResearch').length;
  const totalHeliports = myBuildings.filter((b) => b.kind === 'heliport').length;
  const totalSats = myBuildings.filter((b) => b.kind === 'sat').length;
  const totalTurrets = myBuildings.filter((b) => b.kind === 'turret').length;
  const totalAa = myBuildings.filter((b) => b.kind === 'aa').length;

  // Hard AI allows parallel building of a CC + factory/tech without freezing macro
  const maxConcurrentNonCc = difficulty === 'hard' && myWorkers.length >= 16 ? 2 : 1;
  const activeNonCcBuilds = unfinished.filter((b) => b.kind !== 'command').length;
  if (activeNonCcBuilds < maxConcurrentNonCc) {
    if (totalFactories < targetFactories && (totalFactories === 0 || difficulty !== 'easy')) {
      tryBuildNear('factory', myCcs[totalFactories % myCcs.length]);
    } else if (profile.buildResearch && totalResearch < 1 && state.time > (difficulty === 'hard' ? 14 : 22)) {
      tryBuildNear('research', myCmd);
    } else if (profile.buildAdvResearch && totalAdvResearch < 1 && myResearch && totalFactories >= 1 && state.time > (difficulty === 'hard' ? 22 : 34)) {
      tryBuildNear('advResearch', myCmd);
    } else if (profile.buildHeliport && totalHeliports < profile.maxHeliports && myResearch && totalFactories >= 1 && state.time > (difficulty === 'hard' ? 28 : 38)) {
      tryBuildNear('heliport', myCcs[totalHeliports % myCcs.length]);
    } else if (profile.buildSat && totalSats < 1 && totalResearch >= 1 && state.time > 42) {
      tryBuildNear('sat', myCmd);
    } else if (totalTurrets < Math.min(8, allMyCcs.length * profile.maxTurretsPerBase) && state.time > 24) {
      tryBuildNear('turret', myCcs[totalTurrets % myCcs.length]);
    } else if (profile.maxAaPerBase > 0 && totalAa < Math.min(5, allMyCcs.length * profile.maxAaPerBase) && state.time > 40) {
      tryBuildNear('aa', myCcs[totalAa % myCcs.length]);
    }
  }

  // 8. Continuously research Ground & Air upgrades (Level 1 -> 3 on Normal/Hard; skipped on Easy)
  // Respect global per-category lockout so multiple facilities never queue the same upgrade.
  if (profile.maxUpgradeLevel > 0 && myResearch && !myResearch.researchKind) {
    const candidates: Array<{ kind: UpgradeKind; lvl: number }> = [
      { kind: 'attack', lvl: player.attackLevel },
      { kind: 'defense', lvl: player.defenseLevel },
    ];
    if (myDrones.length > 0 || myHeliports.length > 0) {
      candidates.push({ kind: 'airDefense', lvl: player.airDefenseLevel });
    }
    const available = candidates
      .filter((c) => c.lvl < profile.maxUpgradeLevel && !activeResearch.has(c.kind))
      .sort((a, b) => a.lvl - b.lvl);
    const pick = available[0];
    if (pick) {
      const spec = UPGRADE_LEVEL_SPECS[pick.lvl];
      if (spec && player.ore >= spec.ore && player.gas >= spec.gas) {
        applyCommand(
          state,
          faction,
          { type: 'upgrade', buildingId: myResearch.id, upgrade: pick.kind },
          events
        );
        activeResearch.add(pick.kind);
      }
    }
  }

  // 8b. Research ALL unit special abilities at Advanced Research Center (Normal/Hard; skipped on Easy)
  if (profile.researchAbilities && myAdvResearch && !myAdvResearch.researchKind) {
    for (const rk of SPECIAL_RESEARCH_ORDER) {
      if (player.unlockedSpecials[rk] || activeResearch.has(rk)) continue;
      const sp = SPECIAL_RESEARCH_SPECS[rk];
      if (player.ore >= sp.ore && player.gas >= sp.gas) {
        applyCommand(
          state,
          faction,
          { type: 'upgrade', buildingId: myAdvResearch.id, upgrade: rk },
          events
        );
        activeResearch.add(rk);
        break;
      }
    }
  }

  // 9. Use SAT Scans on unscouted corners or suspected enemy bases
  if (profile.buildSat && mySats.length > 0 && state.time >= memory.nextScanTime) {
    const readySat = mySats.find((s) => s.scanCooldown <= 0);
    if (readySat) {
      const scanTarget =
        getNextUnscoutedSite(state, faction, memory, myCmd.x, myCmd.y) ??
        (memory.enemyBasePos ? { x: memory.enemyBasePos.x, y: memory.enemyBasePos.y } : null);
      if (scanTarget) {
        applyCommand(
          state,
          faction,
          { type: 'satScan', buildingId: readySat.id, x: scanTarget.x, y: scanTarget.y },
          events
        );
        memory.nextScanTime = state.time + (difficulty === 'hard' ? 12 : 18);
      }
    }
  }

  // 10. Train Recon Drones from Heliports (for scouting all corners & expansions)
  for (const hp of myHeliports) {
    if (
      myDrones.length < profile.targetDrones &&
      hp.queue.length < 1 &&
      player.ore >= UNIT_SPECS.drone.costOre &&
      player.gas >= UNIT_SPECS.drone.costGas &&
      player.supplyUsed + UNIT_SPECS.drone.supply <= player.supplyCap
    ) {
      applyCommand(state, faction, { type: 'train', buildingId: hp.id, kind: 'drone' }, events);
    }
  }

  // 11. Continuously train mixed assault units from every completed Factory
  const maxFacQueue = difficulty === 'hard' ? 3 : 2;
  for (const fac of myFactories) {
    if (fac.queue.length >= maxFacQueue) continue;
    const roll = Math.random();
    const siegeChance = difficulty === 'hard' ? 0.56 : 0.62;
    const tankChance = difficulty === 'hard' ? 0.2 : 0.24;
    if (
      difficulty !== 'easy' &&
      player.ore >= UNIT_SPECS.siege.costOre &&
      player.gas >= UNIT_SPECS.siege.costGas &&
      player.supplyUsed + UNIT_SPECS.siege.supply <= player.supplyCap &&
      roll > siegeChance
    ) {
      applyCommand(state, faction, { type: 'train', buildingId: fac.id, kind: 'siege' }, events);
    } else if (
      player.ore >= UNIT_SPECS.tank.costOre &&
      player.gas >= UNIT_SPECS.tank.costGas &&
      player.supplyUsed + UNIT_SPECS.tank.supply <= player.supplyCap &&
      roll > tankChance
    ) {
      applyCommand(state, faction, { type: 'train', buildingId: fac.id, kind: 'tank' }, events);
    } else if (
      player.ore >= UNIT_SPECS.buggy.costOre &&
      player.gas >= UNIT_SPECS.buggy.costGas &&
      player.supplyUsed + UNIT_SPECS.buggy.supply <= player.supplyCap
    ) {
      applyCommand(state, faction, { type: 'train', buildingId: fac.id, kind: 'buggy' }, events);
    }
  }

  // 12. Base defense: pull combat units to defend any owned Command Center under threat (throttled to avoid mass repaths)
  for (const cc of myCcs) {
    const threat = state.units.find(
      (u) => u.faction !== faction && Math.hypot(u.x - cc.x, u.y - cc.y) < 540
    );
    if (threat && myCombat.length > 0) {
      const movedFar =
        !memory.lastDefensePos ||
        Math.hypot(threat.x - memory.lastDefensePos.x, threat.y - memory.lastDefensePos.y) > 180;
      if (state.time >= (memory.nextDefenseTime ?? 0) || movedFar) {
        memory.nextDefenseTime = state.time + 2.2;
        memory.lastDefensePos = { x: threat.x, y: threat.y };
        applyCommand(
          state,
          faction,
          { type: 'attackMove', unitIds: myCombat.map((u) => u.id), x: threat.x, y: threat.y },
          events
        );
      }
      return;
    }
  }

  // 12b. Fast Run-By harassment targeting enemy worker lines / exposed expansions (Normal/Hard)
  if (
    profile.enableRunBys &&
    state.time >= memory.nextRunByTime &&
    myBuggies.length >= profile.runBySize &&
    memory.enemyBasePos
  ) {
    const target = pickRunByTarget(memory, myCmd.x, myCmd.y);
    if (target) {
      const raiders = myBuggies
        .filter((u) => u.id !== memory.activeScoutId)
        .slice(0, profile.runBySize)
        .map((u) => u.id);
      if (raiders.length >= profile.runBySize) {
        applyCommand(
          state,
          faction,
          { type: 'attackMove', unitIds: raiders, x: target.x, y: target.y },
          events
        );
        memory.nextRunByTime = state.time + profile.runByInterval;
      }
    }
  }

  // 13. Overwhelming combined-arms attack waves targeting VISUALLY CONFIRMED enemy bases (or hunting unscouted corners!)
  if (state.time >= memory.nextWaveTime && myCombat.length >= profile.minWaveSize) {
    memory.waveNumber += 1;
    memory.nextWaveTime = state.time + profile.waveInterval;

    const strikeTarget =
      memory.enemyBasePos ??
      getNextUnscoutedSite(state, faction, memory, myCmd.x, myCmd.y);

    if (strikeTarget) {
      applyCommand(
        state,
        faction,
        { type: 'attackMove', unitIds: myCombat.map((u) => u.id), x: strikeTarget.x, y: strikeTarget.y },
        events
      );
    }
  }
}
