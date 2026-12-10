'use client';

import { useEffect, useState, useCallback, useRef, Suspense, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

interface SetScore { us: number | null; them: number | null }
interface PoolMatch {
  matchName: string; time: string; date: string; court: string;
  opponent: string; opponentCode: string; workTeam: string;
  hasScores: boolean; sets: SetScore[]; weWon: boolean | null; isPoolPlay: boolean;
}
interface WorkAssignment { play: string; time: string; date: string; court: string }
interface BracketRoundMatch { matchName: string; team1: string; team2: string; court: string; time: string; isPlacement: boolean; hasUs: boolean }
interface BracketRound { label: string; matches: BracketRoundMatch[] }
interface FuturePath {
  finishText: string; rank: number; isUs?: boolean; teamAtRank?: string;
  nextPlay: string; nextPlayShort: string;
  court: string; time: string;
  bracketDate?: string;
  workCourt: string | null; workTime: string | null;
  note?: string;
  opponentResolved?: string;
  finishRange?: string;
  seed?: number | null;
  bracketRounds?: BracketRound[];
  bracketTeamCount?: number;
  nextType?: 'pool' | 'bracket' | null;
  nextOpponents?: string[];
  teamAtRankName?: string | null;
  teamAtRankWon?: number | null;
  teamAtRankLost?: number | null;
  teamAtRankTiebreaker?: string | null;
}
interface ChainedBracket {
  bracketName: string; via: string; bracketDate: string; time: string;
  bracketRounds: BracketRound[]; bracketTeamCount: number; finishRange: string;
}
interface ProjectionBranch { label: string; node: ProjectionNode }
interface ProjectionNode {
  name: string; kind: 'pool' | 'bracket' | 'division';
  finishRange?: string; branches: ProjectionBranch[];
}
interface BracketCard {
  bracketName: string; finishRange: string; bracketDate: string; time: string;
  teamCount: number; bracketRounds: BracketRound[];
  relation: 'direct' | 'chained' | 'other'; detail: string; sortKey: number;
  confirmed: boolean;
}
interface ActiveBracketMatch {
  matchId: number; matchName: string; time: string; court: string;
  team1: string; team2: string; team1code: string; team2code: string;
  resolvedTeam1: string; resolvedTeam2: string;
  hasUs: boolean; hasScores: boolean;
  team1Won: boolean; team2Won: boolean;
  weWon: boolean | null;
  sets: SetScore[]; depth: number; isWinnersSide: boolean;
}
interface ActiveBracketRound {
  label: string; isChampPath: boolean; matches: ActiveBracketMatch[];
}
interface ActiveBracket {
  bracketName: string; completeName: string; courts: string[];
  winnersRounds: ActiveBracketRound[];
  placementMatches: ActiveBracketMatch[];
  totalMatches: number;
  startTime: string;
  populated: boolean;
  finishRange: { best: string; worst: string; note: string } | null;
}
interface Standing {
  // teamCode is identity (TeamCode, or TeamId for events without codes);
  // displayCode is what to print and is empty for those events.
  teamName: string; teamCode: string; displayCode?: string; isUs: boolean;
  matchesWon: number; matchesLost: number;
  setsWon: number; setsLost: number;
  matchPct: string; finishRank: number | null; overallRank: number | null;
  finishRankText: string; tiebreaker: string | null;
}
interface PoolInfo {
  poolName: string; poolCourt: string; date: string; standings: Standing[];
}
interface TournamentData {
  team: string; teamCode: string; teamId: string; event: string;
  venue: string; dates: string; division: string;
  fetchedAt: string; poolName: string; poolCourt: string;
  poolStandings: Standing[];
  pools: PoolInfo[];
  matches: PoolMatch[];
  workAssignments: WorkAssignment[];
  futurePaths: FuturePath[];
  chainedPaths: ChainedBracket[];
  bracketCards: BracketCard[];
  projection: ProjectionNode | null;
  currentProjectedRank: number;
  activeBracket: ActiveBracket | null;
  activeBrackets: Record<string, ActiveBracket>;
  finalStandings: { overallRank: number; tied: boolean; teamName: string; bracket: string; bracketRank: number; isUs: boolean }[];
  totalTeams: number;
  eventComplete: boolean;
  buildId?: string;
}
interface TeamOption {
  teamId: string; teamName: string; teamCode: string; displayCode?: string; club: string; pool: string;
}

// Compare two team identities (TeamCode, or TeamId for events without codes).
// Two empty identities are never the same team — otherwise a high school event,
// where AES leaves every TeamCode blank, highlights every row as "us".
// Defined locally rather than imported from lib/aes so the client bundle
// doesn't pull in that module's Buffer-based event-id encoder.
function sameTeam(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return a.toLowerCase() === b.toLowerCase();
}

function timeAgo(iso: string) {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  return `${Math.floor(diff / 3600)}h ago`;
}

const WEEKDAYS: Record<string, string> = { Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday' };
const MONTHS: Record<string, string> = { Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', May: 'May', Jun: 'June', Jul: 'July', Aug: 'August', Sep: 'September', Oct: 'October', Nov: 'November', Dec: 'December' };

// Split a formatted date like "Tue, Jun 16" into a prominent weekday label
// ("Tuesday") and a full date ("June 16, 2026"). Year comes from the event's
// date range since the per-day strings don't carry it.
function splitDateLabel(formatted: string, year: string): { weekday: string; full: string } {
  if (!formatted) return { weekday: '', full: '' };
  const [wd, rest = ''] = formatted.split(', ');
  const weekday = WEEKDAYS[wd] || '';
  const m = rest.match(/^([A-Za-z]+)\s+(\d+)$/);
  const full = m ? `${MONTHS[m[1]] || m[1]} ${m[2]}${year ? `, ${year}` : ''}` : rest;
  return { weekday, full };
}

function SetScores({ sets, hasScores, eventComplete }: { sets: SetScore[]; hasScores: boolean; eventComplete?: boolean }) {
  const emptyLabel = eventComplete ? 'No result recorded' : 'No scores yet';
  if (!hasScores) return <span className="text-zinc-400 text-sm">{emptyLabel}</span>;
  const played = sets.filter(s => s.us !== null && s.them !== null);
  if (!played.length) return <span className="text-zinc-400 text-sm">{emptyLabel}</span>;
  return (
    <div className="flex gap-2 mt-1">
      {played.map((s, i) => {
        const weWon = (s.us ?? 0) > (s.them ?? 0);
        return (
          <span key={i} className={`text-sm font-mono px-2 py-0.5 rounded ${weWon ? 'bg-emerald-900 text-emerald-300' : 'bg-red-900 text-red-300'}`}>
            {s.us}-{s.them}
          </span>
        );
      })}
    </div>
  );
}

// Deterministic "what it takes" ranking scenarios for the focus team's pool.
// Round-robin assumption: each of N teams plays N-1 matches. Placement is by
// match wins (place ≈ N - wins), with set W-L / point differential noted as the
// real tiebreakers. Only the still-reachable final records are shown, so the
// scenarios narrow as the pool plays out.
function poolScenarios(pool: PoolInfo) {
  const teams = pool.standings;
  const N = teams.length;
  const matchesEach = Math.max(1, N - 1);
  const us = teams.find(t => t.isUs);
  const opponents = teams.filter(t => !t.isUs).map(t => t.teamName);
  const cw = us?.matchesWon ?? 0;
  const cl = us?.matchesLost ?? 0;
  const remaining = Math.max(0, matchesEach - (cw + cl));
  const complete = remaining === 0;
  const medal = (p: number) => p === 1 ? '🥇 1st' : p === 2 ? '🥈 2nd' : p === 3 ? '🥉 3rd' : `${p}th`;

  const rows: { place: string; condition: string; note: string }[] = [];
  for (let fw = cw + remaining; fw >= cw; fw--) {
    const place = Math.min(N, Math.max(1, N - fw));
    const record = `${fw}-${matchesEach - fw}`;
    let condition: string;
    if (fw === cw + remaining) condition = remaining === matchesEach ? `Win all ${matchesEach} (${record})` : `Win your ${remaining} remaining (${record})`;
    else if (fw === cw) condition = remaining === matchesEach ? `Lose all ${matchesEach} (${record})` : `Lose your ${remaining} remaining (${record})`;
    else condition = `Go ${record} (win ${fw - cw} of ${remaining} left)`;
    let note = 'Decided by set W-L, then point differential, among teams at this record.';
    if (place === 1) note = 'If another team also reaches this, set W-L then point differential decide — sweeping sets is safest.';
    else if (place === N) note = 'Escape last only on set/point differential vs another team at this record.';
    rows.push({ place: medal(place), condition, note });
  }
  const bottomLine = `Win out → ~${medal(Math.min(N, Math.max(1, N - (cw + remaining))))}; lose out → ~${medal(Math.min(N, N - cw))}.`;
  return { poolName: pool.poolName, teamName: us?.teamName ?? 'Your team', opponents, N, matchesEach, cw, cl, remaining, complete, finishText: us?.finishRankText || '', rows, bottomLine };
}

function ScenarioModal({ pool, onClose }: { pool: PoolInfo; onClose: () => void }) {
  const s = poolScenarios(pool);
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div className="bg-zinc-900 border border-zinc-700 rounded-t-2xl sm:rounded-2xl w-full max-w-md max-h-[88vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 bg-zinc-900 border-b border-zinc-700 px-4 py-3 flex items-center justify-between">
          <div className="font-bold text-white text-sm">Pool Ranking Scenarios</div>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-200 text-lg leading-none px-2">✕</button>
        </div>
        <div className="px-4 py-3 space-y-3">
          <div>
            <div className="text-yellow-300 font-semibold">{s.teamName}</div>
            <div className="text-zinc-400 text-xs mt-0.5">{s.poolName} · {s.N} teams, {s.matchesEach} match{s.matchesEach === 1 ? '' : 'es'} each</div>
            {s.opponents.length > 0 && <div className="text-zinc-500 text-xs mt-0.5">vs {s.opponents.join(' · ')}</div>}
            {(s.cw + s.cl) > 0 && !s.complete && <div className="text-zinc-300 text-xs mt-1">Currently {s.cw}-{s.cl}, {s.remaining} to play</div>}
          </div>
          {s.complete ? (
            <div className="bg-zinc-800/50 rounded-lg px-3 py-2 text-sm text-zinc-300">
              Pool complete — you finished {s.finishText || `${s.cw}-${s.cl}`}.
            </div>
          ) : (
            <div className="space-y-2">
              {s.rows.map((r, i) => (
                <div key={i} className="bg-zinc-800/40 rounded-lg px-3 py-2">
                  <div className="text-sm font-semibold text-white">{r.place} — {r.condition}</div>
                  <div className="text-xs text-zinc-400 mt-0.5">{r.note}</div>
                </div>
              ))}
            </div>
          )}
          <div>
            <div className="text-xs text-zinc-400 uppercase tracking-wider mb-1">Tiebreakers (AES order)</div>
            <ol className="text-xs text-zinc-300 list-decimal list-inside space-y-0.5">
              <li>Match W-L record</li>
              <li>Set W-L record</li>
              <li>Point differential</li>
              <li>Head-to-head result</li>
            </ol>
          </div>
          {!s.complete && <div className="text-xs text-zinc-400 border-t border-zinc-800 pt-2">{s.bottomLine}</div>}
        </div>
      </div>
    </div>
  );
}

// Pool standings + matches for the tracker. While the tournament is live,
// part="primary" shows today + upcoming rounds at the top under a banner, and
// part="earlier" shows past rounds (rendered lower on the page, below Bracket
// Play). When it's over / not started, primary renders all days first→last and
// earlier renders nothing.
function PoolDaysSection({ data, part, onScenario }: {
  data: TournamentData;
  part: 'primary' | 'earlier';
  onScenario: (pool: PoolInfo) => void;
}) {
  const pools: PoolInfo[] = data.pools && data.pools.length > 0
    ? data.pools
    : data.poolStandings.length > 0
      ? [{ poolName: data.poolName, poolCourt: data.poolCourt, date: '', standings: data.poolStandings }]
      : [];

  // Pool matches grouped by date (bracket matches live in Bracket Play)
  const matchesByDate: Record<string, PoolMatch[]> = {};
  for (const m of data.matches.filter(m => m.isPoolPlay)) {
    const d = m.date || 'Date TBA';
    if (!matchesByDate[d]) matchesByDate[d] = [];
    matchesByDate[d].push(m);
  }
  const year = (data.dates.match(/\b(20\d{2})\b/) || [])[1] || '';
  const monthNames = Object.keys(MONTHS);
  const dateKey = (formatted: string): number => {
    const mm = (formatted || '').match(/([A-Za-z]{3,})\s+(\d+)/);
    if (!mm) return -1;
    const mon = monthNames.indexOf(mm[1].slice(0, 3));
    return mon < 0 ? -1 : mon * 100 + parseInt(mm[2]);
  };

  const matchCard = (m: PoolMatch, i: number) => (
    <div key={i} className={`bg-zinc-900 rounded-xl border p-4 ${
      m.weWon === true ? 'border-emerald-800' :
      m.weWon === false ? 'border-red-900' : 'border-zinc-700'
    }`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="text-xs text-zinc-400 font-mono">{m.matchName}</span>
            <span className="text-xs text-zinc-500">{m.time}</span>
            <span className="text-xs text-zinc-500">{m.court}</span>
            {m.isPoolPlay && <span className="text-xs bg-blue-900/50 text-blue-300 px-1.5 py-0.5 rounded">Pool</span>}
            {!m.isPoolPlay && <span className="text-xs bg-purple-900/50 text-purple-300 px-1.5 py-0.5 rounded">Bracket</span>}
          </div>
          {(m.opponent || '').trim()
            ? <div className="font-semibold text-white text-base">vs {m.opponent}</div>
            : <div className="font-semibold text-zinc-400 italic text-base">Opponent TBD</div>}
          <SetScores sets={m.sets} hasScores={m.hasScores} eventComplete={data.eventComplete} />
        </div>
        {m.weWon !== null && (
          <div className={`text-xs font-bold px-2 py-1 rounded shrink-0 ${m.weWon ? 'bg-emerald-900 text-emerald-300' : 'bg-red-900 text-red-300'}`}>
            {m.weWon ? 'WIN' : 'LOSS'}
          </div>
        )}
      </div>
      {m.workTeam && <div className="mt-2 text-xs text-zinc-500 border-t border-zinc-700 pt-2">Work: {m.workTeam}</div>}
    </div>
  );

  const standingsTable = (pool: PoolInfo, dl: { weekday: string; full: string }) => (
    <div className="bg-zinc-900 rounded-xl border border-zinc-700 overflow-x-auto">
      <div className="px-4 py-3 border-b border-zinc-700">
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-base font-bold text-white">{dl.weekday ? `${dl.weekday}: ` : ''}Pool Standings</div>
          {dl.full && <div className="text-xs text-zinc-400 shrink-0">{dl.full}</div>}
        </div>
        <div className="text-zinc-300 text-sm mt-0.5">{pool.poolName}</div>
        <div className="text-zinc-500 text-xs">{pool.poolCourt}</div>
        {pool.standings.some(s => s.isUs) && (
          <button
            onClick={() => onScenario(pool)}
            className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-yellow-300 bg-yellow-900/30 hover:bg-yellow-900/50 border border-yellow-800/50 rounded-lg px-2.5 py-1.5 transition-colors"
          >
            📊 What it takes to place
          </button>
        )}
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-zinc-400 text-xs border-b border-zinc-700">
            <th className="text-left px-4 py-2">Team</th>
            <th className="text-center px-2 py-2">M W-L</th>
            <th className="text-center px-2 py-2">S W-L</th>
            <th className="text-center px-2 py-2">Rank</th>
          </tr>
        </thead>
        <tbody>
          {pool.standings.map((s, i) => (
            <tr key={i} className={`border-b border-zinc-700 last:border-0 ${s.isUs ? 'bg-yellow-950/40' : ''}`}>
              <td className="px-4 py-3">
                <div className={`font-medium ${s.isUs ? 'text-yellow-300' : 'text-zinc-200'}`}>
                  {s.teamName}
                </div>
                {s.displayCode && <div className="text-zinc-500 text-xs">{s.displayCode}</div>}
                {s.tiebreaker && (s.matchesWon + s.matchesLost) > 0 && (
                  <div className={`text-xs mt-0.5 ${s.isUs ? 'text-yellow-600' : 'text-zinc-500'}`}>
                    ↑ {s.tiebreaker}
                  </div>
                )}
              </td>
              <td className="text-center px-2 py-3 text-zinc-300">{s.matchesWon}-{s.matchesLost}</td>
              <td className="text-center px-2 py-3 text-zinc-300">{s.setsWon}-{s.setsLost}</td>
              <td className="text-center px-2 py-3">
                {s.finishRank ? (
                  <span className={`rounded px-2 py-0.5 text-xs font-bold ${s.isUs ? 'bg-yellow-800 text-yellow-200' : 'bg-zinc-700 text-zinc-200'}`}>
                    {s.finishRankText || `#${s.finishRank}`}
                  </span>
                ) : <span className="text-zinc-500 text-xs">—</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const poolsSorted = [...pools].sort((a, b) => dateKey(a.date) - dateKey(b.date));
  const sortedDates = Object.keys(matchesByDate).sort((a, b) => dateKey(a) - dateKey(b));
  // Each match day belongs to the latest pool round on/before it.
  const ownerIndexFor = (d: string): number => {
    if (poolsSorted.length <= 1) return poolsSorted.length - 1;
    let idx = -1;
    poolsSorted.forEach((p, i) => { if (p.date && dateKey(p.date) <= dateKey(d)) idx = i; });
    return idx >= 0 ? idx : poolsSorted.findIndex(p => p.date);
  };
  const ownedDates = new Map<number, string[]>();
  const owned = new Set<string>();
  for (const d of sortedDates) {
    const idx = ownerIndexFor(d);
    if (idx < 0) continue;
    if (!ownedDates.has(idx)) ownedDates.set(idx, []);
    ownedDates.get(idx)!.push(d);
    owned.add(d);
  }
  const matchGroup = (d: string) => {
    const ddl = splitDateLabel(d, year);
    return (
      <div key={d} className="space-y-3">
        <div className="flex items-baseline justify-between gap-2 px-1">
          <div className="text-base font-bold text-white">{ddl.weekday ? `${ddl.weekday}: ` : ''}Matches</div>
          {(ddl.full || d) && <div className="text-xs text-zinc-400 shrink-0">{ddl.full || d}</div>}
        </div>
        {matchesByDate[d].map(matchCard)}
      </div>
    );
  };
  const renderPool = (pool: PoolInfo, pi: number) => {
    const dl = splitDateLabel(pool.date, year);
    const dates = (ownedDates.get(pi) || []).sort((a, b) => dateKey(a) - dateKey(b));
    return (
      <div key={pi} className="space-y-3">
        {standingsTable(pool, dl)}
        {dates.map(matchGroup)}
      </div>
    );
  };
  const safetyNet = sortedDates.filter(d => !owned.has(d)).map(matchGroup);

  // today + upcoming vs earlier split
  const now = new Date();
  const todayKey = now.getMonth() * 100 + now.getDate();
  // Pin "today" only while today falls within the event's actual days. Include
  // bracket days so the window's end is the LAST day of play (the final bracket
  // day), not the last pool day — otherwise the final day wouldn't pin. We can't
  // rely on `eventComplete` here: AES leaves it false even days after the event,
  // so this date window is what reverts to chronological once it's over.
  const bracketKeys = (data.bracketCards || []).map(c => dateKey(c.bracketDate)).filter(k => k >= 0);
  const dayKeys = [...poolsSorted.map(p => dateKey(p.date)), ...sortedDates.map(dateKey), ...bracketKeys].filter(k => k >= 0);
  const pinToday = dayKeys.length > 0 && todayKey >= Math.min(...dayKeys) && todayKey <= Math.max(...dayKeys);

  if (!pinToday) {
    // Not live: chronological. primary renders everything; earlier renders nothing.
    if (part === 'earlier') return null;
    return <>{poolsSorted.map(renderPool)}{safetyNet}</>;
  }

  // Pools dated today or later (and any date-less pool) go up top; past pools
  // drop below, most-recent first. On a bracket-only day every pool is "earlier",
  // so the top section is just the Today banner above Bracket Play.
  const todayAndFuture = poolsSorted.map((_, i) => i).filter(i => { const k = dateKey(poolsSorted[i].date); return k < 0 || k >= todayKey; });
  const earlier = poolsSorted.map((_, i) => i).filter(i => { const k = dateKey(poolsSorted[i].date); return k >= 0 && k < todayKey; })
    .sort((a, b) => dateKey(poolsSorted[b].date) - dateKey(poolsSorted[a].date));

  if (part === 'earlier') {
    if (earlier.length === 0) return null;
    return (
      <div>
        <div className="flex items-center gap-2 px-1 mb-3">
          <span className="text-xs font-bold uppercase tracking-widest text-zinc-500">Earlier days</span>
          <div className="h-px flex-1 bg-zinc-800" />
        </div>
        <div className="space-y-6">{earlier.map(i => renderPool(poolsSorted[i], i))}</div>
      </div>
    );
  }

  const todayLabel = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <>
      <div>
        <div className="flex items-center gap-2 px-1 mb-3">
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-400">🟢 Today &amp; Upcoming</span>
          <span className="text-xs text-zinc-500">{todayLabel}</span>
          <div className="h-px flex-1 bg-emerald-900/60" />
        </div>
        {todayAndFuture.length > 0 && (
          <div className="space-y-6">{todayAndFuture.map(i => renderPool(poolsSorted[i], i))}</div>
        )}
      </div>
      {safetyNet}
    </>
  );
}

interface SavedTournament {
  eventId: string;
  divisionId: string;
  eventName: string;
  teamCode: string;
  teamName?: string;
  addedAt: number;
}

// Hub is the landing screen; the others are the features it links to.
type View = 'hub' | 'tracker' | 'work' | 'standings' | 'pools' | 'seeds' | 'courts';

// Division-wide data (team-agnostic) from /api/division
interface DivisionPoolStanding {
  teamName: string; teamCode: string; displayCode?: string;
  matchesWon: number; matchesLost: number; setsWon: number; setsLost: number;
  finishRank: number | null; finishRankText: string;
}
interface DivisionPool {
  name: string; courts: string[]; date: string; order: number;
  complete: boolean; standings: DivisionPoolStanding[];
}
interface DivisionSeed { seed: number; teamName: string; teamCode: string; displayCode?: string; club: string }
interface DivisionCourt {
  name: string;
  entries: { poolName: string; date: string; complete: boolean; teams: { teamName: string; teamCode: string; displayCode?: string }[] }[];
}
interface DivisionData {
  event: string; poolPlayComplete: boolean;
  pools: DivisionPool[]; seeds: DivisionSeed[]; courts: DivisionCourt[];
}
interface CourtMatch {
  matchId: number; date: string; start: string; time: string; court: string;
  division: string; play: string;
  team1: string; team2: string; team1Id: number | null; team2Id: number | null;
  hasScores: boolean; scoreText: string;
}
interface CourtSchedule { event: string; days: string[]; courts: string[]; matches: CourtMatch[] }

export default function Home() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-zinc-950 flex items-center justify-center text-zinc-400">Loading…</div>}>
      <HomeContent />
    </Suspense>
  );
}

function HomeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [data, setData] = useState<TournamentData | null>(null);
  const [teams, setTeams] = useState<TeamOption[]>([]);
  const [selectedTeam, setSelectedTeam] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastRefresh, setLastRefresh] = useState('');
  const [config, setConfig] = useState<{ eventId: string; divisionId: string; eventName: string } | null>(null);
  const [savedTournaments, setSavedTournaments] = useState<SavedTournament[]>([]);
  const [showTournamentSwitcher, setShowTournamentSwitcher] = useState(false);
  const [copied, setCopied] = useState(false);
  // True only once we've confirmed a valid setup to show. Until then (or while
  // redirecting an un-setup visitor to /setup) we render a neutral splash
  // instead of flashing the half-loaded tracker.
  const [ready, setReady] = useState(false);
  // Which screen of the app is showing: the hub or one feature.
  const [view, setView] = useState<View>('hub');
  // Division-wide data for the pools/seeds/courts views (lazy-loaded)
  const [divisionData, setDivisionData] = useState<DivisionData | null>(null);
  const [divisionLoading, setDivisionLoading] = useState(false);
  // Court Play schedule (per-court, per-day match list)
  const [courtSched, setCourtSched] = useState<CourtSchedule | null>(null);
  const [courtSchedLoading, setCourtSchedLoading] = useState(false);
  const [schedDay, setSchedDay] = useState('');
  const [schedCourt, setSchedCourt] = useState(''); // '' = all courts
  const courtInit = useRef(false);
  // Which top-level finish rows of the projected path are expanded.
  const [expandedRanks, setExpandedRanks] = useState<Set<number>>(new Set());
  const projInit = useRef(false);
  // Pool whose ranking-scenarios popup is open (null = closed).
  const [scenarioPool, setScenarioPool] = useState<PoolInfo | null>(null);

  // Load saved tournaments list from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('tracker_savedTournaments');
      if (saved) setSavedTournaments(JSON.parse(saved));
    } catch { /* ignore */ }
  }, []);

  // Backfill real tournament names for saved entries still showing
  // missing or placeholder names
  useEffect(() => {
    const stale = savedTournaments.filter(s => !s.eventName || s.eventName === 'Tournament');
    if (stale.length === 0) return;
    let cancelled = false;
    (async () => {
      const updated = [...savedTournaments];
      let changed = false;
      for (const s of stale) {
        try {
          const res = await fetch(`/api/event-info?event=${s.eventId}`);
          if (!res.ok) continue;
          const json = await res.json();
          if (json.name) {
            const entry = updated.find(u => u.eventId === s.eventId && u.divisionId === s.divisionId && u.teamCode === s.teamCode);
            if (entry) { entry.eventName = json.name; changed = true; }
          }
        } catch { /* ignore */ }
      }
      if (!cancelled && changed) {
        localStorage.setItem('tracker_savedTournaments', JSON.stringify(updated));
        setSavedTournaments(updated);
      }
    })();
    return () => { cancelled = true; };
  }, [savedTournaments]);

  // Check for configuration: URL params → localStorage → redirect to setup
  useEffect(() => {
    // Priority 1: URL params (?event=X&division=Y&team=Z)
    const urlEvent = searchParams.get('event');
    const urlDivision = searchParams.get('division');
    const urlTeam = searchParams.get('team');

    if (urlEvent && urlDivision && urlTeam) {
      // Save to localStorage for future visits
      localStorage.setItem('tracker_eventId', urlEvent);
      localStorage.setItem('tracker_divisionId', urlDivision);
      localStorage.setItem('tracker_defaultTeam', urlTeam);
      // Add to saved tournaments list if not already there
      const saved: SavedTournament[] = JSON.parse(localStorage.getItem('tracker_savedTournaments') || '[]');
      const exists = saved.some(s => s.eventId === urlEvent && s.divisionId === urlDivision && s.teamCode === urlTeam);
      if (!exists) {
        saved.push({ eventId: urlEvent, divisionId: urlDivision, eventName: '', teamCode: urlTeam, addedAt: Date.now() });
        localStorage.setItem('tracker_savedTournaments', JSON.stringify(saved));
        setSavedTournaments(saved);
      }
      setConfig({ eventId: urlEvent, divisionId: urlDivision, eventName: '' });
      setSelectedTeam(urlTeam);
      setReady(true);
      return;
    }

    // Priority 2: localStorage
    const eventId = localStorage.getItem('tracker_eventId');
    const divisionId = localStorage.getItem('tracker_divisionId');
    const eventName = localStorage.getItem('tracker_eventName');
    const defaultTeam = localStorage.getItem('tracker_defaultTeam');

    if (!eventId || !divisionId) {
      router.push('/setup');
      return;
    }

    setConfig({ eventId, divisionId, eventName: eventName || 'Tournament' });
    if (defaultTeam) {
      setSelectedTeam(defaultTeam);
      setReady(true);
    } else {
      router.push('/setup');
    }
  }, [router, searchParams]);

  // Load team list once after config is loaded
  useEffect(() => {
    if (!config) return;
    fetch(`/api/teams?event=${config.eventId}&division=${config.divisionId}&eventName=${encodeURIComponent(config.eventName)}`)
      .then(r => r.json())
      .then(d => setTeams(d.teams || []));
  }, [config]);

  const fetchData = useCallback(async (teamCode: string) => {
    if (!config) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/tournament?team=${teamCode}&event=${config.eventId}&division=${config.divisionId}&t=${Date.now()}`);
      if (!res.ok) {
        const errorText = await res.text();
        let message = `HTTP ${res.status}: ${errorText || 'Unknown error'}`;
        try {
          const json = JSON.parse(errorText);
          if (json.error) message = json.error;
        } catch {
          // Not JSON — keep the raw text message
        }
        throw new Error(message);
      }
      const json = await res.json();
      if (json.error) throw new Error(json.error);

      // Auto-update: this API is polled every 90s, so use it to notice when a
      // newer deploy is live. The running client was built with one BUILD_ID
      // (baked into its bundle); the server returns the *current* deploy's id.
      // If they differ, a cached shell is stale — reload to pull fresh code.
      // A home-screen "refresh" only re-fetches data, never the shell, so this
      // is what actually gets new code onto bookmarked/installed copies.
      // sessionStorage guards against a reload loop if the shell stays cached.
      const runningBuild = process.env.NEXT_PUBLIC_BUILD_ID;
      const liveBuild: string | undefined = json.buildId;
      if (runningBuild && liveBuild && runningBuild !== liveBuild &&
          sessionStorage.getItem('reloadedForBuild') !== liveBuild) {
        sessionStorage.setItem('reloadedForBuild', liveBuild);
        window.location.reload();
        return;
      }

      setData(json);
      setLastRefresh(new Date().toISOString());
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [config]);

  useEffect(() => { if (selectedTeam && config) fetchData(selectedTeam); }, [fetchData, selectedTeam, config]);

  // Division-wide data (everyone's pools, seeds, courts) — independent of the
  // selected team, so it's fetched lazily the first time a division view opens.
  const fetchDivision = useCallback(async () => {
    if (!config) return;
    setDivisionLoading(true);
    try {
      const res = await fetch(`/api/division?event=${config.eventId}&division=${config.divisionId}&t=${Date.now()}`);
      const json = await res.json();
      if (!json.error) setDivisionData(json);
    } catch { /* ignore */ } finally {
      setDivisionLoading(false);
    }
  }, [config]);

  const onDivisionView = view === 'pools' || view === 'seeds';
  // Load once when a division view first opens…
  useEffect(() => {
    if (onDivisionView && config && !divisionData && !divisionLoading) fetchDivision();
  }, [onDivisionView, config, divisionData, divisionLoading, fetchDivision]);
  // …and keep it fresh on a 90s tick while one is open.
  useEffect(() => {
    if (!onDivisionView || !config) return;
    const id = setInterval(() => fetchDivision(), 90_000);
    return () => clearInterval(id);
  }, [onDivisionView, config, fetchDivision]);

  // Court Play schedule — aggregates every team's schedule, so it's its own
  // (heavier) fetch, lazy-loaded when the Court Play view opens.
  const fetchCourtSched = useCallback(async () => {
    if (!config) return;
    setCourtSchedLoading(true);
    try {
      const res = await fetch(`/api/court-schedule?event=${config.eventId}&division=${config.divisionId}&t=${Date.now()}`);
      const json = await res.json();
      if (!json.error) setCourtSched(json);
    } catch { /* ignore */ } finally {
      setCourtSchedLoading(false);
    }
  }, [config]);
  useEffect(() => {
    if (view === 'courts' && config && !courtSched && !courtSchedLoading) fetchCourtSched();
  }, [view, config, courtSched, courtSchedLoading, fetchCourtSched]);
  useEffect(() => {
    if (view !== 'courts' || !config) return;
    const id = setInterval(() => fetchCourtSched(), 90_000);
    return () => clearInterval(id);
  }, [view, config, fetchCourtSched]);

  // Default the Court Play day to today (if in range) and the court to where our
  // team plays that day — once, when the schedule first loads.
  useEffect(() => {
    if (!courtSched || courtInit.current || courtSched.days.length === 0) return;
    courtInit.current = true;
    const todayIso = (() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; })();
    const day = courtSched.days.includes(todayIso) ? todayIso : courtSched.days[courtSched.days.length - 1];
    setSchedDay(day);
    const tid = data?.teamId;
    const teamName = (data?.team || '').toLowerCase();
    const ourMatch = courtSched.matches.find(m => m.date === day && (
      (tid != null && (String(m.team1Id) === String(tid) || String(m.team2Id) === String(tid))) ||
      m.team1.toLowerCase() === teamName || m.team2.toLowerCase() === teamName));
    setSchedCourt(ourMatch ? ourMatch.court : '');
  }, [courtSched, data]);
  // Court drill-down is per-visit; reset it when leaving the courts view.

  // Default the projected-path tree to the team's current line, once per team —
  // but only once the pool has started (before that the rank is just seed order,
  // so favoring a line would be misleading). Leave all collapsed until then.
  useEffect(() => {
    if (data?.projection && !projInit.current) {
      const started = data.futurePaths.some(f => ((f.teamAtRankWon ?? 0) + (f.teamAtRankLost ?? 0)) > 0);
      setExpandedRanks(started && data.currentProjectedRank ? new Set([data.currentProjectedRank]) : new Set());
      projInit.current = true;
    }
  }, [data]);

  // Auto-refresh every 90 seconds
  useEffect(() => {
    if (!selectedTeam || !config) return;
    const interval = setInterval(() => fetchData(selectedTeam), 90_000);
    return () => clearInterval(interval);
  }, [fetchData, selectedTeam, config]);

  // Update saved tournament metadata once data loads
  useEffect(() => {
    if (!data || !config) return;
    const eventName = data.event || '';
    if (eventName && config.eventName !== eventName) {
      setConfig(prev => prev ? { ...prev, eventName } : prev);
      localStorage.setItem('tracker_eventName', eventName);
    }
    // Update saved tournaments list with real names
    const saved: SavedTournament[] = JSON.parse(localStorage.getItem('tracker_savedTournaments') || '[]');
    let changed = false;
    for (const s of saved) {
      if (s.eventId === config.eventId && s.divisionId === config.divisionId && s.teamCode === selectedTeam) {
        // Replace missing or placeholder names with the real ones from the API
        if (eventName && s.eventName !== eventName) { s.eventName = eventName; changed = true; }
        if (data.team && s.teamName !== data.team) { s.teamName = data.team; changed = true; }
      }
    }
    if (changed) {
      localStorage.setItem('tracker_savedTournaments', JSON.stringify(saved));
      setSavedTournaments(saved);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  function handleTeamChange(code: string) {
    setSelectedTeam(code);
    localStorage.setItem('tracker_defaultTeam', code);
    setData(null);
    projInit.current = false; // re-default the projected path for the new team
    courtInit.current = false; // re-default the Court Play court for the new team
  }

  function handleReconfigure() {
    router.push('/setup');
  }

  // Open a feature from the hub. Push a history entry so the device/browser
  // back button (and the in-app "Home" button) returns to the hub naturally.
  function openView(v: View) {
    setView(v);
    window.history.pushState({ trackerView: v }, '');
  }
  function backToHub() {
    // Set the view directly so the button always works even if browser history
    // got out of sync (e.g. after an auto-reload), then unwind the pushed entry
    // so the device back/forward stays consistent.
    const hasPushed = !!(window.history.state as { trackerView?: View } | null)?.trackerView;
    setView('hub');
    if (hasPushed) window.history.back();
  }

  // Keep the view in sync with browser history so back/forward works.
  useEffect(() => {
    const onPop = () => {
      const s = window.history.state as { trackerView?: View } | null;
      setView(s?.trackerView ?? 'hub');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function switchTournament(t: SavedTournament) {
    localStorage.setItem('tracker_eventId', t.eventId);
    localStorage.setItem('tracker_divisionId', t.divisionId);
    localStorage.setItem('tracker_eventName', t.eventName || '');
    localStorage.setItem('tracker_defaultTeam', t.teamCode);
    setConfig({ eventId: t.eventId, divisionId: t.divisionId, eventName: t.eventName || '' });
    setSelectedTeam(t.teamCode);
    setData(null);
    setDivisionData(null); // division-wide data is event/division specific
    setCourtSched(null);
    projInit.current = false;
    courtInit.current = false;
    setShowTournamentSwitcher(false);
  }

  function removeTournament(t: SavedTournament) {
    const updated = savedTournaments.filter(s => !(s.eventId === t.eventId && s.divisionId === t.divisionId && s.teamCode === t.teamCode));
    localStorage.setItem('tracker_savedTournaments', JSON.stringify(updated));
    setSavedTournaments(updated);
  }

  function getShareUrl(): string {
    if (!config || !selectedTeam) return '';
    const base = typeof window !== 'undefined' ? window.location.origin : '';
    return `${base}/?event=${config.eventId}&division=${config.divisionId}&team=${selectedTeam}`;
  }

  // Group teams by pool for the dropdown
  const poolGroups: Record<string, TeamOption[]> = {};
  for (const t of teams) {
    if (!poolGroups[t.pool]) poolGroups[t.pool] = [];
    poolGroups[t.pool].push(t);
  }

  const renderMatch = (m: ActiveBracketMatch, key: number, teamCode: string) => {
    const displayTeam1 = m.resolvedTeam1 || m.team1;
    const displayTeam2 = m.resolvedTeam2 || m.team2;
    const isPending1 = !m.hasScores && displayTeam1.startsWith('Winner of');
    const isPending2 = !m.hasScores && displayTeam2.startsWith('Winner of');
    const borderColor = m.hasUs
      ? m.hasScores
        ? m.weWon ? 'border-emerald-700' : 'border-red-800'
        : 'border-yellow-700'
      : m.isWinnersSide ? 'border-zinc-700' : 'border-zinc-700/50';
    const winnerTeam = m.hasScores ? (m.team1Won ? displayTeam1 : displayTeam2) : null;
    return (
      <div key={key} className={`bg-zinc-900 rounded-xl border px-4 py-3 ${borderColor}`}>
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-xs text-zinc-500">{m.matchName}</span>
          <span className="text-xs text-zinc-500">{m.time} {m.court}</span>
        </div>
        <div className={`flex items-center justify-between py-1 ${sameTeam(m.team1code, teamCode) ? 'text-yellow-300' : m.hasScores && !m.team1Won ? 'text-zinc-500' : isPending1 ? 'text-zinc-500 italic' : 'text-zinc-200'}`}>
          <span className="text-sm font-medium">
            {displayTeam1}
          </span>
          {m.hasScores && m.team1Won && <span className="text-xs bg-emerald-900 text-emerald-300 px-2 py-0.5 rounded font-bold">WIN</span>}
          {m.hasScores && !m.team1Won && sameTeam(m.team1code, teamCode) && <span className="text-xs bg-red-900 text-red-300 px-2 py-0.5 rounded font-bold">LOST</span>}
        </div>
        <div className="border-t border-zinc-700 my-1" />
        <div className={`flex items-center justify-between py-1 ${sameTeam(m.team2code, teamCode) ? 'text-yellow-300' : m.hasScores && !m.team2Won ? 'text-zinc-500' : isPending2 ? 'text-zinc-500 italic' : 'text-zinc-200'}`}>
          <span className="text-sm font-medium">
            {displayTeam2}
          </span>
          {m.hasScores && m.team2Won && <span className="text-xs bg-emerald-900 text-emerald-300 px-2 py-0.5 rounded font-bold">WIN</span>}
          {m.hasScores && !m.team2Won && sameTeam(m.team2code, teamCode) && <span className="text-xs bg-red-900 text-red-300 px-2 py-0.5 rounded font-bold">LOST</span>}
        </div>
        {m.hasScores && m.sets.length > 0 && (
          <div className="flex gap-2 mt-2 pt-2 border-t border-zinc-700">
            {m.sets.map((s, si) => (
              <span key={si} className="text-xs font-mono text-zinc-400">
                {s.us !== null ? `${s.us}-${s.them}` : `${(s as unknown as {s1:number}).s1}-${(s as unknown as {s2:number}).s2}`}
              </span>
            ))}
            {winnerTeam && <span className="text-xs text-zinc-500 ml-auto">→ {winnerTeam}</span>}
          </div>
        )}
        {!m.hasScores && m.hasUs && (
          <div className="mt-1 text-xs text-yellow-600">↑ Our match</div>
        )}
      </div>
    );
  };

  // Until we've confirmed a saved tournament, show a neutral splash. Visitors
  // with no setup are redirected to /setup without ever seeing the tracker.
  if (!ready) {
    return <div className="min-h-screen bg-zinc-950 flex items-center justify-center text-zinc-400">Loading…</div>;
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-sans">
      {/* Header */}
      <div className="bg-zinc-900 border-b border-zinc-700 px-4 py-4 sticky top-0 z-10">
        <div className="max-w-2xl mx-auto">
          {/* Event info */}
          {data && (
            <div className="mb-3">
              <div className="font-semibold text-white text-base">{data.event}</div>
              <div className="text-zinc-400 text-sm">{data.venue}</div>
              <div className="text-zinc-400 text-sm">{data.dates} · {data.division} Division</div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex-1 min-w-0">
              <div className="font-bold text-white text-lg leading-tight truncate">
                {data?.team || 'Loading…'}
              </div>
              <div className="text-zinc-400 text-xs truncate">{data?.poolName}</div>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                onClick={async () => {
                  const url = getShareUrl();
                  if (!url) return;
                  try {
                    await navigator.clipboard.writeText(url);
                  } catch {
                    // Fallback: prompt user with the URL
                    window.prompt('Copy this share link:', url);
                  }
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className={`text-sm px-2.5 sm:px-3 py-2 rounded-lg transition-colors shrink-0 ${copied ? 'bg-emerald-800 text-emerald-200' : 'bg-zinc-800 hover:bg-zinc-700'}`}
                title="Copy share link"
              >
                {copied ? '✓' : '🔗'}
              </button>
              {savedTournaments.length > 1 && (
                <button
                  onClick={() => setShowTournamentSwitcher(!showTournamentSwitcher)}
                  className="bg-zinc-800 hover:bg-zinc-700 text-sm px-2.5 sm:px-3 py-2 rounded-lg transition-colors shrink-0"
                  title="Switch tournament"
                >
                  📋
                </button>
              )}
              <button
                onClick={handleReconfigure}
                className="bg-zinc-800 hover:bg-zinc-700 text-sm px-2.5 sm:px-3 py-2 rounded-lg transition-colors shrink-0"
                title="Configure event"
              >
                ⚙
              </button>
              <button
                onClick={() => fetchData(selectedTeam)}
                disabled={loading}
                className="bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-sm px-2.5 sm:px-3 py-2 rounded-lg flex items-center gap-2 transition-colors shrink-0"
                title="Refresh"
              >
                <span className={loading ? 'animate-spin inline-block' : ''}>↻</span>
                <span className="hidden sm:inline">{loading ? 'Loading…' : 'Refresh'}</span>
              </button>
            </div>
          </div>

          {/* Tournament switcher panel */}
          {showTournamentSwitcher && (
            <div className="mb-3 bg-zinc-800 border border-zinc-700 rounded-xl p-3 space-y-2">
              <div className="text-xs text-zinc-400 font-semibold uppercase tracking-wider mb-2">Saved Tournaments</div>
              {savedTournaments.map((t, i) => {
                const isCurrent = t.eventId === config?.eventId && t.divisionId === config?.divisionId && t.teamCode === selectedTeam;
                return (
                  <div key={i} className={`flex items-center justify-between p-2 rounded-lg ${isCurrent ? 'bg-yellow-900/30 border border-yellow-800/50' : 'bg-zinc-900 hover:bg-zinc-700'}`}>
                    <button
                      onClick={() => !isCurrent && switchTournament(t)}
                      className="flex-1 text-left"
                      disabled={isCurrent}
                    >
                      <div className={`text-sm font-medium ${isCurrent ? 'text-yellow-300' : 'text-zinc-200'}`}>
                        {t.eventName || `Event ${t.eventId.slice(0, 8)}…`}
                      </div>
                      <div className="text-xs text-zinc-400">
                        {t.teamName || t.teamCode}
                      </div>
                    </button>
                    {!isCurrent && (
                      <button onClick={() => removeTournament(t)} className="text-zinc-500 hover:text-red-400 text-xs ml-2 px-2">✕</button>
                    )}
                  </div>
                );
              })}
              <button
                onClick={handleReconfigure}
                className="w-full text-center text-xs text-zinc-400 hover:text-zinc-200 py-2 border border-dashed border-zinc-700 rounded-lg"
              >
                + Add tournament
              </button>
            </div>
          )}

          {/* Team selector */}
          <div className="relative">
            <select
              value={selectedTeam}
              onChange={e => handleTeamChange(e.target.value)}
              className="w-full bg-zinc-800 border border-zinc-700 text-zinc-100 text-sm rounded-lg px-3 py-2 pr-8 appearance-none focus:outline-none focus:border-yellow-500"
            >
              {Object.entries(poolGroups).map(([pool, poolTeams]) => (
                <optgroup key={pool} label={pool}>
                  {poolTeams.map(t => (
                    <option key={t.teamCode} value={t.teamCode}>
                      {t.teamName}{t.displayCode ? ` (${t.displayCode})` : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 text-xs">▼</div>
          </div>
        </div>

        {lastRefresh && (
          <div className="max-w-2xl mx-auto mt-1 text-xs text-zinc-500">
            Updated {timeAgo(lastRefresh)} · auto-refreshes every 90s
          </div>
        )}
      </div>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
        {error && (
          <div className="bg-red-950 border border-red-800 rounded-xl p-4 text-red-300 text-sm">{error}</div>
        )}

        {/* Hub — four boxes that lead to each feature */}
        {view === 'hub' && (() => {
          const upcomingWork = data?.workAssignments.length || 0;
          const tiles: { target: View | null; emoji: string; title: string; desc: string; badge?: string; beta?: boolean }[] = [
            { target: 'tracker', emoji: '🏐', title: 'Live Tracker', desc: 'Your team: matches & bracket path' },
            { target: 'pools', emoji: '🏟️', title: 'Division Pool Play', desc: 'Everyone’s pools & standings' },
            { target: 'courts', emoji: '📍', title: 'Court Play', desc: 'Find teams by floor', beta: true },
            { target: 'work', emoji: '🧹', title: 'Work Schedule', desc: 'When & where your team reffs', badge: upcomingWork ? `${upcomingWork} upcoming` : undefined },
            { target: 'seeds', emoji: '🔢', title: 'Starting Seeds', desc: 'Pre-tournament overall ranking' },
            { target: 'standings', emoji: '🏆', title: 'Final Standings', desc: data?.eventComplete ? 'Final results are in' : 'Posts at end of tournament' },
          ];
          return (
            <div className="grid grid-cols-2 gap-3">
              {tiles.map(t => (
                <button
                  key={t.title}
                  onClick={() => t.target && openView(t.target)}
                  disabled={!t.target}
                  className={`text-left bg-zinc-900 rounded-xl border border-zinc-700 p-4 min-h-32 flex flex-col transition-colors ${t.target ? 'hover:bg-zinc-800 hover:border-zinc-600' : 'opacity-50 cursor-default'}`}
                >
                  <div className="text-3xl mb-2">{t.emoji}</div>
                  <div className="flex items-center gap-1.5">
                    <div className="font-semibold text-white text-sm">{t.title}</div>
                    {t.beta && (
                      <span className="text-[10px] font-bold uppercase tracking-wide text-amber-300 bg-amber-900/40 border border-amber-700/50 rounded px-1 py-0.5 leading-none">Beta</span>
                    )}
                  </div>
                  <div className="text-zinc-400 text-xs mt-0.5 flex-1">{t.desc}</div>
                  {t.badge && (
                    <div className="mt-2 self-start inline-block text-[11px] font-semibold text-yellow-300 bg-yellow-900/40 border border-yellow-800/50 rounded px-1.5 py-0.5">
                      {t.badge}
                    </div>
                  )}
                </button>
              ))}
            </div>
          );
        })()}

        {/* Back to the hub from any feature view */}
        {view !== 'hub' && (
          <button
            onClick={backToHub}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-100 bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 rounded-lg px-3.5 py-2 transition-colors shadow-sm"
          >
            <span className="text-base leading-none">←</span> Home
          </button>
        )}

        {view !== 'hub' && loading && !data && (
          <div className="flex items-center justify-center py-20 text-zinc-400">
            Loading tournament data…
          </div>
        )}

        {view === 'tracker' && data && (
          <>
            {/* Today + upcoming rounds (pool standings & matches). Earlier days
                render lower, below Bracket Play, while the tournament is live. */}
            <PoolDaysSection data={data} part="primary" onScenario={setScenarioPool} />

            {/* Projected Path — chain every finish to a division (win/lose tree),
                with the next round's opponents folded in (was "Predicted Next Round") */}
            {!data.eventComplete && data.projection && data.projection.branches.length > 0 && (() => {
              const proj = data.projection!;
              // The projected rank only means something once games are played.
              // Before that everyone is 0-0 and the "rank" is just seed/slot
              // order, so don't flag any line as the one we're on track for.
              const poolStarted = data.futurePaths.some(f => ((f.teamAtRankWon ?? 0) + (f.teamAtRankLost ?? 0)) > 0);
              const curRank = poolStarted ? data.currentProjectedRank : -1;
              const renderBranches = (node: ProjectionNode, depth: number): ReactNode => (
                <div className={depth > 0 ? 'ml-2.5 pl-2.5 border-l border-zinc-800 space-y-1 mt-1' : 'space-y-1'}>
                  {node.branches.map((b, i) => {
                    const child = b.node;
                    const isDiv = child.kind === 'division';
                    const labelColor = b.label === 'Win' ? 'text-emerald-400' : b.label === 'Lose' ? 'text-red-400' : 'text-zinc-500';
                    return (
                      <div key={i}>
                        <div className="flex items-baseline gap-2 text-xs">
                          <span className={`font-mono shrink-0 ${labelColor}`}>{b.label}</span>
                          <span className={isDiv ? 'text-white font-semibold' : 'text-zinc-300'}>
                            {child.name.trim()}{child.finishRange ? ` · ${child.finishRange}` : ''}
                          </span>
                        </div>
                        {child.branches.length > 0 && renderBranches(child, depth + 1)}
                      </div>
                    );
                  })}
                </div>
              );
              return (
                <div>
                  <div className="text-xs text-zinc-400 uppercase tracking-widest mb-1 px-1">Projected Path</div>
                  <div className="text-xs text-zinc-500 mb-3 px-1">Each finish → next round &amp; opponents → bracket → win/lose, all the way to a division</div>
                  {!poolStarted && (
                    <div className="text-xs text-amber-300/90 bg-amber-900/20 border border-amber-800/40 rounded-lg px-3 py-2 mb-3">
                      Prediction hasn’t started — your pool is still 0-0, so no finish is favored yet. This updates as games are played.
                    </div>
                  )}
                  <div className="space-y-2">
                    {proj.branches.map((b, i) => {
                      const rank = i + 1;
                      const isCurrent = rank === curRank;
                      const expanded = expandedRanks.has(rank);
                      const child = b.node;
                      const rankNum = parseInt(b.label);
                      const fp = data.futurePaths.find(f => f.rank === rankNum);
                      return (
                        <div key={i} className={`bg-zinc-900 rounded-xl border overflow-hidden ${isCurrent ? 'border-yellow-700' : 'border-zinc-700'}`}>
                          <button
                            onClick={() => setExpandedRanks(prev => { const n = new Set(prev); if (n.has(rank)) n.delete(rank); else n.add(rank); return n; })}
                            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className={`text-sm font-semibold ${isCurrent ? 'text-yellow-300' : 'text-white'}`}>{b.label} in pool</span>
                                {isCurrent && <span className="text-[10px] font-bold uppercase tracking-wide text-yellow-300 bg-yellow-900/40 border border-yellow-800/50 rounded px-1 py-0.5">On track now</span>}
                              </div>
                              {/* Before the pool plays, every team is 0-0 and the
                                  rank is just seed order — so don't pin a team (or
                                  a meaningless "(N/A)" tiebreaker) to each finish. */}
                              {poolStarted && fp?.teamAtRankName && fp.teamAtRankWon != null && fp.teamAtRankLost != null && (
                                <div className={`text-xs mt-0.5 truncate ${fp.isUs ? 'text-yellow-400' : 'text-zinc-400'}`}>
                                  {fp.isUs ? 'You' : fp.teamAtRankName} · {fp.teamAtRankWon}-{fp.teamAtRankLost}
                                </div>
                              )}
                              {poolStarted && fp?.teamAtRankTiebreaker && (
                                <div className={`text-[11px] mt-0.5 ${fp.isUs ? 'text-yellow-600' : 'text-zinc-500'}`}>
                                  ↳ {fp.teamAtRankTiebreaker}
                                </div>
                              )}
                              <div className="text-xs text-zinc-400 mt-0.5 truncate">→ {child.name.trim()}</div>
                              {fp?.nextOpponents && fp.nextOpponents.length > 0 && (
                                <div className="text-xs text-zinc-500 mt-0.5">vs {fp.nextOpponents.join(' · ')}</div>
                              )}
                            </div>
                            <span className="text-zinc-500 text-xs shrink-0">{expanded ? '▲' : '▼'}</span>
                          </button>
                          {expanded && (
                            <div className="px-4 pb-3 pt-2 border-t border-zinc-800">
                              {renderBranches(child, 0)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Challenge Rounds + Bracket Play. Challenge/crossover brackets are
                stepping stones that decide which division you land in (no final
                finish rank), so they get their own section above the divisions. */}
            {data.bracketCards.length > 0 && (() => {
                    // Our bracket always renders the live scored view; other
                    // brackets switch from the static who-plays-who tree to the
                    // scored view once their teams are slotted.
                    const viewFor = (bracketName: string) => {
                      const ourActive = data.activeBracket?.bracketName === bracketName ? data.activeBracket : null;
                      const otherView = !ourActive ? (data.activeBrackets?.[bracketName] || null) : null;
                      return ourActive || (otherView?.populated ? otherView : null);
                    };
                    const renderBody = (bracketName: string, rounds: BracketRound[], highlightUs: boolean) => {
                      const view = viewFor(bracketName);
                      if (view) {
                        return (
                          <div className="border-t border-zinc-700">
                            {view.winnersRounds.map((round, ri) => (
                              <div key={ri} className="border-b border-zinc-700/50 last:border-0">
                                <div className="px-4 py-2 bg-zinc-800/30">
                                  <span className={`text-xs font-bold uppercase tracking-wider ${ri === view.winnersRounds.length - 1 ? 'text-yellow-500' : 'text-emerald-600'}`}>
                                    {ri === view.winnersRounds.length - 1 ? '🏆 ' : ''}{round.label}
                                  </span>
                                </div>
                                <div className="px-4 py-2 space-y-2">
                                  {round.matches.map((m, mi) => renderMatch(m, mi, data.teamCode))}
                                </div>
                              </div>
                            ))}
                            {view.placementMatches.length > 0 && (
                              <div>
                                <div className="px-4 py-2 bg-zinc-800/30">
                                  <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Placement Matches</span>
                                </div>
                                <div className="px-4 py-2 space-y-2">
                                  {view.placementMatches.map((m, mi) => renderMatch(m, mi, data.teamCode))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      }
                      if (rounds.length > 0) {
                        return (
                          <div className="border-t border-zinc-700">
                            {rounds.map((round, ri) => (
                              <div key={ri} className="border-b border-zinc-700/50 last:border-0">
                                <div className="px-4 py-2 bg-zinc-800/30">
                                  <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">{round.label}</span>
                                </div>
                                <div className="px-4 py-2 space-y-1.5">
                                  {round.matches.map((m: BracketRoundMatch, mi: number) => {
                                    // Only flag our slot when this bracket is still
                                    // a live landing spot. In brackets we've been
                                    // ruled out of, our pool ref shouldn't light up.
                                    const us = highlightUs && m.hasUs;
                                    return (
                                      <div key={mi} className={`flex items-center text-xs px-2 py-1.5 rounded ${us ? 'bg-yellow-950/40 border border-yellow-800/50' : 'bg-zinc-800/30'}`}>
                                        <span className={`flex-1 truncate ${us ? 'text-yellow-300 font-semibold' : 'text-zinc-300'}`}>{m.team1}</span>
                                        <span className="text-zinc-500 mx-2 shrink-0">vs</span>
                                        <span className={`flex-1 text-right truncate ${us ? 'text-yellow-300 font-semibold' : 'text-zinc-300'}`}>{m.team2}</span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        );
                      }
                      return null;
                    };

                    // Once any bracket is confirmed as our landing spot, we know
                    // where we're playing — so stop coloring the brackets we could
                    // have landed in but didn't. The bracket we're actually in
                    // (activeBracket) is ground truth even when the pool→bracket
                    // prediction never mapped our finish to it — multi-stage
                    // Challenge/Division formats land us somewhere via win/lose
                    // feeds, not a direct pool ref.
                    const activeName = data.activeBracket?.bracketName;
                    const placementKnown = !!activeName || data.bracketCards.some(c => c.confirmed);
                    const renderCard = (c: BracketCard) => {
                          const played = activeName === c.bracketName;
                          const confirmed = c.confirmed || played;
                          const onPath = c.relation !== 'other' || played;
                          // Color a bracket when it's on our path AND either we
                          // don't yet know our finish (so it's a live prediction)
                          // or it's our confirmed landing spot. Ruled-out brackets
                          // go back to gray.
                          const highlight = onPath && (!placementKnown || confirmed);
                          // Highlighted, but our finish isn't locked yet: we could
                          // land here, we don't know that we will.
                          const predicted = highlight && !confirmed;
                          const startTime = viewFor(c.bracketName)?.startTime || c.time;
                          // Show every bracket's tree (predicted who-plays-who now,
                          // live scored once teams are slotted) — on path or not
                          const rounds = c.bracketRounds;
                          return (
                            <div key={c.bracketName} className={`bg-zinc-900 rounded-xl border overflow-hidden ${highlight ? 'border-yellow-700' : 'border-zinc-700'}`}>
                              <div className="px-4 pt-4 pb-3">
                                {predicted && (
                                  <div className="mb-2">
                                    <span className="inline-flex items-center gap-1.5 rounded-md bg-yellow-900/40 border border-yellow-700/60 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-yellow-300">
                                      ◆ Prediction · you could land here
                                    </span>
                                    <div className="mt-1 text-xs text-yellow-600/90">
                                      Highlighted because a pool finish leads here. Matchups (e.g. “Winner of Match 1”) lock in as games finish.
                                    </div>
                                  </div>
                                )}
                                {highlight && confirmed && (
                                  <div className="mb-2">
                                    <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-900/40 border border-emerald-700/60 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                                      ★ Your bracket
                                    </span>
                                  </div>
                                )}
                                <div className="flex items-center justify-between mb-1 gap-2">
                                  <div className={`font-semibold text-base ${highlight ? 'text-white' : 'text-zinc-300'}`}>{c.bracketName}</div>
                                  {c.finishRange && (
                                    <div className={`text-xs font-semibold shrink-0 ${highlight ? 'text-emerald-400' : 'text-zinc-500'}`}>{c.finishRange}</div>
                                  )}
                                </div>
                                <div className="text-zinc-500 text-xs">
                                  {c.teamCount > 0 ? `${c.teamCount} teams` : ''}
                                  {c.bracketDate ? ` · ${c.bracketDate}` : ''}
                                  {startTime ? ` · starts ${startTime}` : ''}
                                </div>
                                {c.detail && (
                                  <div className="mt-2 text-xs text-zinc-300">{c.detail}</div>
                                )}
                              </div>
                              {renderBody(c.bracketName, rounds, highlight)}
                            </div>
                          );
                    };

                    // Challenge/crossover brackets carry no final finish range —
                    // they're stepping stones that decide which division you land
                    // in, so they go in their own section above the divisions.
                    const challengeCards = data.bracketCards.filter(c => !c.finishRange);
                    const divisionCards = data.bracketCards.filter(c => c.finishRange);
                    // Label the section after whatever the event names them:
                    // "Challenge 4" → "Challenge Rounds", "Crossover 1" → "Crossover Rounds".
                    const challengeWord = challengeCards[0]?.bracketName.match(/^([A-Za-z]+)/)?.[1] || 'Challenge';

                    return (
                      <>
                        {challengeCards.length > 0 && (
                          <div>
                            <div className="text-xs text-zinc-400 uppercase tracking-widest mb-1 px-1">{challengeWord} Rounds</div>
                            <div className="text-xs text-zinc-500 mb-3 px-1">Stepping-stone brackets · win or lose here to set which division you play</div>
                            <div className="space-y-4">
                              {challengeCards.map(renderCard)}
                            </div>
                          </div>
                        )}
                        {divisionCards.length > 0 && (
                          <div>
                            <div className="text-xs text-zinc-400 uppercase tracking-widest mb-1 px-1">Bracket Play</div>
                            <div className="text-xs text-zinc-500 mb-3 px-1">
                              {placementKnown
                                ? 'Your bracket highlighted · all divisions by finish'
                                : 'Predicted landing spots highlighted · all divisions by finish'}
                            </div>
                            <div className="space-y-4">
                              {divisionCards.map(renderCard)}
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}

            {/* Fallback: scored bracket view when our bracket isn't among the Bracket Play cards */}
            {data.activeBracket && !data.bracketCards.some(c => c.bracketName === data.activeBracket!.bracketName) && (
              <div>
                <div className="text-xs text-zinc-400 uppercase tracking-widest mb-3 px-1">
                  Bracket Results — {data.activeBracket.bracketName}
                </div>
                <div className="space-y-4">
                  {/* Header card */}
                  <div className="bg-zinc-900 rounded-xl border border-yellow-700 px-4 py-3">
                    <div className="font-bold text-white">{data.activeBracket.bracketName}</div>
                    <div className="text-zinc-400 text-xs">{data.activeBracket.completeName}</div>
                    {data.activeBracket.finishRange && (
                      <div className="mt-1 text-xs">
                        <span className="text-zinc-400">Finish range: </span>
                        <span className="text-emerald-400">{data.activeBracket.finishRange.best}</span>
                        <span className="text-zinc-400"> – </span>
                        <span className="text-zinc-400">{data.activeBracket.finishRange.worst}</span>
                        {data.totalTeams > 0 && <span className="text-zinc-400"> of {data.totalTeams}</span>}
                      </div>
                    )}
                  </div>

                  {/* Championship path — Round of 16 → Quarters → Semis → Championship */}
                  {data.activeBracket.winnersRounds.map((round, ri) => (
                    <div key={ri}>
                      <div className="flex items-center gap-2 mb-2 px-1">
                        <div className={`h-px flex-1 ${ri === data.activeBracket!.winnersRounds.length - 1 ? 'bg-yellow-700' : 'bg-emerald-900'}`} />
                        <span className={`text-xs font-bold uppercase tracking-widest ${ri === data.activeBracket!.winnersRounds.length - 1 ? 'text-yellow-500' : 'text-emerald-700'}`}>
                          {ri === data.activeBracket!.winnersRounds.length - 1 ? '🏆 ' : ''}{round.label}
                        </span>
                        <div className={`h-px flex-1 ${ri === data.activeBracket!.winnersRounds.length - 1 ? 'bg-yellow-700' : 'bg-emerald-900'}`} />
                      </div>
                      <div className="space-y-2 mb-4">
                        {round.matches.map((m, mi) => renderMatch(m, mi, data.teamCode))}
                      </div>
                    </div>
                  ))}

                  {/* Placement matches — shown collapsed at the bottom */}
                  {data.activeBracket.placementMatches.length > 0 && (
                    <div>
                      <div className="flex items-center gap-2 mb-2 px-1">
                        <div className="h-px flex-1 bg-zinc-800" />
                        <span className="text-xs text-zinc-500 font-semibold uppercase tracking-widest">Placement Matches</span>
                        <div className="h-px flex-1 bg-zinc-800" />
                      </div>
                      <div className="space-y-2">
                        {data.activeBracket.placementMatches.map((m, mi) => renderMatch(m, mi, data.teamCode))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Earlier days' pools — sit below Bracket Play while the event is live */}
            <PoolDaysSection data={data} part="earlier" onScenario={setScenarioPool} />

            {/* Footer */}
            <div className="text-center text-zinc-500 text-xs pb-4 space-y-2">
              <div>{data.team} · {data.division} · Auto-refreshes every 90s</div>
              <div>Built with Claude Code</div>
            </div>
          </>
        )}

        {/* Work Schedule view */}
        {view === 'work' && data && (
          <div>
            <div className="text-xs text-zinc-400 uppercase tracking-widest mb-3 px-1">Work Schedule</div>
            {data.workAssignments.length > 0 ? (
              <div className="space-y-2">
                {data.workAssignments.map((w, i) => (
                  <div key={i} className="bg-zinc-900 rounded-xl border border-zinc-700 px-4 py-3 flex items-center gap-4">
                    <div className="text-zinc-400 font-mono text-sm font-semibold w-28">{w.date} {w.time}</div>
                    <div>
                      <div className="text-zinc-300 text-sm">{w.play}</div>
                      <div className="text-zinc-500 text-xs">{w.court}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="bg-zinc-900 rounded-xl border border-zinc-700 p-6 text-center text-zinc-400 text-sm">
                No work assignments scheduled right now.
              </div>
            )}
          </div>
        )}

        {/* Final Standings view — gated until the event is complete */}
        {view === 'standings' && data && (
          data.finalStandings && data.finalStandings.length > 0 ? (
            <div>
              <div className="text-xs text-zinc-400 uppercase tracking-widest mb-3 px-1">Final Standings</div>
              <div className="bg-zinc-900 rounded-xl border border-zinc-700 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-zinc-400 text-xs border-b border-zinc-700">
                      <th className="text-center px-3 py-2 w-10">Rank</th>
                      <th className="text-left px-3 py-2">Team</th>
                      <th className="text-right px-3 py-2 hidden sm:table-cell text-zinc-500">Bracket</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.finalStandings.map((s, i) => (
                      <tr key={i} className={`border-b border-zinc-700 last:border-0 ${s.isUs ? 'bg-yellow-950/40' : ''}`}>
                        <td className="text-center px-3 py-2.5">
                          <span className={`text-xs font-bold font-mono ${
                            s.overallRank === 1 ? 'text-yellow-400' :
                            s.overallRank <= 3 ? 'text-zinc-300' :
                            s.isUs ? 'text-yellow-500' :
                            'text-zinc-400'
                          }`}>
                            {s.tied ? 'T-' : ''}{s.overallRank}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`font-medium ${s.isUs ? 'text-yellow-300' : 'text-zinc-200'}`}>
                            {s.teamName}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right hidden sm:table-cell">
                          <span className="text-zinc-500 text-xs">{s.bracket}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="bg-zinc-900 rounded-xl border border-zinc-700 p-8 text-center">
              <div className="text-4xl mb-3">🏆</div>
              <div className="text-white font-semibold mb-1">Final standings aren&apos;t in yet</div>
              <div className="text-zinc-400 text-sm">Coming at the end of the tournament — overall placements post once bracket play wraps up.</div>
            </div>
          )
        )}

        {/* Division Pool Play view — everyone's pools across the division */}
        {view === 'pools' && (
          <>
            {divisionLoading && !divisionData && (
              <div className="flex items-center justify-center py-20 text-zinc-400">Loading division pools…</div>
            )}
            {divisionData && (
              <div className="space-y-5">
                {divisionData.poolPlayComplete && (
                  <div className="bg-zinc-900 rounded-xl border border-emerald-800/60 p-5 text-center">
                    <div className="text-3xl mb-2">✅</div>
                    <div className="text-white font-semibold mb-1">Pool play is complete</div>
                    <div className="text-zinc-400 text-sm">
                      Head to <button onClick={() => openView('tracker')} className="text-yellow-400 underline">Live Tracker</button> and pick a team to follow bracket play.
                    </div>
                  </div>
                )}
                {(() => {
                  // Group pools by round ("Round 1 Pool 1" → "Round 1";
                  // "Round 1 Red 1" → "Round 1")
                  const groups: Record<string, DivisionPool[]> = {};
                  const order: string[] = [];
                  for (const p of divisionData.pools) {
                    const g = /\bPool\b/i.test(p.name)
                      ? (p.name.replace(/\s*Pool\b.*$/i, '').trim() || 'Pools')
                      : (p.name.match(/^(Round\s+\d+(?:\s+Group\s+\d+)?)\b/i)?.[1] || 'Pools');
                    if (!groups[g]) { groups[g] = []; order.push(g); }
                    groups[g].push(p);
                  }
                  return order.map(g => (
                    <div key={g} className="space-y-2">
                      {order.length > 1 && <div className="text-xs text-zinc-400 uppercase tracking-widest px-1">{g}</div>}
                      {groups[g].map(p => (
                        <div key={p.name} className="bg-zinc-900 rounded-xl border border-zinc-700 overflow-hidden">
                          <div className="px-3 py-2 border-b border-zinc-700">
                            <div className="text-sm font-semibold text-white">{p.name}</div>
                            {p.courts.length > 0 && <div className="text-xs text-zinc-500 mt-0.5">{p.courts.join(' · ')}</div>}
                          </div>
                          <table className="w-full text-sm">
                            <tbody>
                              {p.standings.map((s, i) => {
                                // Highlight the focus team wherever it shows up
                                const isUs = sameTeam(s.teamCode, selectedTeam);
                                return (
                                  <tr key={i} className={`border-b border-zinc-800 last:border-0 ${isUs ? 'bg-yellow-950/40' : ''}`}>
                                    <td className="pl-3 py-2 w-6 text-center">
                                      {s.finishRank ? <span className={`text-xs font-bold ${isUs ? 'text-yellow-300' : 'text-zinc-300'}`}>{s.finishRank}</span> : <span className="text-zinc-600 text-xs">{i + 1}</span>}
                                    </td>
                                    <td className="px-2 py-2">
                                      <div className={isUs ? 'text-yellow-300 font-medium' : 'text-zinc-200'}>{s.teamName}</div>
                                      {s.displayCode && <div className="text-zinc-600 text-xs">{s.displayCode}</div>}
                                    </td>
                                    <td className={`px-3 py-2 text-right text-xs whitespace-nowrap ${isUs ? 'text-yellow-400' : 'text-zinc-400'}`}>{s.matchesWon}-{s.matchesLost}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ))}
                    </div>
                  ));
                })()}
              </div>
            )}
          </>
        )}

        {/* Starting Seeds view — pre-tournament overall ranking */}
        {view === 'seeds' && (
          <>
            {divisionLoading && !divisionData && (
              <div className="flex items-center justify-center py-20 text-zinc-400">Loading seeds…</div>
            )}
            {divisionData && (
              divisionData.seeds.length > 0 ? (
                <div>
                  <div className="text-xs text-zinc-400 uppercase tracking-widest mb-1 px-1">Tournament Seeding</div>
                  <div className="text-xs text-zinc-500 mb-3 px-1">Starting overall ranking · as seeded before play</div>
                  <div className="bg-zinc-900 rounded-xl border border-zinc-700 overflow-hidden">
                    <table className="w-full text-sm">
                      <tbody>
                        {divisionData.seeds.map(s => {
                          const isUs = sameTeam(s.teamCode, selectedTeam);
                          return (
                            <tr key={s.teamCode} className={`border-b border-zinc-800 last:border-0 ${isUs ? 'bg-yellow-950/40' : ''}`}>
                              <td className="pl-3 py-2.5 w-10 text-center">
                                <span className={`text-xs font-bold font-mono ${isUs ? 'text-yellow-300' : s.seed <= 3 ? 'text-yellow-400' : 'text-zinc-400'}`}>{s.seed}</span>
                              </td>
                              <td className="px-2 py-2.5">
                                <div className={isUs ? 'text-yellow-300 font-medium' : 'text-zinc-200 font-medium'}>{s.teamName}</div>
                                {s.club && <div className="text-zinc-600 text-xs">{s.club}</div>}
                              </td>
                              <td className="px-3 py-2.5 text-right text-zinc-600 text-xs">{s.displayCode || ''}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="bg-zinc-900 rounded-xl border border-zinc-700 p-8 text-center">
                  <div className="text-4xl mb-3">🔢</div>
                  <div className="text-white font-semibold mb-1">No starting seeds published</div>
                  <div className="text-zinc-400 text-sm">This tournament didn’t list a starting overall ranking. When an event seeds teams, they show up here.</div>
                </div>
              )
            )}
          </>
        )}

        {/* Court Play view — per-court, per-day match schedule (our division) */}
        {view === 'courts' && (
          <>
            {courtSchedLoading && !courtSched && (
              <div className="flex items-center justify-center py-20 text-zinc-400">Loading court schedule…</div>
            )}
            {courtSched && courtSched.matches.length === 0 && (
              <div className="bg-zinc-900 rounded-xl border border-zinc-700 p-6 text-center text-zinc-400 text-sm">No scheduled matches published yet.</div>
            )}
            {courtSched && courtSched.matches.length > 0 && (() => {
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
                  <div className="text-xs text-zinc-400 uppercase tracking-widest mb-1 px-1">Court Play</div>
                  <div className="text-xs text-zinc-500 mb-3 px-1">Match schedule by day &amp; court · all divisions (bracket play); pool play is your division</div>
                  <div className="flex gap-2 mb-3">
                    <select value={schedDay} onChange={e => { setSchedDay(e.target.value); }}
                      className="flex-1 bg-zinc-800 border border-zinc-700 text-zinc-100 text-sm rounded-lg px-3 py-2 appearance-none focus:outline-none focus:border-yellow-500">
                      {courtSched.days.map(d => <option key={d} value={d}>{dayLabel(d)}</option>)}
                    </select>
                    <select value={effectiveCourt} onChange={e => setSchedCourt(e.target.value)}
                      className="flex-1 bg-zinc-800 border border-zinc-700 text-zinc-100 text-sm rounded-lg px-3 py-2 appearance-none focus:outline-none focus:border-yellow-500">
                      <option value="">All courts</option>
                      {courtsForDay.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  {shown.length === 0 ? (
                    <div className="bg-zinc-900 rounded-xl border border-zinc-700 p-6 text-center text-zinc-400 text-sm">No matches scheduled here.</div>
                  ) : (
                    <div className="bg-zinc-900 rounded-xl border border-zinc-700 divide-y divide-zinc-800 overflow-hidden">
                      {shown.map(m => {
                        const us = t1Us(m) || t2Us(m);
                        return (
                          <div key={m.matchId} className={`px-3 py-2.5 ${us ? 'bg-yellow-950/40' : ''}`}>
                            <div className="flex items-center gap-2 text-[11px] text-zinc-500 mb-0.5">
                              <span className="font-mono text-zinc-400">{m.time}</span>
                              {!effectiveCourt && <span className="text-zinc-400">{m.court}</span>}
                              <span className="truncate">{m.division}{m.play ? ` · ${m.play}` : ''}</span>
                              {m.hasScores && m.scoreText && <span className="ml-auto font-mono text-zinc-400 shrink-0">{m.scoreText}</span>}
                            </div>
                            <div className="text-sm text-zinc-200">
                              <span className={t1Us(m) ? 'text-yellow-300 font-semibold' : ''}>{m.team1}</span>
                              <span className="text-zinc-500"> vs </span>
                              <span className={t2Us(m) ? 'text-yellow-300 font-semibold' : ''}>{m.team2}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}
          </>
        )}
      </div>

      {scenarioPool && <ScenarioModal pool={scenarioPool} onClose={() => setScenarioPool(null)} />}
    </div>
  );
}
