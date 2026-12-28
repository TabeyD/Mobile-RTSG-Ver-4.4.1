import {
  DiscoveredLanServer,
  sanitizeLanServers,
  sanitizeLanUrls,
} from './networkUtils';

export interface NativeLanHostInfo {
  running: boolean;
  port: number;
  wsUrl: string;
  lanUrls: string[];
  error?: string;
}

interface LanHostPluginApi {
  startServer(opts?: { port?: number }): Promise<NativeLanHostInfo>;
  stopServer(): Promise<{ running: boolean }>;
  getInfo(): Promise<NativeLanHostInfo>;
  discoverLanServers?(opts?: { timeoutMs?: number }): Promise<{ servers?: unknown }>;
  requestAudioPermission(): Promise<{ granted: boolean }>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    LanHost?: LanHostPluginApi;
  };
}

function getLanHostPlugin(): LanHostPluginApi | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins?.LanHost ?? null;
}

export function isNativeLanHostAvailable(): boolean {
  return getLanHostPlugin() !== null;
}

export function isNativeDiscoveryAvailable(): boolean {
  return typeof getLanHostPlugin()?.discoverLanServers === 'function';
}

export function isNativeAndroidPlatform(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return Boolean(cap?.isNativePlatform?.() && cap.getPlatform?.() === 'android');
}

export async function startNativeLanHost(port: number = 3000): Promise<NativeLanHostInfo | null> {
  const plugin = getLanHostPlugin();
  if (!plugin) return null;
  const res = await plugin.startServer({ port });
  return {
    running: Boolean(res?.running),
    port: Number(res?.port) || port,
    wsUrl: typeof res?.wsUrl === 'string' && res.wsUrl ? res.wsUrl : `ws://127.0.0.1:${port}/ws`,
    lanUrls: sanitizeLanUrls(res?.lanUrls),
    error: typeof res?.error === 'string' ? res.error : undefined,
  };
}

export async function stopNativeLanHost(): Promise<void> {
  const plugin = getLanHostPlugin();
  if (!plugin) return;
  try {
    await plugin.stopServer();
  } catch {
    // ignore stop errors
  }
}

export async function getNativeLanHostInfo(): Promise<NativeLanHostInfo | null> {
  const plugin = getLanHostPlugin();
  if (!plugin) return null;
  try {
    const res = await plugin.getInfo();
    return {
      running: Boolean(res?.running),
      port: Number(res?.port) || 3000,
      wsUrl: typeof res?.wsUrl === 'string' && res.wsUrl ? res.wsUrl : 'ws://127.0.0.1:3000/ws',
      lanUrls: sanitizeLanUrls(res?.lanUrls),
    };
  } catch {
    return null;
  }
}

export async function discoverNativeLanServers(timeoutMs: number = 1400): Promise<DiscoveredLanServer[]> {
  const plugin = getLanHostPlugin();
  if (!plugin?.discoverLanServers) return [];
  try {
    const res = await plugin.discoverLanServers({ timeoutMs });
    return sanitizeLanServers(res?.servers);
  } catch {
    return [];
  }
}

export async function requestNativeMicPermission(): Promise<boolean> {
  const plugin = getLanHostPlugin();
  if (!plugin) return true;
  try {
    const res = await plugin.requestAudioPermission();
    return Boolean(res?.granted);
  } catch {
    return true;
  }
}
