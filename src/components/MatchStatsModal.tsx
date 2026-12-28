import React, { useState } from 'react';
import { Building2, Coins, Shield, Swords, Trophy } from 'lucide-react';
import {
  ALL_BUILDING_KINDS,
  ALL_UNIT_KINDS,
  BUILDING_SPECS,
  FactionId,
  MatchStats,
  SPECIAL_RESEARCH_ORDER,
  SPECIAL_RESEARCH_SPECS,
  UNIT_SPECS,
  UnlockedSpecials,
  getFactionColors,
} from '../game/types';

export interface EndPlayerSummary {
  faction: FactionId;
  name: string;
  oreCollected: number;
  gasCollected: number;
  unitsTrained: number;
  unitsLost: number;
  enemiesDestroyed: number;
  structuresLost: number;
  attackLevel: number;
  defenseLevel: number;
  airAttackLevel: number;
  airDefenseLevel: number;
  unlockedSpecials: UnlockedSpecials;
  stats: MatchStats;
}

export interface EndMatchSnapshot {
  won: boolean;
  time: number;
  myFaction: FactionId;
  mapName?: string;
  players: EndPlayerSummary[];
}

type StatsTab = 'overview' | 'units' | 'buildings' | 'economy';

interface MatchStatsModalProps {
  snapshot: EndMatchSnapshot;
  isMultiplayer: boolean;
  onTitle: () => void;
  onPlayAgain: () => void;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

function sumValues(record: Record<string, number>): number {
  let total = 0;
  for (const k in record) total += record[k] ?? 0;
  return total;
}

export function MatchStatsModal({
  snapshot,
  isMultiplayer,
  onTitle,
  onPlayAgain,
}: MatchStatsModalProps) {
  const [tab, setTab] = useState<StatsTab>('overview');
  const me =
    snapshot.players.find((p) => p.faction === snapshot.myFaction) ?? snapshot.players[0];

  const tabs: Array<{ id: StatsTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <Trophy className="w-3.5 h-3.5" /> },
    { id: 'units', label: 'Units', icon: <Swords className="w-3.5 h-3.5" /> },
    { id: 'buildings', label: 'Buildings', icon: <Building2 className="w-3.5 h-3.5" /> },
    { id: 'economy', label: 'Economy & Tech', icon: <Coins className="w-3.5 h-3.5" /> },
  ];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-2 sm:p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-label={snapshot.won ? 'Victory' : 'Defeat'}
      data-testid="match-stats-modal"
    >
      <div className="hud-panel rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col border border-white/20 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="shrink-0 px-4 sm:px-6 pt-4 pb-3 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Trophy
              className={`w-8 h-8 shrink-0 ${snapshot.won ? 'text-amber-400' : 'text-red-400'}`}
            />
            <div className="min-w-0">
              <h2
                className={`text-2xl sm:text-3xl font-bold tracking-wider leading-none ${
                  snapshot.won ? 'text-amber-300' : 'text-red-400'
                }`}
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {snapshot.won ? 'Victory' : 'Defeat'}
              </h2>
              <div className="text-[11px] sm:text-xs text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
                <span>Match Time: {formatDuration(snapshot.time)}</span>
                {snapshot.mapName && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span>{snapshot.mapName}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {me && (
            <div className="hidden sm:flex items-center gap-2 text-right">
              <div className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10">
                <div className="text-[10px] text-slate-400 uppercase tracking-wide">Peak Army</div>
                <div className="text-sm font-bold text-amber-300 tabular-nums">
                  {me.stats.maxArmyValue}
                </div>
              </div>
              <div className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10">
                <div className="text-[10px] text-slate-400 uppercase tracking-wide">Destroyed</div>
                <div className="text-sm font-bold text-white tabular-nums">
                  {me.enemiesDestroyed}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Tab Bar */}
        <div
          className="shrink-0 px-3 sm:px-6 pt-2.5 pb-2 border-b border-white/10 flex gap-1.5 overflow-x-auto"
          role="tablist"
          aria-label="Match statistics categories"
        >
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`stats-tab-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`hud-btn shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                  active
                    ? 'bg-sky-500/25 border-sky-400/70 text-sky-200'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4 space-y-4">
          {tab === 'overview' && (
            <>
              {me && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="rounded-lg bg-white/5 border border-white/10 p-2.5">
                    <div className="text-[10px] text-slate-400 uppercase">Enemies Destroyed</div>
                    <div className="text-xl font-bold tabular-nums text-white" style={{ fontFamily: 'var(--font-display)' }}>
                      {me.enemiesDestroyed}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/5 border border-white/10 p-2.5">
                    <div className="text-[10px] text-slate-400 uppercase">Peak Army Value</div>
                    <div className="text-xl font-bold tabular-nums text-orange-300" style={{ fontFamily: 'var(--font-display)' }}>
                      {me.stats.maxArmyValue}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/5 border border-white/10 p-2.5">
                    <div className="text-[10px] text-slate-400 uppercase">Ore Mined</div>
                    <div className="text-xl font-bold tabular-nums text-amber-300" style={{ fontFamily: 'var(--font-display)' }}>
                      {me.oreCollected}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/5 border border-white/10 p-2.5">
                    <div className="text-[10px] text-slate-400 uppercase">Gas Siphoned</div>
                    <div className="text-xl font-bold tabular-nums text-teal-300" style={{ fontFamily: 'var(--font-display)' }}>
                      {me.gasCollected}
                    </div>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto rounded-lg border border-white/10 bg-black/25">
                <table className="w-full text-xs text-left border-collapse min-w-[520px]">
                  <thead>
                    <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400">
                      <th className="py-2 px-3">Commander</th>
                      <th className="py-2 px-2 text-right">Produced</th>
                      <th className="py-2 px-2 text-right">Units Lost</th>
                      <th className="py-2 px-2 text-right">Destroyed</th>
                      <th className="py-2 px-2 text-right">Bldgs Built</th>
                      <th className="py-2 px-2 text-right">Bldgs Lost</th>
                      <th className="py-2 px-2 text-right">Upgrades</th>
                      <th className="py-2 px-3 text-right">Max Army</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.players.map((p) => {
                      const fc = getFactionColors(p.faction);
                      const isMe = p.faction === snapshot.myFaction;
                      return (
                        <tr
                          key={p.faction}
                          className={`border-b border-white/5 last:border-b-0 ${isMe ? 'bg-sky-500/10' : ''}`}
                        >
                          <td className="py-2 px-3 font-semibold text-white whitespace-nowrap">
                            <span
                              className="inline-block w-2.5 h-2.5 rounded-full mr-2 align-middle"
                              style={{ backgroundColor: fc.main }}
                            />
                            {p.name}
                            {isMe && <span className="ml-1.5 text-[10px] text-sky-300">(You)</span>}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-slate-200">
                            {sumValues(p.stats.unitsProduced)}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-red-300">
                            {p.unitsLost}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-emerald-300">
                            {p.enemiesDestroyed}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-slate-200">
                            {sumValues(p.stats.buildingsCreated)}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-red-300">
                            {p.structuresLost}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-purple-300">
                            {p.stats.upgradesResearched}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-amber-300 font-semibold">
                            {p.stats.maxArmyValue}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {tab === 'units' && (
            <div className="space-y-2.5">
              <div className="text-[11px] text-slate-400">
                Breakdown per player: <span className="text-sky-300 font-semibold">Produced</span> /{' '}
                <span className="text-red-300 font-semibold">Lost</span> /{' '}
                <span className="text-emerald-300 font-semibold">Enemy Kills</span>
              </div>
              <div className="overflow-x-auto rounded-lg border border-white/10 bg-black/25">
                <table className="w-full text-xs text-left border-collapse min-w-[460px]">
                  <thead>
                    <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400">
                      <th className="py-2 px-3">Unit Type</th>
                      {snapshot.players.map((p) => (
                        <th key={p.faction} className="py-2 px-2 text-right whitespace-nowrap">
                          <span
                            className="inline-block w-2 h-2 rounded-full mr-1.5"
                            style={{ backgroundColor: getFactionColors(p.faction).main }}
                          />
                          {p.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ALL_UNIT_KINDS.map((uk) => (
                      <tr key={uk} className="border-b border-white/5 last:border-b-0">
                        <td className="py-2 px-3 font-medium text-slate-100 whitespace-nowrap">
                          {UNIT_SPECS[uk].label}
                        </td>
                        {snapshot.players.map((p) => (
                          <td key={p.faction} className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                            <span className="text-sky-300">{p.stats.unitsProduced[uk] ?? 0}</span>
                            <span className="text-slate-600 mx-1">/</span>
                            <span className="text-red-300">{p.stats.unitsLost[uk] ?? 0}</span>
                            <span className="text-slate-600 mx-1">/</span>
                            <span className="text-emerald-300">{p.stats.unitsDestroyed[uk] ?? 0}</span>
                          </td>
                        ))}
                      </tr>
                    ))}
                    <tr className="bg-white/5 font-bold border-t border-white/15">
                      <td className="py-2 px-3 text-white">Total</td>
                      {snapshot.players.map((p) => (
                        <td key={p.faction} className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                          <span className="text-sky-300">{sumValues(p.stats.unitsProduced)}</span>
                          <span className="text-slate-600 mx-1">/</span>
                          <span className="text-red-300">{sumValues(p.stats.unitsLost)}</span>
                          <span className="text-slate-600 mx-1">/</span>
                          <span className="text-emerald-300">{sumValues(p.stats.unitsDestroyed)}</span>
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'buildings' && (
            <div className="space-y-2.5">
              <div className="text-[11px] text-slate-400">
                Breakdown per player: <span className="text-sky-300 font-semibold">Created</span> /{' '}
                <span className="text-red-300 font-semibold">Lost</span> /{' '}
                <span className="text-emerald-300 font-semibold">Destroyed</span>
              </div>
              <div className="overflow-x-auto rounded-lg border border-white/10 bg-black/25">
                <table className="w-full text-xs text-left border-collapse min-w-[460px]">
                  <thead>
                    <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400">
                      <th className="py-2 px-3">Structure</th>
                      {snapshot.players.map((p) => (
                        <th key={p.faction} className="py-2 px-2 text-right whitespace-nowrap">
                          <span
                            className="inline-block w-2 h-2 rounded-full mr-1.5"
                            style={{ backgroundColor: getFactionColors(p.faction).main }}
                          />
                          {p.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ALL_BUILDING_KINDS.map((bk) => (
                      <tr key={bk} className="border-b border-white/5 last:border-b-0">
                        <td className="py-2 px-3 font-medium text-slate-100 whitespace-nowrap">
                          {BUILDING_SPECS[bk].label}
                        </td>
                        {snapshot.players.map((p) => (
                          <td key={p.faction} className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                            <span className="text-sky-300">{p.stats.buildingsCreated[bk] ?? 0}</span>
                            <span className="text-slate-600 mx-1">/</span>
                            <span className="text-red-300">{p.stats.buildingsLost[bk] ?? 0}</span>
                            <span className="text-slate-600 mx-1">/</span>
                            <span className="text-emerald-300">{p.stats.buildingsDestroyed[bk] ?? 0}</span>
                          </td>
                        ))}
                      </tr>
                    ))}
                    <tr className="bg-white/5 font-bold border-t border-white/15">
                      <td className="py-2 px-3 text-white">Total</td>
                      {snapshot.players.map((p) => (
                        <td key={p.faction} className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                          <span className="text-sky-300">{sumValues(p.stats.buildingsCreated)}</span>
                          <span className="text-slate-600 mx-1">/</span>
                          <span className="text-red-300">{sumValues(p.stats.buildingsLost)}</span>
                          <span className="text-slate-600 mx-1">/</span>
                          <span className="text-emerald-300">{sumValues(p.stats.buildingsDestroyed)}</span>
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'economy' && (
            <div className="space-y-3">
              {snapshot.players.map((p) => {
                const fc = getFactionColors(p.faction);
                const unlockedList = SPECIAL_RESEARCH_ORDER.filter((rk) => p.unlockedSpecials[rk]);
                return (
                  <div
                    key={p.faction}
                    className="rounded-xl bg-black/25 border border-white/10 p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold text-sm text-white">
                        <span
                          className="w-3 h-3 rounded-full"
                          style={{ backgroundColor: fc.main }}
                        />
                        <span>{p.name}</span>
                      </div>
                      <span className="text-xs text-purple-300 font-semibold tabular-nums">
                        {p.stats.upgradesResearched} Upgrades Researched
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="rounded-lg bg-white/5 px-2.5 py-1.5">
                        <div className="text-[10px] text-slate-400">Ore Mined</div>
                        <div className="font-bold text-amber-300 tabular-nums">{p.oreCollected}</div>
                      </div>
                      <div className="rounded-lg bg-white/5 px-2.5 py-1.5">
                        <div className="text-[10px] text-slate-400">Gas Siphoned</div>
                        <div className="font-bold text-teal-300 tabular-nums">{p.gasCollected}</div>
                      </div>
                      <div className="rounded-lg bg-white/5 px-2.5 py-1.5">
                        <div className="text-[10px] text-slate-400">Max Army Value</div>
                        <div className="font-bold text-orange-300 tabular-nums">{p.stats.maxArmyValue}</div>
                      </div>
                      <div className="rounded-lg bg-white/5 px-2.5 py-1.5">
                        <div className="text-[10px] text-slate-400">Total Resources</div>
                        <div className="font-bold text-white tabular-nums">
                          {p.oreCollected + p.gasCollected}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-orange-500/15 border border-orange-400/30 text-orange-200">
                        <Swords className="w-3 h-3" /> Ground ATK Lv{p.attackLevel}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 text-sky-200">
                        <Shield className="w-3 h-3" /> Ground DEF Lv{p.defenseLevel}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-amber-200">
                        <Swords className="w-3 h-3" /> Air ATK Lv{p.airAttackLevel}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/30 text-cyan-200">
                        <Shield className="w-3 h-3" /> Air Armor Lv{p.airDefenseLevel}
                      </span>
                      {unlockedList.map((rk) => (
                        <span
                          key={rk}
                          className="px-2 py-0.5 rounded bg-purple-500/20 border border-purple-400/35 text-purple-200"
                        >
                          {SPECIAL_RESEARCH_SPECS[rk].label}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="shrink-0 px-4 sm:px-6 py-3 border-t border-white/10 flex gap-2.5">
          <button
            type="button"
            onClick={onTitle}
            className="hud-btn h-11 px-5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 font-medium text-sm"
          >
            Title
          </button>
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="hud-btn flex-1 h-11 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm"
          >
            {isMultiplayer ? 'Back to Lobby' : 'Play Again'}
          </button>
        </div>
      </div>
    </div>
  );
}
