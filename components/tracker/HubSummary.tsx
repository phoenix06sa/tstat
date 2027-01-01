'use client';

import { useState } from 'react';
import type { TournamentData, View } from './types';
import { clubTeamCode } from './types';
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

  const pad = compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-xs';

  return (
    <div className="flex flex-wrap gap-2">
      <button
        onClick={handleCopySchedule}
        className={`btn-ghost ${pad} ${
          copiedSched ? '!bg-emerald-50 !border-emerald-300 !text-emerald-800' : ''
        }`}
      >
        <span>{copiedSched ? '✓' : '📋'}</span>
        <span>{copiedSched ? 'Copied for chat' : 'Copy schedule'}</span>
      </button>
      <button
        onClick={handleDownloadIcs}
        className={`btn-ghost ${pad}`}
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
  const matchOutcome = (m: TournamentData['matches'][number]) =>
    m.outcome ?? (m.weWon === true ? 'win' : m.weWon === false ? 'loss' : null);
  const scoredMatches = data.matches.filter(m => m.hasScores && matchOutcome(m) !== null);
  const totalW = scoredMatches.filter(m => matchOutcome(m) === 'win').length;
  const totalL = scoredMatches.filter(m => matchOutcome(m) === 'loss').length;
  const totalT = scoredMatches.filter(m => matchOutcome(m) === 'tie').length;
  const recordLabel = totalT > 0 ? `${totalW}W–${totalL}L–${totalT}T` : `${totalW}W–${totalL}L`;

  const hasAnyScheduled = data.matches.some(m => !(m.isPoolPlay && m.unscheduled));
  const upcomingMatches = data.matches
    .filter(m => !m.hasScores && (!hasAnyScheduled || !(m.isPoolPlay && m.unscheduled)))
    .sort((a, b) => (a.timestamp ?? Number.MAX_SAFE_INTEGER) - (b.timestamp ?? Number.MAX_SAFE_INTEGER));
  const upcomingWork = [...data.workAssignments]
    .sort((a, b) => (a.timestamp ?? Number.MAX_SAFE_INTEGER) - (b.timestamp ?? Number.MAX_SAFE_INTEGER));

  const nextMatch = upcomingMatches[0] || null;
  const nextWork = upcomingWork[0] || null;

  const latestPool = data.pools.length > 0 ? data.pools[data.pools.length - 1] : null;
  const ourPoolRow = (latestPool?.standings || data.poolStandings).find(s => s.isUs) || null;
  const poolPlayed = ourPoolRow
    ? (ourPoolRow.matchesWon + ourPoolRow.matchesLost + ourPoolRow.setsWon + ourPoolRow.setsLost) > 0
    : false;

  const workBeforeMatch =
    nextWork &&
    (!nextMatch || (nextWork.timestamp ?? Number.MAX_SAFE_INTEGER) < (nextMatch.timestamp ?? Number.MAX_SAFE_INTEGER));

  if (ourFinal) {
    return (
      <div className="panel border-l-4 border-l-accent p-4 space-y-3">
        <button onClick={() => onOpenView('tracker')} className="w-full text-left group active:opacity-80">
          <div className="flex items-center justify-between gap-2">
            <span className="eyebrow text-accent-hi">🏆 Tournament Complete</span>
            <span className="text-xs font-bold text-accent-hi bg-[#edf3fc] border border-accent/30 rounded-lg px-2.5 py-1 group-hover:bg-[#e2ecfa] transition-colors shrink-0">
              Open Live Tracker →
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2.5 flex-wrap">
            <span className="display text-3xl text-fg tnum">
              {ourFinal.tied ? 'T-' : ''}#{ourFinal.overallRank}
              {data.totalTeams > 0 ? <span className="text-xl text-muted"> / {data.totalTeams}</span> : ''}
            </span>
            {scoredMatches.length > 0 && (
              <span className="text-xs font-semibold font-mono tnum text-accent-hi bg-panel-2 border border-line rounded-md px-2 py-0.5">
                {recordLabel}
              </span>
            )}
          </div>
          <div className="text-xs text-muted mt-0.5">{ourFinal.bracket} · <span className="font-semibold text-fg">Tap to view pool &amp; bracket results</span></div>
        </button>
        <div className="pt-2.5 border-t border-line">
          <ScheduleActions data={data} shareUrl={shareUrl} compact />
        </div>
      </div>
    );
  }

  const nextOppCode = clubTeamCode(nextMatch?.opponentCode);

  return (
    <div className="panel border-l-4 border-l-accent p-4 space-y-3">
      {workBeforeMatch && nextWork ? (
        <button onClick={() => onOpenView('tracker')} className="w-full text-left group active:opacity-80">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 eyebrow !text-amber-700">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Next Up · Work Duty
            </span>
            <span className="text-xs font-bold text-accent-hi bg-[#edf3fc] border border-accent/30 rounded-lg px-2.5 py-1 group-hover:bg-[#e2ecfa] transition-colors shrink-0">
              Open Live Tracker →
            </span>
          </div>
          <div className="mt-1.5 heading text-lg text-fg tnum">
            {[nextWork.date, nextWork.time].filter(Boolean).join(' · ') || 'Scheduled'}
          </div>
          <div className="text-xs text-muted mt-0.5">
            {[nextWork.court, nextWork.play].filter(Boolean).join(' · ')}
          </div>
          <div className="text-xs font-semibold text-fg mt-2">
            Tap to open Live Tracker (schedule, work &amp; bracket path)
          </div>
        </button>
      ) : nextMatch ? (
        <button onClick={() => onOpenView('tracker')} className="w-full text-left group active:opacity-80">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 eyebrow !text-accent-hi">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Next Match
            </span>
            <span className="text-xs font-bold text-accent-hi bg-[#edf3fc] border border-accent/30 rounded-lg px-2.5 py-1 group-hover:bg-[#e2ecfa] transition-colors shrink-0">
              Open Live Tracker →
            </span>
          </div>
          <div className="mt-1.5 heading text-lg text-fg">
            {(nextMatch.opponent || '').trim() ? (
              <>
                vs {nextMatch.opponent}
                {nextOppCode && <span className="ml-1.5 text-xs font-mono font-normal text-faint">{nextOppCode}</span>}
              </>
            ) : 'Opponent TBD'}
          </div>
          <div className="text-xs font-medium text-muted mt-1 tnum">
            {[nextMatch.date, nextMatch.time, nextMatch.court].filter(Boolean).join(' · ')}
          </div>
          {nextWork && nextWork.date === nextMatch.date && (
            <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
              <span>🧹</span>
              <span>Also working {nextWork.time}{nextWork.court ? ` (${nextWork.court})` : ''}</span>
            </div>
          )}
          <div className="text-xs font-semibold text-fg mt-2">
            Tap to open Live Tracker (pool, schedule, work &amp; brackets)
          </div>
        </button>
      ) : (
        <button onClick={() => onOpenView('tracker')} className="w-full text-left group active:opacity-80">
          <div className="flex items-center justify-between gap-2">
            <span className="eyebrow !text-accent-hi">🏐 Tournament Status</span>
            <span className="text-xs font-bold text-accent-hi bg-[#edf3fc] border border-accent/30 rounded-lg px-2.5 py-1 group-hover:bg-[#e2ecfa] transition-colors shrink-0">
              Open Live Tracker →
            </span>
          </div>
          <div className="mt-1.5 text-sm font-semibold text-fg">
            {scoredMatches.length > 0
              ? `Overall record: ${recordLabel}`
              : `${data.poolName || data.division} · Schedule loaded`}
          </div>
          <div className="text-xs font-semibold text-muted mt-1">
            Tap to open Live Tracker (pool, schedule, work &amp; brackets)
          </div>
        </button>
      )}

      {poolPlayed && ourPoolRow && (
        <div className="flex items-center gap-2 text-xs text-muted pt-0.5">
          <span className="bg-[#edf3fc] border border-accent/25 rounded-md px-2 py-0.5 font-mono font-semibold tnum text-accent-hi">
            Pool {ourPoolRow.matchesWon}-{ourPoolRow.matchesLost}
            {ourPoolRow.matchesWon + ourPoolRow.matchesLost === 0 && (ourPoolRow.setsWon + ourPoolRow.setsLost) > 0
              ? ` (${ourPoolRow.setsWon}-${ourPoolRow.setsLost} sets)`
              : ''}
          </span>
          <span className="truncate">
            {latestPool?.poolName || data.poolName}
            {ourPoolRow.finishRankText ? ` · ${ourPoolRow.finishRankText}` : ''}
          </span>
        </div>
      )}

      <div className="pt-2.5 border-t border-line">
        <ScheduleActions data={data} shareUrl={shareUrl} compact />
      </div>
    </div>
  );
}
