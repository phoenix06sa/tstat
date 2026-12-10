'use client';

import { useState } from 'react';
import type {
  CourtMatch,
  CourtSchedule,
  DivisionData,
  DivisionPool,
  TournamentData,
  View,
} from './types';
import { sameTeam } from './types';

export function WorkView({ data }: { data: TournamentData }) {
  return (
    <div>
      <div className="text-xs text-sky-400/90 font-semibold uppercase tracking-widest mb-3 px-1">Work Schedule</div>
      {data.workAssignments.length > 0 ? (
        <div className="space-y-2">
          {data.workAssignments.map((w, i) => (
            <div key={i} className="bg-slate-900/85 rounded-2xl border border-slate-800/90 ring-1 ring-white/[0.03] px-4 py-3.5 flex items-center gap-4">
              <div className="text-amber-300 font-mono tabular-nums text-sm font-semibold w-28 shrink-0">{w.date} {w.time}</div>
              <div className="min-w-0">
                <div className="text-slate-100 text-sm font-medium truncate">{w.play}</div>
                <div className="text-slate-400 text-xs">{w.court}</div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-slate-900/85 rounded-2xl border border-slate-800/90 p-6 text-center text-slate-400 text-sm">
          No work assignments scheduled right now.
        </div>
      )}
    </div>
  );
}

export function StandingsView({ data }: { data: TournamentData }) {
  const [filter, setFilter] = useState('');
  if (!data.finalStandings || data.finalStandings.length === 0) {
    return (
      <div className="bg-slate-900/85 rounded-2xl border border-slate-800/90 p-8 text-center">
        <div className="text-4xl mb-3">🏆</div>
        <div className="text-white font-semibold mb-1">Final standings aren&apos;t in yet</div>
        <div className="text-slate-400 text-sm">Coming at the end of the tournament — overall placements post once bracket play wraps up.</div>
      </div>
    );
  }
  const q = filter.trim().toLowerCase();
  const rows = q
    ? data.finalStandings.filter(s => s.teamName.toLowerCase().includes(q) || s.bracket.toLowerCase().includes(q))
    : data.finalStandings;

  return (
    <div className="space-y-3">
      <div className="text-xs text-sky-400/90 font-semibold uppercase tracking-widest px-1">Final Standings</div>
      {data.finalStandings.length > 16 && (
        <input
          type="text"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          placeholder="Filter by team or bracket…"
          className="w-full bg-slate-900/90 border border-slate-700/80 text-slate-100 text-sm rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-sky-500 placeholder-slate-500"
        />
      )}
      <div className="bg-slate-900/85 rounded-2xl border border-slate-800/90 ring-1 ring-white/[0.03] overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-slate-400 text-xs border-b border-slate-800 bg-slate-950/30">
              <th className="text-center px-3 py-2 w-10">Rank</th>
              <th className="text-left px-3 py-2">Team</th>
              <th className="text-right px-3 py-2 hidden sm:table-cell text-slate-500">Bracket</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s, i) => (
              <tr key={i} className={`border-b border-slate-800/80 last:border-0 ${s.isUs ? 'bg-amber-500/10' : ''}`}>
                <td className="text-center px-3 py-2.5">
                  <span className={`text-xs font-bold font-mono tabular-nums ${
                    s.overallRank === 1 ? 'text-amber-400' :
                    s.overallRank <= 3 ? 'text-slate-200' :
                    s.isUs ? 'text-amber-400' :
                    'text-slate-400'
                  }`}>
                    {s.tied ? 'T-' : ''}{s.overallRank}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <span className={`font-medium ${s.isUs ? 'text-amber-300' : 'text-slate-100'}`}>
                    {s.teamName}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right hidden sm:table-cell">
                  <span className="text-slate-500 text-xs">{s.bracket}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DivisionPoolsView({
  divisionLoading,
  divisionData,
  selectedTeam,
  onOpenView,
  onSelectTeam,
}: {
  divisionLoading: boolean;
  divisionData: DivisionData | null;
  selectedTeam: string;
  onOpenView: (v: View) => void;
  onSelectTeam: (teamCode: string) => void;
}) {
  const [filter, setFilter] = useState('');
  if (divisionLoading && !divisionData) {
    return <div className="flex items-center justify-center py-20 text-zinc-400">Loading division pools…</div>;
  }
  if (!divisionData) return null;

  const q = filter.trim().toLowerCase();
  const visiblePools = q
    ? divisionData.pools.filter(
        p =>
          p.name.toLowerCase().includes(q) ||
          p.courts.some(c => c.toLowerCase().includes(q)) ||
          p.standings.some(s => (s.teamName || '').toLowerCase().includes(q))
      )
    : divisionData.pools;

  const groups: Record<string, DivisionPool[]> = {};
  const order: string[] = [];
  for (const p of visiblePools) {
    const g = /\bPool\b/i.test(p.name)
      ? (p.name.replace(/\s*Pool\b.*$/i, '').trim() || 'Pools')
      : (p.name.match(/^(Round\s+\d+(?:\s+Group\s+\d+)?)\b/i)?.[1] || 'Pools');
    if (!groups[g]) { groups[g] = []; order.push(g); }
    groups[g].push(p);
  }

  return (
    <div className="space-y-4">
      {divisionData.poolPlayComplete && (
        <div className="bg-slate-900/85 rounded-2xl border border-emerald-500/35 p-5 text-center">
          <div className="text-3xl mb-2">✅</div>
          <div className="text-white font-semibold mb-1">Pool play is complete</div>
          <div className="text-slate-400 text-sm">
            Head to <button onClick={() => onOpenView('tracker')} className="text-sky-400 underline">Live Tracker</button> and pick a team to follow bracket play.
          </div>
        </div>
      )}
      {divisionData.pools.length > 4 && (
        <input
          type="text"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          placeholder="Search team, pool, or court…"
          className="w-full bg-slate-900/90 border border-slate-700/80 text-slate-100 text-sm rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-sky-500 placeholder-slate-500"
        />
      )}
      <div className="text-xs text-slate-400 px-1">Tap any team to open their tracker</div>
      {order.length === 0 && (
        <div className="bg-slate-900/85 rounded-2xl border border-slate-800/90 p-6 text-center text-slate-400 text-sm">
          No pools match “{filter.trim()}”.
        </div>
      )}
      {order.map(g => (
        <div key={g} className="space-y-2.5">
          {order.length > 1 && <div className="text-xs text-sky-400/90 font-semibold uppercase tracking-widest px-1">{g}</div>}
          {groups[g].map(p => (
            <div key={p.name} className="bg-slate-900/85 rounded-2xl border border-slate-800/90 ring-1 ring-white/[0.03] overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-slate-800 bg-slate-950/30">
                <div className="text-sm font-semibold text-white">{p.name}</div>
                {p.courts.length > 0 && <div className="text-xs text-slate-400 mt-0.5">{p.courts.join(' · ')}</div>}
              </div>
              <table className="w-full text-sm">
                <tbody>
                  {p.standings.map((s, i) => {
                    const isUs = sameTeam(s.teamCode, selectedTeam);
                    const clickable = !!s.teamCode;
                    return (
                      <tr
                        key={i}
                        onClick={() => clickable && onSelectTeam(s.teamCode)}
                        className={`border-b border-slate-800/70 last:border-0 ${isUs ? 'bg-amber-500/10' : ''} ${clickable ? 'cursor-pointer hover:bg-slate-800/50 active:bg-slate-800/80 transition-colors' : ''}`}
                      >
                        <td className="pl-3.5 py-2.5 w-6 text-center tabular-nums">
                          {s.finishRank ? <span className={`text-xs font-bold ${isUs ? 'text-amber-300' : 'text-slate-300'}`}>{s.finishRank}</span> : <span className="text-slate-500 text-xs">{i + 1}</span>}
                        </td>
                        <td className="px-2 py-2.5">
                          <div className={isUs ? 'text-amber-300 font-medium' : 'text-slate-100'}>{s.teamName}</div>
                          {s.displayCode && <div className="text-slate-500 text-xs">{s.displayCode}</div>}
                        </td>
                        <td className={`px-3.5 py-2.5 text-right text-xs font-mono tabular-nums whitespace-nowrap ${isUs ? 'text-amber-300' : 'text-slate-400'}`}>{s.matchesWon}-{s.matchesLost}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function SeedsView({
  divisionLoading,
  divisionData,
  selectedTeam,
  onSelectTeam,
}: {
  divisionLoading: boolean;
  divisionData: DivisionData | null;
  selectedTeam: string;
  onSelectTeam: (teamCode: string) => void;
}) {
  const [filter, setFilter] = useState('');
  if (divisionLoading && !divisionData) {
    return <div className="flex items-center justify-center py-20 text-zinc-400">Loading seeds…</div>;
  }
  if (!divisionData) return null;

  if (divisionData.seeds.length === 0) {
    return (
      <div className="bg-slate-900/85 rounded-2xl border border-slate-800/90 p-8 text-center">
        <div className="text-4xl mb-3">🔢</div>
        <div className="text-white font-semibold mb-1">No starting seeds published</div>
        <div className="text-slate-400 text-sm">This tournament didn’t list a starting overall ranking. When an event seeds teams, they show up here.</div>
      </div>
    );
  }

  const q = filter.trim().toLowerCase();
  const rows = q
    ? divisionData.seeds.filter(s => s.teamName.toLowerCase().includes(q) || (s.club || '').toLowerCase().includes(q))
    : divisionData.seeds;

  return (
    <div className="space-y-3">
      <div>
        <div className="text-xs text-sky-400/90 font-semibold uppercase tracking-widest mb-1 px-1">Tournament Seeding</div>
        <div className="text-xs text-slate-400 px-1">Starting overall ranking · tap any team to open their tracker</div>
      </div>
      {divisionData.seeds.length > 16 && (
        <input
          type="text"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          placeholder="Filter by team or club…"
          className="w-full bg-slate-900/90 border border-slate-700/80 text-slate-100 text-sm rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-sky-500 placeholder-slate-500"
        />
      )}
      <div className="bg-slate-900/85 rounded-2xl border border-slate-800/90 ring-1 ring-white/[0.03] overflow-hidden">
        <table className="w-full text-sm">
          <tbody>
            {rows.map(s => {
              const isUs = sameTeam(s.teamCode, selectedTeam);
              return (
                <tr
                  key={s.teamCode}
                  onClick={() => s.teamCode && onSelectTeam(s.teamCode)}
                  className={`border-b border-slate-800/70 last:border-0 cursor-pointer hover:bg-slate-800/50 active:bg-slate-800/80 transition-colors ${isUs ? 'bg-amber-500/10' : ''}`}
                >
                  <td className="pl-3.5 py-2.5 w-10 text-center">
                    <span className={`text-xs font-bold font-mono tabular-nums ${isUs ? 'text-amber-300' : s.seed <= 3 ? 'text-amber-400' : 'text-slate-400'}`}>{s.seed}</span>
                  </td>
                  <td className="px-2 py-2.5">
                    <div className={isUs ? 'text-amber-300 font-medium' : 'text-slate-100 font-medium'}>{s.teamName}</div>
                    {s.club && <div className="text-slate-500 text-xs">{s.club}</div>}
                  </td>
                  <td className="px-3.5 py-2.5 text-right text-slate-500 text-xs">{s.displayCode || ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function CourtPlayView({
  courtSchedLoading,
  courtSched,
  data,
  schedDay,
  schedCourt,
  onChangeDay,
  onChangeCourt,
}: {
  courtSchedLoading: boolean;
  courtSched: CourtSchedule | null;
  data: TournamentData | null;
  schedDay: string;
  schedCourt: string;
  onChangeDay: (d: string) => void;
  onChangeCourt: (c: string) => void;
}) {
  if (courtSchedLoading && !courtSched) {
    return <div className="flex items-center justify-center py-20 text-zinc-400">Loading court schedule…</div>;
  }
  if (!courtSched) return null;
  if (courtSched.matches.length === 0) {
    return <div className="bg-zinc-900 rounded-xl border border-zinc-700 p-6 text-center text-zinc-400 text-sm">No scheduled matches published yet.</div>;
  }

  const dayLabel = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const tid = data?.teamId;
  const ourName = (data?.team || '').toLowerCase();
  const t1Us = (m: CourtMatch) => (tid != null && String(m.team1Id) === String(tid)) || m.team1.toLowerCase() === ourName;
  const t2Us = (m: CourtMatch) => (tid != null && String(m.team2Id) === String(tid)) || m.team2.toLowerCase() === ourName;
  const dayMatches = courtSched.matches.filter(m => m.date === schedDay);
  const courtsForDay = [...new Set(dayMatches.map(m => m.court))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const effectiveCourt = schedCourt && courtsForDay.includes(schedCourt) ? schedCourt : '';
  const shown = (effectiveCourt ? dayMatches.filter(m => m.court === effectiveCourt) : dayMatches)
    .slice().sort((a, b) => a.start.localeCompare(b.start) || a.court.localeCompare(b.court, undefined, { numeric: true }));

  return (
    <div>
      <div className="text-xs text-sky-400/90 font-semibold uppercase tracking-widest mb-1 px-1">Court Play</div>
      <div className="text-xs text-slate-400 mb-3 px-1">Match schedule by day &amp; court · all divisions (bracket play); pool play is your division</div>
      <div className="flex gap-2 mb-3">
        <select value={schedDay} onChange={e => onChangeDay(e.target.value)}
          className="flex-1 bg-slate-900/90 border border-slate-700/80 text-slate-100 text-sm rounded-xl px-3 py-2.5 appearance-none focus:outline-none focus:border-sky-500">
          {courtSched.days.map(d => <option key={d} value={d}>{dayLabel(d)}</option>)}
        </select>
        <select value={effectiveCourt} onChange={e => onChangeCourt(e.target.value)}
          className="flex-1 bg-slate-900/90 border border-slate-700/80 text-slate-100 text-sm rounded-xl px-3 py-2.5 appearance-none focus:outline-none focus:border-sky-500">
          <option value="">All courts</option>
          {courtsForDay.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      {shown.length === 0 ? (
        <div className="bg-slate-900/85 rounded-2xl border border-slate-800/90 p-6 text-center text-slate-400 text-sm">No matches scheduled here.</div>
      ) : (
        <div className="bg-slate-900/85 rounded-2xl border border-slate-800/90 ring-1 ring-white/[0.03] divide-y divide-slate-800/80 overflow-hidden">
          {shown.map(m => {
            const us = t1Us(m) || t2Us(m);
            return (
              <div key={m.matchId} className={`px-3.5 py-2.5 ${us ? 'bg-amber-500/10' : ''}`}>
                <div className="flex items-center gap-2 text-[11px] text-slate-500 mb-0.5">
                  <span className="font-mono tabular-nums text-slate-300">{m.time}</span>
                  {!effectiveCourt && <span className="text-slate-400">{m.court}</span>}
                  <span className="truncate">{m.division}{m.play ? ` · ${m.play}` : ''}</span>
                  {m.hasScores && m.scoreText && <span className="ml-auto font-mono tabular-nums text-slate-300 shrink-0">{m.scoreText}</span>}
                </div>
                <div className="text-sm text-slate-100">
                  <span className={t1Us(m) ? 'text-amber-300 font-semibold' : ''}>{m.team1}</span>
                  <span className="text-slate-500"> vs </span>
                  <span className={t2Us(m) ? 'text-amber-300 font-semibold' : ''}>{m.team2}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
