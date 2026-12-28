import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Mic,
  MicOff,
  Play,
  RefreshCw,
  Send,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import { listMaps } from '../game/maps';
import { countLobbyStats, formatLobbyUptime } from '../game/lobbyRules';
import {
  DiscoveredLanServer,
  isLikelyGatewayAddress,
  normalizeServerHostInput,
} from '../game/networkUtils';
import {
  Difficulty,
  LobbyChatEntry,
  LobbySlot,
  LobbySlotMode,
  RoomSummary,
  getFactionColors,
} from '../game/types';
import type { LobbyVoiceState } from './useLobbyVoice';

interface MultiplayerModalProps {
  connected: boolean;
  error: string | null;
  serverHost: string;
  lanUrls: string[];
  discoveredServers?: DiscoveredLanServer[];
  scanningLan?: boolean;
  autoConnectNotice?: string | null;
  roomCode: string | null;
  roomCreatedAt: number;
  roomMapId: string;
  myClientId: string | null;
  isHost: boolean;
  lobbySlots: LobbySlot[];
  chatLog: LobbyChatEntry[];
  openRooms: RoomSummary[];
  voice: LobbyVoiceState;
  nativeHostAvailable?: boolean;
  nativeHostRunning?: boolean;
  nativeHostError?: string | null;
  isOldAndroidApk?: boolean;
  onToggleNativeHost?: () => void;
  onScanLan?: () => void;
  onRetryConnect?: () => void;
  onChangeServerHost: (host: string) => void;
  onClose: () => void;
  onCreateRoom: (name: string, mapId: string) => void;
  onJoinRoom: (code: string, name: string) => void;
  onLeaveRoom: () => void;
  onSetMap: (mapId: string) => void;
  onUpdateSlot: (slot: number, mode: Exclude<LobbySlotMode, 'human'>, aiDifficulty?: Difficulty) => void;
  onSendChat: (text: string) => void;
  onStartMatch: () => void;
  onRefreshRooms: () => void;
}

export function MultiplayerModal({
  connected,
  error,
  serverHost,
  lanUrls,
  discoveredServers = [],
  scanningLan = false,
  autoConnectNotice = null,
  roomCode,
  roomCreatedAt,
  roomMapId,
  myClientId,
  isHost,
  lobbySlots,
  chatLog,
  openRooms,
  voice,
  nativeHostAvailable = false,
  nativeHostRunning = false,
  nativeHostError = null,
  isOldAndroidApk = false,
  onToggleNativeHost,
  onScanLan,
  onRetryConnect,
  onChangeServerHost,
  onClose,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSetMap,
  onUpdateSlot,
  onSendChat,
  onStartMatch,
  onRefreshRooms,
}: MultiplayerModalProps) {
  const allMaps = listMaps();
  const [name, setName] = useState(() => {
    try {
      return window.localStorage.getItem('tw_callsign') || 'Commander';
    } catch {
      return 'Commander';
    }
  });
  const [hostMapId, setHostMapId] = useState(allMaps[0]?.id || 'highland_basin');
  const [joinCode, setJoinCode] = useState('');
  const [hostInput, setHostInput] = useState(serverHost);
  const [chatText, setChatText] = useState('');
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Keep input synced when auto-discovery or reset updates serverHost
  useEffect(() => {
    setHostInput(serverHost);
  }, [serverHost]);

  // Tick every second so hosted lobby uptime timers stay live
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Auto-scroll chat to latest message
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatLog.length]);

  const handleSaveName = (val: string) => {
    setName(val);
    try {
      window.localStorage.setItem('tw_callsign', val);
    } catch {
      // ignore storage errors
    }
  };

  const stats = countLobbyStats(lobbySlots);
  const canStart = roomCode !== null && isHost && stats.canStart;
  const normalizedInput = normalizeServerHostInput(hostInput);
  const showGatewayTip =
    Boolean(normalizedInput) && isLikelyGatewayAddress(normalizedInput) && !nativeHostRunning;

  const handleCopy = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  const handleConnectHost = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const normalized = normalizeServerHostInput(hostInput);
    setHostInput(normalized);
    onChangeServerHost(normalized);
  };

  const handleSubmitChat = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatText.trim();
    if (!trimmed) return;
    onSendChat(trimmed);
    setChatText('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-label="Wi-Fi Multiplayer Lobby"
    >
      <div className="hud-panel rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-sky-400" />
            <h2
              className="text-xl font-bold tracking-wide"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {roomCode ? `Lobby ${roomCode}` : 'Wi-Fi Multiplayer'}
            </h2>
            {roomCode && (
              <span className="text-xs font-mono text-amber-300 bg-amber-950/50 border border-amber-500/30 rounded px-2 py-0.5 tabular-nums">
                {formatLobbyUptime(roomCreatedAt, nowMs)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {!roomCode && (
              <span
                className={`h-7 px-2.5 rounded-md border text-[11px] font-semibold flex items-center gap-1.5 ${
                  connected
                    ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                    : 'bg-amber-950/60 border-amber-500/40 text-amber-300'
                }`}
              >
                <Wifi className="w-3.5 h-3.5" />
                {connected ? (serverHost || 'Connected') : 'Connecting'}
              </span>
            )}
            <button
              type="button"
              onClick={roomCode ? onLeaveRoom : onClose}
              aria-label="Close multiplayer lobby"
              className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-white/10 text-slate-300 hud-btn"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {nativeHostAvailable && !roomCode && (
            <div
              className={`rounded-lg px-3.5 py-2.5 border text-xs flex flex-wrap items-center justify-between gap-2 ${
                nativeHostRunning
                  ? 'bg-emerald-950/55 border-emerald-500/40 text-emerald-100'
                  : 'bg-slate-900/80 border-white/15 text-slate-200'
              }`}
            >
              <div className="space-y-0.5 min-w-0">
                <div className="font-semibold flex items-center gap-1.5">
                  <Wifi className={`w-3.5 h-3.5 ${nativeHostRunning ? 'text-emerald-400' : 'text-slate-400'}`} />
                  {nativeHostRunning
                    ? 'Hosting Wi-Fi Server on This Android'
                    : 'Android Wi-Fi Server Stopped'}
                </div>
                {nativeHostRunning ? (
                  lanUrls.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-emerald-200/90">
                      <span>Broadcasting on Wi-Fi:</span>
                      {lanUrls.map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => handleCopy(u)}
                          className="font-mono bg-emerald-900/60 border border-emerald-400/40 px-2 py-0.5 rounded hover:bg-emerald-800/70"
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-amber-200">
                      Connect to Wi-Fi or turn on Mobile Hotspot so other devices can join.
                    </div>
                  )
                ) : (
                  <div className="text-[11px] text-slate-400">
                    Connect to a PC server below, or start hosting directly from this phone.
                  </div>
                )}
              </div>
              {onToggleNativeHost && (
                <button
                  type="button"
                  onClick={onToggleNativeHost}
                  className={`h-8 px-3 rounded-md font-semibold text-xs hud-btn shrink-0 ${
                    nativeHostRunning
                      ? 'bg-slate-800 hover:bg-slate-700 border border-white/15 text-slate-200'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                >
                  {nativeHostRunning ? 'Stop Local Host' : 'Host on This Android'}
                </button>
              )}
            </div>
          )}

          {nativeHostError && (
            <div className="text-xs text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg px-3 py-2">
              {nativeHostError}
            </div>
          )}

          {isOldAndroidApk && !nativeHostAvailable && !connected && (
            <div className="text-xs text-amber-200 bg-amber-950/55 border border-amber-500/40 rounded-lg px-3 py-2">
              Enter your host PC IP below (e.g. <span className="font-mono">192.168.1.42:3000</span>). Rebuild with the latest <strong>Android Builder (.zip)</strong> to enable automatic Wi-Fi discovery and phone hosting.
            </div>
          )}

          {autoConnectNotice && !roomCode && (
            <div className="text-xs text-emerald-200 bg-emerald-950/50 border border-emerald-500/35 rounded-lg px-3 py-2 flex items-center gap-2">
              <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>{autoConnectNotice}</span>
            </div>
          )}

          {!connected && (
            <div className="text-sm text-amber-300 bg-amber-950/50 border border-amber-500/30 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
              <span>
                Connecting to Wi-Fi game server{serverHost ? ` (${serverHost})` : ''}...
              </span>
              {onRetryConnect && (
                <button
                  type="button"
                  onClick={onRetryConnect}
                  className="px-2.5 py-1 rounded bg-amber-600/80 hover:bg-amber-500 text-white text-xs font-semibold hud-btn shrink-0"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {error && (
            <div className="text-sm text-red-300 bg-red-950/50 border border-red-500/30 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          {voice.voiceError && (
            <div className="text-xs text-amber-200 bg-amber-950/50 border border-amber-500/30 rounded-lg px-3 py-2">
              {voice.voiceError}
            </div>
          )}

          {!roomCode ? (
            /* === SERVER BROWSER VIEW === */
            <div className="space-y-4">
              {/* Always-visible Game Host Server (PC / Android) & Auto-Discovery */}
              <div className="rounded-lg bg-slate-950/75 border border-emerald-500/30 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="mp-host-ip"
                    className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5"
                  >
                    <Wifi className="w-3.5 h-3.5" />
                    Game Host Server (PC IP:Port)
                  </label>
                  <div className="flex items-center gap-2">
                    {serverHost && (
                      <button
                        type="button"
                        onClick={() => {
                          setHostInput('');
                          onChangeServerHost('');
                        }}
                        className="text-[11px] text-slate-300 hover:text-white underline underline-offset-2"
                      >
                        Use This Server
                      </button>
                    )}
                    {onScanLan && (
                      <button
                        type="button"
                        onClick={onScanLan}
                        disabled={scanningLan}
                        className="h-7 px-2.5 rounded bg-white/10 hover:bg-white/15 disabled:opacity-50 border border-white/15 text-[11px] font-semibold text-slate-100 flex items-center gap-1 hud-btn"
                      >
                        <RefreshCw className={`w-3 h-3 ${scanningLan ? 'animate-spin' : ''}`} />
                        {scanningLan ? 'Scanning...' : 'Scan Wi-Fi'}
                      </button>
                    )}
                  </div>
                </div>

                <form onSubmit={handleConnectHost} className="flex gap-2">
                  <input
                    id="mp-host-ip"
                    type="text"
                    value={hostInput}
                    onChange={(e) => setHostInput(e.target.value)}
                    placeholder="e.g. 192.168.1.42:3000 (blank = this server)"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="flex-1 h-10 px-3 rounded-lg bg-slate-900 border border-white/15 text-xs font-mono text-white focus:outline-none focus:border-emerald-400"
                  />
                  <button
                    type="submit"
                    className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white hud-btn shrink-0"
                  >
                    Connect
                  </button>
                </form>

                {showGatewayTip && (
                  <div className="text-[11px] text-amber-200 bg-amber-950/45 border border-amber-500/30 rounded px-2.5 py-1.5">
                    Note: <span className="font-mono">{normalizedInput.split(':')[0]}</span> ends in <span className="font-mono">.1/.254</span>, which is often your router. Enter the host PC IP shown by <span className="font-mono">./host-lan.sh</span> instead (unless hosting from a phone hotspot).
                  </div>
                )}

                {discoveredServers.length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-white/10">
                    <div className="text-[11px] text-slate-400">
                      Detected Wi-Fi Game Hosts ({discoveredServers.length}):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {discoveredServers.map((srv) => {
                        const isActive =
                          (srv.isSelf && !serverHost && connected) ||
                          serverHost === srv.address;
                        return (
                          <button
                            key={srv.id}
                            type="button"
                            onClick={() => {
                              const next = srv.isSelf && !nativeHostAvailable ? '' : srv.address;
                              setHostInput(next);
                              onChangeServerHost(next);
                            }}
                            className={`px-2.5 py-1.5 rounded-md border text-[11px] flex items-center gap-2 hud-btn ${
                              isActive
                                ? 'bg-emerald-900/60 border-emerald-400/50 text-emerald-100'
                                : 'bg-slate-900/90 border-sky-400/35 text-slate-100 hover:bg-slate-800'
                            }`}
                          >
                            <span className="font-semibold truncate max-w-[140px]">
                              {srv.name}
                              {srv.isSelf ? ' (This host)' : ''}
                            </span>
                            <span className="font-mono text-sky-300">{srv.address}</span>
                            {srv.rooms > 0 && (
                              <span className="font-mono text-amber-300">
                                {srv.rooms} {srv.rooms === 1 ? 'room' : 'rooms'}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {lanUrls.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300 pt-0.5">
                    <span>This host on Wi-Fi:</span>
                    {lanUrls.map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => handleCopy(u)}
                        className="font-mono text-sky-300 bg-sky-950/50 border border-sky-400/30 px-2 py-0.5 rounded hover:bg-sky-900/60"
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="mp-name" className="block text-xs font-medium text-slate-300 mb-1">
                    Username
                  </label>
                  <input
                    id="mp-name"
                    type="text"
                    maxLength={18}
                    value={name}
                    onChange={(e) => handleSaveName(e.target.value)}
                    className="w-full h-11 px-3 rounded-lg bg-slate-950/80 border border-white/15 text-sm text-white focus:outline-none focus:border-sky-400"
                    placeholder="Enter your username"
                  />
                </div>
                <div>
                  <label htmlFor="mp-map" className="block text-xs font-medium text-slate-300 mb-1">
                    Map for Hosting
                  </label>
                  <select
                    id="mp-map"
                    value={hostMapId}
                    onChange={(e) => setHostMapId(e.target.value)}
                    className="w-full h-11 px-3 rounded-lg bg-slate-950/80 border border-white/15 text-sm text-white focus:outline-none focus:border-sky-400"
                  >
                    {allMaps.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} (up to {Math.min(8, m.players)} players)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={!connected}
                  onClick={() => onCreateRoom(name, hostMapId)}
                  className="h-11 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-sm font-semibold text-white hud-btn"
                >
                  Host New Game
                </button>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={4}
                    aria-label="Room code"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="CODE"
                    className="w-full h-11 px-2.5 rounded-lg bg-slate-950/80 border border-white/15 text-sm font-mono uppercase tracking-widest text-center text-white focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    disabled={!connected || joinCode.trim().length < 3}
                    onClick={() => onJoinRoom(joinCode.trim(), name)}
                    className="h-11 px-4 rounded-lg bg-slate-700 hover:bg-slate-600 disabled:opacity-40 text-sm font-semibold text-white hud-btn shrink-0"
                  >
                    Join Code
                  </button>
                </div>
              </div>

              {/* Dynamic Hosted Games List */}
              <div className="pt-2 border-t border-white/10">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold tracking-wide text-slate-300 uppercase">
                    Hosted Games on Wi-Fi ({openRooms.length})
                  </span>
                  <button
                    type="button"
                    onClick={onRefreshRooms}
                    className="text-xs text-sky-400 hover:text-sky-300 flex items-center gap-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh
                  </button>
                </div>

                {openRooms.length === 0 ? (
                  <p className="text-xs text-slate-400 py-5 text-center rounded-lg bg-white/5 border border-white/5">
                    No games hosted on the Wi-Fi network yet. Click Host New Game to start a lobby.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {openRooms.map((r) => {
                      const canJoin = r.status === 'waiting' && r.activeCount < r.maxPlayers;
                      return (
                        <div
                          key={r.code}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-white/5 border border-white/10 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="font-mono font-bold text-amber-300">{r.code}</span>
                            <span className="font-semibold text-white">{r.hostName}</span>
                            <span className="text-slate-300">{r.mapName}</span>
                            <span className="font-mono text-sky-300 tabular-nums">
                              {r.humanCount}/{r.maxPlayers} humans
                            </span>
                            <span className="font-mono text-slate-400 tabular-nums">
                              Up {formatLobbyUptime(r.createdAt, nowMs)}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={!canJoin}
                            onClick={() => onJoinRoom(r.code, name)}
                            className="px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-semibold hud-btn"
                          >
                            {r.status !== 'waiting'
                              ? 'In Game'
                              : canJoin
                                ? 'Join'
                                : 'Full'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* === ACTIVE LOBBY VIEW (SLOTS + CHAT + VOICE) === */
            <div className="grid lg:grid-cols-[1.15fr_0.95fr] gap-4">
              {/* Left Column: Map & Slots */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-slate-950/80 border border-sky-400/30">
                  <div className="flex items-center gap-3">
                    <div>
                      <div className="text-[11px] text-slate-400">Room Code</div>
                      <div className="text-2xl font-mono font-bold tracking-[0.2em] text-amber-300 tabular-nums">
                        {roomCode}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(roomCode)}
                      className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1.5 hud-btn"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <div className="flex-1 min-w-[160px] max-w-[230px]">
                    <label htmlFor="lobby-map-select" className="sr-only">
                      Map
                    </label>
                    <select
                      id="lobby-map-select"
                      disabled={!isHost}
                      value={roomMapId}
                      onChange={(e) => onSetMap(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white disabled:opacity-75 focus:outline-none focus:border-sky-400"
                    >
                      {allMaps.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({Math.min(8, m.players)}P)
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {nativeHostRunning && lanUrls.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-950/45 border border-emerald-500/30 text-[11px] text-emerald-200">
                    <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Wi-Fi Join URL:</span>
                    {lanUrls.map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => handleCopy(u)}
                        className="font-mono bg-emerald-900/60 border border-emerald-400/40 px-2 py-0.5 rounded hover:bg-emerald-800/70"
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                )}

                {/* Slot List (dynamically 2..8 based on map) */}
                <div className="space-y-1.5 max-h-[310px] overflow-y-auto pr-1">
                  {lobbySlots.map((slot) => {
                    const col = getFactionColors(slot.slot);
                    const isSelf = slot.clientId !== null && slot.clientId === myClientId;
                    const isOtherHuman = slot.mode === 'human' && slot.clientId !== null && !isSelf;
                    const isMuted = slot.clientId ? voice.mutedPeers.has(slot.clientId) : false;

                    return (
                      <div
                        key={slot.slot}
                        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${
                          slot.mode === 'closed'
                            ? 'bg-slate-950/40 border-white/5 opacity-60'
                            : 'bg-white/5 border-white/10'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-sm shrink-0"
                            style={{ background: col.main }}
                          />
                          <span className="font-mono text-slate-400">#{slot.slot + 1}</span>
                          <span className="font-semibold text-white truncate">
                            {slot.name}
                          </span>
                          {slot.isHost && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/30">
                              HOST
                            </span>
                          )}
                          {isSelf && !slot.isHost && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-400/30">
                              YOU
                            </span>
                          )}
                          {isSelf && voice.voiceEnabled && (
                            <Mic
                              className={`w-3.5 h-3.5 ${
                                voice.speakingSelf ? 'text-emerald-400 animate-pulse' : 'text-sky-300'
                              }`}
                            />
                          )}
                          {isOtherHuman && slot.voiceEnabled && (
                            <button
                              type="button"
                              onClick={() => voice.toggleMutePeer(slot.clientId!)}
                              aria-label={isMuted ? `Unmute ${slot.name}` : `Mute ${slot.name}`}
                              className={`px-2 py-0.5 rounded flex items-center gap-1 border text-[11px] font-semibold hud-btn ${
                                isMuted
                                  ? 'bg-rose-950/60 border-rose-500/40 text-rose-300'
                                  : 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                              }`}
                            >
                              {isMuted ? (
                                <>
                                  <VolumeX className="w-3.5 h-3.5" />
                                  Muted
                                </>
                              ) : (
                                <>
                                  <Volume2 className="w-3.5 h-3.5" />
                                  Mute
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        {/* Host Controls for Non-Host Slots */}
                        {isHost && !slot.isHost ? (
                          <div className="flex items-center gap-1.5">
                            <select
                              aria-label={`Slot ${slot.slot + 1} type`}
                              value={slot.mode === 'human' ? 'open' : slot.mode}
                              onChange={(e) => {
                                const val = e.target.value as Exclude<LobbySlotMode, 'human'>;
                                onUpdateSlot(slot.slot, val, slot.aiDifficulty);
                              }}
                              className="h-7 px-2 rounded bg-slate-900 border border-white/15 text-[11px] text-white"
                            >
                              <option value="open">
                                {slot.mode === 'human' ? 'Kick / Open' : 'Open (Human)'}
                              </option>
                              <option value="ai">AI Agent</option>
                              <option value="closed">Closed</option>
                            </select>
                            {slot.mode === 'ai' && (
                              <select
                                aria-label={`Slot ${slot.slot + 1} AI difficulty`}
                                value={slot.aiDifficulty}
                                onChange={(e) =>
                                  onUpdateSlot(slot.slot, 'ai', e.target.value as Difficulty)
                                }
                                className="h-7 px-2 rounded bg-slate-900 border border-amber-400/30 text-[11px] text-amber-200"
                              >
                                <option value="easy">Easy</option>
                                <option value="normal">Normal</option>
                                <option value="hard">Hard</option>
                              </select>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 uppercase font-medium">
                            {slot.mode === 'human'
                              ? 'Human'
                              : slot.mode === 'ai'
                                ? `AI · ${slot.aiDifficulty}`
                                : slot.mode}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Action Bar */}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onLeaveRoom}
                    className="h-10 px-3.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/30 text-xs font-semibold text-rose-200 hud-btn"
                  >
                    {isHost ? 'Cancel Lobby' : 'Leave Lobby'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void voice.toggleVoice();
                    }}
                    className={`h-10 px-3.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 hud-btn ${
                      voice.voiceEnabled
                        ? 'bg-emerald-600/80 hover:bg-emerald-500 border-emerald-400/50 text-white'
                        : 'bg-white/10 hover:bg-white/15 border-white/15 text-slate-200'
                    }`}
                  >
                    {voice.voiceEnabled ? (
                      <>
                        <Mic className="w-4 h-4" />
                        Voice On
                      </>
                    ) : (
                      <>
                        <MicOff className="w-4 h-4" />
                        Enable Voice
                      </>
                    )}
                  </button>

                  {isHost ? (
                    <button
                      type="button"
                      disabled={!canStart}
                      onClick={() => {
                        voice.stopAllVoice();
                        onStartMatch();
                      }}
                      className="flex-1 min-w-[140px] h-10 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-xs font-bold text-white flex items-center justify-center gap-1.5 hud-btn"
                    >
                      <Play className="w-4 h-4" />
                      {canStart ? `Start Game (${stats.activeCount} Players)` : 'Need 2+ Players'}
                    </button>
                  ) : (
                    <div className="flex-1 min-w-[140px] h-10 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-xs text-slate-300">
                      Waiting for host to start...
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Live Lobby Chatroom */}
              <div className="flex flex-col rounded-lg bg-slate-950/75 border border-white/10 overflow-hidden h-[360px] lg:h-[405px]">
                <div className="px-3 py-2 border-b border-white/10 text-xs font-semibold tracking-wide text-slate-300 uppercase flex items-center justify-between">
                  <span>Lobby Chat</span>
                  <span className="font-mono text-[11px] text-slate-400">
                    {stats.humanCount} human · {stats.aiCount} AI
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-1.5 text-xs">
                  {chatLog.map((entry) => {
                    if (entry.kind === 'join') {
                      return (
                        <div key={entry.id} className="font-bold text-amber-300">
                          {entry.text}
                        </div>
                      );
                    }
                    if (entry.kind === 'leave') {
                      return (
                        <div key={entry.id} className="font-bold text-rose-400">
                          {entry.text}
                        </div>
                      );
                    }
                    if (entry.kind === 'system') {
                      return (
                        <div key={entry.id} className="font-bold text-sky-300">
                          {entry.text}
                        </div>
                      );
                    }
                    const col =
                      entry.senderSlot !== undefined ? getFactionColors(entry.senderSlot).text : '#93c5fd';
                    return (
                      <div key={entry.id} className="text-slate-100 break-words leading-relaxed">
                        <span className="font-semibold" style={{ color: col }}>
                          {entry.sender ?? 'Player'}
                        </span>
                        <span className="text-slate-400"> : </span>
                        <span>{entry.text}</span>
                      </div>
                    );
                  })}
                  <div ref={chatEndRef} />
                </div>

                <form
                  onSubmit={handleSubmitChat}
                  className="p-2 border-t border-white/10 flex items-center gap-1.5 bg-slate-900/70"
                >
                  <input
                    type="text"
                    maxLength={240}
                    aria-label="Lobby chat message"
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    placeholder="Type a message..."
                    className="flex-1 h-9 px-2.5 rounded-md bg-slate-950 border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="submit"
                    disabled={!chatText.trim()}
                    className="h-9 px-3 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1 hud-btn shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
