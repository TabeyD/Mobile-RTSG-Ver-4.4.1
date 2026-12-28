/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw, Users } from 'lucide-react';
import {
  APP_VERSION,
  AnyResearchKind,
  BUILDING_SPECS,
  BuildingKind,
  Difficulty,
  FactionId,
  FxEvent,
  GameMode,
  GameState,
  LobbyChatEntry,
  LobbySlot,
  LobbySlotMode,
  PlayerCommand,
  RadialActionId,
  RadialItem,
  RoomSummary,
  UNIT_SPECS,
  UnderAttackToastRecord,
  UnitKind,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  computeEdgeScrollVector,
  createLockedSpecials,
  getActiveResearchKinds,
  getBuildCategoryItems,
  getBuildItemsForCategory,
  getBuildingRadialItems,
  getRootRadialItems,
  getSpecialRadialItems,
  isProductionBuildingKind,
  isResearchBuildingKind,
  shouldShowUnderAttackAlert,
} from './game/types';
import {
  applyCommand,
  canPlaceBuilding,
  createInitialState,
  getUnitEffectiveDamage,
  isPointBlockedByTree,
  isPointTooCloseToResourceForCC,
  selectSameBuildingsInView,
  selectSameTypeInView,
  snapToGrid,
  stepSimulation,
} from './game/sim';
import { CENTER_BRIDGE_POS, P1_BASE } from './game/mapLayout';
import { DEFAULT_MAP_ID, listMaps } from './game/maps';
import {
  FogGrid,
  FogMemory,
  FogMemoryEntry,
  createFogGrid,
  isPointExplored,
  isPointVisible,
  resetFogGrid,
  updateFogGrid,
  updateFogMemory,
} from './game/fog';
import { AiMemory, createAiMemory, runAiTick } from './game/ai';
import { Camera, HoldIndicator, RtsRenderer, SelectionBox } from './game/renderer';
import { soundEngine } from './game/audio';
import { GameHud, HudSnapshot, OrderMode, buildHudSnapshot } from './components/GameHud';
import type { MinimapAlert, MinimapMarker } from './components/Minimap';
import type { TacticalEntityStats } from './components/TacticalStatsCard';
import { EndMatchSnapshot, MatchStatsModal } from './components/MatchStatsModal';
import { MultiplayerModal } from './components/MultiplayerModal';
import { useLobbyVoice } from './components/useLobbyVoice';
import { RadialCommandWheel, pickRadialIndex } from './components/RadialCommandWheel';
import {
  DiscoveredLanServer,
  RelayAiAgent,
  WireGameState,
  buildWsUrl,
  compactStateForWire,
  createRelayMatchBundle,
  hydrateStateFromWire,
  normalizeServerHostInput,
  pickAutoConnectServer,
  sanitizeLanServers,
  sanitizeLanUrls,
} from './game/networkUtils';
import {
  discoverNativeLanServers,
  getNativeLanHostInfo,
  isNativeAndroidPlatform,
  isNativeDiscoveryAvailable,
  isNativeLanHostAvailable,
  startNativeLanHost,
  stopNativeLanHost,
} from './game/nativeLanHost';

type RadialPage =
  | 'root'
  | 'buildCat'
  | 'build_basic'
  | 'build_defense'
  | 'build_advanced'
  | 'build_command'
  | 'special'
  | 'building';

const HOLD_MENU_MS = 1100;
const HOLD_RING_DELAY_MS = 140;

const EMPTY_HUD: HudSnapshot = {
  ore: 260,
  gas: 80,
  supplyUsed: 5,
  supplyCap: 12,
  time: 0,
  attackLevel: 0,
  defenseLevel: 0,
  airAttackLevel: 0,
  airDefenseLevel: 0,
  selectedUnits: [],
  selectedBuilding: null,
  selectedBuildingIds: [],
  selectedBuildingCount: 0,
  groupCounts: [0, 0, 0],
  activeBuildKind: null,
  autoRepairEnabled: true,
  hasFactory: false,
  hasResearch: false,
  hasAdvResearch: false,
  activeResearchKinds: [],
  idleWorkerCount: 0,
  factoryCount: 0,
  unlockedSpecials: createLockedSpecials(),
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function clampCamera(cam: Camera, vpW: number, vpH: number): void {
  const halfW = vpW / (2 * cam.zoom);
  const halfH = vpH / (2 * cam.zoom);
  if (halfW * 2 >= WORLD_WIDTH) {
    cam.x = WORLD_WIDTH / 2;
  } else {
    cam.x = clamp(cam.x, halfW, WORLD_WIDTH - halfW);
  }
  if (halfH * 2 >= WORLD_HEIGHT) {
    cam.y = WORLD_HEIGHT / 2;
  } else {
    cam.y = clamp(cam.y, halfH, WORLD_HEIGHT - halfH);
  }
}


export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<RtsRenderer | null>(null);
  const stateRef = useRef<GameState>(createInitialState('Commander', 'Dominion AI'));
  const aiMemRef = useRef<AiMemory>(createAiMemory('normal'));
  const titleAi0Ref = useRef<AiMemory>(createAiMemory('normal'));
  const titleAi1Ref = useRef<AiMemory>(createAiMemory('normal'));

  const modeRef = useRef<GameMode>('title');
  const pausedRef = useRef<boolean>(false);
  const difficultyRef = useRef<Difficulty>('normal');
  const mapIdRef = useRef<string>(DEFAULT_MAP_ID);
  const myFactionRef = useRef<FactionId>(0);

  const cameraRef = useRef<Camera>({ x: P1_BASE.x + 160, y: P1_BASE.y - 80, zoom: 1.0 });
  const viewportRef = useRef<{ w: number; h: number }>({ w: 1280, h: 720 });

  const selectedUnitsRef = useRef<Set<number>>(new Set());
  const selectedBuildingRef = useRef<number | null>(null);
  const selectedBuildingsRef = useRef<Set<number>>(new Set());
  const groupsRef = useRef<[Set<number>, Set<number>, Set<number>]>([
    new Set(),
    new Set(),
    new Set(),
  ]);
  const selectionBoxRef = useRef<SelectionBox>({
    active: false,
    startX: 0,
    startY: 0,
    curX: 0,
    curY: 0,
  });
  const activeBuildRef = useRef<BuildingKind | null>(null);
  const orderModeRef = useRef<OrderMode>('smart');
  const pointerWorldRef = useRef<{ x: number; y: number }>({ x: P1_BASE.x + 160, y: P1_BASE.y - 80 });
  const keysPressedRef = useRef<Set<string>>(new Set());
  const leftPadVecRef = useRef<{ dx: number; dy: number; active: boolean }>({
    dx: 0,
    dy: 0,
    active: false,
  });
  const rightPadVecRef = useRef<{ dx: number; dy: number; active: boolean }>({
    dx: 0,
    dy: 0,
    active: false,
  });
  const lastTapRef = useRef<{ time: number; x: number; y: number; unitId: number | null }>({
    time: 0,
    x: 0,
    y: 0,
    unitId: null,
  });
  const lastRightTapRef = useRef<{ time: number; x: number; y: number }>({
    time: 0,
    x: 0,
    y: 0,
  });
  const lastIdleWorkerIdRef = useRef<number | null>(null);
  const dragPointerRef = useRef<{
    id: number | null;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    button: number;
    isPanning: boolean;
    isTouch: boolean;
    edgeScrolled: boolean;
  }>({
    id: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: false,
    button: 0,
    isPanning: false,
    isTouch: false,
    edgeScrolled: false,
  });
  const touchEdgeScrollRef = useRef<{ pointerId: number | null; dx: number; dy: number }>({
    pointerId: null,
    dx: 0,
    dy: 0,
  });
  const mouseEdgeRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const wsRef = useRef<WebSocket | null>(null);
  const notifyTimerRef = useRef<number | null>(null);
  const endedReportedRef = useRef<boolean>(false);
  const fogRef = useRef<FogGrid | null>(createFogGrid());
  const fogMemoryRef = useRef<FogMemory>(new Map());
  const inspectedMemoryRef = useRef<FogMemoryEntry | null>(null);
  const inspectedTargetRef = useRef<{ entityType: 'unit' | 'building' | 'resource'; id: number } | null>(null);
  const [inspectedMemory, setInspectedMemory] = useState<FogMemoryEntry | null>(null);
  const minimapAlertsRef = useRef<MinimapAlert[]>([]);
  const minimapMarkersRef = useRef<MinimapMarker[]>([]);
  const lastUnderAttackToastsRef = useRef<UnderAttackToastRecord[]>([]);
  const underAttackTimerRef = useRef<number | null>(null);
  const [underAttackToast, setUnderAttackToast] = useState<{ text: string; x: number; y: number } | null>(null);
  const prodCycleIdxRef = useRef<number>(0);
  const resCycleIdxRef = useRef<number>(0);
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    startDist: number;
    dist: number;
    midX: number;
    midY: number;
    pinching: boolean;
  } | null>(null);
  const rightPadDownTimeRef = useRef<number>(0);
  const buildDraggingRef = useRef<boolean>(false);
  const holdRef = useRef<{
    pointerId: number;
    entityType: 'unit' | 'building';
    entityId: number;
    x: number;
    y: number;
    radius: number;
    startTime: number;
    cancelled: boolean;
  } | null>(null);

  // Radial Command Wheel state + refs so right-joypad release callbacks never read stale state
  const [radialOpen, setRadialOpen] = useState(false);
  const [radialPinned, setRadialPinned] = useState(false);
  const [radialPage, setRadialPage] = useState<RadialPage>('root');
  const [radialDot, setRadialDot] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const radialOpenRef = useRef(false);
  const radialPinnedRef = useRef(false);
  const radialPageRef = useRef<RadialPage>('root');
  radialOpenRef.current = radialOpen;
  radialPinnedRef.current = radialPinned;
  radialPageRef.current = radialPage;

  // React UI state (updated at discrete/throttled intervals, never 60Hz!)
  const [mode, setMode] = useState<GameMode>('title');
  const [paused, setPaused] = useState(false);
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [selectedMapId, setSelectedMapId] = useState<string>(DEFAULT_MAP_ID);
  const availableMaps = listMaps();
  const [muted, setMuted] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [orderMode, setOrderModeState] = useState<OrderMode>('smart');
  const [buildGridToggleNonce, setBuildGridToggleNonce] = useState(0);
  const [cmdMenuResetNonce, setCmdMenuResetNonce] = useState(0);
  const [hud, setHud] = useState<HudSnapshot>(EMPTY_HUD);
  const [notify, setNotify] = useState<string | null>(null);
  const [endSnapshot, setEndSnapshot] = useState<EndMatchSnapshot | null>(null);

  // Multiplayer Lobby State
  const [mpOpen, setMpOpen] = useState(false);
  const mpOpenRef = useRef(false);
  mpOpenRef.current = mpOpen;
  const [serverHost, setServerHost] = useState<string>(() => {
    try {
      return normalizeServerHostInput(window.localStorage.getItem('tw_server_host') || '');
    } catch {
      return '';
    }
  });
  const serverHostRef = useRef(serverHost);
  serverHostRef.current = serverHost;
  const manualHostPinnedRef = useRef<boolean>(Boolean(serverHost));
  const [lanUrls, setLanUrls] = useState<string[]>([]);
  const [discoveredServers, setDiscoveredServers] = useState<DiscoveredLanServer[]>([]);
  const [scanningLan, setScanningLan] = useState(false);
  const [autoConnectNotice, setAutoConnectNotice] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [mpError, setMpError] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const roomCodeRef = useRef<string | null>(null);
  roomCodeRef.current = roomCode;
  const [roomCreatedAt, setRoomCreatedAt] = useState<number>(0);
  const [roomMapId, setRoomMapId] = useState<string>(DEFAULT_MAP_ID);
  const [myClientId, setMyClientId] = useState<string | null>(null);
  const myClientIdRef = useRef<string | null>(null);
  myClientIdRef.current = myClientId;
  const [isHost, setIsHost] = useState(false);
  const [myFaction, setMyFaction] = useState<FactionId>(0);
  const [lobbySlots, setLobbySlots] = useState<LobbySlot[]>([]);
  const [chatLog, setChatLog] = useState<LobbyChatEntry[]>([]);
  const [openRooms, setOpenRooms] = useState<RoomSummary[]>([]);
  const [nativeHostAvailable] = useState<boolean>(() => isNativeLanHostAvailable());
  const [isOldAndroidApk] = useState<boolean>(
    () => isNativeAndroidPlatform() && !isNativeLanHostAvailable()
  );
  const [nativeHostRunning, setNativeHostRunning] = useState(false);
  const [nativeHostError, setNativeHostError] = useState<string | null>(null);
  const nativeLocalWsUrlRef = useRef<string | null>(null);
  const isMatchHostRef = useRef(false);
  const hostAiAgentsRef = useRef<RelayAiAgent[]>([]);
  const hostPendingEventsRef = useRef<ReturnType<typeof stepSimulation>>([]);
  const netSnapshotAgeRef = useRef<number>(0);
  const hostBroadcastAccumRef = useRef(0);

  const voice = useLobbyVoice({
    wsRef,
    roomCode,
    myClientId,
    slots: lobbySlots,
  });
  const voiceSignalRef = useRef(voice.handleSignalMessage);
  voiceSignalRef.current = voice.handleSignalMessage;
  const stopVoiceRef = useRef(voice.stopAllVoice);
  stopVoiceRef.current = voice.stopAllVoice;

  const showToast = useCallback((msg: string) => {
    setNotify(msg);
    if (notifyTimerRef.current) window.clearTimeout(notifyTimerRef.current);
    notifyTimerRef.current = window.setTimeout(() => setNotify(null), 1900);
  }, []);

  const clearSelectedBuildings = useCallback(() => {
    selectedBuildingRef.current = null;
    selectedBuildingsRef.current.clear();
  }, []);

  const setSelectedBuildings = useCallback((ids: number[]) => {
    selectedBuildingsRef.current = new Set(ids);
    selectedBuildingRef.current = ids.length > 0 ? ids[0] : null;
  }, []);

  const syncHud = useCallback(() => {
    const state = stateRef.current;
    const faction = myFactionRef.current;
    const fog = modeRef.current === 'title' ? null : fogRef.current;
    const snap = buildHudSnapshot(
      state,
      faction,
      selectedUnitsRef.current,
      selectedBuildingRef.current,
      groupsRef.current,
      activeBuildRef.current,
      selectedBuildingsRef.current
    );

    // Resolve live inspected enemy unit, enemy building, or neutral resource node
    let inspectedTarget: TacticalEntityStats | null = null;
    const it = inspectedTargetRef.current;
    if (it && snap.selectedUnits.length === 0 && !snap.selectedBuilding) {
      if (it.entityType === 'unit') {
        const u = state.units.find((item) => item.id === it.id);
        if (u && (!fog || u.faction === faction || isPointVisible(fog, u.x, u.y))) {
          const pl = state.players[u.faction];
          const isFlying = Boolean(UNIT_SPECS[u.kind].isFlying);
          inspectedTarget = {
            entityType: 'unit',
            id: u.id,
            faction: u.faction,
            isEnemy: u.faction !== faction,
            kind: u.kind,
            hp: u.hp,
            maxHp: u.maxHp,
            effectiveDamage: getUnitEffectiveDamage(state, u),
            attackLevel: isFlying ? pl.airAttackLevel : pl.attackLevel,
            defenseLevel: isFlying ? pl.airDefenseLevel : pl.defenseLevel,
            sieged: u.kind === 'siege' && u.siegeMode === 'siege',
            kills: u.kills ?? 0,
            unlockedSpecials: pl.unlockedSpecials,
            specialTimer: u.specialTimer,
            specialCooldown: u.specialCooldown,
          };
        } else {
          inspectedTargetRef.current = null;
        }
      } else if (it.entityType === 'building') {
        const b = state.buildings.find((item) => item.id === it.id);
        if (b && (!fog || b.faction === faction || isPointVisible(fog, b.x, b.y))) {
          inspectedTarget = {
            entityType: 'building',
            id: b.id,
            faction: b.faction,
            isEnemy: b.faction !== faction,
            kind: b.kind,
            hp: b.hp,
            maxHp: b.maxHp,
            kills: b.kills ?? 0,
            complete: b.complete,
            buildProgress: b.buildProgress,
            researchKind: b.researchKind,
            researchProgress: b.researchProgress,
            researchDuration: b.researchDuration,
            scanCooldown: b.scanCooldown,
            queueCount: b.queue.length,
          };
        } else {
          inspectedTargetRef.current = null;
        }
      } else {
        const r = state.resources.find((item) => item.id === it.id);
        if (r) {
          inspectedTarget = {
            entityType: 'resource',
            id: r.id,
            kind: r.kind,
            amount: r.amount,
            maxAmount: r.maxAmount,
          };
        } else {
          inspectedTargetRef.current = null;
        }
      }
    } else if (it && (snap.selectedUnits.length > 0 || snap.selectedBuilding)) {
      inspectedTargetRef.current = null;
    }

    setHud({ ...snap, inspectedTarget });
    setInspectedMemory(inspectedMemoryRef.current ? { ...inspectedMemoryRef.current } : null);
  }, []);

  const handleUiEvents = useCallback((evs: FxEvent[]) => {
    const nowMs = performance.now();
    const myFaction = myFactionRef.current;
    const cam = cameraRef.current;
    const vp = viewportRef.current;
    const vpRect = {
      left: cam.x - vp.w / (2 * cam.zoom),
      right: cam.x + vp.w / (2 * cam.zoom),
      top: cam.y - vp.h / (2 * cam.zoom),
      bottom: cam.y + vp.h / (2 * cam.zoom),
    };
    for (const ev of evs) {
      if (ev.type === 'terrainX' && (ev.faction === undefined || ev.faction === myFaction)) {
        minimapMarkersRef.current.push({
          x: ev.x,
          y: ev.y,
          color: ev.color ?? '#38bdf8',
          startedAtMs: nowMs,
        });
        if (minimapMarkersRef.current.length > 8) minimapMarkersRef.current.shift();
      } else if (ev.type === 'underAttack' && ev.faction === myFaction) {
        // Always flash red rectangle on minimap (even when visible on screen!)
        const nearExisting = minimapAlertsRef.current.some(
          (a) => nowMs - a.startedAtMs < 350 && Math.hypot(a.x - ev.x, a.y - ev.y) < 120
        );
        if (!nearExisting) {
          minimapAlertsRef.current.push({ x: ev.x, y: ev.y, startedAtMs: nowMs });
          if (minimapAlertsRef.current.length > 6) minimapAlertsRef.current.shift();
        }
        // Only show text toast when OFF-screen and past cooldowns
        if (shouldShowUnderAttackAlert(nowMs, ev.x, ev.y, vpRect, lastUnderAttackToastsRef.current)) {
          lastUnderAttackToastsRef.current.push({ x: ev.x, y: ev.y, atMs: nowMs });
          if (lastUnderAttackToastsRef.current.length > 10) lastUnderAttackToastsRef.current.shift();
          const text = ev.entityType === 'building' ? 'Base under attack' : 'Units under attack';
          setUnderAttackToast({ text, x: ev.x, y: ev.y });
          if (underAttackTimerRef.current) window.clearTimeout(underAttackTimerRef.current);
          underAttackTimerRef.current = window.setTimeout(() => setUnderAttackToast(null), 3600);
        }
      }
    }
  }, []);

  const setOrderMode = useCallback((next: OrderMode) => {
    orderModeRef.current = next;
    setOrderModeState(next);
  }, []);

  const screenToWorld = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect() ?? {
      left: 0,
      top: 0,
      width: viewportRef.current.w,
      height: viewportRef.current.h,
    };
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const cam = cameraRef.current;
    return {
      sx,
      sy,
      wx: (sx - rect.width / 2) / cam.zoom + cam.x,
      wy: (sy - rect.height / 2) / cam.zoom + cam.y,
    };
  }, []);

  const dispatchCommand = useCallback(
    (cmd: PlayerCommand) => {
      if (modeRef.current === 'multiplayer' && !isMatchHostRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'command', cmd }));
        return;
      }
      const events: ReturnType<typeof stepSimulation> = [];
      applyCommand(stateRef.current, myFactionRef.current, cmd, events);
      if (isMatchHostRef.current && events.length > 0) {
        hostPendingEventsRef.current.push(...events);
      }
      if (rendererRef.current) rendererRef.current.ingestEvents(events);
      handleUiEvents(events);
      for (const ev of events) {
        if (ev.sound) soundEngine.play(ev.sound);
        if (ev.type === 'error' && ev.text) showToast(ev.text);
      }
      syncHud();
    },
    [handleUiEvents, showToast, syncHud]
  );

  const centerOnBase = useCallback((faction?: FactionId) => {
    const f = faction ?? myFactionRef.current;
    const cmd = stateRef.current.buildings.find((b) => b.faction === f && b.kind === 'command');
    if (cmd) {
      const inX = Math.sign(WORLD_WIDTH / 2 - cmd.x) || 1;
      const inY = Math.sign(WORLD_HEIGHT / 2 - cmd.y) || 1;
      cameraRef.current.x = cmd.x + inX * 140;
      cameraRef.current.y = cmd.y + inY * 90;
      clampCamera(cameraRef.current, viewportRef.current.w, viewportRef.current.h);
    }
  }, []);

  const selectAllCombat = useCallback(() => {
    const combat = stateRef.current.units.filter(
      (u) =>
        u.faction === myFactionRef.current &&
        u.kind !== 'worker' &&
        u.kind !== 'truck' &&
        UNIT_SPECS[u.kind].damage > 0
    );
    if (combat.length === 0) {
      showToast('No combat units yet — build a Vehicle Factory');
      return;
    }
    selectedUnitsRef.current = new Set(combat.map((u) => u.id));
    clearSelectedBuildings();
    activeBuildRef.current = null;
    soundEngine.play('select');
    syncHud();
  }, [clearSelectedBuildings, showToast, syncHud]);

  const selectIdleWorker = useCallback(() => {
    const idleWorkers = stateRef.current.units.filter(
      (u) => u.faction === myFactionRef.current && u.kind === 'worker' && u.order === 'idle'
    );
    if (idleWorkers.length === 0) {
      lastIdleWorkerIdRef.current = null;
      showToast('No idle workers');
      return;
    }
    const prevIdx = idleWorkers.findIndex((u) => u.id === lastIdleWorkerIdRef.current);
    const nextIdx = prevIdx >= 0 ? (prevIdx + 1) % idleWorkers.length : 0;
    const worker = idleWorkers[nextIdx];
    lastIdleWorkerIdRef.current = worker.id;
    selectedUnitsRef.current = new Set([worker.id]);
    clearSelectedBuildings();
    activeBuildRef.current = null;
    cameraRef.current.x = worker.x;
    cameraRef.current.y = worker.y;
    clampCamera(cameraRef.current, viewportRef.current.w, viewportRef.current.h);
    soundEngine.play('select');
    syncHud();
  }, [clearSelectedBuildings, showToast, syncHud]);

  const selectAllFactories = useCallback(() => {
    const factories = stateRef.current.buildings.filter(
      (b) => b.faction === myFactionRef.current && b.kind === 'factory' && b.complete
    );
    if (factories.length === 0) {
      showToast('No completed factories yet');
      return;
    }
    selectedUnitsRef.current.clear();
    inspectedTargetRef.current = null;
    inspectedMemoryRef.current = null;
    setSelectedBuildings(factories.map((b) => b.id));
    activeBuildRef.current = null;
    setOrderMode('smart');
    soundEngine.play('select');
    syncHud();
  }, [setOrderMode, setSelectedBuildings, showToast, syncHud]);

  const selectAllProduction = useCallback(() => {
    const list = stateRef.current.buildings.filter(
      (b) => b.faction === myFactionRef.current && isProductionBuildingKind(b.kind) && b.complete
    );
    if (list.length === 0) {
      showToast('No production buildings ready');
      return;
    }
    selectedUnitsRef.current.clear();
    inspectedTargetRef.current = null;
    inspectedMemoryRef.current = null;
    setSelectedBuildings(list.map((b) => b.id));
    activeBuildRef.current = null;
    setOrderMode('smart');
    soundEngine.play('select');
    syncHud();
  }, [setOrderMode, setSelectedBuildings, showToast, syncHud]);

  const selectAllResearch = useCallback(() => {
    const list = stateRef.current.buildings.filter(
      (b) => b.faction === myFactionRef.current && isResearchBuildingKind(b.kind) && b.complete
    );
    if (list.length === 0) {
      showToast('No research labs built yet');
      return;
    }
    selectedUnitsRef.current.clear();
    inspectedTargetRef.current = null;
    inspectedMemoryRef.current = null;
    setSelectedBuildings(list.map((b) => b.id));
    activeBuildRef.current = null;
    setOrderMode('smart');
    soundEngine.play('select');
    syncHud();
  }, [setOrderMode, setSelectedBuildings, showToast, syncHud]);

  const cycleBuildingCategory = useCallback(
    (category: 'production' | 'research', dir: -1 | 1) => {
      const list = stateRef.current.buildings.filter(
        (b) =>
          b.faction === myFactionRef.current &&
          b.complete &&
          (category === 'production'
            ? isProductionBuildingKind(b.kind)
            : isResearchBuildingKind(b.kind))
      );
      if (list.length === 0) return;
      const ref = category === 'production' ? prodCycleIdxRef : resCycleIdxRef;
      const curIdx = list.findIndex((b) => b.id === selectedBuildingRef.current);
      const baseIdx = curIdx >= 0 ? curIdx : ref.current % list.length;
      const nextIdx = (baseIdx + dir + list.length) % list.length;
      ref.current = nextIdx;
      const chosen = list[nextIdx];
      selectedUnitsRef.current.clear();
      inspectedTargetRef.current = null;
      inspectedMemoryRef.current = null;
      setSelectedBuildings([chosen.id]);
      activeBuildRef.current = null;
      setOrderMode('smart');
      cameraRef.current.x = chosen.x;
      cameraRef.current.y = chosen.y;
      clampCamera(cameraRef.current, viewportRef.current.w, viewportRef.current.h);
      soundEngine.play('select');
      syncHud();
    },
    [setOrderMode, setSelectedBuildings, syncHud]
  );

  const startSkirmish = useCallback(
    (diff?: Difficulty, fromUserGesture = true, mapOverride?: string) => {
      if (fromUserGesture) soundEngine.unlock();
      const chosenDiff = diff ?? difficultyRef.current;
      const chosenMap = mapOverride ?? mapIdRef.current;
      difficultyRef.current = chosenDiff;
      mapIdRef.current = chosenMap;
      setDifficulty(chosenDiff);
      setSelectedMapId(chosenMap);

      stateRef.current = createInitialState(
        'Commander',
        `Dominion ${chosenDiff.toUpperCase()}`,
        undefined,
        chosenMap
      );
      aiMemRef.current = createAiMemory(chosenDiff);
      myFactionRef.current = 0;
      setMyFaction(0);
      modeRef.current = 'skirmish';
      setMode('skirmish');
      pausedRef.current = false;
      setPaused(false);
      endedReportedRef.current = false;
      setEndSnapshot(null);
      setMpOpen(false);

      clearSelectedBuildings();
      activeBuildRef.current = null;
      groupsRef.current = [new Set(), new Set(), new Set()];
      keysPressedRef.current.clear();
      setOrderMode('smart');

      // All 5 starting workers begin mining mineral ore immediately; start with nothing selected
      const p0Cmd = stateRef.current.buildings.find((b) => b.faction === 0 && b.kind === 'command');
      selectedUnitsRef.current = new Set();
      lastIdleWorkerIdRef.current = null;

      if (p0Cmd) {
        const vp = viewportRef.current;
        const p0Ores = stateRef.current.resources.filter(
          (r) => r.kind === 'ore' && Math.hypot(r.x - p0Cmd.x, r.y - p0Cmd.y) < 520
        );
        let biasX = 0;
        let biasY = 0;
        if (p0Ores.length > 0) {
          const avgX = p0Ores.reduce((acc, r) => acc + r.x, 0) / p0Ores.length;
          const avgY = p0Ores.reduce((acc, r) => acc + r.y, 0) / p0Ores.length;
          const dx = avgX - p0Cmd.x;
          const dy = avgY - p0Cmd.y;
          const len = Math.hypot(dx, dy) || 1;
          biasX = (dx / len) * 90;
          biasY = (dy / len) * 90;
        }
        cameraRef.current.zoom = vp.w < 920 || vp.h < 500 ? 0.72 : 1.02;
        cameraRef.current.x = p0Cmd.x + biasX;
        cameraRef.current.y = p0Cmd.y + biasY;
        clampCamera(cameraRef.current, vp.w, vp.h);
      }

      document.body.dataset.state = 'playing';
      (document.activeElement as HTMLElement | null)?.blur?.();
      if (fogRef.current) {
        resetFogGrid(fogRef.current);
        updateFogGrid(fogRef.current, stateRef.current, 0, stateRef.current.time);
        fogMemoryRef.current.clear();
        updateFogMemory(fogMemoryRef.current, fogRef.current, stateRef.current, 0);
      }
      inspectedMemoryRef.current = null;
      rendererRef.current?.resetFog();
      setRadialOpen(false);
      setRadialPinned(false);
      setRadialPage('root');
      setRadialDot({ x: 0, y: 0 });
      syncHud();
    },
    [setOrderMode, syncHud]
  );

  const returnToTitle = useCallback(() => {
    modeRef.current = 'title';
    setMode('title');
    pausedRef.current = false;
    setPaused(false);
    endedReportedRef.current = false;
    setEndSnapshot(null);
    activeBuildRef.current = null;
    selectedUnitsRef.current.clear();
    clearSelectedBuildings();
    fogMemoryRef.current.clear();
    inspectedMemoryRef.current = null;
    stateRef.current = createInitialState('Vanguard', 'Dominion', undefined, mapIdRef.current);
    titleAi0Ref.current = createAiMemory('normal');
    titleAi1Ref.current = createAiMemory('normal');
    cameraRef.current = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, zoom: 0.48 };
    rendererRef.current?.resetFog();
    setRadialOpen(false);
    setRadialPinned(false);
    setRadialPage('root');
    document.body.dataset.state = 'title';
    syncHud();
  }, [syncHud]);

  // Fetch LAN join URLs from local server so hosts can share their Wi-Fi IP easily
  useEffect(() => {
    if (isNativeLanHostAvailable()) {
      getNativeLanHostInfo().then((info) => {
        if (info) {
          setNativeHostRunning(info.running);
          if (info.running) {
            nativeLocalWsUrlRef.current = info.wsUrl;
            setLanUrls(info.lanUrls);
          }
        }
      });
      return;
    }
    fetch('/api/network-info')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { lanUrls?: unknown } | null) => {
        if (data && Array.isArray(data.lanUrls)) {
          setLanUrls(sanitizeLanUrls(data.lanUrls));
        }
      })
      .catch(() => {});
  }, []);

  const resetLobbyState = useCallback(() => {
    stopVoiceRef.current();
    isMatchHostRef.current = false;
    hostAiAgentsRef.current = [];
    hostPendingEventsRef.current = [];
    setRoomCode(null);
    setIsHost(false);
    setLobbySlots([]);
    setChatLog([]);
    setRoomCreatedAt(0);
  }, []);

  // WebSocket setup for live Wi-Fi multiplayer
  const ensureWebSocket = useCallback((hostOverride?: string, directWsUrl?: string) => {
    if (
      hostOverride === undefined &&
      directWsUrl === undefined &&
      wsRef.current &&
      (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    if (wsRef.current && (hostOverride !== undefined || directWsUrl !== undefined)) {
      try {
        wsRef.current.close();
      } catch {
        // ignore close errors
      }
      wsRef.current = null;
    }
    const targetHost = hostOverride !== undefined ? hostOverride : serverHostRef.current;
    const wsUrl =
      directWsUrl ??
      (!targetHost && nativeLocalWsUrlRef.current
        ? nativeLocalWsUrlRef.current
        : buildWsUrl(targetHost, window.location.protocol, window.location.host));
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      setMpError(`Invalid server address: ${wsUrl}`);
      return;
    }
    wsRef.current = ws;

    ws.onopen = () => {
      if (wsRef.current !== ws) return;
      setWsConnected(true);
      setMpError(null);
      ws.send(JSON.stringify({ type: 'list_rooms' }));
    };

    ws.onclose = () => {
      if (wsRef.current === ws) {
        setWsConnected(false);
        wsRef.current = null;
      }
    };

    ws.onerror = () => {
      if (wsRef.current !== ws) return;
      setMpError('Unable to reach Wi-Fi multiplayer server. Check Wi-Fi Host IP or tap Retry.');
    };

    ws.onmessage = (ev) => {
      if (wsRef.current !== ws) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(ev.data) as Record<string, unknown>;
      } catch {
        return;
      }
      if (msg.type === 'welcome') {
        if (typeof msg.clientId === 'string') {
          myClientIdRef.current = msg.clientId;
          setMyClientId(msg.clientId);
        }
        if (Array.isArray(msg.rooms)) setOpenRooms(msg.rooms as RoomSummary[]);
        if (Array.isArray(msg.lanUrls)) {
          setLanUrls(sanitizeLanUrls(msg.lanUrls));
        }
      } else if (msg.type === 'rooms_list') {
        if (Array.isArray(msg.rooms)) setOpenRooms(msg.rooms as RoomSummary[]);
      } else if (msg.type === 'left_room') {
        if (Array.isArray(msg.rooms)) setOpenRooms(msg.rooms as RoomSummary[]);
        resetLobbyState();
      } else if (msg.type === 'lobby_closed') {
        if (Array.isArray(msg.rooms)) setOpenRooms(msg.rooms as RoomSummary[]);
        resetLobbyState();
        setMpError(String(msg.reason ?? 'The host closed the lobby.'));
        if (modeRef.current === 'multiplayer') {
          modeRef.current = 'title';
          setMode('title');
          setMpOpen(true);
          document.body.dataset.state = 'title';
        }
      } else if (msg.type === 'error') {
        setMpError(String(msg.message ?? 'Multiplayer error'));
      } else if (msg.type === 'joined_room') {
        setRoomCode(String(msg.code));
        if (typeof msg.clientId === 'string') {
          myClientIdRef.current = msg.clientId;
          setMyClientId(msg.clientId);
        }
        setIsHost(Boolean(msg.isHost));
        const f = Number(msg.faction) as FactionId;
        myFactionRef.current = f;
        setMyFaction(f);
        setMpError(null);
      } else if (msg.type === 'room_update') {
        if (Array.isArray(msg.slots)) setLobbySlots(msg.slots as LobbySlot[]);
        if (Array.isArray(msg.chatLog)) setChatLog(msg.chatLog as LobbyChatEntry[]);
        if (typeof msg.mapId === 'string') setRoomMapId(msg.mapId);
        if (typeof msg.createdAt === 'number') setRoomCreatedAt(msg.createdAt);
        if (typeof msg.hostClientId === 'string') {
          setIsHost(msg.hostClientId === myClientIdRef.current);
        }
      } else if (msg.type === 'chat' && msg.entry && typeof msg.entry === 'object') {
        const entry = msg.entry as LobbyChatEntry;
        setChatLog((prev) => (prev.some((x) => x.id === entry.id) ? prev : [...prev, entry]));
      } else if (msg.type === 'rtc_offer' || msg.type === 'rtc_answer' || msg.type === 'rtc_ice') {
        voiceSignalRef.current(msg);
      } else if (msg.type === 'host_start_match') {
        // Host client running inside Android embedded relay initializes authoritative simulation state
        const slots = Array.isArray(msg.slots) ? (msg.slots as LobbySlot[]) : [];
        const mapId = typeof msg.mapId === 'string' ? msg.mapId : DEFAULT_MAP_ID;
        const bundle = createRelayMatchBundle(slots, mapId);
        isMatchHostRef.current = true;
        hostAiAgentsRef.current = bundle.aiAgents;
        hostPendingEventsRef.current = [];
        hostBroadcastAccumRef.current = 0;
        stateRef.current = bundle.state;
        ws.send(JSON.stringify({ type: 'host_match_ready', state: bundle.state }));
      } else if (msg.type === 'client_command' && isMatchHostRef.current && modeRef.current === 'multiplayer') {
        const cmdFaction = Number(msg.faction) as FactionId;
        const cmd = msg.cmd as PlayerCommand;
        const evs: ReturnType<typeof stepSimulation> = [];
        applyCommand(stateRef.current, cmdFaction, cmd, evs);
        if (evs.length > 0) {
          hostPendingEventsRef.current.push(...evs);
          rendererRef.current?.ingestEvents(evs);
        }
      } else if (msg.type === 'match_started') {
        stopVoiceRef.current();
        soundEngine.unlock();
        const f = Number(msg.faction) as FactionId;
        myFactionRef.current = f;
        setMyFaction(f);
        if (!isMatchHostRef.current && msg.state) {
          stateRef.current = msg.state as GameState;
        }
        modeRef.current = 'multiplayer';
        setMode('multiplayer');
        pausedRef.current = false;
        setPaused(false);
        endedReportedRef.current = false;
        setEndSnapshot(null);
        setMpOpen(false);
        selectedUnitsRef.current.clear();
        clearSelectedBuildings();
        activeBuildRef.current = null;
        groupsRef.current = [new Set(), new Set(), new Set()];
        setOrderMode('smart');
        if (fogRef.current) {
          resetFogGrid(fogRef.current);
          updateFogGrid(fogRef.current, stateRef.current, f);
          fogMemoryRef.current.clear();
          updateFogMemory(fogMemoryRef.current, fogRef.current, stateRef.current, f);
        }
        inspectedMemoryRef.current = null;
        rendererRef.current?.resetFog();
        setRadialOpen(false);
        setRadialPinned(false);
        setRadialPage('root');
        centerOnBase(f);
        document.body.dataset.state = 'playing';
        syncHud();
      } else if (msg.type === 'state' && modeRef.current === 'multiplayer' && !isMatchHostRef.current) {
        stateRef.current = hydrateStateFromWire(
          stateRef.current,
          msg.state as GameState | WireGameState
        );
        netSnapshotAgeRef.current = 0;
        const events = Array.isArray(msg.events) ? (msg.events as ReturnType<typeof stepSimulation>) : [];
        if (events.length > 0 && rendererRef.current) {
          rendererRef.current.ingestEvents(events);
          for (const e of events) {
            if (e.sound) soundEngine.play(e.sound);
            if (e.type === 'error' && e.text) showToast(e.text);
          }
        }
      } else if (msg.type === 'opponent_left') {
        showToast(`${String(msg.name ?? 'Opponent')} disconnected`);
      }
    };
  }, [centerOnBase, clearSelectedBuildings, resetLobbyState, setOrderMode, showToast, syncHud]);

  const startAndroidLocalHostAndConnect = useCallback(async () => {
    if (!isNativeLanHostAvailable()) return false;
    setNativeHostError(null);
    setMpError(null);
    try {
      const info = await startNativeLanHost(3000);
      if (info?.running) {
        setNativeHostRunning(true);
        nativeLocalWsUrlRef.current = info.wsUrl;
        setLanUrls(info.lanUrls);
        setServerHost('');
        serverHostRef.current = '';
        try {
          window.localStorage.setItem('tw_server_host', '');
        } catch {
          // ignore
        }
        ensureWebSocket('', info.wsUrl);
        return true;
      }
      setNativeHostRunning(false);
      setNativeHostError(info?.error || 'Could not start Wi-Fi server on Android port 3000.');
      return false;
    } catch (err) {
      setNativeHostRunning(false);
      setNativeHostError(err instanceof Error ? err.message : 'Failed to start Android Wi-Fi server.');
      return false;
    }
  }, [ensureWebSocket]);

  const scanLanServers = useCallback(
    async (opts?: { autoConnect?: boolean }): Promise<DiscoveredLanServer | null> => {
      setScanningLan(true);
      let found: DiscoveredLanServer[] = [];
      try {
        if (isNativeDiscoveryAvailable()) {
          found = await discoverNativeLanServers(1500);
        } else {
          const res = await fetch('/api/lan-servers').catch(() => null);
          if (res && res.ok) {
            const data = (await res.json().catch(() => null)) as { servers?: unknown } | null;
            if (data) found = sanitizeLanServers(data.servers);
          }
        }
        setDiscoveredServers(found);
        if (opts?.autoConnect) {
          const candidate = pickAutoConnectServer(found, {
            hasManualHost: manualHostPinnedRef.current,
            inRoom: roomCodeRef.current !== null,
            alreadyConnectedRemote: Boolean(
              serverHostRef.current.trim() && wsRef.current?.readyState === WebSocket.OPEN
            ),
          });
          if (candidate) {
            setServerHost(candidate.address);
            serverHostRef.current = candidate.address;
            setAutoConnectNotice(`Auto-discovered ${candidate.name} (${candidate.address})`);
            setMpError(null);
            setWsConnected(false);
            ensureWebSocket(candidate.address);
            return candidate;
          }
        }
        return null;
      } finally {
        setScanningLan(false);
      }
    },
    [ensureWebSocket]
  );

  const handleToggleNativeHost = useCallback(async () => {
    if (nativeHostRunning) {
      resetLobbyState();
      await stopNativeLanHost();
      nativeLocalWsUrlRef.current = null;
      setNativeHostRunning(false);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsConnected(false);
    } else {
      manualHostPinnedRef.current = false;
      setAutoConnectNotice(null);
      await startAndroidLocalHostAndConnect();
    }
  }, [nativeHostRunning, resetLobbyState, startAndroidLocalHostAndConnect]);

  const handleChangeServerHost = useCallback(
    (nextHost: string) => {
      const normalized = normalizeServerHostInput(nextHost);
      manualHostPinnedRef.current = Boolean(normalized);
      setAutoConnectNotice(null);
      setServerHost(normalized);
      serverHostRef.current = normalized;
      try {
        window.localStorage.setItem('tw_server_host', normalized);
      } catch {
        // ignore storage errors
      }
      setMpError(null);
      setWsConnected(false);
      resetLobbyState();
      if (!normalized && isNativeLanHostAvailable()) {
        void startAndroidLocalHostAndConnect();
      } else {
        ensureWebSocket(normalized);
      }
    },
    [ensureWebSocket, resetLobbyState, startAndroidLocalHostAndConnect]
  );

  const handleOpenMultiplayer = useCallback(() => {
    soundEngine.unlock();
    setMpOpen(true);
    setMpError(null);
    if (isNativeLanHostAvailable() && !serverHostRef.current.trim()) {
      if (isNativeDiscoveryAvailable()) {
        void scanLanServers({ autoConnect: true }).then((picked) => {
          if (!picked && !serverHostRef.current.trim()) {
            void startAndroidLocalHostAndConnect();
          }
        });
      } else {
        void startAndroidLocalHostAndConnect();
      }
    } else {
      ensureWebSocket();
      void scanLanServers({ autoConnect: !manualHostPinnedRef.current });
    }
  }, [ensureWebSocket, scanLanServers, startAndroidLocalHostAndConnect]);

  // Smart issue order at world coordinates
  const issueSmartOrder = useCallback(
    (wx: number, wy: number, forcedMode?: OrderMode) => {
      const state = stateRef.current;
      const faction = myFactionRef.current;
      const selIds = Array.from(selectedUnitsRef.current).filter((id) =>
        state.units.some((u) => u.id === id && u.faction === faction)
      );
      const sbId = selectedBuildingRef.current;
      const modeNow = forcedMode ?? orderModeRef.current;

      // Building placement takes top priority (snapped to grid)
      if (activeBuildRef.current && selIds.length > 0) {
        const kind = activeBuildRef.current;
        const snapped = snapToGrid(wx, wy);
        if (canPlaceBuilding(state, kind, snapped.x, snapped.y)) {
          dispatchCommand({ type: 'build', unitIds: selIds, kind, x: snapped.x, y: snapped.y });
          activeBuildRef.current = null;
          setOrderMode('smart');
        } else {
          soundEngine.play('error');
          const tooClose =
            kind === 'command' && isPointTooCloseToResourceForCC(state, snapped.x, snapped.y);
          const treeBlocked = isPointBlockedByTree(state, kind, snapped.x, snapped.y);
          showToast(
            tooClose
              ? 'Too close to ore/gas deposit'
              : treeBlocked
                ? 'Cannot build under trees'
                : 'Cannot build there'
          );
        }
        return;
      }

      if (modeNow === 'rally') {
        if (sbId !== null) {
          const bIds = Array.from(selectedBuildingsRef.current);
          const hitAlly = state.units.find(
            (u) => u.faction === faction && Math.hypot(u.x - wx, u.y - wy) < UNIT_SPECS[u.kind].radius + 16
          );
          dispatchCommand({
            type: 'setRally',
            buildingId: sbId,
            buildingIds: bIds.length > 0 ? bIds : [sbId],
            x: hitAlly ? hitAlly.x : wx,
            y: hitAlly ? hitAlly.y : wy,
            targetUnitId: hitAlly ? hitAlly.id : null,
          });
          if (hitAlly) showToast(`Rally set to follow ${UNIT_SPECS[hitAlly.kind].label}`);
        }
        setOrderMode('smart');
        return;
      }

      if (modeNow === 'satScan') {
        const satBldg =
          (sbId !== null
            ? state.buildings.find((b) => b.id === sbId && b.faction === faction && b.kind === 'sat' && b.complete)
            : undefined) ??
          state.buildings.find(
            (b) => b.faction === faction && b.kind === 'sat' && b.complete && b.scanCooldown <= 0.1
          );
        if (satBldg) {
          dispatchCommand({ type: 'satScan', buildingId: satBldg.id, x: wx, y: wy });
        }
        setOrderMode('smart');
        return;
      }

      if (selIds.length === 0) {
        if (sbId !== null) {
          const sb = state.buildings.find((b) => b.id === sbId && b.faction === faction);
          if (sb && sb.kind === 'sat' && sb.complete) {
            dispatchCommand({ type: 'satScan', buildingId: sb.id, x: wx, y: wy });
          }
        }
        return;
      }

      if (modeNow === 'attackMove') {
        dispatchCommand({ type: 'attackMove', unitIds: selIds, x: wx, y: wy });
        setOrderMode('smart');
        return;
      }
      if (modeNow === 'move') {
        dispatchCommand({ type: 'move', unitIds: selIds, x: wx, y: wy });
        setOrderMode('smart');
        return;
      }
      if (modeNow === 'patrol') {
        dispatchCommand({ type: 'patrol', unitIds: selIds, x: wx, y: wy });
        setOrderMode('smart');
        return;
      }
      if (modeNow === 'collect') {
        dispatchCommand({ type: 'truckCollect', unitIds: selIds, x: wx, y: wy });
        setOrderMode('smart');
        return;
      }

      const hasWorker = selIds.some((id) => state.units.find((u) => u.id === id)?.kind === 'worker');

      if (modeNow === 'mine' && hasWorker) {
        const res = state.resources.find(
          (r) => r.amount > 0 && Math.hypot(r.x - wx, r.y - wy) < r.radius + 22
        );
        if (res) {
          dispatchCommand({ type: 'gather', unitIds: selIds, resourceId: res.id });
          setOrderMode('smart');
        } else {
          showToast('Tap an ore pile or gas vent');
        }
        return;
      }

      if (modeNow === 'follow') {
        const allyUnit = state.units.find(
          (u) =>
            u.faction === faction &&
            Math.hypot(u.x - wx, u.y - wy) < UNIT_SPECS[u.kind].radius + 16
        );
        if (allyUnit) {
          dispatchCommand({ type: 'follow', unitIds: selIds, targetId: allyUnit.id });
          setOrderMode('smart');
        } else {
          showToast('Tap a friendly unit to follow');
        }
        return;
      }

      if (modeNow === 'attackTarget') {
        const fogNow = fogRef.current;
        const enemyU = state.units.find(
          (u) =>
            u.faction !== faction &&
            (!fogNow || isPointVisible(fogNow, u.x, u.y)) &&
            Math.hypot(u.x - wx, u.y - wy) < UNIT_SPECS[u.kind].radius + 18
        );
        const enemyB = state.buildings.find(
          (b) =>
            b.faction !== faction &&
            (!fogNow || isPointExplored(fogNow, b.x, b.y)) &&
            Math.hypot(b.x - wx, b.y - wy) < BUILDING_SPECS[b.kind].radius + 14
        );
        const target = enemyU ?? enemyB;
        if (target) {
          dispatchCommand({ type: 'attackTarget', unitIds: selIds, targetId: target.id });
          setOrderMode('smart');
        } else {
          showToast('Tap a visible enemy unit or building');
        }
        return;
      }

      if (modeNow === 'repair' && hasWorker) {
        const allyUnit = state.units.find(
          (u) => u.faction === faction && Math.hypot(u.x - wx, u.y - wy) < UNIT_SPECS[u.kind].radius + 14
        );
        const allyBldg = state.buildings.find(
          (b) => b.faction === faction && Math.hypot(b.x - wx, b.y - wy) < BUILDING_SPECS[b.kind].radius + 12
        );
        const target = allyUnit ?? allyBldg;
        if (target) {
          dispatchCommand({ type: 'repair', unitIds: selIds, targetId: target.id });
          setOrderMode('smart');
        }
        return;
      }

      // Check enemy target (respecting Fog of War)
      const fog = fogRef.current;
      const enemyUnit = state.units.find(
        (u) =>
          u.faction !== faction &&
          (!fog || isPointVisible(fog, u.x, u.y)) &&
          Math.hypot(u.x - wx, u.y - wy) < UNIT_SPECS[u.kind].radius + 14
      );
      if (enemyUnit) {
        dispatchCommand({ type: 'attackTarget', unitIds: selIds, targetId: enemyUnit.id });
        return;
      }
      const enemyBldg = state.buildings.find(
        (b) =>
          b.faction !== faction &&
          (!fog || isPointExplored(fog, b.x, b.y)) &&
          Math.hypot(b.x - wx, b.y - wy) < BUILDING_SPECS[b.kind].radius + 10
      );
      if (enemyBldg) {
        dispatchCommand({ type: 'attackTarget', unitIds: selIds, targetId: enemyBldg.id });
        return;
      }

      // Check resource node for workers
      if (hasWorker) {
        const res = state.resources.find(
          (r) => r.amount > 0 && Math.hypot(r.x - wx, r.y - wy) < r.radius + 18
        );
        if (res) {
          dispatchCommand({ type: 'gather', unitIds: selIds, resourceId: res.id });
          return;
        }
        // Friendly unit right-click with workers selected -> repair to 100% then follow with leash
        // (unless loading onto a transport!)
        const allyUnitForWorker = state.units.find(
          (u) =>
            u.faction === faction &&
            !selIds.every((id) => id === u.id) &&
            Math.hypot(u.x - wx, u.y - wy) < UNIT_SPECS[u.kind].radius + 14
        );
        if (allyUnitForWorker) {
          if (allyUnitForWorker.kind === 'transport') {
            const loadableIds = selIds.filter((id) => {
              const u = state.units.find((unit) => unit.id === id);
              return u && u.id !== allyUnitForWorker.id && !UNIT_SPECS[u.kind].isFlying && UNIT_SPECS[u.kind].cargoSize > 0;
            });
            if (loadableIds.length > 0) {
              dispatchCommand({ type: 'loadTransport', unitIds: loadableIds, transportId: allyUnitForWorker.id });
              return;
            }
          }
          dispatchCommand({ type: 'follow', unitIds: selIds, targetId: allyUnitForWorker.id });
          return;
        }
        // Friendly structure right-click with workers selected -> repair/build to 100% then leash & monitor nearby
        const allyBldgForWorker = state.buildings.find(
          (b) =>
            b.faction === faction &&
            Math.hypot(b.x - wx, b.y - wy) < BUILDING_SPECS[b.kind].radius + 10
        );
        if (allyBldgForWorker) {
          dispatchCommand({ type: 'follow', unitIds: selIds, targetId: allyBldgForWorker.id });
          return;
        }
      }

      // Friendly unit right-click / tap -> load onto friendly transport (for ground units), otherwise follow
      const allyTarget = state.units.find(
        (u) =>
          u.faction === faction &&
          !(selIds.length === 1 && selIds[0] === u.id) &&
          Math.hypot(u.x - wx, u.y - wy) < UNIT_SPECS[u.kind].radius + 14
      );
      if (allyTarget) {
        if (allyTarget.kind === 'transport') {
          const loadableIds = selIds.filter((id) => {
            const u = state.units.find((unit) => unit.id === id);
            return u && u.id !== allyTarget.id && !UNIT_SPECS[u.kind].isFlying && UNIT_SPECS[u.kind].cargoSize > 0;
          });
          if (loadableIds.length > 0) {
            dispatchCommand({ type: 'loadTransport', unitIds: loadableIds, transportId: allyTarget.id });
            return;
          }
        }
        dispatchCommand({ type: 'follow', unitIds: selIds, targetId: allyTarget.id });
        return;
      }

      // Default command: combat units (including mixed squads) ALWAYS default to attackMove!
      // Worker-only and truck-only selections default to move.
      const hasCombat = selIds.some((id) => {
        const u = state.units.find((unit) => unit.id === id);
        return u && u.kind !== 'worker' && u.kind !== 'truck' && UNIT_SPECS[u.kind].damage > 0;
      });
      if (hasCombat) {
        dispatchCommand({ type: 'attackMove', unitIds: selIds, x: wx, y: wy });
      } else {
        dispatchCommand({ type: 'move', unitIds: selIds, x: wx, y: wy });
      }
    },
    [dispatchCommand, setOrderMode, showToast]
  );

  // Canvas pointer handlers (supports mouse + Android multi-touch tap, double-tap same type, drag-box, right-click order!)
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (modeRef.current === 'title' || pausedRef.current) return;
    soundEngine.unlock();
    const { sx, sy, wx, wy } = screenToWorld(e.clientX, e.clientY);
    pointerWorldRef.current = { x: wx, y: wy };

    // Middle mouse button (desktop) pans camera ONLY while held & dragged
    if (e.button === 1) {
      e.preventDefault();
      if (dragPointerRef.current.id !== null) return;
      holdRef.current = null;
      selectionBoxRef.current.active = false;
      dragPointerRef.current = {
        id: e.pointerId,
        startX: sx,
        startY: sy,
        lastX: sx,
        lastY: sy,
        moved: false,
        button: 1,
        isPanning: true,
        isTouch: false,
        edgeScrolled: false,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // Right-click (desktop) issues smart command; quick double-right-click issues direct Move to disengage!
    if (e.button === 2) {
      e.preventDefault();
      if (activeBuildRef.current) {
        activeBuildRef.current = null;
        syncHud();
        return;
      }
      const now = performance.now();
      const isRightDouble =
        now - lastRightTapRef.current.time < 340 &&
        Math.hypot(sx - lastRightTapRef.current.x, sy - lastRightTapRef.current.y) < 34;
      const stateNow = stateRef.current;
      const factionNow = myFactionRef.current;
      const selHasCombat = Array.from(selectedUnitsRef.current).some((id) => {
        const u = stateNow.units.find((unit) => unit.id === id && unit.faction === factionNow);
        return !!u && u.kind !== 'worker' && u.kind !== 'truck';
      });
      if (isRightDouble && selHasCombat && orderModeRef.current === 'smart') {
        issueSmartOrder(wx, wy, 'move');
        showToast('Direct Move');
        lastRightTapRef.current = { time: 0, x: sx, y: sy };
      } else if (
        selectedUnitsRef.current.size === 0 &&
        selectedBuildingRef.current !== null &&
        orderModeRef.current === 'smart'
      ) {
        // Right-click sets rally immediately when a trainable building is selected!
        issueSmartOrder(wx, wy, 'rally');
        lastRightTapRef.current = { time: now, x: sx, y: sy };
      } else {
        issueSmartOrder(wx, wy);
        lastRightTapRef.current = { time: now, x: sx, y: sy };
      }
      return;
    }

    // Track active touch/pointer contacts for two-finger slide-pan & anchored pinch-zoom
    activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activeTouchesRef.current.size === 2) {
      const pts = Array.from(activeTouchesRef.current.values());
      const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      pinchRef.current = {
        startDist: dist,
        dist,
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
        pinching: false,
      };
      // Cancel any pending 1.1s hold-menu, edge-scroll, or drag selection when a second finger lands
      holdRef.current = null;
      touchEdgeScrollRef.current = { pointerId: null, dx: 0, dy: 0 };
      dragPointerRef.current.id = null;
      dragPointerRef.current.isPanning = false;
      dragPointerRef.current.edgeScrolled = false;
      selectionBoxRef.current.active = false;
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    const stateNowDown = stateRef.current;
    const factionDown = myFactionRef.current;
    const hitUnitDown = stateNowDown.units.find(
      (u) => Math.hypot(u.x - wx, u.y - wy) < UNIT_SPECS[u.kind].radius + 14
    );
    const hitBldgDown = stateNowDown.buildings.find(
      (b) => Math.hypot(b.x - wx, b.y - wy) < BUILDING_SPECS[b.kind].radius + 8
    );

    if (dragPointerRef.current.id !== null) return;
    dragPointerRef.current = {
      id: e.pointerId,
      startX: sx,
      startY: sy,
      lastX: sx,
      lastY: sy,
      moved: false,
      button: e.button,
      isPanning: false,
      isTouch: e.pointerType === 'touch',
      edgeScrolled: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);

    // If building placement active, start drag-and-drop snapped wireframe preview!
    if (activeBuildRef.current) {
      const snapped = snapToGrid(wx, wy);
      pointerWorldRef.current = { x: snapped.x, y: snapped.y };
      buildDraggingRef.current = true;
      return;
    }

    // Track 1.1s press-and-hold on a friendly unit or building to open its radial menu on release
    if (orderModeRef.current === 'smart') {
      if (hitUnitDown && hitUnitDown.faction === factionDown) {
        holdRef.current = {
          pointerId: e.pointerId,
          entityType: 'unit',
          entityId: hitUnitDown.id,
          x: hitUnitDown.x,
          y: hitUnitDown.y,
          radius: UNIT_SPECS[hitUnitDown.kind].radius,
          startTime: performance.now(),
          cancelled: false,
        };
      } else if (hitBldgDown && hitBldgDown.faction === factionDown) {
        holdRef.current = {
          pointerId: e.pointerId,
          entityType: 'building',
          entityId: hitBldgDown.id,
          x: hitBldgDown.x,
          y: hitBldgDown.y,
          radius: BUILDING_SPECS[hitBldgDown.kind].radius,
          startTime: performance.now(),
          cancelled: false,
        };
      } else {
        holdRef.current = null;
      }
    } else {
      holdRef.current = null;
    }

    selectionBoxRef.current = {
      active: false,
      startX: sx,
      startY: sy,
      curX: sx,
      curY: sy,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (activeTouchesRef.current.size >= 2 && pinchRef.current) {
      const pts = Array.from(activeTouchesRef.current.values());
      const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const prev = pinchRef.current;
      const cam = cameraRef.current;
      const vpW = viewportRef.current.w;
      const vpH = viewportRef.current.h;
      // Anchor the world point that was under the previous midpoint so sliding pans cleanly without drift
      const rect = e.currentTarget.getBoundingClientRect();
      const prevSx = prev.midX - rect.left;
      const prevSy = prev.midY - rect.top;
      const nextSx = midX - rect.left;
      const nextSy = midY - rect.top;
      const worldX = cam.x + (prevSx - vpW / 2) / cam.zoom;
      const worldY = cam.y + (prevSy - vpH / 2) / cam.zoom;

      // Deadzone prevents wobble-zoom while simply sliding two fingers side-by-side to pan
      let pinching = prev.pinching;
      if (!pinching && Math.abs(dist - prev.startDist) >= 18) {
        pinching = true;
      }
      if (pinching) {
        const ratio = dist / prev.dist;
        cam.zoom = clamp(cam.zoom * ratio, 0.36, 2.6);
      }
      cam.x = worldX - (nextSx - vpW / 2) / cam.zoom;
      cam.y = worldY - (nextSy - vpH / 2) / cam.zoom;
      clampCamera(cam, vpW, vpH);
      pinchRef.current = { startDist: prev.startDist, dist, midX, midY, pinching };
      return;
    }

    const { sx, sy, wx, wy } = screenToWorld(e.clientX, e.clientY);
    if (activeBuildRef.current) {
      const snapped = snapToGrid(wx, wy);
      pointerWorldRef.current = { x: snapped.x, y: snapped.y };
      return;
    }
    pointerWorldRef.current = { x: wx, y: wy };

    if (dragPointerRef.current.id !== e.pointerId) return;
    const dx = sx - dragPointerRef.current.startX;
    const dy = sy - dragPointerRef.current.startY;
    if (dragPointerRef.current.isPanning) {
      // Middle mouse button held: pan camera continuously with pointer delta
      if (dragPointerRef.current.moved || Math.hypot(dx, dy) > 1) {
        dragPointerRef.current.moved = true;
        if (holdRef.current) holdRef.current.cancelled = true;
        const stepX = sx - dragPointerRef.current.lastX;
        const stepY = sy - dragPointerRef.current.lastY;
        const cam = cameraRef.current;
        cam.x -= stepX / cam.zoom;
        cam.y -= stepY / cam.zoom;
        clampCamera(cam, viewportRef.current.w, viewportRef.current.h);
      }
      dragPointerRef.current.lastX = sx;
      dragPointerRef.current.lastY = sy;
      return;
    }

    if (dragPointerRef.current.isTouch) {
      // Touch: ONLY scroll camera when finger slides into the screen-edge margin
      const edgeVec = computeEdgeScrollVector(sx, sy, viewportRef.current.w, viewportRef.current.h);
      if (edgeVec.dx !== 0 || edgeVec.dy !== 0) {
        touchEdgeScrollRef.current = { pointerId: e.pointerId, dx: edgeVec.dx, dy: edgeVec.dy };
        dragPointerRef.current.edgeScrolled = true;
        dragPointerRef.current.moved = true;
        if (holdRef.current) holdRef.current.cancelled = true;
        selectionBoxRef.current.active = false;
        return;
      }
      if (touchEdgeScrollRef.current.pointerId === e.pointerId) {
        touchEdgeScrollRef.current = { pointerId: null, dx: 0, dy: 0 };
      }
      if (dragPointerRef.current.edgeScrolled) {
        selectionBoxRef.current.active = false;
        return;
      }
    }

    if (Math.hypot(dx, dy) > 10) {
      dragPointerRef.current.moved = true;
      if (holdRef.current) holdRef.current.cancelled = true;
      selectionBoxRef.current.active = true;
      selectionBoxRef.current.curX = sx;
      selectionBoxRef.current.curY = sy;
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasPinching = pinchRef.current !== null;
    activeTouchesRef.current.delete(e.pointerId);
    if (activeTouchesRef.current.size < 2) {
      pinchRef.current = null;
      if (wasPinching) {
        holdRef.current = null;
        dragPointerRef.current.id = null;
        selectionBoxRef.current.active = false;
      }
    }
    if (buildDraggingRef.current && dragPointerRef.current.id === e.pointerId) {
      buildDraggingRef.current = false;
      dragPointerRef.current.id = null;
      const { wx, wy } = screenToWorld(e.clientX, e.clientY);
      const snapped = snapToGrid(wx, wy);
      pointerWorldRef.current = { x: snapped.x, y: snapped.y };
      issueSmartOrder(snapped.x, snapped.y);
      return;
    }
    if (touchEdgeScrollRef.current.pointerId === e.pointerId) {
      touchEdgeScrollRef.current = { pointerId: null, dx: 0, dy: 0 };
    }
    if (dragPointerRef.current.id !== e.pointerId) return;
    const { sx, sy, wx, wy } = screenToWorld(e.clientX, e.clientY);
    const wasDrag = dragPointerRef.current.moved;
    const wasPan = dragPointerRef.current.isPanning;
    const wasEdgeScrolled = dragPointerRef.current.edgeScrolled;
    dragPointerRef.current.id = null;
    dragPointerRef.current.isPanning = false;
    dragPointerRef.current.isTouch = false;
    dragPointerRef.current.edgeScrolled = false;
    selectionBoxRef.current.active = false;

    const holdInfo = holdRef.current && holdRef.current.pointerId === e.pointerId ? holdRef.current : null;
    holdRef.current = null;
    const wasLongHold =
      Boolean(holdInfo) &&
      !holdInfo!.cancelled &&
      performance.now() - holdInfo!.startTime >= HOLD_MENU_MS;

    const state = stateRef.current;
    const faction = myFactionRef.current;

    if (wasPan || wasEdgeScrolled) {
      // Middle-mouse drag pan or touch edge-scroll complete; do not box-select or issue tap/order
      return;
    }

    if (wasDrag) {
      // Complete drag-draw rectangle selection (left-drag or touch interior drag)!
      const p1 = screenToWorld(
        Math.min(dragPointerRef.current.startX, sx) + (canvasRef.current?.getBoundingClientRect().left ?? 0),
        Math.min(dragPointerRef.current.startY, sy) + (canvasRef.current?.getBoundingClientRect().top ?? 0)
      );
      const p2 = screenToWorld(
        Math.max(dragPointerRef.current.startX, sx) + (canvasRef.current?.getBoundingClientRect().left ?? 0),
        Math.max(dragPointerRef.current.startY, sy) + (canvasRef.current?.getBoundingClientRect().top ?? 0)
      );
      const minX = Math.min(p1.wx, p2.wx);
      const maxX = Math.max(p1.wx, p2.wx);
      const minY = Math.min(p1.wy, p2.wy);
      const maxY = Math.max(p1.wy, p2.wy);
      const picked = state.units.filter(
        (u) => u.faction === faction && u.x >= minX && u.x <= maxX && u.y >= minY && u.y <= maxY
      );
      if (picked.length > 0) {
        selectedUnitsRef.current = new Set(picked.map((u) => u.id));
        clearSelectedBuildings();
        inspectedMemoryRef.current = null;
        inspectedTargetRef.current = null;
        if (radialPageRef.current === 'building') {
          setRadialOpen(false);
          setRadialPinned(false);
          setRadialPage('root');
        }
        soundEngine.play('select');
        if (orderModeRef.current === 'boxSelect') setOrderMode('smart');
      } else {
        // Box caught no friendly units: allow selecting 1 visible enemy unit, enemy building, or neutral resource
        const fog = fogRef.current;
        const enemyUnit = state.units.find(
          (u) =>
            u.faction !== faction &&
            (!fog || isPointVisible(fog, u.x, u.y)) &&
            u.x >= minX &&
            u.x <= maxX &&
            u.y >= minY &&
            u.y <= maxY
        );
        const enemyBldg = !enemyUnit
          ? state.buildings.find(
              (b) =>
                b.faction !== faction &&
                (!fog || isPointVisible(fog, b.x, b.y)) &&
                b.x >= minX &&
                b.x <= maxX &&
                b.y >= minY &&
                b.y <= maxY
            )
          : undefined;
        const neutralRes =
          !enemyUnit && !enemyBldg
            ? state.resources.find(
                (r) =>
                  (!fog || isPointVisible(fog, r.x, r.y)) &&
                  r.x >= minX &&
                  r.x <= maxX &&
                  r.y >= minY &&
                  r.y <= maxY
              )
            : undefined;
        if (enemyUnit) {
          selectedUnitsRef.current.clear();
          clearSelectedBuildings();
          inspectedMemoryRef.current = null;
          inspectedTargetRef.current = { entityType: 'unit', id: enemyUnit.id };
          soundEngine.play('select');
        } else if (enemyBldg) {
          selectedUnitsRef.current.clear();
          clearSelectedBuildings();
          inspectedMemoryRef.current = null;
          inspectedTargetRef.current = { entityType: 'building', id: enemyBldg.id };
          soundEngine.play('select');
        } else if (neutralRes) {
          selectedUnitsRef.current.clear();
          clearSelectedBuildings();
          inspectedMemoryRef.current = null;
          inspectedTargetRef.current = { entityType: 'resource', id: neutralRes.id };
          soundEngine.play('select');
        }
      }
      syncHud();
      return;
    }

    // 1.1s+ Hold & Release on a unit or building -> open its radial command menu!
    if (wasLongHold && holdInfo) {
      if (holdInfo.entityType === 'unit') {
        const heldUnit = state.units.find((u) => u.id === holdInfo.entityId && u.faction === faction);
        if (heldUnit) {
          // Keep current multi-unit squad if held unit is already in it; otherwise select that single unit
          if (!selectedUnitsRef.current.has(heldUnit.id)) {
            selectedUnitsRef.current = new Set([heldUnit.id]);
          }
          clearSelectedBuildings();
          inspectedMemoryRef.current = null;
          setRadialPage('root');
          setRadialPinned(true);
          setRadialDot({ x: 0, y: 0 });
          setRadialOpen(true);
          soundEngine.play('select');
          syncHud();
          return;
        }
      } else {
        const heldBldg = state.buildings.find((b) => b.id === holdInfo.entityId && b.faction === faction);
        if (heldBldg) {
          if (!selectedBuildingsRef.current.has(heldBldg.id)) {
            setSelectedBuildings([heldBldg.id]);
          } else {
            selectedBuildingRef.current = heldBldg.id;
          }
          selectedUnitsRef.current.clear();
          inspectedMemoryRef.current = null;
          const hasMenu =
            heldBldg.complete &&
            (BUILDING_SPECS[heldBldg.kind].trainable.length > 0 ||
              heldBldg.kind === 'research' ||
              heldBldg.kind === 'sat');
          if (hasMenu) {
            setRadialPage('building');
            setRadialPinned(true);
            setRadialDot({ x: 0, y: 0 });
            setRadialOpen(true);
          } else {
            setRadialOpen(false);
            setRadialPinned(false);
          }
          soundEngine.play('select');
          syncHud();
          return;
        }
      }
    }

    // Single or Double Tap (< 1.1s)
    const now = performance.now();
    const isDouble =
      now - lastTapRef.current.time < 340 &&
      Math.hypot(sx - lastTapRef.current.x, sy - lastTapRef.current.y) < 34;

    // Dismiss any open Build submenu when tapping outside the build command panel
    if (!activeBuildRef.current) {
      setCmdMenuResetNonce((n) => n + 1);
    }

    if (orderModeRef.current !== 'smart' && orderModeRef.current !== 'boxSelect') {
      issueSmartOrder(wx, wy, orderModeRef.current);
      lastTapRef.current = { time: now, x: sx, y: sy, unitId: null };
      return;
    }

    const hasWorkersSel = Array.from(selectedUnitsRef.current).some(
      (id) => state.units.find((u) => u.id === id)?.kind === 'worker'
    );

    const clickedUnit = state.units.find(
      (u) => u.faction === faction && Math.hypot(u.x - wx, u.y - wy) < UNIT_SPECS[u.kind].radius + 14
    );

    if (clickedUnit) {
      // Setting rally point onto a friendly unit requires DOUBLE-TAP (or right-click / Rally button)!
      if (isDouble && selectedUnitsRef.current.size === 0 && selectedBuildingRef.current !== null) {
        const sb = state.buildings.find((b) => b.id === selectedBuildingRef.current && b.faction === faction);
        if (sb && BUILDING_SPECS[sb.kind].trainable.length > 0) {
          const bIds = Array.from(selectedBuildingsRef.current);
          dispatchCommand({
            type: 'setRally',
            buildingId: sb.id,
            buildingIds: bIds.length > 0 ? bIds : [sb.id],
            x: clickedUnit.x,
            y: clickedUnit.y,
            targetUnitId: clickedUnit.id,
          });
          showToast(`Rally set to follow ${UNIT_SPECS[clickedUnit.kind].label}`);
          lastTapRef.current = { time: 0, x: sx, y: sy, unitId: null };
          return;
        }
      }

      // If units are selected and player taps a damaged friendly unit with workers, repair-then-follow!
      // (Follow command automatically handles workers repairing damaged targets first and following after.)
      if (
        !isDouble &&
        selectedUnitsRef.current.size > 0 &&
        !selectedUnitsRef.current.has(clickedUnit.id) &&
        hasWorkersSel &&
        clickedUnit.hp < clickedUnit.maxHp
      ) {
        dispatchCommand({
          type: 'follow',
          unitIds: Array.from(selectedUnitsRef.current),
          targetId: clickedUnit.id,
        });
        showToast(`Repairing & following ${UNIT_SPECS[clickedUnit.kind].label}`);
        lastTapRef.current = { time: now, x: sx, y: sy, unitId: null };
        return;
      }

      if (isDouble) {
        // Double-tap selects ALL friendly units of the same unit type currently in viewed area!
        // For Siege Walkers, match only sieged or only unsieged units for fast mass deploy/undeploy.
        const cam = cameraRef.current;
        const vp = viewportRef.current;
        const halfW = vp.w / (2 * cam.zoom);
        const halfH = vp.h / (2 * cam.zoom);
        const matchSieged =
          clickedUnit.kind === 'siege'
            ? clickedUnit.siegeMode === 'siege' || clickedUnit.siegeMode === 'transformingToSiege'
            : undefined;
        const ids = selectSameTypeInView(
          state.units,
          faction,
          clickedUnit.kind,
          cam.x - halfW,
          cam.y - halfH,
          cam.x + halfW,
          cam.y + halfH,
          matchSieged
        );
        selectedUnitsRef.current = new Set(ids);
        clearSelectedBuildings();
        inspectedMemoryRef.current = null;
        const prefix =
          clickedUnit.kind === 'siege' ? (matchSieged ? 'Sieged ' : 'Mobile ') : '';
        showToast(
          `Selected ${ids.length} ${prefix}${UNIT_SPECS[clickedUnit.kind].label}${ids.length === 1 ? '' : 's'}`
        );
      } else {
        selectedUnitsRef.current = new Set([clickedUnit.id]);
        clearSelectedBuildings();
        inspectedMemoryRef.current = null;
      }
      if (radialPageRef.current === 'building') {
        setRadialOpen(false);
        setRadialPinned(false);
        setRadialPage('root');
      }
      soundEngine.play('select');
      lastTapRef.current = { time: now, x: sx, y: sy, unitId: clickedUnit.id };
      syncHud();
      return;
    }

    const clickedBldg = state.buildings.find(
      (b) => b.faction === faction && Math.hypot(b.x - wx, b.y - wy) < BUILDING_SPECS[b.kind].radius + 8
    );

    // If workers selected and clicking a damaged or incomplete friendly building, repair/build it!
    if (clickedBldg && hasWorkersSel && (!clickedBldg.complete || clickedBldg.hp < clickedBldg.maxHp)) {
      dispatchCommand({
        type: 'repair',
        unitIds: Array.from(selectedUnitsRef.current),
        targetId: clickedBldg.id,
      });
      lastTapRef.current = { time: now, x: sx, y: sy, unitId: null };
      return;
    }

    // Short tap or double-tap on a friendly building selects it (or all of same type in view on double-tap!)
    if (clickedBldg) {
      if (isDouble && clickedBldg.complete) {
        const cam = cameraRef.current;
        const vp = viewportRef.current;
        const halfW = vp.w / (2 * cam.zoom);
        const halfH = vp.h / (2 * cam.zoom);
        const ids = selectSameBuildingsInView(
          state.buildings,
          faction,
          clickedBldg.kind,
          cam.x - halfW,
          cam.y - halfH,
          cam.x + halfW,
          cam.y + halfH
        );
        setSelectedBuildings(ids.length > 0 ? ids : [clickedBldg.id]);
        showToast(
          `Selected ${Math.max(1, ids.length)} ${BUILDING_SPECS[clickedBldg.kind].label}${ids.length === 1 ? '' : 's'}`
        );
      } else {
        setSelectedBuildings([clickedBldg.id]);
      }
      selectedUnitsRef.current.clear();
      inspectedMemoryRef.current = null;
      setRadialOpen(false);
      setRadialPinned(false);
      setRadialPage('root');
      soundEngine.play('select');
      lastTapRef.current = { time: now, x: sx, y: sy, unitId: null };
      syncHud();
      return;
    }

    // Single selection of visible enemy unit, enemy building, or neutral resource when no friendly units are selected
    const fog = fogRef.current;
    if (selectedUnitsRef.current.size === 0) {
      const enemyUnitHit = state.units.find(
        (u) =>
          u.faction !== faction &&
          (!fog || isPointVisible(fog, u.x, u.y)) &&
          Math.hypot(u.x - wx, u.y - wy) < UNIT_SPECS[u.kind].radius + 14
      );
      if (enemyUnitHit) {
        inspectedTargetRef.current = { entityType: 'unit', id: enemyUnitHit.id };
        inspectedMemoryRef.current = null;
        clearSelectedBuildings();
        setRadialOpen(false);
        setRadialPinned(false);
        soundEngine.play('select');
        lastTapRef.current = { time: now, x: sx, y: sy, unitId: null };
        syncHud();
        return;
      }

      const enemyBldgHit = state.buildings.find(
        (b) =>
          b.faction !== faction &&
          (!fog || isPointVisible(fog, b.x, b.y)) &&
          Math.hypot(b.x - wx, b.y - wy) < BUILDING_SPECS[b.kind].radius + 12
      );
      if (enemyBldgHit) {
        inspectedTargetRef.current = { entityType: 'building', id: enemyBldgHit.id };
        inspectedMemoryRef.current = null;
        clearSelectedBuildings();
        setRadialOpen(false);
        setRadialPinned(false);
        soundEngine.play('select');
        lastTapRef.current = { time: now, x: sx, y: sy, unitId: null };
        syncHud();
        return;
      }

      const resHit = state.resources.find(
        (r) => (!fog || isPointVisible(fog, r.x, r.y)) && Math.hypot(r.x - wx, r.y - wy) <= r.radius + 12
      );
      if (resHit) {
        inspectedTargetRef.current = { entityType: 'resource', id: resHit.id };
        inspectedMemoryRef.current = null;
        clearSelectedBuildings();
        setRadialOpen(false);
        setRadialPinned(false);
        soundEngine.play('select');
        syncHud();
        return;
      }

      // Check fogged (explored-but-not-visible) resource node or enemy building last-seen snapshot
      if (fog) {
        let memHit: FogMemoryEntry | null = null;
        for (const entry of fogMemoryRef.current.values()) {
          if (isPointVisible(fog, entry.x, entry.y)) continue;
          if (Math.hypot(entry.x - wx, entry.y - wy) <= entry.radius + 14) {
            memHit = entry;
            break;
          }
        }
        if (memHit) {
          inspectedMemoryRef.current = memHit;
          inspectedTargetRef.current = null;
          clearSelectedBuildings();
          selectedUnitsRef.current.clear();
          setRadialOpen(false);
          setRadialPinned(false);
          soundEngine.play('select');
          lastTapRef.current = { time: now, x: sx, y: sy, unitId: null };
          syncHud();
          return;
        }
      }
    }

    // Single tap / click on empty ground, enemy, or resource immediately executes default smart command!
    if (selectedUnitsRef.current.size > 0) {
      issueSmartOrder(wx, wy);
      lastTapRef.current = { time: now, x: sx, y: sy, unitId: null };
      return;
    }

    // With a building selected: complete SAT scans on tap; trainable building rally requires double-tap or right-click.
    if (selectedBuildingRef.current !== null) {
      const sb = state.buildings.find((b) => b.id === selectedBuildingRef.current && b.faction === faction);
      if (sb && sb.kind === 'sat' && sb.complete) {
        issueSmartOrder(wx, wy, 'satScan');
        lastTapRef.current = { time: 0, x: sx, y: sy, unitId: null };
        return;
      }
      if (isDouble && lastTapRef.current.unitId === null && sb && BUILDING_SPECS[sb.kind].trainable.length > 0) {
        issueSmartOrder(wx, wy, 'rally');
        lastTapRef.current = { time: 0, x: sx, y: sy, unitId: null };
        return;
      }
    }
    lastTapRef.current = { time: now, x: sx, y: sy, unitId: null };
  };

  // Main 60Hz Canvas loop + fixed-dt simulation + camera controls
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!rendererRef.current) rendererRef.current = new RtsRenderer();
    const renderer = rendererRef.current;

    const resize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      viewportRef.current = { w, h };
      if (modeRef.current !== 'title') {
        clampCamera(cameraRef.current, w, h);
      }
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(document.body);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const code = e.code;
      if (modeRef.current === 'title' && !mpOpenRef.current) {
        if (code === 'Enter' || code === 'Space') {
          e.preventDefault();
          startSkirmish();
        }
        return;
      }
      if (code === 'Escape' || code === 'KeyP') {
        if (radialOpenRef.current) {
          setRadialOpen(false);
          setRadialPinned(false);
          setRadialPage('root');
          return;
        }
        if (activeBuildRef.current) {
          activeBuildRef.current = null;
          syncHud();
          return;
        }
        if (mpOpenRef.current) {
          setMpOpen(false);
          return;
        }
        pausedRef.current = !pausedRef.current;
        setPaused(pausedRef.current);
        document.body.dataset.state = pausedRef.current ? 'paused' : 'playing';
        return;
      }
      if (code === 'KeyN') {
        setMuted(soundEngine.toggleMute());
        return;
      }
      if (code === 'Tab' && !pausedRef.current) {
        e.preventDefault();
        selectIdleWorker();
        return;
      }
      if (code === 'Space') {
        e.preventDefault();
        centerOnBase();
        return;
      }
      if (code === 'F2') {
        e.preventDefault();
        selectAllCombat();
        return;
      }
      if (code === 'KeyB' && !pausedRef.current && selectedUnitsRef.current.size > 0) {
        const hasW = Array.from(selectedUnitsRef.current).some(
          (id) => stateRef.current.units.find((u) => u.id === id)?.kind === 'worker'
        );
        if (hasW) {
          setBuildGridToggleNonce((n) => n + 1);
          return;
        }
      }
      if (code === 'KeyM' && !pausedRef.current && selectedUnitsRef.current.size > 0) {
        setOrderMode(orderModeRef.current === 'move' ? 'smart' : 'move');
        return;
      }
      if (code === 'KeyF' && !pausedRef.current) {
        setOrderMode(orderModeRef.current === 'attackMove' ? 'smart' : 'attackMove');
        return;
      }
      if (code === 'KeyG' && !pausedRef.current) {
        setOrderMode(orderModeRef.current === 'patrol' ? 'smart' : 'patrol');
        return;
      }
      if (code === 'KeyH' && !pausedRef.current && selectedUnitsRef.current.size > 0) {
        dispatchCommand({ type: 'hold', unitIds: Array.from(selectedUnitsRef.current) });
        showToast('Holding Position');
        return;
      }
      if (code === 'KeyJ' && !pausedRef.current && selectedUnitsRef.current.size > 0) {
        setOrderMode(orderModeRef.current === 'follow' ? 'smart' : 'follow');
        return;
      }
      if (code === 'KeyC' && !pausedRef.current && selectedUnitsRef.current.size > 0) {
        setOrderMode(orderModeRef.current === 'mine' ? 'smart' : 'mine');
        return;
      }
      if (code === 'KeyR' && !pausedRef.current) {
        if (selectedUnitsRef.current.size === 0 && selectedBuildingRef.current !== null) {
          setOrderMode(orderModeRef.current === 'rally' ? 'smart' : 'rally');
        } else {
          setOrderMode(orderModeRef.current === 'repair' ? 'smart' : 'repair');
        }
        return;
      }
      if (code === 'KeyT' && !pausedRef.current && selectedUnitsRef.current.size > 0) {
        const ids = Array.from(selectedUnitsRef.current);
        const selUnits = stateRef.current.units.filter(
          (u) => u.faction === myFactionRef.current && ids.includes(u.id)
        );
        const hasTruck = selUnits.some((u) => u.kind === 'truck');
        if (hasTruck) {
          const anyDeployed = selUnits.some((u) => u.kind === 'truck' && u.truckMode === 'collection');
          dispatchCommand(anyDeployed ? { type: 'truckTransit', unitIds: ids } : { type: 'truckCollect', unitIds: ids, x: 0, y: 0 });
          showToast(anyDeployed ? 'Transport Mode' : 'Deployed Collection Mode');
        } else {
          dispatchCommand({ type: 'special', unitIds: ids });
        }
        return;
      }
      if (code === 'KeyX' && selectedUnitsRef.current.size > 0) {
        dispatchCommand({ type: 'stop', unitIds: Array.from(selectedUnitsRef.current) });
        return;
      }
      if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3') {
        const idx = Number(code.slice(-1)) - 1;
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
          e.preventDefault();
          groupsRef.current[idx] = new Set(selectedUnitsRef.current);
          showToast(`Assigned Group ${idx + 1}`);
        } else if (groupsRef.current[idx].size > 0) {
          const alive = new Set(
            stateRef.current.units
              .filter((u) => u.faction === myFactionRef.current && groupsRef.current[idx].has(u.id))
              .map((u) => u.id)
          );
          if (alive.size > 0) {
            selectedUnitsRef.current = alive;
            clearSelectedBuildings();
          }
        }
        syncHud();
        return;
      }
      // Production hotkeys Q/W/E (balanced across all selected buildings of same type!)
      if (selectedBuildingRef.current !== null) {
        const sb = stateRef.current.buildings.find((b) => b.id === selectedBuildingRef.current);
        if (sb && sb.complete) {
          const idx = code === 'KeyQ' ? 0 : code === 'KeyW' ? 1 : code === 'KeyE' ? 2 : -1;
          const kind = BUILDING_SPECS[sb.kind].trainable[idx];
          if (kind) {
            const bIds = Array.from(selectedBuildingsRef.current);
            dispatchCommand({
              type: 'train',
              buildingId: sb.id,
              buildingIds: bIds.length > 0 ? bIds : [sb.id],
              kind,
            });
            return;
          }
        }
      }
      keysPressedRef.current.add(code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysPressedRef.current.delete(e.code);
    };
    const onBlur = () => {
      keysPressedRef.current.clear();
      activeTouchesRef.current.clear();
      pinchRef.current = null;
      touchEdgeScrollRef.current = { pointerId: null, dx: 0, dy: 0 };
      mouseEdgeRef.current = { dx: 0, dy: 0 };
      dragPointerRef.current.id = null;
      dragPointerRef.current.isPanning = false;
      dragPointerRef.current.isTouch = false;
      dragPointerRef.current.edgeScrolled = false;
      leftPadVecRef.current = { dx: 0, dy: 0, active: false };
      rightPadVecRef.current = { dx: 0, dy: 0, active: false };
      setRadialOpen(false);
      setRadialPinned(false);
    };
    const onMouseEdgeMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || selectionBoxRef.current.active || modeRef.current === 'title') {
        mouseEdgeRef.current = { dx: 0, dy: 0 };
        return;
      }
      const w = viewportRef.current.w;
      const h = viewportRef.current.h;
      const margin = 28;
      let dx = 0;
      let dy = 0;
      if (e.clientX >= 0 && e.clientX <= margin) dx = -Math.min(1, (margin - e.clientX) / margin);
      else if (e.clientX >= w - margin && e.clientX <= w) dx = Math.min(1, (e.clientX - (w - margin)) / margin);
      if (e.clientY >= 0 && e.clientY <= margin) dy = -Math.min(1, (margin - e.clientY) / margin);
      else if (e.clientY >= h - margin && e.clientY <= h) dy = Math.min(1, (e.clientY - (h - margin)) / margin);
      mouseEdgeRef.current = { dx, dy };
    };
    const onMouseLeave = () => {
      mouseEdgeRef.current = { dx: 0, dy: 0 };
    };
    const onWheel = (e: WheelEvent) => {
      if (modeRef.current === 'title') return;
      e.preventDefault();
      const delta = e.deltaY > 0 ? 0.91 : 1.09;
      cameraRef.current.zoom = clamp(cameraRef.current.zoom * delta, 0.36, 2.6);
      clampCamera(cameraRef.current, viewportRef.current.w, viewportRef.current.h);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pointermove', onMouseEdgeMove, { passive: true });
    document.addEventListener('mouseleave', onMouseLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    // Check ?autostart=1 for instant play testing
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      startSkirmish(undefined, false);
    } else {
      cameraRef.current = { x: CENTER_BRIDGE_POS.x, y: CENTER_BRIDGE_POS.y, zoom: 0.72 };
      clampCamera(cameraRef.current, viewportRef.current.w, viewportRef.current.h);
      document.body.dataset.state = 'title';
    }

    let raf = 0;
    let lastTime = performance.now();
    let hudTimer = 0;

    const frame = (now: number) => {
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);

      const curMode = modeRef.current;
      const state = stateRef.current;

      if (curMode === 'title') {
        // Live world showcase panning smoothly around active base mining & canyon river bridges
        runAiTick(state, 0, 'normal', titleAi0Ref.current);
        runAiTick(state, 1, 'normal', titleAi1Ref.current);
        const evs = stepSimulation(state, dt);
        renderer.ingestEvents(evs);
        if (state.finished) {
          stateRef.current = createInitialState('Vanguard', 'Dominion', undefined, mapIdRef.current);
          titleAi0Ref.current = createAiMemory('normal');
          titleAi1Ref.current = createAiMemory('normal');
        }
        const t = now * 0.0001;
        cameraRef.current.zoom = 0.72;
        cameraRef.current.x = CENTER_BRIDGE_POS.x + Math.sin(t) * 1050;
        cameraRef.current.y = CENTER_BRIDGE_POS.y + Math.cos(t * 1.1) * 720;
        clampCamera(cameraRef.current, viewportRef.current.w, viewportRef.current.h);
      } else if (!pausedRef.current) {
        // Camera pan via touch screen-edge scroll + desktop mouse edge pan + WASD/Arrow keys
        const panSpeed = 620 / cameraRef.current.zoom;
        let vx =
          leftPadVecRef.current.dx +
          touchEdgeScrollRef.current.dx +
          (selectionBoxRef.current.active ? 0 : mouseEdgeRef.current.dx * 0.85);
        let vy =
          leftPadVecRef.current.dy +
          touchEdgeScrollRef.current.dy +
          (selectionBoxRef.current.active ? 0 : mouseEdgeRef.current.dy * 0.85);
        if (keysPressedRef.current.has('ArrowLeft') || keysPressedRef.current.has('KeyA')) vx -= 1;
        if (keysPressedRef.current.has('ArrowRight') || keysPressedRef.current.has('KeyD')) vx += 1;
        if (keysPressedRef.current.has('ArrowUp') || keysPressedRef.current.has('KeyW')) vy -= 1;
        if (keysPressedRef.current.has('ArrowDown') || keysPressedRef.current.has('KeyS')) vy += 1;
        if (vx !== 0 || vy !== 0) {
          cameraRef.current.x += vx * panSpeed * dt;
          cameraRef.current.y += vy * panSpeed * dt;
          clampCamera(cameraRef.current, viewportRef.current.w, viewportRef.current.h);
        }

        if (curMode === 'skirmish') {
          runAiTick(state, 1, difficultyRef.current, aiMemRef.current);
          const evs = stepSimulation(state, dt);
          renderer.ingestEvents(evs);
          handleUiEvents(evs);
          for (const ev of evs) {
            if (ev.sound) soundEngine.play(ev.sound);
          }
        } else if (curMode === 'multiplayer' && isMatchHostRef.current) {
          for (const agent of hostAiAgentsRef.current) {
            runAiTick(state, agent.faction, agent.difficulty, agent.memory);
          }
          const evs = stepSimulation(state, dt);
          if (evs.length > 0) {
            hostPendingEventsRef.current.push(...evs);
            renderer.ingestEvents(evs);
            handleUiEvents(evs);
            for (const ev of evs) {
              if (ev.sound) soundEngine.play(ev.sound);
            }
          }
          hostBroadcastAccumRef.current += dt;
          if (
            hostBroadcastAccumRef.current >= 0.066 &&
            wsRef.current?.readyState === WebSocket.OPEN &&
            wsRef.current.bufferedAmount < 64 * 1024
          ) {
            hostBroadcastAccumRef.current = 0;
            const outEvents = hostPendingEventsRef.current;
            hostPendingEventsRef.current = [];
            wsRef.current.send(
              JSON.stringify({
                type: 'host_state',
                state: compactStateForWire(state),
                events: outEvents.slice(0, 40),
              })
            );
          }
        } else if (curMode === 'multiplayer' && !isMatchHostRef.current) {
          // Smooth client-side dead-reckoning between 15Hz network snapshots (clamped to 80ms)
          if (netSnapshotAgeRef.current < 0.08) {
            const stepDt = Math.min(dt, 0.08 - netSnapshotAgeRef.current);
            netSnapshotAgeRef.current += stepDt;
            for (const u of state.units) {
              if (u.vx !== 0 || u.vy !== 0) {
                u.x += u.vx * stepDt;
                u.y += u.vy * stepDt;
              }
            }
            for (const p of state.projectiles) {
              const pdx = p.targetX - p.x;
              const pdy = p.targetY - p.y;
              const pDist = Math.hypot(pdx, pdy);
              if (pDist > 1 && p.speed > 0) {
                const pStep = Math.min(pDist, p.speed * stepDt);
                p.x += (pdx / pDist) * pStep;
                p.y += (pdy / pDist) * pStep;
                p.age += stepDt;
              }
            }
          }
        }

        // Check victory / defeat transition
        if (state.finished && !endedReportedRef.current) {
          endedReportedRef.current = true;
          const won = state.winner === myFactionRef.current;
          const mapName = listMaps().find((m) => m.id === state.mapId)?.name;
          soundEngine.play(won ? 'victory' : 'defeat');
          setEndSnapshot({
            won,
            time: state.time,
            myFaction: myFactionRef.current,
            mapName,
            players: state.players.map((p, idx) => ({
              faction: idx as FactionId,
              name: p.name,
              oreCollected: Math.round(p.oreCollected),
              gasCollected: Math.round(p.gasCollected),
              unitsTrained: p.unitsTrained,
              unitsLost: p.unitsLost,
              enemiesDestroyed: p.enemiesDestroyed,
              structuresLost: p.structuresLost,
              attackLevel: p.attackLevel,
              defenseLevel: p.defenseLevel,
              airAttackLevel: p.airAttackLevel,
              airDefenseLevel: p.airDefenseLevel,
              unlockedSpecials: { ...p.unlockedSpecials },
              stats: {
                unitsProduced: { ...p.stats.unitsProduced },
                unitsLost: { ...p.stats.unitsLost },
                unitsDestroyed: { ...p.stats.unitsDestroyed },
                buildingsCreated: { ...p.stats.buildingsCreated },
                buildingsLost: { ...p.stats.buildingsLost },
                buildingsDestroyed: { ...p.stats.buildingsDestroyed },
                upgradesResearched: p.stats.upgradesResearched,
                maxArmyValue: Math.round(p.stats.maxArmyValue),
              },
            })),
          });
          document.body.dataset.state = 'gameover';
        }
      }

      renderer.updateParticles(dt);

      // Update Fog of War visibility grid + frozen last-seen memory during active play
      if (curMode !== 'title' && fogRef.current) {
        updateFogGrid(fogRef.current, state, myFactionRef.current, state.time);
        updateFogMemory(fogMemoryRef.current, fogRef.current, state, myFactionRef.current);
      }

      // Prune dead selected units
      if (selectedUnitsRef.current.size > 0) {
        for (const id of Array.from(selectedUnitsRef.current)) {
          if (!state.units.some((u) => u.id === id)) selectedUnitsRef.current.delete(id);
        }
      }
      if (selectedBuildingsRef.current.size > 0) {
        for (const id of Array.from(selectedBuildingsRef.current)) {
          if (!state.buildings.some((b) => b.id === id)) selectedBuildingsRef.current.delete(id);
        }
        if (
          selectedBuildingRef.current === null ||
          !selectedBuildingsRef.current.has(selectedBuildingRef.current)
        ) {
          selectedBuildingRef.current = selectedBuildingsRef.current.values().next().value ?? null;
        }
      } else if (
        selectedBuildingRef.current !== null &&
        !state.buildings.some((b) => b.id === selectedBuildingRef.current)
      ) {
        selectedBuildingRef.current = null;
      }

      // Draw frame
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const buildPreview = activeBuildRef.current
          ? {
              kind: activeBuildRef.current,
              worldX: pointerWorldRef.current.x,
              worldY: pointerWorldRef.current.y,
              valid: canPlaceBuilding(
                state,
                activeBuildRef.current,
                pointerWorldRef.current.x,
                pointerWorldRef.current.y
              ),
            }
          : null;
        let holdIndicator: HoldIndicator | null = null;
        const h = holdRef.current;
        if (h && !h.cancelled && curMode !== 'title') {
          const elapsed = now - h.startTime;
          if (elapsed > HOLD_RING_DELAY_MS) {
            // Keep ring tracking live unit coordinates if moving
            let hx = h.x;
            let hy = h.y;
            if (h.entityType === 'unit') {
              const live = state.units.find((u) => u.id === h.entityId);
              if (live) {
                hx = live.x;
                hy = live.y;
              }
            }
            holdIndicator = {
              x: hx,
              y: hy,
              radius: h.radius,
              progress: Math.min(1, (elapsed - HOLD_RING_DELAY_MS) / (HOLD_MENU_MS - HOLD_RING_DELAY_MS)),
            };
          }
        }
        renderer.render(
          ctx,
          viewportRef.current.w,
          viewportRef.current.h,
          state,
          cameraRef.current,
          selectedUnitsRef.current,
          selectedBuildingRef.current,
          selectionBoxRef.current,
          buildPreview,
          myFactionRef.current,
          curMode === 'title' ? null : fogRef.current,
          curMode === 'title' ? null : fogMemoryRef.current,
          inspectedTargetRef.current?.id ?? inspectedMemoryRef.current?.id ?? null,
          holdIndicator,
          selectedBuildingsRef.current
        );
        ctx.restore();
      }

      // Throttled HUD update (~10Hz) so React never fights the 60Hz loop
      hudTimer += dt;
      if (hudTimer >= 0.1 && curMode !== 'title') {
        hudTimer = 0;
        syncHud();
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointermove', onMouseEdgeMove);
      document.removeEventListener('mouseleave', onMouseLeave);
      canvas.removeEventListener('wheel', onWheel);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [centerOnBase, dispatchCommand, handleUiEvents, selectAllCombat, setOrderMode, showToast, startSkirmish, syncHud]);

  // Helper: compute radial command items for current selection & submenu page
  const getRadialItemsForPage = useCallback((page: RadialPage): RadialItem[] => {
    if (page === 'building') {
      const sbId = selectedBuildingRef.current;
      const sb = sbId !== null ? stateRef.current.buildings.find((b) => b.id === sbId) : undefined;
      if (!sb || sb.faction !== myFactionRef.current || !sb.complete) return [];
      const player = stateRef.current.players[myFactionRef.current];
      const hasFactory = stateRef.current.buildings.some(
        (b) => b.faction === myFactionRef.current && b.kind === 'factory' && b.complete
      );
      const hasAdvResearch = stateRef.current.buildings.some(
        (b) => b.faction === myFactionRef.current && b.kind === 'advResearch' && b.complete
      );
      const activeResearchKinds = getActiveResearchKinds(stateRef.current, myFactionRef.current);
      return getBuildingRadialItems(
        sb.kind,
        player.ore,
        player.gas,
        player.supplyUsed,
        player.supplyCap,
        hasFactory,
        player.attackLevel,
        player.defenseLevel,
        sb.researchKind !== null,
        sb.scanCooldown,
        player.unlockedSpecials,
        hasAdvResearch,
        player.airAttackLevel,
        player.airDefenseLevel,
        activeResearchKinds
      );
    }
    const selectedKinds: UnitKind[] = [];
    const truckModes: Array<'transit' | 'collection' | 'transforming'> = [];
    let allSieged = false;
    let selectedCount = 0;
    let siegedCount = 0;
    for (const u of stateRef.current.units) {
      if (u.faction === myFactionRef.current && selectedUnitsRef.current.has(u.id)) {
        selectedKinds.push(u.kind);
        selectedCount += 1;
        if (u.kind === 'siege' && u.siegeMode === 'siege') siegedCount += 1;
        if (u.kind === 'truck') truckModes.push(u.truckMode);
      }
    }
    allSieged = selectedCount > 0 && siegedCount === selectedCount;
    const player = stateRef.current.players[myFactionRef.current];
    if (page === 'buildCat') return getBuildCategoryItems();
    if (page === 'build_basic') return getBuildItemsForCategory('basic');
    if (page === 'build_defense' || page === 'build_advanced') {
      const hasFactory = stateRef.current.buildings.some(
        (b) => b.faction === myFactionRef.current && b.kind === 'factory' && b.complete
      );
      const hasResearch = stateRef.current.buildings.some(
        (b) => b.faction === myFactionRef.current && b.kind === 'research' && b.complete
      );
      return getBuildItemsForCategory(
        page === 'build_defense' ? 'defense' : 'advanced',
        hasFactory,
        hasResearch
      );
    }
    if (page === 'build_command') return getBuildItemsForCategory('command');
    if (page === 'special') return getSpecialRadialItems(selectedKinds, player.unlockedSpecials);
    return getRootRadialItems(selectedKinds, truckModes, allSieged, player.unlockedSpecials);
  }, []);

  const closeRadialWheel = useCallback(() => {
    setRadialOpen(false);
    setRadialPinned(false);
    setRadialPage('root');
    setRadialDot({ x: 0, y: 0 });
  }, []);

  const executeRadialAction = useCallback(
    (id: RadialActionId) => {
      const unitIds = Array.from(selectedUnitsRef.current).filter((uid) =>
        stateRef.current.units.some((u) => u.id === uid && u.faction === myFactionRef.current)
      );

      if (id === 'back') {
        const p = radialPageRef.current;
        const next: RadialPage =
          p === 'build_basic' ||
          p === 'build_defense' ||
          p === 'build_advanced' ||
          p === 'build_command'
            ? 'buildCat'
            : 'root';
        setRadialPage(next);
        setRadialPinned(true);
        setRadialOpen(true);
        setRadialDot({ x: 0, y: 0 });
        soundEngine.play('click');
        return;
      }

      if (id === 'build') {
        setRadialPage('buildCat');
        setRadialPinned(true);
        setRadialOpen(true);
        setRadialDot({ x: 0, y: 0 });
        soundEngine.play('click');
        return;
      }
      if (
        id === 'buildCat_basic' ||
        id === 'buildCat_defense' ||
        id === 'buildCat_advanced' ||
        id === 'buildCat_command'
      ) {
        const cat: RadialPage =
          id === 'buildCat_basic'
            ? 'build_basic'
            : id === 'buildCat_defense'
              ? 'build_defense'
              : id === 'buildCat_advanced'
                ? 'build_advanced'
                : 'build_command';
        setRadialPage(cat);
        setRadialPinned(true);
        setRadialOpen(true);
        setRadialDot({ x: 0, y: 0 });
        soundEngine.play('click');
        return;
      }
      if (id === 'special') {
        setRadialPage('special');
        setRadialPinned(true);
        setRadialOpen(true);
        setRadialDot({ x: 0, y: 0 });
        soundEngine.play('click');
        return;
      }

      if (
        id === 'build_depot' ||
        id === 'build_factory' ||
        id === 'build_turret' ||
        id === 'build_aa' ||
        id === 'build_command' ||
        id === 'build_research' ||
        id === 'build_advResearch' ||
        id === 'build_sat' ||
        id === 'build_heliport'
      ) {
        const kind = id.replace('build_', '') as BuildingKind;
        if (
          kind === 'research' &&
          !stateRef.current.buildings.some(
            (b) => b.faction === myFactionRef.current && b.kind === 'factory' && b.complete
          )
        ) {
          soundEngine.play('error');
          showToast('Build a Vehicle Factory first');
          closeRadialWheel();
          return;
        }
        if (kind === 'heliport' || kind === 'advResearch') {
          const hasFactory = stateRef.current.buildings.some(
            (b) => b.faction === myFactionRef.current && b.kind === 'factory' && b.complete
          );
          const hasResearch = stateRef.current.buildings.some(
            (b) => b.faction === myFactionRef.current && b.kind === 'research' && b.complete
          );
          if (!hasFactory || !hasResearch) {
            soundEngine.play('error');
            showToast('Requires Factory + R&D Center');
            closeRadialWheel();
            return;
          }
        }
        activeBuildRef.current = kind;
        setOrderMode('smart');
        closeRadialWheel();
        soundEngine.play('click');
        showToast(`Tap ground to place ${BUILDING_SPECS[kind].label}`);
        syncHud();
        return;
      }

      if (
        id === 'upgrade_attack' ||
        id === 'upgrade_defense' ||
        id === 'upgrade_airAttack' ||
        id === 'upgrade_airDefense' ||
        id === 'specialRes_buggyBoost' ||
        id === 'specialRes_tankArmor' ||
        id === 'specialRes_siegeMode' ||
        id === 'specialRes_transportAfterburners'
      ) {
        const sbId = selectedBuildingRef.current;
        if (sbId === null) return;
        const upgrade: AnyResearchKind =
          id === 'upgrade_attack'
            ? 'attack'
            : id === 'upgrade_defense'
              ? 'defense'
              : id === 'upgrade_airAttack'
                ? 'airAttack'
                : id === 'upgrade_airDefense'
                  ? 'airDefense'
                  : (id.replace('specialRes_', '') as AnyResearchKind);
        dispatchCommand({ type: 'upgrade', buildingId: sbId, upgrade });
        closeRadialWheel();
        return;
      }

      if (id === 'satScan') {
        setOrderMode('satScan');
        closeRadialWheel();
        soundEngine.play('click');
        showToast('Tap map to deploy Orbital Scan (10s)');
        return;
      }

      if (
        id === 'train_worker' ||
        id === 'train_truck' ||
        id === 'train_buggy' ||
        id === 'train_tank' ||
        id === 'train_siege' ||
        id === 'train_drone' ||
        id === 'train_transport'
      ) {
        const sbId = selectedBuildingRef.current;
        if (sbId === null) return;
        const unitKind = id.replace('train_', '') as UnitKind;
        const items = getRadialItemsForPage('building');
        const item = items.find((i) => i.id === id);
        if (item?.disabled) {
          soundEngine.play('error');
          showToast(item.hint);
          return;
        }
        const bIds = Array.from(selectedBuildingsRef.current);
        dispatchCommand({
          type: 'train',
          buildingId: sbId,
          buildingIds: bIds.length > 0 ? bIds : [sbId],
          kind: unitKind,
        });
        return;
      }

      if (
        id === 'special_buggy' ||
        id === 'special_tank' ||
        id === 'special_siege' ||
        id === 'special_transport'
      ) {
        const kind = id.replace('special_', '') as UnitKind;
        dispatchCommand({ type: 'special', unitIds, kind });
        closeRadialWheel();
        return;
      }

      if (id === 'stop') {
        dispatchCommand({ type: 'stop', unitIds });
        closeRadialWheel();
        return;
      }

      if (id === 'hold') {
        dispatchCommand({ type: 'hold', unitIds });
        closeRadialWheel();
        showToast('Holding Position');
        return;
      }

      if (id === 'unsiege') {
        dispatchCommand({ type: 'special', unitIds, kind: 'siege' });
        closeRadialWheel();
        showToast('Exiting Siege Mode...');
        return;
      }

      if (id === 'truckTransit') {
        dispatchCommand({ type: 'truckTransit', unitIds });
        closeRadialWheel();
        showToast('Switching Transport Truck to Transit mode');
        return;
      }

      if (id === 'truckCollect') {
        setOrderMode('collect');
        closeRadialWheel();
        soundEngine.play('click');
        showToast('Tap location to deploy Collection Mode');
        return;
      }

      if (id === 'rally') {
        setOrderMode('rally');
        closeRadialWheel();
        soundEngine.play('click');
        showToast('Tap destination or unit to set Rally Point');
        return;
      }

      if (
        id === 'move' ||
        id === 'attackMove' ||
        id === 'attackTarget' ||
        id === 'patrol' ||
        id === 'follow' ||
        id === 'repair' ||
        id === 'mine'
      ) {
        setOrderMode(id);
        closeRadialWheel();
        soundEngine.play('click');
        const msg =
          id === 'attackMove'
            ? 'Tap target area to Attack-Move'
            : id === 'attackTarget'
              ? 'Tap an enemy unit or building to Attack'
              : id === 'move'
                ? 'Tap destination to Move'
                : id === 'patrol'
                  ? 'Tap endpoint to Patrol'
                  : id === 'follow'
                    ? 'Tap a friendly unit to Follow'
                    : id === 'mine'
                      ? 'Tap an ore pile or gas vent'
                      : 'Tap damaged ally or structure to Repair';
        showToast(msg);
      }
    },
    [closeRadialWheel, dispatchCommand, getRadialItemsForPage, setOrderMode, showToast, syncHud]
  );

  // Right virtual joypad press-and-hold (OR quick tap!) opens centered 360° radial command wheel
  const handleRightJoypadPressStart = useCallback(() => {
    if (selectedUnitsRef.current.size === 0 && selectedBuildingRef.current === null) {
      showToast('Select units or a building first');
      return;
    }
    rightPadDownTimeRef.current = performance.now();
    soundEngine.play('select');
    if (selectedBuildingRef.current !== null && selectedUnitsRef.current.size === 0) {
      setRadialPage('building');
      setRadialPinned(true);
    } else if (!radialPinnedRef.current) {
      setRadialPage('root');
    }
    setRadialDot({ x: 0, y: 0 });
    setRadialOpen(true);
  }, [showToast]);

  // Releasing right virtual joypad confirms hovered wedge OR pins wheel open on quick tap
  const handleRightJoypadRelease = useCallback(
    (dx: number, dy: number) => {
      if (!radialOpenRef.current) return;
      const items = getRadialItemsForPage(radialPageRef.current);
      const pickedIdx = pickRadialIndex(dx, dy, items.length);
      if (pickedIdx !== null && items[pickedIdx]) {
        executeRadialAction(items[pickedIdx].id);
      } else {
        const heldMs = performance.now() - rightPadDownTimeRef.current;
        if (heldMs < 300 || radialPinnedRef.current) {
          // Quick tap keeps wheel open so user can tap any wedge OR drag the joypad again!
          setRadialPinned(true);
          setRadialDot({ x: 0, y: 0 });
        } else {
          closeRadialWheel();
        }
      }
    },
    [closeRadialWheel, executeRadialAction, getRadialItemsForPage]
  );

  const radialItems = radialOpen ? getRadialItemsForPage(radialPage) : [];
  const radialHoveredIndex = radialOpen
    ? pickRadialIndex(radialDot.x, radialDot.y, radialItems.length)
    : null;
  const radialTitle =
    radialPage === 'building'
      ? hud.selectedBuilding
        ? BUILDING_SPECS[hud.selectedBuilding.kind].label
        : 'Train Units'
      : radialPage === 'buildCat'
        ? 'Build Category'
        : radialPage === 'build_basic'
          ? 'Basic Base'
          : radialPage === 'build_defense'
            ? 'Defense'
            : radialPage === 'build_command'
              ? 'Command Hub'
              : radialPage === 'special'
                ? 'Special Abilities'
                : 'Commands';

  // Compute screen coordinates of selected building for anchored circular train wheel
  let buildingAnchor: { x: number; y: number } | null = null;
  if (radialOpen && radialPage === 'building' && selectedBuildingRef.current !== null) {
    const sb = stateRef.current.buildings.find((b) => b.id === selectedBuildingRef.current);
    if (sb) {
      const cam = cameraRef.current;
      const vp = viewportRef.current;
      buildingAnchor = {
        x: (sb.x - cam.x) * cam.zoom + vp.w / 2,
        y: (sb.y - cam.y) * cam.zoom + vp.h / 2,
      };
    }
  }

  const handleGroupClick = useCallback(
    (groupIndex: 0 | 1 | 2, assign: boolean) => {
      if (assign) {
        if (selectedUnitsRef.current.size === 0) return;
        groupsRef.current[groupIndex] = new Set(selectedUnitsRef.current);
        soundEngine.play('click');
        showToast(`Saved Group ${groupIndex + 1} (${groupsRef.current[groupIndex].size} units)`);
      } else {
        const alive = new Set(
          stateRef.current.units
            .filter((u) => u.faction === myFactionRef.current && groupsRef.current[groupIndex].has(u.id))
            .map((u) => u.id)
        );
        if (alive.size > 0) {
          selectedUnitsRef.current = alive;
          clearSelectedBuildings();
          soundEngine.play('select');
          const first = stateRef.current.units.find((u) => alive.has(u.id));
          if (first) {
            cameraRef.current.x = first.x;
            cameraRef.current.y = first.y;
          }
        }
      }
      syncHud();
    },
    [showToast, syncHud]
  );

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#14181f]">
      {/* Isolated Full-Bleed Canvas Viewport */}
      <canvas
        ref={canvasRef}
        data-testid="rts-canvas"
        className="block w-full h-full touch-none cursor-crosshair"
        onContextMenu={(e) => e.preventDefault()}
        onMouseDown={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onAuxClick={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
      />

      {/* === TITLE SCREEN OVERLAY === */}
      {mode === 'title' && (
        <div className="fixed inset-0 z-30 flex flex-col items-center justify-between py-8 px-4 bg-gradient-to-t from-black/80 via-black/30 to-black/55">
          <div className="h-4" />

          <div className="flex flex-col items-center gap-4 max-w-xl text-center">
            {/* Brand eyebrow + Title Emblem + Version */}
            <div className="flex flex-col items-center gap-1">
              <span
                className="text-sm sm:text-base font-bold tracking-[0.28em] uppercase text-amber-300/95 hud-text-shadow"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Niq-Wares
              </span>
              <svg
                viewBox="0 0 600 106"
                className="w-[320px] sm:w-[490px] drop-shadow-[0_6px_22px_rgba(0,0,0,0.88)]"
                role="img"
                aria-label="Tactical Warfare"
              >
                <polygon
                  points="300,3 316,14 300,25 284,14"
                  fill="#3b9eff"
                  stroke="#0f172a"
                  strokeWidth="3"
                />
                <line x1="78" y1="14" x2="270" y2="14" stroke="rgba(255,255,255,0.45)" strokeWidth="2" />
                <line x1="330" y1="14" x2="522" y2="14" stroke="rgba(255,255,255,0.45)" strokeWidth="2" />
                <text
                  x="300"
                  y="78"
                  textAnchor="middle"
                  fill="#f8fafc"
                  stroke="#0f1419"
                  strokeWidth="8"
                  paintOrder="stroke fill"
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: '60px',
                    fontWeight: 700,
                    letterSpacing: '0.07em',
                  }}
                >
                  TACTICAL WARFARE
                </text>
                <rect x="140" y="92" width="320" height="4" rx="2" fill="#f5c85a" />
              </svg>
              <span
                data-testid="app-version"
                className="text-xs font-mono tracking-[0.16em] text-slate-200/90 hud-text-shadow"
              >
                Version {APP_VERSION.replace(/^v/i, '')}
              </span>
            </div>

            {/* Difficulty & Map selectors */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-black/55 border border-white/15">
                {(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDifficulty(d)}
                    className={`hud-btn px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                      difficulty === d
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <div
                className="flex items-center gap-1 p-1 rounded-xl bg-black/55 border border-white/15"
                data-testid="map-selector"
              >
                {availableMaps.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      mapIdRef.current = m.id;
                      setSelectedMapId(m.id);
                      stateRef.current = createInitialState('Vanguard', 'Dominion', undefined, m.id);
                      titleAi0Ref.current = createAiMemory('normal');
                      titleAi1Ref.current = createAiMemory('normal');
                      rendererRef.current?.resetFog();
                    }}
                    className={`hud-btn px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      selectedMapId === m.id
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Primary Actions (<= 2 clean CTAs) */}
            <div className="flex flex-wrap items-center justify-center gap-3 w-full">
              <button
                type="button"
                data-start="true"
                onClick={() => startSkirmish(difficulty, true, selectedMapId)}
                className="hud-btn h-12 px-8 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-base tracking-wide flex items-center gap-2 shadow-lg"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                <Play className="w-5 h-5 fill-current" />
                Play vs AI
              </button>
              <button
                type="button"
                onClick={handleOpenMultiplayer}
                className="hud-btn h-12 px-6 rounded-xl bg-slate-900/85 hover:bg-slate-800 border border-white/25 text-white font-semibold text-sm flex items-center gap-2"
              >
                <Users className="w-4.5 h-4.5 text-sky-400" />
                Multiplayer
              </button>
            </div>
          </div>

          {/* Flat borderless bottom control hint + Android builder zip download */}
          <div className="flex flex-col items-center gap-1.5">
            <p className="text-xs text-slate-200/85 tracking-wide hud-text-shadow">
              Drag to box select · Middle-drag or touch edge to scroll · Right-click or double-tap for rally
            </p>
            <div className="flex items-center gap-3">
              {!(window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() && (
                <a
                  href="/api/download/android-builder"
                  download="tactical-warfare-android-builder.zip"
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-sky-300/80 hover:text-sky-200 underline underline-offset-2 decoration-sky-400/40 hover:decoration-sky-300 transition-colors hud-text-shadow"
                >
                  <Download className="w-3 h-3" />
                  Download Android Builder (.zip)
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* === ACTIVE PLAYING HUD === */}
      {mode !== 'title' && (
        <GameHud
          hud={hud}
          faction={myFaction}
          stateRef={stateRef}
          cameraRef={cameraRef}
          viewportRef={viewportRef}
          fogRef={fogRef}
          fogMemoryRef={fogMemoryRef}
          orderMode={orderMode}
          muted={muted}
          showMinimap={showMinimap}
          isMultiplayer={mode === 'multiplayer'}
          roomCode={roomCode}
          inspectedMemory={inspectedMemory}
          onTogglePause={() => {
            const next = !pausedRef.current;
            pausedRef.current = next;
            setPaused(next);
            document.body.dataset.state = next ? 'paused' : 'playing';
          }}
          onToggleMute={() => setMuted(soundEngine.toggleMute())}
          onToggleMinimap={() => setShowMinimap((v) => !v)}
          onToggleAutoRepair={() => {
            const next = !stateRef.current.players[myFactionRef.current].autoRepairEnabled;
            dispatchCommand({ type: 'toggleAutoRepair', enabled: next });
            showToast(next ? 'Auto-Repair ON' : 'Auto-Repair OFF');
          }}
          onCenterBase={() => centerOnBase()}
          onSelectAllCombat={selectAllCombat}
          onSelectIdleWorker={selectIdleWorker}
          alertsRef={minimapAlertsRef}
          terrainMarkersRef={minimapMarkersRef}
          underAttackToast={underAttackToast}
          onSelectAllFactories={selectAllFactories}
          onSelectAllProduction={selectAllProduction}
          onSelectAllResearch={selectAllResearch}
          onCycleBuildingCategory={cycleBuildingCategory}
          onSelectSingleUnit={(id) => {
            selectedUnitsRef.current = new Set([id]);
            clearSelectedBuildings();
            inspectedTargetRef.current = null;
            const u = stateRef.current.units.find((unit) => unit.id === id);
            if (u) {
              cameraRef.current.x = u.x;
              cameraRef.current.y = u.y;
            }
            soundEngine.play('select');
            syncHud();
          }}
          onFilterUnitKind={(kind) => {
            const state = stateRef.current;
            const faction = myFactionRef.current;
            const filtered = Array.from(selectedUnitsRef.current).filter((id) => {
              const u = state.units.find((unit) => unit.id === id && unit.faction === faction);
              return u && u.kind === kind;
            });
            if (filtered.length > 0) {
              selectedUnitsRef.current = new Set(filtered);
              soundEngine.play('select');
              syncHud();
            }
          }}
          onFilterUnitKindSiege={(kind, sieged) => {
            const state = stateRef.current;
            const faction = myFactionRef.current;
            const filtered = Array.from(selectedUnitsRef.current).filter((id) => {
              const u = state.units.find((unit) => unit.id === id && unit.faction === faction);
              if (!u || u.kind !== kind) return false;
              if (kind === 'siege' && sieged !== undefined) {
                return (u.siegeMode === 'siege') === sieged;
              }
              return true;
            });
            if (filtered.length > 0) {
              selectedUnitsRef.current = new Set(filtered);
              soundEngine.play('select');
              syncHud();
            }
          }}
          onGroupClick={handleGroupClick}
          onSetOrderMode={setOrderMode}
          onStopSelected={() => {
            dispatchCommand({ type: 'stop', unitIds: Array.from(selectedUnitsRef.current) });
          }}
          onHoldSelected={() => {
            dispatchCommand({ type: 'hold', unitIds: Array.from(selectedUnitsRef.current) });
            showToast('Holding Position');
          }}
          onUnsiegeSelected={() => {
            dispatchCommand({ type: 'special', unitIds: Array.from(selectedUnitsRef.current), kind: 'siege' });
            showToast('Exiting Siege Mode...');
          }}
          onSpecialSelected={() => {
            const ids = Array.from(selectedUnitsRef.current);
            dispatchCommand({ type: 'special', unitIds: ids });
          }}
          onSpecialKindSelected={(kind) => {
            const ids = Array.from(selectedUnitsRef.current);
            dispatchCommand({ type: 'special', unitIds: ids, kind });
          }}
          onTruckDeploySelected={() => {
            dispatchCommand({
              type: 'truckCollect',
              unitIds: Array.from(selectedUnitsRef.current),
              x: 0,
              y: 0,
            });
            showToast('Deployed Collection Mode');
          }}
          onTruckTransitSelected={() => {
            dispatchCommand({ type: 'truckTransit', unitIds: Array.from(selectedUnitsRef.current) });
            showToast('Transport Mode');
          }}
          onUnloadSelected={() => {
            dispatchCommand({
              type: 'unloadTransport',
              transportIds: Array.from(selectedUnitsRef.current),
            });
          }}
          buildGridToggleNonce={buildGridToggleNonce}
          cmdMenuResetNonce={cmdMenuResetNonce}
          onClearSelection={() => {
            selectedUnitsRef.current.clear();
            clearSelectedBuildings();
            inspectedTargetRef.current = null;
            inspectedMemoryRef.current = null;
            setOrderMode('smart');
            syncHud();
          }}
          onStartBuild={(kind) => {
            activeBuildRef.current = activeBuildRef.current === kind ? null : kind;
            syncHud();
          }}
          onCancelBuild={() => {
            activeBuildRef.current = null;
            syncHud();
          }}
          onTrainUnit={(buildingId, kind: UnitKind) => {
            const bIds = Array.from(selectedBuildingsRef.current);
            dispatchCommand({
              type: 'train',
              buildingId,
              buildingIds: bIds.length > 0 ? bIds : [buildingId],
              kind,
            });
          }}
          onCancelQueue={(buildingId, index) => {
            dispatchCommand({ type: 'cancelQueue', buildingId, index });
          }}
          onStartUpgrade={(buildingId, upgrade: AnyResearchKind) => {
            dispatchCommand({ type: 'upgrade', buildingId, upgrade });
          }}
          onLeftJoypad={(dx, dy, active) => {
            leftPadVecRef.current = { dx, dy, active };
          }}
          onRightJoypadPressStart={handleRightJoypadPressStart}
          onRightJoypad={(dx, dy, active) => {
            rightPadVecRef.current = { dx, dy, active };
            if (radialOpenRef.current) {
              setRadialDot({ x: dx, y: dy });
            }
          }}
          onRightJoypadRelease={handleRightJoypadRelease}
          onJumpCamera={(wx, wy) => {
            cameraRef.current.x = wx;
            cameraRef.current.y = wy;
            clampCamera(cameraRef.current, viewportRef.current.w, viewportRef.current.h);
          }}
          onMinimapCommand={(wx, wy, rightClick) => {
            const mode = orderModeRef.current;
            if (mode === 'attackMove' || mode === 'move' || mode === 'patrol' || mode === 'rally' || mode === 'satScan') {
              issueSmartOrder(wx, wy, mode);
            } else if (rightClick && selectedUnitsRef.current.size > 0) {
              issueSmartOrder(wx, wy, 'move');
            } else if (rightClick && selectedBuildingRef.current !== null) {
              issueSmartOrder(wx, wy, 'rally');
            }
          }}
          onNotify={notify}
        />
      )}

      {/* === 360° RADIAL COMMAND WHEEL OVERLAY (Unit Commands OR Building-Centered Train Wheel) === */}
      {mode !== 'title' && (
        <RadialCommandWheel
          visible={
            radialOpen &&
            !paused &&
            !endSnapshot &&
            ((radialPage === 'building' && hud.selectedBuilding !== null && radialItems.length > 0) ||
              (radialPage !== 'building' && hud.selectedUnits.length > 0))
          }
          items={radialItems}
          dotX={radialDot.x}
          dotY={radialDot.y}
          hoveredIndex={radialHoveredIndex}
          menuTitle={radialTitle}
          accent={myFaction === 0 ? '#3b9eff' : '#ef4444'}
          pinned={radialPinned}
          centerX={buildingAnchor?.x ?? null}
          centerY={buildingAnchor?.y ?? null}
          showRedDot={radialPage !== 'building'}
          onPickItem={executeRadialAction}
          onCancel={closeRadialWheel}
        />
      )}

      {/* === PAUSE MODAL === */}
      {paused && mode !== 'title' && !endSnapshot && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/65"
          role="dialog"
          aria-modal="true"
          aria-label="Game Paused"
        >
          <div className="hud-panel rounded-xl w-full max-w-xs p-6 text-center space-y-4">
            <div className="flex flex-col items-center gap-1.5">
              <Pause className="w-7 h-7 text-sky-400" />
              <h2
                className="text-2xl font-bold tracking-wide text-white"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Paused
              </h2>
            </div>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  pausedRef.current = false;
                  setPaused(false);
                  document.body.dataset.state = 'playing';
                }}
                className="hud-btn w-full h-11 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm"
              >
                Resume
              </button>
              {mode === 'skirmish' && (
                <button
                  type="button"
                  onClick={() => startSkirmish(difficulty)}
                  className="hud-btn w-full h-11 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold text-sm flex items-center justify-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  Restart
                </button>
              )}
              <button
                type="button"
                onClick={returnToTitle}
                className="hud-btn w-full h-11 rounded-lg bg-white/8 hover:bg-white/15 text-slate-200 font-medium text-sm"
              >
                Title Screen
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === VICTORY / DEFEAT MODAL === */}
      {endSnapshot && (
        <MatchStatsModal
          snapshot={endSnapshot}
          isMultiplayer={mode === 'multiplayer'}
          onTitle={returnToTitle}
          onPlayAgain={() => (mode === 'multiplayer' ? handleOpenMultiplayer() : startSkirmish(difficulty))}
        />
      )}

      {/* === LIVE WEBSOCKET MULTIPLAYER MODAL === */}
      {mpOpen && (
        <MultiplayerModal
          connected={wsConnected}
          error={mpError}
          serverHost={serverHost}
          lanUrls={lanUrls}
          discoveredServers={discoveredServers}
          scanningLan={scanningLan}
          autoConnectNotice={autoConnectNotice}
          roomCode={roomCode}
          roomCreatedAt={roomCreatedAt}
          roomMapId={roomMapId}
          myClientId={myClientId}
          isHost={isHost}
          lobbySlots={lobbySlots}
          chatLog={chatLog}
          openRooms={openRooms}
          voice={voice}
          nativeHostAvailable={nativeHostAvailable}
          nativeHostRunning={nativeHostRunning}
          nativeHostError={nativeHostError}
          isOldAndroidApk={isOldAndroidApk}
          onToggleNativeHost={() => {
            void handleToggleNativeHost();
          }}
          onScanLan={() => {
            void scanLanServers({ autoConnect: false });
          }}
          onRetryConnect={() => {
            setMpError(null);
            if (nativeHostAvailable && !serverHostRef.current.trim()) {
              void startAndroidLocalHostAndConnect();
            } else {
              ensureWebSocket(serverHostRef.current);
            }
          }}
          onChangeServerHost={handleChangeServerHost}
          onClose={() => setMpOpen(false)}
          onCreateRoom={(name, mapId) => {
            setMpError(null);
            wsRef.current?.send(JSON.stringify({ type: 'create_room', name, mapId }));
          }}
          onJoinRoom={(code, name) => {
            setMpError(null);
            wsRef.current?.send(JSON.stringify({ type: 'join_room', code, name }));
          }}
          onLeaveRoom={() => {
            stopVoiceRef.current();
            wsRef.current?.send(JSON.stringify({ type: 'leave_room' }));
          }}
          onSetMap={(mapId) => {
            wsRef.current?.send(JSON.stringify({ type: 'set_map', mapId }));
          }}
          onUpdateSlot={(slot, mode: Exclude<LobbySlotMode, 'human'>, aiDifficulty?: Difficulty) => {
            wsRef.current?.send(
              JSON.stringify({ type: 'update_slot', slot, mode, aiDifficulty })
            );
          }}
          onSendChat={(text) => {
            wsRef.current?.send(JSON.stringify({ type: 'chat_message', text }));
          }}
          onStartMatch={() => {
            stopVoiceRef.current();
            wsRef.current?.send(JSON.stringify({ type: 'start_match' }));
          }}
          onRefreshRooms={() => {
            wsRef.current?.send(JSON.stringify({ type: 'list_rooms' }));
          }}
        />
      )}
    </div>
  );
}
