import React from 'react';
import {
  ArrowLeft,
  Crosshair,
  Flag,
  Flame,
  Hammer,
  Hand,
  Link2,
  Navigation,
  PackageCheck,
  Pickaxe,
  Radar,
  Shield,
  Square,
  Truck,
  Wrench,
  Zap,
} from 'lucide-react';
import type { FactionId, RadialActionId, RadialItem } from '../game/types';
import { BuildingSilhouette, UnitSilhouette } from './UnitIcons';

export interface RadialWheelProps {
  visible: boolean;
  items: RadialItem[];
  dotX: number; // normalized -1..1 from right joypad
  dotY: number; // normalized -1..1 from right joypad
  hoveredIndex: number | null;
  menuTitle: string;
  accent?: string;
  pinned?: boolean; // when opened into a submenu or tapped open waiting for next stick drag or tap
  centerX?: number | null; // optional screen-space anchor (e.g. tapped building center)
  centerY?: number | null;
  showRedDot?: boolean;
  onPickItem?: (id: RadialActionId) => void;
  onCancel?: () => void;
}

const WHEEL_SIZE = 288;
const CX = WHEEL_SIZE / 2;
const CY = WHEEL_SIZE / 2;
const INNER_R = 54;
const OUTER_R = 126;
const GAP_RAD = 0.045;

function polar(cx: number, cy: number, r: number, angle: number): [number, number] {
  return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
}

function makeSectorPath(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  aStart: number,
  aEnd: number
): string {
  const [x1, y1] = polar(cx, cy, rOut, aStart);
  const [x2, y2] = polar(cx, cy, rOut, aEnd);
  const [x3, y3] = polar(cx, cy, rIn, aEnd);
  const [x4, y4] = polar(cx, cy, rIn, aStart);
  const large = aEnd - aStart > Math.PI ? 1 : 0;
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 ${large} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function pickRadialIndex(dotX: number, dotY: number, count: number): number | null {
  if (count <= 0) return null;
  const mag = Math.hypot(dotX, dotY);
  if (mag < 0.34) return null;
  // Angle starting from top (-PI/2) clockwise
  let ang = Math.atan2(dotY, dotX) + Math.PI / 2;
  while (ang < 0) ang += Math.PI * 2;
  while (ang >= Math.PI * 2) ang -= Math.PI * 2;
  const step = (Math.PI * 2) / count;
  // Shift by half-step so sector 0 is centered straight up!
  const shifted = (ang + step / 2) % (Math.PI * 2);
  return Math.floor(shifted / step) % count;
}

function renderSectorIcon(icon: RadialItem['icon'], color: string, accent: string, faction: FactionId) {
  const cls = 'w-6 h-6';
  switch (icon) {
    case 'attack':
      return <Crosshair className={cls} style={{ color }} />;
    case 'move':
      return <Navigation className={cls} style={{ color }} />;
    case 'patrol':
      return <Shield className={cls} style={{ color }} />;
    case 'mine':
      return <Pickaxe className={cls} style={{ color }} />;
    case 'build':
      return <Hammer className={cls} style={{ color }} />;
    case 'repair':
      return <Wrench className={cls} style={{ color }} />;
    case 'special':
      return <Zap className={cls} style={{ color }} />;
    case 'stop':
      return <Square className="w-5 h-5 fill-current" style={{ color }} />;
    case 'back':
      return <ArrowLeft className={cls} style={{ color }} />;
    case 'depot':
    case 'factory':
    case 'turret':
    case 'aa':
    case 'command':
    case 'research':
    case 'advResearch':
    case 'sat':
    case 'heliport':
      return <BuildingSilhouette kind={icon} accent={accent} faction={faction} className="w-7 h-7" />;
    case 'worker':
    case 'truck':
    case 'buggy':
    case 'tank':
    case 'siege':
    case 'drone':
    case 'transport':
      return <UnitSilhouette kind={icon} accent={accent} faction={faction} className="w-7 h-7" />;
    case 'collect':
      return <PackageCheck className={cls} style={{ color }} />;
    case 'transit':
      return <Truck className={cls} style={{ color }} />;
    case 'rally':
      return <Flag className={cls} style={{ color }} />;
    case 'upgradeAtk':
      return <Flame className={cls} style={{ color }} />;
    case 'upgradeDef':
      return <Shield className={cls} style={{ color }} />;
    case 'upgradeAirAtk':
      return <Flame className={cls} style={{ color }} />;
    case 'upgradeAirDef':
      return <Shield className={cls} style={{ color }} />;
    case 'satScan':
      return <Radar className={cls} style={{ color }} />;
    case 'follow':
      return <Link2 className={cls} style={{ color }} />;
    case 'hold':
      return <Hand className={cls} style={{ color }} />;
  }
}

function getShortSectorLabel(item: RadialItem): string {
  switch (item.id) {
    case 'rally':
      return 'Rally';
    case 'attackMove':
      return 'Attack';
    case 'move':
      return 'Move';
    case 'patrol':
      return 'Patrol';
    case 'mine':
      return 'Mine';
    case 'build':
      return 'Build';
    case 'repair':
      return 'Repair';
    case 'special':
      return 'Special';
    case 'stop':
      return 'Stop';
    case 'back':
      return 'Back';
    case 'truckCollect':
      return 'Deploy';
    case 'truckTransit':
      return 'Transit';
    case 'train_worker':
      return 'Worker';
    case 'train_truck':
      return 'Truck';
    case 'train_buggy':
      return 'Buggy';
    case 'train_tank':
      return 'Tank';
    case 'train_siege':
      return 'Siege';
    case 'train_drone':
      return 'Drone';
    case 'train_transport':
      return 'Transport';
    case 'build_research':
      return 'R&D Lab';
    case 'build_advResearch':
      return 'Adv R&D';
    case 'buildCat_advanced':
      return 'Advanced';
    case 'build_sat':
      return 'Sat Dish';
    case 'build_heliport':
      return 'Heliport';
    case 'upgrade_attack':
      return 'Attack+';
    case 'upgrade_defense':
      return 'Defense+';
    case 'upgrade_airAttack':
      return 'Air ATK+';
    case 'upgrade_airDefense':
      return 'Air DEF+';
    case 'specialRes_buggyBoost':
      return 'Turbo';
    case 'specialRes_tankArmor':
      return 'Armor';
    case 'specialRes_siegeMode':
      return 'Siege';
    case 'specialRes_transportAfterburners':
      return 'Burner';
    case 'special_transport':
      return 'Burner';
    case 'satScan':
      return 'Scan';
    case 'follow':
      return 'Follow';
    case 'hold':
      return 'Hold';
    case 'attackTarget':
      return 'Attack';
    case 'unsiege':
      return 'Un-Siege';
    default:
      return item.label.split(' ')[0];
  }
}

export function RadialCommandWheel({
  visible,
  items,
  dotX,
  dotY,
  hoveredIndex,
  menuTitle,
  accent = '#3b9eff',
  pinned = false,
  centerX = null,
  centerY = null,
  showRedDot = true,
  onPickItem,
  onCancel,
}: RadialWheelProps) {
  const hovered = hoveredIndex !== null ? items[hoveredIndex] ?? null : null;
  const step = items.length > 0 ? (Math.PI * 2) / items.length : Math.PI * 2;
  const dotRadius = 116;
  const dotPxX = dotX * dotRadius;
  const dotPxY = dotY * dotRadius;
  const [tapHoverIdx, setTapHoverIdx] = React.useState<number | null>(null);
  const activeIdx = hoveredIndex !== null ? hoveredIndex : tapHoverIdx;
  const activeItem = activeIdx !== null ? items[activeIdx] ?? null : null;

  // Clamp building-anchored wheel safely within viewport margins
  const hasCustomCenter = centerX !== null && centerY !== null;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
  const isCompact = vh < 500;
  const halfExtent = isCompact ? 120 : 158;
  const clampedX = hasCustomCenter
    ? Math.max(halfExtent, Math.min(vw - halfExtent, centerX!))
    : vw / 2;
  const clampedY = hasCustomCenter
    ? Math.max(halfExtent + 30, Math.min(vh - halfExtent + 10, centerY!))
    : vh / 2;

  return (
    <div
      role="dialog"
      aria-label={menuTitle}
      aria-hidden={!visible}
      data-testid="radial-command-wheel"
      className={`fixed inset-0 z-30 ${
        hasCustomCenter ? '' : 'flex items-center justify-center'
      } ${visible && pinned ? 'pointer-events-auto' : 'pointer-events-none'}`}
      onClick={() => {
        if (visible && pinned && onCancel) onCancel();
      }}
      style={{
        opacity: visible ? (pinned ? 0.92 : 0.68) : 0,
        transform: visible ? 'scale(1)' : 'scale(0.92)',
        transition: 'opacity 260ms cubic-bezier(0.16, 1, 0.3, 1), transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      <div
        className={`relative flex items-center justify-center origin-center ${
          hasCustomCenter
            ? 'scale-[0.76] [@media(min-height:500px)]:scale-100'
            : 'mt-4 [@media(min-height:500px)]:mt-0 scale-[0.76] [@media(min-height:500px)]:scale-100'
        }`}
        style={
          hasCustomCenter
            ? {
                position: 'fixed',
                left: clampedX,
                top: clampedY,
                width: WHEEL_SIZE,
                height: WHEEL_SIZE,
                marginLeft: -WHEEL_SIZE / 2,
                marginTop: -WHEEL_SIZE / 2,
              }
            : { width: WHEEL_SIZE, height: WHEEL_SIZE }
        }
        onClick={(e) => e.stopPropagation()}
      >
        {/* Separate floating command label banner showing hovered action name & hint */}
        <div
          className="absolute -top-13 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-xl text-center whitespace-nowrap"
          style={{
            background: 'rgba(12, 16, 22, 0.94)',
            border: `1.5px solid ${activeItem ? (activeItem.disabled ? '#64748b' : activeItem.accent) : 'rgba(255,255,255,0.28)'}`,
            boxShadow: '0 6px 20px rgba(0,0,0,0.6)',
          }}
        >
          <div
            className="text-base font-bold tracking-wide leading-tight"
            style={{
              fontFamily: 'var(--font-display)',
              color: activeItem ? (activeItem.disabled ? '#94a3b8' : activeItem.accent) : '#f1f5f9',
            }}
          >
            {activeItem ? activeItem.label : hovered ? hovered.label : menuTitle}
            {(activeItem ?? hovered)?.costLabel ? ` · ${(activeItem ?? hovered)!.costLabel}` : ''}
            {activeItem?.disabled ? ' (Locked)' : ''}
          </div>
          <div className="text-[11px] text-slate-300 leading-tight">
            {activeItem
              ? activeItem.hint
              : showRedDot
                ? 'Tap an action or slide red dot & release'
                : 'Tap an option to train'}
          </div>
        </div>

        {/* Concentric 3D-Beveled Semi-Transparent Sector Ring */}
        <svg
          width={WHEEL_SIZE}
          height={WHEEL_SIZE}
          viewBox={`0 0 ${WHEEL_SIZE} ${WHEEL_SIZE}`}
        >
          <defs>
            <linearGradient id="rw-bevel" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(255,255,255,0.26)" />
              <stop offset="100%" stopColor="rgba(0,0,0,0.34)" />
            </linearGradient>
            <radialGradient id="rw-core" cx="50%" cy="40%" r="60%">
              <stop offset="0%" stopColor="rgba(40,48,60,0.82)" />
              <stop offset="100%" stopColor="rgba(12,16,22,0.92)" />
            </radialGradient>
          </defs>

          {/* Outer subtle dark halo + crisp frame ring (cheap vector depth) */}
          <circle
            cx={CX}
            cy={CY + 3}
            r={OUTER_R + 7}
            fill="rgba(0,0,0,0.28)"
            stroke="rgba(255,255,255,0.2)"
            strokeWidth="1.5"
          />

          {/* Sector Wedges */}
          {items.map((item, idx) => {
            const centerAng = -Math.PI / 2 + idx * step;
            const half = Math.max(0.18, step / 2 - GAP_RAD);
            const isHovered = activeIdx === idx;
            const isDisabled = Boolean(item.disabled);
            const rOut = isHovered && !isDisabled ? OUTER_R + 8 : OUTER_R;
            const rIn = isHovered && !isDisabled ? INNER_R - 2 : INNER_R;
            const pathD = makeSectorPath(CX, CY, rIn, rOut, centerAng - half, centerAng + half);
            const depthD = makeSectorPath(CX, CY + 4, rIn, rOut, centerAng - half, centerAng + half);
            return (
              <g
                key={item.id}
                data-testid={`radial-sector-${item.id}`}
                data-disabled={isDisabled ? 'true' : 'false'}
                className={visible ? (isDisabled ? 'cursor-not-allowed pointer-events-auto' : 'cursor-pointer pointer-events-auto') : ''}
                style={{ opacity: isDisabled ? 0.62 : 1 }}
                onPointerEnter={() => setTapHoverIdx(idx)}
                onPointerLeave={() => setTapHoverIdx((cur) => (cur === idx ? null : cur))}
                onClick={(e) => {
                  e.stopPropagation();
                  if (visible && onPickItem) onPickItem(item.id);
                }}
              >
                {/* 3D bottom shadow bevel */}
                <path d={depthD} fill="rgba(0, 0, 0, 0.55)" />
                {/* Main translucent plate */}
                <path
                  d={pathD}
                  fill={isHovered ? (isDisabled ? 'rgba(51, 65, 85, 0.9)' : item.accent) : 'rgba(18, 24, 34, 0.92)'}
                  fillOpacity={isHovered && !isDisabled ? 0.84 : 0.88}
                  stroke={isHovered ? (isDisabled ? '#94a3b8' : '#ffffff') : 'rgba(255,255,255,0.34)'}
                  strokeWidth={isHovered ? 2.5 : 1.5}
                />
                {/* Top specular glass sheen */}
                <path d={pathD} fill="url(#rw-bevel)" opacity={isHovered && !isDisabled ? 0.5 : 0.35} />
              </g>
            );
          })}

          {/* Inner Core Circle (inner boundary of all buttons — hollow on building menus so the building shines through!) */}
          <circle
            cx={CX}
            cy={CY}
            r={INNER_R - 6}
            fill={showRedDot ? 'url(#rw-core)' : 'rgba(12, 16, 22, 0.14)'}
            stroke={showRedDot ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.45)'}
            strokeWidth={showRedDot ? '1.5' : '1.8'}
          />

          {/* Tether line from center to live red joystick dot */}
          {showRedDot && (
            <line
              x1={CX}
              y1={CY}
              x2={CX + dotPxX}
              y2={CY + dotPxY}
              stroke="rgba(239, 68, 68, 0.75)"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}
        </svg>

        {/* Sector Icons Positioned in the Middle of Each Annular Wedge */}
        {items.map((item, idx) => {
          const centerAng = -Math.PI / 2 + idx * step;
          const isHovered = activeIdx === idx;
          const isDisabled = Boolean(item.disabled);
          const iconR = isHovered && !isDisabled ? (INNER_R + OUTER_R + 6) / 2 : (INNER_R + OUTER_R) / 2;
          const ix = CX + Math.cos(centerAng) * iconR;
          const iy = CY + Math.sin(centerAng) * iconR;
          return (
            <div
              key={`ico-${item.id}`}
              className="absolute pointer-events-none flex flex-col items-center justify-center gap-0.5"
              style={{
                left: ix,
                top: iy,
                opacity: isDisabled ? 0.68 : 1,
                transform: `translate(-50%, -50%) scale(${isHovered && !isDisabled ? 1.14 : 1})`,
                transition: 'transform 120ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            >
              {renderSectorIcon(
                item.icon,
                isHovered && !isDisabled ? '#ffffff' : item.accent,
                accent,
                accent.toLowerCase() === '#ef4444' ? 1 : 0
              )}
              <span
                className="text-[10px] font-bold tracking-wide leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
                style={{
                  fontFamily: 'var(--font-display)',
                  color: isHovered && !isDisabled ? '#ffffff' : isDisabled ? '#cbd5e1' : '#f1f5f9',
                }}
              >
                {getShortSectorLabel(item)}
              </span>
              {item.costLabel && (
                <span className="text-[9px] font-mono font-bold text-amber-200 leading-none px-1 rounded bg-black/75">
                  {item.costLabel}
                </span>
              )}
            </div>
          );
        })}

        {/* Live Red Dot Representing Right Joystick Location */}
        {showRedDot && (
          <div
            className="absolute rounded-full pointer-events-none"
            data-testid="radial-red-dot"
            style={{
              width: 16,
              height: 16,
              left: CX + dotPxX,
              top: CY + dotPxY,
              transform: 'translate(-50%, -50%)',
              background: '#ef4444',
              border: '2.5px solid #ffffff',
              boxShadow: '0 0 10px rgba(239, 68, 68, 0.9), 0 2px 6px rgba(0,0,0,0.65)',
            }}
          />
        )}
      </div>
    </div>
  );
}
