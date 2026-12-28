import {
  AA_RELOAD_TIME,
  BUILDING_SPECS,
  Building,
  BuildingKind,
  CC_MIN_RESOURCE_DIST,
  CC_VISION_RADIUS,
  FactionId,
  FxEvent,
  GameState,
  GRID_SIZE,
  ResourceNode,
  SAT_SCAN_COOLDOWN,
  SELECTION_COLORS,
  SIEGE_SIGHT_MULT,
  SIEGE_TRANSFORM_TIME,
  TARGET_LOCK_ARC_SCALE,
  TARGET_LOCK_ARC_SPAN,
  TARGET_LOCK_CIRCLE_SCALE,
  TARGET_LOCK_MAX_ALPHA,
  TARGET_LOCK_SPIN_SEC,
  TARGET_LOCK_TOTAL_SEC,
  TERRAIN_X_TOTAL_SEC,
  TRANSPORT_CARGO_CAPACITY,
  TREE_COVER_PAD,
  TRUCK_MAX_LOADS,
  TRUCK_TRANSFORM_TIME,
  Tree,
  UNIT_SPECS,
  Unit,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  getFactionColors,
  getHealthColor,
  getTargetLockAngle,
  getTargetLockOpacity,
  getTransportCargoUsed,
} from './types';
import {
  FOG_EXPLORED,
  FOG_VISIBLE,
  FogGrid,
  FogMemory,
  isPointVisible,
} from './fog';
import { EnvSpriteKey, spriteBank } from './sprites';
import { isPointInRiver, isPointOnBridge, isUnitInTreeCover } from './sim';
import { isPointInCliffWall, isPointNearCliffEdge, isPointOnRamp } from './maps/elevation';
import {
  RiverCache,
  ViewRect,
  buildStaticTerrain,
  drawAnimatedRiversAndBridges,
  drawUpgradedResourceNode,
} from './terrain';

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface SelectionBox {
  active: boolean;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

export interface BuildPreview {
  kind: BuildingKind;
  worldX: number;
  worldY: number;
  valid: boolean;
}

export interface HoldIndicator {
  x: number;
  y: number;
  radius: number;
  progress: number; // 0..1
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'spark' | 'smoke' | 'ring' | 'text' | 'debris' | 'flash' | 'scorch';
  text?: string;
}

const PARTICLE_POOL_SIZE = 560;

export class RtsRenderer {
  private terrainCanvas: HTMLCanvasElement;
  private fogCanvas: HTMLCanvasElement;
  private fogCtx: CanvasRenderingContext2D | null = null;
  private fogExploredCanvas: HTMLCanvasElement;
  private fogExploredCtx: CanvasRenderingContext2D | null = null;
  private stampedFogKeys: Set<string> = new Set();
  private terrainBuilt = false;
  private terrainMapId = '';
  private riverCache: RiverCache = { samples: [], totalLength: 0, bridges: [] };
  private particles: Particle[] = [];
  private particleCursor = 0;
  private trauma = 0;
  private pingRings: Array<{ x: number; y: number; color: string; life: number; maxLife: number }> = [];
  private targetLocks: Array<{
    targetId?: number;
    targetType: 'unit' | 'building' | 'resource';
    x: number;
    y: number;
    radius: number;
    relation: 'friendly' | 'enemy' | 'neutral';
    life: number;
  }> = [];
  private terrainMarkers: Array<{ x: number; y: number; color: string; life: number }> = [];
  private activePlayerFaction: FactionId = 0;
  private treeAlphaMap: Map<number, number> = new Map();

  constructor() {
    this.terrainCanvas = document.createElement('canvas');
    this.terrainCanvas.width = WORLD_WIDTH;
    this.terrainCanvas.height = WORLD_HEIGHT;
    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = 400;
    this.fogCanvas.height = 400;
    this.fogCtx = this.fogCanvas.getContext('2d');
    this.fogExploredCanvas = document.createElement('canvas');
    this.fogExploredCanvas.width = 100;
    this.fogExploredCanvas.height = 100;
    this.fogExploredCtx = this.fogExploredCanvas.getContext('2d');
    this.resetFog();
    spriteBank.preload();
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        size: 3,
        color: '#fff',
        kind: 'spark',
      });
    }
  }

  resetFog(): void {
    this.stampedFogKeys.clear();
    if (!this.fogExploredCtx) return;
    this.fogExploredCtx.globalCompositeOperation = 'source-over';
    this.fogExploredCtx.fillStyle = '#000000';
    this.fogExploredCtx.fillRect(0, 0, this.fogExploredCanvas.width, this.fogExploredCanvas.height);
  }

  private punchSoftCircle(
    targetCtx: CanvasRenderingContext2D,
    fx: number,
    fy: number,
    fr: number
  ): void {
    const inner = fr * 0.62;
    const grad = targetCtx.createRadialGradient(fx, fy, inner, fx, fy, fr);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    targetCtx.fillStyle = grad;
    targetCtx.beginPath();
    targetCtx.arc(fx, fy, fr, 0, Math.PI * 2);
    targetCtx.fill();
  }

  private ensureTerrain(state: GameState): void {
    if (this.terrainBuilt && this.terrainMapId === state.mapId) return;
    this.terrainBuilt = true;
    this.terrainMapId = state.mapId;
    this.riverCache = buildStaticTerrain(this.terrainCanvas, state);
  }

  private spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    life: number,
    size: number,
    color: string,
    kind: Particle['kind'],
    text?: string
  ): void {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.life = 0;
    p.maxLife = life;
    p.size = size;
    p.color = color;
    p.kind = kind;
    p.text = text;
  }

  ingestEvents(events: FxEvent[]): void {
    for (const ev of events) {
      if (ev.type === 'muzzle') {
        const ang = ev.angle ?? 0;
        const sc = ev.scale ?? 1;
        // Bright layered muzzle flash bloom + directional flare
        this.spawnParticle(
          ev.x + Math.cos(ang) * 4 * sc,
          ev.y + Math.sin(ang) * 4 * sc,
          Math.cos(ang) * 28,
          Math.sin(ang) * 28,
          0.11,
          10 * sc,
          '#fef08a',
          'flash'
        );
        this.spawnParticle(
          ev.x + Math.cos(ang) * 8 * sc,
          ev.y + Math.sin(ang) * 8 * sc,
          Math.cos(ang) * 35,
          Math.sin(ang) * 35,
          0.26,
          6 * sc,
          'rgba(226, 232, 240, 0.42)',
          'smoke'
        );
        for (let i = 0; i < 4; i++) {
          const spread = ang + (Math.random() - 0.5) * 0.68;
          const spd = 85 + Math.random() * 125;
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(spread) * spd,
            Math.sin(spread) * spd,
            0.14 + Math.random() * 0.09,
            2.2 * sc,
            i % 2 === 0 ? '#fef9c3' : '#fb923c',
            'spark'
          );
        }
      } else if (ev.type === 'siegeFire') {
        const ang = ev.angle ?? 0;
        const sc = ev.scale ?? 1.8;
        this.trauma = Math.min(1, this.trauma + 0.16);
        this.spawnParticle(ev.x, ev.y, 0, 0, 0.28, 14 * sc, '#fde68a', 'ring');
        this.spawnParticle(
          ev.x + Math.cos(ang) * 8,
          ev.y + Math.sin(ang) * 8,
          Math.cos(ang) * 32,
          Math.sin(ang) * 32,
          0.18,
          15 * sc,
          '#fff7ed',
          'flash'
        );
        // Backblast / cannon smoke ring
        for (let i = 0; i < 4; i++) {
          const spread = ang + (Math.random() - 0.5) * 1.1;
          const spd = 25 + Math.random() * 65;
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(spread) * spd,
            Math.sin(spread) * spd,
            0.42 + Math.random() * 0.22,
            7 + Math.random() * 5,
            i % 2 === 0 ? 'rgba(203, 213, 225, 0.45)' : 'rgba(100, 116, 139, 0.4)',
            'smoke'
          );
        }
        for (let i = 0; i < 10; i++) {
          const spread = ang + (Math.random() - 0.5) * 0.85;
          const spd = 110 + Math.random() * 190;
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(spread) * spd,
            Math.sin(spread) * spd,
            0.2 + Math.random() * 0.16,
            2.4 + Math.random() * 1.8,
            i % 2 === 0 ? '#fef08a' : '#f97316',
            'spark'
          );
        }
      } else if (ev.type === 'tungstenBurst') {
        const r = ev.scale ?? 68;
        this.trauma = Math.min(1, this.trauma + 0.36);
        // Ground scorch crater mark + supersonic double shockwave
        this.spawnParticle(ev.x, ev.y, 0, 0, 1.35, r * 0.52, 'rgba(20, 18, 16, 0.55)', 'scorch');
        this.spawnParticle(ev.x, ev.y, 0, 0, 0.42, r * 0.46, '#fef08a', 'ring');
        this.spawnParticle(ev.x, ev.y, 0, 0, 0.58, r * 0.72, '#f97316', 'ring');
        // White-hot fireball core bloom
        this.spawnParticle(ev.x, ev.y, 0, 0, 0.24, r * 0.44, '#fff7ed', 'flash');
        this.spawnParticle(ev.x, ev.y, 0, 0, 0.38, r * 0.36, '#fb923c', 'flash');
        // High-velocity sparks & glowing shrapnel streaks
        for (let i = 0; i < 24; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 75 + Math.random() * (r * 3.4);
          const hot = i % 3 === 0 ? '#fef9c3' : i % 3 === 1 ? '#fb923c' : '#ef4444';
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(a) * spd,
            Math.sin(a) * spd,
            0.34 + Math.random() * 0.45,
            2.1 + Math.random() * 2.4,
            hot,
            i % 3 === 0 ? 'spark' : 'debris'
          );
        }
        // Billowing dark smoke plume
        for (let i = 0; i < 9; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 16 + Math.random() * 52;
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(a) * spd,
            Math.sin(a) * spd - 14,
            0.85 + Math.random() * 0.55,
            10 + Math.random() * 10,
            i % 2 === 0 ? 'rgba(68, 64, 60, 0.72)' : 'rgba(28, 25, 23, 0.65)',
            'smoke'
          );
        }
      } else if (ev.type === 'satScan') {
        this.pingRings.push({
          x: ev.x,
          y: ev.y,
          color: '#22d3ee',
          life: 0,
          maxLife: 0.9,
        });
      } else if (ev.type === 'explosion') {
        const sc = ev.scale ?? 1;
        this.trauma = Math.min(1, this.trauma + 0.25 * sc);
        this.spawnParticle(ev.x, ev.y, 0, 0, 0.95, 22 * sc, 'rgba(20, 18, 16, 0.42)', 'scorch');
        this.spawnParticle(ev.x, ev.y, 0, 0, 0.36, 19 * sc, '#fde68a', 'ring');
        this.spawnParticle(ev.x, ev.y, 0, 0, 0.48, 24 * sc, '#f97316', 'ring');
        // Core fireball layers
        this.spawnParticle(ev.x, ev.y, 0, 0, 0.19, 20 * sc, '#ffffff', 'flash');
        this.spawnParticle(ev.x, ev.y, 0, 0, 0.34, 18 * sc, '#f97316', 'flash');
        const count = Math.round(14 * sc);
        for (let i = 0; i < count; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = (55 + Math.random() * 135) * sc;
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(a) * spd,
            Math.sin(a) * spd,
            0.28 + Math.random() * 0.36,
            (2.4 + Math.random() * 3.8) * sc,
            i % 3 === 0 ? '#fef08a' : i % 3 === 1 ? '#f97316' : 'rgba(68, 64, 60, 0.72)',
            i % 3 === 2 ? 'smoke' : i % 2 === 0 ? 'spark' : 'debris'
          );
        }
      } else if (ev.type === 'hit') {
        this.spawnParticle(ev.x, ev.y, 0, 0, 0.12, 8, '#fef08a', 'flash');
        for (let i = 0; i < 5; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 65 + Math.random() * 95;
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(a) * spd,
            Math.sin(a) * spd,
            0.16 + Math.random() * 0.08,
            2.1,
            i % 2 === 0 ? '#fef9c3' : '#f59e0b',
            'spark'
          );
        }
      } else if (ev.type === 'spark') {
        const a = Math.random() * Math.PI * 2;
        this.spawnParticle(
          ev.x,
          ev.y,
          Math.cos(a) * (25 + Math.random() * 45),
          Math.sin(a) * (25 + Math.random() * 45),
          0.22,
          2.6,
          ev.color ?? '#f5c85a',
          'spark'
        );
      } else if ((ev.type === 'oreDrop' || ev.type === 'gasDrop') && ev.text && ev.faction === 0) {
        this.spawnParticle(ev.x, ev.y, 0, -28, 0.95, 13, ev.color ?? '#f5c85a', 'text', ev.text);
      } else if (ev.type === 'orderPing') {
        this.pingRings.push({
          x: ev.x,
          y: ev.y,
          color: ev.color ?? '#38bdf8',
          life: 0,
          maxLife: 0.45,
        });
      } else if (ev.type === 'targetLock') {
        const tType = ev.targetType ?? 'unit';
        const rel = ev.relation ?? 'friendly';
        const rad = ev.radius ?? 22;
        // Replace existing active lock on the exact same entity so repeated clicks restart smoothly
        if (ev.targetId !== undefined) {
          this.targetLocks = this.targetLocks.filter(
            (l) => !(l.targetId === ev.targetId && l.targetType === tType)
          );
        }
        this.targetLocks.push({
          targetId: ev.targetId,
          targetType: tType,
          x: ev.x,
          y: ev.y,
          radius: rad,
          relation: rel,
          life: 0,
        });
      } else if (ev.type === 'terrainX') {
        if (ev.faction === undefined || ev.faction === this.activePlayerFaction) {
          this.terrainMarkers.push({
            x: ev.x,
            y: ev.y,
            color: ev.color ?? '#38bdf8',
            life: 0,
          });
          if (this.terrainMarkers.length > 8) this.terrainMarkers.shift();
        }
      }
    }
  }

  updateParticles(dt: number): void {
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind !== 'text') {
        p.vx *= 0.92;
        p.vy *= 0.92;
      }
    }
    for (let i = this.pingRings.length - 1; i >= 0; i--) {
      this.pingRings[i].life += dt;
      if (this.pingRings[i].life >= this.pingRings[i].maxLife) {
        this.pingRings.splice(i, 1);
      }
    }
    for (let i = this.targetLocks.length - 1; i >= 0; i--) {
      this.targetLocks[i].life += dt;
      if (this.targetLocks[i].life >= TARGET_LOCK_TOTAL_SEC) {
        this.targetLocks.splice(i, 1);
      }
    }
    for (let i = this.terrainMarkers.length - 1; i >= 0; i--) {
      this.terrainMarkers[i].life += dt;
      if (this.terrainMarkers[i].life >= TERRAIN_X_TOTAL_SEC) {
        this.terrainMarkers.splice(i, 1);
      }
    }
  }

  private resolveTargetLocks(state: GameState): void {
    for (const lock of this.targetLocks) {
      if (lock.targetId === undefined) continue;
      if (lock.targetType === 'unit') {
        const u = state.units.find((item) => item.id === lock.targetId);
        if (u) {
          lock.x = u.x;
          lock.y = u.y;
        }
      } else if (lock.targetType === 'building') {
        const b = state.buildings.find((item) => item.id === lock.targetId);
        if (b) {
          lock.x = b.x;
          lock.y = b.y;
        }
      } else {
        const r = state.resources.find((item) => item.id === lock.targetId);
        if (r) {
          lock.x = r.x;
          lock.y = r.y;
        }
      }
    }
  }

  private getTargetLockPalette(relation: 'friendly' | 'enemy' | 'neutral'): { fill: string; arc: string } {
    if (relation === 'enemy') return { fill: '#fca5a5', arc: '#f87171' };
    if (relation === 'neutral') return { fill: '#fde047', arc: '#facc15' };
    return { fill: '#86efac', arc: '#4ade80' };
  }

  private getTargetLockVisualRadius(lock: { targetType: 'unit' | 'building' | 'resource'; radius: number }): number {
    if (lock.targetType === 'building') return lock.radius * 1.14;
    if (lock.targetType === 'unit') return lock.radius * 1.18;
    return lock.radius * 1.1;
  }

  private drawTargetLockArcHalf(
    ctx: CanvasRenderingContext2D,
    lock: { targetType: 'unit' | 'building' | 'resource'; x: number; y: number; radius: number; relation: 'friendly' | 'enemy' | 'neutral'; life: number },
    frontHalf: boolean
  ): void {
    const opacityNorm = getTargetLockOpacity(lock.life) / TARGET_LOCK_MAX_ALPHA;
    if (opacityNorm <= 0.01) return;
    // Fade the orbiting arc out cleanly over 359ms after the 1.25s spin finishes
    const arcAlpha =
      lock.life < 0.08
        ? (lock.life / 0.08) * 0.92
        : lock.life <= TARGET_LOCK_SPIN_SEC
          ? 0.92
          : Math.max(0, opacityNorm * 0.92);
    if (arcAlpha <= 0.01) return;

    const palette = this.getTargetLockPalette(lock.relation);
    const visR = this.getTargetLockVisualRadius(lock);
    const rx = visR * TARGET_LOCK_ARC_SCALE;
    const ry = rx * 0.72;
    const cy = lock.y - visR * 0.1;
    const startAngle = getTargetLockAngle(lock.life);
    const steps = 28;
    const dA = TARGET_LOCK_ARC_SPAN / steps;

    ctx.save();
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      let drawing = false;
      for (let i = 0; i < steps; i++) {
        const a0 = startAngle + i * dA;
        const a1 = a0 + dA;
        const mid = (a0 + a1) * 0.5;
        const isFront = Math.sin(mid) >= 0;
        if (isFront !== frontHalf) {
          drawing = false;
          continue;
        }
        const x0 = lock.x + Math.cos(a0) * rx;
        const y0 = cy + Math.sin(a0) * ry;
        const x1 = lock.x + Math.cos(a1) * rx;
        const y1 = cy + Math.sin(a1) * ry;
        if (!drawing) {
          ctx.moveTo(x0, y0);
          drawing = true;
        }
        ctx.lineTo(x1, y1);
      }
      if (pass === 0) {
        // Dark contrast edge + subtle halo so arc reads clearly on desert & grass
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.76)';
        ctx.globalAlpha = arcAlpha * (frontHalf ? 0.88 : 0.62);
        ctx.lineWidth = Math.max(4.5, Math.min(8, visR * 0.12)) + 2.4;
        ctx.stroke();
      } else {
        ctx.strokeStyle = palette.arc;
        ctx.globalAlpha = arcAlpha * (frontHalf ? 1 : 0.7);
        ctx.lineWidth = Math.max(3.2, Math.min(6.4, visR * 0.085));
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawTargetLockUnder(
    ctx: CanvasRenderingContext2D,
    lock: { targetType: 'unit' | 'building' | 'resource'; x: number; y: number; radius: number; relation: 'friendly' | 'enemy' | 'neutral'; life: number }
  ): void {
    const fillAlpha = getTargetLockOpacity(lock.life);
    if (fillAlpha <= 0.001) return;
    const palette = this.getTargetLockPalette(lock.relation);
    const visR = this.getTargetLockVisualRadius(lock);
    const circleR = visR * TARGET_LOCK_CIRCLE_SCALE;

    ctx.save();
    // 1. Ground colored circle (strictly UNDER target sprite/model): translucent fill + solid black border
    ctx.beginPath();
    ctx.arc(lock.x, lock.y, circleR, 0, Math.PI * 2);
    ctx.globalAlpha = fillAlpha;
    ctx.fillStyle = palette.fill;
    ctx.fill();

    // Solid black ring border scaling smoothly with the fade-in / fade-out envelope
    ctx.globalAlpha = Math.min(0.92, (fillAlpha / TARGET_LOCK_MAX_ALPHA) * 0.92);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(2.2, Math.min(3.8, visR * 0.055));
    ctx.stroke();
    ctx.restore();

    // 2. Back half of the 45% orbiting arc (passes BEHIND target entity)
    this.drawTargetLockArcHalf(ctx, lock, false);
  }

  private drawTargetLockOver(
    ctx: CanvasRenderingContext2D,
    lock: { targetType: 'unit' | 'building' | 'resource'; x: number; y: number; radius: number; relation: 'friendly' | 'enemy' | 'neutral'; life: number }
  ): void {
    this.drawTargetLockArcHalf(ctx, lock, true);
  }

  render(
    ctx: CanvasRenderingContext2D,
    viewportW: number,
    viewportH: number,
    state: GameState,
    camera: Camera,
    selectedUnitIds: Set<number>,
    selectedBuildingId: number | null,
    selectionBox: SelectionBox,
    buildPreview: BuildPreview | null,
    playerFaction: FactionId,
    fog: FogGrid | null = null,
    fogMemory: FogMemory | null = null,
    selectedMemoryId: number | null = null,
    holdIndicator: HoldIndicator | null = null,
    selectedBuildingIds?: Set<number>
  ): void {
    this.activePlayerFaction = playerFaction;
    this.ensureTerrain(state);

    ctx.fillStyle = '#181410';
    ctx.fillRect(0, 0, viewportW, viewportH);

    // Camera shake offset (trauma squared)
    const shakeMag = this.trauma * this.trauma * 9;
    const shakeX = (Math.random() * 2 - 1) * shakeMag;
    const shakeY = (Math.random() * 2 - 1) * shakeMag;

    ctx.save();
    ctx.translate(viewportW / 2 + shakeX, viewportH / 2 + shakeY);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    const viewLeft = Math.max(0, camera.x - viewportW / (2 * camera.zoom) - 16);
    const viewTop = Math.max(0, camera.y - viewportH / (2 * camera.zoom) - 16);
    const viewRight = Math.min(WORLD_WIDTH, camera.x + viewportW / (2 * camera.zoom) + 16);
    const viewBottom = Math.min(WORLD_HEIGHT, camera.y + viewportH / (2 * camera.zoom) + 16);
    const viewRect: ViewRect = { left: viewLeft, top: viewTop, right: viewRight, bottom: viewBottom };

    // 1. Pre-baked terrain & canyon mesas (strictly viewport-cropped for crisp 60fps!)
    if (viewRight > viewLeft && viewBottom > viewTop) {
      ctx.drawImage(
        this.terrainCanvas,
        viewLeft,
        viewTop,
        viewRight - viewLeft,
        viewBottom - viewTop,
        viewLeft,
        viewTop,
        viewRight - viewLeft,
        viewBottom - viewTop
      );
    }

    // 1.2 Animated river currents & shoreline foam + 3D steel truss bridges (visible slice only!)
    this.drawRiversAndBridges(ctx, state, state.time, viewRect);

    // 1.5 Grid-based build mode neon green overlay across visible terrain
    if (buildPreview) {
      this.drawBuildGrid(ctx, state, camera, viewportW, viewportH, buildPreview);
    }

    // Resolve live coordinates for active target-lock command verification effects
    if (this.targetLocks.length > 0) {
      this.resolveTargetLocks(state);
    }

    // 2. Resource nodes (live if visible; frozen last-seen snapshot if explored under fog!)
    for (const lock of this.targetLocks) {
      if (lock.targetType === 'resource') this.drawTargetLockUnder(ctx, lock);
    }
    for (const r of state.resources) {
      if (fog && !isPointVisible(fog, r.x, r.y)) {
        const mem = fogMemory?.get(r.id);
        if (!mem || mem.entityType !== 'resource') continue;
        const snap: ResourceNode = {
          ...r,
          amount: mem.amount ?? r.amount,
          maxAmount: mem.maxAmount ?? r.maxAmount,
        };
        this.drawResource(ctx, snap, state.time, selectedMemoryId === r.id);
      } else {
        this.drawResource(ctx, r, state.time, selectedMemoryId === r.id);
      }
    }
    for (const lock of this.targetLocks) {
      if (lock.targetType === 'resource') this.drawTargetLockOver(ctx, lock);
    }

    // 3. Narrow mostly-opaque path indicators & Rally tactical lines for selected entities
    ctx.save();
    const drawUnitWaypointPath = (u: Unit, stroke: string, endX: number, endY: number) => {
      const pts: Array<{ x: number; y: number }> = [{ x: u.x, y: u.y }];
      if (u.waypoints && u.waypoints.length > 0) {
        for (const wp of u.waypoints) pts.push(wp);
      }
      const last = pts[pts.length - 1];
      if (Math.hypot(endX - last.x, endY - last.y) > 4) {
        pts.push({ x: endX, y: endY });
      }
      if (pts.length < 2) return;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.65;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      ctx.fillStyle = stroke;
      ctx.beginPath();
      ctx.arc(pts[pts.length - 1].x, pts[pts.length - 1].y, 2.8, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const u of state.units) {
      if (!selectedUnitIds.has(u.id)) continue;
      if (u.faction !== playerFaction) continue;
      if (u.order === 'patrol' && u.patrolA && u.patrolB) {
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.78)';
        ctx.lineWidth = 1.65;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(u.patrolA.x, u.patrolA.y);
        ctx.lineTo(u.patrolB.x, u.patrolB.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.beginPath();
        ctx.arc(u.patrolB.x, u.patrolB.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (u.order === 'move') {
        drawUnitWaypointPath(u, 'rgba(56, 189, 248, 0.82)', u.targetX, u.targetY);
      } else if (u.order === 'attackMove') {
        drawUnitWaypointPath(u, 'rgba(248, 113, 113, 0.84)', u.targetX, u.targetY);
      } else if (
        u.order === 'gather' ||
        u.order === 'returnResource' ||
        u.order === 'repair' ||
        u.order === 'build'
      ) {
        const col =
          u.order === 'gather' || u.order === 'returnResource'
            ? 'rgba(250, 204, 21, 0.78)'
            : 'rgba(134, 239, 172, 0.82)';
        drawUnitWaypointPath(u, col, u.targetX, u.targetY);
      } else if (u.order === 'follow' && u.followTargetId !== null) {
        const ft =
          state.units.find((other) => other.id === u.followTargetId) ??
          state.buildings.find((other) => other.id === u.followTargetId);
        if (ft) {
          drawUnitWaypointPath(u, 'rgba(34, 211, 238, 0.82)', ft.x, ft.y);
          ctx.strokeStyle = 'rgba(34, 211, 238, 0.65)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(ft.x, ft.y, ('kind' in ft && ft.kind in UNIT_SPECS ? UNIT_SPECS[ft.kind as keyof typeof UNIT_SPECS].radius : BUILDING_SPECS[ft.kind as BuildingKind].radius) + 8, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    const isBldgSel = (id: number) =>
      id === selectedBuildingId || Boolean(selectedBuildingIds && selectedBuildingIds.has(id));
    for (const sb of state.buildings) {
      if (!isBldgSel(sb.id)) continue;
      if (sb.faction === playerFaction && BUILDING_SPECS[sb.kind].trainable.length > 0) {
        const followUnit =
          sb.rallyTargetUnitId !== null
            ? state.units.find((u) => u.id === sb.rallyTargetUnitId && u.faction === playerFaction)
            : undefined;
        const rColor = followUnit ? 'rgba(34, 211, 238, 0.85)' : 'rgba(56, 189, 248, 0.78)';
        ctx.strokeStyle = rColor;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([7, 6]);
        ctx.beginPath();
        ctx.moveTo(sb.x, sb.y);
        ctx.lineTo(sb.rallyX, sb.rallyY);
        ctx.stroke();
        ctx.setLineDash([]);
        const pulse = 0.65 + Math.sin(state.time * 5) * 0.35;
        if (followUnit) {
          // Pulsing cyan Follow-Rally ring attached to the target unit
          ctx.strokeStyle = `rgba(34, 211, 238, ${0.45 + pulse * 0.5})`;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(followUnit.x, followUnit.y, UNIT_SPECS[followUnit.kind].radius + 10 + pulse * 4, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          // Waving tactical rally flag beacon
          ctx.strokeStyle = `rgba(56, 189, 248, ${0.4 + pulse * 0.45})`;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(sb.rallyX, sb.rallyY, 9 + (1 - pulse) * 5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(sb.rallyX, sb.rallyY, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#e2e8f0';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sb.rallyX, sb.rallyY + 2);
          ctx.lineTo(sb.rallyX, sb.rallyY - 20);
          ctx.stroke();
          const wave = Math.sin(state.time * 7) * 2;
          ctx.fillStyle = '#38bdf8';
          ctx.beginPath();
          ctx.moveTo(sb.rallyX, sb.rallyY - 20);
          ctx.lineTo(sb.rallyX + 14, sb.rallyY - 15 + wave);
          ctx.lineTo(sb.rallyX, sb.rallyY - 10);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    ctx.restore();

    // 4. Order ping rings & Digital "X" terrain verification markers
    for (const ping of this.pingRings) {
      const t = ping.life / ping.maxLife;
      ctx.save();
      ctx.strokeStyle = ping.color;
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ping.x, ping.y, 8 + t * 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    for (const mk of this.terrainMarkers) {
      const t = mk.life / TERRAIN_X_TOTAL_SEC;
      const alpha = t < 0.14 ? t / 0.14 : Math.max(0, 1 - (t - 0.14) / 0.86);
      const scale = t < 0.18 ? 1.45 - (t / 0.18) * 0.45 : 1 + (t - 0.18) * 0.12;
      const arm = 12 * scale;
      const gap = 3.5 * scale;
      ctx.save();
      ctx.translate(mk.x, mk.y);
      ctx.globalAlpha = alpha * 0.96;
      // Subtle dark outline for high contrast on grass, sand, or stone
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.lineWidth = 4.6;
      ctx.lineCap = 'square';
      ctx.beginPath();
      ctx.moveTo(-arm, -arm); ctx.lineTo(-gap, -gap);
      ctx.moveTo(arm, -arm); ctx.lineTo(gap, -gap);
      ctx.moveTo(-arm, arm); ctx.lineTo(-gap, gap);
      ctx.moveTo(arm, arm); ctx.lineTo(gap, gap);
      ctx.stroke();
      // Crisp glowing digital X strokes
      ctx.strokeStyle = mk.color;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-arm, -arm); ctx.lineTo(-gap, -gap);
      ctx.moveTo(arm, -arm); ctx.lineTo(gap, -gap);
      ctx.moveTo(-arm, arm); ctx.lineTo(-gap, gap);
      ctx.moveTo(arm, arm); ctx.lineTo(gap, gap);
      ctx.stroke();
      // Center reticle dot
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 1.8 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 5. Buildings (enemy buildings show frozen last-seen snapshot when under fog!)
    for (const lock of this.targetLocks) {
      if (lock.targetType === 'building') this.drawTargetLockUnder(ctx, lock);
    }
    const drawnEnemyBldgIds = new Set<number>();
    for (const b of state.buildings) {
      if (fog && b.faction !== playerFaction && !isPointVisible(fog, b.x, b.y)) {
        const mem = fogMemory?.get(b.id);
        if (!mem || mem.entityType !== 'building') continue;
        drawnEnemyBldgIds.add(b.id);
        const snap: Building = {
          ...b,
          hp: mem.hp ?? b.hp,
          maxHp: mem.maxHp ?? b.maxHp,
          complete: mem.complete ?? b.complete,
          buildProgress: mem.buildProgress ?? b.buildProgress,
          turretAngle: mem.turretAngle ?? b.turretAngle,
        };
        this.drawBuilding(ctx, snap, selectedMemoryId === b.id, state.time);
      } else {
        this.drawBuilding(
          ctx,
          b,
          isBldgSel(b.id) || selectedMemoryId === b.id,
          state.time
        );
      }
    }
    // Draw remembered enemy buildings that may have been destroyed out of sight until re-scouted
    if (fog && fogMemory) {
      for (const [id, mem] of fogMemory.entries()) {
        if (mem.entityType !== 'building' || drawnEnemyBldgIds.has(id)) continue;
        if (state.buildings.some((b) => b.id === id)) continue;
        if (isPointVisible(fog, mem.x, mem.y)) continue;
        const ghost: Building = {
          id: mem.id,
          faction: mem.faction ?? (playerFaction === 0 ? 1 : 0),
          kind: mem.kind as BuildingKind,
          x: mem.x,
          y: mem.y,
          hp: mem.hp ?? 100,
          maxHp: mem.maxHp ?? 100,
          buildProgress: mem.buildProgress ?? 1,
          complete: mem.complete ?? true,
          rallyX: mem.x,
          rallyY: mem.y,
          rallyTargetUnitId: null,
          queue: [],
          turretAngle: mem.turretAngle ?? 0,
          cooldownTimer: 0,
          hitFlash: 0,
          researchKind: null,
          researchLevel: 0,
          researchProgress: 0,
          researchDuration: 0,
          scanCooldown: 0,
        };
        this.drawBuilding(ctx, ghost, selectedMemoryId === id, state.time);
      }
    }
    for (const lock of this.targetLocks) {
      if (lock.targetType === 'building') this.drawTargetLockOver(ctx, lock);
    }

    // 5.5 Tree ground shadows & trunks (drawn beneath ground units; viewport-culled)
    for (const t of state.trees) {
      const cull = t.radius * 1.9;
      if (t.x + cull < viewLeft || t.x - cull > viewRight || t.y + cull < viewTop || t.y - cull > viewBottom) {
        continue;
      }
      this.drawTreeBase(ctx, t);
    }

    // 6. Ground units (enemy units strictly hidden outside live Fog of War vision!)
    const flyingUnits: Unit[] = [];
    const flyingUnitIds = new Set<number>();
    for (const u of state.units) {
      if (UNIT_SPECS[u.kind].isFlying) flyingUnitIds.add(u.id);
    }
    for (const lock of this.targetLocks) {
      if (lock.targetType === 'unit' && (lock.targetId === undefined || !flyingUnitIds.has(lock.targetId))) {
        this.drawTargetLockUnder(ctx, lock);
      }
    }
    for (const u of state.units) {
      if (fog && u.faction !== playerFaction && !isPointVisible(fog, u.x, u.y)) continue;
      if (UNIT_SPECS[u.kind].isFlying) {
        flyingUnits.push(u);
        continue;
      }
      // Subtle ambient dust puffs behind moving vehicles & smoke on damaged units
      const spd2 = u.vx * u.vx + u.vy * u.vy;
      if (spd2 > 1400 && Math.random() < 0.14) {
        const backX = u.x - Math.cos(u.angle) * (UNIT_SPECS[u.kind].radius * 0.9);
        const backY = u.y - Math.sin(u.angle) * (UNIT_SPECS[u.kind].radius * 0.9);
        this.spawnParticle(
          backX + (Math.random() - 0.5) * 8,
          backY + (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          0.36,
          u.kind === 'buggy' ? 4.2 : 5.5,
          u.kind === 'buggy' && u.specialTimer > 0 ? '#a855f7' : 'rgba(196, 174, 138, 0.52)',
          'smoke'
        );
      }
      if (u.hp < u.maxHp * 0.5 && Math.random() < 0.08) {
        this.spawnParticle(
          u.x + (Math.random() - 0.5) * 8,
          u.y + (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 10,
          -18 - Math.random() * 12,
          0.55,
          5.5,
          'rgba(48, 46, 44, 0.65)',
          'smoke'
        );
      }
      const inCover = isUnitInTreeCover(state, u);
      this.drawUnit(ctx, u, selectedUnitIds.has(u.id) || selectedMemoryId === u.id, state.time, inCover);
    }
    for (const lock of this.targetLocks) {
      if (lock.targetType === 'unit' && (lock.targetId === undefined || !flyingUnitIds.has(lock.targetId))) {
        this.drawTargetLockOver(ctx, lock);
      }
    }

    // 6.2 Tree canopies sorted by height ascending so taller crowns naturally overlap shorter trees
    const sortedTrees = state.trees
      .filter((t) => {
        const cull = t.radius * 1.9;
        return t.x + cull >= viewLeft && t.x - cull <= viewRight && t.y + cull >= viewTop && t.y - cull <= viewBottom;
      })
      .sort((a, b) => a.height - b.height);
    for (const t of sortedTrees) {
      const rSq = (t.radius + TREE_COVER_PAD) * (t.radius + TREE_COVER_PAD);
      let hasUnitUnder = false;
      for (const u of state.units) {
        if (UNIT_SPECS[u.kind].isFlying) continue;
        if (fog && u.faction !== playerFaction && !isPointVisible(fog, u.x, u.y)) continue;
        const dx = u.x - t.x;
        const dy = u.y - t.y;
        if (dx * dx + dy * dy <= rSq) {
          hasUnitUnder = true;
          break;
        }
      }
      const targetAlpha = hasUnitUnder ? 0.34 : 0.96;
      const curAlpha = this.treeAlphaMap.get(t.id) ?? 0.96;
      const nextAlpha = curAlpha + (targetAlpha - curAlpha) * 0.16;
      this.treeAlphaMap.set(t.id, nextAlpha);
      this.drawTreeCanopy(ctx, t, state.time, nextAlpha, hasUnitUnder);
    }

    // 6.4 Flying units (rendered above tree canopies with airborne drop shadows!)
    for (const lock of this.targetLocks) {
      if (lock.targetType === 'unit' && lock.targetId !== undefined && flyingUnitIds.has(lock.targetId)) {
        this.drawTargetLockUnder(ctx, lock);
      }
    }
    for (const u of flyingUnits) {
      // Wispy smoke trails floating upward and fading to 0 opacity over ~700ms behind twin afterburners
      if (u.kind === 'transport' && u.specialTimer > 0) {
        const sp = spriteBank.get('transport', u.faction);
        const w = UNIT_SPECS.transport.radius * 2.55;
        const h = sp ? w / sp.aspect : w;
        const nozzleBack = -w * 0.44 - 14;
        const nacelleOff = h * 0.255;
        const cosA = Math.cos(u.angle);
        const sinA = Math.sin(u.angle);
        for (const side of [-1, 1]) {
          if (Math.random() < 0.72) {
            const localX = nozzleBack - Math.random() * 24;
            const localY = side * nacelleOff + (Math.random() - 0.5) * 4;
            const wx = u.x + localX * cosA - localY * sinA;
            const wy = u.y + localX * sinA + localY * cosA;
            this.spawnParticle(
              wx,
              wy,
              -cosA * (26 + Math.random() * 24) + (Math.random() - 0.5) * 18,
              -sinA * (26 + Math.random() * 24) - (26 + Math.random() * 18),
              0.7,
              4.2 + Math.random() * 3.0,
              Math.random() < 0.35 ? 'rgba(226, 232, 240, 0.34)' : 'rgba(148, 163, 184, 0.28)',
              'smoke'
            );
          }
        }
      }
      if (u.hp < u.maxHp * 0.5 && Math.random() < 0.08) {
        this.spawnParticle(
          u.x + (Math.random() - 0.5) * 8,
          u.y + (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 10,
          -18 - Math.random() * 12,
          0.55,
          4.5,
          'rgba(48, 46, 44, 0.65)',
          'smoke'
        );
      }
      this.drawUnit(ctx, u, selectedUnitIds.has(u.id) || selectedMemoryId === u.id, state.time, false);
    }
    for (const lock of this.targetLocks) {
      if (lock.targetType === 'unit' && lock.targetId !== undefined && flyingUnitIds.has(lock.targetId)) {
        this.drawTargetLockOver(ctx, lock);
      }
    }

    // 6.5 Hold-to-open-menu radial progress ring (1.1s press feedback)
    if (holdIndicator && holdIndicator.progress > 0.04) {
      const p = Math.min(1, holdIndicator.progress);
      const r = holdIndicator.radius + 11;
      const ready = p >= 1;
      ctx.save();
      ctx.translate(holdIndicator.x, holdIndicator.y);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.58)';
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = ready ? '#4ade80' : '#38bdf8';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
      ctx.stroke();

      if (ready) {
        ctx.strokeStyle = 'rgba(74, 222, 128, 0.45)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, r + 6 + Math.sin(state.time * 14) * 2, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 7. Projectiles (upgraded high-contrast tracers, plumes, warheads, and ground shadows)
    for (const p of state.projectiles) {
      if (fog && p.faction !== playerFaction && !isPointVisible(fog, p.x, p.y)) continue;
      const ang = Math.atan2(p.targetY - p.y, p.targetX - p.x);

      // Ambient smoke wake embers for heavy ordnance
      if ((p.kind === 'siegeShell' || p.kind === 'aaMissile' || p.kind === 'missile') && Math.random() < 0.65) {
        this.spawnParticle(
          p.x - Math.cos(ang) * 9,
          p.y - Math.sin(ang) * 9,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14 - 8,
          p.kind === 'siegeShell' ? 0.34 : 0.42,
          p.kind === 'siegeShell' ? 4.2 : 3.2,
          p.kind === 'siegeShell' ? 'rgba(251, 146, 60, 0.45)' : 'rgba(226, 232, 240, 0.36)',
          'smoke'
        );
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      if (p.kind === 'siegeShell') {
        // Ground drop shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath();
        ctx.ellipse(-2, 10, 7, 2.5, 0, 0, Math.PI * 2);
        ctx.fill();
        // Superheated plasma envelope
        const haloGrad = ctx.createRadialGradient(2, 0, 0.5, 2, 0, 14);
        haloGrad.addColorStop(0, 'rgba(255, 247, 237, 0.95)');
        haloGrad.addColorStop(0.35, 'rgba(249, 115, 22, 0.65)');
        haloGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
        ctx.fillStyle = haloGrad;
        ctx.beginPath();
        ctx.arc(2, 0, 14, 0, Math.PI * 2);
        ctx.fill();
        // Long incandescent tungsten wake tail
        const trailGrad = ctx.createLinearGradient(-34, 0, 8, 0);
        trailGrad.addColorStop(0, 'rgba(239, 68, 68, 0)');
        trailGrad.addColorStop(0.45, 'rgba(249, 115, 22, 0.78)');
        trailGrad.addColorStop(0.85, 'rgba(254, 240, 138, 0.95)');
        trailGrad.addColorStop(1, '#ffffff');
        ctx.fillStyle = trailGrad;
        ctx.beginPath();
        ctx.moveTo(-34, 0);
        ctx.lineTo(4, -3.4);
        ctx.lineTo(9, 0);
        ctx.lineTo(4, 3.4);
        ctx.closePath();
        ctx.fill();
        // Metallic core warhead tip
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(3.5, 0, 5.5, 2.5, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'aaMissile') {
        // Fast SAM interceptor missile with bright twin-tone exhaust plume & fins
        const plumeGrad = ctx.createLinearGradient(-26, 0, -2, 0);
        plumeGrad.addColorStop(0, 'rgba(249, 115, 22, 0)');
        plumeGrad.addColorStop(0.5, 'rgba(251, 146, 60, 0.8)');
        plumeGrad.addColorStop(1, '#fef9c3');
        ctx.fillStyle = plumeGrad;
        ctx.beginPath();
        ctx.moveTo(-26, 0);
        ctx.lineTo(-4, -3.2);
        ctx.lineTo(-4, 3.2);
        ctx.closePath();
        ctx.fill();
        // Tail stabilizer fins
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.moveTo(-5, -1.6); ctx.lineTo(-8, -4.6); ctx.lineTo(-1, -1.6);
        ctx.moveTo(-5, 1.6); ctx.lineTo(-8, 4.6); ctx.lineTo(-1, 1.6);
        ctx.fill();
        // Sleek fuselage
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(-5, -1.7, 12, 3.4);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(1, -1.7, 2.2, 3.4);
        // Crimson seeker nosecone
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.moveTo(7, -1.7);
        ctx.lineTo(12.5, 0);
        ctx.lineTo(7, 1.7);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'missile') {
        // Rocket pod missile with crisp exhaust cone & glowing warhead
        const mPlume = ctx.createLinearGradient(-24, 0, -4, 0);
        mPlume.addColorStop(0, 'rgba(249, 115, 22, 0)');
        mPlume.addColorStop(0.55, 'rgba(249, 115, 22, 0.82)');
        mPlume.addColorStop(1, '#fef08a');
        ctx.fillStyle = mPlume;
        ctx.beginPath();
        ctx.moveTo(-24, 0);
        ctx.lineTo(-5, -3.6);
        ctx.lineTo(-5, 3.6);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(-6, -2.1, 12, 4.2);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(-4, -1.4, 9, 2.8);
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(6, -2.1);
        ctx.lineTo(11, 0);
        ctx.lineTo(6, 2.1);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'shell') {
        // Tapered high-velocity armor-piercing cannon shell & golden tracer wake
        const shGrad = ctx.createLinearGradient(-18, 0, 8, 0);
        shGrad.addColorStop(0, 'rgba(249, 115, 22, 0)');
        shGrad.addColorStop(0.6, 'rgba(251, 191, 36, 0.82)');
        shGrad.addColorStop(1, '#fefce8');
        ctx.fillStyle = shGrad;
        ctx.beginPath();
        ctx.moveTo(-18, 0);
        ctx.lineTo(4, -2.4);
        ctx.lineTo(8.5, 0);
        ctx.lineTo(4, 2.4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(4, 0, 3.8, 1.5, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Velocity-aligned energy / autocannon tracer streak
        const fc = getFactionColors(p.faction);
        const trGrad = ctx.createLinearGradient(-14, 0, 7, 0);
        trGrad.addColorStop(0, 'rgba(255,255,255,0)');
        trGrad.addColorStop(0.65, fc.main);
        trGrad.addColorStop(1, '#ffffff');
        ctx.fillStyle = trGrad;
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(4, -1.9);
        ctx.lineTo(7, 0);
        ctx.lineTo(4, 1.9);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 8. Build placement preview glowing wireframe ghost snapped to grid
    if (buildPreview) {
      const spec = BUILDING_SPECS[buildPreview.kind];
      const half = Math.ceil(spec.radius / GRID_SIZE) * GRID_SIZE;
      const strokeCol = buildPreview.valid ? '#22c55e' : '#ef4444';
      const glowCol = buildPreview.valid ? 'rgba(34, 197, 94, 0.35)' : 'rgba(239, 68, 68, 0.35)';
      const fillCol = buildPreview.valid ? 'rgba(34, 197, 94, 0.20)' : 'rgba(239, 68, 68, 0.24)';
      ctx.save();
      ctx.translate(buildPreview.worldX, buildPreview.worldY);

      // Outer glowing wireframe footprint square
      ctx.fillStyle = fillCol;
      ctx.fillRect(-half, -half, half * 2, half * 2);

      ctx.strokeStyle = glowCol;
      ctx.lineWidth = 9;
      ctx.strokeRect(-half, -half, half * 2, half * 2);

      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 2.6;
      ctx.strokeRect(-half, -half, half * 2, half * 2);

      // Crisp inner wireframe diagonals & building circle
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, spec.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Corner bracket ticks for sharp architectural wireframe look
      const tk = 10;
      ctx.lineWidth = 3;
      ctx.strokeStyle = buildPreview.valid ? '#86efac' : '#fca5a5';
      ctx.beginPath();
      ctx.moveTo(-half, -half + tk); ctx.lineTo(-half, -half); ctx.lineTo(-half + tk, -half);
      ctx.moveTo(half - tk, -half); ctx.lineTo(half, -half); ctx.lineTo(half, -half + tk);
      ctx.moveTo(-half, half - tk); ctx.lineTo(-half, half); ctx.lineTo(-half + tk, half);
      ctx.moveTo(half - tk, half); ctx.lineTo(half, half); ctx.lineTo(half, half - tk);
      ctx.stroke();

      if (spec.range > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([7, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, spec.range, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 9. Particles & floating resource popups (velocity-aligned sparks, soft radial flashes, scorch marks)
    for (const p of this.particles) {
      if (!p.active) continue;
      const t = Math.min(1, p.life / Math.max(0.001, p.maxLife));
      ctx.save();
      if (p.kind === 'scorch') {
        ctx.globalAlpha = Math.max(0, (1 - t) * 0.65);
        const scGrad = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.size);
        scGrad.addColorStop(0, 'rgba(12, 10, 9, 0.92)');
        scGrad.addColorStop(0.55, 'rgba(28, 25, 23, 0.55)');
        scGrad.addColorStop(1, 'rgba(28, 25, 23, 0)');
        ctx.fillStyle = scGrad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'flash') {
        const rad = p.size * (0.65 + t * 0.85);
        ctx.globalAlpha = Math.max(0, (1 - t) * (1 - t));
        const fGrad = ctx.createRadialGradient(p.x, p.y, 0.5, p.x, p.y, rad);
        fGrad.addColorStop(0, '#ffffff');
        fGrad.addColorStop(0.35, p.color);
        fGrad.addColorStop(1, 'rgba(249, 115, 22, 0)');
        ctx.fillStyle = fGrad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'spark') {
        ctx.globalAlpha = Math.max(0, 1 - t);
        const ang = Math.atan2(p.vy, p.vx);
        const spd = Math.hypot(p.vx, p.vy);
        const streakLen = Math.max(4, Math.min(18, spd * 0.065)) * (1 - t * 0.4);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.2, p.size * (1 - t * 0.45));
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x - Math.cos(ang) * streakLen, p.y - Math.sin(ang) * streakLen);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      } else if (p.kind === 'ring') {
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, 5.5 * (1 - t));
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.35 + t * 2.15), 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'text' && p.text) {
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.font = '700 15px "Barlow Condensed", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.strokeText(p.text, p.x, p.y);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, p.x, p.y);
      } else if (p.kind === 'smoke') {
        const rad = p.size * (0.78 + t * 1.15);
        ctx.globalAlpha = Math.max(0, (1 - t) * 0.72);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - t * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 9.5 Fog of War overlay: 100% pure pitch black (#000000) unexplored, dark shroud explored
    // after 1.0s linger timer expires, clear where live vision or linger timer is active.
    if (fog && this.fogCtx && this.fogExploredCtx) {
      const fw = this.fogCanvas.width;
      const fh = this.fogCanvas.height;
      const scaleX = fw / WORLD_WIDTH;
      const scaleY = fh / WORLD_HEIGHT;

      if (this.fogExploredCanvas.width !== fog.cols || this.fogExploredCanvas.height !== fog.rows) {
        this.fogExploredCanvas.width = fog.cols;
        this.fogExploredCanvas.height = fog.rows;
      }
      const img = this.fogExploredCtx.createImageData(fog.cols, fog.rows);
      const data = img.data;
      const cells = fog.cells;
      for (let i = 0; i < cells.length; i++) {
        const v = cells[i];
        const p = i * 4;
        data[p] = 0;
        data[p + 1] = 0;
        data[p + 2] = 0;
        // 0 alpha = live/lingering visible, 148 alpha = explored shroud, 255 alpha = pure pitch black unexplored
        data[p + 3] = v === FOG_VISIBLE ? 0 : v === FOG_EXPLORED ? 148 : 255;
      }
      this.fogExploredCtx.putImageData(img, 0, 0);

      this.fogCtx.globalCompositeOperation = 'source-over';
      this.fogCtx.clearRect(0, 0, fw, fh);
      this.fogCtx.imageSmoothingEnabled = true;
      this.fogCtx.drawImage(this.fogExploredCanvas, 0, 0, fw, fh);

      const viewLeft = Math.max(0, camera.x - viewportW / (2 * camera.zoom) - 8);
      const viewTop = Math.max(0, camera.y - viewportH / (2 * camera.zoom) - 8);
      const viewRight = Math.min(WORLD_WIDTH, camera.x + viewportW / (2 * camera.zoom) + 8);
      const viewBottom = Math.min(WORLD_HEIGHT, camera.y + viewportH / (2 * camera.zoom) + 8);
      if (viewRight > viewLeft && viewBottom > viewTop) {
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(
          this.fogCanvas,
          viewLeft * scaleX,
          viewTop * scaleY,
          (viewRight - viewLeft) * scaleX,
          (viewBottom - viewTop) * scaleY,
          viewLeft,
          viewTop,
          viewRight - viewLeft,
          viewBottom - viewTop
        );
        ctx.restore();
      }
    }

    // 9.8 Active Orbital Satellite Scan overlays
    for (const scan of state.satScans) {
      if (scan.faction !== playerFaction || scan.timer <= 0) continue;
      const pct = scan.timer / scan.maxDuration;
      ctx.save();
      ctx.translate(scan.x, scan.y);
      ctx.strokeStyle = `rgba(34, 211, 238, ${0.42 + pct * 0.45})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([18, 12]);
      ctx.beginPath();
      ctx.arc(0, 0, scan.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Rotating orbital sweep cone
      ctx.rotate(state.time * 1.45 + scan.id);
      ctx.fillStyle = 'rgba(34, 211, 238, 0.08)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, scan.radius, -0.35, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(scan.radius, 0);
      ctx.stroke();
      ctx.restore();

      // Center countdown reticle
      ctx.save();
      ctx.translate(scan.x, scan.y);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 22, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
      ctx.stroke();
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#a5f3fc';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 3;
      ctx.strokeText(`${Math.ceil(scan.timer)}s`, 0, 5);
      ctx.fillText(`${Math.ceil(scan.timer)}s`, 0, 5);
      ctx.restore();
    }

    ctx.restore();

    // 10. Screen-space Drag Selection Rectangle
    if (selectionBox.active) {
      const x = Math.min(selectionBox.startX, selectionBox.curX);
      const y = Math.min(selectionBox.startY, selectionBox.curY);
      const w = Math.abs(selectionBox.curX - selectionBox.startX);
      const h = Math.abs(selectionBox.curY - selectionBox.startY);
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }
  }

  private drawBuildGrid(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    camera: Camera,
    viewportW: number,
    viewportH: number,
    buildPreview: BuildPreview
  ): void {
    const viewLeft = Math.max(0, Math.floor((camera.x - viewportW / (2 * camera.zoom)) / GRID_SIZE) * GRID_SIZE);
    const viewTop = Math.max(0, Math.floor((camera.y - viewportH / (2 * camera.zoom)) / GRID_SIZE) * GRID_SIZE);
    const viewRight = Math.min(WORLD_WIDTH, Math.ceil((camera.x + viewportW / (2 * camera.zoom)) / GRID_SIZE) * GRID_SIZE);
    const viewBottom = Math.min(WORLD_HEIGHT, Math.ceil((camera.y + viewportH / (2 * camera.zoom)) / GRID_SIZE) * GRID_SIZE);

    const spec = BUILDING_SPECS[buildPreview.kind];
    const halfCell = GRID_SIZE / 2;

    // Tint each visible grid cell green (buildable) or red (occupied/blocked terrain)
    for (let y = viewTop; y < viewBottom; y += GRID_SIZE) {
      const cy = y + halfCell;
      for (let x = viewLeft; x < viewRight; x += GRID_SIZE) {
        const cx = x + halfCell;
        let blocked = false;
        const pad = spec.radius * 0.4;
        if (cx < pad || cy < pad || cx > WORLD_WIDTH - pad || cy > WORLD_HEIGHT - pad) {
          blocked = true;
        }
        if (!blocked) {
          for (const b of state.buildings) {
            const br = BUILDING_SPECS[b.kind].radius + 10;
            const dx = cx - b.x;
            const dy = cy - b.y;
            if (dx * dx + dy * dy < br * br) {
              blocked = true;
              break;
            }
          }
        }
        if (!blocked) {
          for (const r of state.resources) {
            if (r.amount <= 0) continue;
            const rr = buildPreview.kind === 'command' ? CC_MIN_RESOURCE_DIST : r.radius + 12;
            const dx = cx - r.x;
            const dy = cy - r.y;
            if (dx * dx + dy * dy < rr * rr) {
              blocked = true;
              break;
            }
          }
        }
        if (!blocked) {
          for (const o of state.obstacles) {
            const or = Math.max(o.rx, o.ry) + 6;
            const dx = cx - o.x;
            const dy = cy - o.y;
            if (dx * dx + dy * dy < or * or) {
              blocked = true;
              break;
            }
          }
        }
        if (!blocked) {
          if (isPointInRiver(state, cx, cy, 12) || isPointOnBridge(state, cx, cy, 12)) {
            blocked = true;
          }
        }
        if (!blocked) {
          if (
            isPointInCliffWall(state, cx, cy, 14) ||
            isPointOnRamp(state, cx, cy, 10) ||
            isPointNearCliffEdge(state, cx, cy, 14)
          ) {
            blocked = true;
          }
        }
        if (!blocked) {
          for (const t of state.trees) {
            const tr = t.radius * 0.85 + 8;
            const dx = cx - t.x;
            const dy = cy - t.y;
            if (dx * dx + dy * dy < tr * tr) {
              blocked = true;
              break;
            }
          }
        }
        if (!blocked) {
          for (const u of state.units) {
            if (u.kind === 'truck' && u.truckMode !== 'transit') {
              const ur = UNIT_SPECS.truck.radius + 8;
              const dx = cx - u.x;
              const dy = cy - u.y;
              if (dx * dx + dy * dy < ur * ur) {
                blocked = true;
                break;
              }
            }
          }
        }
        ctx.fillStyle = blocked ? 'rgba(239, 68, 68, 0.16)' : 'rgba(34, 197, 94, 0.08)';
        ctx.fillRect(x, y, GRID_SIZE, GRID_SIZE);
      }
    }

    // Crisp neon green grid lines (~0.3 opacity)
    ctx.save();
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.30)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = viewLeft; x <= viewRight; x += GRID_SIZE) {
      ctx.moveTo(x, viewTop);
      ctx.lineTo(x, viewBottom);
    }
    for (let y = viewTop; y <= viewBottom; y += GRID_SIZE) {
      ctx.moveTo(viewLeft, y);
      ctx.lineTo(viewRight, y);
    }
    ctx.stroke();
    // When placing a Command Center, show clear exclusion rings around visible ore/gas deposits
    if (buildPreview.kind === 'command') {
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.55)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      for (const r of state.resources) {
        if (r.amount <= 0) continue;
        if (
          r.x + CC_MIN_RESOURCE_DIST < viewLeft ||
          r.x - CC_MIN_RESOURCE_DIST > viewRight ||
          r.y + CC_MIN_RESOURCE_DIST < viewTop ||
          r.y - CC_MIN_RESOURCE_DIST > viewBottom
        ) {
          continue;
        }
        ctx.beginPath();
        ctx.arc(r.x, r.y, CC_MIN_RESOURCE_DIST, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  private drawTreeBase(ctx: CanvasRenderingContext2D, t: Tree): void {
    const r = t.radius;
    const h = t.height || 1;
    const shDist = 11 * h;
    ctx.save();
    ctx.translate(t.x, t.y);
    // Soft directional ground cast shadow elongated southeast by tree height (sun from NW)
    ctx.fillStyle = 'rgba(14, 16, 18, 0.24)';
    ctx.beginPath();
    ctx.ellipse(shDist * 1.15, shDist * 1.25, r * (0.98 + (h - 1) * 0.18), r * (0.86 + (h - 1) * 0.12), 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(14, 16, 18, 0.20)';
    ctx.beginPath();
    ctx.ellipse(shDist * 0.55, shDist * 0.62, r * 0.86, r * 0.78, 0.25, 0, Math.PI * 2);
    ctx.fill();
    // Sturdy gnarled trunk visible beneath faded canopy when units shelter inside
    ctx.fillStyle = '#4a3320';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(7, r * 0.16), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6b492c';
    ctx.beginPath();
    ctx.arc(-2, -2, Math.max(4, r * 0.09), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawTreeCanopy(
    ctx: CanvasRenderingContext2D,
    t: Tree,
    time: number,
    alpha: number,
    hasUnitUnder: boolean
  ): void {
    const r = t.radius;
    const h = t.height || 1;
    const swayAmt = 1.2 * Math.max(0.7, h);
    const swayX = Math.sin(time * 0.72 + t.seed) * swayAmt;
    const swayY = Math.cos(time * 0.58 + t.seed * 0.7) * (swayAmt * 0.65);

    const spriteKeyMap: ReadonlyArray<EnvSpriteKey> = [
      'treeOak',
      'treePine',
      'treeSageOak',
      'treeCypress',
    ];
    const envSp = spriteBank.getEnv(spriteKeyMap[t.variant] ?? 'treeOak');

    ctx.save();
    ctx.translate(t.x + swayX, t.y + swayY);
    ctx.globalAlpha = alpha;

    // Subtle soft cover boundary indicator when a unit is sheltered beneath
    if (hasUnitUnder) {
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.62)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, r + TREE_COVER_PAD * 0.75, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (envSp) {
      ctx.save();
      ctx.rotate(t.rotation + Math.sin(time * 0.45 + t.seed * 0.3) * 0.014);
      const scaleSize = r * (2.26 + (h - 1) * 0.24);
      const w = scaleSize;
      const dh = w / envSp.aspect;
      ctx.drawImage(envSp.canvas, -w / 2, -dh / 2, w, dh);
      ctx.restore();

      // Subtle golden-hour NW sunlit rim glow proportional to height for canopy depth separation
      if (h > 0.96) {
        const sunGrad = ctx.createRadialGradient(-r * 0.28, -r * 0.28, r * 0.06, -r * 0.14, -r * 0.14, r * 0.92);
        const lift = Math.min(0.18, (h - 0.9) * 0.26);
        sunGrad.addColorStop(0, `rgba(255, 244, 198, ${lift.toFixed(3)})`);
        sunGrad.addColorStop(1, 'rgba(255, 244, 198, 0)');
        ctx.fillStyle = sunGrad;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Painterly procedural fallback while sprite decodes
      const palettes: ReadonlyArray<[string, string, string]> = [
        ['#244026', '#356035', '#5d8a4b'], // Olive oak
        ['#1e3a28', '#2c5439', '#4f7f56'], // Mountain pine
        ['#364924', '#566b34', '#8ba052'], // Golden sage oak
        ['#1d382c', '#2b5442', '#4c8062'], // River cypress
      ];
      const [darkCol, midCol, lightCol] = palettes[t.variant] ?? palettes[0];
      const lobeCount = t.variant === 1 || t.variant === 3 ? 9 : 7;
      ctx.fillStyle = darkCol;
      ctx.beginPath();
      for (let i = 0; i < lobeCount; i++) {
        const ang = (i / lobeCount) * Math.PI * 2 + (t.seed % 17) * 0.2;
        const dist = r * (0.48 + ((t.seed + i * 7) % 5) * 0.04);
        const lr = r * (0.42 + ((t.seed + i * 11) % 4) * 0.03);
        ctx.moveTo(Math.cos(ang) * dist + lr, Math.sin(ang) * dist);
        ctx.arc(Math.cos(ang) * dist, Math.sin(ang) * dist, lr, 0, Math.PI * 2);
      }
      ctx.fill();

      ctx.fillStyle = midCol;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + (t.seed % 13) * 0.3 + 0.4;
        const dist = r * 0.36;
        const lr = r * (0.4 + ((t.seed + i * 5) % 3) * 0.035);
        const lx = Math.cos(ang) * dist - 2;
        const ly = Math.sin(ang) * dist - 2;
        ctx.moveTo(lx + lr, ly);
        ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      }
      ctx.fill();

      ctx.fillStyle = lightCol;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + (t.seed % 11) * 0.4 - 0.6;
        const dist = r * 0.22;
        const lr = r * 0.28;
        const lx = Math.cos(ang) * dist - r * 0.14;
        const ly = Math.sin(ang) * dist - r * 0.14;
        ctx.moveTo(lx + lr, ly);
        ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    ctx.restore();
  }

  private drawRiversAndBridges(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    time: number,
    viewRect?: ViewRect
  ): void {
    drawAnimatedRiversAndBridges(ctx, state, this.riverCache, time, viewRect);
  }

  private drawResource(
    ctx: CanvasRenderingContext2D,
    r: ResourceNode,
    time: number,
    selected = false
  ): void {
    drawUpgradedResourceNode(ctx, r, time, selected);
  }

  private drawBuilding(
    ctx: CanvasRenderingContext2D,
    b: Building,
    selected: boolean,
    time: number
  ): void {
    const spec = BUILDING_SPECS[b.kind];
    const fc = getFactionColors(b.faction);
    const mainColor = fc.building;
    const darkTrim = fc.buildingDark;
    const lightAccent = fc.light;

    ctx.save();
    ctx.translate(b.x, b.y);

    // Persistent spinning selection indicator: translucent ground circle + rotating partial arc
    if (selected) {
      const selCol =
        b.faction === this.activePlayerFaction ? SELECTION_COLORS.friendly : SELECTION_COLORS.enemy;
      const ringR = spec.radius * 1.18 + 3;
      const spinAngle = time * 1.9;
      ctx.save();
      ctx.fillStyle = selCol;
      ctx.globalAlpha = 0.14;
      ctx.beginPath();
      ctx.arc(0, 0, ringR, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.34;
      ctx.strokeStyle = selCol;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      // Gently rotating dual partial arcs
      ctx.globalAlpha = 0.94;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, ringR + 1.5, spinAngle, spinAngle + Math.PI * 0.62);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, ringR + 1.5, spinAngle + Math.PI, spinAngle + Math.PI * 1.62);
      ctx.stroke();
      ctx.restore();
    }

    // Subtle damage smoke plumes on damaged buildings
    if (b.complete && b.hp < b.maxHp * 0.55 && Math.random() < 0.06) {
      this.spawnParticle(
        b.x + (Math.random() - 0.5) * spec.radius,
        b.y + (Math.random() - 0.5) * spec.radius * 0.7,
        (Math.random() - 0.5) * 10,
        -22 - Math.random() * 14,
        0.75,
        8 + Math.random() * 4,
        'rgba(38, 36, 34, 0.62)',
        'smoke'
      );
    }

    // Contact cast shadow (3D depth offset SE)
    ctx.fillStyle = 'rgba(12, 10, 8, 0.50)';
    ctx.beginPath();
    if (b.kind === 'factory' || b.kind === 'depot') {
      ctx.roundRect(-spec.radius + 9, -spec.radius * 0.84 + 11, spec.radius * 2, spec.radius * 1.68, 12);
    } else {
      ctx.arc(9, 11, spec.radius * 1.01, 0, Math.PI * 2);
    }
    ctx.fill();

    // Construction blueprint tint if incomplete
    if (!b.complete) {
      ctx.globalAlpha = 0.45 + b.buildProgress * 0.55;
    }

    if (b.kind === 'command') {
      const sp = spriteBank.get('command', b.faction);
      if (sp) {
        const size = spec.radius * 2.16;
        ctx.drawImage(b.hitFlash > 0 ? sp.flash : sp.canvas, -size / 2, -size / 2, size, size);
      } else {
        // Procedural 3D fallback octagonal Central Command Hub
        const metalGrad = ctx.createLinearGradient(-spec.radius, -spec.radius, spec.radius, spec.radius);
        metalGrad.addColorStop(0, '#505a68');
        metalGrad.addColorStop(0.5, '#2d343e');
        metalGrad.addColorStop(1, '#181c22');
        ctx.fillStyle = metalGrad;
        ctx.strokeStyle = '#0f1318';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          const x = Math.cos(a) * spec.radius;
          const y = Math.sin(a) * spec.radius;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : mainColor;
        for (let i = 0; i < 4; i++) {
          ctx.save();
          ctx.rotate((i * Math.PI) / 2);
          ctx.fillRect(-14, -spec.radius + 6, 28, 12);
          ctx.fillStyle = darkTrim;
          ctx.fillRect(-10, -spec.radius + 10, 20, 4);
          ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : mainColor;
          ctx.restore();
        }
      }

      // Polished radar sweep ring, domed status lens, and recessed corner beacons (no blocky spinning bar!)
      const ccScale = spec.radius / 52;
      const fc = getFactionColors(b.faction);
      if (b.complete) {
        // Subtle concentric tactical micro-reticle around the central hub
        ctx.save();
        ctx.strokeStyle = fc.scanRgba;
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(0, 0, 19.5 * ccScale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 11.5 * ccScale, 0, Math.PI * 2);
        ctx.stroke();

        // Smooth feathered rotating radar sweep wedge + crisp leading hairline
        ctx.rotate(time * 1.15 + b.id * 0.7);
        ctx.globalAlpha = 0.34;
        const sweepGrad = ctx.createRadialGradient(0, 0, 2 * ccScale, 0, 0, 24 * ccScale);
        sweepGrad.addColorStop(0, fc.light);
        sweepGrad.addColorStop(0.65, fc.main);
        sweepGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sweepGrad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, 24 * ccScale, -0.58, 0);
        ctx.closePath();
        ctx.fill();

        ctx.globalAlpha = 0.72;
        ctx.strokeStyle = fc.light;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(3 * ccScale, 0);
        ctx.lineTo(23.5 * ccScale, 0);
        ctx.stroke();
        ctx.restore();
      }

      // Recessed central domed glass optic / beacon lens with specular glint
      const breath = 0.72 + Math.sin(time * (b.queue.length > 0 ? 5.2 : 2.6) + b.id) * 0.28;
      const lensColor = b.queue.length > 0 ? '#fbbf24' : fc.light;
      const lensGlow = ctx.createRadialGradient(0, 0, 0.5, 0, 0, 10.5 * ccScale);
      lensGlow.addColorStop(0, b.queue.length > 0 ? `rgba(251, 191, 36, ${(0.6 * breath).toFixed(2)})` : `rgba(56, 189, 248, ${(0.52 * breath).toFixed(2)})`);
      lensGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lensGlow;
      ctx.beginPath();
      ctx.arc(0, 0, 10.5 * ccScale, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0c121b';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(0, 0, 5.4 * ccScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = lensColor;
      ctx.globalAlpha = 0.65 + 0.35 * breath;
      ctx.beginPath();
      ctx.arc(0, 0, 3.2 * ccScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(-1.1 * ccScale, -1.1 * ccScale, 1.15 * ccScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // High-detail recessed roof corner beacon housings with soft radial glow halos
      if (b.complete) {
        const isBusy = b.queue.length > 0;
        const co = 30.5 * ccScale;
        const corners: ReadonlyArray<[number, number]> = [
          [-co, -co],
          [co, -co],
          [-co, co],
          [co, co],
        ];
        for (let ci = 0; ci < corners.length; ci++) {
          const [lx, ly] = corners[ci];
          const wave = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(time * (isBusy ? 4.8 : 2.1) + ci * 0.9 + b.id));
          const halo = ctx.createRadialGradient(lx, ly, 0.5, lx, ly, 6.2 * ccScale);
          if (isBusy) {
            halo.addColorStop(0, `rgba(253, 224, 71, ${(0.85 * wave).toFixed(2)})`);
            halo.addColorStop(0.45, `rgba(245, 158, 11, ${(0.42 * wave).toFixed(2)})`);
            halo.addColorStop(1, 'rgba(245, 158, 11, 0)');
          } else {
            halo.addColorStop(0, `rgba(186, 230, 253, ${(0.78 * wave).toFixed(2)})`);
            halo.addColorStop(0.45, `rgba(56, 189, 248, ${(0.36 * wave).toFixed(2)})`);
            halo.addColorStop(1, 'rgba(56, 189, 248, 0)');
          }
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(lx, ly, 6.2 * ccScale, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(lx, ly, 2.7 * ccScale, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = isBusy ? '#fef08a' : '#bae6fd';
          ctx.globalAlpha = 0.5 + 0.5 * wave;
          ctx.beginPath();
          ctx.arc(lx, ly, 1.55 * ccScale, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
    } else if (b.kind === 'factory') {
      const sp = spriteBank.get('factory', b.faction);
      if (sp) {
        const size = spec.radius * 2.24;
        ctx.drawImage(b.hitFlash > 0 ? sp.flash : sp.canvas, -size / 2, -size / 2, size, size);
      } else {
        // Procedural 3D fallback Vehicle Factory
        const fGrad = ctx.createLinearGradient(-spec.radius, -spec.radius, spec.radius, spec.radius);
        fGrad.addColorStop(0, '#4f5966');
        fGrad.addColorStop(0.55, '#2b313a');
        fGrad.addColorStop(1, '#171b21');
        ctx.fillStyle = fGrad;
        ctx.strokeStyle = '#0f1318';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(-spec.radius, -spec.radius * 0.86, spec.radius * 2, spec.radius * 1.72, 10);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#14181e';
        ctx.fillRect(-20, -16, 40, 44);
        ctx.fillStyle = '#eab308';
        ctx.fillRect(-18, 24, 36, 4);

        ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : mainColor;
        ctx.fillRect(-spec.radius + 6, -spec.radius * 0.74, 18, spec.radius * 1.48);
        ctx.fillRect(spec.radius - 24, -spec.radius * 0.74, 18, spec.radius * 1.48);
      }

      // Live animated roof cooling turbine blades
      for (const [fx, fy] of [[-15, -24], [15, -24]]) {
        ctx.save();
        ctx.translate(fx, fy);
        ctx.fillStyle = 'rgba(15, 20, 26, 0.72)';
        ctx.beginPath();
        ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.rotate(time * (b.queue.length > 0 ? 8.5 : 2.6));
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-4, 0); ctx.lineTo(4, 0);
        ctx.moveTo(0, -4); ctx.lineTo(0, 4);
        ctx.stroke();
        ctx.restore();
      }

      // Active assembly bay warm amber forge glow, scanning beam & welding sparks when building a unit!
      if (b.complete && b.queue.length > 0) {
        const pulse = 0.55 + Math.sin(time * 9) * 0.35;
        const bayGlow = ctx.createRadialGradient(0, 18, 2, 0, 18, 24);
        bayGlow.addColorStop(0, `rgba(253, 224, 71, ${(0.42 * pulse).toFixed(2)})`);
        bayGlow.addColorStop(0.55, `rgba(249, 115, 22, ${(0.24 * pulse).toFixed(2)})`);
        bayGlow.addColorStop(1, 'rgba(249, 115, 22, 0)');
        ctx.fillStyle = bayGlow;
        ctx.beginPath();
        ctx.arc(0, 18, 24, 0, Math.PI * 2);
        ctx.fill();

        const sweepX = Math.sin(time * 4.2 + b.id) * 11;
        ctx.fillStyle = `rgba(186, 230, 253, ${(0.55 * pulse).toFixed(2)})`;
        ctx.fillRect(sweepX - 1.5, 8, 3, 22);

        if (Math.random() < 0.24) {
          this.spawnParticle(
            b.x + sweepX * 0.8 + (Math.random() - 0.5) * 10,
            b.y + 18 + (Math.random() - 0.5) * 10,
            (Math.random() - 0.5) * 52,
            (Math.random() - 0.5) * 52,
            0.24,
            2.2,
            '#fde68a',
            'spark'
          );
        }
      }
    } else if (b.kind === 'depot') {
      const sp = spriteBank.get('depot', b.faction);
      if (sp) {
        const w = spec.radius * 2.38;
        const h = w / sp.aspect;
        ctx.drawImage(b.hitFlash > 0 ? sp.flash : sp.canvas, -w / 2, -h / 2, w, h);
        // Subtle animated power core pulse right over central hub
        const pulse = 0.55 + Math.sin(time * 4 + b.id) * 0.35;
        ctx.fillStyle = `rgba(250, 204, 21, ${0.42 * pulse})`;
        ctx.beginPath();
        ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Upgraded 3D extruded metallic Supply Depot fallback while sprite loads
        const dGrad = ctx.createLinearGradient(-28, -28, 28, 28);
        dGrad.addColorStop(0, '#5a6472');
        dGrad.addColorStop(0.5, '#303742');
        dGrad.addColorStop(1, '#191e26');
        ctx.fillStyle = dGrad;
        ctx.strokeStyle = '#0c1015';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.roundRect(-27, -27, 54, 54, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : mainColor;
        ctx.fillRect(-19, -19, 16, 38);
        ctx.fillRect(3, -19, 16, 38);
      }
    } else if (b.kind === 'turret') {
      const sp = spriteBank.get('turret', b.faction);
      if (sp) {
        const w = spec.radius * 2.26;
        const h = w / sp.aspect;
        ctx.drawImage(b.hitFlash > 0 ? sp.flash : sp.canvas, -w / 2, -h / 2, w, h);
      } else {
        // Procedural fallback octagonal armored Defense Turret pedestal
        const bGrad = ctx.createLinearGradient(-spec.radius, -spec.radius, spec.radius, spec.radius);
        bGrad.addColorStop(0, '#5a6470');
        bGrad.addColorStop(0.5, '#2b323b');
        bGrad.addColorStop(1, '#141920');
        ctx.fillStyle = bGrad;
        ctx.strokeStyle = '#0b0e12';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          const x = Math.cos(a) * spec.radius;
          const y = Math.sin(a) * spec.radius;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Recessed turret ring
        ctx.fillStyle = '#12161c';
        ctx.beginPath();
        ctx.arc(0, 0, 16.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rotating 3D twin-barrel turret head
      ctx.save();
      ctx.rotate(b.turretAngle);
      const barGrad = ctx.createLinearGradient(0, -8, 0, 8);
      barGrad.addColorStop(0, '#cbd5e1');
      barGrad.addColorStop(0.5, '#475569');
      barGrad.addColorStop(1, '#0f172a');
      ctx.fillStyle = barGrad;
      ctx.fillRect(4, -7.5, 24, 5);
      ctx.fillRect(4, 2.5, 24, 5);
      // Muzzle brakes
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(25, -8, 4, 6);
      ctx.fillRect(25, 2, 4, 6);

      // Beveled armored dome
      const hGrad = ctx.createRadialGradient(-4, -4, 2, 0, 0, 15);
      hGrad.addColorStop(0, b.hitFlash > 0 ? '#ffffff' : lightAccent);
      hGrad.addColorStop(0.55, b.hitFlash > 0 ? '#ffffff' : mainColor);
      hGrad.addColorStop(1, darkTrim);
      ctx.fillStyle = hGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 13.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0d1117';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Glowing targeting optic
      ctx.fillStyle = getFactionColors(b.faction).text;
      ctx.fillRect(5, -2.2, 5, 4.4);
      ctx.restore();
    } else if (b.kind === 'aa') {
      // Painted armored octagonal SAM Anti-Air Battery base + live rotating triple missile launcher pod
      const aaReady = b.complete && b.cooldownTimer <= 0.01;
      const sp = spriteBank.get('aa', b.faction);
      if (sp) {
        const w = spec.radius * 2.28;
        const h = w / sp.aspect;
        ctx.drawImage(b.hitFlash > 0 ? sp.flash : sp.canvas, -w / 2, -h / 2, w, h);
        // Darken recessed turntable well gently so rotating SAM rack pops crisply
        ctx.fillStyle = 'rgba(10, 14, 20, 0.56)';
        ctx.beginPath();
        ctx.arc(0, 0, 16.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const bGrad = ctx.createLinearGradient(-spec.radius, -spec.radius, spec.radius, spec.radius);
        bGrad.addColorStop(0, '#5a6470');
        bGrad.addColorStop(0.5, '#2b323b');
        bGrad.addColorStop(1, '#141920');
        ctx.fillStyle = bGrad;
        ctx.strokeStyle = '#0b0e12';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          const x = Math.cos(a) * spec.radius;
          const y = Math.sin(a) * spec.radius;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#11161d';
        ctx.beginPath();
        ctx.arc(0, 0, 17.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Corner readiness beacon lights
      const aaGlowCol = aaReady ? 'rgba(34, 197, 94, 0.92)' : 'rgba(245, 158, 11, 0.8)';
      ctx.fillStyle = aaGlowCol;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * (spec.radius - 6), Math.sin(a) * (spec.radius - 6), 2.1, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rotating launcher rack with 3 separate AA missile tubes
      ctx.save();
      ctx.rotate(b.turretAngle);
      // Rack housing
      ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : mainColor;
      ctx.strokeStyle = '#0d1117';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(-12, -13, 22, 26, 4);
      ctx.fill();
      ctx.stroke();

      // 3 distinct missile rails (show armed white/red SAM missiles when loaded!)
      for (const my of [-8.5, 0, 8.5]) {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(-9, my - 2.9, 25, 5.8);
        if (aaReady) {
          // Loaded missile body
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(-5, my - 2.0, 21, 4.0);
          // Red/green warhead tip
          ctx.fillStyle = '#22c55e';
          ctx.beginPath();
          ctx.moveTo(16, my - 2.0);
          ctx.lineTo(22.5, my);
          ctx.lineTo(16, my + 2.0);
          ctx.closePath();
          ctx.fill();
        } else {
          // Reloading empty launch tube
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(-6, my - 1.5, 19, 3.0);
        }
      }

      // Central air-tracking radar dome
      const dGrad = ctx.createRadialGradient(-3, -3, 1.5, 0, 0, 9);
      dGrad.addColorStop(0, b.hitFlash > 0 ? '#ffffff' : lightAccent);
      dGrad.addColorStop(0.6, darkTrim);
      dGrad.addColorStop(1, '#0f172a');
      ctx.fillStyle = dGrad;
      ctx.beginPath();
      ctx.arc(-2, 0, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0d1117';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    } else if (b.kind === 'research') {
      const sp = spriteBank.get('research', b.faction);
      if (sp) {
        const w = spec.radius * 2.25;
        const h = w / sp.aspect;
        ctx.drawImage(b.hitFlash > 0 ? sp.flash : sp.canvas, -w / 2, -h / 2, w, h);
      } else {
        ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : mainColor;
        ctx.beginPath();
        ctx.roundRect(-spec.radius, -spec.radius, spec.radius * 2, spec.radius * 2, 10);
        ctx.fill();
        ctx.strokeStyle = '#0d1117';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
      // Pulsing containment glow & concentric rotating energy ring when researching
      const active = b.researchKind !== null;
      const pulse = active ? 0.5 + Math.sin(time * 7) * 0.35 : 0.18 + Math.sin(time * 2.2) * 0.08;
      const isAtk = b.researchKind === 'attack';
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, active ? 23 : 16);
      glow.addColorStop(0, isAtk ? `rgba(253, 186, 116, ${pulse})` : `rgba(125, 211, 252, ${pulse})`);
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, active ? 23 : 16, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.rotate(time * (active ? 2.1 : 0.55) + b.id);
      ctx.strokeStyle = isAtk
        ? `rgba(251, 146, 60, ${active ? 0.85 : 0.32})`
        : `rgba(56, 189, 248, ${active ? 0.85 : 0.32})`;
      ctx.lineWidth = active ? 2.1 : 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, active ? 16 : 12.5, -0.6, 0.6);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, active ? 16 : 12.5, Math.PI - 0.6, Math.PI + 0.6);
      ctx.stroke();
      ctx.restore();
    } else if (b.kind === 'advResearch') {
      const r = spec.radius;
      const sp = spriteBank.get('advResearch', b.faction);
      if (sp) {
        const w = r * 2.3;
        const h = w / sp.aspect;
        ctx.drawImage(b.hitFlash > 0 ? sp.flash : sp.canvas, -w / 2, -h / 2, w, h);
      } else {
        // Procedural fallback octagonal reinforced dark-titanium platform
        ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : '#1b2230';
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (Math.PI / 4) * i + Math.PI / 8;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#0d1117';
        ctx.lineWidth = 2.6;
        ctx.stroke();

        ctx.strokeStyle = mainColor;
        ctx.lineWidth = 3;
        for (let i = 0; i < 4; i++) {
          const a = (Math.PI / 2) * i + Math.PI / 4;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (r * 0.56), Math.sin(a) * (r * 0.56));
          ctx.lineTo(Math.cos(a) * (r * 0.88), Math.sin(a) * (r * 0.88));
          ctx.stroke();
        }
      }

      // Live rotating harmonic quantum ring & pulsing core glint
      const active = b.researchKind !== null;
      ctx.save();
      ctx.rotate(time * (active ? 2.6 : 0.8) + b.id);
      ctx.strokeStyle = active ? 'rgba(216, 180, 254, 0.94)' : 'rgba(167, 139, 250, 0.62)';
      ctx.lineWidth = active ? 2.5 : 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.37, -0.75, 0.75);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.37, Math.PI - 0.75, Math.PI + 0.75);
      ctx.stroke();
      ctx.restore();

      const pulse = active ? 0.55 + Math.sin(time * 8) * 0.35 : 0.25 + Math.sin(time * 2.5) * 0.1;
      const coreCol =
        b.researchKind === 'siegeMode'
          ? `rgba(245, 158, 11, ${pulse})`
          : b.researchKind === 'tankArmor'
            ? `rgba(56, 189, 248, ${pulse})`
            : `rgba(192, 132, 252, ${pulse})`;
      const coreGlow = ctx.createRadialGradient(0, 0, 1, 0, 0, active ? 19 : 13);
      coreGlow.addColorStop(0, coreCol);
      coreGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = coreGlow;
      ctx.beginPath();
      ctx.arc(0, 0, active ? 19 : 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(0, 0, active ? 4.2 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.kind === 'sat') {
      const sp = spriteBank.get('sat', b.faction);
      if (sp) {
        const w = spec.radius * 2.22;
        const h = w / sp.aspect;
        ctx.drawImage(b.hitFlash > 0 ? sp.flash : sp.canvas, -w / 2, -h / 2, w, h);
      } else {
        ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : mainColor;
        ctx.beginPath();
        ctx.arc(0, 0, spec.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0d1117';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
      // Upgraded smooth feathered radar sweep wedge + telemetry ring
      const ready = b.scanCooldown <= 0.05;
      ctx.save();
      ctx.strokeStyle = ready ? 'rgba(34, 211, 238, 0.42)' : 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, 21, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(time * (ready ? 1.9 : 0.65) + b.id);
      const swGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, 22);
      swGrad.addColorStop(0, ready ? 'rgba(103, 232, 249, 0.55)' : 'rgba(148, 163, 184, 0.25)');
      swGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = swGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 22, -0.68, 0);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = ready ? 'rgba(165, 243, 252, 0.85)' : 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(3, 0);
      ctx.lineTo(21, 0);
      ctx.stroke();
      ctx.restore();
      if (ready && b.complete) {
        ctx.fillStyle = `rgba(34, 211, 238, ${0.45 + Math.sin(time * 5) * 0.35})`;
        ctx.beginPath();
        ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (b.kind === 'heliport') {
      const sp = spriteBank.get('heliport', b.faction);
      if (sp) {
        const w = spec.radius * 2.28;
        const h = w / sp.aspect;
        ctx.drawImage(b.hitFlash > 0 ? sp.flash : sp.canvas, -w / 2, -h / 2, w, h);
      } else {
        ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : '#2d333c';
        ctx.beginPath();
        ctx.roundRect(-spec.radius, -spec.radius, spec.radius * 2, spec.radius * 2, 8);
        ctx.fill();
        ctx.strokeStyle = '#0d1117';
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.strokeStyle = mainColor;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, spec.radius * 0.68, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(-12, -14); ctx.lineTo(-12, 14);
        ctx.moveTo(12, -14); ctx.lineTo(12, 14);
        ctx.moveTo(-12, 0); ctx.lineTo(12, 0);
        ctx.stroke();
      }
      // Subtle blinking amber perimeter helipad approach beacons
      if (b.complete) {
        const blink = 0.4 + Math.max(0, Math.sin(time * 4.5 + b.id)) * 0.6;
        ctx.fillStyle = `rgba(251, 191, 36, ${blink})`;
        const d = spec.radius * 0.72;
        for (const [bx, by] of [[-d, -d], [d, -d], [-d, d], [d, d]]) {
          ctx.beginPath();
          ctx.arc(bx, by, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.globalAlpha = 1;

    // Build scaffolding progress bar or damage HP bar
    if (!b.complete) {
      this.drawBar(ctx, -spec.radius * 0.8, -spec.radius - 12, spec.radius * 1.6, 6, b.buildProgress, '#60a5fa');
    } else if (selected || b.hp < b.maxHp) {
      const col = getHealthColor(b.hp, b.maxHp);
      this.drawBar(ctx, -spec.radius * 0.78, -spec.radius - 13, spec.radius * 1.56, 5, b.hp / b.maxHp, col);
    }

    // AA Battery reload progress bar directly under its HP bar:
    // fills during 4s reload, turns bright green when ready and stays full green until fired!
    if (b.complete && b.kind === 'aa') {
      const pct = 1 - Math.min(1, b.cooldownTimer / AA_RELOAD_TIME);
      const isLoaded = b.cooldownTimer <= 0.01;
      const barY = selected || b.hp < b.maxHp ? -spec.radius - 6 : -spec.radius - 8;
      this.drawBar(
        ctx,
        -spec.radius * 0.78,
        barY,
        spec.radius * 1.56,
        4.2,
        isLoaded ? 1 : pct,
        isLoaded ? '#22c55e' : '#f59e0b'
      );
    }

    // Overhead R&D / Adv. Research progress bar + label
    if (
      b.complete &&
      (b.kind === 'research' || b.kind === 'advResearch') &&
      b.researchKind !== null &&
      b.researchDuration > 0
    ) {
      const pct = Math.min(1, b.researchProgress / b.researchDuration);
      const barCol =
        b.researchKind === 'attack'
          ? '#f97316'
          : b.researchKind === 'defense' || b.researchKind === 'tankArmor'
            ? '#38bdf8'
            : b.researchKind === 'siegeMode'
              ? '#f59e0b'
              : '#c084fc';
      const by = selected || b.hp < b.maxHp ? -spec.radius - 23 : -spec.radius - 15;
      this.drawBar(ctx, -spec.radius * 0.82, by, spec.radius * 1.64, 6, pct, barCol);
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      const rem = Math.max(0, Math.ceil(b.researchDuration - b.researchProgress));
      const label =
        b.researchKind === 'attack'
          ? `ATK +${b.researchLevel} · ${rem}s`
          : b.researchKind === 'defense'
            ? `DEF +${b.researchLevel} · ${rem}s`
            : b.researchKind === 'buggyBoost'
              ? `TURBO · ${rem}s`
              : b.researchKind === 'tankArmor'
                ? `ARMOR · ${rem}s`
                : `SIEGE · ${rem}s`;
      ctx.strokeStyle = 'rgba(0,0,0,0.88)';
      ctx.lineWidth = 3;
      ctx.strokeText(label, 0, by - 4);
      ctx.fillStyle = barCol;
      ctx.fillText(label, 0, by - 4);
    }

    // Satellite cooldown bar underneath when recharging
    if (b.complete && b.kind === 'sat' && b.scanCooldown > 0.05) {
      const pct = 1 - Math.min(1, b.scanCooldown / SAT_SCAN_COOLDOWN);
      this.drawBar(ctx, -spec.radius * 0.78, spec.radius + 7, spec.radius * 1.56, 4.5, pct, '#22d3ee');
    }

    // Active production queue progress bar
    if (b.complete && b.queue.length > 0) {
      const cur = b.queue[0];
      this.drawBar(
        ctx,
        -spec.radius * 0.78,
        spec.radius + 7,
        spec.radius * 1.56,
        4,
        cur.progress / cur.duration,
        '#facc15'
      );
    }

    ctx.restore();
  }

  private drawUnit(
    ctx: CanvasRenderingContext2D,
    u: Unit,
    selected: boolean,
    time: number,
    inCover = false
  ): void {
    const spec = UNIT_SPECS[u.kind];
    const isFlying = Boolean(spec.isFlying);
    const ufc = getFactionColors(u.faction);
    const mainColor = ufc.main;
    const darkColor = ufc.dark;
    const hpColor = getHealthColor(u.hp, u.maxHp);

    ctx.save();
    ctx.translate(u.x, u.y);

    // Special ability active aura ring (Turbo Boost / Overdrive / Afterburners)
    if (u.specialTimer > 0) {
      const pulse = 0.65 + Math.sin(time * 14) * 0.3;
      ctx.strokeStyle =
        u.kind === 'transport'
          ? `rgba(251, 146, 60, ${pulse})`
          : u.kind === 'tank'
            ? `rgba(56, 189, 248, ${pulse})`
            : `rgba(192, 132, 252, ${pulse})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, spec.radius + 9 + pulse * 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Worker floating escape shimmer ring when phasing past blocking friendly objects
    if (u.kind === 'worker' && u.floatTimer > 0) {
      const pulse = 0.55 + Math.sin(time * 18) * 0.3;
      ctx.strokeStyle = `rgba(103, 232, 249, ${pulse})`;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, spec.radius + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Active Collection-Mode Transport Truck drop-off beacon ring
    if (u.kind === 'truck' && u.truckMode === 'collection') {
      const pulse = 0.55 + Math.sin(time * 4.5) * 0.25;
      ctx.strokeStyle = `rgba(45, 212, 191, ${pulse})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, spec.radius + 14 + (1 - pulse) * 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Hold Position anchor ring pip
    if (u.order === 'hold') {
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, spec.radius + 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Persistent spinning selection indicator: translucent ground circle + rotating partial arc
    if (selected) {
      const selCol =
        u.faction === this.activePlayerFaction ? SELECTION_COLORS.friendly : SELECTION_COLORS.enemy;
      const ringR = spec.radius + 5.5;
      const spinAngle = time * 2.2 + (u.id % 7) * 0.9;
      ctx.save();
      ctx.fillStyle = selCol;
      ctx.globalAlpha = 0.16;
      ctx.beginPath();
      ctx.arc(0, 0, ringR, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.36;
      ctx.strokeStyle = selCol;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.globalAlpha = 0.95;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, ringR + 1.2, spinAngle, spinAngle + Math.PI * 0.65);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, ringR + 1.2, spinAngle + Math.PI, spinAngle + Math.PI * 1.65);
      ctx.stroke();
      ctx.restore();
    }

    // Directional 3D ground contact shadow (offset farther for airborne flying units!)
    ctx.fillStyle = isFlying ? 'rgba(10, 8, 6, 0.28)' : 'rgba(10, 8, 6, 0.44)';
    ctx.beginPath();
    ctx.ellipse(
      isFlying ? 15 : 4,
      isFlying ? 19 : 5.5,
      spec.radius * (isFlying ? 0.92 : 1.04),
      spec.radius * (isFlying ? 0.72 : 0.88),
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Subtle green tree-cover defense ring when sheltered under a canopy
    if (inCover) {
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, spec.radius + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Subtle chassis vibration/bob synced to movement distance (or gentle hover bob for air units)
    const isMoving = u.vx * u.vx + u.vy * u.vy > 100;
    const bounce = isFlying
      ? Math.sin(time * 4.2 + u.id) * 2.2
      : isMoving
        ? Math.sin(u.moveDist * 0.32) * (u.kind === 'siege' ? 1.4 : 0.6)
        : 0;

    // Hull
    ctx.save();
    ctx.translate(0, bounce);
    ctx.rotate(u.angle);
    if (u.kind === 'worker') {
      const sp = spriteBank.get('worker', u.faction);
      if (sp) {
        const w = spec.radius * 2.75;
        const h = w / sp.aspect;
        ctx.drawImage(u.hitFlash > 0 ? sp.flash : sp.canvas, -w / 2 + 1, -h / 2, w, h);
      } else {
        ctx.fillStyle = '#272c34';
        ctx.fillRect(-11, -11, 22, 22);
        ctx.fillStyle = '#13161b';
        ctx.fillRect(-12, -13, 24, 5);
        ctx.fillRect(-12, 8, 24, 5);
        ctx.fillStyle = u.hitFlash > 0 ? '#ffffff' : mainColor;
        ctx.beginPath();
        ctx.roundRect(-8, -7, 16, 14, 3);
        ctx.fill();
        ctx.strokeStyle = '#11151b';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(9, -6, 6, 3);
        ctx.fillRect(9, 3, 6, 3);
      }

      // Carrying Ore or Gas visual glow right in the rover's rear cargo bed!
      if (u.carryKind === 'ore') {
        const glow = 0.8 + Math.sin(time * 8) * 0.2;
        ctx.fillStyle = `rgba(250, 204, 21, ${0.35 * glow})`;
        ctx.beginPath();
        ctx.arc(-8, 0, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f5c85a';
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(-8, 0, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (u.carryKind === 'gas') {
        const glow = 0.8 + Math.sin(time * 8) * 0.2;
        ctx.fillStyle = `rgba(45, 212, 191, ${0.38 * glow})`;
        ctx.beginPath();
        ctx.arc(-8, 0, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2dd4bf';
        ctx.strokeStyle = '#115e59';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(-8, 0, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // High-craft dual-core plasma mining cutter / repair arc with impact bloom & molten sparks
      if (u.isMining || u.isWorking) {
        const mining = u.isMining;
        const flicker = 0.72 + Math.sin(time * 34 + u.id * 2.1) * 0.28;
        const targetX = 25 + Math.sin(time * 17 + u.id) * 1.4;
        const targetY = Math.sin(time * 24 + u.id * 1.7) * 3.8;
        const outerCol = mining ? 'rgba(251, 146, 60, ' : 'rgba(56, 189, 248, ';
        const midCol = mining ? 'rgba(253, 224, 71, ' : 'rgba(186, 230, 253, ';

        // Soft ambient glow wash near the ore/hull work point
        const bloom = ctx.createRadialGradient(targetX, targetY, 0.5, targetX, targetY, 13 * flicker);
        bloom.addColorStop(0, `rgba(255, 255, 255, ${(0.88 * flicker).toFixed(2)})`);
        bloom.addColorStop(0.35, `${midCol}${(0.68 * flicker).toFixed(2)})`);
        bloom.addColorStop(0.7, `${outerCol}${(0.30 * flicker).toFixed(2)})`);
        bloom.addColorStop(1, `${outerCol}0)`);
        ctx.fillStyle = bloom;
        ctx.beginPath();
        ctx.arc(targetX, targetY, 13 * flicker, 0, Math.PI * 2);
        ctx.fill();

        // Twin ionized plasma beams converging from hydraulic emitter arms onto the work surface
        ctx.lineCap = 'round';
        for (const emitterY of [-4.6, 4.6]) {
          // Outer sheath
          ctx.strokeStyle = `${outerCol}${(0.58 * flicker).toFixed(2)})`;
          ctx.lineWidth = 4.6;
          ctx.beginPath();
          ctx.moveTo(13, emitterY);
          ctx.lineTo(targetX, targetY);
          ctx.stroke();

          // Hot yellow/cyan core
          ctx.strokeStyle = `${midCol}${(0.92 * flicker).toFixed(2)})`;
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(13, emitterY);
          ctx.lineTo(targetX, targetY);
          ctx.stroke();

          // White-hot center filament
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(13.5, emitterY);
          ctx.lineTo(targetX, targetY);
          ctx.stroke();

          // Tiny glowing emitter lens tip
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(13, emitterY, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }

        // Dynamic radial spark burst rays at the cutting contact point
        ctx.strokeStyle = mining ? '#fef08a' : '#e0f2fe';
        ctx.lineWidth = 1.15;
        for (let i = 0; i < 5; i++) {
          const sa = Math.sin(time * 28 + i * 2.3 + u.id) * 1.45 + Math.PI;
          const sLen = 3.5 + ((Math.sin(time * 43 + i * 3.1) + 1) * 0.5) * 6.5;
          ctx.beginPath();
          ctx.moveTo(targetX, targetY);
          ctx.lineTo(targetX + Math.cos(sa) * sLen, targetY + Math.sin(sa) * sLen);
          ctx.stroke();
        }

        // Throttled live bouncing molten sparks / mineral chips in world space
        if (Math.random() < 0.28) {
          const cosU = Math.cos(u.angle);
          const sinU = Math.sin(u.angle);
          const wx = u.x + targetX * cosU - targetY * sinU;
          const wy = u.y + targetX * sinU + targetY * cosU;
          const backAng = u.angle + Math.PI + (Math.random() - 0.5) * 1.65;
          const spd = 48 + Math.random() * 82;
          this.spawnParticle(
            wx,
            wy,
            Math.cos(backAng) * spd,
            Math.sin(backAng) * spd,
            0.18 + Math.random() * 0.18,
            1.7 + Math.random() * 1.1,
            mining ? (Math.random() < 0.6 ? '#fef08a' : '#f97316') : '#7dd3fc',
            'spark'
          );
        }
      }
    } else if (u.kind === 'buggy') {
      // Twin thruster flame plume during Turbo Boost!
      if (u.specialTimer > 0) {
        const fl = 9 + Math.random() * 8;
        ctx.fillStyle = 'rgba(192, 132, 252, 0.82)';
        ctx.beginPath();
        ctx.moveTo(-14, -4); ctx.lineTo(-14 - fl, -2.5); ctx.lineTo(-14, -1);
        ctx.moveTo(-14, 1); ctx.lineTo(-14 - fl, 2.5); ctx.lineTo(-14, 4);
        ctx.fill();
      }
      const sp = spriteBank.get('buggy', u.faction);
      if (sp) {
        const w = spec.radius * 2.5;
        const h = w / sp.aspect;
        ctx.drawImage(u.hitFlash > 0 ? sp.flash : sp.canvas, -w / 2, -h / 2, w, h);
      } else {
        ctx.fillStyle = '#11151b';
        ctx.fillRect(-10, -11, 6, 4);
        ctx.fillRect(4, -11, 6, 4);
        ctx.fillRect(-10, 7, 6, 4);
        ctx.fillRect(4, 7, 6, 4);
        ctx.fillStyle = u.hitFlash > 0 ? '#ffffff' : mainColor;
        ctx.beginPath();
        ctx.moveTo(13, 0);
        ctx.lineTo(-10, -8);
        ctx.lineTo(-13, 0);
        ctx.lineTo(-10, 8);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#0f1419';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(1, -4, 5, 8);
      }
      // Headlight beam cones
      ctx.fillStyle = 'rgba(254, 249, 195, 0.16)';
      ctx.beginPath();
      ctx.moveTo(15, -5); ctx.lineTo(30, -10); ctx.lineTo(30, -1); ctx.closePath();
      ctx.moveTo(15, 5); ctx.lineTo(30, 1); ctx.lineTo(30, 10); ctx.closePath();
      ctx.fill();
    } else if (u.kind === 'tank') {
      const sp = spriteBank.get('tank', u.faction);
      if (sp) {
        const w = spec.radius * 2.38;
        const h = w / sp.aspect;
        ctx.drawImage(u.hitFlash > 0 ? sp.flash : sp.canvas, -w / 2, -h / 2, w, h);
      } else {
        ctx.fillStyle = '#151920';
        ctx.beginPath();
        ctx.roundRect(-18, -15, 36, 8, 2);
        ctx.roundRect(-18, 7, 36, 8, 2);
        ctx.fill();
        ctx.fillStyle = u.hitFlash > 0 ? '#ffffff' : darkColor;
        ctx.beginPath();
        ctx.roundRect(-15, -10, 30, 20, 4);
        ctx.fill();
        ctx.strokeStyle = '#0e1217';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.fillStyle = u.hitFlash > 0 ? '#ffffff' : mainColor;
        ctx.fillRect(-10, -7, 20, 14);
      }
      // Reactive Explosive Armor active shimmer
      if (u.specialTimer > 0) {
        const pulse = 0.5 + Math.sin(time * 12) * 0.3;
        ctx.strokeStyle = `rgba(56, 189, 248, ${pulse})`;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.roundRect(-21, -15, 42, 30, 6);
        ctx.stroke();
        ctx.fillStyle = `rgba(125, 211, 252, ${pulse * 0.25})`;
        ctx.fill();
      }
    } else if (u.kind === 'truck') {
      // Upgraded 3D Metallic Transport Truck (tracked cargo trailer + hitch + semi-truck cab)
      const deployRatio =
        u.truckMode === 'collection'
          ? 1
          : u.truckMode === 'transforming'
            ? u.truckTargetMode === 'collection'
              ? u.truckTransformTimer / TRUCK_TRANSFORM_TIME
              : 1 - u.truckTransformTimer / TRUCK_TRANSFORM_TIME
            : 0;

      if (deployRatio > 0.05) {
        const reach = 14 + deployRatio * 8;
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(-18, -10);
        ctx.lineTo(-22, -reach);
        ctx.moveTo(-4, -10);
        ctx.lineTo(-4, -reach);
        ctx.moveTo(-18, 10);
        ctx.lineTo(-22, reach);
        ctx.moveTo(-4, 10);
        ctx.lineTo(-4, reach);
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        for (const [ox, oy] of [
          [-22, -reach],
          [-4, -reach],
          [-22, reach],
          [-4, reach],
        ]) {
          ctx.fillRect(ox - 3, oy - 3, 6, 6);
        }
      }

      const tSp = spriteBank.get('truck', u.faction);
      if (tSp) {
        const w = spec.radius * 2.85;
        const h = w / tSp.aspect;
        ctx.drawImage(u.hitFlash > 0 ? tSp.flash : tSp.canvas, -w / 2, -h / 2, w, h);
        // Live ore/gas cargo blocks stacked in flatbed trailer (left side)
        const totalLoads = Math.min(TRUCK_MAX_LOADS, u.truckLoads);
        if (totalLoads > 0) {
          const oreFrac = u.truckOre + u.truckGas > 0 ? u.truckOre / (u.truckOre + u.truckGas) : 0;
          const oreSlots = Math.round(totalLoads * oreFrac);
          for (let i = 0; i < totalLoads; i++) {
            const col = i % 5;
            const row = Math.floor(i / 5);
            ctx.fillStyle = i < oreSlots ? '#facc15' : '#2dd4bf';
            ctx.fillRect(-20 + col * 3.8, -5.8 + row * 6.5, 3.1, 5.0);
          }
        }
        // Subtle headlights
        ctx.fillStyle = 'rgba(254, 249, 195, 0.2)';
        ctx.beginPath();
        ctx.moveTo(26, -6); ctx.lineTo(40, -11); ctx.lineTo(40, -1); ctx.closePath();
        ctx.moveTo(26, 6); ctx.lineTo(40, 1); ctx.lineTo(40, 11); ctx.closePath();
        ctx.fill();
      } else {
        // Heavy steel treads
        ctx.fillStyle = '#11151b';
        ctx.beginPath();
        ctx.roundRect(-25, -13.5, 24, 6, 1.5);
        ctx.roundRect(-25, 7.5, 24, 6, 1.5);
        ctx.fill();

        // Trailer beveled steel body
        const trGrad = ctx.createLinearGradient(-26, -11, -26, 11);
        trGrad.addColorStop(0, u.hitFlash > 0 ? '#ffffff' : '#586370');
        trGrad.addColorStop(0.5, u.hitFlash > 0 ? '#ffffff' : '#2d333c');
        trGrad.addColorStop(1, '#151920');
        ctx.fillStyle = trGrad;
        ctx.beginPath();
        ctx.roundRect(-26, -10.5, 26, 21, 3);
        ctx.fill();
        ctx.strokeStyle = u.truckMode === 'collection' ? '#2dd4bf' : '#0f1419';
        ctx.lineWidth = u.truckMode === 'collection' ? 2.4 : 1.8;
        ctx.stroke();

        // Trailer hopper interior + 3D ore/gas cargo load crates
        ctx.fillStyle = '#11151b';
        ctx.fillRect(-23, -7.5, 20, 15);
        const totalLoads = Math.min(TRUCK_MAX_LOADS, u.truckLoads);
        if (totalLoads > 0) {
          const oreFrac = u.truckOre + u.truckGas > 0 ? u.truckOre / (u.truckOre + u.truckGas) : 0;
          const oreSlots = Math.round(totalLoads * oreFrac);
          for (let i = 0; i < totalLoads; i++) {
            const col = i % 5;
            const row = Math.floor(i / 5);
            ctx.fillStyle = i < oreSlots ? '#facc15' : '#2dd4bf';
            ctx.fillRect(-21.5 + col * 3.7, -5.5 + row * 6.2, 3, 4.8);
          }
        }
        ctx.fillStyle = '#64748b';
        ctx.fillRect(-1, -3, 7, 6);
        ctx.fillStyle = mainColor;
        ctx.fillRect(5, -8, 16, 16);
      }

      // Roof beacon
      const blink = 0.65 + Math.sin(time * 9) * 0.35;
      ctx.fillStyle =
        u.truckMode === 'collection'
          ? `rgba(45, 212, 191, ${blink})`
          : u.truckMode === 'transforming' || u.order === 'truckReturn'
            ? `rgba(251, 191, 36, ${blink})`
            : 'rgba(56, 189, 248, 0.9)';
      ctx.beginPath();
      ctx.arc(9, 0, 2.7, 0, Math.PI * 2);
      ctx.fill();
    } else if (u.kind === 'drone') {
      const sp = spriteBank.get('drone', u.faction);
      if (sp) {
        const w = spec.radius * 2.6;
        const h = w / sp.aspect;
        ctx.drawImage(u.hitFlash > 0 ? sp.flash : sp.canvas, -w / 2, -h / 2, w, h);
      } else {
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-10, -10); ctx.lineTo(10, 10);
        ctx.moveTo(10, -10); ctx.lineTo(-10, 10);
        ctx.stroke();
        ctx.fillStyle = u.hitFlash > 0 ? '#ffffff' : mainColor;
        ctx.beginPath();
        ctx.moveTo(13, 0); ctx.lineTo(-7, -7); ctx.lineTo(-11, 0); ctx.lineTo(-7, 7);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      // Subtle translucent spinning quad-rotor blur discs
      const rOff = 10.5;
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
      ctx.lineWidth = 1.4;
      for (const [rx, ry] of [[-rOff, -rOff], [rOff, -rOff], [-rOff, rOff], [rOff, rOff]]) {
        const ang = time * 26 + rx * 0.5 + ry * 0.3;
        ctx.beginPath();
        ctx.arc(rx, ry, 5.2, ang, ang + 2.1);
        ctx.stroke();
      }
      // Soft cyan optics pulse at nose
      ctx.fillStyle = getFactionColors(u.faction).text;
      ctx.beginPath();
      ctx.arc(7, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (u.kind === 'transport') {
      const sp = spriteBank.get('transport', u.faction);
      const w = spec.radius * 2.55;
      const h = sp ? w / sp.aspect : w;
      const nozzleX = -w * 0.42;
      const nacelleY = h * 0.255;

      // Twin jet-engine thruster flames (dramatic extended afterburner plumes when active!)
      const burning = u.specialTimer > 0;
      const flicker = 0.88 + Math.sin(time * 52 + u.id * 1.7) * 0.14;
      for (const side of [-1, 1]) {
        const ny = side * nacelleY;
        const flameLen = burning ? w * 0.78 * flicker : w * 0.16 * flicker;
        const flameW = burning ? 10.5 * flicker : 4.2;

        ctx.save();
        ctx.translate(nozzleX, ny);
        if (burning) {
          // Outer blazing orange-red plume
          const outer = ctx.createLinearGradient(0, 0, -flameLen, 0);
          outer.addColorStop(0, 'rgba(255, 237, 213, 0.96)');
          outer.addColorStop(0.28, 'rgba(251, 146, 60, 0.94)');
          outer.addColorStop(0.7, 'rgba(234, 88, 12, 0.68)');
          outer.addColorStop(1, 'rgba(185, 28, 28, 0)');
          ctx.fillStyle = outer;
          ctx.beginPath();
          ctx.moveTo(4, -flameW);
          ctx.quadraticCurveTo(-flameLen * 0.45, -flameW * 0.72, -flameLen, 0);
          ctx.quadraticCurveTo(-flameLen * 0.45, flameW * 0.72, 4, flameW);
          ctx.closePath();
          ctx.fill();

          // Inner white-amber supersonic diamond core
          const coreLen = flameLen * 0.56;
          const core = ctx.createLinearGradient(0, 0, -coreLen, 0);
          core.addColorStop(0, '#ffffff');
          core.addColorStop(0.55, 'rgba(254, 240, 138, 0.92)');
          core.addColorStop(1, 'rgba(251, 146, 60, 0)');
          ctx.fillStyle = core;
          ctx.beginPath();
          ctx.moveTo(2, -flameW * 0.48);
          ctx.lineTo(-coreLen, 0);
          ctx.lineTo(2, flameW * 0.48);
          ctx.closePath();
          ctx.fill();
        } else {
          // Idle/cruising twin cyan thruster glow
          const idleGrad = ctx.createLinearGradient(0, 0, -flameLen, 0);
          idleGrad.addColorStop(0, 'rgba(186, 230, 253, 0.85)');
          idleGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = idleGrad;
          ctx.beginPath();
          ctx.moveTo(2, -flameW);
          ctx.lineTo(-flameLen, 0);
          ctx.lineTo(2, flameW);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      if (sp) {
        ctx.drawImage(u.hitFlash > 0 ? sp.flash : sp.canvas, -w / 2, -h / 2, w, h);
      } else {
        ctx.fillStyle = u.hitFlash > 0 ? '#ffffff' : mainColor;
        ctx.beginPath();
        ctx.moveTo(spec.radius, 0);
        ctx.lineTo(spec.radius * 0.35, -spec.radius * 0.4);
        ctx.lineTo(-spec.radius * 0.9, -spec.radius * 0.36);
        ctx.lineTo(-spec.radius * 0.9, spec.radius * 0.36);
        ctx.lineTo(spec.radius * 0.35, spec.radius * 0.4);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else if (u.kind === 'siege') {
      const deployRatio =
        u.siegeMode === 'siege'
          ? 1
          : u.siegeMode === 'transformingToSiege'
            ? 1 - Math.max(0, u.siegeTransformTimer / SIEGE_TRANSFORM_TIME)
            : u.siegeMode === 'transformingToMobile'
              ? Math.max(0, u.siegeTransformTimer / SIEGE_TRANSFORM_TIME)
              : 0;

      // Ground anchor glow ring during transform or while deployed
      if (deployRatio > 0.04) {
        const ringR = 20 + deployRatio * 14;
        ctx.strokeStyle =
          u.siegeMode === 'siege'
            ? 'rgba(245, 158, 11, 0.65)'
            : `rgba(251, 191, 36, ${0.35 + Math.sin(time * 16) * 0.25})`;
        ctx.lineWidth = u.siegeMode === 'siege' ? 2.2 : 1.8;
        ctx.setLineDash(u.siegeMode === 'siege' ? [8, 6] : [4, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Smooth cohesive morph between matching mobile twin-railgun walker & splayed 4-pad deployed artillery form
      const spMob = spriteBank.get('siege', u.faction);
      const spDep = spriteBank.get('siegeDeployed', u.faction);
      const kick = u.recoil * 4.5;
      if (spDep && deployRatio > 0.02) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, deployRatio);
        const s = 0.86 + deployRatio * 0.14;
        const w = spec.radius * 3.05 * s;
        const h = w / spDep.aspect;
        ctx.drawImage(u.hitFlash > 0 ? spDep.flash : spDep.canvas, -w / 2 - kick, -h / 2, w, h);
        ctx.restore();
      }
      if (spMob && deployRatio < 0.98) {
        // Subtle articulated stride piston animation beneath the mobile chassis when walking
        const step = isMoving ? Math.sin(u.moveDist * 0.24) * 3.6 : 0;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - deployRatio);
        if (isMoving) {
          for (const [side, s] of [[-1, step], [1, -step]] as const) {
            const ly = side * 14.5;
            ctx.fillStyle = '#141921';
            ctx.strokeStyle = '#090c10';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.roundRect(-7 + s, ly - 3, 14, 6, 2);
            ctx.fill();
            ctx.stroke();
          }
        }
        const w = spec.radius * 2.48;
        const h = w / spMob.aspect;
        ctx.drawImage(u.hitFlash > 0 ? spMob.flash : spMob.canvas, -w / 2 - kick, -h / 2, w, h);
        ctx.restore();
      } else if (!spMob && !spDep) {
        ctx.fillStyle = u.hitFlash > 0 ? '#ffffff' : darkColor;
        ctx.beginPath();
        ctx.roundRect(-16, -13, 30, 26, 6);
        ctx.fill();
        ctx.strokeStyle = '#0f1318';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    ctx.restore();

    // Independent 3D Metallic Turrets for Tank / Buggy / Siege
    if (u.kind !== 'worker' && u.kind !== 'truck') {
      ctx.save();
      ctx.translate(0, bounce);
      ctx.rotate(u.turretAngle);
      const rec = u.recoil * 5.5;
      if (u.kind === 'tank') {
        // Long beveled steel cannon barrel with muzzle brake
        const bGrad = ctx.createLinearGradient(0, -3.5, 0, 3.5);
        bGrad.addColorStop(0, '#cbd5e1');
        bGrad.addColorStop(0.5, '#334155');
        bGrad.addColorStop(1, '#0f172a');
        ctx.fillStyle = bGrad;
        ctx.fillRect(4 - rec, -2.8, 23, 5.6);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(23 - rec, -3.6, 4.5, 7.2);

        // Beveled 3D armored turret dome
        const tGrad = ctx.createRadialGradient(-3, -3, 1.5, 0, 0, 12);
        tGrad.addColorStop(0, u.hitFlash > 0 ? '#ffffff' : getFactionColors(u.faction).light);
        tGrad.addColorStop(0.55, u.hitFlash > 0 ? '#ffffff' : mainColor);
        tGrad.addColorStop(1, darkColor);
        ctx.fillStyle = tGrad;
        ctx.beginPath();
        ctx.moveTo(9, -6);
        ctx.lineTo(11, 0);
        ctx.lineTo(9, 6);
        ctx.lineTo(-9, 8.5);
        ctx.lineTo(-12, 0);
        ctx.lineTo(-9, -8.5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#0e1217';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Commander hatch + optic
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(-3, -2, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(3, -1.5, 3.5, 3);
      } else if (u.kind === 'buggy') {
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(-1 - rec, -1.5, 14, 3);
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(-2, 0, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = getFactionColors(u.faction).text;
        ctx.beginPath();
        ctx.arc(-2, 0, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (u.kind === 'siege') {
        const spMob = spriteBank.get('siege', u.faction);
        const spDep = spriteBank.get('siegeDeployed', u.faction);
        const isSieged = u.siegeMode === 'siege';
        if (spMob || spDep) {
          // Painted Siege Walker already carries crisp twin railgun barrels; enhance with live glowing capacitor pulses & recoil
          const glowPulse = isSieged ? 0.72 + Math.sin(time * 9 + u.id) * 0.28 : 0.42 + u.recoil * 0.5;
          const coilLen = isSieged ? 11 : 7;
          const coilX = isSieged ? 17 - rec : 11 - rec;
          const coilGap = isSieged ? 8.2 : 7.6;
          for (const cy of [-coilGap, coilGap]) {
            ctx.fillStyle = isSieged
              ? `rgba(254, 240, 138, ${glowPulse.toFixed(2)})`
              : `rgba(245, 158, 11, ${(glowPulse * 0.75).toFixed(2)})`;
            ctx.beginPath();
            ctx.roundRect(coilX, cy - 1.3, coilLen, 2.6, 1.2);
            ctx.fill();
          }
          if (u.recoil > 0.15) {
            const muzzleX = (isSieged ? 31 : 24) - rec * 0.5;
            const mg = ctx.createRadialGradient(muzzleX, 0, 1, muzzleX, 0, 13 * u.recoil);
            mg.addColorStop(0, '#fff7ed');
            mg.addColorStop(0.5, 'rgba(249, 115, 22, 0.7)');
            mg.addColorStop(1, 'rgba(249, 115, 22, 0)');
            ctx.fillStyle = mg;
            ctx.beginPath();
            ctx.arc(muzzleX, 0, 13 * u.recoil, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          // Procedural fallback turret if sprites haven't finished decoding
          const barrelLen = isSieged ? 34 : 24;
          const barrelGap = isSieged ? 15.5 : 13.5;
          for (const py of [-barrelGap, barrelGap - 7.2]) {
            const pGrad = ctx.createLinearGradient(-7, py, -7, py + 7);
            pGrad.addColorStop(0, isSieged ? '#e2e8f0' : '#94a3b8');
            pGrad.addColorStop(0.5, '#334155');
            pGrad.addColorStop(1, '#0f172a');
            ctx.fillStyle = pGrad;
            ctx.fillRect(-7 - rec, py, barrelLen, 7.2);
            ctx.strokeStyle = '#0c1016';
            ctx.lineWidth = 1.2;
            ctx.strokeRect(-7 - rec, py, barrelLen, 7.2);
            ctx.fillStyle = isSieged ? '#fef08a' : '#f59e0b';
            ctx.fillRect(barrelLen - 11 - rec, py + 1.2, isSieged ? 8 : 4.2, 4.8);
          }
          const sGrad = ctx.createRadialGradient(-3, -3, 1.5, 0, 0, 11);
          sGrad.addColorStop(0, u.hitFlash > 0 ? '#ffffff' : getFactionColors(u.faction).light);
          sGrad.addColorStop(0.55, u.hitFlash > 0 ? '#ffffff' : mainColor);
          sGrad.addColorStop(1, darkColor);
          ctx.fillStyle = sGrad;
          ctx.beginPath();
          ctx.arc(-1, 0, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = isSieged ? '#f59e0b' : '#0e1217';
          ctx.lineWidth = isSieged ? 2.2 : 1.8;
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Crisp HP bar (always colored Green / Yellow / Red!)
    if (selected || u.hp < u.maxHp) {
      const bw = spec.radius * 2.1;
      this.drawBar(ctx, -bw / 2, -spec.radius - 10, bw, 4, u.hp / u.maxHp, hpColor);
    }

    // Subtle violet indicator when a worker has a command queued after building
    if (u.kind === 'worker' && u.queuedOrder) {
      ctx.fillStyle = '#a78bfa';
      ctx.strokeStyle = '#1e1b4b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(spec.radius + 6, -spec.radius - 5, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Subtle green shield/cover pip beside ground units sheltered under trees
    if (inCover) {
      ctx.fillStyle = '#22c55e';
      ctx.strokeStyle = '#052e16';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(spec.radius + 7, -spec.radius - 1);
      ctx.lineTo(spec.radius + 11.5, -spec.radius + 1);
      ctx.lineTo(spec.radius + 11, -spec.radius + 5.8);
      ctx.lineTo(spec.radius + 7, -spec.radius + 8.5);
      ctx.lineTo(spec.radius + 3, -spec.radius + 5.8);
      ctx.lineTo(spec.radius + 2.5, -spec.radius + 1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Siege Mode transformation progress bar
    if (u.kind === 'siege' && (u.siegeMode === 'transformingToSiege' || u.siegeMode === 'transformingToMobile')) {
      const bw = spec.radius * 2.4;
      const pct =
        u.siegeMode === 'transformingToSiege'
          ? 1 - u.siegeTransformTimer / SIEGE_TRANSFORM_TIME
          : u.siegeTransformTimer / SIEGE_TRANSFORM_TIME;
      this.drawBar(ctx, -bw / 2, spec.radius + 9, bw, 4.5, pct, '#f59e0b');
    }

    // Transport Truck cargo / transformation progress bar
    if (u.kind === 'truck') {
      const bw = spec.radius * 2.2;
      if (u.truckMode === 'transforming') {
        this.drawBar(
          ctx,
          -bw / 2,
          spec.radius + 7,
          bw,
          4.5,
          u.truckTransformTimer / TRUCK_TRANSFORM_TIME,
          '#f59e0b'
        );
      } else if (u.truckLoads > 0 || u.truckMode === 'collection') {
        const cargoColor =
          u.truckLoads >= TRUCK_MAX_LOADS
            ? '#f59e0b'
            : u.truckGas > u.truckOre
              ? '#2dd4bf'
              : '#facc15';
        this.drawBar(
          ctx,
          -bw / 2,
          spec.radius + 7,
          bw,
          4.5,
          u.truckLoads / TRUCK_MAX_LOADS,
          cargoColor
        );
      }
    }

    // Air Transport cargo slot pips (8 slots)
    if (u.kind === 'transport') {
      const used = getTransportCargoUsed(u);
      if (used > 0 || selected) {
        const slotW = 5.5;
        const gap = 1.5;
        const totalW = TRANSPORT_CARGO_CAPACITY * slotW + (TRANSPORT_CARGO_CAPACITY - 1) * gap;
        const startX = -totalW / 2;
        const py = spec.radius + 9;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
        ctx.fillRect(startX - 2, py - 2, totalW + 4, 8);
        for (let i = 0; i < TRANSPORT_CARGO_CAPACITY; i++) {
          ctx.fillStyle = i < used ? '#fb923c' : 'rgba(148, 163, 184, 0.25)';
          ctx.fillRect(startX + i * (slotW + gap), py, slotW, 4);
        }
      }
    }

    ctx.restore();
  }

  private drawBar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    pct: number,
    color: string
  ): void {
    const clamped = Math.max(0, Math.min(1, pct));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * clamped, h);
  }
}
