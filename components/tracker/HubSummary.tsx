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
    ? 'text-xs font-medium px-3 py-2 rounded-xl border transition-all active:scale-[0.97] inline-flex items-center gap-1.5'
    : 'text-xs font-medium px-3.5 py-2 rounded-xl border transition-all active:scale-[0.97] inline-flex items-center gap-1.5';

  return (
    <div className="flex flex-wrap gap-2">
      <button
        onClick={handleCopySchedule}
        className={`${btnCls} ${
          copiedSched
            ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-200'
            : 'bg-slate-800/80 hover:bg-slate-800 border-slate-700/80 text-slate-200'
        }`}
      >
        <span>{copiedSched ? '✓' : '📋'}</span>
        <span>{copiedSched ? 'Copied for chat' : 'Copy schedule'}</span>
      </button>
      <button
        onClick={handleDownloadIcs}
        className={`${btnCls} bg-slate-800/80 hover:bg-slate-800 border-slate-700/80 text-slate-200`}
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
  const ourFinal = data.finalStandings.find(s => s.isUs);
  const scoredMatches = data.matches.filter(m => m.hasScores && m.weWon !== null);
  const totalW = scoredMatches.filter(m => m.weWon === true).length;
  const totalL = scoredMatches.filter(m => m.weWon === false).length;

  const upcomingMatches = data.matches
    .filter(m => !m.hasScores)
    .sort((a, b) => (a.timestamp ?? Number.MAX_SAFE_INTEGER) - (b.timestamp ?? Number.MAX_SAFE_INTEGER));
  const upcomingWork = [...data.workAssignments]
    .sort((a, b) => (a.timestamp ?? Number.MAX_SAFE_INTEGER) - (b.timestamp ?? Number.MAX_SAFE_INTEGER));

  const nextMatch = upcomingMatches[0] || null;
  const nextWork = upcomingWork[0] || null;

  const latestPool = data.pools.length > 0 ? data.pools[data.pools.length - 1] : null;
  const ourPoolRow = (latestPool?.standings || data.poolStandings).find(s => s.isUs) || null;
  const poolPlayed = ourPoolRow ? (ourPoolRow.matchesWon + ourPoolRow.matchesLost) > 0 : false;

  const workBeforeMatch =
    nextWork &&
    (!nextMatch || (nextWork.timestamp ?? Number.MAX_SAFE_INTEGER) < (nextMatch.timestamp ?? Number.MAX_SAFE_INTEGER));

  if (ourFinal) {
    return (
      <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-amber-950/35 rounded-2xl border border-amber-500/35 shadow-lg shadow-black/30 p-4 space-y-3">
        <button onClick={() => onOpenView('standings')} className="w-full text-left group active:opacity-80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">🏆 Tournament Complete</span>
            <span className="text-xs text-slate-400 group-hover:text-slate-200">Final Standings →</span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
            <span className="text-xl font-bold text-white tabular-nums">
              Finished {ourFinal.tied ? 'T-' : ''}#{ourFinal.overallRank}
              {data.totalTeams > 0 ? ` of ${data.totalTeams}` : ''}
            </span>
            {scoredMatches.length > 0 && (
              <span className="text-xs font-mono tabular-nums text-amber-200/80 bg-amber-500/15 border border-amber-500/30 rounded-md px-1.5 py-0.5">
                {totalW}W–{totalL}L
              </span>
            )}
          </div>
          <div className="text-xs text-slate-400 mt-0.5">{ourFinal.bracket}</div>
        </button>
        <div className="pt-2.5 border-t border-slate-800/80">
          <ScheduleActions data={data} shareUrl={shareUrl} compact />
        </div>
      </div>
    );
  }

  return (
    <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950/35 rounded-2xl border border-sky-500/25 ring-1 ring-white/[0.04] shadow-lg shadow-black/30 p-4 space-y-3">
      {workBeforeMatch && nextWork ? (
        <button onClick={() => onOpenView('work')} className="w-full text-left group active:opacity-80">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              Next Up · Work Duty
            </span>
            <span className="text-xs text-slate-400 group-hover:text-slate-200">Work Schedule →</span>
          </div>
          <div className="mt-1.5 text-lg font-bold text-white tabular-nums">
            {[nextWork.date, nextWork.time].filter(Boolean).join(' · ') || 'Scheduled'}
          </div>
          <div className="text-xs text-slate-300 mt-0.5">
            {[nextWork.court, nextWork.play].filter(Boolean).join(' · ')}
          </div>
        </button>
      ) : nextMatch ? (
        <button onClick={() => onOpenView('tracker')} className="w-full text-left group active:opacity-80">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Next Match
            </span>
            <span className="text-xs text-slate-400 group-hover:text-slate-200">Live Tracker →</span>
          </div>
          <div className="mt-1.5 text-lg font-bold text-white leading-snug">
            {(nextMatch.opponent || '').trim() ? `vs ${nextMatch.opponent}` : 'Opponent TBD'}
          </div>
          <div className="text-xs text-slate-300 mt-1 tabular-nums">
            {[nextMatch.date, nextMatch.time, nextMatch.court].filter(Boolean).join(' · ')}
          </div>
          {nextWork && nextWork.date === nextMatch.date && (
            <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-amber-200/95 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1">
              <span>🧹</span>
              <span>Also working {nextWork.time}{nextWork.court ? ` (${nextWork.court})` : ''}</span>
            </div>
          )}
        </button>
      ) : (
        <button onClick={() => onOpenView('tracker')} className="w-full text-left group active:opacity-80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-sky-400">🏐 Tournament Status</span>
            <span className="text-xs text-slate-400 group-hover:text-slate-200">Live Tracker →</span>
          </div>
          <div className="mt-1.5 text-sm font-semibold text-white">
            {scoredMatches.length > 0
              ? `Overall record: ${totalW}W–${totalL}L`
              : `${data.poolName || data.division} · Schedule loaded`}
          </div>
        </button>
      )}

      {poolPlayed && ourPoolRow && (
        <div className="flex items-center gap-2 text-xs text-slate-300 pt-0.5">
          <span className="bg-sky-500/15 border border-sky-500/30 rounded-md px-2 py-0.5 font-mono font-semibold tabular-nums text-sky-200">
            Pool {ourPoolRow.matchesWon}-{ourPoolRow.matchesLost}
          </span>
          <span className="truncate text-slate-400">
            {latestPool?.poolName || data.poolName}
            {ourPoolRow.finishRankText ? ` · ${ourPoolRow.finishRankText}` : ''}
          </span>
        </div>
      )}

      <div className="pt-2.5 border-t border-slate-800/80">
        <ScheduleActions data={data} shareUrl={shareUrl} compact />
      </div>
    </div>
  );
}
