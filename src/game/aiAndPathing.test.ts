import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, spawnBuilding, spawnUnit, applyCommand } from './sim';
import { findPath, hasClearLine, isWalkablePoint } from './pathing';
import { AI_PROFILES, createAiMemory, runAiTick } from './ai';
import { BUILDING_SPECS, UNIT_SPECS, UPGRADE_MAX_LEVEL } from './types';
import { getMapById } from './maps';

test('pathing relocates an impassable goal inside a building to a walkable edge', () => {
  const state = createInitialState('P1', 'P2', [3, 1], 'citadel_crossroads');
  const blockX = state.width * 0.5;
  const blockY = state.height * 0.5 - 320;
  spawnBuilding(state, 0, 'factory', blockX, blockY, true);

  const unitRadius = UNIT_SPECS.tank.radius;
  assert.equal(isWalkablePoint(state, blockX, blockY, unitRadius), false);

  const startX = blockX - 240;
  const startY = blockY;
  const path = findPath(state, startX, startY, blockX, blockY, unitRadius);
  assert.ok(path.length > 0, 'Expected relocated waypoints to nearest walkable cell');

  const last = path[path.length - 1];
  assert.equal(
    isWalkablePoint(state, last.x, last.y, unitRadius),
    true,
    'Final waypoint must be walkable instead of inside the blocked building'
  );
  assert.ok(
    Math.hypot(last.x - blockX, last.y - blockY) >= BUILDING_SPECS.factory.radius + unitRadius * 0.5,
    'Relocated goal should sit outside building collision radius'
  );
});

test('pathing tight line-of-sight prevents cutting diagonally across a building footprint', () => {
  const state = createInitialState('P1', 'P2', [3, 1], 'citadel_crossroads');
  const cx = state.width * 0.5 - 300;
  const cy = state.height * 0.5 + 280;
  spawnBuilding(state, 0, 'command', cx, cy, true);

  const r = UNIT_SPECS.tank.radius;
  const edgeOffset = BUILDING_SPECS.command.radius * 0.7;
  assert.equal(
    hasClearLine(state, cx - edgeOffset, cy - 180, cx - edgeOffset, cy + 180, r),
    false,
    'hasClearLine must reject paths that clip through a building side'
  );
  assert.equal(
    hasClearLine(state, cx - 220, cy - 180, cx - 220, cy + 180, r),
    true,
    'hasClearLine should allow genuinely clear lines well outside obstacles'
  );
});

test('pathing respects cliff walls and relocates impassable cliff goals on Highland Basin', () => {
  const state = createInitialState('P1', 'P2', [3, 1], 'highland_basin');
  const map = getMapById('highland_basin');
  assert.ok(map.cliffWalls && map.cliffWalls.length > 0, 'Expected cliff walls on highland_basin');

  const wall = map.cliffWalls![0];
  const midX = (wall.x1 + wall.x2) * 0.5;
  const midY = (wall.y1 + wall.y2) * 0.5;
  const unitRadius = UNIT_SPECS.tank.radius;
  assert.equal(isWalkablePoint(state, midX, midY, unitRadius), false, 'Cliff wall interior must be blocked');

  const startX = midX + 220;
  const startY = midY;
  const path = findPath(state, startX, startY, midX, midY, unitRadius);
  if (path.length > 0) {
    const end = path[path.length - 1];
    assert.equal(isWalkablePoint(state, end.x, end.y, unitRadius), true, 'Relocated cliff goal must be walkable');
  }
});

test('AI profiles strictly scale macro, tech, upgrades, expansion, and run-bys from Easy to Hard', () => {
  const easy = AI_PROFILES.easy;
  const normal = AI_PROFILES.normal;
  const hard = AI_PROFILES.hard;

  // Easy barely expands, saturates, upgrades, or builds extra factories
  assert.equal(easy.maxBases, 1);
  assert.equal(easy.maxFactories, 1);
  assert.equal(easy.buildResearch, false);
  assert.equal(easy.maxUpgradeLevel, 0);
  assert.equal(easy.buildAdvResearch, false);
  assert.equal(easy.researchAbilities, false);
  assert.equal(easy.enableRunBys, false);
  assert.ok(easy.workerSaturationRatio < 0.6);

  // Normal does full saturation, expansion, factories, upgrades, abilities, and run-bys
  assert.ok(normal.maxBases >= 4);
  assert.equal(normal.workerSaturationRatio, 1.0);
  assert.equal(normal.maxGasWorkersPerVent, 2);
  assert.equal(normal.transferWorkersToExpos, true);
  assert.ok(normal.maxFactories >= 4);
  assert.equal(normal.buildResearch, true);
  assert.equal(normal.maxUpgradeLevel, UPGRADE_MAX_LEVEL);
  assert.equal(normal.buildAdvResearch, true);
  assert.equal(normal.researchAbilities, true);
  assert.equal(normal.enableRunBys, true);

  // Hard beats Normal on every tempo & ceiling metric
  assert.ok(hard.decisionInterval < normal.decisionInterval);
  assert.ok(hard.maxBases > normal.maxBases);
  assert.ok(hard.hardWorkerCap > normal.hardWorkerCap);
  assert.ok(hard.maxFactories > normal.maxFactories);
  assert.ok(hard.expandCooldown < normal.expandCooldown);
  assert.ok(hard.expandEarliestTime < normal.expandEarliestTime);
  assert.ok(hard.waveInterval < normal.waveInterval);
  assert.ok(hard.runByInterval < normal.runByInterval);
  assert.ok(hard.runBySize >= normal.runBySize);
});

test('Easy AI stays passive while Hard AI expands, builds tech, upgrades, and runs without maphack', () => {
  // Easy check
  const easyState = createInitialState('Player', 'Easy AI', [3, 1], 'citadel_crossroads');
  easyState.players[1].ore = 4000;
  easyState.players[1].gas = 2000;
  const easyMem = createAiMemory('easy');
  const map = getMapById('citadel_crossroads');
  for (const s of map.baseSites) easyMem.scoutedSites.add(s.id);
  for (let t = 0; t < 80; t += 1) {
    easyState.time = t;
    runAiTick(easyState, 1, 'easy', easyMem);
  }
  const easyP1 = easyState.buildings.filter((b) => b.faction === 1);
  assert.equal(easyP1.filter((b) => b.kind === 'command').length, 1, 'Easy AI should stay on 1 base');
  assert.ok(easyP1.filter((b) => b.kind === 'factory').length <= 1, 'Easy AI should stay on at most 1 factory');
  assert.equal(easyP1.filter((b) => b.kind === 'research').length, 0, 'Easy AI should not build research');
  assert.equal(easyP1.filter((b) => b.kind === 'advResearch').length, 0, 'Easy AI should not build advResearch');

  // Hard check: verify upgrades, abilities, expansion, and strict no-maphack
  const hardState = createInitialState('Player', 'Hard AI', [3, 1], 'citadel_crossroads');
  const p1Cmd = hardState.buildings.find((b) => b.faction === 1 && b.kind === 'command')!;
  const p0Cmd = hardState.buildings.find((b) => b.faction === 0 && b.kind === 'command')!;
  hardState.players[1].ore = 5000;
  hardState.players[1].gas = 3000;
  const hardMem = createAiMemory('hard');
  // Mark sites scouted except enemy corner remains strictly vision-gated
  for (const s of map.baseSites) {
    if (Math.hypot(s.x - p0Cmd.x, s.y - p0Cmd.y) > 400) {
      hardMem.scoutedSites.add(s.id);
    }
  }
  // Ensure Hard AI has plenty of workers and completed tech structures
  for (let i = 0; i < 14; i++) {
    spawnUnit(hardState, 1, 'worker', p1Cmd.x - 140 - (i % 4) * 24, p1Cmd.y + (Math.floor(i / 4) - 2) * 24);
  }
  const fac = spawnBuilding(hardState, 1, 'factory', p1Cmd.x - 190, p1Cmd.y + 80, true);
  assert.ok(fac);
  spawnBuilding(hardState, 1, 'research', p1Cmd.x - 240, p1Cmd.y + 220, true);
  spawnBuilding(hardState, 1, 'advResearch', p1Cmd.x - 240, p1Cmd.y - 220, true);
  hardState.players[1].supplyCap = 120;

  hardState.time = 35;
  runAiTick(hardState, 1, 'hard', hardMem);

  const hardBuildings = hardState.buildings.filter((b) => b.faction === 1);
  const hardCcs = hardBuildings.filter((b) => b.kind === 'command');
  const researchBldg = hardBuildings.find((b) => b.kind === 'research')!;
  const advBldg = hardBuildings.find((b) => b.kind === 'advResearch')!;

  assert.ok(hardCcs.length >= 2, 'Hard AI should start expanding to the next closest unoccupied base site');
  assert.ok(researchBldg.researchKind !== null, 'Hard AI should immediately start attack/defense upgrade');
  assert.ok(advBldg.researchKind !== null, 'Hard AI should immediately start special ability research');
  assert.equal(hardMem.enemyBasePos, null, 'Hard AI must NOT know unscouted enemy base coordinates (no maphack)');

  // Verify run-by command executes once enemy CC is visually remembered
  const b1 = spawnUnit(hardState, 1, 'buggy', p1Cmd.x - 140, p1Cmd.y - 140);
  const b2 = spawnUnit(hardState, 1, 'buggy', p1Cmd.x - 110, p1Cmd.y - 140);
  const b3 = spawnUnit(hardState, 1, 'buggy', p1Cmd.x - 80, p1Cmd.y - 140);
  const b4 = spawnUnit(hardState, 1, 'buggy', p1Cmd.x - 50, p1Cmd.y - 140);
  hardMem.knownEnemyBuildings.set(p0Cmd.id, { id: p0Cmd.id, x: p0Cmd.x, y: p0Cmd.y, kind: 'command' });
  hardMem.enemyBasePos = { x: p0Cmd.x, y: p0Cmd.y };
  hardMem.nextRunByTime = 30;
  hardMem.activeScoutId = null;
  hardState.time = 40;
  applyCommand(hardState, 1, { type: 'stop', unitIds: [b1.id, b2.id, b3.id, b4.id] });
  runAiTick(hardState, 1, 'hard', hardMem);
  const raidingCount = [b1, b2, b3, b4].filter((u) => u.order === 'attackMove').length;
  assert.equal(raidingCount, 3, 'Hard AI should dispatch a full 3-buggy run-by squad while keeping 1 scout');
});
