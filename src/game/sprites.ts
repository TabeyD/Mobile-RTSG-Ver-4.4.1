import commandBaseUrl from '../assets/images/sprite_command_base_1798089187762.jpg';
import factoryUrl from '../assets/images/sprite_vehicle_factory_1798089186162.jpg';
import tankUrl from '../assets/images/sprite_assault_tank_1798089187607.jpg';
import buggyUrl from '../assets/images/sprite_recon_buggy_1798089187736.jpg';
import siegeUrl from '../assets/images/siege_walker_mobile_v3_1798315348161.jpg';
import siegeDeployedUrl from '../assets/images/sprite_siege_deployed_1798091531736.jpg';
import workerUrl from '../assets/images/sprite_worker_rover_1798089188260.jpg';
import truckUrl from '../assets/images/sprite_transport_truck_top_1798091550626.jpg';
import researchUrl from '../assets/images/sprite_research_center_1798091532156.jpg';
import satUrl from '../assets/images/sprite_sat_facility_1798091533213.jpg';
import depotUrl from '../assets/images/sprite_supply_depot_top_1798093228555.jpg';
import heliportUrl from '../assets/images/sprite_heliport_top_1798102797933.jpg';
import droneUrl from '../assets/images/sprite_recon_drone_top_1798102797536.jpg';
import transportUrl from '../assets/images/sprite_transport_ship_top_1798309544125.jpg';
import oreFullUrl from '../assets/images/ore_mine_full_1798134505652.jpg';
import oreMidUrl from '../assets/images/ore_mine_mid_1798134506324.jpg';
import oreLowUrl from '../assets/images/ore_mine_low_1798134507126.jpg';
import oreEmptyUrl from '../assets/images/ore_mine_empty_1798134509203.jpg';
import treeOakUrl from '../assets/images/tree_canopy_oak_1798134508464.jpg';
import treePineUrl from '../assets/images/tree_canopy_pine_1798134509109.jpg';
import gasGeyserUrl from '../assets/images/gas_geyser_vent_1798315290194.jpg';
import turretUrl from '../assets/images/sprite_defense_turret_v2_1798473488820.jpg';
import aaUrl from '../assets/images/sprite_aa_battery_v2_1798473489196.jpg';
import advResearchUrl from '../assets/images/sprite_adv_research_v2_1798473488380.jpg';
import type { FactionId } from './types';

export type SpriteKey =
  | 'command'
  | 'factory'
  | 'depot'
  | 'research'
  | 'advResearch'
  | 'sat'
  | 'heliport'
  | 'turret'
  | 'aa'
  | 'tank'
  | 'buggy'
  | 'siege'
  | 'siegeDeployed'
  | 'worker'
  | 'truck'
  | 'drone'
  | 'transport';

export type EnvSpriteKey =
  | 'oreFull'
  | 'oreMid'
  | 'oreLow'
  | 'oreEmpty'
  | 'treeOak'
  | 'treePine'
  | 'treeSageOak'
  | 'treeCypress'
  | 'gasGeyser';

interface SpriteSpec {
  url: string;
  rotate180?: boolean;
  targetMaxDim: number;
}

const SPRITE_SPECS: Record<SpriteKey, SpriteSpec> = {
  command: { url: commandBaseUrl, targetMaxDim: 320 },
  factory: { url: factoryUrl, targetMaxDim: 256 },
  depot: { url: depotUrl, targetMaxDim: 224 },
  research: { url: researchUrl, targetMaxDim: 256 },
  advResearch: { url: advResearchUrl, targetMaxDim: 256 },
  sat: { url: satUrl, targetMaxDim: 256 },
  heliport: { url: heliportUrl, targetMaxDim: 256 },
  turret: { url: turretUrl, targetMaxDim: 224 },
  aa: { url: aaUrl, targetMaxDim: 224 },
  // Tank sprite generated with headlights on left & twin exhausts on right; rotate so nose faces +X
  tank: { url: tankUrl, rotate180: true, targetMaxDim: 192 },
  buggy: { url: buggyUrl, targetMaxDim: 160 },
  siege: { url: siegeUrl, targetMaxDim: 192 },
  siegeDeployed: { url: siegeDeployedUrl, targetMaxDim: 224 },
  worker: { url: workerUrl, targetMaxDim: 160 },
  truck: { url: truckUrl, targetMaxDim: 192 },
  drone: { url: droneUrl, targetMaxDim: 160 },
  transport: { url: transportUrl, targetMaxDim: 256 },
};

interface EnvSpriteSpec {
  url: string;
  targetMaxDim: number;
  tint?: { r: number; g: number; b: number; strength: number };
}

const ENV_SPRITE_SPECS: Record<EnvSpriteKey, EnvSpriteSpec> = {
  oreFull: { url: oreFullUrl, targetMaxDim: 256 },
  oreMid: { url: oreMidUrl, targetMaxDim: 256 },
  oreLow: { url: oreLowUrl, targetMaxDim: 256 },
  oreEmpty: { url: oreEmptyUrl, targetMaxDim: 256 },
  treeOak: { url: treeOakUrl, targetMaxDim: 288 },
  treePine: { url: treePineUrl, targetMaxDim: 288 },
  treeSageOak: { url: treeOakUrl, targetMaxDim: 288, tint: { r: 176, g: 158, b: 84, strength: 0.28 } },
  treeCypress: { url: treePineUrl, targetMaxDim: 288, tint: { r: 42, g: 92, b: 78, strength: 0.3 } },
  gasGeyser: { url: gasGeyserUrl, targetMaxDim: 288 },
};

export interface SpritePair {
  blue: HTMLCanvasElement;
  crimson: HTMLCanvasElement;
  flash: HTMLCanvasElement;
  iconBlueUrl: string;
  iconCrimsonUrl: string;
  aspect: number; // width / height
}

export interface EnvSprite {
  canvas: HTMLCanvasElement;
  aspect: number;
}

function makeIconDataUrl(source: HTMLCanvasElement): string {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const scale = Math.min((size - 6) / source.width, (size - 6) / source.height);
  const dw = source.width * scale;
  const dh = source.height * scale;
  ctx.drawImage(source, (size - dw) / 2, (size - dh) / 2, dw, dh);
  return c.toDataURL('image/png');
}

function chromaKeyMagenta(
  img: HTMLImageElement,
  rotate180: boolean,
  targetMaxDim: number,
  envMode = false
): { canvas: HTMLCanvasElement; aspect: number } {
  const srcSize = 512;
  const work = document.createElement('canvas');
  work.width = srcSize;
  work.height = srcSize;
  const wctx = work.getContext('2d');
  if (!wctx) {
    return { canvas: work, aspect: 1 };
  }

  wctx.save();
  if (rotate180) {
    wctx.translate(srcSize / 2, srcSize / 2);
    wctx.rotate(Math.PI);
    wctx.drawImage(img, -srcSize / 2, -srcSize / 2, srcSize, srcSize);
  } else {
    wctx.drawImage(img, 0, 0, srcSize, srcSize);
  }
  wctx.restore();

  const imgData = wctx.getImageData(0, 0, srcSize, srcSize);
  const d = imgData.data;

  let minX = srcSize;
  let minY = srcSize;
  let maxX = 0;
  let maxY = 0;

  const hardCut = envMode ? 88 : 105;
  const softStart = envMode ? 24 : 36;

  for (let y = 0; y < srcSize; y++) {
    for (let x = 0; x < srcSize; x++) {
      const i = (y * srcSize + x) * 4;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];

      const magentaScore = Math.min(r, b) - g;
      if (magentaScore >= hardCut && r > 110 && b > 110) {
        d[i + 3] = 0;
        continue;
      }

      if (magentaScore > softStart && r > 78 && b > 78) {
        const t = Math.min(1, (magentaScore - softStart) / (hardCut - softStart));
        const alpha = Math.round((1 - t) * 255);
        d[i + 3] = alpha;
        // Neutralize pink/magenta fringe into subtle neutral-dark edge tone
        const neutral = envMode
          ? Math.min(255, Math.round(g * 0.92 + 12))
          : Math.min(255, Math.round(g * 1.15 + Math.min(r, b) * 0.25));
        d[i] = Math.min(r, Math.round(r * (1 - t) + neutral * t));
        d[i + 2] = Math.min(b, Math.round(b * (1 - t) + neutral * t));
        if (alpha > 36) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      } else {
        if (!envMode && r > g + 26 && b > g + 26 && Math.abs(r - b) < 42) {
          const cap = g + 22;
          d[i] = Math.min(r, cap);
          d[i + 2] = Math.min(b, cap);
        } else if (envMode && magentaScore > 12 && r > 50 && b > 50 && Math.abs(r - b) < 55) {
          // Kill subtle JPEG purple bleed inside dark leaf/rock edges
          const cap = Math.max(0, g + 8);
          d[i] = Math.min(r, cap);
          d[i + 2] = Math.min(b, cap);
        }
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  wctx.putImageData(imgData, 0, 0);

  if (maxX <= minX || maxY <= minY) {
    minX = 0;
    minY = 0;
    maxX = srcSize - 1;
    maxY = srcSize - 1;
  }

  const pad = 4;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(srcSize - 1, maxX + pad);
  maxY = Math.min(srcSize - 1, maxY + pad);

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const aspect = cropW / cropH;
  const scale = Math.min(1, targetMaxDim / Math.max(cropW, cropH));
  const outW = Math.max(16, Math.round(cropW * scale));
  const outH = Math.max(16, Math.round(cropH * scale));

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d')!;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(work, minX, minY, cropW, cropH, 0, 0, outW, outH);

  return { canvas: out, aspect };
}

function chromaKeyAndCrop(img: HTMLImageElement, spec: SpriteSpec): SpritePair {
  const { canvas: blue, aspect } = chromaKeyMagenta(img, Boolean(spec.rotate180), spec.targetMaxDim, false);
  const outW = blue.width;
  const outH = blue.height;

  // Crimson faction canvas (recolor cobalt-blue trim plates to rich crimson red)
  const crimson = document.createElement('canvas');
  crimson.width = outW;
  crimson.height = outH;
  const cctx = crimson.getContext('2d')!;
  cctx.drawImage(blue, 0, 0);
  const cData = cctx.getImageData(0, 0, outW, outH);
  const cd = cData.data;
  for (let i = 0; i < cd.length; i += 4) {
    if (cd[i + 3] === 0) continue;
    const r = cd[i];
    const g = cd[i + 1];
    const b = cd[i + 2];
    const blueExcess = b - Math.max(r, g * 0.92);
    if (blueExcess > 18 && b > r + 20) {
      const strength = Math.min(1, (blueExcess - 18) / 48);
      const targetR = Math.min(255, Math.round(b * 1.04 + 12));
      const targetG = Math.round(Math.min(g, r + 18) * 0.58);
      const targetB = Math.round(r * 0.52 + 12);
      cd[i] = Math.round(r * (1 - strength) + targetR * strength);
      cd[i + 1] = Math.round(g * (1 - strength) + targetG * strength);
      cd[i + 2] = Math.round(b * (1 - strength) + targetB * strength);
    }
  }
  cctx.putImageData(cData, 0, 0);

  // Crisp white hit-flash silhouette canvas
  const flash = document.createElement('canvas');
  flash.width = outW;
  flash.height = outH;
  const fctx = flash.getContext('2d')!;
  fctx.drawImage(blue, 0, 0);
  fctx.globalCompositeOperation = 'source-in';
  fctx.fillStyle = '#ffffff';
  fctx.fillRect(0, 0, outW, outH);

  return {
    blue,
    crimson,
    flash,
    iconBlueUrl: makeIconDataUrl(blue),
    iconCrimsonUrl: makeIconDataUrl(crimson),
    aspect,
  };
}

function applyFoliageTint(
  source: HTMLCanvasElement,
  tint: { r: number; g: number; b: number; strength: number }
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = source.width;
  c.height = source.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(source, 0, 0);
  const imgData = ctx.getImageData(0, 0, c.width, c.height);
  const d = imgData.data;
  const s = tint.strength;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
    // Preserve warm/cool shading contrast while shifting foliage species hue naturally
    const tr = tint.r * (0.42 + lum * 0.96);
    const tg = tint.g * (0.42 + lum * 0.96);
    const tb = tint.b * (0.42 + lum * 0.96);
    d[i] = Math.max(0, Math.min(255, Math.round(d[i] * (1 - s) + tr * s)));
    d[i + 1] = Math.max(0, Math.min(255, Math.round(d[i + 1] * (1 - s) + tg * s)));
    d[i + 2] = Math.max(0, Math.min(255, Math.round(d[i + 2] * (1 - s) + tb * s)));
  }
  ctx.putImageData(imgData, 0, 0);
  return c;
}

class SpriteBank {
  private sprites: Partial<Record<SpriteKey, SpritePair>> = {};
  private envSprites: Partial<Record<EnvSpriteKey, EnvSprite>> = {};
  private started = false;
  private listeners = new Set<() => void>();
  private version = 0;

  preload(): void {
    if (this.started || typeof Image === 'undefined') return;
    this.started = true;
    (Object.keys(SPRITE_SPECS) as SpriteKey[]).forEach((key) => {
      const spec = SPRITE_SPECS[key];
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        try {
          this.sprites[key] = chromaKeyAndCrop(img, spec);
          this.version++;
          this.listeners.forEach((cb) => cb());
        } catch {
          // Graceful fallback to procedural 3D Canvas2D models
        }
      };
      img.src = spec.url;
    });

    // Deduplicate base environment image loads (oak & pine reused for tinted variants)
    const loadEnv = (url: string, keys: EnvSpriteKey[]) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        try {
          const base = chromaKeyMagenta(img, false, 288, true);
          for (const k of keys) {
            const spec = ENV_SPRITE_SPECS[k];
            const canvas = spec.tint ? applyFoliageTint(base.canvas, spec.tint) : base.canvas;
            this.envSprites[k] = { canvas, aspect: base.aspect };
          }
          this.version++;
          this.listeners.forEach((cb) => cb());
        } catch {
          // Graceful procedural fallback
        }
      };
      img.src = url;
    };

    loadEnv(oreFullUrl, ['oreFull']);
    loadEnv(oreMidUrl, ['oreMid']);
    loadEnv(oreLowUrl, ['oreLow']);
    loadEnv(oreEmptyUrl, ['oreEmpty']);
    loadEnv(treeOakUrl, ['treeOak', 'treeSageOak']);
    loadEnv(treePineUrl, ['treePine', 'treeCypress']);
    loadEnv(gasGeyserUrl, ['gasGeyser']);
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  getVersion(): number {
    return this.version;
  }

  get(key: SpriteKey, faction: FactionId): { canvas: HTMLCanvasElement; flash: HTMLCanvasElement; aspect: number } | null {
    const pair = this.sprites[key];
    if (!pair) return null;
    return {
      canvas: faction === 0 ? pair.blue : pair.crimson,
      flash: pair.flash,
      aspect: pair.aspect,
    };
  }

  getEnv(key: EnvSpriteKey): EnvSprite | null {
    return this.envSprites[key] ?? null;
  }

  getIconUrl(key: SpriteKey, faction: FactionId = 0): string | null {
    const pair = this.sprites[key];
    if (!pair) return null;
    return (faction === 0 ? pair.iconBlueUrl : pair.iconCrimsonUrl) || null;
  }
}

export const spriteBank = new SpriteBank();
