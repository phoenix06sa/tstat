'use client';

import type { PoolInfo } from './types';
import { computePoolScenarios } from '@/lib/tournament/scenarios';

export function ScenarioModal({ pool, onClose }: { pool: PoolInfo; onClose: () => void }) {
  const s = computePoolScenarios(pool.poolName, pool.standings);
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
            <div className="text-zinc-400 text-xs mt-0.5">{s.poolName} · {s.teamCount} teams, {s.matchesEach} match{s.matchesEach === 1 ? '' : 'es'} each</div>
            {s.opponents.length > 0 && <div className="text-zinc-500 text-xs mt-0.5">vs {s.opponents.join(' · ')}</div>}
            {(s.currentWins + s.currentLosses) > 0 && !s.complete && (
              <div className="text-zinc-300 text-xs mt-1">Currently {s.currentWins}-{s.currentLosses}, {s.remaining} to play</div>
            )}
          </div>

          {s.statusBanner && (
            <div className="bg-emerald-950/40 border border-emerald-800/50 rounded-lg px-3 py-2 text-xs text-emerald-200">
              {s.statusBanner}
            </div>
          )}

          {s.complete ? (
            <div className="bg-zinc-800/50 rounded-lg px-3 py-2 text-sm text-zinc-300">
              Pool complete — you finished {s.finishText || `${s.currentWins}-${s.currentLosses}`}.
            </div>
          ) : (
            <div className="space-y-2">
              {s.rows.map((r, i) => (
                <div key={i} className={`rounded-lg px-3 py-2 ${r.clinched ? 'bg-emerald-950/30 border border-emerald-800/40' : 'bg-zinc-800/40'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-white">{r.placeLabel} — {r.condition}</div>
                    {r.clinched && (
                      <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-300 bg-emerald-900/50 rounded px-1.5 py-0.5 shrink-0">
                        Clinched
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">{r.note}</div>
                </div>
              ))}
            </div>
          )}

          <div>
            <div className="text-xs text-zinc-400 uppercase tracking-wider mb-1">Tiebreakers (AES order)</div>
            <ol className="text-xs text-zinc-300 list-decimal list-inside space-y-0.5">
              <li>Match win %</li>
              <li>Set win %</li>
              <li>Point ratio</li>
            </ol>
          </div>
          {!s.complete && s.bottomLine && (
            <div className="text-xs text-zinc-400 border-t border-zinc-800 pt-2">{s.bottomLine}</div>
          )}
        </div>
      </div>
    </div>
  );
}
