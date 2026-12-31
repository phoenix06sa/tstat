'use client';

import { useState, type ReactNode } from 'react';
import type {
  ActiveBracket,
  ActiveBracketMatch,
  BracketCard,
  BracketRound,
  BracketRoundMatch,
  ProjectionNode,
  TournamentData,
} from './types';
import { clubTeamCode, sameTeam } from './types';
import { SectionHeader } from './SectionHeader';
import { BracketTree } from './BracketTree';
import { computePoolScenarios } from '@/lib/tournament/scenarios';

function renderMatch(m: ActiveBracketMatch, key: number, teamCode: string) {
  const displayTeam1 = m.resolvedTeam1 || m.team1;
  const displayTeam2 = m.resolvedTeam2 || m.team2;
  const code1 = clubTeamCode(m.team1code);
  const code2 = clubTeamCode(m.team2code);
  const isPending1 = !m.hasScores && displayTeam1.startsWith('Winner of');
  const isPending2 = !m.hasScores && displayTeam2.startsWith('Winner of');
  const borderColor = m.hasUs
    ? m.hasScores
      ? m.weWon === true
        ? 'border-emerald-300 bg-emerald-50/30'
        : m.weWon === false
          ? 'border-rose-300 bg-rose-50/30'
          : 'border-slate-300 bg-slate-50/40'
      : 'border-accent/50 bg-[#edf3fc]/50'
    : m.isWinnersSide ? 'border-line bg-panel' : 'border-line/70 bg-ink/50';
  const winnerTeam = m.hasScores ? (m.team1Won ? displayTeam1 : m.team2Won ? displayTeam2 : null) : null;
  return (
    <div key={key} className={`rounded-xl border px-3.5 py-3 ${borderColor}`}>
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="text-xs text-faint">{m.matchName}</span>
        <span className="text-xs text-muted font-mono tnum">{m.time} {m.court}</span>
      </div>
      <div className={`flex items-center justify-between gap-2 py-1 ${sameTeam(m.team1code, teamCode) ? 'text-accent-hi font-semibold' : m.hasScores && m.team2Won ? 'text-faint' : isPending1 ? 'text-faint italic' : 'text-fg'}`}>
        <span className="text-sm font-medium min-w-0">
          {displayTeam1}
          {code1 && !isPending1 && <span className="ml-1.5 text-[11px] font-mono font-normal text-faint">{code1}</span>}
        </span>
        {m.hasScores && m.team1Won && <span className="text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md font-bold shrink-0">WIN</span>}
        {m.hasScores && m.team2Won && sameTeam(m.team1code, teamCode) && <span className="text-xs bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-md font-bold shrink-0">LOST</span>}
      </div>
      <div className="border-t border-line my-1" />
      <div className={`flex items-center justify-between gap-2 py-1 ${sameTeam(m.team2code, teamCode) ? 'text-accent-hi font-semibold' : m.hasScores && m.team1Won ? 'text-faint' : isPending2 ? 'text-faint italic' : 'text-fg'}`}>
        <span className="text-sm font-medium min-w-0">
          {displayTeam2}
          {code2 && !isPending2 && <span className="ml-1.5 text-[11px] font-mono font-normal text-faint">{code2}</span>}
        </span>
        {m.hasScores && m.team2Won && <span className="text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md font-bold shrink-0">WIN</span>}
        {m.hasScores && m.team1Won && sameTeam(m.team2code, teamCode) && <span className="text-xs bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-md font-bold shrink-0">LOST</span>}
      </div>
      {m.hasScores && m.sets.length > 0 && (
        <div className="flex gap-2 mt-2 pt-2 border-t border-line">
          {m.sets.map((s, si) => (
            <span key={si} className="text-xs font-mono tnum text-muted">
              {s.us !== null ? `${s.us}-${s.them}` : `${(s as unknown as { s1: number }).s1}-${(s as unknown as { s2: number }).s2}`}
            </span>
          ))}
          {winnerTeam && <span className="text-xs text-muted ml-auto">→ {winnerTeam}</span>}
        </div>
      )}
      {!m.hasScores && m.hasUs && (
        <div className="mt-1 text-xs font-medium text-accent-hi">↑ Our match</div>
      )}
      {m.workTeam && (
        <div className="mt-1.5 pt-1.5 border-t border-line/70 text-[11px] text-muted">
          Work: {m.workTeam}
        </div>
      )}
    </div>
  );
}

export function BracketMatchList({ view, teamCode }: { view: ActiveBracket; teamCode: string }) {
  const hasMatches = view.winnersRounds.some(r => r.matches.length > 0) || view.placementMatches.length > 0;
  if (!hasMatches && view.poolStandings && view.poolStandings.length > 0) {
    return (
      <div className="border-t border-line">
        <BracketTree bracket={view} teamCode={teamCode} />
      </div>
    );
  }
  return (
    <div className="border-t border-line">
      {view.winnersRounds.map((round, ri) => (
        <div key={ri} className="border-b border-line last:border-0">
          <div className="px-4 py-2 bg-ink">
            <span className={`eyebrow ${ri === view.winnersRounds.length - 1 ? '!text-amber-700' : '!text-emerald-700'}`}>
              {ri === view.winnersRounds.length - 1 ? '🏆 ' : ''}{round.label}
            </span>
          </div>
          <div className="px-4 py-2.5 space-y-2">
            {round.matches.map((m, mi) => renderMatch(m, mi, teamCode))}
          </div>
        </div>
      ))}
      {view.placementMatches.length > 0 && (
        <div>
          <div className="px-4 py-2 bg-ink">
            <span className="eyebrow">Placement Matches</span>
          </div>
          <div className="px-4 py-2.5 space-y-2">
            {view.placementMatches.map((m, mi) => renderMatch(m, mi, teamCode))}
          </div>
        </div>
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
  const [bracketDisplay, setBracketDisplay] = useState<'tree' | 'list'>('tree');
  const renderBranches = (node: ProjectionNode, depth: number): ReactNode => (
    <div className={depth > 0 ? 'ml-2.5 pl-2.5 border-l border-line space-y-1 mt-1' : 'space-y-1'}>
      {node.branches.map((b, i) => {
        const child = b.node;
        const isDiv = child.kind === 'division';
        const labelColor = b.label === 'Win' ? 'text-emerald-700 font-semibold' : b.label === 'Lose' ? 'text-rose-700 font-semibold' : 'text-muted';
        return (
          <div key={i}>
            <div className="flex items-baseline gap-2 text-xs">
              <span className={`font-mono shrink-0 ${labelColor}`}>{b.label}</span>
              <span className={isDiv ? 'text-fg font-semibold' : 'text-muted'}>
                {child.name.trim()}{child.finishRange ? ` · ${child.finishRange}` : ''}
              </span>
            </div>
            {child.branches.length > 0 && renderBranches(child, depth + 1)}
          </div>
        );
      })}
    </div>
  );

  const seedPool = data.pools && data.pools.length > 0
    ? data.pools[data.pools.length - 1]
    : data.poolStandings.length > 0
      ? { poolName: data.poolName, poolCourt: data.poolCourt, date: '', standings: data.poolStandings }
      : null;
  const poolScenario = seedPool && seedPool.standings.length > 0
    ? computePoolScenarios(seedPool.poolName, seedPool.standings)
    : null;
  const poolHasScores = Boolean(
    data.futurePaths.some(f => ((f.teamAtRankWon ?? 0) + (f.teamAtRankLost ?? 0)) > 0)
    || seedPool?.standings.some(s => (s.matchesWon + s.matchesLost + s.setsWon + s.setsLost) > 0),
  );

  // Determine whether a direct bracket card is still reachable based on live
  // pool math (Match W-L + Set % + Point Ratio). Chained multi-round brackets
  // stay highlighted unless confirmed otherwise.
  const isBracketStillReachable = (c: BracketCard): boolean => {
    if (!poolHasScores || !poolScenario) return true;
    const feedingRanks = new Set<number>();
    for (const fp of data.futurePaths) {
      if (fp.nextPlay === c.bracketName || fp.nextPlayShort === c.bracketName) {
        feedingRanks.add(fp.rank);
      }
    }
    if (feedingRanks.size === 0 && c.relation === 'direct' && c.detail) {
      for (const m of c.detail.matchAll(/\b(\d+)(?:st|nd|rd|th)\b/gi)) {
        const r = parseInt(m[1]);
        if (r >= 1 && r <= poolScenario.teamCount) feedingRanks.add(r);
      }
    }
    if (feedingRanks.size === 0) return true;
    return [...feedingRanks].some(r => r >= poolScenario.bestReachable && r <= poolScenario.worstReachable);
  };

  return (
    <>
      {/* Projected Path */}
      {!data.eventComplete && data.projection && data.projection.branches.length > 0 && (() => {
        const proj = data.projection!;
        const poolStarted = poolHasScores;
        const curRank = poolStarted ? data.currentProjectedRank : -1;
        return (
          <div className="space-y-3">
            <SectionHeader
              emoji="🧭"
              title="Projected Path"
              subtitle="Each pool finish → next round & opponents → bracket → division"
              divider
            />
            {!poolStarted && (
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                Prediction hasn’t started — your pool is still 0-0, so no finish is favored yet. This updates as games are played.
              </div>
            )}
            {poolStarted && poolScenario && !poolScenario.complete && poolScenario.rootingGuide && (
              <div className="panel !border-accent/40 border-l-4 !border-l-accent bg-[#edf3fc]/45 px-4 py-3 space-y-2">
                <div>
                  <div className="eyebrow !text-accent-hi">Waiting on {poolScenario.rootingGuide.matchLabel}</div>
                  <div className="text-sm font-semibold text-fg mt-0.5">{poolScenario.rootingGuide.headline}</div>
                </div>
                <div className="space-y-1.5">
                  {poolScenario.rootingGuide.outcomes.map((o, oi) => {
                    const targetFp = data.futurePaths.find(f => f.rank === o.likelyPlace);
                    return (
                      <div key={oi} className={`rounded-lg border px-3 py-2 text-xs ${o.favorable ? 'bg-panel border-emerald-200' : 'bg-panel/80 border-line'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-fg">{o.label}</span>
                          <span className={`font-semibold shrink-0 ${o.favorable ? 'text-emerald-700' : 'text-muted'}`}>
                            {o.placeLabel}{targetFp?.nextPlayShort ? ` · ${targetFp.nextPlayShort}` : ''}
                          </span>
                        </div>
                        <div className="text-muted mt-0.5">{o.detail}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {poolStarted && poolScenario && !poolScenario.complete && !poolScenario.rootingGuide && poolScenario.statusBanner && (
              <div className="text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                {poolScenario.statusBanner}
              </div>
            )}
            <div className="space-y-2">
              {proj.branches.map((b, i) => {
                const rank = i + 1;
                const expanded = expandedRanks.has(rank);
                const child = b.node;
                const rankNum = parseInt(b.label) || rank;
                const fp = data.futurePaths.find(f => f.rank === rankNum);
                const eliminatedAbove = Boolean(poolStarted && poolScenario && rankNum < poolScenario.bestReachable);
                const clinchedAbove = Boolean(poolStarted && poolScenario && rankNum > poolScenario.worstReachable);
                const outOfReach = eliminatedAbove || clinchedAbove;
                const isCurrent = !outOfReach && rank === curRank;
                return (
                  <div key={i} className={`panel overflow-hidden ${isCurrent ? '!border-accent/50 border-l-4 !border-l-accent' : outOfReach ? 'opacity-55' : ''}`}>
                    <button
                      onClick={() => onToggleRank(rank)}
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-panel-2/50 active:bg-panel-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-sm font-semibold ${isCurrent ? 'text-accent-hi' : outOfReach ? 'text-muted line-through' : 'text-fg'}`}>{b.label} in pool</span>
                          {isCurrent && <span className="text-[10px] font-bold uppercase tracking-wide text-accent-hi bg-[#edf3fc] border border-accent/25 rounded-md px-1.5 py-0.5">On track now</span>}
                          {eliminatedAbove && <span className="text-[10px] font-bold uppercase tracking-wide text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-1.5 py-0.5">Eliminated</span>}
                          {clinchedAbove && <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-1.5 py-0.5">Clinched above</span>}
                        </div>
                        {poolStarted && fp?.teamAtRankName && fp.teamAtRankWon != null && fp.teamAtRankLost != null && (
                          <div className={`text-xs mt-0.5 truncate tnum ${fp.isUs ? 'text-accent-hi font-medium' : 'text-muted'}`}>
                            {fp.isUs ? 'You' : fp.teamAtRankName} · {fp.teamAtRankWon}-{fp.teamAtRankLost}
                          </div>
                        )}
                        {poolStarted && fp?.teamAtRankTiebreaker && (
                          <div className={`text-[11px] mt-0.5 ${fp.isUs ? 'text-accent-hi/80' : 'text-faint'}`}>
                            ↳ {fp.teamAtRankTiebreaker}
                          </div>
                        )}
                        <div className="text-xs text-muted mt-0.5 truncate">→ {child.name.trim()}</div>
                        {fp?.nextOpponents && fp.nextOpponents.length > 0 && (
                          <div className="text-xs text-faint mt-0.5">vs {fp.nextOpponents.join(' · ')}</div>
                        )}
                      </div>
                      <span className="text-faint text-xs shrink-0">{expanded ? '▲' : '▼'}</span>
                    </button>
                    {expanded && (
                      <div className="px-4 pb-3 pt-2 border-t border-line bg-ink/50">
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
        const anyViewFor = (bracketName: string) => {
          const ourActive = data.activeBracket?.bracketName === bracketName ? data.activeBracket : null;
          return ourActive || data.activeBrackets?.[bracketName] || null;
        };
        const viewFor = (bracketName: string) => {
          const ourActive = data.activeBracket?.bracketName === bracketName ? data.activeBracket : null;
          const otherView = !ourActive ? (data.activeBrackets?.[bracketName] || null) : null;
          return ourActive || (otherView?.populated ? otherView : null);
        };
        const renderBody = (bracketName: string, rounds: BracketRound[], highlightUs: boolean) => {
          const fullView = anyViewFor(bracketName);
          if (bracketDisplay === 'tree' && fullView && (fullView.winnersRounds.length > 0 || fullView.placementMatches.length > 0)) {
            return (
              <div className="border-t border-line">
                <BracketTree bracket={fullView} teamCode={data.teamCode} />
              </div>
            );
          }
          const view = viewFor(bracketName);
          if (view) {
            return <BracketMatchList view={view} teamCode={data.teamCode} />;
          }
          if (rounds.length > 0) {
            return (
              <div className="border-t border-line">
                {rounds.map((round, ri) => (
                  <div key={ri} className="border-b border-line last:border-0">
                    <div className="px-4 py-2 bg-ink">
                      <span className="eyebrow">{round.label}</span>
                    </div>
                    <div className="px-4 py-2.5 space-y-1.5">
                      {round.matches.map((m: BracketRoundMatch, mi: number) => {
                        const us = highlightUs && m.hasUs;
                        return (
                          <div key={mi} className={`flex items-center text-xs px-2.5 py-2 rounded-lg border ${us ? 'bg-[#edf3fc] border-accent/30' : 'bg-ink/70 border-line/70'}`}>
                            <span className={`flex-1 truncate ${us ? 'text-accent-hi font-semibold' : 'text-fg'}`}>{m.team1}</span>
                            <span className="text-faint mx-2 shrink-0">vs</span>
                            <span className={`flex-1 text-right truncate ${us ? 'text-accent-hi font-semibold' : 'text-fg'}`}>{m.team2}</span>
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
          const stillPossible = confirmed || isBracketStillReachable(c);
          const highlight = onPath && stillPossible && (!placementKnown || confirmed);
          const predicted = highlight && !confirmed;
          const eliminatedPath = onPath && !stillPossible && !placementKnown;
          const startTime = viewFor(c.bracketName)?.startTime || c.time;
          return (
            <div key={c.bracketName} className={`panel overflow-hidden ${highlight ? '!border-accent/45 border-l-4 !border-l-accent' : eliminatedPath ? 'opacity-65' : ''}`}>
              <div className="px-4 pt-4 pb-3">
                {predicted && (
                  <div className="mb-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#edf3fc] border border-accent/25 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-accent-hi">
                      ◆ Prediction · you could land here
                    </span>
                    <div className="mt-1 text-xs text-muted">
                      Highlighted because a reachable pool finish leads here. Matchups (e.g. “Winner of Match 1”) lock in as games finish.
                    </div>
                  </div>
                )}
                {eliminatedPath && (
                  <div className="mb-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-ink border border-line px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
                      Out of reach
                    </span>
                  </div>
                )}
                {highlight && confirmed && (
                  <div className="mb-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                      ★ Your bracket
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between mb-1 gap-2">
                  <div className={`heading text-base ${highlight ? 'text-fg' : 'text-fg/85'}`}>{c.bracketName}</div>
                  {c.finishRange && (
                    <div className={`text-xs font-semibold shrink-0 tnum ${highlight ? 'text-emerald-700' : 'text-muted'}`}>{c.finishRange}</div>
                  )}
                </div>
                <div className="text-muted text-xs tnum">
                  {c.teamCount > 0 ? `${c.teamCount} teams` : ''}
                  {c.bracketDate ? ` · ${c.bracketDate}` : ''}
                  {startTime ? ` · starts ${startTime}` : ''}
                </div>
                {c.detail && (
                  <div className="mt-2 text-xs font-medium text-fg">{c.detail}</div>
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
              <div className="space-y-4">
                <SectionHeader
                  emoji="⚡"
                  title={`${challengeWord} Rounds`}
                  subtitle="Stepping-stone brackets · win or lose here to set which division you play"
                  divider
                />
                <div className="space-y-4">
                  {challengeCards.map(renderCard)}
                </div>
              </div>
            )}
            {divisionCards.length > 0 && (
              <div className="space-y-4">
                <SectionHeader
                  emoji="🏆"
                  title="Bracket Play"
                  subtitle={
                    placementKnown
                      ? 'Your bracket highlighted · all divisions sorted by finish'
                      : 'Predicted landing spots highlighted · all divisions sorted by finish'
                  }
                  divider
                />
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-xs text-muted">Layout</span>
                  <div className="inline-flex bg-panel border border-line rounded-lg p-0.5">
                    <button
                      type="button"
                      onClick={() => setBracketDisplay('tree')}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                        bracketDisplay === 'tree' ? 'bg-accent text-white' : 'text-muted hover:text-fg'
                      }`}
                    >
                      AES Tree
                    </button>
                    <button
                      type="button"
                      onClick={() => setBracketDisplay('list')}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                        bracketDisplay === 'list' ? 'bg-accent text-white' : 'text-muted hover:text-fg'
                      }`}
                    >
                      List
                    </button>
                  </div>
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
        <div className="space-y-4">
          <SectionHeader
            emoji="🏆"
            title={`Bracket Results — ${data.activeBracket.bracketName}`}
            divider
          />
          <div className="space-y-4">
            <div className="panel border-l-4 border-l-accent px-4 py-3">
              <div className="heading text-fg">{data.activeBracket.bracketName}</div>
              <div className="text-muted text-xs">{data.activeBracket.completeName}</div>
              {data.activeBracket.finishRange && (
                <div className="mt-1 text-xs">
                  <span className="text-muted">Finish range: </span>
                  <span className="text-emerald-700 font-semibold">{data.activeBracket.finishRange.best}</span>
                  <span className="text-muted"> – </span>
                  <span className="text-muted">{data.activeBracket.finishRange.worst}</span>
                  {data.totalTeams > 0 && <span className="text-muted"> of {data.totalTeams}</span>}
                </div>
              )}
            </div>
            {data.activeBracket.winnersRounds.map((round, ri) => (
              <div key={ri}>
                <div className="flex items-center gap-2 mb-2 px-1">
                  <div className={`h-px flex-1 ${ri === data.activeBracket!.winnersRounds.length - 1 ? 'bg-amber-300' : 'bg-emerald-200'}`} />
                  <span className={`eyebrow ${ri === data.activeBracket!.winnersRounds.length - 1 ? '!text-amber-700' : '!text-emerald-700'}`}>
                    {ri === data.activeBracket!.winnersRounds.length - 1 ? '🏆 ' : ''}{round.label}
                  </span>
                  <div className={`h-px flex-1 ${ri === data.activeBracket!.winnersRounds.length - 1 ? 'bg-amber-300' : 'bg-emerald-200'}`} />
                </div>
                <div className="space-y-2 mb-4">
                  {round.matches.map((m, mi) => renderMatch(m, mi, data.teamCode))}
                </div>
              </div>
            ))}
            {data.activeBracket.placementMatches.length > 0 && (
              <div>
                <div className="flex items-center gap-2 mb-2 px-1">
                  <div className="h-px flex-1 bg-line" />
                  <span className="eyebrow">Placement Matches</span>
                  <div className="h-px flex-1 bg-line" />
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
