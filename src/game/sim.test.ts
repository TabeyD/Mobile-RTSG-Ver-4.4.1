import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCommand,
  canPlaceBuilding,
  countActivelyMining,
  countAssignedGatherers,
  createInitialState,
  createMultiplayerState,
  getNearestExteriorPoint,
  getUnitEffectiveDamage,
  getUnitEffectiveRange,
  getUnitEffectiveSight,
  isMinerFloatingOrder,
  isPointBlockedByTree,
  isPointInRiver,
  isPointInWaterBlocked,
  isPointOnBridge,
  isPointTooCloseToResourceForCC,
  isUnitInTreeCover,
  isWorkerLockedBuilding,
  selectSameBuildingsInView,
  selectSameTypeInView,
  snapToGrid,
  spawnBuilding,
  spawnUnit,
  stepSimulation,
} from './sim';
import { createAiMemory, runAiTick } from './ai';
import {
  BASE_SITES,
  BRIDGE_HEIGHT,
  CENTER_BRIDGE_POS,
  CORNER_STARTS,
  GAS_PER_VENT,
  GAS_VENTS_PER_BASE,
  ORE_PATCHES_PER_BASE,
  ORE_PER_PATCH,
  P1_BASE,
  P2_BASE,
  ROAD_HALF_WIDTH,
  distToNearestRoad,
} from './mapLayout';
import {
  GRAND_FRONTIER_MAP,
  HIGHLAND_BASIN_MAP,
  getElevationAt,
  getMapById,
  isPointInCliffWall,
  isPointOnRamp,
  listMaps,
} from './maps';
import {
  clampMaxPlayers,
  countLobbyStats,
  createLobbySlots,
  findFirstOpenSlot,
  formatLobbyUptime,
  isValidDifficulty,
  isValidHostSlotMode,
  resizeLobbySlots,
  sanitizeCallsign,
  sanitizeChatText,
} from './lobbyRules';
import {
  buildWsUrl,
  createRelayMatchBundle,
  extractHostFromInput,
  sanitizeLanUrls,
} from './networkUtils';
import {
  AA_RELOAD_TIME,
  AA_SALVO_COUNT,
  AA_SPLASH_CENTER_RATIO,
  AA_SPLASH_EDGE_RATIO,
  AA_SPLASH_RADIUS,
  ALLY_ASSIST_RADIUS,
  APP_VERSION,
  BUGGY_SPECIAL_COOLDOWN,
  BUGGY_SPECIAL_DURATION,
  BUGGY_SPECIAL_RANGE_MULT,
  BUGGY_SPECIAL_SPEED_MULT,
  CC_MIN_RESOURCE_DIST,
  CC_VISION_RADIUS,
  EDGE_SCROLL_MARGIN,
  FOG_LINGER_SECONDS,
  FOLLOW_DISTANCE,
  BUILDING_SPECS,
  FxEvent,
  computeEdgeScrollVector,
  createLockedSpecials,
  getBuildCategoryItems,
  getBuildItemsForCategory,
  getBuildingRadialItems,
  getHealthTier,
  getOreDepletionStage,
  getRootRadialItems,
  getSpecialRadialItems,
  getSupplyUsedColor,
  getTargetLockAngle,
  getTargetLockOpacity,
  getMinimapAlertAlpha,
  shouldShowUnderAttackAlert,
  getUnitWeaponMeta,
  getHealthGradientColor,
  MINIMAP_ALERT_PEAK_ALPHA,
  MINIMAP_ALERT_TOTAL_MS,
  getUnitRole,
  isCombatUnit,
  isWorkerUnit,
  pickFeaturedUnit,
  pickMostDamaged,
  TARGET_LOCK_MAX_ALPHA,
  TARGET_LOCK_SPIN_SEC,
  TARGET_LOCK_TOTAL_SEC,
  WORKER_REPAIR_LEASH,
  IDLE_ENGAGE_RANGE_BONUS,
  MAX_QUEUE_SIZE,
  SPECIAL_RESEARCH_SPECS,
  MAX_SUPPLY_CAP,
  MAX_WORKERS_PER_NODE,
  MAX_WORKERS_PER_ORE_PILE,
  ORE_TILE_RADIUS,
  REPAIR_COST_RATIO,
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
  TANK_ARMOR_PER_DEF_LVL,
  TANK_SPECIAL_ARMOR_RATIO,
  TANK_SPECIAL_COOLDOWN,
  TANK_SPECIAL_DURATION,
  UNDER_ATTACK_RESPOND_RADIUS,
  UNIT_ATK_BONUS_PER_LVL,
  UNIT_DEF_BONUS_PER_LVL,
  UNIT_SPECS,
  UPGRADE_LEVEL_SPECS,
  WORKER_CARRY_CAPACITY,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './types';
import { findPath } from './pathing';

function advanceSeconds(state: ReturnType<typeof createInitialState>, seconds: number): void {
  const step = 0.05;
  const steps = Math.ceil(seconds / step);
  for (let i = 0; i < steps; i++) {
    stepSimulation(state, step);
  }
}

test('initial state spawns Central Command, 5 auto-mining workers, 0 attacking units, and ore/gas nodes per side', () => {
  const state = createInitialState('Alice', 'Bot');
  const p0Cmd = state.buildings.filter((b) => b.faction === 0 && b.kind === 'command');
  const p1Cmd = state.buildings.filter((b) => b.faction === 1 && b.kind === 'command');
  assert.equal(p0Cmd.length, 1);
  assert.equal(p1Cmd.length, 1);

  const p0Workers = state.units.filter((u) => u.faction === 0 && u.kind === 'worker');
  const p1Workers = state.units.filter((u) => u.faction === 1 && u.kind === 'worker');
  assert.equal(p0Workers.length, 5);
  assert.equal(p1Workers.length, 5);
  assert.equal(state.units.filter((u) => u.kind !== 'worker').length, 0);
  assert.ok(p0Workers.every((w) => w.order === 'gather'));
  assert.ok(p1Workers.every((w) => w.order === 'gather'));

  assert.ok(state.resources.some((r) => r.kind === 'ore' && r.amount > 0));
  assert.ok(state.resources.some((r) => r.kind === 'gas' && r.amount > 0));
});

test('worker mines metallic ore, changes carrying state, drops off at command, and reduces pile', () => {
  const state = createInitialState();
  const cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const ore = state.resources.find((r) => r.kind === 'ore')!;
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;
  // Stop other workers so we measure exact delta
  for (const u of state.units) {
    if (u.faction === 0 && u.kind === 'worker' && u.id !== worker.id) {
      applyCommand(state, 0, { type: 'stop', unitIds: [u.id] });
    }
  }
  const initialOre = state.players[0].ore;
  const initialPile = ore.amount;
  worker.x = ore.x + 25;
  worker.y = ore.y;
  ore.amount = WORKER_CARRY_CAPACITY; // test depletion right to 0 as well!

  applyCommand(state, 0, { type: 'gather', unitIds: [worker.id], resourceId: ore.id });
  advanceSeconds(state, 3.0);
  assert.equal(worker.carryKind, 'ore');
  assert.equal(worker.carryAmount, WORKER_CARRY_CAPACITY);
  assert.equal(ore.amount, 0);

  // Move close enough to verify return deposit
  worker.x = cmd.x - 20;
  worker.y = cmd.y;
  advanceSeconds(state, 0.5);
  assert.equal(state.players[0].ore, initialOre + WORKER_CARRY_CAPACITY);
  assert.equal(worker.carryKind, null);
  assert.equal(initialPile > ore.amount, true);
});

test('worker mines natural gas vent and deposits gas into player pool', () => {
  const state = createInitialState();
  const cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const gas = state.resources.find((r) => r.kind === 'gas')!;
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;
  const startGas = state.players[0].gas;
  const startVent = gas.amount;

  worker.x = gas.x + 20;
  worker.y = gas.y;
  applyCommand(state, 0, { type: 'gather', unitIds: [worker.id], resourceId: gas.id });
  advanceSeconds(state, 3.0);
  assert.equal(worker.carryKind, 'gas');
  assert.equal(gas.amount, startVent - WORKER_CARRY_CAPACITY);

  worker.x = cmd.x;
  worker.y = cmd.y + 30;
  advanceSeconds(state, 0.5);
  assert.equal(state.players[0].gas, startGas + WORKER_CARRY_CAPACITY);
});

test('worker builds Vehicle Factory to completion and trains an Assault Tank', () => {
  const state = createInitialState('Commander', 'Bot', [3, 1]);
  state.players[0].ore = 400;
  state.players[0].gas = 200;
  const p0Cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;
  const buildX = p0Cmd.x + 240;
  const buildY = p0Cmd.y - 200;
  assert.equal(canPlaceBuilding(state, 'factory', buildX, buildY), true);

  const ok = applyCommand(state, 0, {
    type: 'build',
    unitIds: [worker.id],
    kind: 'factory',
    x: buildX,
    y: buildY,
  });
  assert.equal(ok, true);
  const fac = state.buildings.find((b) => b.faction === 0 && b.kind === 'factory')!;
  assert.equal(fac.complete, false);

  advanceSeconds(state, 24);
  assert.equal(fac.complete, true);
  assert.equal(fac.hp, fac.maxHp);

  const beforeTanks = state.units.filter((u) => u.faction === 0 && u.kind === 'tank').length;
  const trainOk = applyCommand(state, 0, { type: 'train', buildingId: fac.id, kind: 'tank' });
  assert.equal(trainOk, true);
  advanceSeconds(state, 13);
  const afterTanks = state.units.filter((u) => u.faction === 0 && u.kind === 'tank').length;
  assert.equal(afterTanks, beforeTanks + 1);
});

test('worker repairs damaged mechanical unit', () => {
  const state = createInitialState();
  const cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const tank = spawnUnit(state, 0, 'tank', cmd.x + 180, cmd.y);
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;
  tank.hp = 60;
  worker.x = tank.x + 20;
  worker.y = tank.y;
  applyCommand(state, 0, { type: 'repair', unitIds: [worker.id], targetId: tank.id });
  advanceSeconds(state, 3.0);
  assert.ok(tank.hp > 100);
});

test('patrol order oscillates unit and combat resolves victory condition', () => {
  const state = createInitialState();
  const cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const tank = spawnUnit(state, 0, 'tank', cmd.x + 180, cmd.y);
  applyCommand(state, 0, { type: 'patrol', unitIds: [tank.id], x: tank.x + 120, y: tank.y });
  assert.equal(tank.order, 'patrol');
  advanceSeconds(state, 0.8);
  assert.ok(tank.x > tank.patrolA!.x + 40);
  advanceSeconds(state, 1.0);
  assert.equal(tank.patrolForward, false);

  // Clear all enemy buildings except one fragile turret and kill it
  state.buildings = state.buildings.filter((b) => b.faction === 0);
  const lastEnemy = spawnBuilding(state, 1, 'depot', tank.x + 80, tank.y, true);
  lastEnemy.hp = 20;
  const extraTank = spawnUnit(state, 0, 'tank', tank.x + 25, tank.y + 10);
  applyCommand(state, 0, {
    type: 'attackTarget',
    unitIds: [tank.id, extraTank.id],
    targetId: lastEnemy.id,
  });
  advanceSeconds(state, 3.0);
  assert.equal(state.finished, true);
  assert.equal(state.winner, 0);
});

test('double-tap same-type selection filters by faction, kind, and visible bounds', () => {
  const state = createInitialState();
  const p0Cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const ids = selectSameTypeInView(
    state.units,
    0,
    'worker',
    p0Cmd.x - 200,
    p0Cmd.y - 200,
    p0Cmd.x + 200,
    p0Cmd.y + 200
  );
  assert.equal(ids.length, 5);

  const narrow = selectSameTypeInView(state.units, 0, 'worker', 0, 0, 100, 100);
  assert.equal(narrow.length, 0);
});

test('health tier colors map green >= 66%, yellow 33-65%, red < 33%', () => {
  assert.equal(getHealthTier(100, 100), 'green');
  assert.equal(getHealthTier(66, 100), 'green');
  assert.equal(getHealthTier(65, 100), 'yellow');
  assert.equal(getHealthTier(33, 100), 'yellow');
  assert.equal(getHealthTier(32, 100), 'red');
  assert.equal(getHealthTier(0, 100), 'red');
});

test('AI commander trains workers and expands economy cleanly', () => {
  const state = createInitialState();
  const mem = createAiMemory('normal');
  state.players[1].ore = 500;
  state.players[1].gas = 200;
  for (let i = 0; i < 6; i++) {
    state.time += 2.0;
    runAiTick(state, 1, 'normal', mem);
    advanceSeconds(state, 2.0);
  }
  const p1Bldgs = state.buildings.filter((b) => b.faction === 1);
  assert.ok(p1Bldgs.length >= 2, 'AI should construct at least one additional building');
});

test('every base site holds identical ore (6x1-tile=7200) and gas (2=5000) totals', () => {
  const state = createInitialState();
  for (const site of BASE_SITES) {
    const localOre = state.resources.filter(
      (r) => r.kind === 'ore' && Math.hypot(r.x - site.x, r.y - site.y) < 460
    );
    const localGas = state.resources.filter(
      (r) => r.kind === 'gas' && Math.hypot(r.x - site.x, r.y - site.y) < 460
    );
    assert.equal(localOre.length, ORE_PATCHES_PER_BASE, `Site ${site.id} should have ${ORE_PATCHES_PER_BASE} ore tiles`);
    assert.equal(localGas.length, GAS_VENTS_PER_BASE, `Site ${site.id} should have ${GAS_VENTS_PER_BASE} gas vents`);
    assert.ok(localOre.every((r) => r.amount === ORE_PER_PATCH && r.radius === ORE_TILE_RADIUS));
    assert.ok(localGas.every((r) => r.amount === GAS_PER_VENT));
    assert.equal(
      localOre.reduce((sum, r) => sum + r.amount, 0),
      ORE_PATCHES_PER_BASE * ORE_PER_PATCH
    );
    assert.equal(
      localGas.reduce((sum, r) => sum + r.amount, 0),
      GAS_VENTS_PER_BASE * GAS_PER_VENT
    );
  }
});

test('fog of war tracks unexplored, visible, 1.0s linger, and explored states', async () => {
  const { createFogGrid, updateFogGrid, getFogAt, FOG_UNEXPLORED, FOG_EXPLORED, FOG_VISIBLE } =
    await import('./fog');
  const state = createInitialState('P1', 'P2', [3, 1]);
  const fog = createFogGrid();
  const p0Cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const p1Cmd = state.buildings.find((b) => b.faction === 1 && b.kind === 'command')!;

  updateFogGrid(fog, state, 0, state.time);
  assert.equal(getFogAt(fog, p0Cmd.x, p0Cmd.y), FOG_VISIBLE);
  assert.equal(getFogAt(fog, p1Cmd.x, p1Cmd.y), FOG_UNEXPLORED);

  // Move a scout to open terrain, confirm visible, move away and verify 1.0s linger
  const tank = spawnUnit(state, 0, 'tank', p0Cmd.x + 180, p0Cmd.y);
  tank.x = 1200;
  tank.y = 2000;
  updateFogGrid(fog, state, 0, state.time);
  assert.equal(getFogAt(fog, 1200, 2000), FOG_VISIBLE);

  tank.x = p0Cmd.x + 80;
  tank.y = p0Cmd.y;
  state.time += 0.5;
  updateFogGrid(fog, state, 0, state.time);
  assert.equal(getFogAt(fog, 1200, 2000), FOG_VISIBLE, 'Fog must linger visible for 1.0s after losing sight');

  state.time += FOG_LINGER_SECONDS;
  updateFogGrid(fog, state, 0, state.time);
  assert.equal(getFogAt(fog, 1200, 2000), FOG_EXPLORED, 'Fog must revert to explored shroud after 1.0s');
});

test('radial command menu adapts to worker, combat, and mixed selections', async () => {
  const { getRootRadialItems, getBuildCategoryItems, getBuildItemsForCategory, getSpecialRadialItems } =
    await import('./types');

  const workerIds = getRootRadialItems(['worker']).map((i) => i.id);
  assert.ok(workerIds.includes('mine'));
  assert.ok(workerIds.includes('build'));
  assert.ok(workerIds.includes('repair'));
  assert.ok(!workerIds.includes('attackMove'));

  // Specials start completely locked & absent until researched at Adv. Research Center
  const lockedCombatIds = getRootRadialItems(['tank', 'buggy']).map((i) => i.id);
  assert.ok(lockedCombatIds.includes('attackMove'));
  assert.ok(lockedCombatIds.includes('patrol'));
  assert.ok(!lockedCombatIds.includes('special'), 'Special button must be absent before research');
  assert.ok(!lockedCombatIds.includes('mine'));

  const allUnlocked = {
    buggyBoost: true,
    tankArmor: true,
    siegeMode: true,
    transportAfterburners: true,
  };
  const combatIds = getRootRadialItems(['tank', 'buggy'], [], false, allUnlocked).map((i) => i.id);
  assert.ok(combatIds.includes('special'));

  const mixedIds = getRootRadialItems(['worker', 'tank'], [], false, {
    ...createLockedSpecials(),
    tankArmor: true,
  }).map((i) => i.id);
  assert.ok(mixedIds.includes('attackMove'));
  assert.ok(mixedIds.includes('mine'));
  assert.ok(mixedIds.includes('build'));
  assert.ok(mixedIds.includes('special'));

  assert.ok(getBuildCategoryItems().some((i) => i.id === 'buildCat_basic'));
  assert.ok(getBuildCategoryItems().some((i) => i.id === 'buildCat_advanced'));
  assert.ok(getBuildItemsForCategory('basic').some((i) => i.id === 'build_factory'));
  assert.ok(
    !getSpecialRadialItems(['tank', 'siege']).some((i) => i.id === 'special_tank'),
    'Locked specials must not appear in Special submenu'
  );
  assert.ok(
    getSpecialRadialItems(['tank', 'siege'], { ...createLockedSpecials(), tankArmor: true }).some(
      (i) => i.id === 'special_tank'
    )
  );
});

test('mixed attackMove sends workers to move and fighters to attackMove, and special ability triggers once researched', () => {
  const state = createInitialState();
  const cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;
  const tank = spawnUnit(state, 0, 'tank', cmd.x + 180, cmd.y);
  tank.hp = 100;

  applyCommand(state, 0, {
    type: 'attackMove',
    unitIds: [worker.id, tank.id],
    x: 900,
    y: 900,
  });
  assert.equal(worker.order, 'move');
  assert.equal(tank.order, 'attackMove');

  // Rejected before Reactive Armor is researched
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [tank.id], kind: 'tank' }), false);

  state.players[0].unlockedSpecials.tankArmor = true;
  const ok = applyCommand(state, 0, { type: 'special', unitIds: [tank.id], kind: 'tank' });
  assert.equal(ok, true);
  assert.equal(tank.specialTimer, TANK_SPECIAL_DURATION);
  assert.equal(tank.specialCooldown, TANK_SPECIAL_COOLDOWN);
  assert.equal(tank.hp, 100); // Reactive Explosive Armor reduces incoming damage instead of healing

  // Second immediate call fails while on cooldown
  const okAgain = applyCommand(state, 0, { type: 'special', unitIds: [tank.id], kind: 'tank' });
  assert.equal(okAgain, false);
});

test('transport truck moves 2.25x faster than worker and adapts radial menu by mode', async () => {
  const { getRootRadialItems } = await import('./types');
  assert.equal(UNIT_SPECS.truck.speed, Math.round(UNIT_SPECS.worker.speed * 2.25));
  assert.equal(UNIT_SPECS.truck.producedBy, 'command');
  assert.equal(UNIT_SPECS.worker.costGas, 0);
  assert.equal(UNIT_SPECS.buggy.costGas, 0);
  assert.equal(UNIT_SPECS.tank.costGas, 0);

  const transitItems = getRootRadialItems(['truck'], ['transit']).map((i) => i.id);
  assert.ok(transitItems.includes('move'));
  assert.ok(transitItems.includes('truckCollect'));
  assert.ok(!transitItems.includes('truckTransit'));
  assert.ok(transitItems.includes('stop'));

  const collectItems = getRootRadialItems(['truck'], ['collection']).map((i) => i.id);
  assert.ok(!collectItems.includes('move'));
  assert.ok(collectItems.includes('truckTransit'));
  assert.ok(collectItems.includes('stop'));
});

test('transport truck deploys and undeploys instantly in place, collects mixed ore/gas loads up to 10, unloads at CC, and returns', async () => {
  const { TRUCK_MAX_LOADS, TRUCK_TRANSFORM_TIME, WORKER_CARRY_CAPACITY } = await import('./types');
  const state = createInitialState('P1', 'P2', [3, 1]);
  const cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const deployX = cmd.x + 280;
  const deployY = cmd.y - 220;
  const truck = spawnUnit(state, 0, 'truck', deployX, deployY);
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;

  // Stop other starting workers so math is exact
  for (const u of state.units) {
    if (u.faction === 0 && u.kind === 'worker' && u.id !== worker.id) {
      applyCommand(state, 0, { type: 'stop', unitIds: [u.id] });
    }
  }

  // Instant Deploy right where truck currently stands (zero transform delay!)
  applyCommand(state, 0, { type: 'truckCollect', unitIds: [truck.id], x: 0, y: 0 });
  assert.equal(truck.truckMode, 'collection');
  assert.equal(truck.truckDeployX, deployX);
  assert.equal(truck.truckDeployY, deployY);

  // Move command must be ignored while in Collection mode
  const locked = applyCommand(state, 0, { type: 'move', unitIds: [truck.id], x: 500, y: 500 });
  assert.equal(locked, false);

  // Instant undeploy back to mobile Transit mode wherever it is!
  assert.equal(applyCommand(state, 0, { type: 'truckTransit', unitIds: [truck.id] }), true);
  assert.equal(truck.truckMode, 'transit');

  // Re-deploy instantly in place to test full mining drop-off & auto-haul cycle
  assert.equal(applyCommand(state, 0, { type: 'truckCollect', unitIds: [truck.id], x: 0, y: 0 }), true);
  assert.equal(truck.truckMode, 'collection');

  // Worker carrying ore near deployed truck drops off INTO truck (not CC!)
  const startOre = state.players[0].ore;
  worker.x = truck.x + 15;
  worker.y = truck.y;
  worker.carryKind = 'ore';
  worker.carryAmount = WORKER_CARRY_CAPACITY;
  worker.order = 'returnResource';
  worker.lastResourceId = null;
  advanceSeconds(state, 0.25);
  assert.equal(truck.truckLoads, 1);
  assert.equal(truck.truckOre, WORKER_CARRY_CAPACITY);
  assert.equal(state.players[0].ore, startOre); // not in global pool until truck unloads at CC!

  // Fill to 9 loads (mixed gas + ore) then deliver 10th gas load to trigger auto-transit!
  truck.truckGas = 8 * WORKER_CARRY_CAPACITY;
  truck.truckLoads = TRUCK_MAX_LOADS - 1;
  const expectedOreGain = truck.truckOre;
  const expectedGasGain = truck.truckGas + WORKER_CARRY_CAPACITY;
  const startGas = state.players[0].gas;

  worker.x = truck.x + 15;
  worker.y = truck.y;
  worker.carryKind = 'gas';
  worker.carryAmount = WORKER_CARRY_CAPACITY;
  worker.order = 'returnResource';
  worker.lastResourceId = null;
  advanceSeconds(state, 0.2);

  // Truck is now full -> transforming into Transit mode with auto-cycle armed!
  assert.equal(truck.truckLoads, TRUCK_MAX_LOADS);
  assert.equal(truck.truckMode, 'transforming');
  assert.equal(truck.truckAutoCycle, true);

  // A worker carrying ore right next to the now-full truck must target Central Command instead
  const w2 = state.units.find((u) => u.faction === 0 && u.kind === 'worker' && u.id !== worker.id)!;
  w2.x = truck.x + 10;
  w2.y = truck.y + 10;
  w2.carryKind = 'ore';
  w2.carryAmount = WORKER_CARRY_CAPACITY;
  w2.order = 'returnResource';
  w2.lastResourceId = null;
  advanceSeconds(state, 0.45);
  // w2 must have moved toward CC (lower X, higher Y) rather than staying stuck at truck!
  assert.ok(w2.x < truck.x && w2.y > truck.y, 'worker should redirect toward Central Command when truck is full');

  // Advance through transform + haul to CC + instant unload (w2 also deposits its 1 redirected ore load at CC!)
  advanceSeconds(state, TRUCK_TRANSFORM_TIME + 7.5);
  assert.equal(state.players[0].ore, startOre + expectedOreGain + WORKER_CARRY_CAPACITY);
  assert.equal(state.players[0].gas, startGas + expectedGasGain);
  assert.equal(truck.truckLoads, 0);
  assert.equal(truck.truckOre, 0);
  assert.equal(truck.truckGas, 0);

  // Continue until truck drives back to deploy spot and re-enters Collection mode
  advanceSeconds(state, 8.0);
  assert.equal(truck.truckMode, 'collection');
  assert.ok(Math.hypot(truck.x - deployX, truck.y - deployY) < 45);
});

test('no starting truck, 1-tile ore patches (40px wide), and truck requires completed factory at C.C.', () => {
  const state = createInitialState('P1', 'P2', [3, 1]);
  assert.equal(state.units.filter((u) => u.kind === 'truck').length, 0);

  const p0Ore = state.resources.filter((r) => r.kind === 'ore');
  assert.ok(p0Ore.every((r) => r.radius === ORE_TILE_RADIUS && r.radius * 2 === 40), 'All ore tiles should be 1 grid tile wide (40px)');
  assert.ok(p0Ore.every((r) => r.amount === ORE_PER_PATCH));

  const cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  state.players[0].ore = 400;
  state.players[0].gas = 100;

  // Cannot train truck without completed factory
  assert.equal(applyCommand(state, 0, { type: 'train', buildingId: cmd.id, kind: 'truck' }), false);

  // Incomplete factory still does not unlock truck
  const fac = spawnBuilding(state, 0, 'factory', 600, 1120, false);
  assert.equal(applyCommand(state, 0, { type: 'train', buildingId: cmd.id, kind: 'truck' }), false);

  // Completed factory unlocks truck training at Central Command
  fac.complete = true;
  assert.equal(applyCommand(state, 0, { type: 'train', buildingId: cmd.id, kind: 'truck' }), true);
  assert.equal(cmd.queue[0].kind, 'truck');
});

test('single-builder limit on incomplete buildings, grid snapping, and anchored truck blocks placement', () => {
  const state = createInitialState();
  state.players[0].ore = 500;
  state.players[0].gas = 200;
  const workers = state.units.filter((u) => u.faction === 0 && u.kind === 'worker');

  const snapped = snapToGrid(577, 1138);
  assert.equal(snapped.x, 560);
  assert.equal(snapped.y, 1120);

  // Place factory with 3 selected workers -> only 1 should be assigned to build
  assert.equal(
    applyCommand(state, 0, {
      type: 'build',
      unitIds: workers.slice(0, 3).map((w) => w.id),
      kind: 'factory',
      x: snapped.x,
      y: snapped.y,
    }),
    true
  );
  const fac = state.buildings.find((b) => b.faction === 0 && b.kind === 'factory')!;
  const builders = state.units.filter((u) => u.order === 'build' && u.targetId === fac.id);
  assert.equal(builders.length, 1);

  // Another worker attempting to join building the same incomplete factory is rejected
  const extra = workers.find((w) => w.id !== builders[0].id)!;
  assert.equal(applyCommand(state, 0, { type: 'repair', unitIds: [extra.id], targetId: fac.id }), false);

  // Anchored collection-mode truck blocks building placement directly on top of it
  const truck = spawnUnit(state, 0, 'truck', 920, 920);
  assert.equal(canPlaceBuilding(state, 'depot', 920, 920), true);
  truck.truckMode = 'collection';
  assert.equal(canPlaceBuilding(state, 'depot', 920, 920), false);
});

test('multi-worker repair deducts 2/3 cost, pauses when broke, and respects auto-repair toggle', () => {
  const state = createInitialState();
  const cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const tank = spawnUnit(state, 0, 'tank', cmd.x + 180, cmd.y);
  const workers = state.units.filter((u) => u.faction === 0 && u.kind === 'worker');
  // Stop gathering workers so player ore delta is exact
  for (const w of workers) applyCommand(state, 0, { type: 'stop', unitIds: [w.id] });

  tank.hp = 100;
  workers[0].x = tank.x + 20;
  workers[0].y = tank.y;
  workers[1].x = tank.x - 20;
  workers[1].y = tank.y;
  state.players[0].ore = 200;
  const startOre = state.players[0].ore;
  const startHp = tank.hp;

  // Both workers repair simultaneously
  applyCommand(state, 0, { type: 'repair', unitIds: [workers[0].id, workers[1].id], targetId: tank.id });
  advanceSeconds(state, 1.0);
  const gained = tank.hp - startHp;
  const expectedCost = ((UNIT_SPECS.tank.costOre * REPAIR_COST_RATIO) / tank.maxHp) * gained;
  assert.ok(gained > 30, 'Two workers should repair faster than one');
  assert.ok(Math.abs(startOre - state.players[0].ore - expectedCost) < 1.5, 'Should charge ~2/3 pro-rated ore cost');

  // Out of ore -> repair pauses
  state.players[0].ore = 0;
  const pausedHp = tank.hp;
  advanceSeconds(state, 0.5);
  assert.equal(tank.hp, pausedHp);

  // Auto-repair respects toggle
  state.players[0].ore = 200;
  tank.hp = 90;
  workers[2].x = tank.x;
  workers[2].y = tank.y + 40;
  workers[2].order = 'idle';
  applyCommand(state, 0, { type: 'toggleAutoRepair', enabled: false });
  advanceSeconds(state, 0.25);
  assert.equal(workers[2].order, 'idle');

  applyCommand(state, 0, { type: 'toggleAutoRepair', enabled: true });
  advanceSeconds(state, 0.25);
  assert.equal(workers[2].order, 'repair');
  assert.equal(workers[2].targetId, tank.id);
});

test('worker stuck detection activates temporary float-escape', () => {
  const state = createInitialState();
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;
  // Pin worker on far side of an obstacle trying to move straight through it
  const obs = state.obstacles[0];
  worker.x = obs.x - Math.max(obs.rx, obs.ry) - 18;
  worker.y = obs.y;
  worker.order = 'move';
  worker.targetX = obs.x + Math.max(obs.rx, obs.ry) + 80;
  worker.targetY = obs.y;
  worker.lastCheckX = worker.x;
  worker.lastCheckY = worker.y;
  worker.stuckTimer = 0.6;
  stepSimulation(state, 0.05);
  // Move back to verify trigger cleanly when displacement < 4px
  worker.x = worker.lastCheckX;
  worker.y = worker.lastCheckY;
  worker.stuckTimer = 0.62;
  stepSimulation(state, 0.05);
  assert.ok(worker.floatTimer > 0 || worker.stuckTimer === 0);
});

test('fog memory freezes resource and enemy building snapshots until re-scouted', async () => {
  const { createFogGrid, updateFogGrid, updateFogMemory } = await import('./fog');
  const state = createInitialState('P1', 'P2', [3, 1]);
  const fog = createFogGrid();
  const memory = new Map();
  const p1Cmd = state.buildings.find((b) => b.faction === 1 && b.kind === 'command')!;
  const p0Cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const scout = spawnUnit(state, 0, 'tank', p0Cmd.x + 180, p0Cmd.y);

  // Move scout to see enemy Command Center
  scout.x = p1Cmd.x - 120;
  scout.y = p1Cmd.y;
  updateFogGrid(fog, state, 0, state.time);
  updateFogMemory(memory, fog, state, 0);
  assert.equal(memory.get(p1Cmd.id)?.hp, p1Cmd.maxHp);

  // Retreat scout so enemy CC loses sight, advance past 1.0s linger, then damage enemy CC
  scout.x = 300;
  scout.y = 3200;
  state.time += FOG_LINGER_SECONDS + 0.25;
  updateFogGrid(fog, state, 0, state.time);
  p1Cmd.hp = 350;
  updateFogMemory(memory, fog, state, 0);
  assert.equal(memory.get(p1Cmd.id)?.hp, p1Cmd.maxHp, 'Memory stays frozen while under fog');

  // Re-scout damaged enemy CC -> snapshot updates!
  scout.x = p1Cmd.x - 120;
  scout.y = p1Cmd.y;
  updateFogGrid(fog, state, 0, state.time);
  updateFogMemory(memory, fog, state, 0);
  assert.equal(memory.get(p1Cmd.id)?.hp, 350);

  // Destroy enemy CC while visible -> pruned from memory
  state.buildings = state.buildings.filter((b) => b.id !== p1Cmd.id);
  updateFogMemory(memory, fog, state, 0);
  assert.equal(memory.has(p1Cmd.id), false);
});

test('getBuildingRadialItems includes Set Rally Point for trainable buildings only', () => {
  const cmdItems = getBuildingRadialItems('command', 500, 200, 4, 12, true);
  assert.ok(cmdItems.some((i) => i.id === 'rally' && i.icon === 'rally'));

  const facItems = getBuildingRadialItems('factory', 500, 200, 4, 12, true);
  assert.ok(facItems.some((i) => i.id === 'rally' && i.icon === 'rally'));

  const depotItems = getBuildingRadialItems('depot', 500, 200, 4, 12, true);
  assert.equal(depotItems.some((i) => i.id === 'rally'), false);

  const turretItems = getBuildingRadialItems('turret', 500, 200, 4, 12, true);
  assert.equal(turretItems.some((i) => i.id === 'rally'), false);
});

test('idle combat unit moves to engage approaching enemy within engage range', () => {
  const state = createInitialState('P1', 'P2', [3, 1]);
  // Open desert lane clear of rock obstacles, cliffs, and plateau walls
  const tank = spawnUnit(state, 0, 'tank', 1420, 2000);
  const enemy = spawnBuilding(state, 1, 'depot', 1420 + UNIT_SPECS.tank.range + IDLE_ENGAGE_RANGE_BONUS - 40, 2000, true);
  const startX = tank.x;
  const startEnemyHp = enemy.hp;

  advanceSeconds(state, 2.5);
  assert.ok(tank.x > startX + 20, 'Idle tank should advance into weapon range of nearby enemy');
  assert.ok(enemy.hp < startEnemyHp, 'Idle tank should fire once within weapon range');
});

test('idle combat unit assists a nearby engaged ally within ALLY_ASSIST_RADIUS', () => {
  const state = createInitialState('P1', 'P2', [3, 1]);
  // Clear center lane along y = 2000 for deterministic test
  state.units = [];
  const frontTank = spawnUnit(state, 0, 'tank', 1300, 2000);
  const rearTank = spawnUnit(state, 0, 'tank', 1300 - ALLY_ASSIST_RADIUS + 40, 2000);
  const enemy = spawnBuilding(state, 1, 'depot', 1300 + UNIT_SPECS.tank.range - 20, 2000, true);
  frontTank.order = 'attackTarget';
  frontTank.targetId = enemy.id;
  rearTank.order = 'idle';
  const rearStartX = rearTank.x;

  advanceSeconds(state, 1.0);
  assert.ok(rearTank.x > rearStartX + 10, 'Rear idle tank should move forward to assist engaged front ally');
});

test('explicit move order ignores nearby enemies until reaching destination, then resumes auto-engage', () => {
  const state = createInitialState('P1', 'P2', [3, 1]);
  state.units = [];
  const tank = spawnUnit(state, 0, 'tank', 1100, 2000);
  const enemy = spawnBuilding(state, 1, 'depot', 1200, 1900, true);
  const destX = 1320;
  const destY = 2000;

  applyCommand(state, 0, { type: 'move', unitIds: [tank.id], x: destX, y: destY });
  advanceSeconds(state, 1.0);
  assert.equal(tank.order, 'move', 'Tank should keep moving despite nearby enemy');
  assert.equal(enemy.hp, enemy.maxHp, 'Explicit move order should not stop to shoot enemies en route');

  // Arrive at destination and let tank switch to idle and auto-engage the nearby enemy
  advanceSeconds(state, 3.0);
  const orderAfter: string = tank.order;
  assert.ok(Math.hypot(tank.x - destX, tank.y - destY) < 60 || orderAfter === 'idle');
  assert.ok(enemy.hp < enemy.maxHp, 'After reaching move destination, tank should resume auto-engaging nearby enemy');
});

test('attackTarget stops as idle after destroying target and auto-engages nearby enemy', () => {
  const state = createInitialState('P1', 'P2', [3, 1]);
  const tank = spawnUnit(state, 0, 'tank', 960, 920);
  const primary = spawnBuilding(state, 1, 'depot', 1050, 920, true);
  primary.hp = 10;
  const secondary = spawnBuilding(state, 1, 'depot', 1120, 960, true);

  applyCommand(state, 0, { type: 'attackTarget', unitIds: [tank.id], targetId: primary.id });
  advanceSeconds(state, 0.6);
  assert.equal(state.buildings.some((b) => b.id === primary.id), false, 'Primary target should be destroyed');
  assert.equal(tank.order, 'idle', 'Unit should revert to idle after destroying specific target');

  advanceSeconds(state, 2.0);
  assert.ok(secondary.hp < secondary.maxHp, 'After destroying primary target, unit should auto-engage nearby secondary enemy');
});

test('siege walker transforms over 2.25s, gains range/sight/damage, slower fire rate, splash falloff, and requires vision past own sight', async () => {
  const state = createInitialState();
  const siege = spawnUnit(state, 0, 'siege', 820, 920);
  assert.equal(siege.siegeMode, 'mobile');
  const mobileRange = getUnitEffectiveRange(siege);
  const mobileSight = getUnitEffectiveSight(siege);
  const mobileDmg = getUnitEffectiveDamage(state, siege);
  assert.ok(mobileSight < mobileRange, 'Base siege walker sight should be shorter than range');

  // Toggle into Siege Mode (requires siegeMode research unlocked)
  state.players[0].unlockedSpecials.siegeMode = true;
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [siege.id], kind: 'siege' }), true);
  assert.equal(siege.siegeMode, 'transformingToSiege');
  assert.ok(Math.abs(siege.siegeTransformTimer - SIEGE_TRANSFORM_TIME) < 0.01);

  // Move command ignored while transforming
  assert.equal(applyCommand(state, 0, { type: 'move', unitIds: [siege.id], x: 1000, y: 920 }), false);

  // Spawn an enemy just past siege's own sieged sight radius but inside sieged attack range
  const siegedRange = mobileRange * SIEGE_RANGE_MULT;
  const siegedSight = mobileSight * SIEGE_SIGHT_MULT;
  assert.ok(siegedRange > siegedSight + 30);
  const farEnemy = spawnBuilding(state, 1, 'depot', siege.x + siegedSight + 20, 920, true);
  const adjacentEnemy = spawnUnit(state, 1, 'tank', farEnemy.x + 12, 920);
  const edgeEnemy = spawnUnit(state, 1, 'tank', farEnemy.x + SIEGE_SPLASH_RADIUS - 2, 920);
  // Stop other enemy units/AI interference
  state.units = state.units.filter((u) => u.id === siege.id || u.id === adjacentEnemy.id || u.id === edgeEnemy.id);
  const farStartHp = farEnemy.hp;

  // Complete transform (2.25s)
  advanceSeconds(state, 2.35);
  assert.equal(siege.siegeMode, 'siege');
  assert.ok(Math.abs(getUnitEffectiveRange(siege) - siegedRange) < 0.5);
  assert.ok(Math.abs(getUnitEffectiveSight(siege) - siegedSight) < 0.5);
  assert.ok(Math.abs(getUnitEffectiveDamage(state, siege) - mobileDmg * SIEGE_DAMAGE_MULT) < 0.5);

  // Totally immobile in Siege Mode
  assert.equal(applyCommand(state, 0, { type: 'move', unitIds: [siege.id], x: 1100, y: 920 }), false);

  // Without friendly sight or sat scan, siege walker cannot hit enemy beyond its own sight
  advanceSeconds(state, 1.5);
  assert.equal(farEnemy.hp, farStartHp, 'Siege walker requires sight to shoot past its own vision radius');

  // Deploy Satellite Scan over farEnemy -> now siege walker locks on and fires heavy splash shell!
  const sat = spawnBuilding(state, 0, 'sat', 420, 1080, true);
  assert.equal(applyCommand(state, 0, { type: 'satScan', buildingId: sat.id, x: farEnemy.x, y: farEnemy.y }), true);
  assert.equal(state.satScans.length, 1);
  assert.equal(state.satScans[0].radius, SAT_SCAN_RADIUS);
  assert.equal(Math.round(CC_VISION_RADIUS * 1.5), SAT_SCAN_RADIUS);

  advanceSeconds(state, 1.5);
  assert.ok(farEnemy.hp < farStartHp, 'Primary target takes heavy siege damage when spotted by Orbital Scan');
  assert.ok(siege.cooldownTimer > UNIT_SPECS.siege.cooldown, 'Siege mode fire cooldown must be 2.5x base');
  const expectedCooldown = UNIT_SPECS.siege.cooldown * SIEGE_COOLDOWN_MULT;
  assert.ok(expectedCooldown > 4);
  const nearLoss = adjacentEnemy.maxHp - adjacentEnemy.hp;
  const edgeLoss = edgeEnemy.maxHp - edgeEnemy.hp;
  assert.ok(nearLoss > edgeLoss && edgeLoss > 0, 'Linear splash should deal more near center than at edge');
  assert.ok(SIEGE_SPLASH_CENTER_RATIO === 0.4 && SIEGE_SPLASH_EDGE_RATIO === 0.05);

  // Verify ATK level bonus adds +5% center / +1.25% edge splash constants
  assert.equal(SIEGE_SPLASH_UPGRADE_CENTER, 0.05);
  assert.equal(SIEGE_SPLASH_UPGRADE_EDGE, 0.0125);
});

test('buggy turbo boost applies +70% speed and +20% range for 8s on 20s cooldown', () => {
  const state = createInitialState();
  const buggy = spawnUnit(state, 0, 'buggy', 1200, 2000);
  const baseRange = getUnitEffectiveRange(buggy);
  const startX = buggy.x;

  state.players[0].unlockedSpecials.buggyBoost = true;
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [buggy.id], kind: 'buggy' }), true);
  assert.equal(buggy.specialTimer, BUGGY_SPECIAL_DURATION);
  assert.equal(buggy.specialCooldown, BUGGY_SPECIAL_COOLDOWN);
  assert.ok(Math.abs(getUnitEffectiveRange(buggy) - baseRange * BUGGY_SPECIAL_RANGE_MULT) < 0.5);

  applyCommand(state, 0, { type: 'move', unitIds: [buggy.id], x: 1780, y: 2000 });
  advanceSeconds(state, 1.0);
  const distBoosted = buggy.x - startX;
  assert.ok(distBoosted > UNIT_SPECS.buggy.speed * (BUGGY_SPECIAL_SPEED_MULT - 0.15));
});

test('tank reactive explosive armor reduces incoming damage by 12% (+2% per DEF level)', () => {
  const state = createInitialState();
  // Isolated duel with enemy turret out of interference
  const tankA = spawnUnit(state, 0, 'tank', 900, 920);
  const tankB = spawnUnit(state, 0, 'tank', 900, 990);
  const enemy = spawnUnit(state, 1, 'tank', 1000, 955);
  state.units = [tankA, tankB, enemy];
  // Keep one building per faction far away so simulation doesn't end on victory
  state.buildings = [
    spawnBuilding(state, 0, 'command', 100, 1800, true),
    spawnBuilding(state, 1, 'command', 3100, 200, true),
  ];

  // tankA activates Reactive Armor; tankB does not
  state.players[0].unlockedSpecials.tankArmor = true;
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [tankA.id], kind: 'tank' }), true);
  assert.equal(tankA.specialTimer, TANK_SPECIAL_DURATION);
  assert.equal(tankA.specialCooldown, TANK_SPECIAL_COOLDOWN);
  // Upgrade player DEF to +2 to verify scaling (+12% + 2*2% = +16% + flat armor!)
  state.players[0].defenseLevel = 2;
  // Direct simulation check: apply equal enemy fire by letting enemy target tankA then tankB
  tankA.hp = tankA.maxHp;
  tankB.hp = tankB.maxHp;
  enemy.targetId = tankA.id;
  enemy.order = 'attackTarget';
  advanceSeconds(state, 0.7);
  const lossA = tankA.maxHp - tankA.hp;

  enemy.cooldownTimer = 0;
  enemy.targetId = tankB.id;
  advanceSeconds(state, 0.7);
  const lossB = tankB.maxHp - tankB.hp;

  assert.ok(lossA > 0 && lossB > 0 && lossA < lossB, `Reactive armor should reduce damage (${lossA} < ${lossB})`);
  const expectedMult = 1 - (TANK_SPECIAL_ARMOR_RATIO + 2 * TANK_ARMOR_PER_DEF_LVL);
  assert.ok(Math.abs(lossA / lossB - expectedMult) < 0.08, `Damage ratio ${lossA / lossB} should approximate ${expectedMult}`);
});

test('R&D Center requires completed Factory, upgrades ATK & DEF through level 3 with 120s/180s/240s timers and protects workers', () => {
  const state = createInitialState();
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;
  state.players[0].ore = 2000;
  state.players[0].gas = 1000;

  // Cannot construct R&D Center without completed Factory
  assert.equal(
    applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'research', x: 560, y: 1120 }),
    false
  );

  const fac = spawnBuilding(state, 0, 'factory', 720, 1120, false);
  assert.equal(
    applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'research', x: 560, y: 1120 }),
    false
  );
  fac.complete = true;
  assert.equal(
    applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'research', x: 560, y: 1120 }),
    true
  );

  const rnd = state.buildings.find((b) => b.faction === 0 && b.kind === 'research')!;
  rnd.complete = true;

  // Verify cost & duration ladder: 280/40 (120s), 420/60 (180s), 560/80 (240s)
  assert.deepEqual(UPGRADE_LEVEL_SPECS[0], { level: 1, ore: 280, gas: 40, duration: 120 });
  assert.deepEqual(UPGRADE_LEVEL_SPECS[1], { level: 2, ore: 420, gas: 60, duration: 180 });
  assert.deepEqual(UPGRADE_LEVEL_SPECS[2], { level: 3, ore: 560, gas: 80, duration: 240 });

  // Start Attack +1
  const oreBefore = state.players[0].ore;
  const gasBefore = state.players[0].gas;
  assert.equal(applyCommand(state, 0, { type: 'upgrade', buildingId: rnd.id, upgrade: 'attack' }), true);
  assert.equal(state.players[0].ore, oreBefore - 280);
  assert.equal(state.players[0].gas, gasBefore - 40);
  assert.equal(rnd.researchDuration, 120);

  // Simulate directly through remaining upgrade progress cleanly
  rnd.researchProgress = 119.95;
  stepSimulation(state, 0.1);
  assert.equal(state.players[0].attackLevel, 1);
  assert.equal(rnd.researchKind, null);

  // Verify tank & worker defense bonus scaling constants
  assert.ok(UNIT_DEF_BONUS_PER_LVL.worker >= 1);
  assert.ok(UNIT_DEF_BONUS_PER_LVL.tank > UNIT_DEF_BONUS_PER_LVL.buggy);
  assert.ok(UNIT_ATK_BONUS_PER_LVL.siege > UNIT_ATK_BONUS_PER_LVL.tank);

  // Verify radial items reflect R&D and Sat buildings
  const rndItems = getBuildingRadialItems('research', 500, 200, 4, 20, true, 1, 0, false, 0);
  assert.ok(rndItems.some((i) => i.id === 'upgrade_attack' && i.label === 'Attack +2'));
  assert.ok(rndItems.some((i) => i.id === 'upgrade_defense' && i.label === 'Defense +1'));

  const sat = spawnBuilding(state, 0, 'sat', 420, 1080, true);
  assert.equal(applyCommand(state, 0, { type: 'satScan', buildingId: sat.id, x: 1800, y: 500 }), true);
  assert.equal(sat.scanCooldown, SAT_SCAN_COOLDOWN);
  assert.equal(state.satScans[0].timer, SAT_SCAN_DURATION);
  assert.equal(applyCommand(state, 0, { type: 'satScan', buildingId: sat.id, x: 1800, y: 500 }), false);
});

test('multi-building selection, max queue of 5, and balanced round-robin queuing across factories', () => {
  const state = createInitialState();
  const fac1 = spawnBuilding(state, 0, 'factory', 560, 1120, true);
  const fac2 = spawnBuilding(state, 0, 'factory', 700, 1120, true);
  const offscreenFac = spawnBuilding(state, 0, 'factory', 2100, 200, true);
  state.players[0].ore = 2500;
  state.players[0].gas = 1000;
  state.players[0].supplyCap = 80;

  const inView = selectSameBuildingsInView(state.buildings, 0, 'factory', 400, 900, 900, 1300);
  assert.deepEqual(inView.sort(), [fac1.id, fac2.id].sort());
  assert.equal(inView.includes(offscreenFac.id), false);

  // Queue 4 tanks across 2 selected factories -> evenly balanced 2 and 2!
  for (let i = 0; i < 4; i++) {
    assert.equal(
      applyCommand(state, 0, {
        type: 'train',
        buildingId: fac1.id,
        buildingIds: [fac1.id, fac2.id],
        kind: 'tank',
      }),
      true
    );
  }
  assert.equal(fac1.queue.length, 2);
  assert.equal(fac2.queue.length, 2);

  // Fill remaining 6 slots -> reaches MAX_QUEUE_SIZE (5) per building, then rejects 11th!
  for (let i = 0; i < 6; i++) {
    assert.equal(
      applyCommand(state, 0, {
        type: 'train',
        buildingId: fac1.id,
        buildingIds: [fac1.id, fac2.id],
        kind: 'tank',
      }),
      true
    );
  }
  assert.equal(fac1.queue.length, MAX_QUEUE_SIZE);
  assert.equal(fac2.queue.length, MAX_QUEUE_SIZE);
  assert.equal(
    applyCommand(state, 0, {
      type: 'train',
      buildingId: fac1.id,
      buildingIds: [fac1.id, fac2.id],
      kind: 'tank',
    }),
    false
  );
});

test('follow command tracks moving unit, worker repairs damaged target then follows, and falls back to last known pos on death', () => {
  const state = createInitialState('P1', 'P2', [3, 1]);
  const lead = spawnUnit(state, 0, 'tank', 900, 920);
  const escort = spawnUnit(state, 0, 'tank', 800, 920);
  const worker = spawnUnit(state, 0, 'worker', 780, 950);
  state.players[0].ore = 400;

  // Damage the lead unit so the worker must repair first while the escort follows
  lead.hp = 120;
  assert.equal(
    applyCommand(state, 0, {
      type: 'follow',
      unitIds: [escort.id, worker.id],
      targetId: lead.id,
    }),
    true
  );
  assert.equal(escort.order, 'follow');
  assert.equal(escort.followTargetId, lead.id);
  assert.equal(worker.order, 'repair');
  assert.equal(worker.repairThenFollowId, lead.id);

  // Move lead up-right and advance so worker catches up & finishes repairing
  applyCommand(state, 0, { type: 'move', unitIds: [lead.id], x: 960, y: 920 });
  advanceSeconds(state, 5.0);
  assert.equal(lead.hp, lead.maxHp, 'Worker should repair damaged follow target to full HP');
  assert.equal(worker.order, 'follow', 'Worker should switch back to follow after finishing repair');
  assert.equal(worker.followTargetId, lead.id);
  assert.ok(
    Math.hypot(escort.x - lead.x, escort.y - lead.y) <= FOLLOW_DISTANCE + 45,
    'Escort should stay near moving lead unit'
  );

  // Destroy lead at a known position -> followers head to last known location
  lead.x = 1120;
  lead.y = 920;
  advanceSeconds(state, 0.1); // refresh followLastX / followLastY
  state.units = state.units.filter((u) => u.id !== lead.id);
  stepSimulation(state, 0.05);
  assert.equal(escort.order, 'move');
  assert.ok(Math.hypot(escort.targetX - 1120, escort.targetY - 920) < 5);
});

test('rally point set onto a friendly unit spawns units in follow mode and locks last pos when target dies', () => {
  const state = createInitialState();
  const fac = spawnBuilding(state, 0, 'factory', 1220, 2000, true);
  const anchor = spawnUnit(state, 0, 'tank', 1420, 2000);
  state.players[0].ore = 600;
  state.players[0].gas = 200;
  state.players[0].supplyCap = 40;

  assert.equal(
    applyCommand(state, 0, {
      type: 'setRally',
      buildingId: fac.id,
      x: anchor.x,
      y: anchor.y,
      targetUnitId: anchor.id,
    }),
    true
  );
  assert.equal(fac.rallyTargetUnitId, anchor.id);

  // Train a tank from the factory; move anchor while training
  assert.equal(applyCommand(state, 0, { type: 'train', buildingId: fac.id, kind: 'tank' }), true);
  anchor.x = 1520;
  anchor.y = 2040;
  advanceSeconds(state, 0.1);
  assert.equal(fac.rallyX, 1520);
  assert.equal(fac.rallyY, 2040);

  // Finish training
  fac.queue[0].progress = fac.queue[0].duration - 0.05;
  stepSimulation(state, 0.1);
  const spawned = state.units.find(
    (u) => u.faction === 0 && u.kind === 'tank' && u.id !== anchor.id && u.followTargetId === anchor.id
  );
  assert.ok(spawned, 'Newly trained tank should spawn following the rallied friendly unit');
  assert.equal(spawned!.order, 'follow');

  // Kill anchor -> rally locks at last known position (1520, 2040)
  state.units = state.units.filter((u) => u.id !== anchor.id);
  stepSimulation(state, 0.05);
  assert.equal(fac.rallyTargetUnitId, null);
  assert.equal(fac.rallyX, 1520);
  assert.equal(fac.rallyY, 2040);
});

test('hold position anchors unit against movement and auto-respond, fires in range, and cancels on new command', () => {
  const state = createInitialState();
  const holder = spawnUnit(state, 0, 'tank', 900, 920);
  const responder = spawnUnit(state, 0, 'tank', 900, 1040);
  const enemy = spawnUnit(state, 1, 'tank', 900 + UNIT_SPECS.tank.range + 160, 920);
  state.units = [holder, responder, enemy];
  state.buildings = [
    spawnBuilding(state, 0, 'command', P1_BASE.x, P1_BASE.y, true),
    spawnBuilding(state, 1, 'command', P2_BASE.x, P2_BASE.y, true),
  ];

  // Put holder on hold position; responder stays idle inside UNDER_ATTACK_RESPOND_RADIUS
  assert.equal(applyCommand(state, 0, { type: 'hold', unitIds: [holder.id] }), true);
  assert.equal(holder.order, 'hold');
  const holdStartX = holder.x;
  const respStartX = responder.x;
  assert.ok(Math.hypot(holder.x - responder.x, holder.y - responder.y) < UNDER_ATTACK_RESPOND_RADIUS);

  // Enemy attacks holder from outside holder's weapon range
  enemy.order = 'attackTarget';
  enemy.targetId = holder.id;
  advanceSeconds(state, 1.5);

  assert.ok(Math.abs(holder.x - holdStartX) < 1, 'Holding unit must not move even when attacked');
  assert.ok(responder.x > respStartX + 15, 'Nearby non-holding ally must move to respond to attack');

  // Enemy steps into holder's range -> holder fires without moving
  enemy.x = holder.x + UNIT_SPECS.tank.range - 20;
  enemy.y = holder.y;
  const enemyHpBefore = enemy.hp;
  advanceSeconds(state, 1.2);
  assert.ok(enemy.hp < enemyHpBefore, 'Holding unit should shoot enemies inside its weapon range');
  assert.ok(Math.abs(holder.x - holdStartX) < 1, 'Holding unit must stay anchored while firing');

  // Issuing move cancels hold
  assert.equal(applyCommand(state, 0, { type: 'move', unitIds: [holder.id], x: 1050, y: 920 }), true);
  assert.equal(holder.order, 'move');
});

test('siege mode has +100% expanded max range (2.8x total) and deployed-siege radial menu shows only attackTarget and unsiege', () => {
  const state = createInitialState();
  const siege = spawnUnit(state, 0, 'siege', 820, 920);
  const mobileRange = getUnitEffectiveRange(siege);
  siege.siegeMode = 'siege';
  assert.equal(SIEGE_RANGE_MULT, 2.8);
  assert.ok(Math.abs(getUnitEffectiveRange(siege) - mobileRange * 2.8) < 0.01);
  assert.ok(getUnitEffectiveRange(siege) > getUnitEffectiveSight(siege));

  const deployedItems = getRootRadialItems(['siege'], [], true).map((i) => i.id);
  assert.deepEqual(deployedItems.sort(), ['attackTarget', 'unsiege']);

  const mixedItems = getRootRadialItems(['siege', 'tank'], [], false).map((i) => i.id);
  assert.ok(mixedItems.includes('follow'));
  assert.ok(mixedItems.includes('hold'));
});

test('symmetric 4000x4000 square map has river blocking building/ground movement and bridges allowing ground passage only', () => {
  assert.equal(WORLD_WIDTH, 4000);
  assert.equal(WORLD_HEIGHT, 4000);
  const state = createInitialState();
  assert.ok(state.rivers.length >= 1, 'Map should include river segments');
  assert.equal(state.bridges.length, 3, 'Map should include 3 steel truss bridges');

  // Center bridge is at CENTER_BRIDGE_POS (2000, 2000)
  const midBridge = state.bridges[1];
  assert.equal(midBridge.x, CENTER_BRIDGE_POS.x);
  assert.equal(midBridge.y, CENTER_BRIDGE_POS.y);
  assert.equal(isPointOnBridge(state, midBridge.x, midBridge.y), true);
  assert.equal(isPointInWaterBlocked(state, midBridge.x, midBridge.y), false, 'Ground units can cross bridges');
  assert.equal(canPlaceBuilding(state, 'depot', midBridge.x, midBridge.y), false, 'Cannot build on bridges');

  // Open river water midway between North and Center bridges
  const riverSeg = state.rivers[1];
  const midRiverX = (riverSeg.x1 + riverSeg.x2) / 2;
  const midRiverY = (riverSeg.y1 + riverSeg.y2) / 2;
  assert.equal(isPointInRiver(state, midRiverX, midRiverY), true);
  assert.equal(isPointOnBridge(state, midRiverX, midRiverY), false);
  assert.equal(isPointInWaterBlocked(state, midRiverX, midRiverY), true, 'River water blocks ground units');
  assert.equal(canPlaceBuilding(state, 'depot', midRiverX, midRiverY), false, 'Cannot build on river water');
});

test('direct move order immediately disengages an actively attacking unit even while taking enemy fire', () => {
  const state = createInitialState();
  const tank = spawnUnit(state, 0, 'tank', 900, 920);
  const enemy = spawnUnit(state, 1, 'tank', 1020, 920);
  state.units = [tank, enemy];
  state.buildings = [
    spawnBuilding(state, 0, 'command', P1_BASE.x, P1_BASE.y, true),
    spawnBuilding(state, 1, 'command', P2_BASE.x, P2_BASE.y, true),
  ];

  // Start fighting
  applyCommand(state, 0, { type: 'attackTarget', unitIds: [tank.id], targetId: enemy.id });
  applyCommand(state, 1, { type: 'attackTarget', unitIds: [enemy.id], targetId: tank.id });
  advanceSeconds(state, 0.4);
  assert.equal(tank.order, 'attackTarget');

  // Double-tap direct move orders tank to retreat west while still taking fire
  const enemyHpBefore = enemy.hp;
  const startX = tank.x;
  assert.equal(applyCommand(state, 0, { type: 'move', unitIds: [tank.id], x: 640, y: 920 }), true);
  assert.equal(tank.order, 'move');
  assert.equal(tank.targetId, null);
  assert.equal(tank.respondPos, null);

  advanceSeconds(state, 1.2);
  assert.ok(tank.x < startX - 60, 'Retreating tank should keep moving away from battle');
  assert.equal(tank.order, 'move', 'Taking enemy fire must not pull retreating tank back into combat');
  assert.equal(enemy.hp, enemyHpBefore, 'Retreating tank must not stop to return fire');
});

test('worker building a structure queues commands to run directly after building and replaces return-to-mining', () => {
  const state = createInitialState();
  state.players[0].ore = 800;
  state.players[0].gas = 400;
  const cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;
  const tank = spawnUnit(state, 0, 'tank', cmd.x + 180, cmd.y);
  const ore = state.resources.find((r) => r.kind === 'ore')!;
  const gas = state.resources.find((r) => r.kind === 'gas')!;

  // Start mining gas, then assign to build depot (captures return-to-mining)
  applyCommand(state, 0, { type: 'gather', unitIds: [worker.id], resourceId: gas.id });
  assert.equal(
    applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'depot', x: 560, y: 1200 }),
    true
  );
  const depot = state.buildings.find((b) => b.faction === 0 && b.kind === 'depot')!;
  assert.equal(isWorkerLockedBuilding(state, worker), true);
  assert.equal(worker.resumeGatherResourceId, gas.id);

  // Issuing move while building queues it and REPLACES resumeGatherResourceId!
  assert.equal(applyCommand(state, 0, { type: 'move', unitIds: [worker.id], x: 740, y: 1220 }), true);
  assert.equal(worker.order, 'build');
  assert.equal(worker.targetId, depot.id);
  assert.equal(worker.resumeGatherResourceId, null, 'Queued command must replace return-to-mining');
  assert.equal(worker.queuedOrder?.type, 'move');

  // Issuing a newer gather command overwrites queuedOrder cleanly
  assert.equal(applyCommand(state, 0, { type: 'gather', unitIds: [worker.id], resourceId: ore.id }), true);
  assert.equal(worker.queuedOrder?.type, 'gather');
  assert.equal(worker.queuedOrder?.resourceId, ore.id);

  // Mixed squad move command moves tank immediately while keeping building worker locked with queued move
  assert.equal(applyCommand(state, 0, { type: 'move', unitIds: [worker.id, tank.id], x: 760, y: 1200 }), true);
  assert.equal(tank.order, 'move');
  assert.equal(worker.order, 'build');
  assert.equal(worker.queuedOrder?.type, 'move');

  // Complete the building -> worker immediately executes the queued move instead of resuming gas!
  worker.x = depot.x + 24;
  worker.y = depot.y;
  depot.buildProgress = 0.99;
  advanceSeconds(state, 0.4);
  assert.equal(depot.complete, true);
  assert.equal(worker.order, 'move');
  assert.equal(worker.queuedOrder, null);
  assert.ok(Math.hypot(worker.targetX - 760, worker.targetY - 1200) < 40);

  // Manual Stop releases the worker and clears any queued order
  assert.equal(applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'turret', x: 680, y: 1200 }), true);
  applyCommand(state, 0, { type: 'move', unitIds: [worker.id], x: 800, y: 1200 });
  assert.equal(applyCommand(state, 0, { type: 'stop', unitIds: [worker.id] }), true);
  assert.equal(worker.order, 'idle');
  assert.equal(worker.queuedOrder, null);
  assert.equal(isWorkerLockedBuilding(state, worker), false);
});

test('mining worker pulled to build or repair automatically resumes mining afterward (and unlocks if building destroyed)', () => {
  const state = createInitialState();
  state.players[0].ore = 800;
  state.players[0].gas = 400;
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;
  const gas = state.resources.find((r) => r.kind === 'gas')!;
  const ore = state.resources.find((r) => r.kind === 'ore')!;
  const cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const tank = spawnUnit(state, 0, 'tank', cmd.x + 180, cmd.y);

  // 1. Pull worker off GAS to build Depot -> completes -> immediately returns to GAS
  applyCommand(state, 0, { type: 'gather', unitIds: [worker.id], resourceId: gas.id });
  assert.equal(worker.order, 'gather');
  assert.equal(applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'depot', x: 560, y: 1200 }), true);
  assert.equal(worker.resumeGatherResourceId, gas.id);

  const depot = state.buildings.find((b) => b.faction === 0 && b.kind === 'depot')!;
  worker.x = depot.x + 24;
  worker.y = depot.y;
  depot.buildProgress = 0.99;
  advanceSeconds(state, 0.5);
  assert.equal(depot.complete, true);
  assert.equal(worker.order, 'gather');
  assert.equal(worker.targetId, gas.id);
  assert.equal(worker.resumeGatherResourceId, null);

  // 2. Pull worker off ORE to repair damaged tank -> finishes -> immediately returns to ORE
  applyCommand(state, 0, { type: 'gather', unitIds: [worker.id], resourceId: ore.id });
  tank.hp = tank.maxHp - 8;
  worker.x = tank.x + 20;
  worker.y = tank.y;
  assert.equal(applyCommand(state, 0, { type: 'repair', unitIds: [worker.id], targetId: tank.id }), true);
  assert.equal(worker.resumeGatherResourceId, ore.id);
  advanceSeconds(state, 1.0);
  assert.equal(tank.hp, tank.maxHp);
  assert.equal(worker.order, 'gather');
  assert.equal(worker.targetId, ore.id);

  // 3. Building destroyed while under construction -> worker unlocks & resumes mining
  assert.equal(applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'turret', x: 680, y: 1200 }), true);
  const turret = state.buildings.find((b) => b.faction === 0 && b.kind === 'turret')!;
  state.buildings = state.buildings.filter((b) => b.id !== turret.id);
  stepSimulation(state, 0.05);
  assert.equal(worker.order, 'gather');
  assert.equal(worker.targetId, ore.id);

  // 4. Manual Stop during build cancels resume so worker stays idle
  assert.equal(applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'turret', x: 680, y: 1200 }), true);
  assert.equal(applyCommand(state, 0, { type: 'stop', unitIds: [worker.id] }), true);
  assert.equal(worker.order, 'idle');
  assert.equal(worker.resumeGatherResourceId, null);
});

test('Command Center enforces minimum distance from ore mines and gas vents', () => {
  const state = createInitialState();
  const ore = state.resources.find((r) => r.kind === 'ore')!;
  const gas = state.resources.find((r) => r.kind === 'gas')!;

  // Right beside ore/gas must fail for Command Center
  assert.equal(isPointTooCloseToResourceForCC(state, ore.x + 150, ore.y), true);
  assert.equal(canPlaceBuilding(state, 'command', ore.x + 150, ore.y), false);
  assert.equal(isPointTooCloseToResourceForCC(state, gas.x + 180, gas.y), true);
  assert.equal(canPlaceBuilding(state, 'command', gas.x + 180, gas.y), false);

  // Farther than CC_MIN_RESOURCE_DIST in open terrain must succeed
  const safeX = 1500;
  const safeY = 2000;
  assert.equal(isPointTooCloseToResourceForCC(state, safeX, safeY), false);
  assert.equal(canPlaceBuilding(state, 'command', safeX, safeY), true);

  // Non-CC buildings (e.g. Depot) are still allowed closer than CC_MIN_RESOURCE_DIST (clear of neighboring ore tiles)
  assert.ok(CC_MIN_RESOURCE_DIST >= 240);
  assert.equal(canPlaceBuilding(state, 'depot', ore.x, ore.y + 120), true);
});

test('Heliport requires completed Factory and R&D Center and trains higher-gas Recon Drones', () => {
  const state = createInitialState();
  state.players[0].ore = 1000;
  state.players[0].gas = 1000;
  state.players[0].supplyCap = 40;
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;

  // Rejected when missing both Factory & R&D
  assert.equal(
    applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'heliport', x: 760, y: 1120 }),
    false
  );
  // Heliport now lives in the Advanced build category (alongside Adv. Research)
  assert.equal(
    getBuildItemsForCategory('defense', true, true).some((i) => i.id === 'build_heliport'),
    false,
    'Heliport should be moved out of Defense & Tech into Advanced'
  );
  let advItems = getBuildItemsForCategory('advanced', false, false);
  assert.equal(advItems.find((i) => i.id === 'build_heliport')?.disabled, true);
  assert.equal(advItems.find((i) => i.id === 'build_advResearch')?.disabled, true);

  // Rejected when only Factory exists
  spawnBuilding(state, 0, 'factory', 560, 1200, true);
  assert.equal(
    applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'heliport', x: 760, y: 1120 }),
    false
  );
  advItems = getBuildItemsForCategory('advanced', true, false);
  assert.equal(advItems.find((i) => i.id === 'build_heliport')?.disabled, true);
  assert.equal(advItems.find((i) => i.id === 'build_advResearch')?.disabled, true);

  // Allowed once BOTH Factory & completed R&D exist
  spawnBuilding(state, 0, 'research', 760, 1260, true);
  advItems = getBuildItemsForCategory('advanced', true, true);
  assert.equal(advItems.find((i) => i.id === 'build_heliport')?.disabled, false);
  assert.equal(advItems.find((i) => i.id === 'build_advResearch')?.disabled, false);
  assert.equal(
    applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'heliport', x: 760, y: 1080 }),
    true
  );

  const heli = state.buildings.find((b) => b.faction === 0 && b.kind === 'heliport')!;
  heli.complete = true;
  assert.equal(applyCommand(state, 0, { type: 'train', buildingId: heli.id, kind: 'drone' }), true);
  heli.queue[0].progress = heli.queue[0].duration - 0.05;
  stepSimulation(state, 0.1);
  const drone = state.units.find((u) => u.faction === 0 && u.kind === 'drone');
  assert.ok(drone, 'Heliport should spawn a Recon Drone');
});

test('Recon Drone flies over rivers, and Defense Turrets + Anti-Air Buggies can target air while Tank/Siege cannot', () => {
  const state = createInitialState();
  // Verify balanced flying recon stats vs ground units
  assert.ok(UNIT_SPECS.drone.costGas > UNIT_SPECS.siege.costGas, 'Drone should cost more gas than ground units');
  assert.ok(UNIT_SPECS.drone.maxHp < UNIT_SPECS.buggy.maxHp, 'Drone should have lower HP');
  assert.ok(UNIT_SPECS.drone.speed > UNIT_SPECS.buggy.speed, 'Drone should move faster than ground units');
  assert.ok(UNIT_SPECS.drone.sight > UNIT_SPECS.siege.sight + 100, 'Drone should have superior vision radius');
  assert.equal(UNIT_SPECS.drone.isFlying, true);
  assert.equal(UNIT_SPECS.buggy.canTargetAir, true);

  // Flying drone flies straight across the river without getting clamped onto shore
  const drone = spawnUnit(state, 0, 'drone', 2220, 1140);
  applyCommand(state, 0, { type: 'move', unitIds: [drone.id], x: 2860, y: 1140 });
  advanceSeconds(state, 1.8);
  assert.ok(drone.x > 2580, `Drone should fly straight over the river (x=${drone.x.toFixed(1)})`);

  // Ground-only Tank & Siege MUST reject targeting flying Drone; Buggy CAN target it!
  const enemyDrone = spawnUnit(state, 1, 'drone', 1000, 1000);
  const tank = spawnUnit(state, 0, 'tank', 920, 1000);
  const siege = spawnUnit(state, 0, 'siege', 920, 1040);
  const buggy = spawnUnit(state, 0, 'buggy', 920, 960);

  assert.equal(applyCommand(state, 0, { type: 'attackTarget', unitIds: [tank.id], targetId: enemyDrone.id }), false);
  assert.equal(applyCommand(state, 0, { type: 'attackTarget', unitIds: [siege.id], targetId: enemyDrone.id }), false);
  assert.equal(applyCommand(state, 0, { type: 'attackTarget', unitIds: [buggy.id], targetId: enemyDrone.id }), true);

  // Verify Tank & Siege ignore hovering enemy drone without turret
  const startHp = enemyDrone.hp;
  buggy.order = 'hold';
  buggy.x = 200;
  buggy.y = 200;
  advanceSeconds(state, 1.5);
  assert.equal(enemyDrone.hp, startHp, 'Tank and Siege must NOT damage flying Recon Drone');

  // Defense Turret now targets BOTH land AND air units!
  const turret = spawnBuilding(state, 0, 'turret', 980, 1060, true);
  turret.turretAngle = Math.atan2(enemyDrone.y - turret.y, enemyDrone.x - turret.x);
  advanceSeconds(state, 1.2);
  assert.ok(enemyDrone.hp < startHp, 'Defense Turret must fire at and damage flying Recon Drone');
  assert.ok(turret.cooldownTimer >= 0);

  // Now move Buggy into range -> should also damage the flying drone!
  const droneHpAfterTurret = enemyDrone.hp;
  turret.x = 200;
  turret.y = 200;
  buggy.x = 920;
  buggy.y = 1000;
  advanceSeconds(state, 1.2);
  assert.ok(enemyDrone.hp < droneHpAfterTurret, 'Anti-air Recon Buggy should damage flying Recon Drone');
});

test('Tree canopies grant 25% damage reduction cover to ground units but not flying drones', () => {
  const state = createInitialState();
  assert.ok(state.trees.length >= 12, 'Map should include tactical canopy trees');
  const tree = state.trees[0];

  const openTank = spawnUnit(state, 0, 'tank', tree.x - 240, tree.y + 180);
  const coverTank = spawnUnit(state, 0, 'tank', tree.x, tree.y);
  const overTreeDrone = spawnUnit(state, 0, 'drone', tree.x, tree.y);

  assert.equal(isUnitInTreeCover(state, openTank), false);
  assert.equal(isUnitInTreeCover(state, coverTank), true);
  assert.equal(isUnitInTreeCover(state, overTreeDrone), false, 'Flying units above canopies do not receive tree cover');

  // Direct hit comparison via projectile impact
  state.projectiles.push(
    {
      id: state.nextId++,
      faction: 1,
      x: openTank.x,
      y: openTank.y,
      startX: openTank.x + 50,
      startY: openTank.y,
      targetX: openTank.x,
      targetY: openTank.y,
      targetId: openTank.id,
      speed: 500,
      damage: 40,
      splashRadius: 0,
      kind: 'shell',
      age: 0,
      maxAge: 1,
    },
    {
      id: state.nextId++,
      faction: 1,
      x: coverTank.x,
      y: coverTank.y,
      startX: coverTank.x + 50,
      startY: coverTank.y,
      targetX: coverTank.x,
      targetY: coverTank.y,
      targetId: coverTank.id,
      speed: 500,
      damage: 40,
      splashRadius: 0,
      kind: 'shell',
      age: 0,
      maxAge: 1,
    }
  );
  stepSimulation(state, 0.05);
  const dmgOpen = openTank.maxHp - openTank.hp;
  const dmgCover = coverTank.maxHp - coverTank.hp;
  assert.equal(dmgOpen, 40);
  assert.equal(dmgCover, 30, 'Ground unit under tree canopy should take 25% less damage (40 -> 30)');
});

test('trees never spawn on roads, rivers, bridges, bases, resources, or mesas, and include varied groves + lone trees', () => {
  const state = createInitialState();
  assert.ok(state.trees.length >= 40, `Expected natural wooded groves + lone trees, got ${state.trees.length}`);

  const variants = new Set(state.trees.map((t) => t.variant));
  assert.ok(variants.size >= 3, `Expected at least 3 tree species variants, got ${variants.size}`);

  const heights = state.trees.map((t) => t.height);
  const hSpread = Math.max(...heights) - Math.min(...heights);
  assert.ok(hSpread >= 0.4, `Expected varied tree heights (spread=${hSpread.toFixed(2)})`);

  let clusteredCount = 0;
  let loneCount = 0;

  for (const t of state.trees) {
    const roadDist = distToNearestRoad(t.x, t.y);
    assert.ok(
      roadDist >= ROAD_HALF_WIDTH + t.radius * 0.8,
      `Tree ${t.id} at (${t.x},${t.y}) too close to road (${roadDist.toFixed(1)}px, radius=${t.radius})`
    );
    assert.equal(isPointInRiver(state, t.x, t.y, t.radius * 0.5), false, `Tree ${t.id} overlaps river`);
    assert.equal(isPointOnBridge(state, t.x, t.y, t.radius * 0.5), false, `Tree ${t.id} overlaps bridge`);
    assert.ok(Math.hypot(t.x - P1_BASE.x, t.y - P1_BASE.y) >= 350, `Tree ${t.id} intrudes on P1 base`);
    assert.ok(Math.hypot(t.x - P2_BASE.x, t.y - P2_BASE.y) >= 350, `Tree ${t.id} intrudes on P2 base`);

    for (const r of state.resources) {
      assert.ok(Math.hypot(t.x - r.x, t.y - r.y) >= r.radius + t.radius + 30, `Tree ${t.id} intrudes on resource ${r.id}`);
    }
    for (const o of state.obstacles) {
      assert.ok(Math.hypot(t.x - o.x, t.y - o.y) >= Math.max(o.rx, o.ry) + t.radius, `Tree ${t.id} intrudes on mesa ${o.id}`);
    }

    const neighbors = state.trees.filter((other) => other.id !== t.id && Math.hypot(other.x - t.x, other.y - t.y) < 180);
    if (neighbors.length >= 2) clusteredCount++;
    else if (neighbors.length === 0) loneCount++;
  }

  assert.ok(clusteredCount >= 20, `Expected wooded grove clusters, got ${clusteredCount} clustered trees`);
  assert.ok(loneCount >= 2, `Expected occasional lone sentinel trees, got ${loneCount}`);
});

test('players cannot build under trees and receive a clear error toast', () => {
  const state = createInitialState();
  state.players[0].ore = 1000;
  state.players[0].gas = 500;
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;
  const tree = state.trees[0];

  assert.equal(isPointBlockedByTree(state, 'depot', tree.x, tree.y), true);
  assert.equal(canPlaceBuilding(state, 'depot', tree.x, tree.y), false);

  const events: ReturnType<typeof stepSimulation> = [];
  const ok = applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'depot', x: tree.x, y: tree.y }, events);
  assert.equal(ok, false);
  assert.ok(
    events.some((e) => e.type === 'error' && e.text === 'Cannot build under trees'),
    'Expected Cannot build under trees error event'
  );
});

test('Command Center is doubled in radius (104) and starting units spawn cleanly outside it', () => {
  assert.equal(BUILDING_SPECS.command.radius, 104);
  const state = createInitialState();
  for (const faction of [0, 1] as const) {
    const cmd = state.buildings.find((b) => b.faction === faction && b.kind === 'command')!;
    assert.ok(cmd);
    const units = state.units.filter((u) => u.faction === faction);
    for (const u of units) {
      const d = Math.hypot(u.x - cmd.x, u.y - cmd.y);
      assert.ok(
        d >= BUILDING_SPECS.command.radius + UNIT_SPECS[u.kind].radius,
        `Unit ${u.kind} spawned too close to doubled CC (dist=${d.toFixed(1)})`
      );
    }
  }
});

test('getOreDepletionStage returns full, mid, low, and empty progressive stages', () => {
  assert.equal(getOreDepletionStage(3000, 3000), 'full');
  assert.equal(getOreDepletionStage(2400, 3000), 'full');
  assert.equal(getOreDepletionStage(1650, 3000), 'mid');
  assert.equal(getOreDepletionStage(750, 3000), 'low');
  assert.equal(getOreDepletionStage(1, 3000), 'low');
  assert.equal(getOreDepletionStage(0, 3000), 'empty');
});

test('AA Battery fires 3 simultaneous missiles at air only with 4s reload, edge offsets, turret-half blast radius, and 33%->5% splash', () => {
  const state = createInitialState();
  state.units = [];
  state.buildings = [];
  state.obstacles = [];
  state.trees = [];

  const aa = spawnBuilding(state, 0, 'aa', 1200, 1200, true);
  spawnBuilding(state, 0, 'command', 400, 400, true);
  spawnBuilding(state, 1, 'command', 3800, 2400, true);
  assert.equal(aa.cooldownTimer, 0, 'AA Battery starts loaded');
  assert.equal(BUILDING_SPECS.aa.cooldown, AA_RELOAD_TIME);
  assert.equal(AA_RELOAD_TIME, 4.0);
  assert.equal(AA_SALVO_COUNT, 3);
  assert.equal(AA_SPLASH_RADIUS, BUILDING_SPECS.turret.radius, 'Blast radius equals turret full width / 2 (radius)');
  assert.equal(AA_SPLASH_CENTER_RATIO, 0.33);
  assert.equal(AA_SPLASH_EDGE_RATIO, 0.05);

  // Ground enemy inside AA range (and directly beneath air target) must NOT trigger AA Battery
  const groundEnemy = spawnUnit(state, 1, 'tank', 1350, 1200);
  const farGroundEnemy = spawnUnit(state, 1, 'tank', 1300, 1340);
  farGroundEnemy.order = 'hold';
  stepSimulation(state, 0.05);
  assert.equal(state.projectiles.length, 0, 'AA Battery must ignore ground units');
  assert.equal(aa.cooldownTimer, 0, 'AA Battery stays loaded when only ground enemies are present');

  // Air enemy enters range along with a nearby air bystander & distant ground tank
  const airTarget = spawnUnit(state, 1, 'drone', 1360, 1200);
  airTarget.maxHp = 220;
  airTarget.hp = 220;
  airTarget.order = 'hold';
  const airNear = spawnUnit(state, 1, 'drone', airTarget.x + 12, airTarget.y);
  airNear.order = 'hold';
  const hpBeforeFarGround = farGroundEnemy.hp;
  const hpBeforeTarget = airTarget.hp;
  const hpBeforeNear = airNear.hp;

  // Step ticks until the AA turret rotates to face the drone and launches its salvo
  let fired = false;
  for (let i = 0; i < 15; i++) {
    stepSimulation(state, 0.05);
    if (state.projectiles.some((p) => p.kind === 'aaMissile')) {
      fired = true;
      break;
    }
  }
  const aaMissiles = state.projectiles.filter((p) => p.kind === 'aaMissile');
  assert.equal(fired, true, 'AA Battery should rotate and lock onto the air target');
  assert.equal(aaMissiles.length, AA_SALVO_COUNT, 'AA Battery must launch all 3 missiles at once');
  assert.ok(aa.cooldownTimer > AA_RELOAD_TIME - 0.15, 'AA Battery starts 4s reload cooldown on salvo launch');

  for (const p of aaMissiles) {
    assert.equal(p.kind, 'aaMissile');
    assert.equal(p.targetId, airTarget.id);
    assert.equal(p.splashRadius, AA_SPLASH_RADIUS);
    assert.equal(p.splashCenterRatio, 0.33);
    assert.equal(p.splashEdgeRatio, 0.05);
    const offDist = Math.hypot(p.impactOffsetX ?? 0, p.impactOffsetY ?? 0);
    const targetRadius = UNIT_SPECS[airTarget.kind].radius;
    assert.ok(offDist > 0 && offDist <= targetRadius * 1.1, `Impact offset (${offDist.toFixed(1)}) should sit near target body exterior`);
  }

  // Ensure at least one missile lands directly on the east side near airNear so splash check is deterministic
  aaMissiles[0].impactOffsetX = 6;
  aaMissiles[0].impactOffsetY = 0;

  // Advance until missiles arrive and detonate
  advanceSeconds(state, 0.6);
  assert.ok(airTarget.hp < hpBeforeTarget, 'Primary air target takes high damage');
  assert.ok(airNear.hp < hpBeforeNear, 'Nearby air unit inside splash radius takes AOE splash damage');
  assert.ok(groundEnemy.hp < groundEnemy.maxHp, 'Ground unit directly under blast radius also takes AOE splash damage');
  assert.equal(farGroundEnemy.hp, hpBeforeFarGround, 'Distant ground unit outside 24px blast radius takes no damage');
  assert.ok(aa.cooldownTimer > 3.0 && aa.cooldownTimer < 3.6, `AA Battery should still be reloading after 0.6s (got ${aa.cooldownTimer.toFixed(2)})`);

  // Wait out the remainder of the 4s reload while no new targets are alive
  state.units = [];
  advanceSeconds(state, 3.8);
  assert.equal(aa.cooldownTimer, 0, 'AA Battery finishes reloading back to full ready state');
});

test('A* findPath routes around tight building walls and obstacles, and APP_VERSION is defined', () => {
  assert.match(APP_VERSION, /^v\d+\.\d+\.\d+/);

  const state = createInitialState();
  state.obstacles = [];
  state.buildings = [];
  state.trees = [];

  // Build a vertical wall of depots across x = 1400 blocking straight line from (1260, 1200) to (1540, 1200)
  for (let y = 1120; y <= 1280; y += 64) {
    spawnBuilding(state, 0, 'depot', 1400, y, true);
  }

  const path = findPath(state, 1260, 1200, 1540, 1200, 14);
  assert.ok(path.length >= 2, `Expected multi-waypoint detour around building wall, got ${path.length}`);

  // No waypoint should lie strictly inside any depot footprint
  for (const pt of path) {
    for (const b of state.buildings) {
      const d = Math.hypot(pt.x - b.x, pt.y - b.y);
      assert.ok(d >= BUILDING_SPECS[b.kind].radius, `Waypoint (${pt.x},${pt.y}) clipped building at (${b.x},${b.y})`);
    }
  }
  const last = path[path.length - 1];
  assert.ok(Math.hypot(last.x - 1540, last.y - 1200) < 25, 'Path should reach destination');
});

test('computeEdgeScrollVector only scrolls when touch enters viewport border margin and normalizes diagonals', () => {
  const w = 1000;
  const h = 600;
  const m = EDGE_SCROLL_MARGIN;

  // Interior points return zero scroll
  assert.deepEqual(computeEdgeScrollVector(500, 300, w, h, m), { dx: 0, dy: 0 });
  assert.deepEqual(computeEdgeScrollVector(m, m, w, h, m), { dx: 0, dy: 0 });
  assert.deepEqual(computeEdgeScrollVector(w - m, h - m, w, h, m), { dx: 0, dy: 0 });

  // Single edges scroll in the expected direction
  const left = computeEdgeScrollVector(4, 300, w, h, m);
  assert.ok(left.dx < -0.5 && left.dy === 0);

  const right = computeEdgeScrollVector(w - 4, 300, w, h, m);
  assert.ok(right.dx > 0.5 && right.dy === 0);

  const top = computeEdgeScrollVector(500, 4, w, h, m);
  assert.ok(top.dx === 0 && top.dy < -0.5);

  const bottom = computeEdgeScrollVector(500, h - 4, w, h, m);
  assert.ok(bottom.dx === 0 && bottom.dy > 0.5);

  // Corner diagonal is normalized (length <= 1)
  const corner = computeEdgeScrollVector(0, 0, w, h, m);
  assert.ok(corner.dx < 0 && corner.dy < 0);
  assert.ok(Math.hypot(corner.dx, corner.dy) <= 1.0001);
});

test('worker following a unit pauses to repair all nearby damaged units (not buildings), then resumes follow until told otherwise or target destroyed', () => {
  const state = createInitialState();
  state.units = [];
  state.buildings = [];
  state.obstacles = [];
  state.trees = [];
  state.players[0].ore = 2000;
  state.players[0].gas = 1000;
  state.players[0].autoRepairEnabled = false; // explicit follow worker still repairs nearby units!

  spawnBuilding(state, 0, 'command', 400, 400, true);
  spawnBuilding(state, 1, 'command', 4200, 2600, true);

  // Nearby damaged building must NOT distract a worker following a unit
  const dmgBldg = spawnBuilding(state, 0, 'depot', 1200, 1280, true);
  dmgBldg.hp = 100;

  const leader = spawnUnit(state, 0, 'tank', 1200, 1200);
  const worker = spawnUnit(state, 0, 'worker', 1240, 1200);
  const injuredAllyA = spawnUnit(state, 0, 'buggy', 1260, 1210);
  const injuredAllyB = spawnUnit(state, 0, 'tank', 1150, 1190);
  injuredAllyA.hp = injuredAllyA.maxHp - 18;
  injuredAllyB.hp = injuredAllyB.maxHp - 18;
  leader.hp = leader.maxHp - 15;

  const evs: ReturnType<typeof stepSimulation> = [];
  const ok = applyCommand(state, 0, { type: 'follow', unitIds: [worker.id], targetId: leader.id }, evs);
  assert.equal(ok, true);

  // Leader is repaired first (priority), then injuredAllyA and injuredAllyB
  assert.equal(worker.order, 'repair');
  assert.equal(worker.repairThenFollowId, leader.id);

  // Advance until all 3 nearby damaged units are healed (units prioritized over structures!)
  advanceSeconds(state, 6.0);
  assert.equal(leader.hp, leader.maxHp, 'Followed leader should be repaired first');
  assert.equal(injuredAllyA.hp, injuredAllyA.maxHp, 'Nearby damaged unit A should be repaired before structures');
  assert.equal(injuredAllyB.hp, injuredAllyB.maxHp, 'Nearby damaged unit B should be repaired before structures');
  // Once all units are repaired, worker repairs nearby damaged structures before resuming follow!
  assert.ok(dmgBldg.hp > 100, 'Damaged building should be repaired after all nearby units are healed');
  advanceSeconds(state, 18.0);
  assert.equal(dmgBldg.hp, dmgBldg.maxHp, 'Nearby damaged building finishes repairing');
  assert.equal(worker.order, 'follow', 'Worker resumes following leader once all nearby units and structures are repaired');
  assert.equal(worker.followTargetId, leader.id);

  // Destroying the followed unit makes worker proceed to its last known location and release followTargetId
  leader.x = 1380;
  leader.y = 1220;
  stepSimulation(state, 0.05);
  state.units = state.units.filter((u) => u.id !== leader.id);
  stepSimulation(state, 0.05);
  assert.equal(worker.followTargetId, null);
  assert.equal(worker.order, 'move');
  assert.ok(Math.hypot(worker.targetX - 1380, worker.targetY - 1220) < 5);
});

test('combat escort / unit-rallied vehicle engages all nearby enemies once close to followed unit, then resumes following', () => {
  const state = createInitialState();
  state.units = [];
  state.buildings = [];
  state.obstacles = [];
  state.trees = [];
  spawnBuilding(state, 0, 'command', 400, 400, true);
  spawnBuilding(state, 1, 'command', 4200, 2600, true);

  const leader = spawnUnit(state, 0, 'truck', 1200, 1200);
  const escort = spawnUnit(state, 0, 'tank', 1245, 1200);
  const enemy1 = spawnUnit(state, 1, 'worker', 1350, 1200);
  const enemy2 = spawnUnit(state, 1, 'worker', 1380, 1220);
  enemy1.hp = 20;
  enemy2.hp = 20;
  enemy1.order = 'hold';
  enemy2.order = 'hold';

  applyCommand(state, 0, { type: 'follow', unitIds: [escort.id], targetId: leader.id }, []);
  stepSimulation(state, 0.05);
  assert.equal(escort.order, 'attackTarget', 'Close escort pauses follow to engage nearby enemy');
  assert.equal(escort.followTargetId, leader.id, 'Escort remembers its followed unit while engaging');

  // Let the escort destroy both enemies
  advanceSeconds(state, 6.0);
  assert.equal(state.units.some((u) => u.id === enemy1.id), false, 'First nearby enemy destroyed');
  assert.equal(state.units.some((u) => u.id === enemy2.id), false, 'Second nearby enemy destroyed');
  assert.equal(escort.order, 'follow', 'Escort automatically resumes following leader after clearing all nearby enemies');
  assert.equal(escort.followTargetId, leader.id);

  // Confirm a new manual command permanently clears follow priority
  applyCommand(state, 0, { type: 'move', unitIds: [escort.id], x: 1600, y: 1200 }, []);
  assert.equal(escort.followTargetId, null);
  assert.equal(escort.order, 'move');
});

test('random corner starting positions pick two distinct corners across matches', () => {
  const seenPairs = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const s = createInitialState();
    const p0Cmd = s.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
    const p1Cmd = s.buildings.find((b) => b.faction === 1 && b.kind === 'command')!;
    const p0Idx = CORNER_STARTS.findIndex((c) => c.x === p0Cmd.x && c.y === p0Cmd.y);
    const p1Idx = CORNER_STARTS.findIndex((c) => c.x === p1Cmd.x && c.y === p1Cmd.y);
    assert.ok(p0Idx >= 0 && p1Idx >= 0, 'Both starting CCs must spawn on valid CORNER_STARTS');
    assert.notEqual(p0Idx, p1Idx, 'Players must never spawn on the same corner');
    seenPairs.add(`${p0Idx}-${p1Idx}`);
  }
  assert.ok(seenPairs.size >= 3, `Expected randomized corner pairs across 40 games, saw ${seenPairs.size}`);
});

test('MAX_SUPPLY_CAP is 400 and supply scales cleanly past 80 with Supply Depots', () => {
  assert.equal(MAX_SUPPLY_CAP, 400);
  const state = createInitialState('P1', 'P2', [3, 1]);
  for (let i = 0; i < 12; i++) {
    spawnBuilding(state, 0, 'depot', 1000 + (i % 4) * 90, 2200 + Math.floor(i / 4) * 90, true);
  }
  stepSimulation(state, 0.05);
  assert.ok(state.players[0].supplyCap > 80, `Expected supply cap > 80, got ${state.players[0].supplyCap}`);
  assert.ok(state.players[0].supplyCap <= 400);
});

test('each base ore cluster has 5 touching 1-tile patches (5x1440=7200) capped at 2 workers per tile/vent', () => {
  assert.equal(MAX_WORKERS_PER_NODE, 2);
  assert.equal(MAX_WORKERS_PER_ORE_PILE, 2);
  const state = createInitialState('P1', 'P2', [3, 1]);
  const p0Cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const cornerOres = state.resources.filter(
    (r) => r.kind === 'ore' && Math.hypot(r.x - p0Cmd.x, r.y - p0Cmd.y) < 460
  );
  const cornerGases = state.resources.filter(
    (r) => r.kind === 'gas' && Math.hypot(r.x - p0Cmd.x, r.y - p0Cmd.y) < 460
  );
  assert.equal(cornerOres.length, 5, 'Base has a 5-tile rough rectangle ore cluster');
  assert.equal(cornerOres.reduce((sum, r) => sum + r.amount, 0), 7200, 'Cluster totals 7200 ore');
  assert.ok(cornerOres.every((r) => r.radius === ORE_TILE_RADIUS && r.amount === 1440));
  assert.equal(cornerGases.length, 2);

  // Confirm all 5 tiles are touching edge-to-edge (every tile has a neighbor exactly 40px away)
  for (const tile of cornerOres) {
    const hasAdjacent = cornerOres.some(
      (other) => other.id !== tile.id && Math.hypot(other.x - tile.x, other.y - tile.y) === 40
    );
    assert.equal(hasAdjacent, true, `Ore tile (${tile.x},${tile.y}) must touch cluster edge-to-edge`);
  }

  state.units = state.units.filter((u) => !(u.faction === 0 && u.kind === 'worker'));
  const targetOre = cornerOres[0];
  const oreWorkers = [];
  for (let i = 0; i < 5; i++) {
    oreWorkers.push(spawnUnit(state, 0, 'worker', targetOre.x, targetOre.y + 38));
  }
  applyCommand(state, 0, {
    type: 'gather',
    unitIds: oreWorkers.map((w) => w.id),
    resourceId: targetOre.id,
  });
  assert.ok(
    countAssignedGatherers(state, targetOre.id, 0) <= MAX_WORKERS_PER_NODE,
    'Extra workers must spread off a saturated 1-tile ore patch onto adjacent tiles'
  );
  advanceSeconds(state, 1.5);
  for (const r of [...cornerOres, ...cornerGases]) {
    assert.ok(
      countActivelyMining(state, r.id) <= MAX_WORKERS_PER_NODE,
      `Node ${r.id} exceeded max active miners (${MAX_WORKERS_PER_NODE})`
    );
  }
});

test('double-clicking siege units selects only matching sieged or mobile units', () => {
  const state = createInitialState('P1', 'P2', [3, 1]);
  state.units = [];
  const sMobile1 = spawnUnit(state, 0, 'siege', 1000, 1000);
  const sMobile2 = spawnUnit(state, 0, 'siege', 1060, 1000);
  const sSieged1 = spawnUnit(state, 0, 'siege', 1120, 1000);
  const sSieged2 = spawnUnit(state, 0, 'siege', 1180, 1000);
  sSieged1.siegeMode = 'siege';
  sSieged2.siegeMode = 'transformingToSiege';

  const mobileIds = selectSameTypeInView(state.units, 0, 'siege', 800, 800, 1400, 1400, false);
  const siegedIds = selectSameTypeInView(state.units, 0, 'siege', 800, 800, 1400, 1400, true);
  assert.deepEqual(mobileIds.sort(), [sMobile1.id, sMobile2.id].sort());
  assert.deepEqual(siegedIds.sort(), [sSieged1.id, sSieged2.id].sort());
});

test('commands issued while unsieging queue and execute immediately upon completing unsiege', () => {
  const state = createInitialState('P1', 'P2', [3, 1]);
  state.units = [];
  const siege = spawnUnit(state, 0, 'siege', 1200, 2000);
  siege.siegeMode = 'siege';

  // Begin unsieging
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [siege.id], kind: 'siege' }), true);
  assert.equal(siege.siegeMode, 'transformingToMobile');

  // Issue attackMove while unsieging -> must queue without blocking transformation
  assert.equal(applyCommand(state, 0, { type: 'attackMove', unitIds: [siege.id], x: 1600, y: 2000 }), true);
  assert.equal(siege.queuedOrder?.type, 'attackMove');
  assert.equal(siege.siegeMode, 'transformingToMobile');

  // Finish unsiege -> automatically executes queued attackMove!
  advanceSeconds(state, SIEGE_TRANSFORM_TIME + 0.1);
  assert.equal(siege.siegeMode, 'mobile');
  assert.equal(siege.order, 'attackMove');
  assert.equal(siege.queuedOrder, null);
  assert.ok(siege.targetX > 1550);
});

test('upgraded AI scouts corners without maphack, expands CCs, builds tech, and researches upgrades', () => {
  const state = createInitialState('Player', 'Dominion AI', [3, 1]);
  const mem = createAiMemory('hard');
  const p1Cmd = state.buildings.find((b) => b.faction === 1 && b.kind === 'command')!;
  const p0Cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;

  // Initially AI must NOT know player base position (zero maphack!)
  runAiTick(state, 1, 'hard', mem);
  assert.equal(mem.enemyBasePos, null, 'AI must not maphack un-scouted enemy base location');

  // Visually spotting enemy base records enemyBasePos
  const spotter = spawnUnit(state, 1, 'drone', p0Cmd.x - 80, p0Cmd.y);
  state.time += 1.0;
  runAiTick(state, 1, 'hard', mem);
  assert.ok(mem.enemyBasePos !== null, 'AI must record enemy base once visually confirmed');
  state.units = state.units.filter((u) => u.id !== spotter.id);

  // Give AI resources & mark expansions scouted so AI expands CC, builds tech, and upgrades
  state.players[1].ore = 2500;
  state.players[1].gas = 1200;
  for (const site of BASE_SITES) mem.scoutedSites.add(site.id);
  mem.nextExpandTime = 0;

  for (let i = 0; i < 8; i++) {
    spawnUnit(state, 1, 'worker', p1Cmd.x - 140, p1Cmd.y + 120 + i * 24);
  }

  state.time += 1.0;
  runAiTick(state, 1, 'hard', mem);
  advanceSeconds(state, 0.2);
  const aiCcs = state.buildings.filter((b) => b.faction === 1 && b.kind === 'command');
  assert.ok(aiCcs.length >= 2, `AI should proactively expand a second CC (found ${aiCcs.length})`);

  const rd = spawnBuilding(state, 1, 'research', p1Cmd.x - 240, p1Cmd.y + 220, true);
  state.time += 1.0;
  runAiTick(state, 1, 'hard', mem);
  assert.ok(rd.researchKind === 'attack' || rd.researchKind === 'defense', 'AI should continuously research ATK/DEF upgrades');
});

test('Advanced Research Center requires Factory + R&D and unlocks each unit special ability individually', () => {
  const state = createInitialState('P1', 'P2', [3, 1]);
  state.players[0].ore = 2000;
  state.players[0].gas = 2000;
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;
  const buggy = spawnUnit(state, 0, 'buggy', 820, 920);
  const tank = spawnUnit(state, 0, 'tank', 860, 920);
  const siege = spawnUnit(state, 0, 'siege', 900, 920);

  // All specials start locked
  assert.deepEqual(state.players[0].unlockedSpecials, {
    buggyBoost: false,
    tankArmor: false,
    siegeMode: false,
    transportAfterburners: false,
  });
  const lockEvents: FxEvent[] = [];
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [buggy.id] }, lockEvents), false);
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [tank.id] }, lockEvents), false);
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [siege.id] }, lockEvents), false);
  assert.ok(lockEvents.some((e) => e.text?.includes('Adv. Research Center')));

  // advResearch requires completed Factory + R&D Center
  assert.equal(
    applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'advResearch', x: 760, y: 1120 }),
    false
  );
  spawnBuilding(state, 0, 'factory', 560, 1200, true);
  assert.equal(
    applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'advResearch', x: 760, y: 1120 }),
    false
  );
  spawnBuilding(state, 0, 'research', 760, 1260, true);
  assert.equal(
    applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'advResearch', x: 760, y: 1080 }),
    true
  );

  const adv = state.buildings.find((b) => b.faction === 0 && b.kind === 'advResearch')!;
  adv.complete = true;

  // Radial items expose all 4 special researches
  let advMenu = getBuildingRadialItems('advResearch', 2000, 2000, 6, 40, true, 0, 0, false, 0, state.players[0].unlockedSpecials);
  assert.deepEqual(
    advMenu.map((i) => i.id),
    [
      'specialRes_buggyBoost',
      'specialRes_tankArmor',
      'specialRes_siegeMode',
      'specialRes_transportAfterburners',
    ]
  );

  // Research buggyBoost -> cannot double-queue while busy
  assert.equal(applyCommand(state, 0, { type: 'upgrade', buildingId: adv.id, upgrade: 'buggyBoost' }), true);
  assert.equal(applyCommand(state, 0, { type: 'upgrade', buildingId: adv.id, upgrade: 'tankArmor' }), false);

  adv.researchProgress = adv.researchDuration - 0.05;
  stepSimulation(state, 0.1);
  assert.equal(state.players[0].unlockedSpecials.buggyBoost, true);
  assert.equal(state.players[0].unlockedSpecials.tankArmor, false);
  assert.equal(state.players[0].unlockedSpecials.siegeMode, false);

  // Now buggyBoost works while tank & siege remain locked!
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [buggy.id] }), true);
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [tank.id] }), false);
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [siege.id] }), false);

  // Completed research button is marked disabled/DONE
  advMenu = getBuildingRadialItems('advResearch', 2000, 2000, 6, 40, true, 0, 0, false, 0, state.players[0].unlockedSpecials);
  assert.equal(advMenu.find((i) => i.id === 'specialRes_buggyBoost')?.disabled, true);
  assert.equal(advMenu.find((i) => i.id === 'specialRes_buggyBoost')?.costLabel, 'DONE');
  assert.equal(advMenu.find((i) => i.id === 'specialRes_tankArmor')?.disabled, false);

  // Cannot re-research already unlocked ability
  assert.equal(applyCommand(state, 0, { type: 'upgrade', buildingId: adv.id, upgrade: 'buggyBoost' }), false);

  // AI with completed Adv. Research Center starts researching a locked special ability
  const mem = createAiMemory('normal');
  state.players[1].ore = 1000;
  state.players[1].gas = 1000;
  const p1Cmd = state.buildings.find((b) => b.faction === 1 && b.kind === 'command')!;
  const aiAdv = spawnBuilding(state, 1, 'advResearch', p1Cmd.x - 320, p1Cmd.y + 220, true);
  state.time += 1.0;
  runAiTick(state, 1, 'normal', mem);
  assert.ok(
    aiAdv.researchKind === 'buggyBoost' ||
      aiAdv.researchKind === 'tankArmor' ||
      aiAdv.researchKind === 'siegeMode' ||
      aiAdv.researchKind === 'transportAfterburners',
    'AI should research unit special abilities at Adv. Research Center'
  );
});

test('v1.4.0: Highland Basin has mirrored high-ground starts, low-ground natural pockets (~3-5 bridges opening), and full base build fit', () => {
  assert.equal(APP_VERSION, 'v1.7.0');
  const state = createInitialState('P1', 'P2', [0, 2], 'highland_basin');
  assert.equal(state.mapId, 'highland_basin');
  assert.equal(state.elevations.length, 4);
  assert.equal(state.ramps.length, 4);
  assert.equal(state.cliffWalls.length, 16); // 4 mirrored walls per corner

  // All 4 corner main bases sit on high ground (elevation 1), naturals on low ground (elevation 0)
  for (const c of HIGHLAND_BASIN_MAP.cornerStarts) {
    assert.equal(getElevationAt(state, c.x, c.y), 1, `Corner ${c.id} main base must sit on elevation 1`);
  }
  const naturals = HIGHLAND_BASIN_MAP.baseSites.filter((s) => s.kind === 'natural');
  assert.equal(naturals.length, 4);
  for (const n of naturals) {
    assert.equal(getElevationAt(state, n.x, n.y), 0, `Natural ${n.id} must sit on elevation 0`);
  }

  // Natural pocket exit opening width between south wall tip (580, 1580) & east wall tip (1040, 1080)
  const wSouth = HIGHLAND_BASIN_MAP.cliffWalls.find((w) => w.id === 'cliff_nw_south')!;
  const wEast = HIGHLAND_BASIN_MAP.cliffWalls.find((w) => w.id === 'cliff_nw_east')!;
  const clearOpening = Math.hypot(wEast.x2 - wSouth.x2, wEast.y2 - wSouth.y2) - (wEast.thickness * 0.5 + wSouth.thickness * 0.5);
  assert.ok(
    clearOpening >= 3 * BRIDGE_HEIGHT && clearOpening <= 5 * BRIDGE_HEIGHT,
    `Natural pocket opening (${clearOpening.toFixed(1)}px) must be between 3 and 5 bridge widths (${3 * BRIDGE_HEIGHT}..${5 * BRIDGE_HEIGHT})`
  );

  // Fit test on NW main base plateau: 1 CC (already spawned at 540,500) + 8 depots + 2 factories + 1 heliport + 2 R&D + 1 sat + 2 AA + 2 turrets
  const placements: Array<{ kind: 'depot' | 'factory' | 'heliport' | 'research' | 'sat' | 'aa' | 'turret'; x: number; y: number }> = [
    // Top strip
    { kind: 'research', x: 420, y: 200 },
    { kind: 'research', x: 530, y: 200 },
    { kind: 'sat', x: 635, y: 200 },
    // Right yard
    { kind: 'heliport', x: 750, y: 210 },
    { kind: 'factory', x: 880, y: 210 },
    { kind: 'factory', x: 750, y: 335 },
    { kind: 'depot', x: 865, y: 335 },
    { kind: 'depot', x: 960, y: 335 },
    { kind: 'depot', x: 750, y: 450 },
    { kind: 'depot', x: 850, y: 450 },
    { kind: 'depot', x: 950, y: 450 },
    { kind: 'depot', x: 750, y: 550 },
    { kind: 'depot', x: 850, y: 550 },
    { kind: 'depot', x: 950, y: 550 },
    // Defenses around minerals & perimeter
    { kind: 'turret', x: 240, y: 355 },
    { kind: 'aa', x: 350, y: 740 },
    { kind: 'aa', x: 910, y: 650 },
    { kind: 'turret', x: 978, y: 650 },
  ];

  for (const p of placements) {
    assert.equal(
      canPlaceBuilding(state, p.kind, p.x, p.y),
      true,
      `Expected ${p.kind} to fit cleanly at (${p.x}, ${p.y}) on NW plateau`
    );
    assert.equal(getElevationAt(state, p.x, p.y), 1, `${p.kind} must remain on elevation 1`);
    spawnBuilding(state, 0, p.kind, p.x, p.y, true);
  }
});

test('v1.4.0: ground units use ramps and respect cliff walls; drones fly freely over cliffs; building blocked on ramps/cliffs', () => {
  const state = createInitialState('P1', 'P2', [0, 2], 'highland_basin');

  // Building placement must reject ramps, cliff walls, and straddling cliff edges
  const nwRamp = state.ramps.find((r) => r.id === 'ramp_nw')!;
  const nwWestWall = state.cliffWalls.find((c) => c.id === 'cliff_nw_west')!;
  assert.equal(isPointOnRamp(state, nwRamp.x, nwRamp.y), true);
  assert.equal(canPlaceBuilding(state, 'depot', nwRamp.x, nwRamp.y), false);
  assert.equal(isPointInCliffWall(state, nwWestWall.x1, (nwWestWall.y1 + nwWestWall.y2) * 0.5), true);
  assert.equal(canPlaceBuilding(state, 'depot', nwWestWall.x1, (nwWestWall.y1 + nwWestWall.y2) * 0.5), false);
  // Straddling the south plateau cliff edge away from ramp
  assert.equal(canPlaceBuilding(state, 'depot', 420, 860), false);

  // Pathfinding from NW high ground (380, 740) to natural pocket low ground (420, 1080) MUST route via the ramp around x~760
  const path = findPath(state, 380, 740, 420, 1080, UNIT_SPECS.tank.radius);
  assert.ok(path.length > 0, 'A* must produce ramp waypoints instead of crossing straight off the cliff');
  assert.ok(
    path.some((pt) => pt.x > 640 && pt.x < 880 && pt.y >= 740 && pt.y <= 980),
    `Expected path waypoints to traverse NW ramp (~760, 860), got ${JSON.stringify(path)}`
  );

  // Ground unit ordered straight over the south cliff edge cannot drop off at x=400
  const tank = spawnUnit(state, 0, 'tank', 400, 780);
  applyCommand(state, 0, { type: 'move', unitIds: [tank.id], x: 400, y: 1050 });
  advanceSeconds(state, 1.0);
  // Tank must never have crossed south cliff straight down at x < 620
  assert.ok(
    !(tank.x < 620 && tank.y > 860),
    `Ground tank crossed cliff edge illegally at (${tank.x.toFixed(1)}, ${tank.y.toFixed(1)})`
  );

  // Flying drone crosses directly over cliff edges & cliff walls without detouring
  const drone = spawnUnit(state, 0, 'drone', 400, 780);
  applyCommand(state, 0, { type: 'move', unitIds: [drone.id], x: 400, y: 1120 });
  advanceSeconds(state, 2.2);
  assert.ok(drone.y > 960 && Math.abs(drone.x - 400) < 12, 'Flying drone should fly straight across the cliff edge');
});

test('v1.4.0: reusable map registry loads Citadel Crossroads cleanly with distinct geometry', () => {
  const maps = listMaps();
  assert.ok(maps.length >= 2);
  assert.equal(getMapById('citadel_crossroads').id, 'citadel_crossroads');
  const state = createInitialState('P1', 'P2', [0, 2], 'citadel_crossroads');
  assert.equal(state.mapId, 'citadel_crossroads');
  assert.equal(state.rivers.length, 0);
  assert.equal(state.bridges.length, 0);
  assert.equal(state.elevations.length, 5); // 4 corner plateaus + 1 central citadel
  assert.equal(getElevationAt(state, 2000, 2000), 1);
});

test('v1.5.0: getNearestExteriorPoint aims directly at the closest exterior edge from every angle', () => {
  const cx = 540;
  const cy = 500;
  const r = BUILDING_SPECS.command.radius;
  const ur = UNIT_SPECS.worker.radius;
  const pad = 8;
  const expectedDist = r + ur + pad;

  const approaches = [
    { x: cx - 300, y: cy, label: 'west' },
    { x: cx + 300, y: cy, label: 'east' },
    { x: cx, y: cy - 300, label: 'north' },
    { x: cx, y: cy + 300, label: 'south' },
    { x: cx - 220, y: cy - 220, label: 'northwest' },
    { x: cx + 220, y: cy + 220, label: 'southeast' },
  ];

  for (const a of approaches) {
    const pt = getNearestExteriorPoint(a.x, a.y, cx, cy, r, ur, pad);
    const distFromCenter = Math.hypot(pt.x - cx, pt.y - cy);
    assert.ok(
      Math.abs(distFromCenter - expectedDist) < 0.01,
      `${a.label} exterior point should sit at radius ${expectedDist}, got ${distFromCenter}`
    );
    const dot = (a.x - cx) * (pt.x - cx) + (a.y - cy) * (pt.y - cy);
    const cosAngle = dot / (Math.hypot(a.x - cx, a.y - cy) * distFromCenter);
    assert.ok(cosAngle > 0.9999, `${a.label} exterior point must face the approaching worker directly`);
  }
});

test('v1.5.0: returning workers path directly to CC exterior edge without corner detours', () => {
  const state = createInitialState('P1', 'P2', [0, 2], 'highland_basin');
  // Clear default units to isolate a single returning worker
  state.units = [];
  const cc = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const ore = state.resources.find((res) => res.kind === 'ore' && Math.hypot(res.x - cc.x, res.y - cc.y) < 420)!;

  // Worker directly east of the CC carrying ore back (open side, away from ore cluster)
  const startX = cc.x + BUILDING_SPECS.command.radius + 130;
  const startY = cc.y;
  const w = spawnUnit(state, 0, 'worker', startX, startY);
  w.order = 'returnResource';
  w.targetId = ore.id;
  w.lastResourceId = ore.id;
  w.carryKind = 'ore';
  w.carryAmount = 10;

  let maxYDeviation = 0;
  let droppedOff = false;
  for (let i = 0; i < 60; i++) {
    stepSimulation(state, 0.05);
    maxYDeviation = Math.max(maxYDeviation, Math.abs(w.y - cc.y));
    if (w.carryAmount === 0 && (w.order as string) === 'gather') {
      droppedOff = true;
      break;
    }
  }
  assert.equal(droppedOff, true, 'Worker should reach CC exterior edge and drop off ore quickly');
  assert.ok(
    maxYDeviation < 22,
    `Worker returning directly from the east should not detour to top/bottom CC corners (max |dy|=${maxYDeviation.toFixed(1)}px)`
  );
});

test('v1.5.0: mining/returning workers float over non-mining units but still separate from other miners', () => {
  const state = createInitialState('P1', 'P2', [0, 2], 'highland_basin');
  state.units = [];
  const cc = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const ore = state.resources.find((res) => res.kind === 'ore' && Math.hypot(res.x - cc.x, res.y - cc.y) < 420)!;

  // 1. Floating over a stationary tank blocking the lane
  const laneX = cc.x + BUILDING_SPECS.command.radius + 95;
  const miner = spawnUnit(state, 0, 'worker', laneX, cc.y);
  miner.order = 'returnResource';
  miner.targetId = ore.id;
  miner.carryKind = 'ore';
  miner.carryAmount = 10;
  const blocker = spawnUnit(state, 0, 'tank', laneX, cc.y);
  blocker.order = 'idle';

  assert.equal(isMinerFloatingOrder(miner), true);
  assert.equal(isMinerFloatingOrder(blocker), false);

  stepSimulation(state, 0.05);
  const gapToTank = Math.hypot(miner.x - blocker.x, miner.y - blocker.y);
  assert.ok(
    gapToTank < UNIT_SPECS.worker.radius + UNIT_SPECS.tank.radius * 0.5,
    `Returning miner should float through stationary tank (gap=${gapToTank.toFixed(1)}px)`
  );

  // 2. Two mining workers overlapping still separate cleanly so 2-per-ore cap stays enforceable
  state.units = [];
  const m1 = spawnUnit(state, 0, 'worker', laneX, cc.y);
  const m2 = spawnUnit(state, 0, 'worker', laneX + 2, cc.y + 1);
  m1.order = 'gather';
  m1.targetId = ore.id;
  m2.order = 'gather';
  m2.targetId = ore.id;
  const initialGap = Math.hypot(m1.x - m2.x, m1.y - m2.y);

  assert.equal(isMinerFloatingOrder(m1), true);
  assert.equal(isMinerFloatingOrder(m2), true);

  stepSimulation(state, 0.05);
  const separatedGap = Math.hypot(m1.x - m2.x, m1.y - m2.y);
  assert.ok(
    separatedGap > initialGap,
    `Two actively mining workers must still separate from each other (${initialGap.toFixed(2)} -> ${separatedGap.toFixed(2)})`
  );
});

test('v1.6.0: unit ordered straight through a building side routes cleanly around on the first click without stalling', () => {
  const state = createInitialState('P1', 'P2', [0, 2], 'highland_basin');
  state.units = [];
  state.buildings = [];
  spawnBuilding(state, 0, 'command', 300, 300, true);
  spawnBuilding(state, 1, 'command', 3700, 3700, true);
  state.rivers = [];
  state.trees = [];
  state.elevations = [];
  state.cliffWalls = [];
  // Clear terrain center around (2000, 2000) so we test pure building wall avoidance
  const bX = 2000;
  const bY = 2000;
  const building = spawnBuilding(state, 0, 'factory', bX, bY, true);
  const bRad = BUILDING_SPECS[building.kind].radius;

  // Tank starts directly west of factory side and is ordered directly east through factory center
  const startX = bX - bRad - 90;
  const goalX = bX + bRad + 110;
  const tank = spawnUnit(state, 0, 'tank', startX, bY);
  applyCommand(state, 0, { type: 'move', unitIds: [tank.id], x: goalX, y: bY });

  for (let i = 0; i < 140; i++) {
    stepSimulation(state, 0.05);
    if (Math.hypot(tank.x - goalX, tank.y - bY) < 28) break;
  }

  const remaining = Math.hypot(tank.x - goalX, tank.y - bY);
  assert.ok(
    remaining < 35,
    `Tank should route cleanly around factory side on first click without stalling (remaining=${remaining.toFixed(1)}px, pos=${tank.x.toFixed(1)},${tank.y.toFixed(1)})`
  );
});

test('v1.6.0: placing a building mid-move bumps obstacleVersion and triggers automatic repath around it', () => {
  const state = createInitialState('P1', 'P2', [0, 2], 'highland_basin');
  state.units = [];
  state.buildings = [];
  spawnBuilding(state, 0, 'command', 300, 300, true);
  spawnBuilding(state, 1, 'command', 3700, 3700, true);
  state.rivers = [];
  state.trees = [];
  state.elevations = [];
  state.cliffWalls = [];
  const v0 = state.obstacleVersion ?? 0;

  const tank = spawnUnit(state, 0, 'tank', 1800, 2000);
  const goalX = 2220;
  applyCommand(state, 0, { type: 'move', unitIds: [tank.id], x: goalX, y: 2000 });
  advanceSeconds(state, 0.35);

  // Drop a depot directly ahead of the moving tank on the same y line
  spawnBuilding(state, 0, 'depot', 2020, 2000, true);
  assert.ok((state.obstacleVersion ?? 0) > v0, 'spawnBuilding must increment obstacleVersion');

  for (let i = 0; i < 140; i++) {
    stepSimulation(state, 0.05);
    if (Math.hypot(tank.x - goalX, tank.y - 2000) < 30) break;
  }

  const remaining = Math.hypot(tank.x - goalX, tank.y - 2000);
  assert.ok(
    remaining < 38,
    `Tank must automatically repath around newly placed building (remaining=${remaining.toFixed(1)}px, pos=${tank.x.toFixed(1)},${tank.y.toFixed(1)})`
  );
});

test('v1.6.0: Grand Frontier 8P supports 8 shuffled players on high ground and multi-faction victory logic', () => {
  assert.equal(getMapById('grand_frontier').players, 8);
  assert.equal(GRAND_FRONTIER_MAP.cornerStarts.length, 8);

  const roster = Array.from({ length: 8 }, (_, idx) => ({
    faction: idx as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7,
    name: `Cmdr ${idx + 1}`,
    isAi: idx > 0,
  }));

  // Deterministic RNG so shuffle test is repeatable
  let seed = 42;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const state = createMultiplayerState(roster, 'grand_frontier', rng);
  assert.equal(state.players.length, 8);
  assert.equal(state.mapId, 'grand_frontier');

  // Every player spawns a CC on a distinct high-ground plateau
  const seenCoords = new Set<string>();
  for (let f = 0; f < 8; f++) {
    const cc = state.buildings.find((b) => b.faction === f && b.kind === 'command');
    assert.ok(cc, `Faction ${f} must have a starting Command Center`);
    assert.equal(getElevationAt(state, cc.x, cc.y), 1, `Faction ${f} CC must start on high ground`);
    const key = `${Math.round(cc.x)},${Math.round(cc.y)}`;
    assert.equal(seenCoords.has(key), false, `Faction ${f} must not overlap another start`);
    seenCoords.add(key);
  }

  // Eliminating 6 of 8 factions must NOT finish the match yet (2 alive)
  state.buildings = state.buildings.filter((b) => b.faction === 0 || b.faction === 3);
  stepSimulation(state, 0.05);
  assert.equal(state.finished, false, 'Match continues while 2+ factions still have buildings');

  // Eliminating faction 3 leaves only faction 0 -> Victory
  state.buildings = state.buildings.filter((b) => b.faction === 0);
  stepSimulation(state, 0.05);
  assert.equal(state.finished, true, 'Match finishes when only 1 faction remains');
  assert.equal(state.winner, 0);
});

test('v1.6.0: lobbyRules enforces map caps, slot edits, 2-player start gate, chat sanitization, and uptime', () => {
  assert.equal(clampMaxPlayers(12), 8);
  assert.equal(clampMaxPlayers(1), 2);
  assert.equal(clampMaxPlayers(4), 4);
  assert.equal(isValidDifficulty('hard'), true);
  assert.equal(isValidDifficulty('impossible'), false);
  assert.equal(isValidHostSlotMode('ai'), true);
  assert.equal(isValidHostSlotMode('human'), false);

  const slots = createLobbySlots(4, 'host-1', 'HostUser');
  assert.equal(slots.length, 4);
  assert.equal(slots[0].mode, 'human');
  assert.equal(slots[0].isHost, true);
  assert.equal(countLobbyStats(slots).canStart, false, 'Cannot start with only 1 player');

  // Adding 1 AI makes canStart true
  slots[1] = { ...slots[1], mode: 'ai', name: 'AI (Normal)', aiDifficulty: 'normal' };
  const withAi = countLobbyStats(slots);
  assert.equal(withAi.activeCount, 2);
  assert.equal(withAi.humanCount, 1);
  assert.equal(withAi.aiCount, 1);
  assert.equal(withAi.canStart, true);

  // Adding a human guest into first open slot (#2)
  assert.equal(findFirstOpenSlot(slots), 2);
  slots[2] = { ...slots[2], mode: 'human', clientId: 'guest-2', name: 'Guest', connected: true };
  // Resizing down to 2 slots must report ejected client guest-2
  const resized = resizeLobbySlots(slots, 2);
  assert.equal(resized.slots.length, 2);
  assert.deepEqual(resized.ejectedClientIds, ['guest-2']);

  // Sanitization & uptime formatting
  assert.equal(sanitizeCallsign('  <b>Ace</b>  ', 'Commander'), 'bAceb');
  assert.equal(sanitizeCallsign('   ', 'Commander'), 'Commander');
  assert.equal(sanitizeChatText('  hello   world\n\n! '), 'hello world !');
  assert.equal(sanitizeChatText('x'.repeat(300)).length, 240);
  assert.equal(formatLobbyUptime(1000, 66000), '01:05');
  assert.equal(formatLobbyUptime(1000, 3665000), '1:01:04');
});

test('v1.7.0: networkUtils normalizes Wi-Fi host URLs, sanitizes LAN URLs, and bundles host-relayed matches', () => {
  assert.equal(extractHostFromInput('  192.168.1.42:3000/// '), '192.168.1.42:3000');
  assert.equal(buildWsUrl('', 'https:', 'example.com'), 'wss://example.com/ws');
  assert.equal(buildWsUrl('', 'http:', '192.168.1.42:3000'), 'ws://192.168.1.42:3000/ws');
  assert.equal(buildWsUrl('192.168.1.42:3000'), 'ws://192.168.1.42:3000/ws');
  assert.equal(buildWsUrl('http://192.168.43.1:3000/'), 'ws://192.168.43.1:3000/ws');
  assert.equal(buildWsUrl('https://play.example.com'), 'wss://play.example.com/ws');
  assert.equal(buildWsUrl('ws://127.0.0.1:3000/ws'), 'ws://127.0.0.1:3000/ws');

  assert.deepEqual(
    sanitizeLanUrls(['http://192.168.1.5:3000', 'javascript:alert(1)', 42, 'https://10.0.0.2:3000']),
    ['http://192.168.1.5:3000', 'https://10.0.0.2:3000']
  );

  // Android embedded host creates authoritative match bundle for mixed human + AI slots
  const slots = createLobbySlots(4, 'host-android', 'PhoneHost');
  slots[1] = { ...slots[1], mode: 'human', clientId: 'guest-ios', name: 'GuestIOS', connected: true };
  slots[2] = { ...slots[2], mode: 'ai', name: 'AI (HARD)', aiDifficulty: 'hard' };
  const bundle = createRelayMatchBundle(slots, 'highland_basin', () => 0.25);
  assert.equal(bundle.state.players.length, 3);
  assert.equal(bundle.aiAgents.length, 1);
  assert.equal(bundle.aiAgents[0].faction, 2);
  assert.equal(bundle.aiAgents[0].difficulty, 'hard');
  assert.equal(bundle.activeSlots.length, 3);
});

test('starting workers form a side-by-side row facing mineral ore and auto-mine immediately in skirmish & multiplayer', () => {
  const skirmish = createInitialState('P1', 'P2', [0, 2]);
  for (const faction of [0, 1] as const) {
    const cmd = skirmish.buildings.find((b) => b.faction === faction && b.kind === 'command')!;
    const workers = skirmish.units.filter((u) => u.faction === faction && u.kind === 'worker');
    assert.equal(workers.length, 5);
    assert.equal(
      skirmish.units.filter((u) => u.faction === faction && u.kind !== 'worker').length,
      0
    );
    assert.ok(workers.every((w) => w.order === 'gather' && w.targetId !== null));
    const oreNodes = skirmish.resources
      .filter((r) => r.kind === 'ore' && Math.hypot(r.x - cmd.x, r.y - cmd.y) < 520)
      .sort((a, b) => Math.hypot(a.x - cmd.x, a.y - cmd.y) - Math.hypot(b.x - cmd.x, b.y - cmd.y))
      .slice(0, 5);
    const oreCx = oreNodes.reduce((s, r) => s + r.x, 0) / oreNodes.length;
    const oreCy = oreNodes.reduce((s, r) => s + r.y, 0) / oreNodes.length;
    const dirLen = Math.hypot(oreCx - cmd.x, oreCy - cmd.y);
    const dx = (oreCx - cmd.x) / dirLen;
    const dy = (oreCy - cmd.y) / dirLen;
    // Every worker sits along the exact same line (dot product with dir toward ore) next to CC
    const dists = workers.map((w) => (w.x - cmd.x) * dx + (w.y - cmd.y) * dy);
    const spread = Math.max(...dists) - Math.min(...dists);
    assert.ok(spread < 1, `Expected side-by-side row, got depth spread ${spread}`);
    assert.ok(dists.every((d) => d > BUILDING_SPECS.command.radius));
  }

  const mp = createMultiplayerState(
    [
      { faction: 0, name: 'Host' },
      { faction: 1, name: 'Guest' },
    ],
    'highland_basin',
    () => 0.1
  );
  for (const faction of [0, 1] as const) {
    const workers = mp.units.filter((u) => u.faction === faction && u.kind === 'worker');
    assert.equal(workers.length, 5);
    assert.equal(mp.units.filter((u) => u.faction === faction && u.kind !== 'worker').length, 0);
    assert.ok(workers.every((w) => w.order === 'gather'));
  }
});

test('build times, production times, special research durations, and supply gradient color match balance rules', () => {
  // Depot +75% from 6.5; Factory exactly 175% of new Depot
  assert.equal(BUILDING_SPECS.depot.buildTime, 6.5 * 1.75);
  assert.equal(BUILDING_SPECS.factory.buildTime, BUILDING_SPECS.depot.buildTime * 1.75);

  // All other buildings +25%
  assert.equal(BUILDING_SPECS.command.buildTime, 16 * 1.25);
  assert.equal(BUILDING_SPECS.turret.buildTime, 7.5 * 1.25);
  assert.equal(BUILDING_SPECS.aa.buildTime, 8.5 * 1.25);
  assert.equal(BUILDING_SPECS.research.buildTime, 11 * 1.25);
  assert.equal(BUILDING_SPECS.sat.buildTime, 10 * 1.25);
  assert.equal(BUILDING_SPECS.heliport.buildTime, 14 * 1.25);
  assert.equal(BUILDING_SPECS.advResearch.buildTime, 18 * 1.25);

  // All units +25%
  assert.equal(UNIT_SPECS.worker.buildTime, 6 * 1.25);
  assert.equal(UNIT_SPECS.buggy.buildTime, 5.5 * 1.25);
  assert.equal(UNIT_SPECS.tank.buildTime, 8.5 * 1.25);
  assert.equal(UNIT_SPECS.siege.buildTime, 11.5 * 1.25);
  assert.equal(UNIT_SPECS.truck.buildTime, 9 * 1.25);
  assert.equal(UNIT_SPECS.drone.buildTime, 7 * 1.25);
  assert.equal(UNIT_SPECS.transport.buildTime, 12 * 1.25);

  // Special upgrades strictly scale with the upgraded unit's build time
  assert.ok(SPECIAL_RESEARCH_SPECS.buggyBoost.duration < SPECIAL_RESEARCH_SPECS.tankArmor.duration);
  assert.ok(SPECIAL_RESEARCH_SPECS.tankArmor.duration < SPECIAL_RESEARCH_SPECS.siegeMode.duration);
  assert.ok(
    SPECIAL_RESEARCH_SPECS.siegeMode.duration < SPECIAL_RESEARCH_SPECS.transportAfterburners.duration
  );

  // Supply color transitions smoothly from green -> red as usage approaches cap
  const lowHue = Number(getSupplyUsedColor(3, 12).match(/hsl\((\d+)/)?.[1]);
  const midHue = Number(getSupplyUsedColor(9, 12).match(/hsl\((\d+)/)?.[1]);
  const capHue = Number(getSupplyUsedColor(12, 12).match(/hsl\((\d+)/)?.[1]);
  const overHue = Number(getSupplyUsedColor(14, 12).match(/hsl\((\d+)/)?.[1]);
  assert.ok(lowHue >= 120, `low supply should be green, got hue ${lowHue}`);
  assert.ok(midHue < lowHue && midHue > 0, `mid supply should transition toward red, got hue ${midHue}`);
  assert.equal(capHue, 0);
  assert.equal(overHue, 0);
});

test('pickFeaturedUnit returns the highest-cost most-advanced unit from mixed selections', () => {
  assert.equal(pickFeaturedUnit([]), null);
  assert.equal(pickFeaturedUnit([{ kind: 'worker' as const }])?.kind, 'worker');
  // Tank beats workers & buggies
  assert.equal(
    pickFeaturedUnit([
      { kind: 'worker' as const },
      { kind: 'buggy' as const },
      { kind: 'tank' as const },
    ])?.kind,
    'tank'
  );
  // Siege Walker beats Tank & Drone & Truck
  assert.equal(
    pickFeaturedUnit([
      { kind: 'tank' as const },
      { kind: 'drone' as const },
      { kind: 'siege' as const },
      { kind: 'truck' as const },
    ])?.kind,
    'siege'
  );
});

test('unit role categorization and pickMostDamaged select lowest HP ratio with distance tie-break', () => {
  assert.equal(getUnitRole('worker'), 'worker');
  assert.equal(isWorkerUnit('worker'), true);
  assert.equal(isCombatUnit('worker'), false);
  assert.equal(getUnitRole('tank'), 'combat');
  assert.equal(getUnitRole('buggy'), 'combat');
  assert.equal(getUnitRole('siege'), 'combat');
  assert.equal(isCombatUnit('tank'), true);
  assert.equal(getUnitRole('drone'), 'support');
  assert.equal(getUnitRole('transport'), 'transport');
  assert.equal(getUnitRole('truck'), 'harvester');

  const a = { id: 1, hp: 90, maxHp: 100, d: 10 }; // 90%
  const b = { id: 2, hp: 30, maxHp: 100, d: 200 }; // 30% (most damaged even though farther)
  const c = { id: 3, hp: 50, maxHp: 100, d: 5 }; // 50%
  assert.equal(pickMostDamaged([a, b, c], (x) => x.d)?.id, 2);

  // Tie-break by closest distance
  const t1 = { id: 10, hp: 50, maxHp: 100, d: 120 };
  const t2 = { id: 11, hp: 50, maxHp: 100, d: 40 };
  assert.equal(pickMostDamaged([t1, t2], (x) => x.d)?.id, 11);
});

test('target-lock verification VFX timing curve matches 200ms fade-in, 2 turns in 1.25s, and 359ms fade-out', () => {
  assert.equal(getTargetLockOpacity(0), 0);
  assert.ok(Math.abs(getTargetLockOpacity(0.1) - TARGET_LOCK_MAX_ALPHA * 0.5) < 1e-4);
  assert.ok(Math.abs(getTargetLockOpacity(0.2) - TARGET_LOCK_MAX_ALPHA) < 1e-4);
  assert.ok(Math.abs(getTargetLockOpacity(0.8) - TARGET_LOCK_MAX_ALPHA) < 1e-4);
  assert.ok(Math.abs(getTargetLockOpacity(TARGET_LOCK_SPIN_SEC) - TARGET_LOCK_MAX_ALPHA) < 1e-4);
  assert.ok(getTargetLockOpacity(TARGET_LOCK_SPIN_SEC + 0.18) > 0 && getTargetLockOpacity(TARGET_LOCK_SPIN_SEC + 0.18) < TARGET_LOCK_MAX_ALPHA);
  assert.equal(getTargetLockOpacity(TARGET_LOCK_TOTAL_SEC), 0);
  assert.equal(getTargetLockOpacity(TARGET_LOCK_TOTAL_SEC + 0.5), 0);

  // 2 full rotations (4π) over 1.25s
  assert.equal(getTargetLockAngle(0), 0);
  assert.ok(Math.abs(getTargetLockAngle(TARGET_LOCK_SPIN_SEC / 2) - Math.PI * 2) < 1e-4);
  assert.ok(Math.abs(getTargetLockAngle(TARGET_LOCK_SPIN_SEC) - Math.PI * 4) < 1e-4);
  assert.ok(Math.abs(getTargetLockAngle(TARGET_LOCK_TOTAL_SEC) - Math.PI * 4) < 1e-4);
});

test('worker auto-repair interrupts structure repair for damaged friendly unit, honors leash snapback, and protects direct structure repair', () => {
  const state = createInitialState();
  state.units = [];
  state.buildings = [];
  state.obstacles = [];
  state.trees = [];
  state.players[0].ore = 2000;
  state.players[0].gas = 1000;
  spawnBuilding(state, 0, 'command', 400, 400, true);
  spawnBuilding(state, 1, 'command', 3600, 3600, true);

  const leader = spawnUnit(state, 0, 'tank', 1200, 1200);
  const worker = spawnUnit(state, 0, 'worker', 1235, 1200);
  const depot = spawnBuilding(state, 0, 'depot', 1260, 1200, true);
  depot.hp = 120;

  // Worker follows healthy leader -> starts AUTO-repairing nearby damaged depot
  applyCommand(state, 0, { type: 'follow', unitIds: [worker.id], targetId: leader.id }, []);
  stepSimulation(state, 0.05);
  assert.equal(worker.order, 'repair');
  assert.equal(worker.targetId, depot.id);
  assert.equal(worker.autoRepairing, true);

  // Two damaged friendly units appear inside proximity (allyB is more damaged than allyA!)
  const allyA = spawnUnit(state, 0, 'buggy', 1245, 1215);
  allyA.hp = allyA.maxHp * 0.7;
  const allyB = spawnUnit(state, 0, 'tank', 1280, 1225);
  allyB.hp = allyB.maxHp * 0.25;
  stepSimulation(state, 0.05);
  assert.equal(worker.order, 'repair', 'Worker switches immediately off auto-repaired structure to unit');
  assert.equal(worker.targetId, allyB.id, 'Worker picks the MOST damaged friendly unit first');
  assert.equal(worker.autoRepairing, true);

  // Leash snapback: leader moves outside WORKER_REPAIR_LEASH -> worker immediately abandons auto-repair to follow leader!
  leader.x = worker.x + WORKER_REPAIR_LEASH + 120;
  leader.y = worker.y;
  stepSimulation(state, 0.05);
  assert.equal(worker.order, 'follow', 'Worker stops auto-repair when leash target moves outside leash radius');
  assert.equal(worker.targetId, leader.id);
  assert.equal(worker.autoRepairing, false);

  // Direct player-issued structure repair is NOT preempted by nearby damaged units
  const w2 = spawnUnit(state, 0, 'worker', 1235, 1200);
  depot.hp = 120;
  applyCommand(state, 0, { type: 'repair', unitIds: [w2.id], targetId: depot.id }, []);
  assert.equal(w2.autoRepairing, false);
  stepSimulation(state, 0.05);
  assert.equal(w2.order, 'repair');
  assert.equal(w2.targetId, depot.id, 'Direct structure repair must NOT break off for nearby damaged units');
});

test('applyCommand emits targetLock events with friendly, enemy, and neutral relations', () => {
  const state = createInitialState();
  state.units = [];
  state.buildings = [];
  state.obstacles = [];
  state.trees = [];
  spawnBuilding(state, 0, 'command', 400, 400, true);
  spawnBuilding(state, 1, 'command', 3600, 3600, true);
  const w = spawnUnit(state, 0, 'worker', 600, 600);
  const t = spawnUnit(state, 0, 'tank', 650, 600);
  const enemy = spawnUnit(state, 1, 'tank', 800, 600);
  const ore = state.resources.find((r) => r.kind === 'ore' && r.amount > 0)!;

  const evFollow: FxEvent[] = [];
  applyCommand(state, 0, { type: 'follow', unitIds: [w.id], targetId: t.id }, evFollow);
  const lockFollow = evFollow.find((e) => e.type === 'targetLock');
  assert.equal(lockFollow?.relation, 'friendly');
  assert.equal(lockFollow?.targetId, t.id);

  const evAtk: FxEvent[] = [];
  applyCommand(state, 0, { type: 'attackTarget', unitIds: [t.id], targetId: enemy.id }, evAtk);
  const lockAtk = evAtk.find((e) => e.type === 'targetLock');
  assert.equal(lockAtk?.relation, 'enemy');
  assert.equal(lockAtk?.targetId, enemy.id);

  const evGather: FxEvent[] = [];
  applyCommand(state, 0, { type: 'gather', unitIds: [w.id], resourceId: ore.id }, evGather);
  const lockGather = evGather.find((e) => e.type === 'targetLock');
  assert.equal(lockGather?.relation, 'neutral');
  assert.equal(lockGather?.targetType, 'resource');
  assert.equal(lockGather?.targetId, ore.id);
});

test('minimap under-attack flash curve matches 0->0.40->0 over 400ms, 100ms break, 3 cycles (1400ms)', () => {
  assert.equal(MINIMAP_ALERT_TOTAL_MS, 1400);
  assert.equal(getMinimapAlertAlpha(-10), 0);
  assert.equal(getMinimapAlertAlpha(0), 0);
  assert.ok(Math.abs(getMinimapAlertAlpha(100) - MINIMAP_ALERT_PEAK_ALPHA * 0.5) < 1e-4);
  assert.ok(Math.abs(getMinimapAlertAlpha(200) - MINIMAP_ALERT_PEAK_ALPHA) < 1e-4);
  assert.ok(Math.abs(getMinimapAlertAlpha(300) - MINIMAP_ALERT_PEAK_ALPHA * 0.5) < 1e-4);
  assert.equal(getMinimapAlertAlpha(400), 0);
  assert.equal(getMinimapAlertAlpha(450), 0); // inside 100ms break
  assert.ok(Math.abs(getMinimapAlertAlpha(700) - MINIMAP_ALERT_PEAK_ALPHA) < 1e-4); // cycle 2 peak
  assert.equal(getMinimapAlertAlpha(900), 0);
  assert.equal(getMinimapAlertAlpha(950), 0); // inside 100ms break 2
  assert.ok(Math.abs(getMinimapAlertAlpha(1200) - MINIMAP_ALERT_PEAK_ALPHA) < 1e-4); // cycle 3 peak
  assert.equal(getMinimapAlertAlpha(1400), 0);
  assert.equal(getMinimapAlertAlpha(1500), 0);
});

test('shouldShowUnderAttackAlert suppresses on-screen attacks and enforces cooldowns', () => {
  const vp = { left: 100, top: 100, right: 900, bottom: 700 };
  // Inside viewport -> suppressed
  assert.equal(shouldShowUnderAttackAlert(10000, 500, 400, vp, []), false);
  // Outside viewport -> allowed
  assert.equal(shouldShowUnderAttackAlert(10000, 2000, 2000, vp, []), true);
  // Global cooldown blocks another off-screen alert shortly after
  const recent = [{ x: 2000, y: 2000, atMs: 10000 }];
  assert.equal(shouldShowUnderAttackAlert(12000, 3000, 3000, vp, recent), false);
  // Past global cooldown, different location -> allowed
  assert.equal(shouldShowUnderAttackAlert(15000, 3000, 3000, vp, recent), true);
  // Past global cooldown, same location inside per-location cooldown -> suppressed
  assert.equal(shouldShowUnderAttackAlert(16000, 2100, 2050, vp, recent), false);
  // Past per-location cooldown -> allowed again
  assert.equal(shouldShowUnderAttackAlert(23000, 2100, 2050, vp, recent), true);
});

test('getUnitWeaponMeta and getHealthGradientColor return valid tactical values', () => {
  const tankW = getUnitWeaponMeta('tank', 40, false, 0);
  assert.ok(tankW.minDmg > 0 && tankW.maxDmg >= tankW.minDmg);
  assert.equal(tankW.isUpgradable, true);
  assert.equal(tankW.iconType, 'shell');

  const siegeW = getUnitWeaponMeta('siege', 95, true, 78);
  assert.equal(siegeW.iconType, 'siege');
  assert.equal(siegeW.splashRadius, 78);

  const truckW = getUnitWeaponMeta('truck', 0, false, 0);
  assert.equal(truckW.iconType, 'none');
  assert.equal(truckW.isUpgradable, false);

  assert.equal(getHealthGradientColor(0, 100), 'hsl(0, 88%, 50%)');
  assert.equal(getHealthGradientColor(50, 100), 'hsl(48, 88%, 50%)');
  assert.equal(getHealthGradientColor(100, 100), 'hsl(136, 88%, 50%)');
});

test('terrain orders emit terrainX verification markers with distinct colors', () => {
  const state = createInitialState();
  state.units = [];
  state.buildings = [];
  state.obstacles = [];
  state.trees = [];
  const tank = spawnUnit(state, 0, 'tank', 500, 500);

  const evMove: FxEvent[] = [];
  applyCommand(state, 0, { type: 'move', unitIds: [tank.id], x: 700, y: 700 }, evMove);
  assert.equal(evMove.find((e) => e.type === 'terrainX')?.color, '#38bdf8');

  const evAtk: FxEvent[] = [];
  applyCommand(state, 0, { type: 'attackMove', unitIds: [tank.id], x: 800, y: 800 }, evAtk);
  assert.equal(evAtk.find((e) => e.type === 'terrainX')?.color, '#ef4444');

  const evPat: FxEvent[] = [];
  applyCommand(state, 0, { type: 'patrol', unitIds: [tank.id], x: 900, y: 900 }, evPat);
  assert.equal(evPat.find((e) => e.type === 'terrainX')?.color, '#f59e0b');
});

test('kill counter increments strictly on killing blow for units and defensive turrets', () => {
  const state = createInitialState();
  state.units = [];
  state.buildings = [];
  state.obstacles = [];
  state.trees = [];
  spawnBuilding(state, 0, 'command', 300, 300, true);
  spawnBuilding(state, 1, 'command', 3700, 3700, true);

  const tank = spawnUnit(state, 0, 'tank', 600, 600);
  const target = spawnUnit(state, 1, 'buggy', 690, 600);
  target.hp = 15; // One hit kill
  assert.equal(tank.kills, 0);

  const allEvents: FxEvent[] = [];
  applyCommand(state, 0, { type: 'attackTarget', unitIds: [tank.id], targetId: target.id }, allEvents);
  for (let i = 0; i < 40; i++) {
    allEvents.push(...stepSimulation(state, 0.05));
    if (!state.units.some((u) => u.id === target.id)) break;
  }
  assert.equal(state.units.some((u) => u.id === target.id), false, 'Enemy buggy should be destroyed');
  assert.equal(tank.kills, 1, 'Tank should earn exactly 1 kill credit for the killing blow');
  assert.ok(allEvents.some((e) => e.type === 'underAttack' && e.faction === 1 && e.entityType === 'unit'));

  // Defensive turret kill credit
  const turret = spawnBuilding(state, 0, 'turret', 1000, 1000, true);
  const invader = spawnUnit(state, 1, 'worker', 1090, 1000);
  invader.hp = 10;
  for (let i = 0; i < 50; i++) {
    stepSimulation(state, 0.05);
    if (!state.units.some((u) => u.id === invader.id)) break;
  }
  assert.equal(turret.kills, 1, 'Turret should earn 1 kill credit for destroying the invader');
});



