'use client';

import { useState } from 'react';
import type { TournamentData, View } from './types';
import { buildScheduleIcs, formatScheduleForChat } from '@/lib/tournament/schedule-export';

export function ScheduleActions({
  data,
  shareUrl,
  compact = false,
}: {
  data: TournamentData;
  shareUrl: string;
  compact?: boolean;
}) {
  const [copiedSched, setCopiedSched] = useState(false);

  const hasItems = data.matches.length > 0 || data.workAssignments.length > 0;
  if (!hasItems) return null;

  const handleCopySchedule = async () => {
    const text = formatScheduleForChat(data, shareUrl);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.prompt('Copy schedule:', text);
    }
    setCopiedSched(true);
    setTimeout(() => setCopiedSched(false), 2000);
  };

  const handleDownloadIcs = () => {
    const ics = buildScheduleIcs(data, shareUrl);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = (data.team || 'schedule').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    a.href = url;
    a.download = `${slug}-schedule.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const btnCls = compact
    ? 'text-xs px-2.5 py-1.5 rounded-lg border transition-colors inline-flex items-center gap-1.5'
    : 'text-xs px-3 py-1.5 rounded-lg border transition-colors inline-flex items-center gap-1.5';

  return (
    <div className="flex flex-wrap gap-2">
      <button
        onClick={handleCopySchedule}
        className={`${btnCls} ${
          copiedSched
            ? 'bg-emerald-900/50 border-emerald-700 text-emerald-200'
            : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-200'
        }`}
      >
        <span>{copiedSched ? '✓' : '📋'}</span>
        <span>{copiedSched ? 'Copied for chat' : 'Copy schedule'}</span>
      </button>
      <button
        onClick={handleDownloadIcs}
        className={`${btnCls} bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-200`}
      >
        <span>📅</span>
        <span>Add to calendar</span>
      </button>
    </div>
  );
}

export function HubSummary({
  data,
  shareUrl,
  onOpenView,
}: {
  data: TournamentData;
  shareUrl: string;
  onOpenView: (v: View) => void;
}) {
  // Completed tournament summary
  const ourFinal = data.finalStandings.find(s => s.isUs);
  const scoredMatches = data.matches.filter(m => m.hasScores && m.weWon !== null);
  const totalW = scoredMatches.filter(m => m.weWon === true).length;
  const totalL = scoredMatches.filter(m => m.weWon === false).length;

  // Next upcoming match or work assignment
  const upcomingMatches = data.matches
    .filter(m => !m.hasScores)
    .sort((a, b) => (a.timestamp ?? Number.MAX_SAFE_INTEGER) - (b.timestamp ?? Number.MAX_SAFE_INTEGER));
  const upcomingWork = [...data.workAssignments]
    .sort((a, b) => (a.timestamp ?? Number.MAX_SAFE_INTEGER) - (b.timestamp ?? Number.MAX_SAFE_INTEGER));

  const nextMatch = upcomingMatches[0] || null;
  const nextWork = upcomingWork[0] || null;

  // Current pool standing (latest pool)
  const latestPool = data.pools.length > 0 ? data.pools[data.pools.length - 1] : null;
  const ourPoolRow = (latestPool?.standings || data.poolStandings).find(s => s.isUs) || null;
  const poolPlayed = ourPoolRow ? (ourPoolRow.matchesWon + ourPoolRow.matchesLost) > 0 : false;

  // Determine whether match or work is first chronologically
  const workBeforeMatch =
    nextWork &&
    (!nextMatch || (nextWork.timestamp ?? Number.MAX_SAFE_INTEGER) < (nextMatch.timestamp ?? Number.MAX_SAFE_INTEGER));

  if (ourFinal) {
    return (
      <div className="bg-zinc-900 rounded-xl border border-yellow-800/60 p-4 space-y-3">
        <button onClick={() => onOpenView('standings')} className="w-full text-left group">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-yellow-400">🏆 Tournament Complete</span>
            <span className="text-xs text-zinc-500 group-hover:text-zinc-300">Final Standings →</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2 flex-wrap">
            <span className="text-lg font-bold text-white">
              Finished {ourFinal.tied ? 'T-' : ''}#{ourFinal.overallRank}
              {data.totalTeams > 0 ? ` of ${data.totalTeams}` : ''}
            </span>
            {scoredMatches.length > 0 && (
              <span className="text-xs font-mono text-zinc-400">({totalW}W–{totalL}L)</span>
            )}
          </div>
          <div className="text-xs text-zinc-400 mt-0.5">{ourFinal.bracket}</div>
        </button>
        <div className="pt-2 border-t border-zinc-800">
          <ScheduleActions data={data} shareUrl={shareUrl} compact />
        </div>
      </div>
    );
  }

  return (
    <div className="bg-zinc-900 rounded-xl border border-zinc-700 p-4 space-y-3">
      {workBeforeMatch && nextWork ? (
        <button onClick={() => onOpenView('work')} className="w-full text-left group">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">🧹 Next Up · Work Duty</span>
            <span className="text-xs text-zinc-500 group-hover:text-zinc-300">Work Schedule →</span>
          </div>
          <div className="mt-1 text-base font-bold text-white">
            {[nextWork.date, nextWork.time].filter(Boolean).join(' · ') || 'Scheduled'}
          </div>
          <div className="text-xs text-zinc-400 mt-0.5">
            {[nextWork.court, nextWork.play].filter(Boolean).join(' · ')}
          </div>
        </button>
      ) : nextMatch ? (
        <button onClick={() => onOpenView('tracker')} className="w-full text-left group">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">🏐 Next Match</span>
            <span className="text-xs text-zinc-500 group-hover:text-zinc-300">Live Tracker →</span>
          </div>
          <div className="mt-1 text-base font-bold text-white">
            {(nextMatch.opponent || '').trim() ? `vs ${nextMatch.opponent}` : 'Opponent TBD'}
          </div>
          <div className="text-xs text-zinc-300 mt-0.5">
            {[nextMatch.date, nextMatch.time, nextMatch.court].filter(Boolean).join(' · ')}
          </div>
          {nextWork && nextWork.date === nextMatch.date && (
            <div className="text-xs text-amber-300/90 mt-1">
              🧹 Also working {nextWork.time}{nextWork.court ? ` (${nextWork.court})` : ''}
            </div>
          )}
        </button>
      ) : (
        <button onClick={() => onOpenView('tracker')} className="w-full text-left group">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">🏐 Tournament Status</span>
            <span className="text-xs text-zinc-500 group-hover:text-zinc-300">Live Tracker →</span>
          </div>
          <div className="mt-1 text-sm font-semibold text-white">
            {scoredMatches.length > 0
              ? `Overall record: ${totalW}W–${totalL}L`
              : `${data.poolName || data.division} · Schedule loaded`}
          </div>
        </button>
      )}

      {poolPlayed && ourPoolRow && (
        <div className="flex items-center gap-2 text-xs text-zinc-400 pt-1">
          <span className="bg-zinc-800 border border-zinc-700 rounded px-2 py-0.5 font-mono text-zinc-200">
            Pool {ourPoolRow.matchesWon}-{ourPoolRow.matchesLost}
          </span>
          <span className="truncate">
            {latestPool?.poolName || data.poolName}
            {ourPoolRow.finishRankText ? ` · ${ourPoolRow.finishRankText}` : ''}
          </span>
        </div>
      )}

      <div className="pt-2 border-t border-zinc-800">
        <ScheduleActions data={data} shareUrl={shareUrl} compact />
      </div>
    </div>
  );
}
