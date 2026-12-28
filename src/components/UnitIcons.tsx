import { useSyncExternalStore } from 'react';
import {
  BUILDING_SPECS,
  UNIT_SPECS,
  getHealthGradientColor,
  type BuildingKind,
  type FactionId,
  type UnitKind,
} from '../game/types';
import { spriteBank, type SpriteKey } from '../game/sprites';
import workerPortraitUrl from '../assets/images/portrait_worker_1798315291720.jpg';
import buggyPortraitUrl from '../assets/images/portrait_buggy_1798315292354.jpg';
import tankPortraitUrl from '../assets/images/portrait_tank_1798315293177.jpg';
import siegePortraitUrl from '../assets/images/portrait_siege_1798315305713.jpg';
import truckPortraitUrl from '../assets/images/portrait_truck_1798315306671.jpg';
import dronePortraitUrl from '../assets/images/portrait_drone_1798315307505.jpg';
import transportPortraitUrl from '../assets/images/portrait_transport_v2_1798315360066.jpg';

export const UNIT_PORTRAITS: Record<UnitKind, string> = {
  worker: workerPortraitUrl,
  buggy: buggyPortraitUrl,
  tank: tankPortraitUrl,
  siege: siegePortraitUrl,
  truck: truckPortraitUrl,
  drone: dronePortraitUrl,
  transport: transportPortraitUrl,
};

function useSpriteVersion(): number {
  return useSyncExternalStore(
    (cb) => spriteBank.subscribe(cb),
    () => spriteBank.getVersion(),
    () => 0
  );
}

const UNIT_SPRITE_KEY: Record<UnitKind, SpriteKey> = {
  worker: 'worker',
  buggy: 'buggy',
  tank: 'tank',
  siege: 'siege',
  truck: 'truck',
  drone: 'drone',
  transport: 'transport',
};

const BUILDING_SPRITE_KEY: Partial<Record<BuildingKind, SpriteKey>> = {
  command: 'command',
  factory: 'factory',
  depot: 'depot',
  turret: 'turret',
  aa: 'aa',
  research: 'research',
  advResearch: 'advResearch',
  sat: 'sat',
  heliport: 'heliport',
};

export function OreIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <polygon points="12,2 20,8 17,20 7,21 4,10" fill="#d99b26" stroke="#3f2804" strokeWidth="1.8" />
      <polygon points="12,4 17,9 12,13 7,10" fill="#fde68a" />
      <polygon points="12,13 17,9 15.5,18 9,19" fill="#b45309" />
    </svg>
  );
}

export function GasIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M12 2.5C15.5 7 18.5 10.6 18.5 14.5a6.5 6.5 0 0 1-13 0C5.5 10.6 8.5 7 12 2.5Z" fill="#0d9488" stroke="#083344" strokeWidth="1.8" />
      <path d="M12 7c1.9 2.6 3.5 4.8 3.5 7.2a3.5 3.5 0 0 1-7 0C8.5 11.8 10.1 9.6 12 7Z" fill="#5eead4" />
    </svg>
  );
}

export function SupplyIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <polygon points="12,2.5 21,7 21,17 12,21.5 3,17 3,7" fill="#334155" stroke="#0f172a" strokeWidth="1.6" />
      <polygon points="12,2.5 21,7 12,11.5 3,7" fill="#4ade80" />
      <polygon points="3,7 12,11.5 12,21.5 3,17" fill="#22c55e" fillOpacity="0.85" />
      <polygon points="21,7 12,11.5 12,21.5 21,17" fill="#15803d" />
      <path d="M7.5 4.8L16.5 9.3" stroke="#fef08a" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function IdleWorkerIcon({
  className = 'w-5 h-5',
  active = false,
}: {
  className?: string;
  active?: boolean;
}) {
  const helmet = active ? '#fbbf24' : '#94a3b8';
  const rim = active ? '#f59e0b' : '#64748b';
  const zColor = active ? '#fef08a' : '#cbd5e1';
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      {/* Hard-hat worker silhouette */}
      <path
        d="M4.5 14a6.5 6.5 0 0 1 13 0v1.2h-13V14Z"
        fill={helmet}
        stroke="#0f172a"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <rect x="9.8" y="6.8" width="2.4" height="5.2" rx="0.9" fill="#fef3c7" fillOpacity={active ? 0.9 : 0.4} />
      <rect x="2.8" y="14.6" width="16.4" height="2.6" rx="1.2" fill={rim} stroke="#0f172a" strokeWidth="1.3" />
      <path d="M7.5 17.5a4.1 4.1 0 0 0 7 0" fill="none" stroke={active ? '#fde68a' : '#94a3b8'} strokeWidth="1.6" strokeLinecap="round" />
      {/* Tiny resting Z emblem indicating idle */}
      <path
        d="M17.2 4h3.6l-3.4 3.8h3.6"
        fill="none"
        stroke={zColor}
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function UnitSilhouette({
  kind,
  accent = '#3b9eff',
  faction,
  sieged = false,
  className = 'w-7 h-7',
}: {
  kind: UnitKind;
  accent?: string;
  faction?: FactionId;
  sieged?: boolean;
  className?: string;
}) {
  useSpriteVersion();
  const resolvedFaction: FactionId = faction ?? (accent.toLowerCase() === '#ef4444' ? 1 : 0);
  const spriteKey: SpriteKey = kind === 'siege' && sieged ? 'siegeDeployed' : UNIT_SPRITE_KEY[kind];
  const iconUrl = spriteBank.getIconUrl(spriteKey, resolvedFaction);

  if (iconUrl) {
    return (
      <img
        src={iconUrl}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={`${className} object-contain select-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]`}
      />
    );
  }

  if (kind === 'worker') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <rect x="4" y="6" width="20" height="4" rx="1" fill="#181d24" />
        <rect x="4" y="18" width="20" height="4" rx="1" fill="#181d24" />
        <rect x="6" y="8" width="14" height="12" rx="2" fill={accent} stroke="#0c1117" strokeWidth="1.6" />
        <rect x="19" y="9" width="5" height="3" fill="#e2e8f0" />
        <rect x="19" y="16" width="5" height="3" fill="#e2e8f0" />
        <rect x="9" y="11" width="6" height="6" rx="1" fill="#0f172a" opacity="0.55" />
      </svg>
    );
  }
  if (kind === 'buggy') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <rect x="5" y="6" width="5" height="3.5" fill="#11161d" />
        <rect x="16" y="6" width="5" height="3.5" fill="#11161d" />
        <rect x="5" y="18.5" width="5" height="3.5" fill="#11161d" />
        <rect x="16" y="18.5" width="5" height="3.5" fill="#11161d" />
        <polygon points="24,14 6,8 4,14 6,20" fill={accent} stroke="#0c1117" strokeWidth="1.5" />
        <rect x="11" y="11.5" width="5" height="5" fill="#e0f2fe" />
        <rect x="12" y="13" width="10" height="2" fill="#cbd5e1" />
      </svg>
    );
  }
  if (kind === 'tank') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <rect x="3" y="5" width="21" height="5" rx="1.5" fill="#11161d" />
        <rect x="3" y="18" width="21" height="5" rx="1.5" fill="#11161d" />
        <rect x="5" y="8" width="17" height="12" rx="2.5" fill={accent} stroke="#0c1117" strokeWidth="1.5" />
        <rect x="8" y="10" width="9" height="8" rx="2" fill="#e2e8f0" opacity="0.22" />
        <rect x="13" y="12.5" width="13" height="3" fill="#0f172a" />
        <circle cx="12" cy="14" r="4.3" fill={accent} stroke="#0c1117" strokeWidth="1.4" />
      </svg>
    );
  }
  if (kind === 'truck') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <rect x="2" y="6" width="14" height="3.2" rx="1" fill="#11161d" />
        <rect x="2" y="18.8" width="14" height="3.2" rx="1" fill="#11161d" />
        <rect x="2.5" y="8.5" width="13" height="11" rx="1.8" fill={accent} stroke="#0c1117" strokeWidth="1.4" />
        <rect x="4.5" y="10.5" width="9" height="7" rx="1" fill="#0f172a" opacity="0.55" />
        <rect x="6" y="12" width="3" height="4" rx="0.5" fill="#facc15" />
        <rect x="10" y="12" width="2.5" height="4" rx="0.5" fill="#2dd4bf" />
        <rect x="15" y="12.5" width="3.5" height="3" fill="#475569" />
        <rect x="18" y="6.8" width="6.5" height="2.6" rx="0.8" fill="#11161d" />
        <rect x="18" y="18.6" width="6.5" height="2.6" rx="0.8" fill="#11161d" />
        <polygon points="18,9 23.5,9 26,11.5 26,16.5 23.5,19 18,19" fill={accent} stroke="#0c1117" strokeWidth="1.4" />
        <rect x="21.5" y="10.8" width="2.8" height="6.4" rx="0.6" fill="#e0f2fe" />
      </svg>
    );
  }
  if (kind === 'drone') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <line x1="7" y1="7" x2="21" y2="21" stroke="#334155" strokeWidth="2.2" />
        <line x1="21" y1="7" x2="7" y2="21" stroke="#334155" strokeWidth="2.2" />
        <circle cx="7" cy="7" r="4" fill="rgba(148,163,184,0.45)" stroke="#0f172a" strokeWidth="1" />
        <circle cx="21" cy="7" r="4" fill="rgba(148,163,184,0.45)" stroke="#0f172a" strokeWidth="1" />
        <circle cx="7" cy="21" r="4" fill="rgba(148,163,184,0.45)" stroke="#0f172a" strokeWidth="1" />
        <circle cx="21" cy="21" r="4" fill="rgba(148,163,184,0.45)" stroke="#0f172a" strokeWidth="1" />
        <polygon points="20,14 11,9.5 9,14 11,18.5" fill={accent} stroke="#0c1117" strokeWidth="1.4" />
        <circle cx="15.5" cy="14" r="2" fill="#e0f2fe" />
      </svg>
    );
  }
  if (kind === 'transport') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <polygon points="10,2 15,2 16,10 10,10" fill={accent} stroke="#0c1117" strokeWidth="1.2" />
        <polygon points="10,26 15,26 16,18 10,18" fill={accent} stroke="#0c1117" strokeWidth="1.2" />
        <rect x="6" y="4.5" width="7" height="4.5" rx="1.5" fill="#475569" stroke="#0c1117" strokeWidth="1.1" />
        <rect x="6" y="19" width="7" height="4.5" rx="1.5" fill="#475569" stroke="#0c1117" strokeWidth="1.1" />
        <polygon points="4,9 21,9 26,14 21,19 4,19" fill={accent} stroke="#0c1117" strokeWidth="1.5" />
        <rect x="19" y="11" width="4" height="6" rx="1" fill="#e0f2fe" opacity="0.85" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
      <rect x="6" y="3" width="10" height="5" rx="1" fill="#1e242d" />
      <rect x="6" y="20" width="10" height="5" rx="1" fill="#1e242d" />
      <rect x="5" y="7" width="16" height="14" rx="3" fill={accent} stroke="#0c1117" strokeWidth="1.6" />
      <rect x="12" y="5" width="13" height="4.5" fill="#334155" stroke="#0c1117" strokeWidth="1" />
      <rect x="12" y="18.5" width="13" height="4.5" fill="#334155" stroke="#0c1117" strokeWidth="1" />
      <rect x="22" y="5.8" width="3" height="3" fill="#f59e0b" />
      <rect x="22" y="19.2" width="3" height="3" fill="#f59e0b" />
    </svg>
  );
}

export function BuildingSilhouette({
  kind,
  accent = '#3b9eff',
  faction,
  className = 'w-6 h-6',
}: {
  kind: BuildingKind;
  accent?: string;
  faction?: FactionId;
  className?: string;
}) {
  useSpriteVersion();
  const resolvedFaction: FactionId = faction ?? (accent.toLowerCase() === '#ef4444' ? 1 : 0);
  const spriteKey = BUILDING_SPRITE_KEY[kind];
  const iconUrl = spriteKey ? spriteBank.getIconUrl(spriteKey, resolvedFaction) : null;

  if (iconUrl) {
    return (
      <img
        src={iconUrl}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={`${className} object-contain select-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]`}
      />
    );
  }

  if (kind === 'command') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <polygon points="10,3 18,3 25,10 25,18 18,25 10,25 3,18 3,10" fill="#2d333c" stroke="#0c1117" strokeWidth="1.8" />
        <circle cx="14" cy="14" r="6.5" fill={accent} stroke="#0c1117" strokeWidth="1.4" />
        <rect x="8" y="13" width="12" height="2" fill="#e0f2fe" />
      </svg>
    );
  }
  if (kind === 'factory') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <rect x="3" y="5" width="22" height="18" rx="2.5" fill="#2d333c" stroke="#0c1117" strokeWidth="1.6" />
        <rect x="5" y="7" width="6" height="14" fill={accent} />
        <rect x="17" y="7" width="6" height="14" fill={accent} />
        <rect x="11" y="9" width="6" height="12" fill="#11151b" />
        <rect x="11" y="19" width="6" height="2.5" fill="#facc15" />
      </svg>
    );
  }
  if (kind === 'research') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <polygon points="9,3 19,3 25,9 25,19 19,25 9,25 3,19 3,9" fill="#2d333c" stroke="#0c1117" strokeWidth="1.6" />
        <circle cx="14" cy="14" r="7" fill="#0e7490" stroke={accent} strokeWidth="1.6" />
        <circle cx="14" cy="14" r="3.4" fill="#67e8f9" />
      </svg>
    );
  }
  if (kind === 'advResearch') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <polygon points="9,2.5 19,2.5 25.5,9 25.5,19 19,25.5 9,25.5 2.5,19 2.5,9" fill="#1e2432" stroke="#0c1117" strokeWidth="1.6" />
        <circle cx="14" cy="14" r="8" fill="#1e1b4b" stroke="#a855f7" strokeWidth="1.7" />
        <ellipse cx="14" cy="14" rx="8" ry="3.2" fill="none" stroke={accent} strokeWidth="1.3" transform="rotate(-35 14 14)" />
        <circle cx="14" cy="14" r="3.2" fill="#e9d5ff" />
      </svg>
    );
  }
  if (kind === 'sat') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <circle cx="14" cy="14" r="10.5" fill="#2d333c" stroke="#0c1117" strokeWidth="1.6" />
        <circle cx="14" cy="14" r="7" fill="#e2e8f0" stroke={accent} strokeWidth="1.5" />
        <path d="M10 17 L14 14 L18 10" stroke="#0f172a" strokeWidth="2" strokeLinecap="round" />
        <circle cx="18" cy="10" r="2" fill="#38bdf8" />
      </svg>
    );
  }
  if (kind === 'heliport') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <rect x="3" y="3" width="22" height="22" rx="3" fill="#2d333c" stroke="#0c1117" strokeWidth="1.6" />
        <circle cx="14" cy="14" r="8.5" fill="#1e293b" stroke={accent} strokeWidth="1.8" />
        <path d="M10.5 9.5v9M17.5 9.5v9M10.5 14h7" stroke="#f8fafc" strokeWidth="2.1" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'depot') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <rect x="4" y="4" width="20" height="20" rx="3" fill="#2d333c" stroke="#0c1117" strokeWidth="1.6" />
        <rect x="7" y="7" width="6" height="14" fill={accent} />
        <rect x="15" y="7" width="6" height="14" fill={accent} />
        <rect x="10" y="11" width="8" height="6" fill="#facc15" />
      </svg>
    );
  }
  if (kind === 'aa') {
    return (
      <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
        <polygon points="8.5,3 19.5,3 25,8.5 25,19.5 19.5,25 8.5,25 3,19.5 3,8.5" fill="#2d333c" stroke="#0c1117" strokeWidth="1.7" />
        <circle cx="14" cy="14" r="7.5" fill="#18212b" stroke={accent} strokeWidth="1.5" />
        <rect x="11" y="5.5" width="2.4" height="10.5" rx="1" fill="#e2e8f0" stroke="#0c1117" strokeWidth="0.6" />
        <rect x="14.6" y="5.5" width="2.4" height="10.5" rx="1" fill="#e2e8f0" stroke="#0c1117" strokeWidth="0.6" />
        <rect x="18" y="6.8" width="2.2" height="9.2" rx="1" fill="#e2e8f0" stroke="#0c1117" strokeWidth="0.6" />
        <circle cx="12.2" cy="5.6" r="1.2" fill="#22c55e" />
        <circle cx="15.8" cy="5.6" r="1.2" fill="#22c55e" />
        <circle cx="19.1" cy="6.8" r="1.2" fill="#22c55e" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
      <circle cx="14" cy="14" r="10" fill="#2d333c" stroke="#0c1117" strokeWidth="1.8" />
      <rect x="14" y="9.5" width="12" height="3" fill="#cbd5e1" />
      <rect x="14" y="15.5" width="12" height="3" fill="#cbd5e1" />
      <circle cx="14" cy="14" r="6" fill={accent} stroke="#0c1117" strokeWidth="1.5" />
    </svg>
  );
}

export function UnitPortraitFrame({
  unit,
  building,
  resource,
  accent = '#3b9eff',
  faction = 0,
  className = '',
}: {
  unit?: { kind: UnitKind; hp: number; maxHp: number; sieged?: boolean } | null;
  building?: { kind: BuildingKind; hp: number; maxHp: number; complete: boolean; buildProgress: number } | null;
  resource?: { kind: 'ore' | 'gas'; amount: number; maxAmount: number } | null;
  accent?: string;
  faction?: FactionId;
  className?: string;
}) {
  if (unit) {
    const portraitUrl = UNIT_PORTRAITS[unit.kind];
    const hpColor = getHealthGradientColor(unit.hp, unit.maxHp);
    const hpPct = Math.max(0, Math.min(100, (unit.hp / Math.max(1, unit.maxHp)) * 100));
    return (
      <div
        className={`relative overflow-hidden rounded-[9px] bg-[#080d14] ${className}`}
        data-testid="portrait-unit-frame"
        data-unit-kind={unit.kind}
      >
        <img
          src={portraitUrl}
          alt={UNIT_SPECS[unit.kind].label}
          draggable={false}
          className="w-full h-full object-cover object-top select-none"
        />
        {/* Subtle faction rim lighting & inner vignette for polished 3D monitor depth */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(148,163,184,0.08) 0%, rgba(0,0,0,0) 32%, rgba(2,6,12,0.88) 100%)',
            boxShadow: `inset 0 0 18px rgba(0,0,0,0.68), inset 0 1px 0 rgba(255,255,255,0.22)`,
          }}
        />
        {faction !== 0 && (
          <div
            className="absolute inset-0 pointer-events-none mix-blend-color opacity-35"
            style={{ backgroundColor: accent }}
          />
        )}
        {/* Scanline micro-sheen */}
        <div
          className="absolute inset-0 pointer-events-none opacity-20"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, transparent 1px, transparent 3px)',
          }}
        />
        {/* Bottom nameplate + <current> / <max> HP + red->yellow->green bar */}
        <div className="absolute inset-x-0 bottom-0 px-1.5 pb-1 pt-2 flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-1 leading-none">
            <span className="text-[8px] sm:text-[9px] font-bold tracking-wide text-slate-100 uppercase truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
              {UNIT_SPECS[unit.kind].shortLabel}
            </span>
            <span
              className="text-[7.5px] sm:text-[8.5px] font-mono font-bold tabular-nums shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
              style={{ color: hpColor }}
              data-testid="portrait-hp-text"
            >
              {Math.round(unit.hp)}/{Math.round(unit.maxHp)}
            </span>
          </div>
          <div className="w-full h-[4px] sm:h-[5px] rounded-full bg-black/85 overflow-hidden border border-white/15">
            <div
              className="h-full transition-[width] duration-100"
              style={{ width: `${hpPct}%`, backgroundColor: hpColor }}
            />
          </div>
        </div>
      </div>
    );
  }

  if (building) {
    const hpColor = getHealthGradientColor(building.hp, building.maxHp);
    const pct = building.complete
      ? Math.max(0, Math.min(100, (building.hp / Math.max(1, building.maxHp)) * 100))
      : Math.max(0, Math.min(100, building.buildProgress * 100));
    return (
      <div
        className={`relative overflow-hidden rounded-[9px] flex items-center justify-center ${className}`}
        data-testid="portrait-building-frame"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(30,58,95,0.72) 0%, rgba(11,18,28,0.96) 72%, rgba(4,8,14,1) 100%)',
          boxShadow: 'inset 0 0 20px rgba(0,0,0,0.78), inset 0 1px 0 rgba(255,255,255,0.16)',
        }}
      >
        <BuildingSilhouette
          kind={building.kind}
          accent={accent}
          faction={faction}
          className="w-[70%] h-[70%] drop-shadow-[0_4px_10px_rgba(0,0,0,0.85)]"
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: 'linear-gradient(180deg, rgba(255,255,255,0.06) 0%, rgba(0,0,0,0) 35%, rgba(2,6,12,0.88) 100%)',
          }}
        />
        <div className="absolute inset-x-0 bottom-0 px-1.5 pb-1 pt-2 flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-1 leading-none">
            <span className="text-[8px] sm:text-[9px] font-bold tracking-wide text-slate-100 uppercase truncate">
              {BUILDING_SPECS[building.kind].shortLabel}
            </span>
            <span
              className="text-[7.5px] sm:text-[8.5px] font-mono font-bold tabular-nums shrink-0"
              style={{ color: building.complete ? hpColor : '#38bdf8' }}
              data-testid="portrait-hp-text"
            >
              {building.complete ? `${Math.round(building.hp)}/${Math.round(building.maxHp)}` : `${Math.round(pct)}%`}
            </span>
          </div>
          <div className="w-full h-[4px] sm:h-[5px] rounded-full bg-black/85 overflow-hidden border border-white/15">
            <div
              className="h-full"
              style={{
                width: `${pct}%`,
                backgroundColor: building.complete ? hpColor : '#38bdf8',
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  if (resource) {
    const isOre = resource.kind === 'ore';
    const pct = Math.max(0, Math.min(100, (resource.amount / Math.max(1, resource.maxAmount)) * 100));
    const col = isOre ? '#facc15' : '#2dd4bf';
    return (
      <div
        className={`relative overflow-hidden rounded-[9px] flex items-center justify-center ${className}`}
        data-testid="portrait-resource-frame"
        style={{
          background: isOre
            ? 'radial-gradient(circle at 50% 42%, rgba(161,98,7,0.62) 0%, rgba(28,22,12,0.96) 72%, rgba(10,8,5,1) 100%)'
            : 'radial-gradient(circle at 50% 42%, rgba(15,118,110,0.65) 0%, rgba(10,28,28,0.96) 72%, rgba(5,12,12,1) 100%)',
          boxShadow: 'inset 0 0 20px rgba(0,0,0,0.78), inset 0 1px 0 rgba(255,255,255,0.16)',
        }}
      >
        {isOre ? (
          <OreIcon className="w-[58%] h-[58%] drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]" />
        ) : (
          <GasIcon className="w-[58%] h-[58%] drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]" />
        )}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: 'linear-gradient(180deg, rgba(255,255,255,0.06) 0%, rgba(0,0,0,0) 35%, rgba(2,6,12,0.88) 100%)',
          }}
        />
        <div className="absolute inset-x-0 bottom-0 px-1.5 pb-1 pt-2 flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-1 leading-none">
            <span className="text-[8px] sm:text-[9px] font-bold tracking-wide text-slate-100 uppercase truncate">
              {isOre ? 'Ore' : 'Gas'}
            </span>
            <span
              className="text-[7.5px] sm:text-[8.5px] font-mono font-bold tabular-nums shrink-0"
              style={{ color: col }}
              data-testid="portrait-hp-text"
            >
              {Math.round(resource.amount)}/{Math.round(resource.maxAmount)}
            </span>
          </div>
          <div className="w-full h-[4px] sm:h-[5px] rounded-full bg-black/85 overflow-hidden border border-white/15">
            <div className="h-full" style={{ width: `${pct}%`, backgroundColor: col }} />
          </div>
        </div>
      </div>
    );
  }

  // Standby tactical radar reticle when nothing is selected
  return (
    <div
      className={`relative overflow-hidden rounded-[9px] flex items-center justify-center ${className}`}
      data-testid="portrait-standby-frame"
      style={{
        background:
          'radial-gradient(circle at 50% 50%, rgba(20,44,68,0.52) 0%, rgba(9,14,22,0.96) 72%, rgba(5,8,13,1) 100%)',
        boxShadow: 'inset 0 0 22px rgba(0,0,0,0.85), inset 0 1px 0 rgba(255,255,255,0.12)',
      }}
    >
      <svg viewBox="0 0 100 100" className="w-[74%] h-[74%] opacity-75" aria-hidden="true">
        <circle cx="50" cy="50" r="38" fill="none" stroke="#38bdf8" strokeOpacity="0.28" strokeWidth="1.2" />
        <circle cx="50" cy="50" r="24" fill="none" stroke="#38bdf8" strokeOpacity="0.24" strokeWidth="1" strokeDasharray="4 4" />
        <circle cx="50" cy="50" r="10" fill="none" stroke="#38bdf8" strokeOpacity="0.4" strokeWidth="1.1" />
        <line x1="50" y1="6" x2="50" y2="94" stroke="#38bdf8" strokeOpacity="0.2" strokeWidth="1" />
        <line x1="6" y1="50" x2="94" y2="50" stroke="#38bdf8" strokeOpacity="0.2" strokeWidth="1" />
        <path d="M50 50 L50 12 A38 38 0 0 1 82 31 Z" fill="#38bdf8" fillOpacity="0.16" />
        <circle cx="50" cy="50" r="3" fill="#7dd3fc" fillOpacity="0.7" />
      </svg>
    </div>
  );
}
