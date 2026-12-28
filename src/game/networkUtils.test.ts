import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWsUrl,
  compactStateForWire,
  computeSubnetBroadcast,
  hydrateStateFromWire,
  isLikelyGatewayAddress,
  isValidIpv4,
  isVirtualInterfaceName,
  normalizeServerHostInput,
  pickAutoConnectServer,
  rankLanAddresses,
  sanitizeLanServers,
} from './networkUtils';
import { createInitialState, spawnUnit } from './sim';

test('normalizeServerHostInput attaches :3000 to bare IPv4 addresses and strips /ws paths', () => {
  assert.equal(normalizeServerHostInput(''), '');
  assert.equal(normalizeServerHostInput('   192.168.1.42  '), '192.168.1.42:3000');
  assert.equal(normalizeServerHostInput('192.168.1.42:3000'), '192.168.1.42:3000');
  assert.equal(normalizeServerHostInput('192.168.1.42:4000'), '192.168.1.42:4000');
  assert.equal(normalizeServerHostInput('http://192.168.1.42/'), '192.168.1.42:3000');
  assert.equal(normalizeServerHostInput('ws://192.168.1.42/ws'), '192.168.1.42:3000');
  assert.equal(normalizeServerHostInput('http://10.0.0.15:3005/'), '10.0.0.15:3005');
  assert.equal(normalizeServerHostInput('https://play.example.com/'), 'https://play.example.com');
});

test('buildWsUrl defaults bare IPv4 hosts to port 3000 while keeping domain URLs intact', () => {
  assert.equal(buildWsUrl('192.168.1.42'), 'ws://192.168.1.42:3000/ws');
  assert.equal(buildWsUrl('192.168.1.42:3050'), 'ws://192.168.1.42:3050/ws');
  assert.equal(buildWsUrl('http://192.168.1.42'), 'ws://192.168.1.42:3000/ws');
  assert.equal(buildWsUrl('ws://192.168.1.42/ws'), 'ws://192.168.1.42:3000/ws');
  assert.equal(buildWsUrl('https://play.example.com'), 'wss://play.example.com/ws');
  assert.equal(buildWsUrl('', 'http:', 'localhost:3000'), 'ws://localhost:3000/ws');
  assert.equal(buildWsUrl('', 'https:', 'game.example.com'), 'wss://game.example.com/ws');
});

test('rankLanAddresses excludes docker/virbr/tun bridges and prefers real Wi-Fi/Ethernet PC IPs', () => {
  assert.equal(isVirtualInterfaceName('docker0'), true);
  assert.equal(isVirtualInterfaceName('virbr0'), true);
  assert.equal(isVirtualInterfaceName('br-12345abc'), true);
  assert.equal(isVirtualInterfaceName('wlan0'), false);
  assert.equal(isVirtualInterfaceName('enp3s0'), false);

  const ranked = rankLanAddresses([
    { iface: 'docker0', ip: '172.17.0.1', netmask: '255.255.0.0' },
    { iface: 'virbr0', ip: '192.168.122.1', netmask: '255.255.255.0' },
    { iface: 'tun0', ip: '10.8.0.6', netmask: '255.255.255.0' },
    { iface: 'enp3s0', ip: '192.168.1.42', netmask: '255.255.255.0' },
    { iface: 'wlan0', ip: '192.168.1.55', netmask: '255.255.255.0' },
  ]);

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].ip, '192.168.1.55');
  assert.equal(ranked[1].ip, '192.168.1.42');
});

test('computeSubnetBroadcast calculates accurate IPv4 broadcast targets', () => {
  assert.equal(computeSubnetBroadcast('192.168.1.42', '255.255.255.0'), '192.168.1.255');
  assert.equal(computeSubnetBroadcast('10.0.5.12', '255.255.0.0'), '10.0.255.255');
  assert.equal(computeSubnetBroadcast('192.168.1.42', '255.255.255.128'), '192.168.1.127');
  assert.equal(computeSubnetBroadcast('not-an-ip', '255.255.255.0'), null);
});

test('sanitizeLanServers filters invalid entries, deduplicates, and sorts external hosts first', () => {
  const servers = sanitizeLanServers([
    { ip: '192.168.1.10', port: 3000, name: 'My PC\n', rooms: 0, isSelf: true, lastSeen: 100 },
    { ip: '192.168.1.42', port: 3000, name: 'Host PC', urls: ['http://192.168.1.42:3000', 'javascript:alert(1)'], rooms: 1, isSelf: false, lastSeen: 90 },
    { ip: '192.168.1.42', port: 3000, name: 'Duplicate PC', rooms: 99, isSelf: false, lastSeen: 200 },
    { ip: '999.999.1.1', port: 3000, name: 'Bad IP' },
    { ip: '192.168.1.50', port: 80, name: 'Bad Port' },
  ]);

  assert.equal(servers.length, 2);
  assert.equal(servers[0].address, '192.168.1.42:3000');
  assert.equal(servers[0].isSelf, false);
  assert.deepEqual(servers[0].urls, ['http://192.168.1.42:3000']);
  assert.equal(servers[1].address, '192.168.1.10:3000');
  assert.equal(servers[1].name, 'My PC');
});

test('pickAutoConnectServer and gateway detection work as expected', () => {
  const servers = sanitizeLanServers([
    { ip: '192.168.1.42', port: 3000, name: 'Host PC', rooms: 1, isSelf: false, lastSeen: 100 },
    { ip: '192.168.1.88', port: 3000, name: 'Self', rooms: 0, isSelf: true, lastSeen: 100 },
  ]);

  assert.equal(
    pickAutoConnectServer(servers, { hasManualHost: false, inRoom: false, alreadyConnectedRemote: false })?.address,
    '192.168.1.42:3000'
  );
  assert.equal(
    pickAutoConnectServer(servers, { hasManualHost: true, inRoom: false, alreadyConnectedRemote: false }),
    null
  );
  assert.equal(
    pickAutoConnectServer(servers, { hasManualHost: false, inRoom: true, alreadyConnectedRemote: false }),
    null
  );
  assert.equal(isLikelyGatewayAddress('192.168.1.1'), true);
  assert.equal(isLikelyGatewayAddress('192.168.1.254:3000'), true);
  assert.equal(isLikelyGatewayAddress('192.168.1.42:3000'), false);
  assert.equal(isValidIpv4('192.168.1.42'), true);
  assert.equal(isValidIpv4('router.local'), false);
});

test('compactStateForWire strips static terrain and hydrateStateFromWire restores full state losslessly', () => {
  const base = createInitialState('P1', 'P2', [0, 2], 'highland_basin');
  const live = structuredClone(base);
  live.tick = 42;
  live.time = 2.15;
  live.resources[0].amount = 990;
  const transport = spawnUnit(live, 0, 'transport', 810.34, 920.67);
  const cargoTank = spawnUnit(live, 0, 'tank', 810, 920);
  live.units = live.units.filter((u) => u.id !== cargoTank.id);
  transport.cargoUnits = [cargoTank];
  transport.specialTimer = 4.25;
  transport.waypoints = [
    { x: 1000, y: 1000 },
    { x: 1200, y: 1200 },
    { x: 1400, y: 1400 },
  ];

  const rawJson = JSON.stringify(live);
  const wire = compactStateForWire(live);
  const wireJson = JSON.stringify(wire);

  assert.ok(
    wireJson.length < rawJson.length * 0.55,
    `Expected compact wire state to be <55% of full state (${wireJson.length} vs ${rawJson.length})`
  );

  const hydrated = hydrateStateFromWire(base, JSON.parse(wireJson));
  assert.equal(hydrated.tick, 42);
  assert.equal(hydrated.trees.length, base.trees.length);
  assert.equal(hydrated.cliffWalls.length, base.cliffWalls.length);
  assert.equal(hydrated.resources[0].amount, 990);
  const hTrans = hydrated.units.find((u) => u.id === transport.id);
  assert.ok(hTrans);
  assert.equal(hTrans.cargoUnits?.length, 1);
  assert.equal(hTrans.specialTimer, 4.25);
  assert.equal(hTrans.x, 810.3);
  assert.equal(hTrans.y, 920.7);
});

