import React from 'react';
import {
  Crosshair,
  Flame,
  Hammer,
  Radar,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Users,
  Zap,
} from 'lucide-react';
import {
  AnyResearchKind,
  BUILDING_SPECS,
  BuildingKind,
  FactionId,
  SAT_SCAN_COOLDOWN,
  SIEGE_SPLASH_RADIUS,
  SPECIAL_ABILITIES,
  UNIT_DEF_BONUS_PER_LVL,
  UNIT_SPECS,
  UNIT_TO_SPECIAL_RESEARCH,
  UnitKind,
  UnlockedSpecials,
  getFactionColors,
  getHealthGradientColor,
  getUnitWeaponMeta,
} from '../game/types';

export interface TacticalEntityStats {
  entityType: 'unit' | 'building' | 'resource';
  id: number;
  faction?: FactionId;
  isEnemy?: boolean;
  isFogSnapshot?: boolean;
  kind: UnitKind | BuildingKind | 'ore' | 'gas';
  hp?: number;
  maxHp?: number;
  amount?: number;
  maxAmount?: number;
  effectiveDamage?: number;
  attackLevel?: number;
  defenseLevel?: number;
  sieged?: boolean;
  kills?: number;
  complete?: boolean;
  buildProgress?: number;
  researchKind?: AnyResearchKind | null;
  researchProgress?: number;
  researchDuration?: number;
  scanCooldown?: number;
  queueCount?: number;
  unlockedSpecials?: UnlockedSpecials;
  specialTimer?: number;
  specialCooldown?: number;
}

function UpgradeBadge({ level, tone }: { level: number; tone: 'atk' | 'def' }) {
  const bg =
    tone === 'atk'
      ? 'linear-gradient(180deg, rgba(251,146,60,0.95) 0%, rgba(194,65,12,0.95) 100%)'
      : 'linear-gradient(180deg, rgba(96,165,250,0.95) 0%, rgba(29,78,216,0.95) 100%)';
  const border = tone === 'atk' ? 'rgba(254,215,170,0.85)' : 'rgba(191,219,254,0.85)';
  return (
    <span
      className="inline-flex items-center justify-center min-w-[14px] h-[14px] px-0.5 rounded-[3px] text-[8px] font-black leading-none text-white shrink-0 shadow-[0_1px_2px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.45)]"
      style={{ background: bg, border: `1px solid ${border}` }}
      title={`${tone === 'atk' ? 'Attack' : 'Armor'} Level ${level}`}
    >
      {level}
    </span>
  );
}

function WeaponIcon({ type }: { type: ReturnType<typeof getUnitWeaponMeta>['iconType'] }) {
  if (type === 'siege' || type === 'missile') return <Flame className="w-3 h-3 text-orange-300 shrink-0" />;
  if (type === 'shell') return <Crosshair className="w-3 h-3 text-amber-300 shrink-0" />;
  if (type === 'aa') return <Zap className="w-3 h-3 text-sky-300 shrink-0" />;
  return <Swords className="w-3 h-3 text-rose-300 shrink-0" />;
}

export function TacticalStatsCard({
  stats,
  className = '',
}: {
  stats: TacticalEntityStats | null;
  className?: string;
}) {
  if (!stats) {
    return (
      <div
        data-testid="tactical-stats-empty"
        className={`rounded-[9px] flex flex-col items-center justify-center gap-1 p-1.5 text-center ${className}`}
        style={{
          background:
            'linear-gradient(180deg, rgba(11,17,26,0.96) 0%, rgba(6,10,16,0.98) 100%)',
          boxShadow: 'inset 0 0 14px rgba(0,0,0,0.72), inset 0 1px 0 rgba(255,255,255,0.1)',
        }}
      >
        <Shield className="w-4 h-4 text-slate-500/70" />
        <span className="text-[8px] sm:text-[9px] font-bold uppercase tracking-wider text-slate-500 leading-tight">
          No Target
        </span>
      </div>
    );
  }

  const ownerFaction: FactionId = stats.faction ?? 0;
  const fc = getFactionColors(ownerFaction);

  if (stats.entityType === 'resource') {
    const isOre = stats.kind === 'ore';
    const cur = Math.round(stats.amount ?? 0);
    const max = Math.max(1, Math.round(stats.maxAmount ?? 1));
    const pct = Math.max(0, Math.min(100, (cur / max) * 100));
    const barCol = isOre ? '#facc15' : '#2dd4bf';
    return (
      <div
        data-testid="tactical-stats-card"
        data-entity-type="resource"
        className={`rounded-[9px] flex flex-col justify-between gap-1 p-1.5 overflow-hidden ${className}`}
        style={{
          background:
            'linear-gradient(180deg, rgba(18,22,28,0.96) 0%, rgba(9,12,16,0.99) 100%)',
          boxShadow: 'inset 0 0 14px rgba(0,0,0,0.72), inset 0 1px 0 rgba(255,255,255,0.14)',
        }}
      >
        <div className="flex items-center justify-between gap-1 border-b border-white/10 pb-0.5">
          <span
            className="text-[8px] sm:text-[9px] font-black uppercase tracking-wider truncate"
            style={{ color: barCol }}
          >
            {isOre ? 'Mineral Ore' : 'Gas Geyser'}
          </span>
        </div>
        <div className="flex flex-col gap-1 flex-1 justify-center">
          <div className="flex items-center justify-between text-[8px] sm:text-[9px] font-mono text-slate-200 tabular-nums leading-none">
            <span>Left</span>
            <span className="font-bold" style={{ color: barCol }}>
              {cur}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-black/80 overflow-hidden border border-white/15 shadow-inner">
            <div
              className="h-full rounded-full"
              style={{
                width: `${pct}%`,
                background: isOre
                  ? 'linear-gradient(90deg, #b45309 0%, #facc15 100%)'
                  : 'linear-gradient(90deg, #0f766e 0%, #5eead4 100%)',
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[8px] text-slate-400 font-mono leading-none">
            <span>Max</span>
            <span>{max}</span>
          </div>
        </div>
        <div className="flex items-center gap-1 pt-0.5 border-t border-white/10 text-[8px] text-slate-300 leading-none">
          <Users className="w-2.5 h-2.5 text-yellow-300 shrink-0" />
          <span className="truncate font-semibold">2 Workers max</span>
        </div>
      </div>
    );
  }

  if (stats.entityType === 'unit') {
    const kind = stats.kind as UnitKind;
    const spec = UNIT_SPECS[kind];
    const effDmg = stats.effectiveDamage ?? spec.damage;
    const weapon = getUnitWeaponMeta(kind, effDmg, stats.sieged, SIEGE_SPLASH_RADIUS);
    const atkLvl = stats.attackLevel ?? 0;
    const defLvl = stats.defenseLevel ?? 0;
    const flatArmor = defLvl * UNIT_DEF_BONUS_PER_LVL[kind];
    const isArmorUpgradable = UNIT_DEF_BONUS_PER_LVL[kind] > 0;
    const kills = stats.kills ?? 0;
    const special = SPECIAL_ABILITIES[kind];
    const reqResearch = UNIT_TO_SPECIAL_RESEARCH[kind];
    const specialUnlocked = Boolean(
      special && (!reqResearch || stats.unlockedSpecials?.[reqResearch])
    );

    return (
      <div
        data-testid="tactical-stats-card"
        data-entity-type="unit"
        className={`rounded-[9px] flex flex-col justify-between gap-0.5 p-1.5 overflow-hidden ${className}`}
        style={{
          background: stats.isEnemy
            ? 'linear-gradient(180deg, rgba(36,12,14,0.96) 0%, rgba(15,6,8,0.99) 100%)'
            : 'linear-gradient(180deg, rgba(13,22,34,0.96) 0%, rgba(7,12,20,0.99) 100%)',
          boxShadow: 'inset 0 0 14px rgba(0,0,0,0.72), inset 0 1px 0 rgba(255,255,255,0.14)',
        }}
      >
        <div
          className="flex items-center justify-between gap-1 border-b pb-0.5"
          style={{ borderColor: stats.isEnemy ? 'rgba(248,113,113,0.35)' : 'rgba(255,255,255,0.12)' }}
        >
          <span
            className="text-[8px] sm:text-[9px] font-black uppercase tracking-wide truncate leading-none"
            style={{ color: stats.isEnemy ? '#fca5a5' : '#e2e8f0' }}
          >
            {spec.shortLabel}
            {stats.sieged ? ' · S' : ''}
          </span>
          {stats.isEnemy && (
            <span className="text-[7px] font-black uppercase px-1 py-px rounded bg-red-600/80 text-white leading-none shrink-0">
              FOE
            </span>
          )}
        </div>

        {/* Stat Rows: Attack, Armor, Kills */}
        <div className="flex flex-col gap-0.5 flex-1 justify-center">
          {/* Attack row */}
          <div className="flex items-center justify-between gap-1 leading-none">
            <div className="flex items-center gap-0.5 min-w-0">
              <WeaponIcon type={weapon.iconType} />
              <span className="text-[8px] sm:text-[9px] font-mono font-bold text-slate-100 tabular-nums truncate">
                {weapon.minDmg > 0 ? `${weapon.minDmg}-${weapon.maxDmg}` : '—'}
              </span>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              {weapon.splashRadius > 0 && (
                <span
                  className="text-[7px] font-black px-0.5 rounded bg-orange-500/30 border border-orange-300/50 text-orange-200 leading-none"
                  title={`Splash radius ${weapon.splashRadius}`}
                >
                  SPL
                </span>
              )}
              {weapon.isUpgradable && atkLvl > 0 && (
                <UpgradeBadge level={atkLvl} tone="atk" />
              )}
            </div>
          </div>

          {/* Armor row */}
          <div className="flex items-center justify-between gap-1 leading-none">
            <div className="flex items-center gap-0.5">
              <Shield className="w-3 h-3 text-sky-300 shrink-0" />
              <span className="text-[8px] sm:text-[9px] font-mono font-bold text-slate-100 tabular-nums">
                {flatArmor}
              </span>
            </div>
            {isArmorUpgradable && defLvl > 0 && (
              <UpgradeBadge level={defLvl} tone="def" />
            )}
          </div>

          {/* Kills row */}
          <div className="flex items-center justify-between gap-1 leading-none">
            <div className="flex items-center gap-0.5">
              <Skull className="w-3 h-3 text-amber-300 shrink-0" />
              <span
                className="text-[8px] sm:text-[9px] font-mono font-bold text-amber-200 tabular-nums"
                data-testid="stats-kills"
              >
                {kills}
              </span>
            </div>
            <span className="text-[7px] uppercase tracking-wide text-slate-400">
              Kills
            </span>
          </div>
        </div>

        {/* Ability / Special Mini-Card */}
        {special && (
          <div className="flex items-center gap-1 pt-0.5 border-t border-white/10">
            <div
              data-testid="stats-ability-badge"
              data-unlocked={specialUnlocked ? 'true' : 'false'}
              className={`w-4 h-4 rounded-[3px] flex items-center justify-center border shrink-0 transition ${
                specialUnlocked ? 'shadow-sm' : 'grayscale opacity-45'
              }`}
              style={{
                backgroundColor: specialUnlocked ? `${fc.main}44` : 'rgba(30,41,59,0.8)',
                borderColor: specialUnlocked ? fc.light : 'rgba(148,163,184,0.35)',
              }}
              title={`${special.label}${specialUnlocked ? ' (Unlocked)' : ' (Locked)'}`}
            >
              <Sparkles className="w-2.5 h-2.5" style={{ color: specialUnlocked ? fc.light : '#94a3b8' }} />
            </div>
            <span
              className={`text-[7.5px] sm:text-[8px] font-bold truncate leading-none ${
                specialUnlocked ? 'text-slate-100' : 'text-slate-500'
              }`}
            >
              {special.label}
            </span>
          </div>
        )}
      </div>
    );
  }

  // Building stats view
  const bKind = stats.kind as BuildingKind;
  const bSpec = BUILDING_SPECS[bKind];
  const isArmed = bSpec.damage > 0;
  const hpCur = Math.round(stats.hp ?? bSpec.maxHp);
  const hpMax = Math.max(1, Math.round(stats.maxHp ?? bSpec.maxHp));
  const hpPct = Math.max(0, Math.min(100, (hpCur / hpMax) * 100));
  const hpCol = getHealthGradientColor(hpCur, hpMax);
  const bMinDmg = isArmed ? Math.max(1, Math.round(bSpec.damage * 0.88)) : 0;
  const bMaxDmg = isArmed ? Math.max(bMinDmg, Math.round(bSpec.damage * 1.12)) : 0;

  let progressLabel = '';
  let progressPct = 0;
  let progressColor = '#38bdf8';
  if (stats.complete === false) {
    progressLabel = 'Build';
    progressPct = Math.round((stats.buildProgress ?? 0) * 100);
    progressColor = '#38bdf8';
  } else if (stats.researchKind && stats.researchDuration && stats.researchDuration > 0) {
    progressLabel = 'Tech';
    progressPct = Math.round(((stats.researchProgress ?? 0) / stats.researchDuration) * 100);
    progressColor = '#c084fc';
  } else if (bKind === 'sat' && (stats.scanCooldown ?? 0) > 0.1) {
    progressLabel = 'CD';
    progressPct = Math.round(
      Math.max(0, Math.min(100, (1 - (stats.scanCooldown ?? 0) / SAT_SCAN_COOLDOWN) * 100))
    );
    progressColor = '#22d3ee';
  }

  return (
    <div
      data-testid="tactical-stats-card"
      data-entity-type="building"
      className={`rounded-[9px] flex flex-col justify-between gap-0.5 p-1.5 overflow-hidden ${className}`}
      style={{
        background: stats.isEnemy
          ? 'linear-gradient(180deg, rgba(36,12,14,0.96) 0%, rgba(15,6,8,0.99) 100%)'
          : 'linear-gradient(180deg, rgba(13,22,34,0.96) 0%, rgba(7,12,20,0.99) 100%)',
        boxShadow: 'inset 0 0 14px rgba(0,0,0,0.72), inset 0 1px 0 rgba(255,255,255,0.14)',
      }}
    >
      <div
        className="flex items-center justify-between gap-1 border-b pb-0.5"
        style={{ borderColor: stats.isEnemy ? 'rgba(248,113,113,0.35)' : 'rgba(255,255,255,0.12)' }}
      >
        <span
          className="text-[8px] sm:text-[9px] font-black uppercase tracking-wide truncate leading-none"
          style={{ color: stats.isEnemy ? '#fca5a5' : '#e2e8f0' }}
        >
          {bSpec.shortLabel}
        </span>
        {stats.isFogSnapshot ? (
          <span className="text-[7px] font-bold uppercase text-amber-300 leading-none shrink-0">
            OLD
          </span>
        ) : stats.isEnemy ? (
          <span className="text-[7px] font-black uppercase px-1 py-px rounded bg-red-600/80 text-white leading-none shrink-0">
            FOE
          </span>
        ) : null}
      </div>

      <div className="flex flex-col gap-0.5 flex-1 justify-center">
        {isArmed ? (
          <>
            <div className="flex items-center justify-between gap-1 leading-none">
              <div className="flex items-center gap-0.5">
                <WeaponIcon type={bKind === 'aa' ? 'aa' : 'shell'} />
                <span className="text-[8px] sm:text-[9px] font-mono font-bold text-slate-100 tabular-nums">
                  {bMinDmg}-{bMaxDmg}
                </span>
              </div>
              {bKind === 'aa' && (
                <span className="text-[7px] font-black px-0.5 rounded bg-sky-500/30 border border-sky-300/50 text-sky-200 leading-none">
                  AIR
                </span>
              )}
            </div>
            <div className="flex items-center justify-between gap-1 leading-none">
              <div className="flex items-center gap-0.5">
                <Skull className="w-3 h-3 text-amber-300 shrink-0" />
                <span className="text-[8px] sm:text-[9px] font-mono font-bold text-amber-200 tabular-nums">
                  {stats.kills ?? 0}
                </span>
              </div>
              <span className="text-[7px] uppercase text-slate-400">Kills</span>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[8px] font-mono leading-none">
              <span className="text-slate-400">HP</span>
              <span className="font-bold tabular-nums" style={{ color: hpCol }}>
                {hpCur}
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-black/80 overflow-hidden border border-white/15">
              <div className="h-full" style={{ width: `${hpPct}%`, backgroundColor: hpCol }} />
            </div>
          </div>
        )}
      </div>

      {progressLabel ? (
        <div className="flex flex-col gap-0.5 pt-0.5 border-t border-white/10">
          <div className="flex items-center justify-between text-[7.5px] font-mono leading-none text-slate-200">
            <span className="flex items-center gap-0.5">
              {progressLabel === 'Build' ? (
                <Hammer className="w-2.5 h-2.5 text-sky-300" />
              ) : progressLabel === 'CD' ? (
                <Radar className="w-2.5 h-2.5 text-cyan-300" />
              ) : (
                <Sparkles className="w-2.5 h-2.5 text-purple-300" />
              )}
              {progressLabel}
            </span>
            <span>{progressPct}%</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-black/80 overflow-hidden border border-white/15">
            <div className="h-full" style={{ width: `${progressPct}%`, backgroundColor: progressColor }} />
          </div>
        </div>
      ) : (stats.queueCount ?? 0) > 0 ? (
        <div className="flex items-center justify-between pt-0.5 border-t border-white/10 text-[8px] font-mono text-amber-200 leading-none">
          <span>Queue</span>
          <span className="font-bold">{stats.queueCount}</span>
        </div>
      ) : (
        <div className="pt-0.5 border-t border-white/10 text-[7px] sm:text-[7.5px] text-slate-400 leading-[1.15] line-clamp-2">
          {bSpec.role}
        </div>
      )}
    </div>
  );
}
