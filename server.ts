import express from 'express';
import crypto from 'crypto';
import dgram from 'dgram';
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { applyCommand, createMultiplayerState, stepSimulation } from './src/game/sim.ts';
import { AiMemory, createAiMemory, runAiTick } from './src/game/ai.ts';
import { DEFAULT_MAP_ID, getMapById, listMaps } from './src/game/maps/index.ts';
import {
  LAN_DISCOVERY_APP_ID,
  LAN_DISCOVERY_PORT,
  LAN_DISCOVERY_PROBE,
  compactStateForWire,
  computeSubnetBroadcast,
  isValidIpv4,
  rankLanAddresses,
  type DiscoveredLanServer,
  type NetworkAddressCandidate,
} from './src/game/networkUtils.ts';
import {
  clampMaxPlayers,
  countLobbyStats,
  createLobbySlots,
  findFirstOpenSlot,
  isValidDifficulty,
  isValidHostSlotMode,
  resizeLobbySlots,
  sanitizeCallsign,
  sanitizeChatText,
} from './src/game/lobbyRules.ts';
import type {
  Difficulty,
  FactionId,
  FxEvent,
  GameState,
  LobbyChatEntry,
  LobbyChatKind,
  LobbySlot,
  PlayerCommand,
  RoomSummary,
} from './src/game/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  name: string;
  roomCode: string | null;
  faction: FactionId | null;
  lastChatAt: number;
}

interface RoomAiAgent {
  faction: FactionId;
  difficulty: Difficulty;
  memory: AiMemory;
}

interface Room {
  code: string;
  status: 'waiting' | 'playing' | 'finished';
  createdAt: number;
  hostClientId: string;
  mapId: string;
  slots: LobbySlot[];
  clients: Map<string, ConnectedClient>;
  chatLog: LobbyChatEntry[];
  state: GameState | null;
  aiAgents: RoomAiAgent[];
  pendingEvents: FxEvent[];
  lastTick: number;
  lastBroadcast?: number;
}

const rooms = new Map<string, Room>();
const clients = new Map<WebSocket, ConnectedClient>();
const clientsById = new Map<string, ConnectedClient>();

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeRoomCode(): string {
  for (let attempt = 0; attempt < 25; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `R${Date.now().toString(36).slice(-3).toUpperCase()}`;
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

const SERVER_INSTANCE_ID = crypto.randomBytes(8).toString('hex');
const HOST_DISPLAY_NAME = (process.env.TW_HOST_NAME || os.hostname() || 'Tactical Warfare PC')
  .replace(/[\r\n\t]/g, ' ')
  .trim()
  .slice(0, 48);

function getLocalLanCandidates(): NetworkAddressCandidate[] {
  const raw: NetworkAddressCandidate[] = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    const addrs = ifaces[name];
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        raw.push({
          iface: name,
          ip: addr.address,
          netmask: addr.netmask,
        });
      }
    }
  }
  return rankLanAddresses(raw);
}

function getLocalLanUrls(port: number): string[] {
  return getLocalLanCandidates().map((c) => `http://${c.ip}:${port}`);
}

function getLocalBroadcastTargets(): string[] {
  const targets = new Set<string>(['255.255.255.255']);
  for (const c of getLocalLanCandidates()) {
    const bcast = computeSubnetBroadcast(c.ip, c.netmask);
    if (bcast) targets.add(bcast);
  }
  return Array.from(targets);
}

function buildLanBeaconObject(port: number) {
  const candidates = getLocalLanCandidates();
  const ips = candidates.map((c) => c.ip);
  const urls = ips.map((ip) => `http://${ip}:${port}`);
  return {
    app: LAN_DISCOVERY_APP_ID,
    version: 1,
    instanceId: SERVER_INSTANCE_ID,
    host: HOST_DISPLAY_NAME,
    name: HOST_DISPLAY_NAME,
    port,
    ips,
    urls,
    rooms: getRoomSummaries().length,
    ts: Date.now(),
  };
}

function getRoomSummaries(): RoomSummary[] {
  const list: RoomSummary[] = [];
  for (const r of rooms.values()) {
    const stats = countLobbyStats(r.slots);
    if (stats.humanCount === 0) continue;
    const mapDef = getMapById(r.mapId);
    list.push({
      code: r.code,
      hostName: r.slots[0]?.name || 'Host',
      mapId: mapDef.id,
      mapName: mapDef.name,
      playerCount: stats.humanCount,
      humanCount: stats.humanCount,
      activeCount: stats.activeCount,
      maxPlayers: stats.maxPlayers,
      status: r.status,
      createdAt: r.createdAt,
    });
  }
  return list.sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
}

function broadcastRoomsList(): void {
  const payload = { type: 'rooms_list', rooms: getRoomSummaries() };
  for (const c of clients.values()) {
    if (!c.roomCode) {
      sendJson(c.ws, payload);
    }
  }
}

function pushChatEntry(
  room: Room,
  kind: LobbyChatKind,
  text: string,
  sender?: string,
  senderSlot?: FactionId
): LobbyChatEntry {
  const entry: LobbyChatEntry = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    kind,
    sender,
    senderSlot,
    text,
    timestamp: Date.now(),
  };
  room.chatLog.push(entry);
  if (room.chatLog.length > 100) {
    room.chatLog.splice(0, room.chatLog.length - 100);
  }
  for (const c of room.clients.values()) {
    sendJson(c.ws, { type: 'chat', entry });
  }
  return entry;
}

function broadcastRoomLobby(room: Room): void {
  const mapDef = getMapById(room.mapId);
  const stats = countLobbyStats(room.slots);
  const payload = {
    type: 'room_update',
    code: room.code,
    status: room.status,
    hostClientId: room.hostClientId,
    mapId: mapDef.id,
    mapName: mapDef.name,
    maxPlayers: stats.maxPlayers,
    humanCount: stats.humanCount,
    activeCount: stats.activeCount,
    canStart: stats.canStart,
    createdAt: room.createdAt,
    slots: room.slots,
    chatLog: room.chatLog,
  };
  for (const c of room.clients.values()) {
    sendJson(c.ws, payload);
  }
}

function closeRoomEntirely(room: Room, reason: string): void {
  const summariesAfterDelete = (() => {
    rooms.delete(room.code);
    return getRoomSummaries();
  })();
  for (const member of room.clients.values()) {
    member.roomCode = null;
    member.faction = null;
    sendJson(member.ws, {
      type: 'lobby_closed',
      code: room.code,
      reason,
      rooms: summariesAfterDelete,
    });
  }
  room.clients.clear();
  broadcastRoomsList();
}

function leaveCurrentRoom(client: ConnectedClient): void {
  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  client.roomCode = null;
  const oldFaction = client.faction;
  client.faction = null;
  if (!room) return;

  room.clients.delete(client.id);

  // If the HOST leaves or disconnects while in the waiting lobby, close the entire lobby
  // and eject all guests back to the multiplayer server list!
  if (client.id === room.hostClientId && room.status === 'waiting') {
    closeRoomEntirely(room, `${client.name} closed the lobby.`);
    return;
  }

  // Otherwise free the guest's slot back to 'open'
  if (oldFaction !== null && room.slots[oldFaction]?.clientId === client.id) {
    room.slots[oldFaction] = {
      slot: oldFaction,
      mode: 'open',
      name: 'Open Slot',
      aiDifficulty: 'normal',
      clientId: null,
      connected: false,
      ready: false,
      voiceEnabled: false,
      isHost: false,
    };
  }

  if (room.clients.size === 0) {
    rooms.delete(room.code);
    broadcastRoomsList();
    return;
  }

  if (room.status === 'playing') {
    for (const c of room.clients.values()) {
      sendJson(c.ws, { type: 'opponent_left', name: client.name });
    }
    pushChatEntry(room, 'leave', `${client.name} left the match.`);
  } else {
    pushChatEntry(room, 'leave', `${client.name} left the lobby.`);
  }
  broadcastRoomLobby(room);
  broadcastRoomsList();
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  const discoveredPeers = new Map<string, DiscoveredLanServer>();
  let udpBroadcasting = false;
  let udpSocket: dgram.Socket | null = null;
  let udpTimer: NodeJS.Timeout | null = null;

  function listKnownLanServers(): DiscoveredLanServer[] {
    const now = Date.now();
    const selfCandidates = getLocalLanCandidates();
    const selfIpSet = new Set(selfCandidates.map((c) => c.ip));
    const list: DiscoveredLanServer[] = [];

    // Include remote hosts heard via UDP beacons on the Wi-Fi network
    for (const [key, entry] of discoveredPeers.entries()) {
      if (now - entry.lastSeen > 12000) {
        discoveredPeers.delete(key);
        continue;
      }
      if (selfIpSet.has(entry.ip) && entry.port === PORT) continue;
      list.push({ ...entry, isSelf: false });
    }

    // Include this PC host itself using its primary real Wi-Fi/Ethernet IP
    if (selfCandidates.length > 0) {
      const primary = selfCandidates[0];
      list.push({
        id: `${primary.ip}:${PORT}`,
        name: HOST_DISPLAY_NAME,
        ip: primary.ip,
        port: PORT,
        address: `${primary.ip}:${PORT}`,
        urls: selfCandidates.map((c) => `http://${c.ip}:${PORT}`),
        rooms: getRoomSummaries().length,
        isSelf: true,
        lastSeen: now,
      });
    }

    return list.sort((a, b) => {
      if (Boolean(a.isSelf) !== Boolean(b.isSelf)) return a.isSelf ? 1 : -1;
      if (a.rooms !== b.rooms) return b.rooms - a.rooms;
      return b.lastSeen - a.lastSeen;
    });
  }

  function startUdpLanDiscovery(): void {
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      udpSocket = sock;

      const sendBeacon = (targetIp?: string, targetPort?: number) => {
        if (!udpSocket) return;
        const payload = Buffer.from(JSON.stringify(buildLanBeaconObject(PORT)), 'utf8');
        if (targetIp && targetPort) {
          udpSocket.send(payload, targetPort, targetIp, () => {});
          return;
        }
        for (const bcast of getLocalBroadcastTargets()) {
          udpSocket.send(payload, LAN_DISCOVERY_PORT, bcast, () => {});
        }
      };

      sock.on('error', (err) => {
        udpBroadcasting = false;
        console.warn(`[LAN Discovery] UDP broadcast disabled (${err.message}). Manual IP entry still works.`);
      });

      sock.on('message', (msg, rinfo) => {
        const text = msg.toString('utf8').trim();
        if (text === LAN_DISCOVERY_PROBE) {
          sendBeacon(rinfo.address, rinfo.port);
          return;
        }
        if (!text.startsWith('{') || text.length > 2048) return;
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(text) as Record<string, unknown>;
        } catch {
          return;
        }
        if (parsed.app !== LAN_DISCOVERY_APP_ID) return;
        // Ignore our own UDP broadcast echoes on multi-NIC / virtual-bridge hosts
        if (typeof parsed.instanceId === 'string' && parsed.instanceId === SERVER_INSTANCE_ID) return;
        const port = Number(parsed.port);
        if (!Number.isInteger(port) || port < 1024 || port > 65535) return;
        // Always trust the packet source IP (rinfo.address) instead of any self-reported router IP
        const ip = rinfo.address;
        if (!isValidIpv4(ip) || ip.startsWith('127.') || ip.startsWith('169.254.')) return;
        const rawName = typeof parsed.name === 'string' ? parsed.name : typeof parsed.host === 'string' ? parsed.host : 'Game Host';
        const name = rawName.replace(/[\r\n\t]/g, ' ').trim().slice(0, 48) || 'Game Host';
        const roomsCount = Number.isFinite(Number(parsed.rooms)) ? Math.max(0, Math.floor(Number(parsed.rooms))) : 0;
        const key = `${ip}:${port}`;
        discoveredPeers.set(key, {
          id: key,
          name,
          ip,
          port,
          address: key,
          urls: [`http://${key}`],
          rooms: roomsCount,
          isSelf: false,
          lastSeen: Date.now(),
        });
      });

      sock.bind(LAN_DISCOVERY_PORT, '0.0.0.0', () => {
        try {
          sock.setBroadcast(true);
        } catch {
          // ignore if broadcast flag fails on constrained environments
        }
        udpBroadcasting = true;
        sendBeacon();
        udpTimer = setInterval(() => sendBeacon(), 1500);
        udpTimer.unref?.();
        console.log(`  Wi-Fi Auto-Discovery: UDP broadcasting on port ${LAN_DISCOVERY_PORT}`);
      });
    } catch (err) {
      udpBroadcasting = false;
      console.warn(
        `[LAN Discovery] Could not initialize UDP broadcast (${err instanceof Error ? err.message : String(err)}).`
      );
    }
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: getRoomSummaries() });
  });

  app.get('/api/discover', (_req, res) => {
    // Public read-only LAN discovery beacon metadata (no credentials)
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json(buildLanBeaconObject(PORT));
  });

  app.get('/api/lan-servers', (_req, res) => {
    res.json({
      discoveryPort: LAN_DISCOVERY_PORT,
      broadcasting: udpBroadcasting,
      servers: listKnownLanServers(),
    });
  });

  app.get('/api/network-info', (_req, res) => {
    const candidates = getLocalLanCandidates();
    const lanUrls = candidates.map((c) => `http://${c.ip}:${PORT}`);
    res.json({
      hostName: HOST_DISPLAY_NAME,
      port: PORT,
      primaryAddress: candidates[0] ? `${candidates[0].ip}:${PORT}` : null,
      primaryUrl: lanUrls[0] ?? null,
      lanUrls,
      discoveryPort: LAN_DISCOVERY_PORT,
      broadcasting: udpBroadcasting,
      maps: listMaps().map((m) => ({
        id: m.id,
        name: m.name,
        players: clampMaxPlayers(m.players),
      })),
    });
  });

  app.get('/api/download/android-builder', (_req, res) => {
    const zipPath = path.resolve(__dirname, 'ironfront-android-builder.zip');
    if (!fs.existsSync(zipPath)) {
      res.status(404).json({ error: 'Android builder zip not found.' });
      return;
    }
    res.download(zipPath, 'tactical-warfare-android-builder.zip');
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', perMessageDeflate: false });

  wss.on('connection', (ws) => {
    const client: ConnectedClient = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      ws,
      name: 'Commander',
      roomCode: null,
      faction: null,
      lastChatAt: 0,
    };
    clients.set(ws, client);
    clientsById.set(client.id, client);

    sendJson(ws, {
      type: 'welcome',
      clientId: client.id,
      rooms: getRoomSummaries(),
      lanUrls: getLocalLanUrls(PORT),
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (type === 'ping') {
        sendJson(ws, { type: 'pong', t: msg.t });
        return;
      }

      if (type === 'list_rooms') {
        sendJson(ws, { type: 'rooms_list', rooms: getRoomSummaries() });
        return;
      }

      if (type === 'create_room') {
        leaveCurrentRoom(client);
        const name = sanitizeCallsign(msg.name, 'Commander 1');
        client.name = name;
        const requestedMap = typeof msg.mapId === 'string' ? msg.mapId : DEFAULT_MAP_ID;
        const mapDef = getMapById(requestedMap);
        const maxPlayers = clampMaxPlayers(mapDef.players);
        const code = makeRoomCode();
        const slots = createLobbySlots(maxPlayers, client.id, name);

        const room: Room = {
          code,
          status: 'waiting',
          createdAt: Date.now(),
          hostClientId: client.id,
          mapId: mapDef.id,
          slots,
          clients: new Map([[client.id, client]]),
          chatLog: [],
          state: null,
          aiAgents: [],
          pendingEvents: [],
          lastTick: Date.now(),
        };
        rooms.set(code, room);
        client.roomCode = code;
        client.faction = 0;

        pushChatEntry(
          room,
          'system',
          `Lobby created on ${mapDef.name} (up to ${maxPlayers} players, randomized starts).`
        );
        sendJson(ws, {
          type: 'joined_room',
          code,
          faction: 0,
          name,
          clientId: client.id,
          isHost: true,
        });
        broadcastRoomLobby(room);
        broadcastRoomsList();
        return;
      }

      if (type === 'join_room') {
        const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'error', message: `Lobby ${code || '?'} not found.` });
          return;
        }
        if (room.status === 'playing') {
          sendJson(ws, { type: 'error', message: `Lobby ${code} is already in progress.` });
          return;
        }
        const openIdx = findFirstOpenSlot(room.slots);
        if (openIdx === null) {
          sendJson(ws, { type: 'error', message: `Lobby ${code} has no open human slots.` });
          return;
        }
        leaveCurrentRoom(client);
        const name = sanitizeCallsign(msg.name, `Commander ${openIdx + 1}`);
        client.name = name;
        client.roomCode = code;
        client.faction = openIdx as FactionId;
        room.clients.set(client.id, client);
        room.slots[openIdx] = {
          slot: openIdx as FactionId,
          mode: 'human',
          name,
          aiDifficulty: 'normal',
          clientId: client.id,
          connected: true,
          ready: true,
          voiceEnabled: false,
          isHost: false,
        };
        sendJson(ws, {
          type: 'joined_room',
          code,
          faction: openIdx,
          name,
          clientId: client.id,
          isHost: false,
        });
        pushChatEntry(room, 'join', `${name} joined the lobby.`);
        broadcastRoomLobby(room);
        broadcastRoomsList();
        return;
      }

      if (type === 'leave_room') {
        leaveCurrentRoom(client);
        sendJson(ws, { type: 'left_room', rooms: getRoomSummaries() });
        return;
      }

      if (type === 'set_map') {
        if (!client.roomCode) return;
        const room = rooms.get(client.roomCode);
        if (!room || room.status !== 'waiting' || room.hostClientId !== client.id) return;
        const requestedMap = typeof msg.mapId === 'string' ? msg.mapId : DEFAULT_MAP_ID;
        const mapDef = getMapById(requestedMap);
        if (mapDef.id === room.mapId) return;
        const maxPlayers = clampMaxPlayers(mapDef.players);
        const { slots, ejectedClientIds } = resizeLobbySlots(room.slots, maxPlayers);
        room.mapId = mapDef.id;
        room.slots = slots;

        for (const eid of ejectedClientIds) {
          const kicked = room.clients.get(eid);
          if (kicked) {
            room.clients.delete(eid);
            kicked.roomCode = null;
            kicked.faction = null;
            sendJson(kicked.ws, {
              type: 'lobby_closed',
              code: room.code,
              reason: `Host switched to ${mapDef.name} (${maxPlayers} players max).`,
              rooms: getRoomSummaries(),
            });
          }
        }
        pushChatEntry(
          room,
          'system',
          `Host switched map to ${mapDef.name} (${maxPlayers} max players).`
        );
        broadcastRoomLobby(room);
        broadcastRoomsList();
        return;
      }

      if (type === 'update_slot') {
        if (!client.roomCode) return;
        const room = rooms.get(client.roomCode);
        if (!room || room.status !== 'waiting' || room.hostClientId !== client.id) return;
        const slotIdx = typeof msg.slot === 'number' ? Math.floor(msg.slot) : -1;
        if (slotIdx < 1 || slotIdx >= room.slots.length) return;
        const current = room.slots[slotIdx];
        const nextMode = msg.mode;
        const nextDiff: Difficulty = isValidDifficulty(msg.aiDifficulty)
          ? msg.aiDifficulty
          : current.aiDifficulty;

        if (!isValidHostSlotMode(nextMode)) return;

        // If removing an occupying human player, notify & eject them cleanly
        if (current.mode === 'human' && current.clientId) {
          const kicked = room.clients.get(current.clientId);
          if (kicked) {
            room.clients.delete(current.clientId);
            kicked.roomCode = null;
            kicked.faction = null;
            sendJson(kicked.ws, {
              type: 'lobby_closed',
              code: room.code,
              reason: 'Host changed your slot.',
              rooms: getRoomSummaries(),
            });
            pushChatEntry(room, 'leave', `${kicked.name} left the lobby.`);
          }
        }

        if (nextMode === 'ai') {
          room.slots[slotIdx] = {
            slot: slotIdx as FactionId,
            mode: 'ai',
            name: `AI (${nextDiff.toUpperCase()})`,
            aiDifficulty: nextDiff,
            clientId: null,
            connected: false,
            ready: true,
            voiceEnabled: false,
            isHost: false,
          };
        } else if (nextMode === 'closed') {
          room.slots[slotIdx] = {
            slot: slotIdx as FactionId,
            mode: 'closed',
            name: 'Closed',
            aiDifficulty: nextDiff,
            clientId: null,
            connected: false,
            ready: false,
            voiceEnabled: false,
            isHost: false,
          };
        } else {
          room.slots[slotIdx] = {
            slot: slotIdx as FactionId,
            mode: 'open',
            name: 'Open Slot',
            aiDifficulty: nextDiff,
            clientId: null,
            connected: false,
            ready: false,
            voiceEnabled: false,
            isHost: false,
          };
        }
        broadcastRoomLobby(room);
        broadcastRoomsList();
        return;
      }

      if (type === 'chat_message') {
        if (!client.roomCode || client.faction === null) return;
        const room = rooms.get(client.roomCode);
        if (!room) return;
        const now = Date.now();
        if (now - client.lastChatAt < 120) return;
        const text = sanitizeChatText(msg.text);
        if (!text) return;
        client.lastChatAt = now;
        pushChatEntry(room, 'chat', text, client.name, client.faction);
        return;
      }

      if (type === 'voice_state') {
        if (!client.roomCode || client.faction === null) return;
        const room = rooms.get(client.roomCode);
        if (!room) return;
        const enabled = Boolean(msg.enabled);
        const slot = room.slots[client.faction];
        if (!slot || slot.clientId !== client.id) return;
        if (slot.voiceEnabled !== enabled) {
          slot.voiceEnabled = enabled;
          pushChatEntry(
            room,
            'system',
            `${client.name} ${enabled ? 'enabled' : 'disabled'} voice chat.`
          );
          broadcastRoomLobby(room);
        }
        return;
      }

      if (type === 'rtc_offer' || type === 'rtc_answer' || type === 'rtc_ice') {
        if (!client.roomCode) return;
        const room = rooms.get(client.roomCode);
        if (!room) return;
        const targetId = typeof msg.targetClientId === 'string' ? msg.targetClientId : '';
        const target = room.clients.get(targetId);
        if (!target || target.id === client.id) return;
        sendJson(target.ws, {
          type,
          fromClientId: client.id,
          sdp: msg.sdp,
          candidate: msg.candidate,
        });
        return;
      }

      if (type === 'start_match') {
        if (!client.roomCode) return;
        const room = rooms.get(client.roomCode);
        if (!room || room.status !== 'waiting' || room.hostClientId !== client.id) return;
        const stats = countLobbyStats(room.slots);
        if (!stats.canStart) {
          sendJson(ws, {
            type: 'error',
            message: 'Need at least 2 players (human or AI) in the lobby to start.',
          });
          return;
        }

        const roster = room.slots
          .filter((s) => (s.mode === 'human' && s.connected) || s.mode === 'ai')
          .map((s) => ({ faction: s.slot, name: s.name }));

        room.status = 'playing';
        room.state = createMultiplayerState(roster, room.mapId);
        room.aiAgents = room.slots
          .filter((s) => s.mode === 'ai')
          .map((s) => ({
            faction: s.slot,
            difficulty: s.aiDifficulty,
            memory: createAiMemory(s.aiDifficulty),
          }));
        room.pendingEvents = [];
        room.lastTick = Date.now();

        for (const member of room.clients.values()) {
          if (member.faction !== null) {
            sendJson(member.ws, {
              type: 'match_started',
              code: room.code,
              faction: member.faction,
              mapId: room.mapId,
              state: room.state,
            });
          }
        }
        broadcastRoomsList();
        return;
      }

      if (type === 'command') {
        if (!client.roomCode || client.faction === null) return;
        const room = rooms.get(client.roomCode);
        if (!room || !room.state || room.status !== 'playing') return;
        const cmd = msg.cmd as PlayerCommand;
        if (!cmd || typeof cmd.type !== 'string') return;
        applyCommand(room.state, client.faction, cmd, room.pendingEvents);
        return;
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(client);
      clients.delete(ws);
      clientsById.delete(client.id);
    });
  });

  // Authoritative 20Hz simulation loop for active multiplayer rooms (including AI slots!)
  setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.status !== 'playing' || !room.state) continue;
      const dt = Math.min(0.05, Math.max(0.001, (now - room.lastTick) / 1000));
      room.lastTick = now;

      for (const ai of room.aiAgents) {
        runAiTick(room.state, ai.faction, ai.difficulty, ai.memory, room.pendingEvents);
      }

      const stepEvents = stepSimulation(room.state, dt);
      const events =
        room.pendingEvents.length > 0
          ? room.pendingEvents.splice(0, room.pendingEvents.length).concat(stepEvents)
          : stepEvents;

      const shouldBroadcast =
        room.state.finished ||
        events.length > 0 ||
        now - (room.lastBroadcast ?? 0) >= 66;
      if (shouldBroadcast) {
        room.lastBroadcast = now;
        const payload = JSON.stringify({
          type: 'state',
          state: compactStateForWire(room.state),
          events: events.slice(0, 40),
        });
        for (const c of room.clients.values()) {
          // Backpressure guard: drop stale intermediate snapshot if Wi-Fi socket is already backed up
          if (c.ws.readyState === WebSocket.OPEN && c.ws.bufferedAmount < 64 * 1024) {
            c.ws.send(payload);
          }
        }
      }

      if (room.state.finished) {
        room.status = 'finished';
        broadcastRoomLobby(room);
        broadcastRoomsList();
      }
    }
  }, 50);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    const candidates = getLocalLanCandidates();
    console.log('');
    console.log('======================================================');
    console.log(`  Tactical Warfare Game Server (${HOST_DISPLAY_NAME})`);
    console.log(`  Local:  http://localhost:${PORT}`);
    if (candidates.length > 0) {
      console.log(`  Host IP for Android/Wi-Fi:  ${candidates[0].ip}:${PORT}`);
      for (const c of candidates) {
        console.log(`  LAN URL (${c.iface}):  http://${c.ip}:${PORT}`);
      }
    } else {
      console.log('  [WARN] No physical Wi-Fi/Ethernet IPv4 detected.');
    }
    console.log('======================================================');
    startUdpLanDiscovery();
  });

  const cleanupUdp = () => {
    if (udpTimer) {
      clearInterval(udpTimer);
      udpTimer = null;
    }
    if (udpSocket) {
      try {
        udpSocket.close();
      } catch {
        // ignore close errors
      }
      udpSocket = null;
    }
  };
  process.once('SIGINT', () => {
    cleanupUdp();
    process.exit(0);
  });
  process.once('SIGTERM', () => {
    cleanupUdp();
    process.exit(0);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
