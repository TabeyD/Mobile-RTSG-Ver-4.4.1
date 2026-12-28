import { createAiMemory } from './ai.ts';
import type { AiMemory } from './ai.ts';
import { createMultiplayerState } from './sim.ts';
import type { Difficulty, FactionId, GameState, LobbySlot } from './types.ts';

export const LAN_DISCOVERY_PORT = 41234;
export const LAN_DISCOVERY_APP_ID = 'tactical-warfare';
export const LAN_DISCOVERY_PROBE = 'TW_DISCOVER_V1';
export const DEFAULT_SERVER_PORT = 3000;

export interface DiscoveredLanServer {
  id: string;
  name: string;
  ip: string;
  port: number;
  address: string;
  urls: string[];
  rooms: number;
  isSelf?: boolean;
  lastSeen: number;
}

export interface RelayAiAgent {
  faction: FactionId;
  difficulty: Difficulty;
  memory: AiMemory;
}

export interface RelayMatchBundle {
  state: GameState;
  aiAgents: RelayAiAgent[];
  activeSlots: Array<{ slot: FactionId; mode: 'human' | 'ai'; clientId: string | null; name: string }>;
}

const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

export function isValidIpv4(ip: string): boolean {
  return IPV4_RE.test(ip.trim());
}

export function extractHostFromInput(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

/**
 * Normalizes a user-typed host address for display and saving.
 * Bare IPv4 addresses like "192.168.1.42" automatically get ":3000".
 */
export function normalizeServerHostInput(raw: string, defaultPort: number = DEFAULT_SERVER_PORT): string {
  let trimmed = extractHostFromInput(raw);
  if (!trimmed) return '';

  // Strip trailing /ws path if the user pasted a WebSocket URL
  trimmed = trimmed.replace(/\/ws$/i, '').replace(/\/+$/, '');

  // Keep explicit protocol URLs intact, adding default port only to bare IPv4 hosts
  const protoMatch = trimmed.match(/^(https?|wss?):\/\/([^/]+)$/i);
  if (protoMatch) {
    const hostPart = protoMatch[2];
    if (isValidIpv4(hostPart)) {
      return `${hostPart}:${defaultPort}`;
    }
    if (/^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d):\d{2,5}$/.test(hostPart)) {
      return hostPart;
    }
    return trimmed;
  }

  // Bare IPv4 without port -> attach default game server port
  if (isValidIpv4(trimmed)) {
    return `${trimmed}:${defaultPort}`;
  }

  // Strip accidental trailing path on bare IPv4:port/foo
  const bareWithPath = trimmed.match(/^([0-9.]+(?::\d{2,5})?)\/.*$/);
  if (bareWithPath) {
    const hostOnly = bareWithPath[1];
    return isValidIpv4(hostOnly) ? `${hostOnly}:${defaultPort}` : hostOnly;
  }

  return trimmed;
}

export function buildWsUrl(
  customHost: string,
  currentProtocol: string = 'http:',
  currentHost: string = 'localhost:3000'
): string {
  const trimmed = extractHostFromInput(customHost);
  if (!trimmed) {
    const proto = currentProtocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${currentHost}/ws`;
  }
  if (/^wss?:\/\//i.test(trimmed)) {
    const clean = trimmed.replace(/\/ws$/i, '');
    const match = clean.match(/^(wss?:\/\/)([^/]+)$/i);
    if (match && isValidIpv4(match[2])) {
      return `${match[1]}${match[2]}:${DEFAULT_SERVER_PORT}/ws`;
    }
    return `${clean}/ws`;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const wsProto = trimmed.toLowerCase().startsWith('https://') ? 'wss' : 'ws';
    const stripped = trimmed.replace(/^https?:\/\//i, '').replace(/\/+$/, '').replace(/\/ws$/i, '');
    if (isValidIpv4(stripped)) {
      return `${wsProto}://${stripped}:${DEFAULT_SERVER_PORT}/ws`;
    }
    return `${wsProto}://${stripped}/ws`;
  }
  const cleanHost = trimmed.replace(/\/ws$/i, '');
  if (isValidIpv4(cleanHost)) {
    return `ws://${cleanHost}:${DEFAULT_SERVER_PORT}/ws`;
  }
  return `ws://${cleanHost}/ws`;
}

export function sanitizeLanUrls(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (u): u is string => typeof u === 'string' && /^https?:\/\/[0-9a-zA-Z.\-:[\]]+$/.test(u)
  );
}

export function sanitizeLanServers(raw: unknown): DiscoveredLanServer[] {
  if (!Array.isArray(raw)) return [];
  const out: DiscoveredLanServer[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const ip = typeof obj.ip === 'string' ? obj.ip.trim() : '';
    const port = Number(obj.port);
    if (!isValidIpv4(ip) || ip.startsWith('127.') || ip.startsWith('169.254.') || !Number.isInteger(port) || port < 1024 || port > 65535) continue;
    const address = `${ip}:${port}`;
    if (seen.has(address)) continue;
    seen.add(address);
    const rawName = typeof obj.name === 'string' ? obj.name : typeof obj.host === 'string' ? obj.host : 'Game Host';
    const name = rawName.replace(/[\r\n\t]/g, ' ').trim().slice(0, 48) || 'Game Host';
    const urls = sanitizeLanUrls(obj.urls);
    if (urls.length === 0) urls.push(`http://${address}`);
    const rooms = Number.isFinite(Number(obj.rooms)) ? Math.max(0, Math.floor(Number(obj.rooms))) : 0;
    const lastSeen = Number.isFinite(Number(obj.lastSeen)) ? Number(obj.lastSeen) : Date.now();
    out.push({
      id: address,
      name,
      ip,
      port,
      address,
      urls,
      rooms,
      isSelf: Boolean(obj.isSelf),
      lastSeen,
    });
  }
  return out.sort((a, b) => {
    // Prefer external hosts over self, then hosts with active rooms, then newest
    if (Boolean(a.isSelf) !== Boolean(b.isSelf)) return a.isSelf ? 1 : -1;
    if (a.rooms !== b.rooms) return b.rooms - a.rooms;
    return b.lastSeen - a.lastSeen;
  });
}

/**
 * Filters out virtual/container/VPN interfaces that often report misleading IPs
 * (e.g. docker0 172.17.0.1, virbr0 192.168.122.1) so the real Wi-Fi/LAN PC IP is shown first.
 */
export function isVirtualInterfaceName(name: string): boolean {
  const n = name.toLowerCase();
  return (
    n.startsWith('docker') ||
    n.startsWith('veth') ||
    n.startsWith('br-') ||
    n.startsWith('virbr') ||
    n.startsWith('vboxnet') ||
    n.startsWith('vmnet') ||
    n.startsWith('tun') ||
    n.startsWith('tap') ||
    n.startsWith('tailscale') ||
    n.startsWith('wg') ||
    n.startsWith('lo') ||
    n.includes('loopback') ||
    n.includes('hyper-v')
  );
}

export interface NetworkAddressCandidate {
  iface: string;
  ip: string;
  netmask?: string;
}

function ipScore(c: NetworkAddressCandidate): number {
  const n = c.iface.toLowerCase();
  let score = 0;
  if (isVirtualInterfaceName(n)) return -100;
  if (c.ip.startsWith('169.254.')) return -50;
  if (c.ip.startsWith('192.168.')) score += 40;
  else if (c.ip.startsWith('10.')) score += 30;
  else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(c.ip)) score += 20;
  if (n.startsWith('wl') || n.startsWith('wi-fi') || n.startsWith('wifi') || n.startsWith('wlan')) {
    score += 25;
  } else if (n.startsWith('en') || n.startsWith('eth')) {
    score += 20;
  }
  // Slightly prefer non-.1 addresses when multiple real interfaces exist,
  // since .1 is commonly a gateway or host-only bridge (still kept as fallback for hotspots).
  if (!c.ip.endsWith('.1')) score += 5;
  return score;
}

export function rankLanAddresses(candidates: NetworkAddressCandidate[]): NetworkAddressCandidate[] {
  const unique = new Map<string, NetworkAddressCandidate>();
  for (const c of candidates) {
    if (!isValidIpv4(c.ip) || c.ip.startsWith('127.')) continue;
    if (isVirtualInterfaceName(c.iface)) continue;
    if (c.ip.startsWith('169.254.')) continue;
    if (!unique.has(c.ip)) unique.set(c.ip, c);
  }
  return Array.from(unique.values()).sort((a, b) => ipScore(b) - ipScore(a));
}

export function computeSubnetBroadcast(ip: string, netmask?: string): string | null {
  if (!isValidIpv4(ip)) return null;
  if (!netmask || !isValidIpv4(netmask)) return null;
  const ipParts = ip.split('.').map(Number);
  const maskParts = netmask.split('.').map(Number);
  const bcast = ipParts.map((octet, idx) => ((octet | (~maskParts[idx] & 255)) & 255));
  const addr = bcast.join('.');
  if (addr === '0.0.0.0' || addr === '127.255.255.255') return null;
  return addr;
}

export function pickAutoConnectServer(
  servers: DiscoveredLanServer[],
  opts: {
    hasManualHost: boolean;
    inRoom: boolean;
    alreadyConnectedRemote: boolean;
  }
): DiscoveredLanServer | null {
  if (opts.hasManualHost || opts.inRoom || opts.alreadyConnectedRemote) return null;
  const external = servers.filter((s) => !s.isSelf);
  return external.length > 0 ? external[0] : null;
}

export function isLikelyGatewayAddress(raw: string): boolean {
  const normalized = normalizeServerHostInput(raw);
  const hostOnly = normalized.split(':')[0];
  return isValidIpv4(hostOnly) && (hostOnly.endsWith('.1') || hostOnly.endsWith('.254'));
}

export function createRelayMatchBundle(
  slots: LobbySlot[],
  mapId: string,
  rng?: () => number
): RelayMatchBundle {
  const active = slots.filter((s) => (s.mode === 'human' && s.connected) || s.mode === 'ai');
  const roster = active.map((s) => ({
    faction: s.slot,
    name: s.name,
  }));
  const state = createMultiplayerState(roster, mapId, rng);
  const aiAgents: RelayAiAgent[] = active
    .filter((s) => s.mode === 'ai')
    .map((s) => ({
      faction: s.slot,
      difficulty: s.aiDifficulty,
      memory: createAiMemory(s.aiDifficulty),
    }));
  const activeSlots = active.map((s) => ({
    slot: s.slot,
    mode: (s.mode === 'ai' ? 'ai' : 'human') as 'human' | 'ai',
    clientId: s.clientId,
    name: s.name,
  }));
  return { state, aiAgents, activeSlots };
}

const r1 = (n: number): number => Math.round(n * 10) / 10;
const r2 = (n: number): number => Math.round(n * 100) / 100;

export interface WireGameState {
  compact: true;
  tick: number;
  time: number;
  finished: boolean;
  winner: FactionId | null;
  nextId: number;
  obstacleVersion?: number;
  players: GameState['players'];
  buildings: GameState['buildings'];
  units: GameState['units'];
  projectiles: GameState['projectiles'];
  satScans: GameState['satScans'];
  resAmounts?: number[];
  resources?: GameState['resources'];
}

function compactUnitForWire(u: GameState['units'][number]): GameState['units'][number] {
  const out: Record<string, unknown> = {
    id: u.id,
    faction: u.faction,
    kind: u.kind,
    x: r1(u.x),
    y: r1(u.y),
    vx: Math.round(u.vx),
    vy: Math.round(u.vy),
    angle: r2(u.angle),
    turretAngle: r2(u.turretAngle),
    hp: r1(u.hp),
    maxHp: u.maxHp,
    order: u.order,
    targetX: r1(u.targetX),
    targetY: r1(u.targetY),
    targetId: u.targetId,
    carryKind: u.carryKind,
    carryAmount: u.carryAmount,
    isMining: u.isMining,
    isWorking: u.isWorking,
    truckMode: u.truckMode,
    truckTargetMode: u.truckTargetMode,
    truckOre: u.truckOre,
    truckGas: u.truckGas,
    truckLoads: u.truckLoads,
    siegeMode: u.siegeMode,
    hitFlash: u.hitFlash > 0 ? r2(u.hitFlash) : 0,
    recoil: u.recoil > 0 ? r2(u.recoil) : 0,
    moveDist: Math.round(u.moveDist),
    specialTimer: u.specialTimer > 0 ? r2(u.specialTimer) : 0,
    specialCooldown: u.specialCooldown > 0 ? r2(u.specialCooldown) : 0,
    cooldownTimer: u.cooldownTimer > 0 ? r2(u.cooldownTimer) : 0,
    siegeTransformTimer: u.siegeTransformTimer > 0 ? r2(u.siegeTransformTimer) : 0,
    truckTransformTimer: u.truckTransformTimer > 0 ? r2(u.truckTransformTimer) : 0,
    patrolA: u.patrolA,
    patrolB: u.patrolB,
    patrolForward: u.patrolForward,
    followTargetId: u.followTargetId,
    waypoints: [],
  };
  if (u.loadTargetId !== undefined) out.loadTargetId = u.loadTargetId;
  if (u.cargoUnits && u.cargoUnits.length > 0) {
    out.cargoUnits = u.cargoUnits.map(compactUnitForWire);
  }
  return out as unknown as GameState['units'][number];
}

/**
 * Strips static map geometry (trees, cliffs, rivers, roads, obstacles, resource coords)
 * and server-only pathfinding state from recurring WebSocket state snapshots.
 */
export function compactStateForWire(state: GameState): WireGameState {
  const units = state.units.map(compactUnitForWire);
  const buildings = state.buildings.map((b) => ({
    ...b,
    x: r1(b.x),
    y: r1(b.y),
    hp: r1(b.hp),
    buildProgress: r2(b.buildProgress),
    cooldownTimer: b.cooldownTimer > 0 ? r2(b.cooldownTimer) : 0,
    hitFlash: b.hitFlash > 0 ? r2(b.hitFlash) : 0,
    scanCooldown: b.scanCooldown > 0 ? r2(b.scanCooldown) : 0,
    researchProgress: b.researchProgress > 0 ? r2(b.researchProgress) : 0,
  }));
  const projectiles = state.projectiles.map((p) => ({
    ...p,
    x: r1(p.x),
    y: r1(p.y),
    startX: r1(p.startX),
    startY: r1(p.startY),
    targetX: r1(p.targetX),
    targetY: r1(p.targetY),
    age: r2(p.age),
  }));
  return {
    compact: true,
    tick: state.tick,
    time: r2(state.time),
    finished: state.finished,
    winner: state.winner,
    nextId: state.nextId,
    obstacleVersion: state.obstacleVersion,
    players: state.players.map((p) => ({
      ...p,
      ore: Math.round(p.ore),
      gas: Math.round(p.gas),
      oreCollected: Math.round(p.oreCollected),
      gasCollected: Math.round(p.gasCollected),
    })),
    buildings,
    units,
    projectiles,
    satScans: state.satScans,
    resAmounts: state.resources.map((r) => Math.round(r.amount)),
  };
}

/**
 * Reconstructs a full renderable GameState by merging a compact wire snapshot
 * with the static terrain & resource geometry already stored on the client.
 * Safely passes through legacy/full snapshots untouched.
 */
export function hydrateStateFromWire(
  base: GameState,
  incoming: GameState | WireGameState
): GameState {
  if (!incoming || !(incoming as WireGameState).compact) {
    return incoming as GameState;
  }
  const w = incoming as WireGameState;
  let resources = base.resources;
  if (w.resources) {
    resources = w.resources;
  } else if (w.resAmounts && w.resAmounts.length === base.resources.length) {
    // Mutate resource amounts in place on a shallow-reused array to minimize GC pressure
    for (let i = 0; i < resources.length; i++) {
      resources[i].amount = w.resAmounts[i];
    }
  }
  return {
    width: base.width,
    height: base.height,
    mapId: base.mapId,
    obstacles: base.obstacles,
    rivers: base.rivers,
    bridges: base.bridges,
    trees: base.trees,
    elevations: base.elevations,
    ramps: base.ramps,
    cliffWalls: base.cliffWalls,
    resources,
    tick: w.tick,
    time: w.time,
    finished: w.finished,
    winner: w.winner,
    nextId: w.nextId,
    obstacleVersion: w.obstacleVersion ?? base.obstacleVersion,
    players: w.players,
    buildings: w.buildings,
    units: w.units,
    projectiles: w.projectiles,
    satScans: w.satScans,
  };
}

