import React, { useEffect, useRef } from 'react';
import { Camera } from '../game/renderer';
import {
  FOG_EXPLORED,
  FOG_VISIBLE,
  FogGrid,
  FogMemory,
  isPointVisible,
} from '../game/fog';
import {
  FactionId,
  GameState,
  MINIMAP_ALERT_TOTAL_MS,
  TERRAIN_X_TOTAL_SEC,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  getFactionColors,
  getMinimapAlertAlpha,
} from '../game/types';

export interface MinimapAlert {
  x: number;
  y: number;
  startedAtMs: number;
}

export interface MinimapMarker {
  x: number;
  y: number;
  color: string;
  startedAtMs: number;
}

interface MinimapProps {
  stateRef: React.MutableRefObject<GameState>;
  cameraRef: React.MutableRefObject<Camera>;
  viewportRef: React.MutableRefObject<{ w: number; h: number }>;
  fogRef?: React.MutableRefObject<FogGrid | null>;
  fogMemoryRef?: React.MutableRefObject<FogMemory | null>;
  alertsRef?: React.MutableRefObject<MinimapAlert[]>;
  terrainMarkersRef?: React.MutableRefObject<MinimapMarker[]>;
  faction?: FactionId;
  hasCommandMode?: boolean;
  onJump: (worldX: number, worldY: number) => void;
  onCommand?: (worldX: number, worldY: number, rightClick: boolean) => void;
  width?: number;
  height?: number;
}

export function Minimap({
  stateRef,
  cameraRef,
  viewportRef,
  fogRef,
  fogMemoryRef,
  alertsRef,
  terrainMarkersRef,
  faction = 0,
  hasCommandMode = false,
  onJump,
  onCommand,
  width = 120,
  height = 120,
}: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const c = canvasRef.current;
      const ctx = c?.getContext('2d');
      if (c && ctx) {
        const s = stateRef.current;
        const fog = fogRef?.current ?? null;
        const mem = fogMemoryRef?.current ?? null;
        const sx = width / WORLD_WIDTH;
        const sy = height / WORLD_HEIGHT;

        ctx.fillStyle = '#2d271f';
        ctx.fillRect(0, 0, width, height);

        // River water
        if (s.rivers && s.rivers.length > 0) {
          ctx.save();
          ctx.strokeStyle = '#1e5f7a';
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          for (const rv of s.rivers) {
            ctx.lineWidth = Math.max(2, rv.halfWidth * 2 * sx);
            ctx.beginPath();
            ctx.moveTo(rv.x1 * sx, rv.y1 * sy);
            ctx.lineTo(rv.x2 * sx, rv.y2 * sy);
            ctx.stroke();
          }
          ctx.restore();
        }
        // Bridges
        if (s.bridges && s.bridges.length > 0) {
          ctx.fillStyle = '#9ca3af';
          for (const br of s.bridges) {
            ctx.fillRect(
              (br.x - br.width / 2) * sx,
              (br.y - br.height / 2) * sy,
              Math.max(4, br.width * sx),
              Math.max(2.5, br.height * sy)
            );
          }
        }

        // High-ground plateaus
        if (s.elevations && s.elevations.length > 0) {
          for (const pl of s.elevations) {
            ctx.fillStyle = '#5c4d3a';
            ctx.beginPath();
            ctx.roundRect(
              pl.x * sx,
              pl.y * sy,
              pl.w * sx,
              pl.h * sy,
              Math.max(1.5, pl.cornerRadius * sx)
            );
            ctx.fill();
            ctx.strokeStyle = 'rgba(24, 18, 12, 0.72)';
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }

        // Natural ramps connecting high ground to low ground
        if (s.ramps && s.ramps.length > 0) {
          for (const r of s.ramps) {
            ctx.save();
            ctx.translate(r.x * sx, r.y * sy);
            ctx.rotate(r.angle);
            ctx.fillStyle = '#9c8360';
            ctx.fillRect(
              (-r.length * 0.5) * sx,
              (-r.width * 0.5) * sy,
              Math.max(2.5, r.length * sx),
              Math.max(2.5, r.width * sy)
            );
            ctx.restore();
          }
        }

        // Impassable rocky cliff walls
        if (s.cliffWalls && s.cliffWalls.length > 0) {
          ctx.save();
          ctx.strokeStyle = '#1f1914';
          ctx.lineCap = 'round';
          for (const cw of s.cliffWalls) {
            ctx.lineWidth = Math.max(2, cw.thickness * sx);
            ctx.beginPath();
            ctx.moveTo(cw.x1 * sx, cw.y1 * sy);
            ctx.lineTo(cw.x2 * sx, cw.y2 * sy);
            ctx.stroke();
          }
          ctx.restore();
        }

        // Obstacles
        ctx.fillStyle = '#4e4234';
        for (const o of s.obstacles) {
          ctx.beginPath();
          ctx.ellipse(o.x * sx, o.y * sy, Math.max(2, o.rx * sx), Math.max(2, o.ry * sy), o.angle, 0, Math.PI * 2);
          ctx.fill();
        }

        // Resources: live when visible; frozen last-seen snapshot from fogMemory when under shroud!
        for (const r of s.resources) {
          if (fog && !isPointVisible(fog, r.x, r.y)) {
            const snap = mem?.get(r.id);
            if (!snap || snap.entityType !== 'resource' || (snap.amount ?? 0) <= 0) continue;
            ctx.fillStyle = snap.kind === 'ore' ? '#c8a23a' : '#249f91';
            ctx.fillRect(snap.x * sx - 1.2, snap.y * sy - 1.2, 2.4, 2.4);
          } else {
            if (r.amount <= 0) continue;
            ctx.fillStyle = r.kind === 'ore' ? '#f5c85a' : '#2dd4bf';
            ctx.fillRect(r.x * sx - 1.2, r.y * sy - 1.2, 2.4, 2.4);
          }
        }

        // Friendly buildings (always live) + visible enemy buildings (live)
        for (const b of s.buildings) {
          if (b.faction !== faction && fog && !isPointVisible(fog, b.x, b.y)) continue;
          ctx.fillStyle = getFactionColors(b.faction).minimapBuilding;
          const sz = b.kind === 'command' ? 5 : 3.5;
          ctx.fillRect(b.x * sx - sz / 2, b.y * sy - sz / 2, sz, sz);
        }

        // Remembered enemy buildings inside fogged (previously seen) cells as last-seen snapshots
        if (fog && mem) {
          for (const entry of mem.values()) {
            if (entry.entityType !== 'building' || entry.faction === undefined || entry.faction === faction) continue;
            if (isPointVisible(fog, entry.x, entry.y)) continue;
            ctx.fillStyle = getFactionColors(entry.faction).ghostRgba;
            const sz = entry.kind === 'command' ? 5 : 3.5;
            ctx.fillRect(entry.x * sx - sz / 2, entry.y * sy - sz / 2, sz, sz);
          }
        }

        // Units (enemy units strictly hidden outside live + 1s linger vision!)
        for (const u of s.units) {
          if (fog && u.faction !== faction && !isPointVisible(fog, u.x, u.y)) continue;
          ctx.fillStyle = getFactionColors(u.faction).minimapUnit;
          ctx.fillRect(u.x * sx - 1.2, u.y * sy - 1.2, 2.4, 2.4);
        }

        // Fog of War cells on radar: 100% pure pitch black (#000000) unexplored!
        if (fog) {
          const cw = width / fog.cols;
          const ch = height / fog.rows;
          for (let r = 0; r < fog.rows; r++) {
            const off = r * fog.cols;
            for (let col = 0; col < fog.cols; col++) {
              const v = fog.cells[off + col];
              if (v === FOG_VISIBLE) continue;
              ctx.fillStyle = v === FOG_EXPLORED ? 'rgba(0, 0, 0, 0.52)' : '#000000';
              ctx.fillRect(col * cw, r * ch, cw + 0.45, ch + 0.45);
            }
          }
        }

        // Under-attack red rectangle flash (peak 0.40, 400ms cycle, 100ms break, 3 cycles)
        const nowMs = performance.now();
        if (alertsRef && alertsRef.current.length > 0) {
          const arr = alertsRef.current;
          for (let i = arr.length - 1; i >= 0; i--) {
            const elapsed = nowMs - arr[i].startedAtMs;
            if (elapsed >= MINIMAP_ALERT_TOTAL_MS) {
              arr.splice(i, 1);
              continue;
            }
            const alpha = getMinimapAlertAlpha(elapsed);
            if (alpha <= 0.005) continue;
            const rectW = Math.max(12, width * 0.14);
            const rectH = Math.max(12, height * 0.14);
            const rx = Math.max(0, Math.min(width - rectW, arr[i].x * sx - rectW / 2));
            const ry = Math.max(0, Math.min(height - rectH, arr[i].y * sy - rectH / 2));
            ctx.save();
            ctx.fillStyle = `rgba(239, 68, 68, ${alpha.toFixed(3)})`;
            ctx.fillRect(rx, ry, rectW, rectH);
            ctx.strokeStyle = `rgba(254, 202, 202, ${Math.min(1, alpha * 2.2).toFixed(3)})`;
            ctx.lineWidth = 1.25;
            ctx.strokeRect(rx, ry, rectW, rectH);
            ctx.restore();
          }
        }

        // Digital "X" terrain command markers on minimap
        if (terrainMarkersRef && terrainMarkersRef.current.length > 0) {
          const arr = terrainMarkersRef.current;
          const totalMs = TERRAIN_X_TOTAL_SEC * 1000;
          for (let i = arr.length - 1; i >= 0; i--) {
            const elapsed = nowMs - arr[i].startedAtMs;
            if (elapsed >= totalMs) {
              arr.splice(i, 1);
              continue;
            }
            const t = elapsed / totalMs;
            const alpha = t < 0.15 ? t / 0.15 : Math.max(0, 1 - (t - 0.15) / 0.85);
            const mx = arr[i].x * sx;
            const my = arr[i].y * sy;
            const arm = 4.2;
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.strokeStyle = arr[i].color;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(mx - arm, my - arm);
            ctx.lineTo(mx + arm, my + arm);
            ctx.moveTo(mx + arm, my - arm);
            ctx.lineTo(mx - arm, my + arm);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Camera rectangle
        const cam = cameraRef.current;
        const vp = viewportRef.current;
        const vw = (vp.w / cam.zoom) * sx;
        const vh = (vp.h / cam.zoom) * sy;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(cam.x * sx - vw / 2, cam.y * sy - vh / 2, vw, vh);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [stateRef, cameraRef, viewportRef, fogRef, fogMemoryRef, alertsRef, terrainMarkersRef, faction, width, height]);

  const toWorld = (e: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { wx: nx * WORLD_WIDTH, wy: ny * WORLD_HEIGHT };
  };

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      aria-label="Tactical radar minimap"
      className="rounded-md border border-white/25 cursor-crosshair touch-none block shadow-lg bg-black"
      style={{ width, height }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (onCommand) {
          const { wx, wy } = toWorld(e);
          onCommand(wx, wy, true);
        }
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button === 2) return;
        const { wx, wy } = toWorld(e);
        if (hasCommandMode && onCommand) {
          onCommand(wx, wy, false);
          return;
        }
        draggingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        onJump(wx, wy);
      }}
      onPointerMove={(e) => {
        e.stopPropagation();
        if (draggingRef.current) {
          const { wx, wy } = toWorld(e);
          onJump(wx, wy);
        }
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        draggingRef.current = false;
      }}
      onPointerCancel={(e) => {
        e.stopPropagation();
        draggingRef.current = false;
      }}
    />
  );
}
