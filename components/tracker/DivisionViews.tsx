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
import { SectionHeader } from './SectionHeader';

export function WorkView({ data }: { data: TournamentData }) {
  return (
    <div className="space-y-3">
      <SectionHeader
        emoji="🧹"
        title="Work Schedule"
        subtitle="When and where your team is assigned to ref"
        divider={false}
      />
      {data.workAssignments.length > 0 ? (
        <div className="space-y-2">
          {data.workAssignments.map((w, i) => (
            <div key={i} className="panel border-l-4 border-l-amber-400 px-4 py-3.5 flex items-center gap-4">
              <div className="text-amber-800 font-mono tnum text-sm font-semibold w-28 shrink-0">{w.date} {w.time}</div>
              <div className="min-w-0">
                <div className="text-fg text-sm font-medium truncate">{w.play}</div>
                <div className="text-muted text-xs">{w.court}</div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="panel p-6 text-center text-muted text-sm">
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
      <div className="panel p-8 text-center">
        <div className="text-4xl mb-3">🏆</div>
        <div className="heading text-fg mb-1">Final standings aren&apos;t in yet</div>
        <div className="text-muted text-sm">Coming at the end of the tournament — overall placements post once bracket play wraps up.</div>
      </div>
    );
  }
  const q = filter.trim().toLowerCase();
  const rows = q
    ? data.finalStandings.filter(s => s.teamName.toLowerCase().includes(q) || s.bracket.toLowerCase().includes(q))
    : data.finalStandings;

  return (
    <div className="space-y-3">
      <SectionHeader
        emoji="🏆"
        title="Final Standings"
        subtitle="Overall tournament placements"
        divider={false}
      />
      {data.finalStandings.length > 16 && (
        <input
          type="text"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          placeholder="Filter by team or bracket…"
          className="input"
        />
      )}
      <div className="panel overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="eyebrow border-b border-line bg-ink">
              <th className="text-center px-3 py-2 w-10 font-semibold">Rank</th>
              <th className="text-left px-3 py-2 font-semibold">Team</th>
              <th className="text-right px-3 py-2 hidden sm:table-cell font-semibold">Bracket</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s, i) => (
              <tr key={i} className={`border-b border-line last:border-0 ${s.isUs ? 'bg-[#edf3fc]' : ''}`}>
                <td className="text-center px-3 py-2.5">
                  <span className={`text-xs font-bold font-mono tnum ${
                    s.overallRank === 1 ? 'text-amber-700' :
                    s.overallRank <= 3 ? 'text-fg' :
                    s.isUs ? 'text-accent-hi' :
                    'text-muted'
                  }`}>
                    {s.tied ? 'T-' : ''}{s.overallRank}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <span className={`font-medium ${s.isUs ? 'text-accent-hi font-semibold' : 'text-fg'}`}>
                    {s.teamName}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right hidden sm:table-cell">
                  <span className="text-muted text-xs">{s.bracket}</span>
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
    return <div className="flex items-center justify-center py-20 text-muted">Loading division pools…</div>;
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
      <SectionHeader
        emoji="🏟️"
        title="Division Pool Play"
        subtitle="Tap any team to inspect their tracker — returns to your default team when you go back"
        divider={false}
      />
      {divisionData.poolPlayComplete && (
        <div className="panel border-l-4 border-l-emerald-500 p-5 text-center">
          <div className="text-3xl mb-2">✅</div>
          <div className="heading text-fg mb-1">Pool play is complete</div>
          <div className="text-muted text-sm">
            Head to <button onClick={() => onOpenView('tracker')} className="text-accent-hi font-medium underline">Live Tracker</button> and pick a team to follow bracket play.
          </div>
        </div>
      )}
      {divisionData.pools.length > 4 && (
        <input
          type="text"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          placeholder="Search team, pool, or court…"
          className="input"
        />
      )}
      {order.length === 0 && (
        <div className="panel p-6 text-center text-muted text-sm">
          No pools match “{filter.trim()}”.
        </div>
      )}
      {order.map(g => (
        <div key={g} className="space-y-2.5">
          {order.length > 1 && <div className="eyebrow !text-accent-hi px-1">{g}</div>}
          {groups[g].map(p => (
            <div key={p.name} className="panel overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-line bg-ink">
                <div className="heading text-sm text-fg">{p.name}</div>
                {p.courts.length > 0 && <div className="text-xs text-muted mt-0.5">{p.courts.join(' · ')}</div>}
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
                        className={`border-b border-line last:border-0 ${isUs ? 'bg-[#edf3fc]' : ''} ${clickable ? 'cursor-pointer hover:bg-panel-2/70 active:bg-panel-2 transition-colors' : ''}`}
                      >
                        <td className="pl-3.5 py-2.5 w-6 text-center tnum">
                          {s.finishRank ? <span className={`text-xs font-bold ${isUs ? 'text-accent-hi' : 'text-fg'}`}>{s.finishRank}</span> : <span className="text-faint text-xs">{i + 1}</span>}
                        </td>
                        <td className="px-2 py-2.5">
                          <div className={isUs ? 'text-accent-hi font-semibold' : 'text-fg'}>{s.teamName}</div>
                          {s.displayCode && <div className="text-faint text-xs">{s.displayCode}</div>}
                        </td>
                        <td className={`px-3.5 py-2.5 text-right text-xs font-mono tnum whitespace-nowrap ${isUs ? 'text-accent-hi font-semibold' : 'text-muted'}`}>{s.matchesWon}-{s.matchesLost}</td>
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
    return <div className="flex items-center justify-center py-20 text-muted">Loading seeds…</div>;
  }
  if (!divisionData) return null;

  if (divisionData.seeds.length === 0) {
    return (
      <div className="panel p-8 text-center">
        <div className="text-4xl mb-3">🔢</div>
        <div className="heading text-fg mb-1">No starting seeds published</div>
        <div className="text-muted text-sm">This tournament didn’t list a starting overall ranking. When an event seeds teams, they show up here.</div>
      </div>
    );
  }

  const q = filter.trim().toLowerCase();
  const rows = q
    ? divisionData.seeds.filter(s => s.teamName.toLowerCase().includes(q) || (s.club || '').toLowerCase().includes(q))
    : divisionData.seeds;

  return (
    <div className="space-y-3">
      <SectionHeader
        emoji="🔢"
        title="Starting Seeds"
        subtitle="Pre-tournament overall ranking · tap any team to inspect (returns to your team when you go back)"
        divider={false}
      />
      {divisionData.seeds.length > 16 && (
        <input
          type="text"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          placeholder="Filter by team or club…"
          className="input"
        />
      )}
      <div className="panel overflow-hidden">
        <table className="w-full text-sm">
          <tbody>
            {rows.map(s => {
              const isUs = sameTeam(s.teamCode, selectedTeam);
              return (
                <tr
                  key={s.teamCode}
                  onClick={() => s.teamCode && onSelectTeam(s.teamCode)}
                  className={`border-b border-line last:border-0 cursor-pointer hover:bg-panel-2/70 active:bg-panel-2 transition-colors ${isUs ? 'bg-[#edf3fc]' : ''}`}
                >
                  <td className="pl-3.5 py-2.5 w-10 text-center">
                    <span className={`text-xs font-bold font-mono tnum ${isUs ? 'text-accent-hi' : s.seed <= 3 ? 'text-amber-700' : 'text-muted'}`}>{s.seed}</span>
                  </td>
                  <td className="px-2 py-2.5">
                    <div className={isUs ? 'text-accent-hi font-semibold' : 'text-fg font-medium'}>{s.teamName}</div>
                    {s.club && <div className="text-faint text-xs">{s.club}</div>}
                  </td>
                  <td className="px-3.5 py-2.5 text-right text-faint text-xs">{s.displayCode || ''}</td>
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
    return <div className="flex items-center justify-center py-20 text-muted">Loading court schedule…</div>;
  }
  if (!courtSched) return null;
  if (courtSched.matches.length === 0) {
    return <div className="panel p-6 text-center text-muted text-sm">No scheduled matches published yet.</div>;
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
    <div className="space-y-3">
      <SectionHeader
        emoji="📍"
        title="Court Play"
        subtitle="Match schedule by day & court · all divisions (bracket play); pool play is your division"
        divider={false}
      />
      <div className="flex gap-2">
        <select value={schedDay} onChange={e => onChangeDay(e.target.value)} className="input flex-1">
          {courtSched.days.map(d => <option key={d} value={d}>{dayLabel(d)}</option>)}
        </select>
        <select value={effectiveCourt} onChange={e => onChangeCourt(e.target.value)} className="input flex-1">
          <option value="">All courts</option>
          {courtsForDay.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      {shown.length === 0 ? (
        <div className="panel p-6 text-center text-muted text-sm">No matches scheduled here.</div>
      ) : (
        <div className="panel divide-y divide-line overflow-hidden">
          {shown.map(m => {
            const us = t1Us(m) || t2Us(m);
            return (
              <div key={m.matchId} className={`px-3.5 py-2.5 ${us ? 'bg-[#edf3fc]' : ''}`}>
                <div className="flex items-center gap-2 text-[11px] text-faint mb-0.5">
                  <span className="font-mono font-medium tnum text-fg">{m.time}</span>
                  {!effectiveCourt && <span className="text-muted">{m.court}</span>}
                  <span className="truncate text-muted">{m.division}{m.play ? ` · ${m.play}` : ''}</span>
                  {m.hasScores && m.scoreText && <span className="ml-auto font-mono tnum text-muted shrink-0">{m.scoreText}</span>}
                </div>
                <div className="text-sm text-fg">
                  <span className={t1Us(m) ? 'text-accent-hi font-semibold' : ''}>{m.team1}</span>
                  <span className="text-faint"> vs </span>
                  <span className={t2Us(m) ? 'text-accent-hi font-semibold' : ''}>{m.team2}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
