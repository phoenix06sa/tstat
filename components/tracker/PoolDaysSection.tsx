'use client';

import type { PoolInfo, PoolMatch, SetScore, TournamentData, WorkAssignment } from './types';
import { clubTeamCode, dateKey, splitDateLabel } from './types';
import { SectionHeader } from './SectionHeader';

export function SetScores({
  sets,
  hasScores,
  eventComplete,
  showPointDiff = false,
}: {
  sets: SetScore[];
  hasScores: boolean;
  eventComplete?: boolean;
  showPointDiff?: boolean;
}) {
  const emptyLabel = eventComplete ? 'No result recorded' : 'No scores yet';
  if (!hasScores) return <span className="text-faint text-sm">{emptyLabel}</span>;
  const played = sets.filter(s => s.us !== null && s.them !== null);
  if (!played.length) return <span className="text-faint text-sm">{emptyLabel}</span>;
  const ptsUs = played.reduce((sum, s) => sum + (s.us ?? 0), 0);
  const ptsThem = played.reduce((sum, s) => sum + (s.them ?? 0), 0);
  const diff = ptsUs - ptsThem;
  return (
    <div className="flex flex-wrap items-center gap-2 mt-1.5">
      {played.map((s, i) => {
        const weWon = (s.us ?? 0) > (s.them ?? 0);
        const tied = (s.us ?? 0) === (s.them ?? 0);
        const cls = weWon
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : tied
            ? 'bg-slate-100 text-slate-700 border-slate-200'
            : 'bg-rose-50 text-rose-700 border-rose-200';
        return (
          <span key={i} className={`text-sm font-mono font-semibold tnum px-2 py-0.5 rounded-md border ${cls}`}>
            {s.us}-{s.them}
          </span>
        );
      })}
      {showPointDiff && (
        <span className={`text-xs font-mono font-medium tnum ${diff > 0 ? 'text-emerald-700' : diff < 0 ? 'text-rose-700' : 'text-muted'}`}>
          {ptsUs}–{ptsThem} ({diff > 0 ? `+${diff}` : diff} pts)
        </span>
      )}
    </div>
  );
}

// Pool standings + matches for the tracker. While the tournament is live,
// part="primary" shows today + upcoming rounds at the top under a banner, and
// part="earlier" shows past rounds (rendered lower on the page, below Bracket
// Play). When it's over / not started, primary renders all days first→last and
// earlier renders nothing.
export function PoolDaysSection({ data, part, onScenario }: {
  data: TournamentData;
  part: 'primary' | 'earlier';
  onScenario: (pool: PoolInfo) => void;
}) {
  const pools: PoolInfo[] = data.pools && data.pools.length > 0
    ? data.pools
    : data.poolStandings.length > 0
      ? [{ poolName: data.poolName, poolCourt: data.poolCourt, date: '', standings: data.poolStandings }]
      : [];

  // Pool matches grouped by date (bracket matches live in Bracket Play),
  // interleaved chronologically with same-day work/ref assignments so parents
  // & players never miss a ref duty sitting right after their last pool match.
  type DayEntry =
    | { kind: 'match'; timestamp: number; match: PoolMatch }
    | { kind: 'work'; timestamp: number; work: WorkAssignment };

  const entriesByDate: Record<string, DayEntry[]> = {};
  const standaloneWork: WorkAssignment[] = [];
  for (const m of data.matches.filter(m => m.isPoolPlay)) {
    const d = m.date || 'Date TBA';
    if (!entriesByDate[d]) entriesByDate[d] = [];
    entriesByDate[d].push({ kind: 'match', timestamp: m.timestamp ?? Number.MAX_SAFE_INTEGER, match: m });
  }
  for (const w of data.workAssignments || []) {
    const d = w.date || '';
    if (d && entriesByDate[d]) {
      entriesByDate[d].push({ kind: 'work', timestamp: w.timestamp ?? Number.MAX_SAFE_INTEGER, work: w });
    } else {
      standaloneWork.push(w);
    }
  }
  standaloneWork.sort((a, b) => (a.timestamp ?? Number.MAX_SAFE_INTEGER) - (b.timestamp ?? Number.MAX_SAFE_INTEGER));
  for (const d of Object.keys(entriesByDate)) {
    entriesByDate[d].sort((a, b) => a.timestamp - b.timestamp);
  }
  const year = (data.dates.match(/\b(20\d{2})\b/) || [])[1] || '';

  const workCard = (w: WorkAssignment, key: string, showDate = false) => (
    <div key={key} className="bg-amber-50/80 rounded-xl border border-amber-200 px-4 py-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2 mb-0.5 flex-wrap">
          <span className="text-[11px] font-bold uppercase tracking-wide bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-md">🧹 Work / Ref</span>
          {showDate && w.date && <span className="text-xs text-muted font-medium">{w.date}</span>}
          {w.time && <span className="text-xs text-fg font-mono font-medium tnum">{w.time}</span>}
          {w.court && <span className="text-xs text-muted">{w.court}</span>}
        </div>
        <div className="text-sm text-amber-950 font-medium truncate">{w.play || 'Work Assignment'}</div>
      </div>
    </div>
  );

  const matchCard = (m: PoolMatch, i: number) => {
    const oppCode = clubTeamCode(m.opponentCode);
    const outcome = m.outcome ?? (m.weWon === true ? 'win' : m.weWon === false ? 'loss' : null);
    const borderCls =
      outcome === 'win' ? '!border-emerald-300 border-l-4 !border-l-emerald-500' :
      outcome === 'loss' ? '!border-rose-300 border-l-4 !border-l-rose-500' :
      outcome === 'tie' ? '!border-slate-300 border-l-4 !border-l-slate-400' : '';
    const badgeCls =
      outcome === 'win' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
      outcome === 'loss' ? 'bg-rose-50 text-rose-700 border-rose-200' :
      'bg-slate-100 text-slate-700 border-slate-300';
    const badgeLabel = outcome === 'win' ? 'WIN' : outcome === 'loss' ? 'LOSS' : 'SPLIT';
    return (
      <div key={i} className={`panel p-4 ${borderCls}`}>
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="text-xs text-muted font-mono">{m.matchName}</span>
              {m.time
                ? <span className="text-xs text-fg font-mono font-medium tnum">{m.time}</span>
                : m.unscheduled && <span className="text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200 px-1.5 py-0.5 rounded-md">Time TBA</span>}
              {m.court && <span className="text-xs text-muted">{m.court}</span>}
              {m.isPoolPlay && <span className="text-[11px] font-medium bg-[#edf3fc] text-accent-hi border border-accent/20 px-1.5 py-0.5 rounded-md">Pool</span>}
              {!m.isPoolPlay && <span className="text-[11px] font-medium bg-violet-50 text-violet-700 border border-violet-200 px-1.5 py-0.5 rounded-md">Bracket</span>}
            </div>
            {(m.opponent || '').trim()
              ? (
                <div className="heading text-fg text-base">
                  vs {m.opponent}
                  {oppCode && <span className="ml-1.5 text-[11px] font-mono font-normal text-faint">{oppCode}</span>}
                </div>
              )
              : <div className="font-semibold text-faint italic text-base">Opponent TBD</div>}
            <SetScores sets={m.sets} hasScores={m.hasScores} eventComplete={data.eventComplete} showPointDiff={outcome === 'tie'} />
          </div>
          {outcome !== null && (
            <div className={`text-xs font-bold px-2.5 py-1 rounded-lg border shrink-0 ${badgeCls}`}>
              {badgeLabel}
            </div>
          )}
        </div>
        {m.workTeam && m.workTeam !== 'No Work Team' && (
          <div className="mt-2.5 text-xs text-muted border-t border-line pt-2">Work: {m.workTeam}</div>
        )}
      </div>
    );
  };

  const unscheduledMatchCard = (m: PoolMatch, i: number) => {
    const oppCode = clubTeamCode(m.opponentCode);
    return (
      <div key={`unsched-${i}`} className="rounded-xl border border-dashed border-line bg-ink/50 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-0.5 flex-wrap">
              <span className="text-xs text-faint font-mono">{m.matchName}</span>
              <span className="text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200 px-1.5 py-0.5 rounded-md">
                Not scheduled
              </span>
            </div>
            {(m.opponent || '').trim() ? (
              <div className="text-sm font-medium text-muted">
                vs {m.opponent}
                {oppCode && <span className="ml-1.5 text-[11px] font-mono font-normal text-faint">{oppCode}</span>}
              </div>
            ) : (
              <div className="text-sm italic text-faint">Opponent TBD</div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const standingsTable = (pool: PoolInfo, dl: { weekday: string; full: string }, showDivider: boolean) => {
    const isPartialPool = (pool.scheduledMatchCount ?? 0) > 0 && (pool.unscheduledMatchCount ?? 0) > 0;
    return (
    <div className="space-y-3">
      <SectionHeader
        emoji="📊"
        title={`${dl.weekday ? `${dl.weekday} ` : ''}Pool Standings`}
        subtitle={[pool.poolName, pool.poolCourt].filter(Boolean).join(' · ')}
        meta={dl.full || undefined}
        divider={showDivider}
      />
      {isPartialPool && (
        <div className="bg-amber-50/80 border border-amber-200 rounded-xl px-3.5 py-2.5 text-xs text-amber-950 leading-relaxed">
          <span className="font-semibold">Partial pool play:</span>{' '}
          {pool.standings.length} teams in this pool — {data.team || 'your team'} has{' '}
          <span className="font-semibold">{pool.scheduledMatchCount} scheduled match{pool.scheduledMatchCount === 1 ? '' : 'es'}</span>{' '}
          ({pool.unscheduledMatchCount} pool pairing{pool.unscheduledMatchCount === 1 ? ' is' : 's are'} not scheduled in AES).
        </div>
      )}
      <div className="panel overflow-x-auto">
        {pool.standings.some(s => s.isUs) && (
          <div className="px-4 py-2.5 border-b border-line bg-ink/50 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted">Live tiebreaker &amp; placement math</span>
            <button
              onClick={() => onScenario(pool)}
              className="btn-ghost !py-1.5 !px-3 !text-xs !text-accent-hi !border-accent/25 !bg-[#edf3fc] hover:!bg-[#e2ecfa] shrink-0"
            >
              📊 What it takes to place
            </button>
          </div>
        )}
        <table className="w-full text-sm">
          <thead>
            <tr className="eyebrow border-b border-line bg-ink">
              <th className="text-left px-4 py-2 font-semibold">Team</th>
              <th className="text-center px-2 py-2 font-semibold">M W-L</th>
              <th className="text-center px-2 py-2 font-semibold">S W-L</th>
              <th className="text-center px-2 py-2 font-semibold">Rank</th>
            </tr>
          </thead>
          <tbody>
            {pool.standings.map((s, i) => {
              const code = clubTeamCode(s.displayCode || s.teamCode);
              return (
                <tr key={i} className={`border-b border-line last:border-0 ${s.isUs ? 'bg-[#edf3fc]' : ''}`}>
                  <td className="px-4 py-3">
                    <div className={`font-medium ${s.isUs ? 'text-accent-hi font-semibold' : 'text-fg'}`}>
                      {s.teamName}
                      {code && <span className="ml-1.5 text-[11px] font-mono font-normal text-faint">{code}</span>}
                    </div>
                    {s.tiebreaker && (s.matchesWon + s.matchesLost + s.setsWon + s.setsLost) > 0 && (
                      <div className={`text-xs mt-0.5 ${s.isUs ? 'text-accent-hi/80' : 'text-muted'}`}>
                        ↑ {s.tiebreaker}
                      </div>
                    )}
                  </td>
                <td className="text-center px-2 py-3 text-fg font-mono font-medium tnum">{s.matchesWon}-{s.matchesLost}</td>
                <td className="text-center px-2 py-3 text-muted font-mono tnum">{s.setsWon}-{s.setsLost}</td>
                <td className="text-center px-2 py-3">
                  {s.finishRank ? (
                    <span className={`rounded-md px-2 py-0.5 text-xs font-bold tnum ${s.isUs ? 'bg-accent text-white' : 'bg-panel-2 text-fg border border-line'}`}>
                      {s.finishRankText || `#${s.finishRank}`}
                    </span>
                  ) : <span className="text-faint text-xs">—</span>}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
    );
  };

  const poolsSorted = [...pools].sort((a, b) => dateKey(a.date) - dateKey(b.date));
  const sortedDates = Object.keys(entriesByDate).sort((a, b) => dateKey(a) - dateKey(b));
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
    const allEntries = entriesByDate[d];
    const scheduledEntries = allEntries.filter(e => e.kind === 'work' || !(e.match.isPoolPlay && e.match.unscheduled));
    const unscheduledMatches = allEntries
      .filter((e): e is { kind: 'match'; timestamp: number; match: PoolMatch } => e.kind === 'match' && !!(e.match.isPoolPlay && e.match.unscheduled))
      .map(e => e.match);
    const splitUnscheduled = scheduledEntries.length > 0 && unscheduledMatches.length > 0;
    const primaryEntries = splitUnscheduled ? scheduledEntries : allEntries;
    const hasWork = primaryEntries.some(e => e.kind === 'work');
    return (
      <div key={d} className="space-y-3">
        <SectionHeader
          emoji="📅"
          title={`${ddl.weekday ? `${ddl.weekday} ` : ''}Schedule`}
          subtitle={hasWork ? 'Pool matches & work assignments' : 'Pool matches'}
          meta={ddl.full || d || undefined}
          divider
        />
        {primaryEntries.map((entry, i) =>
          entry.kind === 'match' ? matchCard(entry.match, i) : workCard(entry.work, `work-${i}`)
        )}
        {splitUnscheduled && (
          <div className="pt-2 space-y-2">
            <div className="px-1">
              <div className="text-xs font-semibold text-muted uppercase tracking-wide">
                Not Scheduled in AES ({unscheduledMatches.length})
              </div>
              <div className="text-xs text-faint">
                Listed in this pool, but no time or court is assigned
              </div>
            </div>
            {unscheduledMatches.map((m, i) => unscheduledMatchCard(m, i))}
          </div>
        )}
      </div>
    );
  };
  const renderPool = (pool: PoolInfo, pi: number, showDivider = pi > 0) => {
    const dl = splitDateLabel(pool.date, year);
    const dates = (ownedDates.get(pi) || []).sort((a, b) => dateKey(a) - dateKey(b));
    return (
      <div key={pi} className="space-y-4">
        {standingsTable(pool, dl, showDivider)}
        {dates.map(matchGroup)}
      </div>
    );
  };
  const safetyNet = sortedDates.filter(d => !owned.has(d)).map(matchGroup);

  const now = new Date();
  const todayKey = now.getMonth() * 100 + now.getDate();
  const bracketKeys = (data.bracketCards || []).map(c => dateKey(c.bracketDate)).filter(k => k >= 0);
  const dayKeys = [...poolsSorted.map(p => dateKey(p.date)), ...sortedDates.map(dateKey), ...bracketKeys].filter(k => k >= 0);
  const pinToday = dayKeys.length > 0 && todayKey >= Math.min(...dayKeys) && todayKey <= Math.max(...dayKeys);

  const standaloneWorkSection = standaloneWork.length > 0 ? (
    <div className="space-y-3">
      <SectionHeader
        emoji="🧹"
        title="Work / Ref Assignments"
        subtitle="Bracket &amp; other scheduled ref duties"
        divider={poolsSorted.length > 0}
      />
      <div className="space-y-2">
        {standaloneWork.map((w, i) => workCard(w, `standalone-work-${i}`, true))}
      </div>
    </div>
  ) : null;

  if (!pinToday) {
    if (part === 'earlier') return null;
    return <>{poolsSorted.map((p, i) => renderPool(p, i, i > 0))}{safetyNet}{standaloneWorkSection}</>;
  }

  const todayAndFuture = poolsSorted.map((_, i) => i).filter(i => { const k = dateKey(poolsSorted[i].date); return k < 0 || k >= todayKey; });
  const earlier = poolsSorted.map((_, i) => i).filter(i => { const k = dateKey(poolsSorted[i].date); return k >= 0 && k < todayKey; })
    .sort((a, b) => dateKey(poolsSorted[b].date) - dateKey(poolsSorted[a].date));

  const todayAndFutureWork = standaloneWork.filter(w => { const k = dateKey(w.date); return k < 0 || k >= todayKey; });
  const earlierWork = standaloneWork.filter(w => { const k = dateKey(w.date); return k >= 0 && k < todayKey; });

  if (part === 'earlier') {
    if (earlier.length === 0 && earlierWork.length === 0) return null;
    return (
      <div className="space-y-5">
        <SectionHeader
          emoji="🕘"
          title="Earlier Days"
          subtitle="Completed pool rounds from previous days"
          divider
        />
        {earlier.length > 0 && (
          <div className="space-y-6">{earlier.map((i, idx) => renderPool(poolsSorted[i], i, idx > 0))}</div>
        )}
        {earlierWork.length > 0 && (
          <div className="space-y-2">
            {earlierWork.map((w, i) => workCard(w, `earlier-work-${i}`, true))}
          </div>
        )}
      </div>
    );
  }

  const todayLabel = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <>
      <div className="space-y-4">
        <div className="flex items-center gap-2 px-1">
          <span className="eyebrow !text-emerald-700">🟢 Today &amp; Upcoming</span>
          <span className="text-xs text-muted">{todayLabel}</span>
          <div className="h-px flex-1 bg-emerald-200" />
        </div>
        {todayAndFutureWork.length > 0 && (
          <div className="space-y-2">
            {todayAndFutureWork.map((w, i) => workCard(w, `today-work-${i}`, true))}
          </div>
        )}
        {todayAndFuture.length > 0 && (
          <div className="space-y-6">{todayAndFuture.map((i, idx) => renderPool(poolsSorted[i], i, idx > 0))}</div>
        )}
      </div>
      {safetyNet}
    </>
  );
}
