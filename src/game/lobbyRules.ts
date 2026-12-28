import type { Difficulty, FactionId, LobbySlot, LobbySlotMode } from './types.ts';
import { MAX_MULTIPLAYER_SLOTS } from './types.ts';

export function clampMaxPlayers(mapPlayerCount: number): number {
  return Math.max(2, Math.min(MAX_MULTIPLAYER_SLOTS, Math.floor(mapPlayerCount || 2)));
}

export function sanitizeCallsign(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/[^\w \-]/g, '').slice(0, 18);
  return cleaned || fallback;
}

export function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // Remove ASCII control characters (except spaces) and cap at 240 chars
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 32 && code !== 127) {
      out += raw[i];
    } else if (code === 9 || code === 10 || code === 13) {
      out += ' ';
    }
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, 240);
}

export function isValidDifficulty(v: unknown): v is Difficulty {
  return v === 'easy' || v === 'normal' || v === 'hard';
}

export function isValidHostSlotMode(v: unknown): v is Exclude<LobbySlotMode, 'human'> {
  return v === 'open' || v === 'ai' || v === 'closed';
}

export function createLobbySlots(
  maxPlayers: number,
  hostClientId: string,
  hostName: string
): LobbySlot[] {
  const cap = clampMaxPlayers(maxPlayers);
  const slots: LobbySlot[] = [];
  for (let i = 0; i < cap; i++) {
    if (i === 0) {
      slots.push({
        slot: 0,
        mode: 'human',
        name: hostName,
        aiDifficulty: 'normal',
        clientId: hostClientId,
        connected: true,
        ready: true,
        voiceEnabled: false,
        isHost: true,
      });
    } else {
      slots.push({
        slot: i as FactionId,
        mode: 'open',
        name: 'Open Slot',
        aiDifficulty: 'normal',
        clientId: null,
        connected: false,
        ready: false,
        voiceEnabled: false,
        isHost: false,
      });
    }
  }
  return slots;
}

export function resizeLobbySlots(
  existing: LobbySlot[],
  newMaxPlayers: number
): { slots: LobbySlot[]; ejectedClientIds: string[] } {
  const cap = clampMaxPlayers(newMaxPlayers);
  const slots: LobbySlot[] = [];
  const ejectedClientIds: string[] = [];

  for (let i = 0; i < existing.length; i++) {
    if (i >= cap && existing[i].mode === 'human' && existing[i].clientId) {
      ejectedClientIds.push(existing[i].clientId!);
    }
  }

  for (let i = 0; i < cap; i++) {
    if (i < existing.length) {
      slots.push({ ...existing[i], slot: i as FactionId });
    } else {
      slots.push({
        slot: i as FactionId,
        mode: 'open',
        name: 'Open Slot',
        aiDifficulty: 'normal',
        clientId: null,
        connected: false,
        ready: false,
        voiceEnabled: false,
        isHost: false,
      });
    }
  }

  return { slots, ejectedClientIds };
}

export function findFirstOpenSlot(slots: ReadonlyArray<LobbySlot>): number | null {
  for (let i = 1; i < slots.length; i++) {
    if (slots[i].mode === 'open') return i;
  }
  return null;
}

export function countLobbyStats(slots: ReadonlyArray<LobbySlot>): {
  humanCount: number;
  aiCount: number;
  activeCount: number;
  openCount: number;
  maxPlayers: number;
  canStart: boolean;
} {
  let humanCount = 0;
  let aiCount = 0;
  let openCount = 0;
  for (const s of slots) {
    if (s.mode === 'human' && s.connected) humanCount += 1;
    else if (s.mode === 'ai') aiCount += 1;
    else if (s.mode === 'open') openCount += 1;
  }
  const activeCount = humanCount + aiCount;
  return {
    humanCount,
    aiCount,
    activeCount,
    openCount,
    maxPlayers: slots.length,
    canStart: activeCount >= 2,
  };
}

export function formatLobbyUptime(createdAtMs: number, nowMs: number = Date.now()): string {
  const sec = Math.max(0, Math.floor((nowMs - createdAtMs) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
