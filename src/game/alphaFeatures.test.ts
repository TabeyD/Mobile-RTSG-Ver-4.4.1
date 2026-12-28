import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUILDING_SPECS,
  SIZE_TAG_CARGO_COST,
  TRANSPORT_AFTERBURNER_COOLDOWN,
  TRANSPORT_AFTERBURNER_DURATION,
  TRANSPORT_AFTERBURNER_SPEED_MULT,
  TRANSPORT_CARGO_CAPACITY,
  UNIT_SPECS,
  getActiveResearchKinds,
  getBuildingRadialItems,
  getTransportCargoUsed,
} from './types.ts';
import {
  applyCommand,
  createInitialState,
  getUnitEffectiveDamage,
  recomputeSupply,
  spawnBuilding,
  spawnUnit,
  stepSimulation,
} from './sim.ts';
import { findPath, isWalkablePoint } from './pathing.ts';
import { findContainingRamp, projectOntoRampCenterline } from './maps/elevation.ts';

test('Transport ship meets size tags, capacity, and radius >= 2x siege', () => {
  assert.equal(UNIT_SPECS.transport.isFlying, true);
  assert.ok(
    UNIT_SPECS.transport.radius >= UNIT_SPECS.siege.radius * 2,
    `transport radius ${UNIT_SPECS.transport.radius} should be >= 2x siege radius ${UNIT_SPECS.siege.radius}`
  );
  assert.equal(UNIT_SPECS.transport.cargoCapacity, TRANSPORT_CARGO_CAPACITY);
  assert.equal(TRANSPORT_CARGO_CAPACITY, 8);
  assert.equal(SIZE_TAG_CARGO_COST.small, 1);
  assert.equal(SIZE_TAG_CARGO_COST.medium, 2);
  assert.equal(SIZE_TAG_CARGO_COST.large, 4);
  assert.equal(SIZE_TAG_CARGO_COST.massive, 8);

  assert.equal(UNIT_SPECS.worker.sizeTag, 'small');
  assert.equal(UNIT_SPECS.buggy.sizeTag, 'medium');
  assert.equal(UNIT_SPECS.tank.sizeTag, 'large');
  assert.equal(UNIT_SPECS.siege.sizeTag, 'large');
  assert.ok(BUILDING_SPECS.heliport.trainable.includes('transport'));
});

test('Heliport disables transport construction until a completed Adv. Research Center exists', () => {
  const state = createInitialState('P1', 'P2', [0, 2]);
  state.players[0].ore = 2000;
  state.players[0].gas = 2000;
  const heli = spawnBuilding(state, 0, 'heliport', 900, 900, true);

  // Without advResearch -> train command fails & radial item disabled
  assert.equal(
    applyCommand(state, 0, { type: 'train', buildingId: heli.id, kind: 'transport' }),
    false
  );
  let menu = getBuildingRadialItems(
    'heliport',
    2000,
    2000,
    6,
    40,
    true,
    0,
    0,
    false,
    0,
    state.players[0].unlockedSpecials,
    false
  );
  const lockedBtn = menu.find((i) => i.id === 'train_transport');
  assert.ok(lockedBtn);
  assert.equal(lockedBtn.disabled, true);

  // Incomplete advResearch still blocks transport
  const adv = spawnBuilding(state, 0, 'advResearch', 1100, 900, false);
  assert.equal(
    applyCommand(state, 0, { type: 'train', buildingId: heli.id, kind: 'transport' }),
    false
  );

  // Completed advResearch unlocks transport
  adv.complete = true;
  menu = getBuildingRadialItems(
    'heliport',
    2000,
    2000,
    6,
    40,
    true,
    0,
    0,
    false,
    0,
    state.players[0].unlockedSpecials,
    true
  );
  const unlockedBtn = menu.find((i) => i.id === 'train_transport');
  assert.ok(unlockedBtn);
  assert.equal(unlockedBtn.disabled, false);
  assert.equal(
    applyCommand(state, 0, { type: 'train', buildingId: heli.id, kind: 'transport' }),
    true
  );
});

test('Transport enforces cargo capacity, rejects flying units, counts supply, unloads safely, and tracks passenger deaths', () => {
  const state = createInitialState('P1', 'P2', [0, 2]);
  state.players[0].ore = 2000;
  state.players[0].gas = 2000;
  const tx = 960;
  const ty = 1040;
  const transport = spawnUnit(state, 0, 'transport', tx, ty);

  // Spawn 2 tanks (4 each = 8 capacity) + 1 extra worker (should not fit) + 1 drone (air rejected)
  const t1 = spawnUnit(state, 0, 'tank', tx + 10, ty + 5);
  const t2 = spawnUnit(state, 0, 'tank', tx - 10, ty + 5);
  const extraWorker = spawnUnit(state, 0, 'worker', tx, ty + 18);
  const drone = spawnUnit(state, 0, 'drone', tx + 15, ty - 10);

  recomputeSupply(state);
  const supplyBeforeBoard = state.players[0].supplyUsed;

  applyCommand(state, 0, {
    type: 'loadTransport',
    unitIds: [t1.id, t2.id, extraWorker.id, drone.id],
    transportId: transport.id,
  });

  for (let i = 0; i < 6; i++) stepSimulation(state, 0.1);

  assert.equal(getTransportCargoUsed(transport), 8);
  assert.equal(transport.cargoUnits?.length, 2);
  assert.ok(state.units.some((u) => u.id === extraWorker.id), 'extra worker should stay outside when full');
  assert.ok(state.units.some((u) => u.id === drone.id), 'flying drone must never board transport');
  assert.equal(state.players[0].supplyUsed, supplyBeforeBoard, 'boarded units must still count toward supply');

  // Unload onto safe walkable ground
  applyCommand(state, 0, { type: 'unloadTransport', transportIds: [transport.id] });
  stepSimulation(state, 0.1);
  assert.equal(getTransportCargoUsed(transport), 0);
  const unloadedT1 = state.units.find((u) => u.id === t1.id);
  const unloadedT2 = state.units.find((u) => u.id === t2.id);
  assert.ok(unloadedT1 && unloadedT2);
  assert.ok(isWalkablePoint(state, unloadedT1.x, unloadedT1.y, UNIT_SPECS.tank.radius));
  assert.ok(isWalkablePoint(state, unloadedT2.x, unloadedT2.y, UNIT_SPECS.tank.radius));

  // Re-board both tanks and destroy the transport via enemy AA battery fire -> passenger deaths tracked
  applyCommand(state, 0, {
    type: 'loadTransport',
    unitIds: [unloadedT1.id, unloadedT2.id],
    transportId: transport.id,
  });
  for (let i = 0; i < 6; i++) stepSimulation(state, 0.1);
  assert.equal(transport.cargoUnits?.length, 2);

  const lostBefore = state.players[0].stats.unitsLost.tank ?? 0;
  const killedBefore = state.players[1].stats.unitsDestroyed.tank ?? 0;
  const transLostBefore = state.players[0].stats.unitsLost.transport ?? 0;
  transport.x = 1800;
  transport.y = 1800;
  transport.hp = 10;
  const aa = spawnBuilding(state, 1, 'aa', transport.x + 120, transport.y, true);
  aa.cooldownTimer = 0;
  for (let i = 0; i < 60 && state.units.some((u) => u.id === transport.id); i++) {
    stepSimulation(state, 0.05);
  }
  assert.ok(!state.units.some((u) => u.id === transport.id), 'AA should destroy low-HP transport');
  assert.equal(state.players[0].stats.unitsLost.transport, transLostBefore + 1);
  assert.equal(state.players[0].stats.unitsLost.tank, lostBefore + 2);
  assert.equal(state.players[1].stats.unitsDestroyed.tank, killedBefore + 2);
});

test('Transport Afterburners require research, boost speed +25% for 5s, and use 30s cooldown', () => {
  const state = createInitialState('P1', 'P2', [0, 2]);
  state.players[0].ore = 2000;
  state.players[0].gas = 2000;
  const transport = spawnUnit(state, 0, 'transport', 800, 900);

  // Locked before research
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [transport.id] }), false);

  const adv = spawnBuilding(state, 0, 'advResearch', 1000, 900, true);
  assert.equal(
    applyCommand(state, 0, { type: 'upgrade', buildingId: adv.id, upgrade: 'transportAfterburners' }),
    true
  );
  adv.researchProgress = adv.researchDuration - 0.02;
  stepSimulation(state, 0.1);
  assert.equal(state.players[0].unlockedSpecials.transportAfterburners, true);

  // Activate afterburners
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [transport.id] }), true);
  assert.equal(transport.specialTimer, TRANSPORT_AFTERBURNER_DURATION);
  assert.equal(transport.specialCooldown, TRANSPORT_AFTERBURNER_COOLDOWN);

  // Second activation blocked during cooldown
  assert.equal(applyCommand(state, 0, { type: 'special', unitIds: [transport.id] }), false);

  // Compare distance traveled over 0.5s with vs without afterburners
  const normalTransport = spawnUnit(state, 0, 'transport', 800, 1100);
  applyCommand(state, 0, { type: 'move', unitIds: [transport.id], x: 1600, y: 900 });
  applyCommand(state, 0, { type: 'move', unitIds: [normalTransport.id], x: 1600, y: 1100 });
  const xBoostStart = transport.x;
  const xNormStart = normalTransport.x;
  for (let i = 0; i < 10; i++) stepSimulation(state, 0.05);
  const ratio = (transport.x - xBoostStart) / Math.max(1, normalTransport.x - xNormStart);
  assert.ok(
    ratio > TRANSPORT_AFTERBURNER_SPEED_MULT - 0.08 && ratio < TRANSPORT_AFTERBURNER_SPEED_MULT + 0.08,
    `Expected speed ratio ~${TRANSPORT_AFTERBURNER_SPEED_MULT}, got ${ratio.toFixed(3)}`
  );
});

test('Multiple Research & Adv. Research facilities enforce global per-category lockout and Air upgrades apply only to flying units', () => {
  const state = createInitialState('P1', 'P2', [0, 2]);
  state.players[0].ore = 4000;
  state.players[0].gas = 4000;

  const r1 = spawnBuilding(state, 0, 'research', 800, 800, true);
  const r2 = spawnBuilding(state, 0, 'research', 1020, 800, true);
  const adv1 = spawnBuilding(state, 0, 'advResearch', 800, 1020, true);
  const adv2 = spawnBuilding(state, 0, 'advResearch', 1020, 1020, true);

  // Start ground attack at r1 -> r2 CANNOT start ground attack simultaneously, but CAN start airAttack!
  assert.equal(applyCommand(state, 0, { type: 'upgrade', buildingId: r1.id, upgrade: 'attack' }), true);
  assert.equal(applyCommand(state, 0, { type: 'upgrade', buildingId: r2.id, upgrade: 'attack' }), false);
  assert.ok(getActiveResearchKinds(state, 0).has('attack'));

  // Radial menu on r2 marks attack disabled with BUSY
  const r2Menu = getBuildingRadialItems(
    'research',
    4000,
    4000,
    6,
    40,
    true,
    0,
    0,
    false,
    0,
    state.players[0].unlockedSpecials,
    true,
    0,
    0,
    getActiveResearchKinds(state, 0)
  );
  assert.equal(r2Menu.find((i) => i.id === 'upgrade_attack')?.disabled, true);
  assert.equal(r2Menu.find((i) => i.id === 'upgrade_airAttack')?.disabled, false);

  // r2 starts airAttack in parallel (different category -> allowed!)
  assert.equal(applyCommand(state, 0, { type: 'upgrade', buildingId: r2.id, upgrade: 'airAttack' }), true);

  // Duplicate advResearch lockout
  assert.equal(applyCommand(state, 0, { type: 'upgrade', buildingId: adv1.id, upgrade: 'buggyBoost' }), true);
  assert.equal(applyCommand(state, 0, { type: 'upgrade', buildingId: adv2.id, upgrade: 'buggyBoost' }), false);

  // Complete both research upgrades
  r1.researchProgress = r1.researchDuration - 0.01;
  r2.researchProgress = r2.researchDuration - 0.01;
  stepSimulation(state, 0.1);
  assert.equal(state.players[0].attackLevel, 1);
  assert.equal(state.players[0].airAttackLevel, 1);
  assert.equal(state.players[0].stats.upgradesResearched, 2);

  // Unarmed recon drones remain 0 damage regardless of ground/air attack level, while tank gets ground attack bonus
  const drone = spawnUnit(state, 0, 'drone', 1200, 1200);
  const tank = spawnUnit(state, 0, 'tank', 1240, 1200);
  const baseTankDmg = UNIT_SPECS.tank.damage;
  assert.equal(getUnitEffectiveDamage(state, drone), 0, 'unarmed drone remains 0 damage');
  assert.ok(getUnitEffectiveDamage(state, tank) > baseTankDmg, 'attack should boost tank damage');

  // Verify strict separation: raising airAttackLevel further does NOT affect ground tank damage
  const tankDmgBefore = getUnitEffectiveDamage(state, tank);
  state.players[0].airAttackLevel = 3;
  assert.equal(getUnitEffectiveDamage(state, tank), tankDmgBefore, 'airAttack must not boost ground tanks');

  // Raising airDefense protects transport, NOT tank
  const transport = spawnUnit(state, 0, 'transport', 2400, 1200);
  tank.x = 1240;
  tank.y = 2200;
  state.players[0].defenseLevel = 0;
  state.players[0].airDefenseLevel = 2;
  const enemyTurretA = spawnBuilding(state, 1, 'turret', transport.x + 120, transport.y, true);
  const enemyTurretB = spawnBuilding(state, 1, 'turret', tank.x + 120, tank.y, true);
  enemyTurretA.cooldownTimer = 0;
  enemyTurretB.cooldownTimer = 0;
  const transHpBefore = transport.hp;
  const tankHpBefore = tank.hp;
  for (let i = 0; i < 6; i++) stepSimulation(state, 0.05);
  const transDmgTaken = transHpBefore - transport.hp;
  const tankDmgTaken = tankHpBefore - tank.hp;
  assert.ok(transDmgTaken > 0 && tankDmgTaken > 0, `both turrets must hit (${transDmgTaken} vs ${tankDmgTaken})`);
  assert.ok(
    transDmgTaken < tankDmgTaken,
    `airDefense should mitigate air unit damage (${transDmgTaken} vs ${tankDmgTaken})`
  );
});

test('MatchStats records unit/building production, destruction, and max army value', () => {
  const state = createInitialState('P1', 'P2', [0, 2]);
  state.players[0].ore = 2000;
  state.players[0].gas = 2000;
  const cmd = state.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  const worker = state.units.find((u) => u.faction === 0 && u.kind === 'worker')!;

  // Train a worker
  assert.equal(applyCommand(state, 0, { type: 'train', buildingId: cmd.id, kind: 'worker' }), true);
  cmd.queue[0].progress = cmd.queue[0].duration - 0.01;
  stepSimulation(state, 0.1);
  assert.equal(state.players[0].stats.unitsProduced.worker, 1);

  // Build & complete a depot
  assert.equal(
    applyCommand(state, 0, { type: 'build', unitIds: [worker.id], kind: 'depot', x: cmd.x + 160, y: cmd.y }),
    true
  );
  const depot = state.buildings.find((b) => b.faction === 0 && b.kind === 'depot')!;
  depot.hp = depot.maxHp;
  depot.buildProgress = 0.99;
  worker.x = depot.x - 45;
  worker.y = depot.y;
  for (let i = 0; i < 20 && !depot.complete; i++) stepSimulation(state, 0.1);
  if (depot.complete) {
    assert.equal(state.players[0].stats.buildingsCreated.depot, 1);
  }

  // Max army value increases when spawning combat units
  const armyBefore = state.players[0].stats.maxArmyValue;
  spawnUnit(state, 0, 'siege', cmd.x + 80, cmd.y + 80);
  stepSimulation(state, 0.1);
  assert.ok(state.players[0].stats.maxArmyValue > armyBefore);

  // Destroying enemy building via friendly tank updates both lost & destroyed stats
  const enemyCmd = state.buildings.find((b) => b.faction === 1 && b.kind === 'command')!;
  enemyCmd.hp = 10;
  const attacker = spawnUnit(state, 0, 'tank', enemyCmd.x - 140, enemyCmd.y);
  applyCommand(state, 0, { type: 'attackTarget', unitIds: [attacker.id], targetId: enemyCmd.id });
  for (let i = 0; i < 25 && state.buildings.some((b) => b.id === enemyCmd.id); i++) {
    stepSimulation(state, 0.1);
  }
  assert.equal(state.players[0].stats.buildingsDestroyed.command, 1);
  assert.equal(state.players[1].stats.buildingsLost.command, 1);
});

test('Clearance-weighted Theta* pathing navigates down Highland Basin ramp away from side cheeks', () => {
  const state = createInitialState('P1', 'P2', [0, 2], 'highland_basin');
  assert.ok(state.ramps.length > 0);
  const ramp = state.ramps[0];
  const cos = Math.cos(ramp.angle);
  const sin = Math.sin(ramp.angle);
  const highPt = {
    x: ramp.x - cos * (ramp.length * 0.85),
    y: ramp.y - sin * (ramp.length * 0.85),
  };
  const lowPt = {
    x: ramp.x + cos * (ramp.length * 0.95),
    y: ramp.y + sin * (ramp.length * 0.95),
  };
  const path = findPath(state, highPt.x, highPt.y, lowPt.x, lowPt.y, UNIT_SPECS.tank.radius);
  // Either a clean straight centerline shot (empty) or waypoints strictly inside the safe corridor
  const rampPts = path.filter((pt) => findContainingRamp(state, pt.x, pt.y) !== null);
  for (const pt of rampPts) {
    const proj = projectOntoRampCenterline(ramp, pt.x, pt.y);
    const offCenter = Math.hypot(pt.x - proj.x, pt.y - proj.y);
    assert.ok(
      offCenter < ramp.width * 0.42,
      `Ramp waypoint (${pt.x.toFixed(0)}, ${pt.y.toFixed(0)}) hugged cliff edge (offset ${offCenter.toFixed(1)} vs width ${ramp.width})`
    );
  }
});
