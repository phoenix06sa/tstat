'use client';

import type { ReactNode } from 'react';
import type {
  ActiveBracketMatch,
  BracketCard,
  BracketRound,
  BracketRoundMatch,
  ProjectionNode,
  TournamentData,
} from './types';
import { sameTeam } from './types';

function renderMatch(m: ActiveBracketMatch, key: number, teamCode: string) {
  const displayTeam1 = m.resolvedTeam1 || m.team1;
  const displayTeam2 = m.resolvedTeam2 || m.team2;
  const isPending1 = !m.hasScores && displayTeam1.startsWith('Winner of');
  const isPending2 = !m.hasScores && displayTeam2.startsWith('Winner of');
  const borderColor = m.hasUs
    ? m.hasScores
      ? m.weWon ? 'border-emerald-500/45' : 'border-rose-500/40'
      : 'border-amber-500/50'
    : m.isWinnersSide ? 'border-slate-800' : 'border-slate-800/60';
  const winnerTeam = m.hasScores ? (m.team1Won ? displayTeam1 : displayTeam2) : null;
  return (
    <div key={key} className={`bg-slate-900/90 rounded-xl border px-4 py-3 ${borderColor}`}>
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="text-xs text-slate-500">{m.matchName}</span>
        <span className="text-xs text-slate-400 font-mono tabular-nums">{m.time} {m.court}</span>
      </div>
      <div className={`flex items-center justify-between py-1 ${sameTeam(m.team1code, teamCode) ? 'text-amber-300' : m.hasScores && !m.team1Won ? 'text-slate-500' : isPending1 ? 'text-slate-500 italic' : 'text-slate-100'}`}>
        <span className="text-sm font-medium">{displayTeam1}</span>
        {m.hasScores && m.team1Won && <span className="text-xs bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-md font-bold">WIN</span>}
        {m.hasScores && !m.team1Won && sameTeam(m.team1code, teamCode) && <span className="text-xs bg-rose-500/20 text-rose-300 px-2 py-0.5 rounded-md font-bold">LOST</span>}
      </div>
      <div className="border-t border-slate-800 my-1" />
      <div className={`flex items-center justify-between py-1 ${sameTeam(m.team2code, teamCode) ? 'text-amber-300' : m.hasScores && !m.team2Won ? 'text-slate-500' : isPending2 ? 'text-slate-500 italic' : 'text-slate-100'}`}>
        <span className="text-sm font-medium">{displayTeam2}</span>
        {m.hasScores && m.team2Won && <span className="text-xs bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-md font-bold">WIN</span>}
        {m.hasScores && !m.team2Won && sameTeam(m.team2code, teamCode) && <span className="text-xs bg-rose-500/20 text-rose-300 px-2 py-0.5 rounded-md font-bold">LOST</span>}
      </div>
      {m.hasScores && m.sets.length > 0 && (
        <div className="flex gap-2 mt-2 pt-2 border-t border-slate-800">
          {m.sets.map((s, si) => (
            <span key={si} className="text-xs font-mono tabular-nums text-slate-400">
              {s.us !== null ? `${s.us}-${s.them}` : `${(s as unknown as { s1: number }).s1}-${(s as unknown as { s2: number }).s2}`}
            </span>
          ))}
          {winnerTeam && <span className="text-xs text-slate-400 ml-auto">→ {winnerTeam}</span>}
        </div>
      )}
      {!m.hasScores && m.hasUs && (
        <div className="mt-1 text-xs text-amber-400">↑ Our match</div>
      )}
    </div>
  );
}

export function BracketSection({
  data,
  expandedRanks,
  onToggleRank,
}: {
  data: TournamentData;
  expandedRanks: Set<number>;
  onToggleRank: (rank: number) => void;
}) {
  const renderBranches = (node: ProjectionNode, depth: number): ReactNode => (
    <div className={depth > 0 ? 'ml-2.5 pl-2.5 border-l border-slate-800 space-y-1 mt-1' : 'space-y-1'}>
      {node.branches.map((b, i) => {
        const child = b.node;
        const isDiv = child.kind === 'division';
        const labelColor = b.label === 'Win' ? 'text-emerald-400' : b.label === 'Lose' ? 'text-rose-400' : 'text-slate-500';
        return (
          <div key={i}>
            <div className="flex items-baseline gap-2 text-xs">
              <span className={`font-mono shrink-0 ${labelColor}`}>{b.label}</span>
              <span className={isDiv ? 'text-white font-semibold' : 'text-slate-300'}>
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
    <>
      {/* Projected Path */}
      {!data.eventComplete && data.projection && data.projection.branches.length > 0 && (() => {
        const proj = data.projection!;
        const poolStarted = data.futurePaths.some(f => ((f.teamAtRankWon ?? 0) + (f.teamAtRankLost ?? 0)) > 0);
        const curRank = poolStarted ? data.currentProjectedRank : -1;
        return (
          <div>
            <div className="text-xs text-sky-400/90 font-semibold uppercase tracking-widest mb-1 px-1">Projected Path</div>
            <div className="text-xs text-slate-400 mb-3 px-1">Each finish → next round &amp; opponents → bracket → win/lose, all the way to a division</div>
            {!poolStarted && (
              <div className="text-xs text-amber-200/90 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 mb-3">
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
                  <div key={i} className={`bg-slate-900/85 rounded-2xl border ring-1 ring-white/[0.03] overflow-hidden ${isCurrent ? 'border-amber-500/50' : 'border-slate-800/90'}`}>
                    <button
                      onClick={() => onToggleRank(rank)}
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left active:bg-slate-800/50 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-sm font-semibold ${isCurrent ? 'text-amber-300' : 'text-white'}`}>{b.label} in pool</span>
                          {isCurrent && <span className="text-[10px] font-bold uppercase tracking-wide text-amber-300 bg-amber-500/20 border border-amber-500/35 rounded-md px-1.5 py-0.5">On track now</span>}
                        </div>
                        {poolStarted && fp?.teamAtRankName && fp.teamAtRankWon != null && fp.teamAtRankLost != null && (
                          <div className={`text-xs mt-0.5 truncate tabular-nums ${fp.isUs ? 'text-amber-300' : 'text-slate-400'}`}>
                            {fp.isUs ? 'You' : fp.teamAtRankName} · {fp.teamAtRankWon}-{fp.teamAtRankLost}
                          </div>
                        )}
                        {poolStarted && fp?.teamAtRankTiebreaker && (
                          <div className={`text-[11px] mt-0.5 ${fp.isUs ? 'text-amber-400/80' : 'text-slate-500'}`}>
                            ↳ {fp.teamAtRankTiebreaker}
                          </div>
                        )}
                        <div className="text-xs text-slate-300 mt-0.5 truncate">→ {child.name.trim()}</div>
                        {fp?.nextOpponents && fp.nextOpponents.length > 0 && (
                          <div className="text-xs text-slate-400 mt-0.5">vs {fp.nextOpponents.join(' · ')}</div>
                        )}
                      </div>
                      <span className="text-slate-500 text-xs shrink-0">{expanded ? '▲' : '▼'}</span>
                    </button>
                    {expanded && (
                      <div className="px-4 pb-3 pt-2 border-t border-slate-800">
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

      {/* Challenge Rounds + Bracket Play */}
      {data.bracketCards.length > 0 && (() => {
        const viewFor = (bracketName: string) => {
          const ourActive = data.activeBracket?.bracketName === bracketName ? data.activeBracket : null;
          const otherView = !ourActive ? (data.activeBrackets?.[bracketName] || null) : null;
          return ourActive || (otherView?.populated ? otherView : null);
        };
        const renderBody = (bracketName: string, rounds: BracketRound[], highlightUs: boolean) => {
          const view = viewFor(bracketName);
          if (view) {
            return (
              <div className="border-t border-slate-800">
                {view.winnersRounds.map((round, ri) => (
                  <div key={ri} className="border-b border-slate-800/70 last:border-0">
                    <div className="px-4 py-2 bg-slate-950/35">
                      <span className={`text-xs font-bold uppercase tracking-wider ${ri === view.winnersRounds.length - 1 ? 'text-amber-400' : 'text-emerald-400'}`}>
                        {ri === view.winnersRounds.length - 1 ? '🏆 ' : ''}{round.label}
                      </span>
                    </div>
                    <div className="px-4 py-2.5 space-y-2">
                      {round.matches.map((m, mi) => renderMatch(m, mi, data.teamCode))}
                    </div>
                  </div>
                ))}
                {view.placementMatches.length > 0 && (
                  <div>
                    <div className="px-4 py-2 bg-slate-950/35">
                      <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Placement Matches</span>
                    </div>
                    <div className="px-4 py-2.5 space-y-2">
                      {view.placementMatches.map((m, mi) => renderMatch(m, mi, data.teamCode))}
                    </div>
                  </div>
                )}
              </div>
            );
          }
          if (rounds.length > 0) {
            return (
              <div className="border-t border-slate-800">
                {rounds.map((round, ri) => (
                  <div key={ri} className="border-b border-slate-800/70 last:border-0">
                    <div className="px-4 py-2 bg-slate-950/35">
                      <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">{round.label}</span>
                    </div>
                    <div className="px-4 py-2.5 space-y-1.5">
                      {round.matches.map((m: BracketRoundMatch, mi: number) => {
                        const us = highlightUs && m.hasUs;
                        return (
                          <div key={mi} className={`flex items-center text-xs px-2.5 py-1.5 rounded-lg ${us ? 'bg-amber-500/15 border border-amber-500/35' : 'bg-slate-800/40'}`}>
                            <span className={`flex-1 truncate ${us ? 'text-amber-300 font-semibold' : 'text-slate-200'}`}>{m.team1}</span>
                            <span className="text-slate-500 mx-2 shrink-0">vs</span>
                            <span className={`flex-1 text-right truncate ${us ? 'text-amber-300 font-semibold' : 'text-slate-200'}`}>{m.team2}</span>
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

        const activeName = data.activeBracket?.bracketName;
        const placementKnown = !!activeName || data.bracketCards.some(c => c.confirmed);
        const renderCard = (c: BracketCard) => {
          const played = activeName === c.bracketName;
          const confirmed = c.confirmed || played;
          const onPath = c.relation !== 'other' || played;
          const highlight = onPath && (!placementKnown || confirmed);
          const predicted = highlight && !confirmed;
          const startTime = viewFor(c.bracketName)?.startTime || c.time;
          return (
            <div key={c.bracketName} className={`bg-slate-900/85 rounded-2xl border ring-1 ring-white/[0.03] overflow-hidden ${highlight ? 'border-amber-500/45' : 'border-slate-800/90'}`}>
              <div className="px-4 pt-4 pb-3">
                {predicted && (
                  <div className="mb-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 border border-amber-500/35 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                      ◆ Prediction · you could land here
                    </span>
                    <div className="mt-1 text-xs text-amber-300/75">
                      Highlighted because a pool finish leads here. Matchups (e.g. “Winner of Match 1”) lock in as games finish.
                    </div>
                  </div>
                )}
                {highlight && confirmed && (
                  <div className="mb-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                      ★ Your bracket
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between mb-1 gap-2">
                  <div className={`font-semibold text-base ${highlight ? 'text-white' : 'text-slate-200'}`}>{c.bracketName}</div>
                  {c.finishRange && (
                    <div className={`text-xs font-semibold shrink-0 tabular-nums ${highlight ? 'text-emerald-400' : 'text-slate-400'}`}>{c.finishRange}</div>
                  )}
                </div>
                <div className="text-slate-400 text-xs tabular-nums">
                  {c.teamCount > 0 ? `${c.teamCount} teams` : ''}
                  {c.bracketDate ? ` · ${c.bracketDate}` : ''}
                  {startTime ? ` · starts ${startTime}` : ''}
                </div>
                {c.detail && (
                  <div className="mt-2 text-xs text-slate-300">{c.detail}</div>
                )}
              </div>
              {renderBody(c.bracketName, c.bracketRounds, highlight)}
            </div>
          );
        };

        const challengeCards = data.bracketCards.filter(c => !c.finishRange);
        const divisionCards = data.bracketCards.filter(c => c.finishRange);
        const challengeWord = challengeCards[0]?.bracketName.match(/^([A-Za-z]+)/)?.[1] || 'Challenge';

        return (
          <>
            {challengeCards.length > 0 && (
              <div>
                <div className="text-xs text-sky-400/90 font-semibold uppercase tracking-widest mb-1 px-1">{challengeWord} Rounds</div>
                <div className="text-xs text-slate-400 mb-3 px-1">Stepping-stone brackets · win or lose here to set which division you play</div>
                <div className="space-y-4">
                  {challengeCards.map(renderCard)}
                </div>
              </div>
            )}
            {divisionCards.length > 0 && (
              <div>
                <div className="text-xs text-sky-400/90 font-semibold uppercase tracking-widest mb-1 px-1">Bracket Play</div>
                <div className="text-xs text-slate-400 mb-3 px-1">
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

      {/* Fallback scored bracket view */}
      {data.activeBracket && !data.bracketCards.some(c => c.bracketName === data.activeBracket!.bracketName) && (
        <div>
          <div className="text-xs text-zinc-400 uppercase tracking-widest mb-3 px-1">
            Bracket Results — {data.activeBracket.bracketName}
          </div>
          <div className="space-y-4">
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
    </>
  );
}
