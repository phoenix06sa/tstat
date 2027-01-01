'use client';

import type { PoolInfo } from './types';
import { computePoolScenarios } from '@/lib/tournament/scenarios';

export function ScenarioModal({ pool, onClose }: { pool: PoolInfo; onClose: () => void }) {
  const s = computePoolScenarios(pool.poolName, pool.standings);
  const isPartialPool = (pool.scheduledMatchCount ?? 0) > 0 && (pool.unscheduledMatchCount ?? 0) > 0;
  return (
    <div className="fixed inset-0 z-50 bg-[#17233b]/50 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div className="bg-panel border border-line rounded-t-2xl sm:rounded-2xl w-full max-w-md max-h-[88vh] overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 bg-panel border-b border-line px-4 py-3.5 flex items-center justify-between">
          <div className="heading text-fg text-sm">Pool Ranking Scenarios</div>
          <button onClick={onClose} className="text-muted hover:text-fg text-lg leading-none px-2">✕</button>
        </div>
        <div className="px-4 py-3.5 space-y-3">
          <div>
            <div className="text-accent-hi font-semibold">{s.teamName}</div>
            <div className="text-muted text-xs mt-0.5">{s.poolName} · {s.teamCount} teams, {s.matchesEach} match{s.matchesEach === 1 ? '' : 'es'} each</div>
            {s.opponents.length > 0 && <div className="text-faint text-xs mt-0.5">vs {s.opponents.join(' · ')}</div>}
            {(s.currentWins + s.currentLosses) > 0 && !s.complete && (
              <div className="text-fg text-xs font-medium mt-1 tnum">
                {s.waitingOnOthers
                  ? `Finished ${s.currentWins}-${s.currentLosses} · waiting on remaining pool match`
                  : `Currently ${s.currentWins}-${s.currentLosses}, ${s.remaining} to play`}
              </div>
            )}
          </div>

          {isPartialPool && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 text-xs text-amber-950 leading-relaxed">
              <span className="font-semibold">Partial pool play:</span> AES has {pool.scheduledMatchCount} scheduled match{pool.scheduledMatchCount === 1 ? '' : 'es'} for {s.teamName} ({pool.unscheduledMatchCount} unscheduled). The scenarios below assume a standard {s.matchesEach}-match round-robin, so treat them as a rough guide.
            </div>
          )}

          {s.statusBanner && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-xs font-medium text-emerald-800">
              {s.statusBanner}
            </div>
          )}

          {s.complete ? (
            <div className="bg-panel-2 rounded-xl px-3 py-2.5 text-sm text-fg">
              Pool complete — you finished {s.finishText || `${s.currentWins}-${s.currentLosses}`}.
            </div>
          ) : s.waitingOnOthers && s.rootingGuide ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-accent-hi">
                Waiting on {s.rootingGuide.matchLabel}
              </div>
              {s.rootingGuide.outcomes.map((o, i) => (
                <div key={i} className={`rounded-xl px-3 py-2.5 border ${o.favorable ? 'bg-emerald-50/70 border-emerald-200' : 'bg-ink border-line'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-fg">{o.label}</div>
                    <span className={`text-xs font-semibold shrink-0 ${o.favorable ? 'text-emerald-700' : 'text-muted'}`}>{o.placeLabel}</span>
                  </div>
                  <div className="text-xs text-muted mt-0.5">{o.detail}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {s.rows.map((r, i) => (
                <div key={i} className={`rounded-xl px-3 py-2.5 border ${r.clinched ? 'bg-emerald-50/70 border-emerald-200' : 'bg-ink border-line'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-fg">{r.placeLabel} — {r.condition}</div>
                    {r.clinched && (
                      <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-700 bg-emerald-100 rounded-md px-1.5 py-0.5 shrink-0">
                        Clinched
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted mt-0.5">{r.note}</div>
                </div>
              ))}
            </div>
          )}

          <div>
            <div className="eyebrow mb-1">Tiebreakers (AES order)</div>
            <ol className="text-xs text-muted list-decimal list-inside space-y-0.5">
              <li>Match win %</li>
              <li>Set win %</li>
              <li>Point ratio</li>
            </ol>
          </div>
          {!s.complete && s.bottomLine && (
            <div className="text-xs text-muted border-t border-line pt-2">{s.bottomLine}</div>
          )}
        </div>
      </div>
    </div>
  );
}
