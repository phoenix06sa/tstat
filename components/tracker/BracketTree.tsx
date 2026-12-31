'use client';

import { useEffect, useRef } from 'react';
import type { ActiveBracket, ActiveBracketMatch } from './types';
import { clubTeamCode, sameTeam } from './types';
import {
  BYE_H,
  CARD_H,
  CARD_W,
  HEADER_H,
  computeBracketTreeLayout,
} from '@/lib/tournament/bracket-tree-layout';

function shortMatchLabel(matchName: string): string {
  const m = (matchName || '').match(/Match\s+(\d+)/i);
  return m ? `M${m[1]}` : (matchName || 'Match');
}

function AesMatchBox({
  match: m,
  teamCode,
  style,
}: {
  match: ActiveBracketMatch;
  teamCode: string;
  style?: React.CSSProperties;
}) {
  const displayTeam1 = m.resolvedTeam1 || m.team1 || 'TBD';
  const displayTeam2 = m.resolvedTeam2 || m.team2 || 'TBD';
  const isUs1 = sameTeam(m.team1code, teamCode);
  const isUs2 = sameTeam(m.team2code, teamCode);
  const code1 = clubTeamCode(m.team1code);
  const code2 = clubTeamCode(m.team2code);
  const isPending1 = !m.hasScores && /^(Winner|Loser) of/i.test(displayTeam1);
  const isPending2 = !m.hasScores && /^(Winner|Loser) of/i.test(displayTeam2);

  // Extract team1 / team2 set scores (prefer explicit s1/s2; fallback to us/them)
  const setPairs = (m.sets || [])
    .map(s => {
      if (s.s1 != null && s.s2 != null) return [s.s1, s.s2] as [number, number];
      if (s.us != null && s.them != null) return (isUs2 ? [s.them, s.us] : [s.us, s.them]) as [number, number];
      return null;
    })
    .filter((x): x is [number, number] => x !== null);

  const frameStyle = m.hasUs
    ? m.hasScores
      ? m.weWon === true
        ? 'border-emerald-400 bg-panel ring-1 ring-emerald-200'
        : m.weWon === false
          ? 'border-rose-300 bg-panel ring-1 ring-rose-200'
          : 'border-slate-300 bg-panel ring-1 ring-slate-200'
      : 'border-accent bg-panel ring-1 ring-accent/25'
    : 'border-line-hi bg-panel';

  return (
    <div
      style={style}
      className={`rounded-lg border shadow-[0_1px_2px_rgba(23,35,59,0.06)] overflow-hidden flex flex-col justify-between ${frameStyle}`}
    >
      {/* Top bar: match #, time, court */}
      <div className={`h-[22px] px-2 flex items-center justify-between gap-1.5 text-[10px] border-b border-line ${m.hasUs ? 'bg-[#edf3fc]' : 'bg-ink'}`}>
        <span className="font-mono font-semibold text-fg shrink-0 tnum">
          {shortMatchLabel(m.matchName)}
          {m.time ? ` · ${m.time}` : ''}
        </span>
        <span className="text-muted truncate">{m.court || ''}</span>
      </div>

      {/* Team 1 row */}
      <div
        className={`h-[30px] px-2 flex items-center justify-between gap-1.5 text-xs ${
          isUs1 ? 'bg-[#edf3fc]/70' : m.hasScores && m.team1Won ? 'bg-emerald-50/40' : ''
        }`}
      >
        <div className="min-w-0 flex items-baseline gap-1 truncate">
          <span
            className={`truncate ${
              isUs1
                ? 'text-accent-hi font-bold'
                : m.hasScores && m.team1Won
                  ? 'text-fg font-bold'
                  : m.hasScores && !m.team1Won
                    ? 'text-faint'
                    : isPending1
                      ? 'text-faint italic'
                      : 'text-fg font-medium'
            }`}
          >
            {displayTeam1}
          </span>
          {code1 && !isPending1 && setPairs.length === 0 && (
            <span className="text-[9px] font-mono text-faint shrink-0">{code1}</span>
          )}
        </div>
        {setPairs.length > 0 && (
          <div className="flex items-center gap-1 shrink-0 font-mono text-[11px] tnum">
            {setPairs.map(([s1, s2], i) => (
              <span
                key={i}
                className={`w-[18px] text-center ${
                  s1 > s2 ? 'font-bold text-fg' : 'text-faint'
                }`}
              >
                {s1}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="border-t border-line" />

      {/* Team 2 row */}
      <div
        className={`h-[30px] px-2 flex items-center justify-between gap-1.5 text-xs ${
          isUs2 ? 'bg-[#edf3fc]/70' : m.hasScores && m.team2Won ? 'bg-emerald-50/40' : ''
        }`}
      >
        <div className="min-w-0 flex items-baseline gap-1 truncate">
          <span
            className={`truncate ${
              isUs2
                ? 'text-accent-hi font-bold'
                : m.hasScores && m.team2Won
                  ? 'text-fg font-bold'
                  : m.hasScores && !m.team2Won
                    ? 'text-faint'
                    : isPending2
                      ? 'text-faint italic'
                      : 'text-fg font-medium'
            }`}
          >
            {displayTeam2}
          </span>
          {code2 && !isPending2 && setPairs.length === 0 && (
            <span className="text-[9px] font-mono text-faint shrink-0">{code2}</span>
          )}
        </div>
        {setPairs.length > 0 && (
          <div className="flex items-center gap-1 shrink-0 font-mono text-[11px] tnum">
            {setPairs.map(([s1, s2], i) => (
              <span
                key={i}
                className={`w-[18px] text-center ${
                  s2 > s1 ? 'font-bold text-fg' : 'text-faint'
                }`}
              >
                {s2}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Footer: Work / Ref */}
      <div className="h-[20px] px-2 flex items-center justify-between gap-1 text-[10px] text-faint bg-ink/55 border-t border-line">
        <span className="truncate">{m.workTeam ? `Work: ${m.workTeam}` : ''}</span>
        {m.hasUs && !m.hasScores && (
          <span className="text-[9px] font-bold uppercase tracking-wide text-accent-hi shrink-0">Our match</span>
        )}
      </div>
    </div>
  );
}

export function BracketTree({
  bracket,
  teamCode,
}: {
  bracket: ActiveBracket;
  teamCode: string;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const isPoolGroup =
    bracket.winnersRounds.length === 1 && !bracket.winnersRounds[0].isChampPath;

  const layout = isPoolGroup
    ? null
    : computeBracketTreeLayout(bracket.winnersRounds, bracket.placementMatches);

  const centerOnStart = () => {
    const el = scrollRef.current;
    if (!el || !layout || !layout.isCenterStart) return;
    const target = Math.max(0, layout.initialScrollX - Math.max(16, (el.clientWidth - CARD_W) / 2));
    el.scrollLeft = target;
  };

  useEffect(() => {
    if (!layout?.isCenterStart) return;
    // Center immediately on mount / bracket change so Round 1 starts right in view
    const raf = requestAnimationFrame(() => centerOnStart());
    return () => cancelAnimationFrame(raf);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bracket.bracketName, layout?.isCenterStart, layout?.initialScrollX]);

  // Sunday playoff pools (like OTTO Gold B/C Pools with matches, or AES Round 2+
  // Challenge / Silver / Bronze Pools with team standings & seed slots) render
  // cleanly inside the Brackets view rather than as an elimination tree.
  if (isPoolGroup) {
    const poolMatches = bracket.winnersRounds[0]?.matches || [];
    const standings = bracket.poolStandings || [];
    if (poolMatches.length === 0 && standings.length > 0) {
      const hasScores = standings.some(
        s => (s.matchesWon || 0) + (s.matchesLost || 0) + (s.setsWon || 0) + (s.setsLost || 0) > 0,
      );
      return (
        <div className="p-3.5 space-y-2">
          <div className="eyebrow px-0.5">{hasScores ? 'Pool Standings' : 'Pool Teams / Seed Slots'}</div>
          <div className="rounded-lg border border-line overflow-hidden divide-y divide-line">
            {standings.map((s, idx) => {
              const isUs = s.isUs || sameTeam(s.teamCode, teamCode);
              const code = clubTeamCode(s.displayCode || s.teamCode);
              const isPlaceholder = !s.teamCode && /^(1st|2nd|3rd|4th|Winner|Loser)/i.test(s.teamName);
              return (
                <div
                  key={`${s.teamCode || s.teamName}-${idx}`}
                  className={`px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                    isUs ? 'bg-[#edf3fc]/80' : 'bg-panel'
                  }`}
                >
                  <div className="min-w-0 flex items-baseline gap-2">
                    <span className="font-mono text-[11px] text-faint w-4 shrink-0 tnum">
                      {s.finishRank ?? idx + 1}
                    </span>
                    <span
                      className={`truncate ${
                        isUs
                          ? 'text-accent-hi font-bold'
                          : isPlaceholder
                            ? 'text-muted italic'
                            : 'text-fg font-medium'
                      }`}
                    >
                      {s.teamName}
                    </span>
                    {code && !isPlaceholder && (
                      <span className="text-[10px] font-mono text-faint shrink-0">{code}</span>
                    )}
                  </div>
                  {hasScores && (
                    <div className="flex items-center gap-2.5 shrink-0 font-mono text-[11px] tnum">
                      <span className="font-semibold text-fg">
                        {s.matchesWon}-{s.matchesLost}
                      </span>
                      <span className="text-muted">
                        ({s.setsWon}-{s.setsLost})
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      );
    }
    return (
      <div className="p-3.5 space-y-2.5">
        <div className="eyebrow px-0.5">{bracket.winnersRounds[0].label}</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {poolMatches.map(m => (
            <AesMatchBox key={m.matchId} match={m} teamCode={teamCode} style={{ height: CARD_H }} />
          ))}
        </div>
      </div>
    );
  }

  if (!layout || (layout.nodes.length === 0 && layout.remainingPlacementMatches.length === 0)) {
    return (
      <div className="p-5 text-center text-xs text-muted">
        Bracket matchups will appear once published.
      </div>
    );
  }

  return (
    <div className="p-3.5 space-y-4">
      {layout.nodes.length > 0 && (
        <div>
          {layout.isCenterStart ? (
            <div className="text-[11px] text-muted mb-2 flex items-center justify-between gap-2 flex-wrap bg-ink border border-line rounded-lg px-2.5 py-1.5">
              <span>← Losers advance left</span>
              <button
                type="button"
                onClick={centerOnStart}
                className="font-semibold text-accent-hi hover:underline"
              >
                ● Round 1 (Center)
              </button>
              <span>Winners advance right →</span>
            </div>
          ) : layout.columnHeaders.length > 1 ? (
            <div className="text-[11px] text-faint mb-2 flex items-center justify-between">
              <span>AES-style bracket tree</span>
              <span className="sm:hidden">← Swipe rounds →</span>
            </div>
          ) : null}
          <div ref={scrollRef} className="overflow-x-auto overscroll-x-contain pb-2">
            <div
              className="relative"
              style={{ width: layout.width, height: layout.height, minWidth: layout.width }}
            >
              {/* Round column headers */}
              {layout.columnHeaders.map(h => (
                <div
                  key={h.col}
                  style={{ left: h.x, top: 0, width: CARD_W, height: HEADER_H }}
                  className="absolute flex items-center"
                >
                  <span
                    className={`eyebrow ${
                      h.isFinal
                        ? '!text-amber-700'
                        : h.side === 'left'
                          ? '!text-muted'
                          : '!text-accent-hi'
                    }`}
                  >
                    {h.isFinal ? '🏆 ' : ''}
                    {h.label}
                  </span>
                </div>
              ))}

              {/* Orthogonal SVG connector lines */}
              <svg
                width={layout.width}
                height={layout.height}
                className="absolute inset-0 pointer-events-none"
                aria-hidden="true"
              >
                {layout.connectors.map((c, i) => (
                  <path
                    key={i}
                    d={`M ${c.x1} ${c.y1} H ${c.midX} V ${c.y2} H ${c.x2}`}
                    fill="none"
                    stroke={c.highlight ? '#1e5fc2' : '#cbd5e1'}
                    strokeWidth={c.highlight ? 2 : 1.5}
                    strokeDasharray={c.isBye ? '4 3' : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}
              </svg>

              {/* AES-style Round 1 BYE slots */}
              {layout.byes.map(b => {
                const isUs = sameTeam(b.teamCode, teamCode);
                return (
                  <div
                    key={b.id}
                    style={{
                      position: 'absolute',
                      left: b.x,
                      top: b.y,
                      width: CARD_W,
                      height: BYE_H,
                    }}
                    className={`rounded-lg border border-dashed px-2.5 flex items-center justify-between gap-2 ${
                      isUs
                        ? 'bg-[#edf3fc]/80 border-accent text-accent-hi'
                        : 'bg-ink/70 border-line-hi text-fg'
                    }`}
                  >
                    <span className={`text-xs truncate ${isUs ? 'font-bold' : 'font-medium'}`}>
                      {b.label}
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted bg-panel border border-line rounded px-1.5 py-0.5 shrink-0">
                      BYE
                    </span>
                  </div>
                );
              })}

              {/* Positioned AES match boxes */}
              {layout.nodes.map(n => (
                <AesMatchBox
                  key={n.match.matchId}
                  match={n.match}
                  teamCode={teamCode}
                  style={{
                    position: 'absolute',
                    left: n.x,
                    top: n.y,
                    width: CARD_W,
                    height: CARD_H,
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Remaining placement matches (e.g. 3rd Place / 7th Place) below the main tree */}
      {layout.remainingPlacementMatches.length > 0 && (
        <div className="pt-3 border-t border-line space-y-2.5">
          <div className="eyebrow">Placement / Consolation</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {layout.remainingPlacementMatches.map(m => (
              <AesMatchBox
                key={m.matchId}
                match={m}
                teamCode={teamCode}
                style={{ height: CARD_H }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
